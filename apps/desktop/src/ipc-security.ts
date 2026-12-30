/**
 * Pure security helpers for the Electron main process (no Electron imports,
 * so they are unit-testable): exact-origin comparison for navigation/IPC
 * sender checks, and the one-shot dialog-selection holder that binds
 * backup-import restore to the folder the user actually picked.
 */

/**
 * True only when `url` parses and its origin is *exactly* `origin`.
 *
 * Never use `url.startsWith(origin)`: `http://127.0.0.1:PORT@evil.example/`
 * starts with `http://127.0.0.1:PORT` as a string, but its parsed origin is
 * `http://evil.example` — a userinfo trick that would let an attacker page
 * pass the navigation/IPC gates. Empty or unparseable URLs fail closed.
 */
export function isExactAppOrigin(url: string, origin: string): boolean {
  if (!url || !origin) return false;
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

/**
 * Navigation gate: only the exact app origin, plus `about:blank` (used by
 * the data-dir switch flow to unload the renderer before restarting).
 * Everything else — including when no origin is configured yet — is denied.
 */
export function isAllowedAppNavigation(url: string, origin: string): boolean {
  if (url === 'about:blank') return true;
  return isExactAppOrigin(url, origin);
}

/**
 * One-shot holder for a native-dialog selection.
 *
 * `storage:select-import` stores the dialog-chosen path here;
 * `storage:restore-import` ignores any renderer-supplied path and consumes
 * this value exactly once (`take` clears it). A compromised renderer
 * therefore cannot ingest an arbitrary folder: without a prior dialog
 * selection there is simply nothing to restore.
 */
export class PendingDialogSelection {
  private pending: string | null = null;

  set(path: string): void {
    this.pending = path;
  }

  clear(): void {
    this.pending = null;
  }

  /** Return the pending path (if any) and clear it — one-shot semantics. */
  take(): string | null {
    const value = this.pending;
    this.pending = null;
    return value;
  }
}
