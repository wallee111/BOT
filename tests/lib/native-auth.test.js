import { describe, it, expect, vi } from 'vitest';
import { createNativeAuthBridge } from '../../src/lib/native-auth.js';

describe('native-auth bridge (Capacitor iOS + Web Google & Sign in with Apple)', () => {
  function makeDeps(overrides = {}) {
    const fakeAuth = { currentUser: null };
    const plugin = {
      signInWithGoogle: vi.fn(async () => ({
        credential: { idToken: 'google-id-token', accessToken: 'google-access-token' },
      })),
      signInWithApple: vi.fn(async () => ({
        credential: { idToken: 'apple-id-token', nonce: 'raw-nonce-123' },
        user: { displayName: 'Will Do' },
      })),
      signOut: vi.fn(async () => {}),
    };

    return {
      auth: fakeAuth,
      isNative: () => true,
      loadNativePlugin: vi.fn(async () => plugin),
      plugin,
      signInWithCredential: vi.fn(async (_auth, cred) => ({
        user: { uid: 'u-1', displayName: '', providerData: [], _cred: cred },
      })),
      signInWithPopup: vi.fn(async (_auth, provider) => ({
        user: { uid: 'u-web', displayName: 'Web User', _provider: provider },
      })),
      updateProfile: vi.fn(async (user, profile) => {
        Object.assign(user, profile);
      }),
      signOut: vi.fn(async () => {}),
      makeGoogleCredential: vi.fn((idToken, accessToken) => ({
        providerId: 'google.com',
        idToken,
        accessToken,
      })),
      makeAppleCredential: vi.fn(({ idToken, rawNonce }) => ({
        providerId: 'apple.com',
        idToken,
        rawNonce,
      })),
      makeGoogleWebProvider: vi.fn(() => ({ providerId: 'google.com' })),
      makeAppleWebProvider: vi.fn(() => ({ providerId: 'apple.com' })),
      ...overrides,
    };
  }

  it('uses Capacitor FirebaseAuthentication skipNativeAuth + signInWithCredential for Google on native iOS', async () => {
    const deps = makeDeps();
    const bridge = createNativeAuthBridge(deps);

    const user = await bridge.signInWithGoogle();
    expect(deps.plugin.signInWithGoogle).toHaveBeenCalledWith({ skipNativeAuth: true });
    expect(deps.makeGoogleCredential).toHaveBeenCalledWith(
      'google-id-token',
      'google-access-token'
    );
    expect(deps.signInWithCredential).toHaveBeenCalledTimes(1);
    expect(user.uid).toBe('u-1');
  });

  it('uses Capacitor FirebaseAuthentication skipNativeAuth + signInWithCredential for Apple on native iOS and persists first-time displayName', async () => {
    const deps = makeDeps();
    const bridge = createNativeAuthBridge(deps);

    const user = await bridge.signInWithApple();
    expect(deps.plugin.signInWithApple).toHaveBeenCalledWith({ skipNativeAuth: true });
    expect(deps.makeAppleCredential).toHaveBeenCalledWith({
      idToken: 'apple-id-token',
      rawNonce: 'raw-nonce-123',
    });
    expect(deps.signInWithCredential).toHaveBeenCalledTimes(1);
    expect(deps.updateProfile).toHaveBeenCalledWith(user, { displayName: 'Will Do' });
    expect(user.displayName).toBe('Will Do');
  });

  it('uses signInWithPopup on web for both Google and Apple without loading the native Capacitor plugin', async () => {
    const deps = makeDeps({ isNative: () => false });
    const bridge = createNativeAuthBridge(deps);

    const gUser = await bridge.signInWithGoogle();
    expect(deps.loadNativePlugin).not.toHaveBeenCalled();
    expect(deps.signInWithPopup).toHaveBeenCalledTimes(1);
    expect(gUser.uid).toBe('u-web');

    const aUser = await bridge.signInWithApple();
    expect(deps.loadNativePlugin).not.toHaveBeenCalled();
    expect(deps.signInWithPopup).toHaveBeenCalledTimes(2);
    expect(aUser.uid).toBe('u-web');
  });

  it('signs out of Firebase JS Auth and also signs out of the native plugin on Capacitor', async () => {
    const deps = makeDeps();
    const bridge = createNativeAuthBridge(deps);

    await bridge.signOutUser();
    expect(deps.signOut).toHaveBeenCalledWith(deps.auth);
    expect(deps.plugin.signOut).toHaveBeenCalledTimes(1);
  });
});
