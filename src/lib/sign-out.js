// Sign-out cleanup: remove every per-user cache, so the next person who
// signs in on this browser does not see the previous user's data.

// localStorage keys that hold one user's data. bot_theme_v1 is a device
// preference and stays.
export const USER_DATA_KEYS = [
  'ideas_v1_cache',          // legacy, no longer written
  'canvas_layout_v1',
  'comments_v1_cache',
  'category_settings_v1',
  'category_settings_v1_ts',
  'category_usage_v1',
  'ideas_mutation_queue_v1', // legacy write queue
];

export function clearLocalUserData(localStorage) {
  for (const key of USER_DATA_KEYS) {
    localStorage.removeItem(key);
  }
}

/**
 * Sign out, then clear local caches and the Firestore IndexedDB cache.
 * Local caches are cleared even when signOut() throws. A failed persistence
 * reset (e.g. 'failed-precondition' while another tab still has Firestore
 * open) is logged and does not stop sign-out.
 */
export async function signOutAndClear({ signOut, localStorage, resetPersistence }) {
  try {
    await signOut();
  } finally {
    clearLocalUserData(localStorage);
    try {
      await resetPersistence();
    } catch (error) {
      console.warn('[sign-out] Could not clear the Firestore offline cache:', error);
    }
  }
}
