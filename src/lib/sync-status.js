// The sync status in the sidebar (#sidebarSync).
// States: offline, pending ("Saving…" while Firestore has unsent writes),
// synced, and demo. "Saving…" shows only when writes take longer than
// pendingDelayMs, so a fast save does not flash it.

const LABELS = { offline: 'Offline', pending: 'Saving…', synced: 'Synced', demo: 'Demo' };

export function createSyncStatus({ element, window, waitForPendingWrites, demo = false, pendingDelayMs = 250 }) {
  let check = 0;

  function render(state) {
    element.dataset.state = state;
    element.classList.toggle('is-offline', state === 'offline');
    element.classList.toggle('has-pending', state === 'pending');
    element.replaceChildren(LABELS[state]);
  }

  async function update() {
    if (demo) return render('demo');
    if (window.navigator.onLine === false) return render('offline');
    if (typeof waitForPendingWrites !== 'function') return render('synced');

    const current = ++check;
    let done = false;
    const timer = setTimeout(() => {
      if (!done && current === check) render('pending');
    }, pendingDelayMs);
    try {
      await waitForPendingWrites();
    } catch {
      // A failed check leaves the last state; the next event checks again.
      return;
    } finally {
      done = true;
      clearTimeout(timer);
    }
    if (current === check && window.navigator.onLine !== false) render('synced');
  }

  const onChange = () => { update(); };
  const events = ['online', 'offline', 'bot:write-started'];
  for (const name of events) window.addEventListener(name, onChange);

  return {
    update,
    stop() {
      for (const name of events) window.removeEventListener(name, onChange);
    },
  };
}
