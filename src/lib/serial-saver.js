// Runs saves one at a time, in order. A value that arrives while a save
// runs waits. For each key only the newest waiting value is saved: a save
// holds the whole document (one note), so an older waiting value of the
// same document is out of date. Values of other keys are all kept.

export function createSerialSaver(save) {
  let running = null;
  const waiting = new Map(); // key -> { value, waiters: [{ resolve, reject }] }

  function start(value) {
    running = (async () => {
      try {
        await save(value);
      } finally {
        running = null;
        const nextKey = waiting.keys().next();
        if (!nextKey.done) {
          const next = waiting.get(nextKey.value);
          waiting.delete(nextKey.value);
          start(next.value).then(
            () => next.waiters.forEach((w) => w.resolve()),
            (error) => next.waiters.forEach((w) => w.reject(error)),
          );
        }
      }
    })();
    return running;
  }

  /**
   * @param {*} value what to save
   * @param {string} [key] the document the value belongs to
   */
  function run(value, key = 'default') {
    if (!running) return start(value);
    return new Promise((resolve, reject) => {
      const entry = waiting.get(key) || { value, waiters: [] };
      entry.value = value;
      entry.waiters.push({ resolve, reject });
      waiting.set(key, entry);
    });
  }

  async function idle() {
    while (running) {
      try {
        await running;
      } catch {
        // the caller of run() gets the error
      }
    }
  }

  return { run, isBusy: () => running !== null || waiting.size > 0, idle };
}
