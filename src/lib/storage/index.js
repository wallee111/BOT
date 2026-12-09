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

// Lazy singletons: importing this module has zero top-level side effects.
// Firestore IndexedDB and the 1 s legacy queue replay start only when
// getDb() or getProdStorage() is called.
let _db = null;
let _storage = null;
let _listenersBound = false;

export function getDb() {
  if (!_db) {
    _db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  }
  return _db;
}

function createFirestoreAdapter(db) {
  return {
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
}

export function getFirestoreAdapter() {
  return createFirestoreAdapter(getDb());
}

export function getProdStorage() {
  if (_storage) return _storage;
  const db = getDb();
  _storage = createStorage({
    firestore: createFirestoreAdapter(db),
    auth: { getCurrentUserId },
    localStorage: window.localStorage,
    isOffline: () => navigator.onLine === false,
    perfMonitor,
    emitEvent: (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail })),
  });

  if (!_listenersBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    _listenersBound = true;
    window.addEventListener(WRITE_FAILED_EVENT, () => {
      showToast('A change could not be saved. Please try again.', { tone: 'error' });
    });

    setTimeout(() => {
      _storage?.replayLegacyQueue().catch(err =>
        console.warn('Legacy queue replay failed', err)
      );
    }, 1000);
  }
  return _storage;
}

// Delete this browser's Firestore offline cache (used on sign-out).
export async function resetLocalPersistence() {
  const db = getDb();
  await terminate(db);
  await clearIndexedDbPersistence(db);
}

// Resolves true when every local write has reached the server, or false
// when writes are still pending after `ms` (e.g. the device is offline).
export function waitForPendingWritesWithin(ms = 2000) {
  const db = getDb();
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(false), ms); });
  return Promise.race([waitForPendingWrites(db).then(() => true), timeout])
    .finally(() => clearTimeout(timer));
}

// Resolves when every local write has reached the server (used by sync status).
export function waitForAllPendingWrites() {
  return waitForPendingWrites(getDb());
}
