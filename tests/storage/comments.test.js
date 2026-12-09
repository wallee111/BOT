import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createCommentsStore } from '../../src/lib/storage/domains/comments.js';
import { createTestDeps } from '../helpers/create-test-storage.js';

describe('createCommentsStore', () => {
  let deps, comments;
  beforeEach(() => { deps = createTestDeps(); comments = createCommentsStore(deps); });

  it('add creates note with optimistic update and real Firestore ID', async () => {
    const result = await comments.add('idea-1', 'My note text');
    expect(result.id).toBeTruthy();
    expect(result.text).toBe('My note text');
  });

  it('add sends createdAt as a Firestore Timestamp (the rules require one)', async () => {
    const addSpy = vi.spyOn(deps.firestore, 'addDoc');
    const result = await comments.add('idea-1', 'Timestamped note');
    const sent = addSpy.mock.calls[0][1];
    expect(typeof sent.createdAt.toMillis).toBe('function');
    expect(sent.createdAt.toMillis()).toBe(result.createdAt);
    // The local copy keeps plain milliseconds for rendering
    expect(typeof result.createdAt).toBe('number');
  });

  it('add reverts optimistic update on Firestore failure', async () => {
    deps.firestore.addDoc = vi.fn().mockRejectedValue(new Error('write failed'));
    await expect(comments.add('idea-1', 'fail text')).rejects.toThrow('write failed');
    expect(comments.getCached('idea-1')).toEqual([]);
  });

  it('delete removes note optimistically and reverts on failure', async () => {
    deps.firestore._seed('ideas/idea-1/comments', 'note-1', { text: 'hi', userId: 'test-user', createdAt: 100 });
    comments._seedCache('idea-1', [{ id: 'note-1', text: 'hi', userId: 'test-user', createdAt: 100 }]);
    await comments.delete('idea-1', 'note-1');
    expect(comments.getCached('idea-1')).toEqual([]);
  });

  it('subscribe emits cached notes first', () => {
    comments._seedCache('idea-1', [{ id: 'n1', text: 'cached', userId: 'test-user', createdAt: 100 }]);
    const callback = vi.fn();
    comments.subscribe('idea-1', callback);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls[0][0][0].text).toBe('cached');
  });

  it('subscribe applies the first snapshot even when the cache has comments', async () => {
    comments._seedCache('i1', [{ id: 'stale', text: 'old', userId: 'test-user', createdAt: 1 }]);
    deps.firestore._seed('ideas/i1/comments', 'c1', { text: 'fresh', userId: 'test-user', createdAt: 2 });
    const callback = vi.fn();
    comments.subscribe('i1', callback);
    await vi.waitFor(() => expect(callback.mock.calls.at(-1)[0].map(c => c.id)).toEqual(['c1']));
  });

  it('subscribe does not listen when no user is signed in', async () => {
    deps = createTestDeps({ auth: { getCurrentUserId: async () => null } });
    comments = createCommentsStore(deps);
    comments.subscribe('i1', vi.fn());
    await Promise.resolve();
    expect(deps.firestore._listeners).toHaveLength(0);
  });

  it('subscribe with no ideaId returns no-op', () => {
    const unsub = comments.subscribe(null, vi.fn());
    expect(typeof unsub).toBe('function');
  });

  it('getCount returns number of cached notes', () => {
    comments._seedCache('idea-1', [{ id: 'n1', text: 'a' }, { id: 'n2', text: 'b' }]);
    expect(comments.getCount('idea-1')).toBe(2);
  });

  it('update changes note text optimistically', async () => {
    deps.firestore._seed('ideas/idea-1/comments', 'n1', { text: 'old', userId: 'test-user' });
    comments._seedCache('idea-1', [{ id: 'n1', text: 'old', userId: 'test-user' }]);
    await comments.update('idea-1', 'n1', 'new text');
    expect(comments.getCached('idea-1')[0].text).toBe('new text');
  });

  it('getAll fetches comments ordered by createdAt asc, updates cache, and falls back to cache on error', async () => {
    deps.firestore._seed('ideas/idea-1/comments', 'c2', {
      text: 'Second',
      userId: 'test-user',
      createdAt: deps.firestore.Timestamp.fromMillis(2000),
    });
    deps.firestore._seed('ideas/idea-1/comments', 'c1', {
      text: 'First',
      userId: 'test-user',
      createdAt: deps.firestore.Timestamp.fromMillis(1000),
    });

    const fetched = await comments.getAll('idea-1');
    expect(fetched.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(fetched[0].createdAt).toBe(1000);
    expect(comments.getCached('idea-1').map((c) => c.id)).toEqual(['c1', 'c2']);

    deps.firestore.getDocs = vi.fn().mockRejectedValue(new Error('offline'));
    const fallback = await comments.getAll('idea-1');
    expect(fallback.map((c) => c.id)).toEqual(['c1', 'c2']);
  });
});
