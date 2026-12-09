import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createPageNotesStore } from '../../src/lib/storage/domains/page-notes.js';
import { createWriteRunner } from '../../src/lib/storage/write-runner.js';
import { createTestDeps } from '../helpers/create-test-storage.js';

describe('createPageNotesStore', () => {
  let deps, writer, pageNotes;

  beforeEach(() => {
    deps = createTestDeps();
    writer = createWriteRunner(deps);
    pageNotes = createPageNotesStore(deps, writer);
  });

  it('save creates a page note with defaults', async () => {
    const result = await pageNotes.save({ title: 'Test Note', content: 'Body' });
    expect(result.id).toBeTruthy();
    expect(result.userId).toBe('test-user');
    expect(result.folderId).toBeNull();
  });

  it('save stamps a new updatedAt on edit', async () => {
    const note = await pageNotes.save({ title: 'a', content: '' });
    const edited = await pageNotes.save({ ...note, updatedAt: 1000, title: 'b' });
    expect(edited.updatedAt).toBeGreaterThan(1000);
  });

  it('save keeps updatedAt when preserveTimestamp is true', async () => {
    const note = await pageNotes.save({ title: 'a', content: '' });
    const moved = await pageNotes.save({ ...note, updatedAt: 1000, folderId: 'f1' }, { preserveTimestamp: true });
    expect(moved.updatedAt).toBe(1000);
  });

  it('subscribe emits in-memory data first', () => {
    pageNotes._setCache([
      { id: 'n1', title: 'cached', userId: 'test-user', createdAt: 100, updatedAt: 200 }
    ]);
    const callback = vi.fn();
    pageNotes.subscribe(callback);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls[0][0][0].id).toBe('n1');
  });

  it('delete removes note via the write runner', async () => {
    deps.firestore._seed('notes', 'n1', { title: 'note', userId: 'test-user' });
    pageNotes._setCache([{ id: 'n1', title: 'note', userId: 'test-user' }]);
    await pageNotes.delete('n1');
    expect(pageNotes.getCached().find(n => n.id === 'n1')).toBeUndefined();
  });
});
