import { describe, it, expect, vi } from 'vitest';

// Capacitor's registerPlugin() returns a Proxy that answers every property,
// including `then`, with a method wrapper. `then` is not a native method, so
// it never calls resolve/reject. A promise that resolves with this Proxy
// therefore never settles. This mock copies that behaviour.
const nativeMethods = {
  signInWithGoogle: vi.fn(async () => ({ credential: { idToken: 'g-id', accessToken: 'g-at' } })),
  signInWithApple: vi.fn(async () => ({ credential: { idToken: 'a-id', nonce: 'n' }, user: {} })),
  signOut: vi.fn(async () => {}),
};
const capacitorLikeProxy = new Proxy({}, {
  get(_, prop) {
    if (prop in nativeMethods) return nativeMethods[prop];
    return () => Promise.reject(new Error(`FirebaseAuthentication.${String(prop)}() is not implemented on ios`));
  },
});
vi.mock('@capacitor-firebase/authentication', () => ({ FirebaseAuthentication: capacitorLikeProxy }));

const { createNativeAuthBridge } = await import('../../src/lib/native-auth.js');

const settlesWithin = (promise, ms = 500) => Promise.race([
  promise.then(() => 'settled', () => 'settled'),
  new Promise(resolve => setTimeout(() => resolve('hung'), ms)),
]);

describe('native-auth default plugin loader', () => {
  const deps = () => ({
    auth: {},
    isNative: () => true,
    signInWithCredential: vi.fn(async () => ({ user: { uid: 'u-1', displayName: 'x' } })),
    makeGoogleCredential: vi.fn(() => ({})),
    makeAppleCredential: vi.fn(() => ({})),
    signOut: vi.fn(async () => {}),
  });

  it('Google sign-in on native settles when the plugin is a Capacitor Proxy (thenable)', async () => {
    const bridge = createNativeAuthBridge(deps());
    expect(await settlesWithin(bridge.signInWithGoogle())).toBe('settled');
    expect(nativeMethods.signInWithGoogle).toHaveBeenCalledWith({ skipNativeAuth: true });
  });

  it('Apple sign-in and sign-out on native also settle with the Capacitor Proxy', async () => {
    const bridge = createNativeAuthBridge(deps());
    expect(await settlesWithin(bridge.signInWithApple())).toBe('settled');
    expect(await settlesWithin(bridge.signOutUser())).toBe('settled');
    expect(nativeMethods.signOut).toHaveBeenCalled();
  });
});
