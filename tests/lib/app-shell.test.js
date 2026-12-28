// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { initAppShell, onDomReady } from '../../src/lib/app-shell.js';

function makeDeps(overrides = {}) {
  return {
    isDemo: () => false,
    ensureAuthSession: vi.fn(async () => ({ uid: 'u1' })),
    redirect: vi.fn(),
    initThemeToggle: vi.fn(),
    injectDemoBanner: vi.fn(),
    markDemoNav: vi.fn(),
    clearLocalUserData: vi.fn(),
    watchSignOutFromOtherTabs: vi.fn(() => () => {}),
    createSyncStatus: vi.fn(() => ({ update: vi.fn(async () => {}), stop: vi.fn() })),
    waitForPendingWrites: vi.fn(async () => {}),
    initCommandPaletteTrigger: vi.fn(() => () => {}),
    window,
    ...overrides,
  };
}

describe('initAppShell', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="sidebarSync"></div>';
  });

  it('sends a signed-out visitor to sign-in and clears local user data', async () => {
    const deps = makeDeps({ ensureAuthSession: vi.fn(async () => null) });
    const result = await initAppShell({ page: 'review', deps });
    expect(deps.redirect).toHaveBeenCalledWith('/signin.html');
    expect(deps.clearLocalUserData).toHaveBeenCalled();
    expect(deps.initCommandPaletteTrigger).not.toHaveBeenCalled();
    expect(result).toEqual({ user: null, demo: false });
  });

  it('sends the visitor to sign-in when the auth check throws', async () => {
    const deps = makeDeps({ ensureAuthSession: vi.fn(async () => { throw new Error('AUTH_REQUIRED'); }) });
    await initAppShell({ page: 'review', deps });
    expect(deps.redirect).toHaveBeenCalledWith('/signin.html');
  });

  it('never sends a demo visitor to sign-in', async () => {
    const deps = makeDeps({ isDemo: () => true });
    const result = await initAppShell({ page: 'review', deps });
    expect(deps.ensureAuthSession).not.toHaveBeenCalled();
    expect(deps.redirect).not.toHaveBeenCalled();
    expect(deps.injectDemoBanner).toHaveBeenCalled();
    expect(deps.markDemoNav).toHaveBeenCalled();
    expect(deps.initCommandPaletteTrigger).toHaveBeenCalledWith(expect.objectContaining({ page: 'review' }));
    expect(deps.createSyncStatus).toHaveBeenCalledWith(expect.objectContaining({ demo: true }));
    expect(result).toEqual({ user: null, demo: true });
  });

  it('returns the signed-in user and wires the theme toggle and the sign-out watch', async () => {
    const deps = makeDeps();
    const result = await initAppShell({ page: 'review', deps });
    expect(result).toEqual({ user: { uid: 'u1' }, demo: false });
    expect(deps.initThemeToggle).toHaveBeenCalled();
    expect(deps.initCommandPaletteTrigger).toHaveBeenCalledWith(expect.objectContaining({ page: 'review' }));
    expect(deps.redirect).not.toHaveBeenCalled();
    const { onSignedOut } = deps.watchSignOutFromOtherTabs.mock.calls[0][0];
    onSignedOut();
    expect(deps.redirect).toHaveBeenCalledWith('/signin.html');
  });

  it('starts the sync status on #sidebarSync with the pending-writes check', async () => {
    const deps = makeDeps();
    await initAppShell({ page: 'review', deps });
    const args = deps.createSyncStatus.mock.calls[0][0];
    expect(args.element).toBe(document.getElementById('sidebarSync'));
    expect(args.waitForPendingWrites).toBe(deps.waitForPendingWrites);
  });

  it('does not check pending writes when trackPendingWrites is false', async () => {
    const deps = makeDeps();
    await initAppShell({ page: 'account', trackPendingWrites: false, deps });
    expect(deps.createSyncStatus.mock.calls[0][0].waitForPendingWrites).toBeNull();
  });

  it('does not redirect a signed-out visitor when auth is not required', async () => {
    const deps = makeDeps({ ensureAuthSession: vi.fn(async () => null) });
    const result = await initAppShell({ page: 'signin', requireAuth: false, deps });
    expect(deps.redirect).not.toHaveBeenCalled();
    expect(result).toEqual({ user: null, demo: false });
  });

  it('works on a page with no #sidebarSync element', async () => {
    document.body.innerHTML = '';
    const deps = makeDeps();
    await expect(initAppShell({ page: 'review', deps })).resolves.toEqual({ user: { uid: 'u1' }, demo: false });
    expect(deps.createSyncStatus).not.toHaveBeenCalled();
  });
});

describe('onDomReady', () => {
  it('runs fn after the calling page module finishes its top-level code when the document is parsed', async () => {
    // Module scripts run while readyState is 'interactive'. A page calls
    // onDomReady() and declares more constants below it, which fn uses.
    for (const readyState of ['interactive', 'complete']) {
      const fakeDoc = { readyState, addEventListener: vi.fn() };
      let seen;
      (() => {
        onDomReady(() => { seen = later; }, fakeDoc);
        const later = 'ready';
      })();
      expect(seen, readyState).toBeUndefined();
      await Promise.resolve();
      expect(seen, readyState).toBe('ready');
      expect(fakeDoc.addEventListener).not.toHaveBeenCalled();
    }
  });

  it('waits for DOMContentLoaded when document is still loading', () => {
    const fn = vi.fn();
    let listener = null;
    const fakeDoc = {
      readyState: 'loading',
      addEventListener: vi.fn((event, cb) => {
        if (event === 'DOMContentLoaded') listener = cb;
      }),
    };
    onDomReady(fn, fakeDoc);
    expect(fn).not.toHaveBeenCalled();
    listener();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
