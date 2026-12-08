// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

const prodInitSpy = vi.fn(() => ({ kind: 'prod' }));
const demoInitSpy = vi.fn(() => ({ kind: 'demo' }));

vi.mock('../../src/lib/storage/index.js', () => ({ getProdStorage: prodInitSpy }));
vi.mock('../../src/lib/demo/demo-storage.js', () => ({ getDemoStorage: demoInitSpy }));

describe('getActiveStorage dynamic isolation', () => {
  beforeEach(() => {
    vi.resetModules();
    prodInitSpy.mockClear();
    demoInitSpy.mockClear();
  });

  it('loads only demo storage in demo mode and never initializes prod Firestore', async () => {
    sessionStorage.setItem('bot_demo_mode', 'true');
    const { getActiveStorage } = await import('../../src/lib/storage/active-storage.js');
    expect(getActiveStorage()).toEqual({ kind: 'demo' });
    expect(demoInitSpy).toHaveBeenCalledTimes(1);
    expect(prodInitSpy).not.toHaveBeenCalled();
  });

  it('loads only prod storage when not in demo mode and never initializes demo storage', async () => {
    sessionStorage.removeItem('bot_demo_mode');
    const { getActiveStorage } = await import('../../src/lib/storage/active-storage.js');
    expect(getActiveStorage()).toEqual({ kind: 'prod' });
    expect(prodInitSpy).toHaveBeenCalledTimes(1);
    expect(demoInitSpy).not.toHaveBeenCalled();
  });
});
