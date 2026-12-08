// The one place that decides between demo and production storage.
// Dynamic import() ensures Demo Mode never downloads or boots Firestore
// IndexedDB, and signed-in Production pages never download seed-data.js.
import { isDemo } from '../demo/demo-mode.js';

const activeStorage = isDemo()
  ? (await import('../demo/demo-storage.js')).getDemoStorage()
  : (await import('./index.js')).getProdStorage();

export function getActiveStorage() {
  return activeStorage;
}

// Firestore offline-cache helpers live in ./persistence.js (loaded lazily).
export { resetLocalPersistence, waitForPendingWritesWithin } from './persistence.js';
