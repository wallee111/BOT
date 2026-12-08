import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createSyncStatus } from '../../src/lib/sync-status.js';

function fakeWindow(onLine = true) {
  return Object.assign(new EventTarget(), { navigator: { onLine } });
}
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}
const fakeElement = () => ({ dataset: {}, textContent: '', classList: { toggle: vi.fn() }, replaceChildren(...nodes) { this.textContent = nodes.map(n => n.textContent ?? n).join(''); } });

describe('createSyncStatus', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows Offline when the browser is offline', async () => {
    const element = fakeElement();
    await createSyncStatus({ element, window: fakeWindow(false), waitForPendingWrites: vi.fn() }).update();
    expect(element.dataset.state).toBe('offline');
    expect(element.textContent).toBe('Offline');
  });

  it('shows Saving… while writes are pending, then Synced', async () => {
    const element = fakeElement();
    const pending = deferred();
    const status = createSyncStatus({ element, window: fakeWindow(true), waitForPendingWrites: () => pending.promise });
    const done = status.update();
    await vi.advanceTimersByTimeAsync(300);
    expect(element.dataset.state).toBe('pending');
    expect(element.textContent).toBe('Saving…');
    pending.resolve();
    await done;
    expect(element.dataset.state).toBe('synced');
    expect(element.textContent).toBe('Synced');
  });

  it('does not flash Saving… when writes finish at once', async () => {
    const element = fakeElement();
    await createSyncStatus({ element, window: fakeWindow(true), waitForPendingWrites: async () => {} }).update();
    expect(element.dataset.state).toBe('synced');
    await vi.advanceTimersByTimeAsync(300);
    expect(element.dataset.state).toBe('synced');
  });

  it('shows Synced without a pending check when no check is given', async () => {
    const element = fakeElement();
    await createSyncStatus({ element, window: fakeWindow(true), waitForPendingWrites: null }).update();
    expect(element.dataset.state).toBe('synced');
  });

  it('shows Demo in demo mode', async () => {
    const element = fakeElement();
    await createSyncStatus({ element, window: fakeWindow(false), waitForPendingWrites: vi.fn(), demo: true }).update();
    expect(element.dataset.state).toBe('demo');
    expect(element.textContent).toBe('Demo');
  });

  it('updates on online, offline and write events, and stops on stop()', async () => {
    const element = fakeElement();
    const win = fakeWindow(true);
    const waitForPendingWrites = vi.fn(async () => {});
    const status = createSyncStatus({ element, window: win, waitForPendingWrites });
    win.navigator.onLine = false;
    win.dispatchEvent(new Event('offline'));
    await vi.advanceTimersByTimeAsync(0);
    expect(element.dataset.state).toBe('offline');
    win.navigator.onLine = true;
    win.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(element.dataset.state).toBe('synced');
    win.dispatchEvent(new Event('bot:write-started'));
    await vi.advanceTimersByTimeAsync(0);
    expect(waitForPendingWrites).toHaveBeenCalledTimes(2);
    status.stop();
    win.dispatchEvent(new Event('bot:write-started'));
    await vi.advanceTimersByTimeAsync(0);
    expect(waitForPendingWrites).toHaveBeenCalledTimes(2);
  });
});
