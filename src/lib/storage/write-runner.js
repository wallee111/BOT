// Runs domain writes against the Firestore SDK.
//
// The SDK's persistent cache is the offline layer: a write is applied to the
// local cache at once, kept in IndexedDB while offline and sent on reconnect.
// So run() applies the change in memory, starts the SDK write and returns
// without waiting for the server — saving never waits on the network.
// A write the server rejects is reported through WRITE_FAILED_EVENT; the next
// snapshot then reverts the local change.

export const WRITE_FAILED_EVENT = 'bot:write-failed';
// Sent when a write starts, so the sync status can show "Saving…".
export const WRITE_STARTED_EVENT = 'bot:write-started';

// Queue written by the previous app version (localStorage, all domains).
export const LEGACY_QUEUE_KEY = 'ideas_mutation_queue_v1';

export function createWriteRunner(deps) {
  const { localStorage, auth, emitEvent } = deps;
  const executors = {};

  function register(type, executor) { executors[type] = executor; }

  function reportFailure(type, error) {
    console.error(`[storage] Write failed (${type})`, error);
    emitEvent(WRITE_FAILED_EVENT, { type, code: error?.code || null });
  }

  function start(type, payload) {
    // Executors are async, so the SDK call inside them happens synchronously
    // here and write order is preserved.
    executors[type](payload).catch(error => reportFailure(type, error));
  }

  async function run({ type, payload, applyLocal }) {
    if (!type || typeof executors[type] !== 'function') {
      throw new Error(`Unsupported mutation type: ${type}`);
    }
    applyLocal?.();
    start(type, payload);
    emitEvent(WRITE_STARTED_EVENT, { type });
    return { queued: false };
  }

  // One-time hand-over of the old localStorage queue to the SDK. Entries for
  // the signed-in user are replayed; entries for another user stay until
  // that user signs in (sign-out clean-up removes them on shared devices).
  async function replayLegacyQueue() {
    let queue;
    try {
      queue = JSON.parse(localStorage.getItem(LEGACY_QUEUE_KEY) || '[]');
    } catch {
      queue = [];
    }
    if (!Array.isArray(queue) || queue.length === 0) {
      localStorage.removeItem(LEGACY_QUEUE_KEY);
      return 0;
    }

    const userId = await auth.getCurrentUserId();
    if (!userId) return 0;

    const mine = queue.filter(entry => !entry.userId || entry.userId === userId);
    const others = queue.filter(entry => entry.userId && entry.userId !== userId);

    for (const entry of mine) {
      if (typeof executors[entry.type] !== 'function') {
        console.warn('[storage] Skipping unknown legacy mutation', entry.type);
        continue;
      }
      start(entry.type, entry.payload);
    }

    if (others.length) {
      localStorage.setItem(LEGACY_QUEUE_KEY, JSON.stringify(others));
    } else {
      localStorage.removeItem(LEGACY_QUEUE_KEY);
    }
    return mine.length;
  }

  return { register, run, replayLegacyQueue };
}
