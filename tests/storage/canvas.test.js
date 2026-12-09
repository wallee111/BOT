import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createCanvasStore } from '../../src/lib/storage/domains/canvas.js';
import { createTestDeps } from '../helpers/create-test-storage.js';

describe('createCanvasStore', () => {
  let deps, canvas;
  beforeEach(() => { deps = createTestDeps(); canvas = createCanvasStore(deps); });

  it('load returns default layout when no data exists', async () => {
    const layout = await canvas.load();
    expect(layout.cards).toEqual([]);
    expect(layout.headers).toEqual([]);
    expect(layout.viewport).toEqual({ panX: 0, panY: 0, zoom: 1.0 });
  });

  it('load returns Firestore data when it exists', async () => {
    deps.firestore._seed('canvasLayouts', 'test-user', {
      cards: [{ categoryName: 'work', x: 10, y: 20, width: 100, bodyHeight: 50 }],
      headers: [], viewport: { panX: 5, panY: 10, zoom: 1.5 },
    });
    const layout = await canvas.load();
    expect(layout.cards[0].categoryName).toBe('work');
    expect(layout.viewport.zoom).toBe(1.5);
  });

  it('save writes to localStorage immediately', () => {
    canvas.save({
      cards: [{ categoryName: 'work', x: 0, y: 0, width: 100, bodyHeight: 50 }],
      headers: [], viewport: { panX: 0, panY: 0, zoom: 1 },
    });
    const stored = JSON.parse(deps.localStorage.getItem('canvas_layout_v1'));
    expect(stored.cards[0].categoryName).toBe('work');
  });

  it('save writes userId immediately (no internal debounce)', async () => {
    await canvas.save({
      cards: [{ categoryName: 'work', x: 1, y: 2, width: 100, bodyHeight: 50 }],
      headers: [], viewport: { panX: 0, panY: 0, zoom: 1 },
    });
    const doc = deps.firestore._data.get('canvasLayouts/test-user');
    expect(doc.userId).toBe('test-user');
    expect(doc.cards[0].categoryName).toBe('work');
  });

  it('save does not write Firestore when signed out', async () => {
    deps = createTestDeps({ auth: { getCurrentUserId: async () => null } });
    canvas = createCanvasStore(deps);
    await canvas.save({ cards: [], headers: [], viewport: {} });
    expect(deps.firestore._data.size).toBe(0);
    expect(deps.localStorage.getItem('canvas_layout_v1')).not.toBeNull();
  });

  it('subscribe calls back when Firestore doc changes', async () => {
    deps.firestore._seed('canvasLayouts', 'test-user', {
      cards: [], headers: [], viewport: { panX: 0, panY: 0, zoom: 1 },
    });
    const callback = vi.fn();
    canvas.subscribe(callback);
    await vi.waitFor(() => expect(callback).toHaveBeenCalled());
  });

  describe('local copy belongs to one user (M3)', () => {
    const workLayout = { cards: [{ categoryName: 'work', x: 1, y: 2, width: 100, bodyHeight: 50 }], headers: [], viewport: { panX: 0, panY: 0, zoom: 1 } };

    it('load ignores a local layout saved for another user', async () => {
      deps.localStorage.setItem('canvas_layout_v1', JSON.stringify({ ...workLayout, userId: 'other' }));
      expect((await canvas.load()).cards).toEqual([]);
    });

    it('load adopts an unstamped local layout once when Firestore has none, and saves it with userId', async () => {
      // Layouts saved before the user stamp existed have no userId.
      deps.localStorage.setItem('canvas_layout_v1', JSON.stringify(workLayout));
      expect((await canvas.load()).cards[0].categoryName).toBe('work');
      await vi.waitFor(() => expect(deps.firestore._data.get('canvasLayouts/test-user')?.userId).toBe('test-user'));
      expect(deps.firestore._data.get('canvasLayouts/test-user').cards[0].categoryName).toBe('work');
      expect(JSON.parse(deps.localStorage.getItem('canvas_layout_v1')).userId).toBe('test-user');
    });

    it('load ignores a local layout stamped with no user (saved while signed out)', async () => {
      deps.localStorage.setItem('canvas_layout_v1', JSON.stringify({ ...workLayout, userId: null }));
      expect((await canvas.load()).cards).toEqual([]);
    });

    it('load prefers the Firestore layout over an unstamped local layout', async () => {
      deps.localStorage.setItem('canvas_layout_v1', JSON.stringify(workLayout));
      deps.firestore._seed('canvasLayouts', 'test-user', {
        cards: [{ categoryName: 'home', x: 0, y: 0, width: 100, bodyHeight: 50 }], headers: [], viewport: {},
      });
      expect((await canvas.load()).cards[0].categoryName).toBe('home');
    });

    it('load does not adopt an unstamped local layout when Firestore cannot be read', async () => {
      deps.localStorage.setItem('canvas_layout_v1', JSON.stringify(workLayout));
      deps.firestore.getDoc = async () => { throw new Error('offline'); };
      expect((await canvas.load()).cards).toEqual([]);
    });

    it('load uses the local layout of the current user when Firestore has none', async () => {
      deps.localStorage.setItem('canvas_layout_v1', JSON.stringify({ ...workLayout, userId: 'test-user' }));
      expect((await canvas.load()).cards[0].categoryName).toBe('work');
    });

    it('save stamps the local copy at once with the user from load', async () => {
      await canvas.load();
      canvas.save(workLayout);
      expect(JSON.parse(deps.localStorage.getItem('canvas_layout_v1')).userId).toBe('test-user');
    });

    it('a save after sign-out in another tab is not shown to the next user', async () => {
      let uid = 'user-a';
      const shared = createTestDeps({ auth: { getCurrentUserId: async () => uid } });
      const tabA = createCanvasStore(shared);
      await tabA.load();
      uid = null; // user A signs out in another tab
      await tabA.save(workLayout);
      uid = 'user-b';
      const tabB = createCanvasStore(shared);
      expect((await tabB.load()).cards).toEqual([]);
    });
  });

  it('normalizes viewport zoom to valid range', async () => {
    deps.firestore._seed('canvasLayouts', 'test-user', {
      cards: [], headers: [], viewport: { panX: 0, panY: 0, zoom: 999 },
    });
    const layout = await canvas.load();
    expect(layout.viewport.zoom).toBeLessThanOrEqual(3.0);
  });

  it('renames a category card on canvas when categories.renameCategory runs, and deduplicates on merge', async () => {
    const { createStorage } = await import('../../src/lib/storage/create-storage.js');
    const storage = createStorage(deps);
    await storage.canvas.save({
      cards: [
        { categoryName: 'Work', x: 80, y: 120, width: 320, bodyHeight: 400 },
        { categoryName: 'Home', x: 440, y: 120, width: 320, bodyHeight: 400 },
      ],
      headers: [],
      viewport: { panX: 0, panY: 0, zoom: 1 },
    });
    await storage.categories.renameCategory('Work', 'Career');
    let loaded = await storage.canvas.load();
    expect(loaded.cards.map(c => c.categoryName)).toEqual(['Career', 'Home']);
    expect(loaded.cards[0].x).toBe(80);

    // Merging Career -> Home keeps Home and drops duplicate
    await storage.categories.renameCategory('Career', 'Home');
    loaded = await storage.canvas.load();
    expect(loaded.cards.map(c => c.categoryName)).toEqual(['Home']);
  });

  describe('noteCards schema & pinNote/unpinNote', () => {
    it('normalizes missing noteCards to [], drops blank noteIds, coerces coords, and deduplicates repeated noteIds', async () => {
      deps.firestore._seed('canvasLayouts', 'test-user', {
        cards: [],
        headers: [],
        viewport: { panX: 0, panY: 0, zoom: 1 },
      });
      expect((await canvas.load()).noteCards).toEqual([]);

      await canvas.save({
        cards: [],
        headers: [],
        noteCards: [
          { noteId: '  note-1  ', x: '120', y: '240', width: '360', bodyHeight: '280' },
          { noteId: 'note-1', x: 999, y: 999 },
          { noteId: '   ', x: 10, y: 10 },
        ],
        viewport: { panX: 0, panY: 0, zoom: 1 },
      });

      const loaded = await canvas.load();
      expect(loaded.noteCards).toEqual([
        { noteId: 'note-1', x: 120, y: 240, width: 360, bodyHeight: 280 },
      ]);
    });

    it('pinNote places a grid-snapped note card without duplicating an already-pinned note, and unpinNote removes it', async () => {
      await canvas.save({
        cards: [],
        headers: [],
        noteCards: [],
        viewport: { panX: -200, panY: -100, zoom: 1 },
      });

      const first = await canvas.pinNote('note-42');
      expect(first.added).toBe(true);
      expect(first.card.noteId).toBe('note-42');
      expect(first.card.x % 20).toBe(0);
      expect(first.card.y % 20).toBe(0);

      const duplicate = await canvas.pinNote('note-42');
      expect(duplicate.added).toBe(false);
      expect((await canvas.load()).noteCards).toHaveLength(1);

      const removed = await canvas.unpinNote('note-42');
      expect(removed).toBe(true);
      expect((await canvas.load()).noteCards).toEqual([]);
      expect(await canvas.unpinNote('note-42')).toBe(false);
    });
  });
});
