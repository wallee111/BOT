import { describe, it, expect, vi } from 'vitest';
import { USER_DATA_KEYS, clearLocalUserData, signOutAndClear } from '../../src/lib/sign-out.js';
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
});
