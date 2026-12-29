// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

const fb = vi.hoisted(() => ({
  getAuth: vi.fn(() => ({ currentUser: null })),
  initializeAuth: vi.fn(() => ({ currentUser: null })),
}));
vi.mock('firebase/auth', () => ({
  ...fb,
  indexedDBLocalPersistence: 'indexedDB',
  browserLocalPersistence: 'local',
  browserSessionPersistence: 'session',
  onAuthStateChanged: vi.fn(() => () => {}),
  deleteUser: vi.fn(),
}));
vi.mock('../../src/lib/firebase.js', () => ({ app: {} }));
vi.mock('../../src/lib/native-auth.js', () => ({ createNativeAuthBridge: () => ({}), isNativePlatform: () => false }));

async function openPage(path) {
  window.history.replaceState(null, '', path);
  vi.resetModules();
  await import('../../src/lib/auth.js');
}

// getAuth() includes the popup helper. On phones, that helper loads a Google
// frame from the network before Firebase says who the user is.
describe('sign-in start-up on the web', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['/', '/index.html', '/review.html', '/canvas.html?focus=1', '/notes.html'])('%s does not load the popup helper', async (path) => {
    await openPage(path);
    expect(fb.getAuth).not.toHaveBeenCalled();
    const [, options] = fb.initializeAuth.mock.calls[0];
    expect(options.popupRedirectResolver).toBeUndefined();
    // Same places and order as getAuth(), so people stay signed in
    expect(options.persistence).toEqual(['indexedDB', 'local', 'session']);
  });

  it.each(['/signin.html', '/account.html'])('%s loads it, because Safari blocks a popup that opens late', async (path) => {
    await openPage(path);
    expect(fb.getAuth).toHaveBeenCalledTimes(1);
  });
});
