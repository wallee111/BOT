// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/lib/storage/index.js', () => ({ storage: { kind: 'prod' } }));

describe('getActiveStorage', () => {
  it('returns demo storage in demo mode', async () => {
    sessionStorage.setItem('bot_demo_mode', 'true');
    const { getActiveStorage } = await import('../../src/lib/storage/active-storage.js');
    const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    expect(getActiveStorage()).toBe(getDemoStorage());
  });

  it('returns prod storage otherwise', async () => {
    sessionStorage.removeItem('bot_demo_mode');
    const { getActiveStorage } = await import('../../src/lib/storage/active-storage.js');
    expect(getActiveStorage()).toEqual({ kind: 'prod' });
  });
});
