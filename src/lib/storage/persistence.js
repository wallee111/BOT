// Firestore offline-cache helpers for the sign-out flow.
// They load the storage module only when called, so a page that uses them
// (account.html) does not load Firestore at start. Page modules import this
// file, never ./index.js (tests/lib/no-direct-storage-imports.test.js).

export async function resetLocalPersistence() {
  const storageModule = await import('./index.js');
  return storageModule.resetLocalPersistence();
}

export async function waitForPendingWritesWithin(ms = 2000) {
  const storageModule = await import('./index.js');
  return storageModule.waitForPendingWritesWithin(ms);
}

export async function waitForAllPendingWrites() {
  const storageModule = await import('./index.js');
  return storageModule.waitForAllPendingWrites();
}
