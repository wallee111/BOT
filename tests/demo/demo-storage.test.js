// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('demo storage persistence', () => {
  beforeEach(() => { sessionStorage.clear(); vi.resetModules(); });

  it('keeps a saved idea after a module reload (page navigation)', async () => {
    let { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    await getDemoStorage().ideas.save({ id: 'demo-x', text: 'kept' });
    vi.resetModules();
    ({ getDemoStorage } = await import('../../src/lib/demo/demo-storage.js'));
    expect(getDemoStorage().ideas.getCached().some(i => i.id === 'demo-x')).toBe(true);
  });

  it('records the time of a pin', async () => {
    const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    const { ideas } = getDemoStorage();
    const before = Date.now();
    await ideas.setPinned('demo-idea-2', true);
    expect(ideas.getCached().find(i => i.id === 'demo-idea-2').pinnedAt).toBeGreaterThanOrEqual(before);
  });

  it('keeps a canvas move after a module reload', async () => {
    let { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    const layout = await getDemoStorage().canvas.load();
    await getDemoStorage().canvas.save({ ...layout, viewport: { panX: 42, panY: 0, zoom: 1 } });
    vi.resetModules();
    ({ getDemoStorage } = await import('../../src/lib/demo/demo-storage.js'));
    expect((await getDemoStorage().canvas.load()).viewport.panX).toBe(42);
  });

  it('falls back to seed data when stored state is invalid JSON', async () => {
    sessionStorage.setItem('bot_demo_v1:ideas', '{not json');
    const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    const { SEED_IDEAS } = await import('../../src/lib/demo/seed-data.js');
    expect(getDemoStorage().ideas.getCached()).toHaveLength(SEED_IDEAS.length);
  });

  it.each([
    ['ideas', '{}'],
    ['ideas', 'null'],
    ['pageNotes', '{"a":1}'],
    ['categories', '[1,2]'],
    ['comments', 'null'],
    ['canvas', '{}'],
  ])('falls back to seed data when %s has the wrong shape (%s)', async (key, value) => {
    sessionStorage.setItem(`bot_demo_v1:${key}`, value);
    const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    const demo = getDemoStorage();
    expect(Array.isArray(demo.ideas.getCached())).toBe(true);
    expect(Array.isArray(demo.pageNotes.getCached())).toBe(true);
    expect(typeof (await demo.categories.getPalette())).toBe('object');
    expect(demo.comments.getCount('any-idea')).toBe(0);
    const layout = await demo.canvas.load();
    expect(Array.isArray(layout.cards)).toBe(true);
    expect(Array.isArray(layout.headers)).toBe(true);
  });

  it('updateText derives tags from the new text when no tags are given', async () => {
    const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    const { ideas } = getDemoStorage();
    const id = ideas.getCached()[0].id;
    await ideas.updateText(id, 'edited #Alpha #beta');
    expect(ideas.getCached().find(i => i.id === id).tags).toEqual(['alpha', 'beta']);
    await ideas.updateText(id, 'no tags');
    expect(ideas.getCached().find(i => i.id === id).tags).toEqual([]);
  });

  it('renameCategory renames the category on ideas and keeps its color', async () => {
    const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    const { ideas, categories } = getDemoStorage();
    const colorBefore = (await categories.getPalette()).Work?.color;
    const workCount = ideas.getCached().filter(i => (i.categories || []).includes('Work')).length;
    expect(workCount).toBeGreaterThan(0);
    const result = await categories.renameCategory('Work', 'Job');
    const after = ideas.getCached();
    expect(after.some(i => (i.categories || []).includes('Work') || i.category === 'Work')).toBe(false);
    expect(after.filter(i => (i.categories || []).includes('Job'))).toHaveLength(workCount);
    expect((await categories.getPalette()).Job?.color).toBe(colorBefore);
    expect(result).toEqual({ updatedIdeas: workCount });
  });

  it('renameCategory in demo mode preserves visible: false and renames/deduplicates canvas cards', async () => {
    const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    const demo = getDemoStorage();
    await demo.categories.setVisibility('Work', false);
    await demo.canvas.save({
      cards: [
        { categoryName: 'Work', x: 100, y: 200, width: 320, bodyHeight: 400 },
        { categoryName: 'Life', x: 500, y: 200, width: 320, bodyHeight: 400 },
      ],
      headers: [],
      viewport: { panX: 0, panY: 0, zoom: 1 },
    });
    await demo.categories.renameCategory('Work', 'Career');
    expect((await demo.categories.getPalette()).Career?.visible).toBe(false);
    expect((await demo.canvas.load()).cards.map(c => c.categoryName)).toEqual(['Career', 'Life']);

    await demo.categories.renameCategory('Career', 'Life');
    expect((await demo.canvas.load()).cards.map(c => c.categoryName)).toEqual(['Life']);
  });

  it('resetDemo removes all demo state keys but keeps demo mode on', async () => {
    sessionStorage.setItem('bot_demo_v1:ideas', '[]');
    sessionStorage.setItem('bot_demo_mode', 'true');
    const reload = vi.fn();
    const { resetDemo } = await import('../../src/lib/demo/demo-mode.js');
    resetDemo({ reload });
    expect(sessionStorage.getItem('bot_demo_v1:ideas')).toBeNull();
    expect(sessionStorage.getItem('bot_demo_mode')).toBe('true');
    expect(reload).toHaveBeenCalled();
  });

  it('injectDemoBanner adds a Reset demo button', async () => {
    sessionStorage.setItem('bot_demo_mode', 'true');
    document.body.innerHTML = '';
    const { injectDemoBanner } = await import('../../src/lib/demo/demo-mode.js');
    injectDemoBanner();
    const button = document.querySelector('#demo-banner button');
    expect(button?.textContent).toBe('Reset demo');
  });

  it('supports comments.getAll, ideas.setPromotedNoteId, and returns generated id on pageNotes.save', async () => {
    const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    const demo = getDemoStorage();
    const idea = (await demo.ideas.getAll())[0];
    await demo.comments.add(idea.id, 'Thread reply');
    const thread = await demo.comments.getAll(idea.id);
    expect(thread.some((c) => c.text === 'Thread reply')).toBe(true);

    const savedNote = await demo.pageNotes.save({ title: 'From idea', content: '<p>Body</p>', folderId: null });
    expect(savedNote.id).toBeTruthy();

    await demo.ideas.setPromotedNoteId(idea.id, savedNote.id);
    const refreshed = demo.ideas.getCached().find((i) => i.id === idea.id);
    expect(refreshed.promotedToNoteId).toBe(savedNote.id);
  });

  it('seeds a pinned note in demo canvas layout and supports canvas.pinNote / canvas.unpinNote', async () => {
    const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    const demo = getDemoStorage();
    const initial = await demo.canvas.load();
    expect(Array.isArray(initial.noteCards)).toBe(true);
    expect(initial.noteCards.length).toBeGreaterThanOrEqual(1);

    const pinned = await demo.canvas.pinNote('demo-note-2');
    expect(pinned.added).toBe(true);
    const dup = await demo.canvas.pinNote('demo-note-2');
    expect(dup.added).toBe(false);

    expect(await demo.canvas.unpinNote('demo-note-2')).toBe(true);
    expect((await demo.canvas.load()).noteCards.some((n) => n.noteId === 'demo-note-2')).toBe(false);
  });
});
