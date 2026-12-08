import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createWriteRunner, WRITE_FAILED_EVENT, WRITE_STARTED_EVENT, LEGACY_QUEUE_KEY } from '../../src/lib/storage/write-runner.js';
import { createTestDeps } from '../helpers/create-test-storage.js';

describe('createWriteRunner', () => {
  let deps, writer;

  beforeEach(() => {
    deps = createTestDeps();
    writer = createWriteRunner(deps);
  });

  it('applies the local change before the server answers', async () => {
    let resolveServer;
    const order = [];
    writer.register('op', () => {
      order.push('sdk-call');
      return new Promise(r => { resolveServer = r; });
    });
    const applyLocal = vi.fn(() => order.push('local'));

    await writer.run({ type: 'op', payload: {}, applyLocal });

    // run() has returned although the server has not answered
    expect(applyLocal).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['local', 'sdk-call']);
    resolveServer();
  });

  it('announces each write so the sync status can show it', async () => {
    writer.register('op', async () => {});
    await writer.run({ type: 'op', payload: {} });
    expect(WRITE_STARTED_EVENT).toBe('bot:write-started');
    expect(deps.emitEvent).toHaveBeenCalledWith(WRITE_STARTED_EVENT, { type: 'op' });
  });

  it('reports a rejected write through the event instead of throwing', async () => {
    const error = Object.assign(new Error('denied'), { code: 'permission-denied' });
    writer.register('op', async () => { throw error; });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(writer.run({ type: 'op', payload: {} })).resolves.toEqual({ queued: false });
    await new Promise(r => setTimeout(r, 0));

    expect(deps.emitEvent).toHaveBeenCalledWith(WRITE_FAILED_EVENT, { type: 'op', code: 'permission-denied' });
  });

  it('throws for an unregistered type', async () => {
    await expect(writer.run({ type: 'nope', payload: {} })).rejects.toThrow('Unsupported mutation type');
  });

  describe('replayLegacyQueue', () => {
    function seedQueue(entries) {
      deps.localStorage.setItem(LEGACY_QUEUE_KEY, JSON.stringify(entries));
    }

    it('replays the signed-in user\'s entries in order and removes the key', async () => {
      const seen = [];
      writer.register('saveIdea', async (p) => { seen.push(p.id); });
      seedQueue([
        { type: 'saveIdea', payload: { id: 'a' }, userId: 'test-user' },
        { type: 'saveIdea', payload: { id: 'b' }, userId: 'test-user' },
      ]);

      const count = await writer.replayLegacyQueue();

      expect(count).toBe(2);
      expect(seen).toEqual(['a', 'b']);
      expect(deps.localStorage.getItem(LEGACY_QUEUE_KEY)).toBeNull();
    });

    it('keeps entries that belong to another user', async () => {
      const exec = vi.fn(async () => {});
      writer.register('saveIdea', exec);
      seedQueue([
        { type: 'saveIdea', payload: { id: 'mine' }, userId: 'test-user' },
        { type: 'saveIdea', payload: { id: 'theirs' }, userId: 'someone-else' },
      ]);

      await writer.replayLegacyQueue();

      expect(exec).toHaveBeenCalledTimes(1);
      expect(exec).toHaveBeenCalledWith({ id: 'mine' });
      const left = JSON.parse(deps.localStorage.getItem(LEGACY_QUEUE_KEY));
      expect(left.map(e => e.payload.id)).toEqual(['theirs']);
    });

    it('does nothing while signed out', async () => {
      deps.auth.getCurrentUserId = async () => null;
      const exec = vi.fn(async () => {});
      writer.register('saveIdea', exec);
      seedQueue([{ type: 'saveIdea', payload: { id: 'a' }, userId: 'test-user' }]);

      expect(await writer.replayLegacyQueue()).toBe(0);
      expect(exec).not.toHaveBeenCalled();
      expect(deps.localStorage.getItem(LEGACY_QUEUE_KEY)).not.toBeNull();
    });

    it('skips unknown types without failing', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      seedQueue([{ type: 'gone', payload: {}, userId: 'test-user' }]);
      expect(await writer.replayLegacyQueue()).toBe(1);
      expect(deps.localStorage.getItem(LEGACY_QUEUE_KEY)).toBeNull();
    });
  });
});
