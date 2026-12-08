import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, getDocs, setDoc, deleteDoc, updateDoc,
  writeBatch, query, where, onSnapshot, deleteField, addDoc, orderBy, limit, Timestamp,
  terminate, clearIndexedDbPersistence, waitForPendingWrites,
} from 'firebase/firestore';
import { app } from '../firebase.js';
import { getCurrentUserId } from '../auth.js';
import { perfMonitor } from '../performance.js';
import { showToast } from '../toast.js';
import { createStorage } from './create-storage.js';
import { WRITE_FAILED_EVENT } from './write-runner.js';

// The SDK's IndexedDB cache is the single offline layer: it serves reads
// while offline, queues writes durably and replays them on reconnect. If
// IndexedDB is unavailable the SDK falls back to a memory cache on its own.
// This must be the first Firestore call for this app (no getFirestore before it).
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

// Wrap Firestore SDK into adapter
const firestoreAdapter = {
  collection: (name) => collection(db, name),
  doc: (collRef, id) => {
    if (typeof collRef === 'string') return doc(db, collRef, id);
    return id ? doc(collRef, id) : doc(collRef);
  },
  getDoc: (docRef) => getDoc(docRef),
  getDocs: (q) => getDocs(q),
  setDoc: (docRef, data, opts) => setDoc(docRef, data, opts),
  updateDoc: (docRef, data) => updateDoc(docRef, data),
  deleteDoc: (docRef) => deleteDoc(docRef),
  addDoc: (collRef, data) => addDoc(collRef, data),
  writeBatch: () => writeBatch(db),
  query: (collRef, ...constraints) => query(collRef, ...constraints),
  where: (field, op, value) => where(field, op, value),
  orderBy: (field, dir) => orderBy(field, dir),
  limit: (n) => limit(n),
  onSnapshot: (ref, cb, errCb) => onSnapshot(ref, cb, errCb),
  deleteField: () => deleteField(),
  Timestamp,
};

// Delete this browser's Firestore offline cache (used on sign-out).
// terminate() first: the cache can only be cleared while no instance is
// running. Rejects with 'failed-precondition' if another tab still has
// Firestore open; callers treat that as non-fatal.
export async function resetLocalPersistence() {
  await terminate(db);
  await clearIndexedDbPersistence(db);
}

// Resolves true when every local write has reached the server, or false
// when writes are still pending after `ms` (e.g. the device is offline).
export function waitForPendingWritesWithin(ms = 2000) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(false), ms); });
  return Promise.race([waitForPendingWrites(db).then(() => true), timeout])
    .finally(() => clearTimeout(timer));
}

// Resolves when every local write has reached the server (used by the
// sync status). Never resolves while offline.
export function waitForAllPendingWrites() {
  return waitForPendingWrites(db);
}

export const storage = createStorage({
  firestore: firestoreAdapter,
  auth: { getCurrentUserId },
  localStorage: window.localStorage,
  isOffline: () => navigator.onLine === false,
  perfMonitor,
  emitEvent: (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail })),
});

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // Writes no longer wait for the server, so a rejected write (rules,
  // validation) is reported here. The next snapshot reverts the local change.
  window.addEventListener(WRITE_FAILED_EVENT, () => {
    showToast('A change could not be saved. Please try again.', { tone: 'error' });
  });

  // One-time: replay writes left in the old localStorage queue by the
  // previous app version, so no unsynced offline edit is lost.
  setTimeout(() => {
    storage.replayLegacyQueue().catch(err =>
      console.warn('Legacy queue replay failed', err)
    );
  }, 1000);
}
