//! Node's `path.win32` (v26.15.1 `lib/path.js`) in Rust, for the desktop units (ADR-025).
//!
//! The desktop app runs on Windows, where Node's `path` is `path.win32`. This is a line-by-line
//! port of `join`, `normalize`, `resolve`, `dirname` and `isAbsolute`, on UTF-16 code units as
//! JS strings are, including the reserved-device-name and CVE-2024-36139 rules no crate has.
//! `data-dir-rs` proves `join`/`normalize` against recorded cases; the tests below pin the rest
//! to values printed by Node.

#![forbid(unsafe_code)]

/// UTF-16 core, as `lib/path.js` works on code units.
pub mod utf16 {
    pub type W = Vec<u16>;

    const SLASH: u16 = b'/' as u16;
    const BACKSLASH: u16 = b'\\' as u16;
    const COLON: u16 = b':' as u16;
    const DOT: u16 = b'.' as u16;

    pub fn w(s: &str) -> W {
        s.encode_utf16().collect()
    }

    pub fn s(w: &[u16]) -> String {
        String::from_utf16_lossy(w)
    }

    fn at(p: &[u16], i: usize) -> Option<u16> {
        p.get(i).copied()
    }

    fn is_sep(c: Option<u16>) -> bool {
        matches!(c, Some(SLASH | BACKSLASH))
    }

    fn is_device_root(c: Option<u16>) -> bool {
        matches!(c, Some(c) if (c as u8 as u16 == c) && (c as u8).is_ascii_alphabetic())
    }

    /// `String.prototype.slice` with JS index rules (negative counts from the end).
    fn slice(p: &[u16], start: isize, end: isize) -> W {
        let len = p.len() as isize;
        let clamp = |i: isize| if i < 0 { (len + i).max(0) } else { i.min(len) };
        let (a, b) = (clamp(start), clamp(end));
        if a >= b {
            Vec::new()
        } else {
            p[a as usize..b as usize].to_vec()
        }
    }

    fn index_of(p: &[u16], c: u16, from: usize) -> isize {
        p.iter()
            .skip(from)
            .position(|&x| x == c)
            .map_or(-1, |i| (i + from) as isize)
    }

    fn eq(p: &[u16], lit: &str) -> bool {
        p == w(lit).as_slice()
    }

    fn cat(parts: &[&[u16]]) -> W {
        parts.concat()
    }

    fn is_reserved_name(p: &[u16], colon_index: isize) -> bool {
        const NAMES: [&str; 28] = [
            "CON",
            "PRN",
            "AUX",
            "NUL",
            "COM1",
            "COM2",
            "COM3",
            "COM4",
            "COM5",
            "COM6",
            "COM7",
            "COM8",
            "COM9",
            "LPT1",
            "LPT2",
            "LPT3",
            "LPT4",
            "LPT5",
            "LPT6",
            "LPT7",
            "LPT8",
            "LPT9",
            "COM\u{b9}",
            "COM\u{b2}",
            "COM\u{b3}",
            "LPT\u{b9}",
            "LPT\u{b2}",
            "LPT\u{b3}",
        ];
        let device = s(&slice(p, 0, colon_index)).to_uppercase();
        NAMES.contains(&device.as_str())
    }

    /// `normalizeString(path, allowAboveRoot, '\\', isPathSeparator)`.
    fn normalize_string(p: &[u16], allow_above_root: bool) -> W {
        let mut res: W = Vec::new();
        let mut last_segment_length: isize = 0;
        let mut last_slash: isize = -1;
        let mut dots: i32 = 0;
        let mut code: u16 = 0;
        for i in 0..=p.len() {
            if i < p.len() {
                code = p[i];
            } else if is_sep(Some(code)) {
                break;
            } else {
                code = SLASH;
            }
            let i = i as isize;
            if is_sep(Some(code)) {
                if last_slash == i - 1 || dots == 1 {
                    // NOOP
                } else if dots == 2 {
                    let n = res.len();
                    if n < 2 || last_segment_length != 2 || res[n - 1] != DOT || res[n - 2] != DOT {
                        if n > 2 {
                            let last_slash_index = n as isize - last_segment_length - 1;
                            if last_slash_index == -1 {
                                res.clear();
                                last_segment_length = 0;
                            } else {
                                res.truncate(last_slash_index as usize);
                                let last = res.iter().rposition(|&c| c == BACKSLASH);
                                last_segment_length =
                                    res.len() as isize - 1 - last.map_or(-1, |x| x as isize);
                            }
                            last_slash = i;
                            dots = 0;
                            continue;
                        } else if n != 0 {
                            res.clear();
                            last_segment_length = 0;
                            last_slash = i;
                            dots = 0;
                            continue;
                        }
                    }
                    if allow_above_root {
                        if !res.is_empty() {
                            res.push(BACKSLASH);
                        }
                        res.extend_from_slice(&[DOT, DOT]);
                        last_segment_length = 2;
                    }
                } else {
                    if !res.is_empty() {
                        res.push(BACKSLASH);
                    }
                    res.extend_from_slice(&p[(last_slash + 1) as usize..i as usize]);
                    last_segment_length = i - last_slash - 1;
                }
                last_slash = i;
                dots = 0;
            } else if code == DOT && dots != -1 {
                dots += 1;
            } else {
                dots = -1;
            }
        }
        res
    }

    /// Matches `\\server\share` from index 2 on; returns `(firstPart, last, j)` when a
    /// server and share part follow, as the UNC branch of `normalize`/`resolve` does.
    fn unc_parts(p: &[u16]) -> Option<(W, usize, usize)> {
        let len = p.len();
        let mut j = 2;
        let mut last = j;
        while j < len && !is_sep(at(p, j)) {
            j += 1;
        }
        if !(j < len && j != last) {
            return None;
        }
        let first_part = p[last..j].to_vec();
        last = j;
        while j < len && is_sep(at(p, j)) {
            j += 1;
        }
        if !(j < len && j != last) {
            return None;
        }
        last = j;
        while j < len && !is_sep(at(p, j)) {
            j += 1;
        }
        (j == len || j != last).then_some((first_part, last, j))
    }

    pub fn normalize(p: &[u16]) -> W {
        let len = p.len();
        if len == 0 {
            return w(".");
        }
        let mut root_end = 0;
        let mut device: Option<W> = None;
        let mut is_absolute = false;
        let code = at(p, 0);
        if len == 1 {
            return if code == Some(SLASH) {
                w("\\")
            } else {
                p.to_vec()
            };
        }
        if is_sep(code) {
            is_absolute = true;
            if is_sep(at(p, 1)) {
                if let Some((first_part, last, j)) = unc_parts(p) {
                    if eq(&first_part, ".") || eq(&first_part, "?") {
                        device = Some(cat(&[&w("\\\\"), &first_part]));
                        root_end = 4;
                        let colon_index = index_of(p, COLON, 0);
                        let possible = slice(p, 4, colon_index + 1);
                        if is_reserved_name(&possible, possible.len() as isize - 1) {
                            device = Some(cat(&[&w("\\\\?\\"), &possible]));
                            root_end = 4 + possible.len();
                        }
                    } else if j == len {
                        return cat(&[&w("\\\\"), &first_part, &w("\\"), &p[last..], &w("\\")]);
                    } else {
                        device = Some(cat(&[&w("\\\\"), &first_part, &w("\\"), &p[last..j]]));
                        root_end = j;
                    }
                }
            } else {
                root_end = 1;
            }
        } else {
            let colon_index = index_of(p, COLON, 0);
            if colon_index > 0 {
                if is_device_root(code) && colon_index == 1 {
                    device = Some(p[..2].to_vec());
                    root_end = 2;
                    if len > 2 && is_sep(at(p, 2)) {
                        is_absolute = true;
                        root_end = 3;
                    }
                } else if is_reserved_name(p, colon_index) {
                    device = Some(p[..colon_index as usize + 1].to_vec());
                    root_end = colon_index as usize + 1;
                }
            }
        }
        let mut tail = if root_end < len {
            normalize_string(&p[root_end..], !is_absolute)
        } else {
            Vec::new()
        };
        if tail.is_empty() && !is_absolute {
            tail = w(".");
        }
        if !tail.is_empty() && is_sep(at(p, len - 1)) {
            tail.push(BACKSLASH);
        }
        if !is_absolute && device.is_none() && p.contains(&COLON) {
            // CVE-2024-36139 guard.
            if tail.len() >= 2 && is_device_root(at(&tail, 0)) && tail[1] == COLON {
                return cat(&[&w(".\\"), &tail]);
            }
            let mut index = index_of(p, COLON, 0);
            while index != -1 {
                let i = index as usize;
                if i == len - 1 || is_sep(at(p, i + 1)) {
                    return cat(&[&w(".\\"), &tail]);
                }
                index = index_of(p, COLON, i + 1);
            }
        }
        let colon_index = index_of(p, COLON, 0);
        if is_reserved_name(p, colon_index) {
            return cat(&[&w(".\\"), device.as_deref().unwrap_or(&[]), &tail]);
        }
        match device {
            None if is_absolute => cat(&[&w("\\"), &tail]),
            None => tail,
            Some(d) if is_absolute => cat(&[&d, &w("\\"), &tail]),
            Some(d) => cat(&[&d, &tail]),
        }
    }

    pub fn join(args: &[&[u16]]) -> W {
        let path: Vec<&[u16]> = args.iter().copied().filter(|a| !a.is_empty()).collect();
        let Some(&first_part) = path.first() else {
            return w(".");
        };
        let mut joined: W = path.join(&BACKSLASH);
        let mut needs_replace = true;
        let mut slash_count = 0;
        if is_sep(at(first_part, 0)) {
            slash_count += 1;
            if first_part.len() > 1 && is_sep(at(first_part, 1)) {
                slash_count += 1;
                if first_part.len() > 2 {
                    if is_sep(at(first_part, 2)) {
                        slash_count += 1;
                    } else {
                        needs_replace = false;
                    }
                }
            }
        }
        if needs_replace {
            while slash_count < joined.len() && is_sep(at(&joined, slash_count)) {
                slash_count += 1;
            }
            if slash_count >= 2 {
                joined = cat(&[&w("\\"), &joined[slash_count..]]);
            }
        }
        let reserved_part = joined
            .split(|&c| c == BACKSLASH)
            .filter(|part| !part.is_empty())
            .any(|part| {
                let colon_index = index_of(part, COLON, 0);
                colon_index != -1 && is_reserved_name(part, colon_index)
            });
        if reserved_part {
            return joined
                .iter()
                .map(|&c| if c == SLASH { BACKSLASH } else { c })
                .collect();
        }
        normalize(&joined)
    }

    pub fn is_absolute(p: &[u16]) -> bool {
        is_sep(at(p, 0))
            || (p.len() > 2
                && is_device_root(at(p, 0))
                && at(p, 1) == Some(COLON)
                && is_sep(at(p, 2)))
    }

    pub fn dirname(p: &[u16]) -> W {
        let len = p.len();
        if len == 0 {
            return w(".");
        }
        let mut root_end: isize = -1;
        let mut offset = 0;
        let code = at(p, 0);
        if len == 1 {
            return if is_sep(code) { p.to_vec() } else { w(".") };
        }
        if is_sep(code) {
            root_end = 1;
            offset = 1;
            if is_sep(at(p, 1)) {
                // Same walk as `unc_parts`, but a UNC root alone returns `p` as is.
                let mut j = 2;
                let mut last = j;
                while j < len && !is_sep(at(p, j)) {
                    j += 1;
                }
                if j < len && j != last {
                    last = j;
                    while j < len && is_sep(at(p, j)) {
                        j += 1;
                    }
                    if j < len && j != last {
                        last = j;
                        while j < len && !is_sep(at(p, j)) {
                            j += 1;
                        }
                        if j == len {
                            return p.to_vec();
                        }
                        if j != last {
                            root_end = j as isize + 1;
                            offset = j + 1;
                        }
                    }
                }
            }
        } else if is_device_root(code) && at(p, 1) == Some(COLON) {
            root_end = if len > 2 && is_sep(at(p, 2)) { 3 } else { 2 };
            offset = root_end as usize;
        }
        let mut end: isize = -1;
        let mut matched_slash = true;
        for i in (offset..len).rev() {
            if is_sep(at(p, i)) {
                if !matched_slash {
                    end = i as isize;
                    break;
                }
            } else {
                matched_slash = false;
            }
        }
        if end == -1 {
            if root_end == -1 {
                return w(".");
            }
            end = root_end;
        }
        slice(p, 0, end)
    }

    /// `path.win32.resolve(...args)`; `cwd` and `drive_cwd` stand for `process.cwd()` and
    /// `process.env['=X:']`.
    pub fn resolve(
        args: &[&[u16]],
        cwd: &dyn Fn() -> W,
        drive_cwd: &dyn Fn(&[u16]) -> Option<W>,
    ) -> W {
        let mut resolved_device: W = Vec::new();
        let mut resolved_tail: W = Vec::new();
        let mut resolved_absolute = false;
        let lower = |x: &[u16]| s(x).to_lowercase();
        for i in (-1..args.len() as isize).rev() {
            let path: W = if i >= 0 {
                let a = args[i as usize];
                if a.is_empty() {
                    continue;
                }
                a.to_vec()
            } else if resolved_device.is_empty() {
                let c = cwd();
                let fast_arg = args.len() == 1 && (args[0].is_empty() || eq(args[0], "."));
                if args.is_empty() || (fast_arg && is_sep(at(&c, 0))) {
                    return c;
                }
                c
            } else {
                let c = drive_cwd(&resolved_device)
                    .filter(|v| !v.is_empty())
                    .unwrap_or_else(cwd);
                if lower(&slice(&c, 0, 2)) != lower(&resolved_device)
                    && at(&c, 2) == Some(BACKSLASH)
                {
                    cat(&[&resolved_device, &w("\\")])
                } else {
                    c
                }
            };
            let len = path.len();
            let mut root_end = 0;
            let mut device: W = Vec::new();
            let mut is_absolute = false;
            let code = at(&path, 0);
            if len == 1 {
                if is_sep(code) {
                    root_end = 1;
                    is_absolute = true;
                }
            } else if is_sep(code) {
                is_absolute = true;
                if is_sep(at(&path, 1)) {
                    if let Some((first_part, last, j)) = unc_parts(&path) {
                        if !eq(&first_part, ".") && !eq(&first_part, "?") {
                            device = cat(&[&w("\\\\"), &first_part, &w("\\"), &path[last..j]]);
                            root_end = j;
                        } else {
                            device = cat(&[&w("\\\\"), &first_part]);
                            root_end = 4;
                        }
                    }
                } else {
                    root_end = 1;
                }
            } else if is_device_root(code) && at(&path, 1) == Some(COLON) {
                device = path[..2].to_vec();
                root_end = 2;
                if len > 2 && is_sep(at(&path, 2)) {
                    is_absolute = true;
                    root_end = 3;
                }
            }
            if !device.is_empty() {
                if !resolved_device.is_empty() {
                    if lower(&device) != lower(&resolved_device) {
                        continue;
                    }
                } else {
                    resolved_device = device;
                }
            }
            if resolved_absolute {
                if !resolved_device.is_empty() {
                    break;
                }
            } else {
                resolved_tail = cat(&[&path[root_end.min(len)..], &w("\\"), &resolved_tail]);
                resolved_absolute = is_absolute;
                if is_absolute && !resolved_device.is_empty() {
                    break;
                }
            }
        }
        let tail = normalize_string(&resolved_tail, !resolved_absolute);
        if resolved_absolute {
            cat(&[&resolved_device, &w("\\"), &tail])
        } else {
            let out = cat(&[&resolved_device, &tail]);
            if out.is_empty() { w(".") } else { out }
        }
    }
}

use utf16::{s, w};

/// `path.win32.join(...parts)`.
pub fn join(parts: &[&str]) -> String {
    let parts: Vec<Vec<u16>> = parts.iter().map(|p| w(p)).collect();
    let refs: Vec<&[u16]> = parts.iter().map(Vec::as_slice).collect();
    s(&utf16::join(&refs))
}

/// `path.win32.normalize(p)`.
pub fn normalize(p: &str) -> String {
    s(&utf16::normalize(&w(p)))
}

/// `path.win32.dirname(p)`.
pub fn dirname(p: &str) -> String {
    s(&utf16::dirname(&w(p)))
}

/// `path.win32.isAbsolute(p)`.
pub fn is_absolute(p: &str) -> bool {
    utf16::is_absolute(&w(p))
}

/// `path.win32.resolve(...parts)` against this process's cwd (`process.cwd()`) and per-drive
/// cwds (`process.env['=X:']`).
pub fn resolve(parts: &[&str]) -> String {
    let cwd = || {
        w(&std::env::current_dir()
            .map(|d| d.to_string_lossy().into_owned())
            .unwrap_or_default())
    };
    let drive_cwd = |device: &[u16]| {
        std::env::var_os(format!("={}", s(device))).map(|v| w(&v.to_string_lossy()))
    };
    let parts: Vec<Vec<u16>> = parts.iter().map(|p| w(p)).collect();
    let refs: Vec<&[u16]> = parts.iter().map(Vec::as_slice).collect();
    s(&utf16::resolve(&refs, &cwd, &drive_cwd))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Expected values below were printed by Node v26.15.1 `path.win32` on this machine.
    #[test]
    fn win32_matches_node() {
        let n = |p: &str| s(&utf16::normalize(&w(p)));
        assert_eq!(n("a/b/../c/"), "a\\c\\");
        assert_eq!(n("//srv/share"), "\\\\srv\\share\\");
        assert_eq!(n("c:x"), "c:x");
        assert_eq!(n("x:y:z"), "x:y:z");
        assert_eq!(n("a:/b"), "a:\\b");
        assert_eq!(n("CONx"), ".\\CONx");
        assert_eq!(n("\\\\?\\COM1:\\a"), "\\\\?\\COM1:\\a");
        assert_eq!(n("ab:/c"), ".\\ab:\\c");
        let j = |a: &[&str]| join(a);
        assert_eq!(j(&["//srv", "share"]), "\\\\srv\\share\\");
        assert_eq!(j(&["///a", "b"]), "\\a\\b");
        assert_eq!(j(&["x", "nul:y"]), "x\\nul:y");
        let d = |p: &str| s(&utf16::dirname(&w(p)));
        assert_eq!(d("C:\\a\\b"), "C:\\a");
        assert_eq!(d("\\\\srv\\share"), "\\\\srv\\share");
        assert_eq!(d("\\\\srv\\share\\x"), "\\\\srv\\share\\");
        assert_eq!(d("c:"), "c:");
        assert!(utf16::is_absolute(&w("/x")) && !utf16::is_absolute(&w("c:x")));
        let cwd = || w("C:\\work\\dir");
        let drive = |dev: &[u16]| (s(dev) == "D:").then(|| w("D:\\dcwd"));
        let r = |p: &str| s(&utf16::resolve(&[&w(p)], &cwd, &drive));
        assert_eq!(r("a\\..\\b"), "C:\\work\\dir\\b");
        assert_eq!(r("D:rel"), "D:\\dcwd\\rel");
        assert_eq!(r("E:rel"), "E:\\rel");
        assert_eq!(r("\\\\srv\\sh\\x\\.."), "\\\\srv\\sh\\");
        assert_eq!(r(""), "C:\\work\\dir");
    }
}
