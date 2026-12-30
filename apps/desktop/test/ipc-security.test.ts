import { describe, expect, it } from 'vitest';
import { isAllowedAppNavigation, isExactAppOrigin, PendingDialogSelection } from '../src/ipc-security';

const ORIGIN = 'http://127.0.0.1:54321';

describe('isExactAppOrigin (F-D1)', () => {
  it('accepts pages on the exact app origin', () => {
    expect(isExactAppOrigin('http://127.0.0.1:54321/', ORIGIN)).toBe(true);
    expect(isExactAppOrigin('http://127.0.0.1:54321/today?x=1#frag', ORIGIN)).toBe(true);
  });

  it('rejects the userinfo trick that defeats startsWith()', () => {
    const evil = 'http://127.0.0.1:54321@evil.example/';
    // The old check passed this; the exact-origin check must not.
    expect(evil.startsWith(ORIGIN)).toBe(true);
    expect(isExactAppOrigin(evil, ORIGIN)).toBe(false);
    expect(isAllowedAppNavigation(evil, ORIGIN)).toBe(false);
  });

  it('fails closed on empty/unparseable sender URLs and wrong ports', () => {
    expect(isExactAppOrigin('', ORIGIN)).toBe(false);
    expect(isExactAppOrigin('not a url', ORIGIN)).toBe(false);
    expect(isExactAppOrigin('http://127.0.0.1:9999/', ORIGIN)).toBe(false);
    expect(isExactAppOrigin('http://evil.example/', ORIGIN)).toBe(false);
    expect(isExactAppOrigin(ORIGIN + '/', '')).toBe(false);
  });
});

describe('isAllowedAppNavigation (F-D1)', () => {
  it('allows about:blank (data-dir switch unload) but nothing else off-origin', () => {
    expect(isAllowedAppNavigation('about:blank', ORIGIN)).toBe(true);
    expect(isAllowedAppNavigation('about:blank', '')).toBe(true);
    expect(isAllowedAppNavigation('https://evil.example/', ORIGIN)).toBe(false);
    expect(isAllowedAppNavigation('', ORIGIN)).toBe(false);
    // Fail closed before services start (no origin configured yet).
    expect(isAllowedAppNavigation('http://127.0.0.1:54321/', '')).toBe(false);
  });
});

describe('PendingDialogSelection (F-D2)', () => {
  it('restore with no prior dialog selection has nothing to take', () => {
    const selection = new PendingDialogSelection();
    // A renderer-supplied path is never consulted by take() — with no
    // dialog selection pending, restore-import must reject.
    expect(selection.take()).toBeNull();
  });

  it('is one-shot: a set selection can be consumed exactly once', () => {
    const selection = new PendingDialogSelection();
    selection.set('C:\\backups\\chosen-by-dialog');
    expect(selection.take()).toBe('C:\\backups\\chosen-by-dialog');
    expect(selection.take()).toBeNull();
  });

  it('clear() drops a pending selection (dialog cancelled)', () => {
    const selection = new PendingDialogSelection();
    selection.set('C:\\backups\\chosen-by-dialog');
    selection.clear();
    expect(selection.take()).toBeNull();
  });
});
