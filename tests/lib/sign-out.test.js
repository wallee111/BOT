import { describe, it, expect, vi } from 'vitest';
import { USER_DATA_KEYS, clearLocalUserData, signOutAndClear, SIGN_OUT_SIGNAL_KEY, watchSignOutFromOtherTabs } from '../../src/lib/sign-out.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FakeLocalStorage } from '../helpers/fake-local-storage.js';

describe('sign-out cleanup', () => {
  it('clearLocalUserData removes every per-user key', () => {
    const ls = new FakeLocalStorage();
    USER_DATA_KEYS.forEach(k => ls.setItem(k, 'x'));
    ls.setItem('bot_theme_v1', 'light');
    clearLocalUserData(ls);
    USER_DATA_KEYS.forEach(k => expect(ls.getItem(k)).toBeNull());
    expect(ls.getItem('bot_theme_v1')).toBe('light');
  });

  it('USER_DATA_KEYS lists the caches each store writes', () => {
    expect(USER_DATA_KEYS).toEqual(expect.arrayContaining([
      'canvas_layout_v1', 'comments_v1_cache', 'category_settings_v1',
      'category_settings_v1_ts', 'category_usage_v1', 'ideas_mutation_queue_v1',
    ]));
  });

  it('still clears local data when persistence reset fails', async () => {
    const ls = new FakeLocalStorage();
    ls.setItem('canvas_layout_v1', 'x');
    const resetPersistence = vi.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'failed-precondition' }));
    await signOutAndClear({ signOut: vi.fn().mockResolvedValue(), localStorage: ls, resetPersistence });
    expect(ls.getItem('canvas_layout_v1')).toBeNull();
    expect(resetPersistence).toHaveBeenCalled();
  });

  it('clears local data even when signOut throws', async () => {
    const ls = new FakeLocalStorage();
    ls.setItem('comments_v1_cache', 'x');
    await expect(signOutAndClear({
      signOut: vi.fn().mockRejectedValue(new Error('net')),
      localStorage: ls,
      resetPersistence: vi.fn(),
    })).rejects.toThrow('net');
    expect(ls.getItem('comments_v1_cache')).toBeNull();
  });

  it('keeps the offline cache when writes have not synced yet', async () => {
    const ls = new FakeLocalStorage();
    ls.setItem('canvas_layout_v1', 'x');
    const resetPersistence = vi.fn().mockResolvedValue();
    const signOut = vi.fn().mockResolvedValue();
    await signOutAndClear({ signOut, localStorage: ls, resetPersistence, waitForSync: async () => false });
    expect(resetPersistence).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalled();
    expect(ls.getItem('canvas_layout_v1')).toBeNull();
  });

  it('clears the offline cache when all writes have synced', async () => {
    const resetPersistence = vi.fn().mockResolvedValue();
    await signOutAndClear({ signOut: vi.fn().mockResolvedValue(), localStorage: new FakeLocalStorage(), resetPersistence, waitForSync: async () => true });
    expect(resetPersistence).toHaveBeenCalled();
  });

  it('finishes when the persistence reset never settles', async () => {
    const result = await Promise.race([
      signOutAndClear({
        signOut: vi.fn().mockResolvedValue(),
        localStorage: new FakeLocalStorage(),
        resetPersistence: () => new Promise(() => {}),
        resetTimeoutMs: 10,
      }).then(() => 'done'),
      new Promise((resolve) => setTimeout(() => resolve('hung'), 200)),
    ]);
    expect(result).toBe('done');
  });
  it('clearLocalUserData removes the Review category filter (M6)', () => {
    const ls = new FakeLocalStorage();
    ls.setItem('review_category_filter_v1', '["Work"]');
    ls.setItem('capture_feed_category_v1', 'Work');
    clearLocalUserData(ls);
    expect(ls.getItem('review_category_filter_v1')).toBeNull();
    expect(ls.getItem('capture_feed_category_v1')).toBeNull();
  });

  it('signOutAndClear tells other tabs with the sign-out signal key', async () => {
    const ls = new FakeLocalStorage();
    await signOutAndClear({ signOut: vi.fn().mockResolvedValue(), localStorage: ls, resetPersistence: vi.fn().mockResolvedValue() });
    expect(SIGN_OUT_SIGNAL_KEY).toBe('bot_signed_out_at');
    expect(Number(ls.getItem(SIGN_OUT_SIGNAL_KEY))).toBeGreaterThan(0);
  });

  describe('watchSignOutFromOtherTabs', () => {
    const storageEvent = (key) => Object.assign(new Event('storage'), { key });

    it('calls onSignedOut when another tab signs out', () => {
      const win = new EventTarget();
      const onSignedOut = vi.fn();
      watchSignOutFromOtherTabs({ window: win, onSignedOut });
      win.dispatchEvent(storageEvent('bot_signed_out_at'));
      expect(onSignedOut).toHaveBeenCalledTimes(1);
    });

    it('ignores other storage keys', () => {
      const win = new EventTarget();
      const onSignedOut = vi.fn();
      watchSignOutFromOtherTabs({ window: win, onSignedOut });
      win.dispatchEvent(storageEvent('bot_theme_v1'));
      expect(onSignedOut).not.toHaveBeenCalled();
    });

    it('stops after the returned function runs', () => {
      const win = new EventTarget();
      const onSignedOut = vi.fn();
      const stop = watchSignOutFromOtherTabs({ window: win, onSignedOut });
      stop();
      win.dispatchEvent(storageEvent('bot_signed_out_at'));
      expect(onSignedOut).not.toHaveBeenCalled();
    });
  });

  it('account.js does not load the Firestore module at start (M5)', () => {
    const root = resolve(__dirname, '../..');
    const account = readFileSync(resolve(root, 'src/js/account.js'), 'utf8');
    expect(account).not.toContain('active-storage.js');
    const persistence = readFileSync(resolve(root, 'src/lib/storage/persistence.js'), 'utf8');
    expect(persistence).not.toMatch(/^import .*from '\.\/index\.js'/m);
  });
});
