import { describe, it, expect, vi } from 'vitest';
import { deleteAccountAndData } from '../../src/lib/account-deletion.js';
import { FakeFirestore } from '../helpers/fake-firestore.js';
import { FakeLocalStorage } from '../helpers/fake-local-storage.js';

describe('deleteAccountAndData (App Store Guideline 5.1.1(v))', () => {
  it('deletes comments before parent ideas, wipes all user collections + canvasLayout, deletes Auth user, and clears local persistence', async () => {
    const fs = new FakeFirestore();
    const ls = new FakeLocalStorage();
    ls.setItem('canvas_layout_v1', '{"userId":"u-1"}');
    ls.setItem('bot_theme_v1', 'dark');

    // Seed user u-1 documents + another user u-2 document (must stay untouched)
    fs._seed('ideas', 'idea-1', { userId: 'u-1', text: 'My idea' });
    fs._seed('ideas/idea-1/comments', 'c-1', { userId: 'u-1', text: 'Comment 1' });
    fs._seed('ideas/idea-1/comments', 'c-2', { userId: 'u-1', text: 'Comment 2' });
    fs._seed('ideas', 'other-idea', { userId: 'u-2', text: 'Keep me' });
    fs._seed('notes', 'note-1', { userId: 'u-1', title: 'Spec', content: '' });
    fs._seed('noteFolders', 'folder-1', { userId: 'u-1', name: 'Work' });
    fs._seed('categorySettings', 'u-1_work', { userId: 'u-1', name: 'Work', color: '#ffca28' });
    fs._seed('todos', 'todo-1', { userId: 'u-1', text: 'Task', slot: 'morning', completed: false });
    fs._seed('canvasLayouts', 'u-1', { userId: 'u-1', cards: [], headers: [], noteCards: [] });

    const deletionOrder = [];
    const origDeleteDoc = fs.deleteDoc.bind(fs);
    fs.deleteDoc = vi.fn(async (ref) => {
      deletionOrder.push(ref.path);
      return origDeleteDoc(ref);
    });

    const deleteAuthUser = vi.fn(async () => {});
    const reauthenticate = vi.fn(async () => {});
    const resetPersistence = vi.fn(async () => {});

    await deleteAccountAndData({
      uid: 'u-1',
      firestore: fs,
      localStorage: ls,
      deleteAuthUser,
      reauthenticate,
      resetPersistence,
    });

    // Comments deleted BEFORE parent idea so ownsParentIdea() security rule passes
    const commentIdx = deletionOrder.indexOf('ideas/idea-1/comments/c-1');
    const ideaIdx = deletionOrder.indexOf('ideas/idea-1');
    expect(commentIdx).toBeGreaterThanOrEqual(0);
    expect(ideaIdx).toBeGreaterThan(commentIdx);

    // Every u-1 document is gone; u-2 document remains untouched
    expect(fs._data.has('ideas/idea-1')).toBe(false);
    expect(fs._data.has('ideas/idea-1/comments/c-1')).toBe(false);
    expect(fs._data.has('notes/note-1')).toBe(false);
    expect(fs._data.has('noteFolders/folder-1')).toBe(false);
    expect(fs._data.has('categorySettings/u-1_work')).toBe(false);
    expect(fs._data.has('todos/todo-1')).toBe(false);
    expect(fs._data.has('canvasLayouts/u-1')).toBe(false);
    expect(fs._data.has('ideas/other-idea')).toBe(true);

    expect(deleteAuthUser).toHaveBeenCalledTimes(1);
    expect(resetPersistence).toHaveBeenCalledTimes(1);
    expect(ls.getItem('canvas_layout_v1')).toBeNull();
    expect(ls.getItem('bot_theme_v1')).toBe('dark');
  });

  it('reauthenticates and retries deleteAuthUser when Firebase throws auth/requires-recent-login', async () => {
    const fs = new FakeFirestore();
    const ls = new FakeLocalStorage();
    let attempts = 0;

    const deleteAuthUser = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        const err = new Error('Recent login required');
        err.code = 'auth/requires-recent-login';
        throw err;
      }
    });
    const reauthenticate = vi.fn(async () => {});
    const resetPersistence = vi.fn(async () => {});

    await deleteAccountAndData({
      uid: 'u-1',
      firestore: fs,
      localStorage: ls,
      deleteAuthUser,
      reauthenticate,
      resetPersistence,
    });

    expect(reauthenticate).toHaveBeenCalledTimes(1);
    expect(deleteAuthUser).toHaveBeenCalledTimes(2);
    expect(resetPersistence).toHaveBeenCalledTimes(1);
  });
});
