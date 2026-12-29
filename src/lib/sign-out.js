// Sign-out cleanup: remove every per-user cache, so the next person who
// signs in on this browser does not see the previous user's data.

// localStorage keys that hold one user's data. bot_theme_v1 is a device
// preference and stays.
export const USER_DATA_KEYS = [
  'ideas_v1_cache',          // legacy, no longer written
  'ideas_start_v1',
  'canvas_layout_v1',
  'comments_v1_cache',
  'category_settings_v1',
  'category_settings_v1_ts',
  'category_usage_v1',
  'ideas_mutation_queue_v1', // legacy write queue
  'review_category_filter_v1',
  'capture_feed_category_v1',
];

// signOutAndClear writes Date.now() here. Other tabs get a 'storage' event
// and leave the signed-in pages (see watchSignOutFromOtherTabs).
export const SIGN_OUT_SIGNAL_KEY = 'bot_signed_out_at';

/**
 * Call onSignedOut() when another tab of this browser signs out.
 * @returns {() => void} stops watching
 */
export function watchSignOutFromOtherTabs({ window, onSignedOut }) {
  const handler = (event) => {
    if (event.key === SIGN_OUT_SIGNAL_KEY) onSignedOut();
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

export function clearLocalUserData(localStorage) {
  for (const key of USER_DATA_KEYS) {
    localStorage.removeItem(key);
  }
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Sign out, then clear local caches and the Firestore IndexedDB cache.
 *
 * - waitForSync() runs first, while the user is still signed in. If it
 *   reports unsynced writes (e.g. offline edits), the IndexedDB cache is
 *   kept, because it holds the only copy of those writes; they sync when
 *   this user signs in again. Queries are filtered by userId, so another
 *   user does not see them.
 * - Local caches are cleared even when signOut() throws.
 * - A failed or hung persistence reset (another tab, a blocked IndexedDB
 *   delete) is logged and never stops sign-out.
 */
export async function signOutAndClear({
  signOut,
  localStorage,
  resetPersistence,
  waitForSync = async () => true,
  resetTimeoutMs = 3000,
}) {
  let synced = false;
  try {
    synced = await waitForSync();
  } catch (error) {
    console.warn('[sign-out] Could not check for unsynced writes:', error);
  }

  try {
    await signOut();
  } finally {
    clearLocalUserData(localStorage);
    try {
      localStorage.setItem(SIGN_OUT_SIGNAL_KEY, String(Date.now()));
    } catch {
      // storage full or blocked: other tabs find out on their next auth check
    }
    if (!synced) {
      console.warn('[sign-out] Unsynced writes remain; keeping the Firestore offline cache.');
    } else {
      try {
        await withTimeout(resetPersistence(), resetTimeoutMs);
      } catch (error) {
        console.warn('[sign-out] Could not clear the Firestore offline cache:', error);
      }
    }
  }
}
