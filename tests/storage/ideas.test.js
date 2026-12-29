import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createIdeasStore } from '../../src/lib/storage/domains/ideas.js';
import { createWriteRunner } from '../../src/lib/storage/write-runner.js';
import { createTestDeps } from '../helpers/create-test-storage.js';
import { clearLocalUserData } from '../../src/lib/sign-out.js';

describe('createIdeasStore', () => {
  let deps, writer, ideas;

  beforeEach(() => {
    deps = createTestDeps();
    writer = createWriteRunner(deps);
    ideas = createIdeasStore(deps, writer);
  });

  it('save creates idea with normalized fields', async () => {
    await ideas.save({ id: 'i1', text: 'hello', category: 'work' });
    const snap = await deps.firestore.getDoc(deps.firestore.doc(deps.firestore.collection('ideas'), 'i1'));
    expect(snap.exists()).toBe(true);
    expect(snap.data().categories).toEqual(['work']);
    expect(snap.data().userId).toBe('test-user');
  });

  // The page shows this copy at once, before Firebase has checked the user
  describe('copy for a fast start', () => {
    const idea = (id, extra = {}) => ({ text: id, userId: 'test-user', categories: ['Work'], createdAt: 1, ...extra });
    const nextPageLoad = () => createIdeasStore(deps, createWriteRunner(deps));

    it('is empty on a new device', () => {
      expect(ideas.getStartCopy()).toEqual({ userId: null, ideas: [] });
    });

    it('gives the next page the ideas of this user, without the archived ones', async () => {
      deps.firestore._seed('ideas', 'a', idea('a', { pinned: true }));
      deps.firestore._seed('ideas', 'b', idea('b', { archived: true }));
      const got = vi.fn();
      ideas.subscribe(got);
      await vi.waitFor(() => expect(nextPageLoad().getStartCopy().ideas).toHaveLength(1));
      expect(got).toHaveBeenCalled();
      const copy = nextPageLoad().getStartCopy();
      expect(copy.userId).toBe('test-user');
      expect(copy.ideas[0]).toMatchObject({ id: 'a', pinned: true });
    });

    it('keeps every pin and the newest others when there are very many', async () => {
      for (let i = 0; i < 520; i++) deps.firestore._seed('ideas', `i${i}`, idea(`i${i}`, { createdAt: i, pinned: i === 0 }));
      ideas.subscribe(() => {});
      await vi.waitFor(() => expect(nextPageLoad().getStartCopy().ideas).toHaveLength(501));
      const ids = nextPageLoad().getStartCopy().ideas.map((i) => i.id);
      expect(ids[0]).toBe('i0');
      expect(ids.at(-1)).toBe('i519');
      expect(ids).not.toContain('i5');
    });

    it('is removed at sign-out', async () => {
      deps.firestore._seed('ideas', 'a', idea('a'));
      ideas.subscribe(() => {});
      await vi.waitFor(() => expect(nextPageLoad().getStartCopy().ideas).toHaveLength(1));
      clearLocalUserData(deps.localStorage);
      expect(nextPageLoad().getStartCopy().ideas).toEqual([]);
    });

    it('works when the browser storage is full or damaged', async () => {
      deps.localStorage.setItem('ideas_start_v1', '{broken');
      expect(ideas.getStartCopy().ideas).toEqual([]);
      deps.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
      deps.firestore._seed('ideas', 'a', idea('a'));
      const got = vi.fn();
      ideas.subscribe(got);
      await vi.waitFor(() => expect(got).toHaveBeenCalled());
    });
  });

  describe('updateText tags', () => {
    const seedIdea = () => {
      deps.firestore._seed('ideas', 'a', { text: 'old #one', tags: ['one'], userId: 'test-user' });
      ideas._setCache([{ id: 'a', text: 'old #one', tags: ['one'], userId: 'test-user', categories: [], category: '', priority: '', createdAt: 1, archived: false, hidden: false, pinned: false }]);
    };
    const readDoc = async () => (await deps.firestore.getDoc(deps.firestore.doc(deps.firestore.collection('ideas'), 'a'))).data();

    it('derives tags from the new text when no tags are given', async () => {
      seedIdea();
      await ideas.updateText('a', 'new #two #Three');
      expect((await readDoc()).tags).toEqual(['two', 'three']);
      expect(ideas.getCached().find(i => i.id === 'a').tags).toEqual(['two', 'three']);
    });

    it('writes an empty tag list when the new text has no hashtags', async () => {
      seedIdea();
      await ideas.updateText('a', 'no tags now');
      expect((await readDoc()).tags).toEqual([]);
    });

    it('keeps explicit tags when the caller gives them', async () => {
      seedIdea();
      await ideas.updateText('a', 'text #x', ['custom']);
      expect((await readDoc()).tags).toEqual(['custom']);
    });
  });

  it('save returns true', async () => {
    const result = await ideas.save({ id: 'i1', text: 'hello' });
    expect(result).toBe(true);
  });

  it('setArchived updates archived field and clears pinned', async () => {
    deps.firestore._seed('ideas', 'i1', { text: 'hello', userId: 'test-user', archived: false, pinned: true });
    ideas._setCache([{ id: 'i1', text: 'hello', userId: 'test-user', archived: false, pinned: true, categories: [], category: '', tags: [], priority: '', createdAt: 1, hidden: false }]);
    await ideas.setArchived('i1', true);
    expect(ideas.getCached().find(i => i.id === 'i1').archived).toBe(true);
    expect(ideas.getCached().find(i => i.id === 'i1').pinned).toBe(false);
  });

  it('setPinned saves the pin time, and clears it on unpin', async () => {
    deps.firestore._seed('ideas', 'i1', { text: 'hello', userId: 'test-user', pinned: false });
    ideas._setCache([{ id: 'i1', text: 'hello', userId: 'test-user', categories: [], category: '', tags: [], priority: '', createdAt: 1, archived: false, hidden: false, pinned: false }]);
    const readDoc = async () => (await deps.firestore.getDoc(deps.firestore.doc(deps.firestore.collection('ideas'), 'i1'))).data();
    const before = Date.now();

    await ideas.setPinned('i1', true);
    const saved = await readDoc();
    expect(saved.pinned).toBe(true);
    expect(saved.pinnedAt).toBeGreaterThanOrEqual(before);
    expect(ideas.getCached()[0].pinnedAt).toBe(saved.pinnedAt);

    await ideas.setPinned('i1', false);
    expect(await readDoc()).toMatchObject({ pinned: false, pinnedAt: 0 });
  });

  it('setCategories normalizes category array', async () => {
    deps.firestore._seed('ideas', 'i1', { text: 'hello', userId: 'test-user' });
    ideas._setCache([{ id: 'i1', text: 'hello', userId: 'test-user', categories: [], category: '', tags: [], priority: '', createdAt: 1, archived: false, hidden: false, pinned: false }]);
    await ideas.setCategories('i1', ['Work', ' work ', 'Personal']);
    const idea = ideas.getCached().find(i => i.id === 'i1');
    expect(idea.categories.length).toBeLessThanOrEqual(2);
  });

  it('getUniqueCategories returns distinct category names', async () => {
    ideas._setCache([
      { id: 'i1', categories: ['work', 'personal'], category: 'work', text: '', tags: [], priority: '', createdAt: 1, archived: false, hidden: false, pinned: false, userId: 'test-user' },
      { id: 'i2', categories: ['work'], category: 'work', text: '', tags: [], priority: '', createdAt: 2, archived: false, hidden: false, pinned: false, userId: 'test-user' },
    ]);
    const cats = await ideas.getUniqueCategories();
    expect(cats).toContain('work');
    expect(cats).toContain('personal');
    expect(cats.length).toBe(2);
  });

  it('delete calls onCategoriesOrphaned when category becomes unused', async () => {
    deps.firestore._seed('ideas', 'i1', { text: 'only idea with work', userId: 'test-user', categories: ['work'], category: 'work' });
    ideas._setCache([{ id: 'i1', text: 'only idea', userId: 'test-user', categories: ['work'], category: 'work', tags: [], priority: '', createdAt: 1, archived: false, hidden: false, pinned: false }]);
    const orphanSpy = vi.fn();
    ideas.onCategoriesOrphaned = orphanSpy;
    await ideas.delete('i1');
    expect(orphanSpy).toHaveBeenCalledWith(['work']);
  });

  it('delete returns true', async () => {
    deps.firestore._seed('ideas', 'i1', { text: 'bye', userId: 'test-user' });
    ideas._setCache([{ id: 'i1', text: 'bye', userId: 'test-user', categories: [], category: '', tags: [], priority: '', createdAt: 1, archived: false, hidden: false, pinned: false }]);
    const result = await ideas.delete('i1');
    expect(result).toBe(true);
  });

  it('setPromotedNoteId updates cache and persists promotedToNoteId on the idea doc', async () => {
    deps.firestore._seed('ideas', 'i1', { text: 'promote me', userId: 'test-user' });
    ideas._setCache([{ id: 'i1', text: 'promote me', userId: 'test-user', categories: [], category: '', tags: [], priority: '', createdAt: 1, archived: false, hidden: false, pinned: false, promotedToNoteId: '' }]);

    await ideas.setPromotedNoteId('i1', 'note-99');

    expect(ideas.getCached()[0].promotedToNoteId).toBe('note-99');
    const snap = await deps.firestore.getDoc(deps.firestore.doc(deps.firestore.collection('ideas'), 'i1'));
    expect(snap.data().promotedToNoteId).toBe('note-99');
  });
});
