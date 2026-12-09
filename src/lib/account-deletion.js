import {
  getCurrentUser,
  reauthenticateCurrentUser,
  deleteCurrentAuthUser,
} from './auth.js';
import { clearLocalUserData, SIGN_OUT_SIGNAL_KEY } from './sign-out.js';

const USER_SCOPED_COLLECTIONS = [
  'notes',
  'noteFolders',
  'categorySettings',
  'todos',
];

const RECENT_LOGIN_MAX_AGE_MS = 4 * 60 * 1000;

function isSessionStale(user) {
  const lastSignIn = user?.metadata?.lastSignInTime;
  if (!lastSignIn) return false;
  const parsed = Date.parse(lastSignIn);
  if (Number.isNaN(parsed)) return false;
  return Date.now() - parsed > RECENT_LOGIN_MAX_AGE_MS;
}

export async function deleteAccountAndData({
  uid,
  user = null,
  firestore = null,
  localStorage = globalThis.localStorage,
  deleteAuthUser = deleteCurrentAuthUser,
  reauthenticate = reauthenticateCurrentUser,
  resetPersistence = null,
  waitForSync = null,
} = {}) {
  const resolvedUser = user || (uid ? null : await getCurrentUser());
  const targetUid = uid || resolvedUser?.uid;
  if (!targetUid) {
    throw new Error('Cannot delete account: no authenticated user');
  }

  let fs = firestore;
  let resetFn = resetPersistence;
  let syncFn = waitForSync;

  if (!fs || !resetFn) {
    const storageMod = await import('./storage/index.js');
    if (!fs) fs = storageMod.getFirestoreAdapter();
    if (!resetFn) resetFn = storageMod.resetLocalPersistence;
    if (!syncFn) syncFn = () => storageMod.waitForPendingWritesWithin(3000);
  }

  // Proactively refresh credentials before deleting data if session is >4m old
  if (resolvedUser && isSessionStale(resolvedUser)) {
    await reauthenticate();
  }

  // 1. Delete ideas/{ideaId}/comments FIRST (while parent idea doc still exists
  //    so ownsParentIdea() in firestore.rules authorizes each comment delete),
  //    then delete the parent idea doc.
  const ideasColl = fs.collection('ideas');
  const ideasSnap = await fs.getDocs(
    fs.query(ideasColl, fs.where('userId', '==', targetUid))
  );

  for (const ideaDoc of ideasSnap.docs) {
    const commentsColl = fs.collection(`ideas/${ideaDoc.id}/comments`);
    const commentsSnap = await fs.getDocs(commentsColl);
    for (const commentDoc of commentsSnap.docs) {
      await fs.deleteDoc(fs.doc(commentsColl, commentDoc.id));
    }
    await fs.deleteDoc(fs.doc(ideasColl, ideaDoc.id));
  }

  // 2. Delete all remaining user-scoped collections
  for (const collName of USER_SCOPED_COLLECTIONS) {
    const collRef = fs.collection(collName);
    const snap = await fs.getDocs(
      fs.query(collRef, fs.where('userId', '==', targetUid))
    );
    for (const d of snap.docs) {
      await fs.deleteDoc(fs.doc(collRef, d.id));
    }
  }

  // 3. Delete canvasLayouts/{uid}
  await fs.deleteDoc(fs.doc('canvasLayouts', targetUid));

  if (syncFn) {
    try {
      await syncFn();
    } catch {
      // best effort
    }
  }

  // 4. Delete Firebase Auth account (reauthenticating and retrying if required)
  try {
    await deleteAuthUser();
  } catch (err) {
    if (err?.code === 'auth/requires-recent-login') {
      await reauthenticate();
      await deleteAuthUser();
    } else {
      throw err;
    }
  }

  // 5. Clear local caches, broadcast sign-out to sibling tabs, and wipe IndexedDB
  if (localStorage) {
    clearLocalUserData(localStorage);
    try {
      localStorage.setItem(SIGN_OUT_SIGNAL_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  }

  if (resetFn) {
    try {
      await resetFn();
    } catch (err) {
      console.warn('[account-deletion] Could not clear local Firestore cache:', err);
    }
  }
}
