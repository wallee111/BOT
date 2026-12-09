import {
  GoogleAuthProvider,
  OAuthProvider,
  signInWithCredential as firebaseSignInWithCredential,
  signInWithPopup as firebaseSignInWithPopup,
  reauthenticateWithCredential as firebaseReauthenticateWithCredential,
  reauthenticateWithPopup as firebaseReauthenticateWithPopup,
  updateProfile as firebaseUpdateProfile,
  signOut as firebaseSignOut,
} from 'firebase/auth';

export function isNativePlatform() {
  try {
    return Boolean(globalThis.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

// Capacitor's plugin object is a Proxy that answers every property, even
// `then`. An async function that returns it makes the caller's promise wait
// on that fake `then`, which never resolves, so sign-in hangs forever.
// Return a plain object with only the methods this bridge uses.
async function defaultLoadNativePlugin() {
  const { FirebaseAuthentication: plugin } = await import('@capacitor-firebase/authentication');
  return {
    signInWithGoogle: (options) => plugin.signInWithGoogle(options),
    signInWithApple: (options) => plugin.signInWithApple(options),
    signOut: () => plugin.signOut(),
  };
}

function defaultMakeGoogleWebProvider() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

function defaultMakeAppleWebProvider() {
  const provider = new OAuthProvider('apple.com');
  provider.addScope('email');
  provider.addScope('name');
  return provider;
}

function defaultMakeGoogleCredential(idToken, accessToken) {
  return GoogleAuthProvider.credential(idToken || null, accessToken || null);
}

function defaultMakeAppleCredential({ idToken, rawNonce }) {
  const provider = new OAuthProvider('apple.com');
  return provider.credential({
    idToken,
    ...(rawNonce ? { rawNonce } : {}),
  });
}

export function createNativeAuthBridge({
  auth,
  isNative = isNativePlatform,
  loadNativePlugin = defaultLoadNativePlugin,
  signInWithCredential = firebaseSignInWithCredential,
  signInWithPopup = firebaseSignInWithPopup,
  reauthenticateWithCredential = firebaseReauthenticateWithCredential,
  reauthenticateWithPopup = firebaseReauthenticateWithPopup,
  updateProfile = firebaseUpdateProfile,
  signOut = firebaseSignOut,
  makeGoogleCredential = defaultMakeGoogleCredential,
  makeAppleCredential = defaultMakeAppleCredential,
  makeGoogleWebProvider = defaultMakeGoogleWebProvider,
  makeAppleWebProvider = defaultMakeAppleWebProvider,
} = {}) {
  async function signInWithGoogle() {
    if (isNative()) {
      const plugin = await loadNativePlugin();
      const result = await plugin.signInWithGoogle({ skipNativeAuth: true });
      const idToken = result?.credential?.idToken;
      const accessToken = result?.credential?.accessToken;
      if (!idToken && !accessToken) {
        const err = new Error('Google Sign-In did not return a credential');
        err.code = 'auth/missing-credential';
        throw err;
      }
      const credential = makeGoogleCredential(idToken, accessToken);
      const userCred = await signInWithCredential(auth, credential);
      return userCred.user;
    }

    const result = await signInWithPopup(auth, makeGoogleWebProvider());
    return result.user;
  }

  async function signInWithApple() {
    if (isNative()) {
      const plugin = await loadNativePlugin();
      const result = await plugin.signInWithApple({ skipNativeAuth: true });
      const idToken = result?.credential?.idToken;
      const rawNonce = result?.credential?.nonce;
      if (!idToken) {
        const err = new Error('Apple Sign-In did not return an identity token');
        err.code = 'auth/missing-credential';
        throw err;
      }
      const credential = makeAppleCredential({ idToken, rawNonce });
      const userCred = await signInWithCredential(auth, credential);

      // Apple only sends the user's full name on the VERY FIRST authorization.
      const firstLoginName = (result?.user?.displayName || '').trim();
      if (firstLoginName && !userCred.user?.displayName) {
        try {
          await updateProfile(userCred.user, { displayName: firstLoginName });
        } catch (profileErr) {
          console.warn('[native-auth] Could not persist Apple displayName:', profileErr);
        }
      }
      return userCred.user;
    }

    const result = await signInWithPopup(auth, makeAppleWebProvider());
    return result.user;
  }

  async function reauthenticateUser(user) {
    if (!user) throw new Error('No authenticated user to reauthenticate');
    const primaryProvider =
      user.providerData?.find((p) => p?.providerId === 'apple.com' || p?.providerId === 'google.com')
        ?.providerId || 'google.com';

    if (isNative()) {
      const plugin = await loadNativePlugin();
      if (primaryProvider === 'apple.com') {
        const res = await plugin.signInWithApple({ skipNativeAuth: true });
        const cred = makeAppleCredential({
          idToken: res?.credential?.idToken,
          rawNonce: res?.credential?.nonce,
        });
        await reauthenticateWithCredential(user, cred);
        return;
      }
      const res = await plugin.signInWithGoogle({ skipNativeAuth: true });
      const cred = makeGoogleCredential(
        res?.credential?.idToken,
        res?.credential?.accessToken
      );
      await reauthenticateWithCredential(user, cred);
      return;
    }

    const webProvider =
      primaryProvider === 'apple.com' ? makeAppleWebProvider() : makeGoogleWebProvider();
    await reauthenticateWithPopup(user, webProvider);
  }

  async function signOutUser() {
    await signOut(auth);
    if (isNative()) {
      try {
        const plugin = await loadNativePlugin();
        await plugin.signOut();
      } catch (err) {
        console.warn('[native-auth] Native plugin signOut warning:', err);
      }
    }
  }

  return {
    signInWithGoogle,
    signInWithApple,
    reauthenticateUser,
    signOutUser,
  };
}
