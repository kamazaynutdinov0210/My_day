//! Rust side of rate-limit storage (ADR-027).
//!
//! On desktop (SQLite) `app.module.ts` gives `ThrottlerModule` the in-memory
//! `@nestjs/throttler` `ThrottlerStorageService` (6.7.1), not `DatabaseThrottlerStorage`
//! (`apps/api/src/common/throttler/`), which only runs on PostgreSQL. So this unit ports what the
//! desktop runs: `ThrottlerStore` is `ThrottlerStorageService` with the clock passed in, and
//! `Throttler` is the shared handle with its 60 s idle sweep. `DatabaseThrottlerStorage` is not
//! ported (ADR-012: no PostgreSQL path) and goes at cut-over.
//!
//! Checked against `tests/throttler/trace.json`, recorded from the real class with a fake
//! `Date.now` by `tests/throttler/trace.mjs`.

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by the throttler guard once `common/guards` is ported off the original"
    )
)]

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError, Weak};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// `DEFAULT_SWEEP_INTERVAL`.
const SWEEP_INTERVAL: Duration = Duration::from_millis(60_000);

/// `ThrottlerStorageRecord`: what `increment` returns to the guard.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ThrottlerRecord {
    pub total_hits: f64,
    pub time_to_expire: f64,
    pub is_blocked: bool,
    pub time_to_block_expire: f64,
}

/// One `_storage` entry. Times are epoch milliseconds, kept as `f64` like JS numbers.
#[derive(Debug)]
struct Entry {
    total_hits: HashMap<String, f64>,
    expires_at: f64,
    block_expires_at: f64,
    is_blocked: bool,
}

/// `ThrottlerStorageService` without timers: every call takes `now` (the value `Date.now()` would
/// return during that call).
#[derive(Debug, Default)]
pub struct ThrottlerStore {
    storage: HashMap<String, Entry>,
    /// `hitExpirations`: key → throttler name → expiry time of each counted hit.
    hit_expirations: HashMap<String, HashMap<String, Vec<f64>>>,
}

fn ceil_seconds(ms: f64) -> f64 {
    (ms / 1000.0).ceil()
}

impl ThrottlerStore {
    /// `increment(key, ttl, limit, blockDuration, throttlerName)`; `ttl` and `block_duration`
    /// are milliseconds.
    pub fn increment(
        &mut self,
        key: &str,
        ttl: f64,
        limit: f64,
        block_duration: f64,
        throttler_name: &str,
        now: f64,
    ) -> ThrottlerRecord {
        self.storage.entry(key.to_owned()).or_insert_with(|| Entry {
            total_hits: HashMap::from([(throttler_name.to_owned(), 0.0)]),
            expires_at: now + ttl,
            block_expires_at: 0.0,
            is_blocked: false,
        });
        self.prune_expired_hits(key, throttler_name, now);
        let entry = self.entry(key);
        let mut time_to_expire = ceil_seconds(entry.expires_at - now);
        if time_to_expire <= 0.0 {
            entry.expires_at = now + ttl;
            time_to_expire = ceil_seconds(entry.expires_at - now);
        }
        if block_duration <= 0.0 {
            return self.increment_without_block(
                key,
                ttl,
                limit,
                throttler_name,
                time_to_expire,
                now,
            );
        }
        if !self.entry(key).is_blocked {
            self.fire_hit_count(key, throttler_name, ttl, now);
        }
        let entry = self.entry(key);
        if entry.hits(throttler_name) > limit && !entry.is_blocked {
            entry.is_blocked = true;
            entry.block_expires_at = now + block_duration;
        }
        let time_to_block_expire = ceil_seconds(entry.block_expires_at - now);
        if time_to_block_expire <= 0.0 && entry.is_blocked {
            self.reset_blocked_request(key, throttler_name);
            self.fire_hit_count(key, throttler_name, ttl, now);
        }
        let entry = self.entry(key);
        ThrottlerRecord {
            total_hits: entry.hits(throttler_name),
            time_to_expire,
            is_blocked: entry.is_blocked,
            time_to_block_expire,
        }
    }

    /// `evictIdleRecords(now)`: drop keys with no active block, an expired window and no live
    /// hit under any throttler name.
    pub fn evict_idle_records(&mut self, now: f64) {
        let idle: Vec<String> = self
            .storage
            .iter()
            .filter(|(key, entry)| {
                !(entry.is_blocked && entry.block_expires_at > now)
                    && entry.expires_at <= now
                    && !self.has_live_hits(key, now)
            })
            .map(|(key, _)| key.clone())
            .collect();
        for key in idle {
            self.hit_expirations.remove(&key);
            self.storage.remove(&key);
        }
    }

    /// Keys currently stored (`storage.keys()`), sorted.
    pub fn keys(&self) -> Vec<String> {
        let mut keys: Vec<String> = self.storage.keys().cloned().collect();
        keys.sort();
        keys
    }

    fn entry(&mut self, key: &str) -> &mut Entry {
        self.storage
            .get_mut(key)
            .expect("increment inserts the entry before using it")
    }

    fn has_live_hits(&self, key: &str, now: f64) -> bool {
        self.hit_expirations
            .get(key)
            .is_some_and(|names| names.values().any(|hits| hits.iter().any(|&at| at > now)))
    }

    fn hit_list(&mut self, key: &str, throttler_name: &str) -> &mut Vec<f64> {
        self.hit_expirations
            .entry(key.to_owned())
            .or_default()
            .entry(throttler_name.to_owned())
            .or_default()
    }

    fn prune_expired_hits(&mut self, key: &str, throttler_name: &str, now: f64) {
        let hits = self.hit_list(key, throttler_name);
        hits.retain(|&at| at > now);
        let count = hits.len() as f64;
        self.entry(key)
            .total_hits
            .insert(throttler_name.to_owned(), count);
    }

    fn reset_blocked_request(&mut self, key: &str, throttler_name: &str) {
        let entry = self.entry(key);
        entry.is_blocked = false;
        entry.total_hits.insert(throttler_name.to_owned(), 0.0);
        self.hit_list(key, throttler_name).clear();
    }

    fn fire_hit_count(&mut self, key: &str, throttler_name: &str, ttl: f64, now: f64) {
        *self
            .entry(key)
            .total_hits
            .entry(throttler_name.to_owned())
            .or_insert(0.0) += 1.0;
        self.hit_list(key, throttler_name).push(now + ttl);
    }

    fn increment_without_block(
        &mut self,
        key: &str,
        ttl: f64,
        limit: f64,
        throttler_name: &str,
        time_to_expire: f64,
        now: f64,
    ) -> ThrottlerRecord {
        let is_blocked = self.entry(key).hits(throttler_name) >= limit;
        if !is_blocked {
            self.fire_hit_count(key, throttler_name, ttl, now);
        }
        let hits = self.hit_list(key, throttler_name);
        let time_to_block_expire = if hits.is_empty() {
            time_to_expire
        } else {
            ceil_seconds(hits.iter().copied().fold(f64::INFINITY, f64::min) - now)
        };
        ThrottlerRecord {
            total_hits: self.entry(key).hits(throttler_name) + if is_blocked { 1.0 } else { 0.0 },
            time_to_expire,
            is_blocked,
            time_to_block_expire: if is_blocked {
                time_to_block_expire
            } else {
                0.0
            },
        }
    }
}

impl Entry {
    /// `totalHits.get(throttlerName)`; always set by `pruneExpiredHits` before it is read.
    fn hits(&self, throttler_name: &str) -> f64 {
        self.total_hits.get(throttler_name).copied().unwrap_or(0.0)
    }
}

/// `Date.now()`.
fn epoch_millis() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0.0, |elapsed| elapsed.as_millis() as f64)
}

/// The app-wide store: `ThrottlerStore` behind a lock, swept every 60 s once the first hit
/// arrives (`ensureSweep`). The sweep task holds a weak reference, so it ends with the store,
/// like the `unref`'d interval.
#[derive(Clone, Debug, Default)]
pub struct Throttler(Arc<Inner>);

#[derive(Debug, Default)]
struct Inner {
    store: Mutex<ThrottlerStore>,
    sweep: OnceLock<()>,
}

impl Throttler {
    pub fn increment(
        &self,
        key: &str,
        ttl: f64,
        limit: f64,
        block_duration: f64,
        throttler_name: &str,
    ) -> ThrottlerRecord {
        self.ensure_sweep(SWEEP_INTERVAL);
        self.store().increment(
            key,
            ttl,
            limit,
            block_duration,
            throttler_name,
            epoch_millis(),
        )
    }

    fn store(&self) -> MutexGuard<'_, ThrottlerStore> {
        self.0.store.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn ensure_sweep(&self, period: Duration) {
        let Ok(runtime) = tokio::runtime::Handle::try_current() else {
            return;
        };
        self.0.sweep.get_or_init(|| {
            let inner: Weak<Inner> = Arc::downgrade(&self.0);
            runtime.spawn(async move {
                let mut ticks =
                    tokio::time::interval_at(tokio::time::Instant::now() + period, period);
                loop {
                    ticks.tick().await;
                    let Some(inner) = inner.upgrade() else { break };
                    inner
                        .store
                        .lock()
                        .unwrap_or_else(PoisonError::into_inner)
                        .evict_idle_records(epoch_millis());
                }
            });
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    const TRACE: &str = include_str!("../../tests/throttler/trace.json");

    fn num(op: &Value, name: &str) -> f64 {
        op[name]
            .as_f64()
            .unwrap_or_else(|| panic!("{name} in {op}"))
    }

    #[test]
    fn matches_the_recorded_throttler_storage_service() {
        let trace: Value = serde_json::from_str(TRACE).unwrap();
        assert_eq!(trace["throttler"], "6.7.1");
        let mut checked = 0;
        for (s, ops) in trace["sequences"].as_array().unwrap().iter().enumerate() {
            let mut store = ThrottlerStore::default();
            for (i, op) in ops.as_array().unwrap().iter().enumerate() {
                let now = num(op, "now");
                if op["op"] == "evict" {
                    store.evict_idle_records(now);
                    let want: Vec<String> = serde_json::from_value(op["keys"].clone()).unwrap();
                    assert_eq!(store.keys(), want, "sequence {s} op {i}");
                } else {
                    let got = store.increment(
                        op["key"].as_str().unwrap(),
                        num(op, "ttl"),
                        num(op, "limit"),
                        num(op, "block"),
                        op["name"].as_str().unwrap(),
                        now,
                    );
                    let out = &op["out"];
                    let want = ThrottlerRecord {
                        total_hits: num(out, "totalHits"),
                        time_to_expire: num(out, "timeToExpire"),
                        is_blocked: out["isBlocked"].as_bool().unwrap(),
                        time_to_block_expire: num(out, "timeToBlockExpire"),
                    };
                    assert_eq!(got, want, "sequence {s} op {i}: {op}");
                }
                checked += 1;
            }
        }
        assert_eq!(checked, 6000);
    }

    #[test]
    fn blocks_after_the_limit_until_the_block_ends() {
        let mut store = ThrottlerStore::default();
        let t = 1_000_000.0;
        for hit in 1..=2 {
            let r = store.increment("ip", 60_000.0, 2.0, 30_000.0, "default", t);
            assert_eq!((r.total_hits, r.is_blocked), (f64::from(hit), false));
        }
        let r = store.increment("ip", 60_000.0, 2.0, 30_000.0, "default", t);
        assert_eq!(
            (r.total_hits, r.is_blocked, r.time_to_block_expire),
            (3.0, true, 30.0)
        );
        let r = store.increment("ip", 60_000.0, 2.0, 30_000.0, "default", t + 30_000.0);
        assert_eq!((r.total_hits, r.is_blocked), (1.0, false));
    }

    #[tokio::test]
    async fn sweep_evicts_idle_keys() {
        let throttler = Throttler::default();
        throttler.ensure_sweep(Duration::from_millis(10));
        let r = throttler.increment("ip", 1.0, 5.0, 0.0, "default");
        assert_eq!((r.total_hits, r.is_blocked), (1.0, false));
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(throttler.store().keys().is_empty());
    }
}
