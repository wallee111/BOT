// The one place that decides between demo and production storage.
// Page modules call getActiveStorage() and never import ./index.js directly
// (tests/lib/no-direct-storage-imports.test.js enforces this), so demo mode
// cannot reach Firestore by accident.
import { storage } from './index.js';
import { isDemo } from '../demo/demo-mode.js';
import { getDemoStorage } from '../demo/demo-storage.js';

export function getActiveStorage() {
  return isDemo() ? getDemoStorage() : storage;
}

// Firestore offline-cache helpers live in ./persistence.js (loaded lazily).
export { resetLocalPersistence, waitForPendingWritesWithin } from './persistence.js';
