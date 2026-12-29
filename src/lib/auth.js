// Authentication module for Web (PWA) and native iOS (Capacitor)
import {
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  onAuthStateChanged,
  deleteUser,
} from 'firebase/auth';
import { app } from './firebase.js';
import { createNativeAuthBridge, isNativePlatform } from './native-auth.js';

// Pages with a button that opens a Google or Apple popup
const POPUP_PAGES = ['/signin.html', '/account.html'];

function createFirebaseAuthInstance() {
  if (isNativePlatform()) {
    try {
      return initializeAuth(app, {
        persistence: indexedDBLocalPersistence,
      });
    } catch {
      return getAuth(app);
    }
  }
  // getAuth() includes the popup helper. On phones, the helper loads a Google
  // frame from the network before Firebase says who the user is, which makes
  // each page wait. The popup pages keep it: Safari blocks a popup that opens
  // late, so the helper must be ready before the tap.
  if (POPUP_PAGES.includes(globalThis.location?.pathname)) return getAuth(app);
  // The same places and order as getAuth(), so people stay signed in
  return initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
  });
}

const auth = createFirebaseAuthInstance();
const authBridge = createNativeAuthBridge({ auth });

let currentUser = null;
let authInitPromise = null;

function waitForAuthState() {
  if (authInitPromise) return authInitPromise;
  authInitPromise = new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, (user) => {
      currentUser = user || null;
      unsub();
      resolve(currentUser);
    });
  });
  return authInitPromise;
}

const startupInitPromise = waitForAuthState();

export async function ensureAuthSession({ requireAuth = false } = {}) {
  await startupInitPromise;
  const existing = auth.currentUser || currentUser;
  if (existing || !requireAuth) {
    return existing ?? null;
  }
  throw new Error('AUTH_REQUIRED');
}

export async function getCurrentUser() {
  await startupInitPromise;
  const user = auth.currentUser || currentUser;
  return user ?? null;
}

export async function getCurrentUserId() {
  const user = await getCurrentUser();
  return user?.uid ?? null;
}

export async function getCurrentUserProfile() {
  const user = await getCurrentUser();
  if (!user) return null;
  return {
    uid: user.uid,
    displayName: user.displayName || '',
    email: user.email || user.providerData?.[0]?.email || '',
    photoURL: user.photoURL || '',
  };
}

export async function signInWithGoogle() {
  if (auth.currentUser) return auth.currentUser;
  const user = await authBridge.signInWithGoogle();
  currentUser = user;
  return user;
}

export async function signInWithApple() {
  if (auth.currentUser) return auth.currentUser;
  const user = await authBridge.signInWithApple();
  currentUser = user;
  return user;
}

export async function reauthenticateCurrentUser() {
  const user = auth.currentUser || (await getCurrentUser());
  await authBridge.reauthenticateUser(user);
  return auth.currentUser || user;
}

export async function deleteCurrentAuthUser() {
  const user = auth.currentUser || (await getCurrentUser());
  if (!user) throw new Error('No authenticated user');
  await deleteUser(user);
  currentUser = null;
}

export async function signOutUser() {
  await authBridge.signOutUser();
  currentUser = null;
}

export function onAuthChange(callback) {
  return onAuthStateChanged(auth, callback);
}

export { auth };
