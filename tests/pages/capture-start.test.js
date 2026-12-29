// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const page = vi.hoisted(() => ({ emit: null, finishAuth: null, start: null }));

vi.mock('../../src/lib/storage/active-storage.js', () => ({
  getActiveStorage: () => ({
    ideas: {
      getCached: () => [],
      getStartCopy: () => page.start,
      getUniqueCategories: async () => [],
      subscribe: (fn) => { page.emit = fn; return () => {}; },
    },
    categories: { getPalette: async () => page.palette, subscribe: (fn) => { page.emitPalette = fn; return () => {}; }, getByRecentUsage: (list) => list },
  }),
}));
vi.mock('../../src/lib/app-shell.js', () => ({
  initAppShell: () => new Promise((done) => { page.finishAuth = (uid) => done({ user: uid ? { uid } : null, demo: false }); }),
  onDomReady: (fn) => queueMicrotask(fn),
}));
vi.mock('../../src/js/comments.js', () => ({
  initComments: vi.fn(), attachThread: vi.fn(), toggleThread: vi.fn(), cleanupComments: vi.fn(),
}));

const rows = (feed) => [...document.querySelectorAll(`${feed} .idea-row`)];
const IDEAS = [
  { id: 'a', text: 'a', categories: [], createdAt: 1 },
  { id: 'pin', text: 'pin', categories: [], createdAt: 2, pinned: true, pinnedAt: 2 },
];

describe('Capture page start', () => {
  beforeEach(async () => {
    vi.resetModules();
    Object.assign(page, { emit: null, finishAuth: null, start: { userId: 'me', ideas: IDEAS }, palette: {} });
    localStorage.clear();
    window.matchMedia = () => ({ matches: false });
    const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
    document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)[1];
    await import('../../src/js/index.js');
    await vi.waitFor(() => expect(page.finishAuth).toBeTruthy());
  });

  it('shows the pins and the feed before the sign-in check ends', () => {
    expect(rows('#pinnedFeed').map((r) => r.dataset.id)).toEqual(['pin']);
    expect(rows('#ideasFeed').map((r) => r.dataset.id)).toEqual(['a']);
    expect(page.emit).toBeNull();
  });

  it('does not draw the ideas again when the server has the same ones', async () => {
    const before = rows('#ideasFeed')[0];
    page.finishAuth('me');
    await vi.waitFor(() => expect(page.emit).toBeTruthy());
    page.emit([{ id: 'gone', text: 'x', categories: [], createdAt: 0, archived: true }, ...IDEAS]);
    expect(rows('#ideasFeed')[0]).toBe(before);
    page.emit([...IDEAS, { id: 'new', text: 'new', categories: [], createdAt: 3 }]);
    expect(rows('#ideasFeed').map((r) => r.dataset.id)).toEqual(['new', 'a']);
  });

  it('draws the ideas again after a menu edited an idea in place', async () => {
    page.finishAuth('me');
    await vi.waitFor(() => expect(page.emit).toBeTruthy());
    const mine = IDEAS.map((idea) => ({ ...idea }));
    page.emit(mine);
    mine[0].categories = ['Work'];
    page.emit(mine.map((idea) => ({ ...idea })));
    expect(rows('#ideasFeed')[0].textContent).toContain('Work');
  });

  it('draws the ideas again when a category color changes, but not for the same colors', async () => {
    page.finishAuth('me');
    await vi.waitFor(() => expect(page.emit).toBeTruthy());
    page.emitPalette({ Work: { color: '#111111', visible: true } });
    const before = rows('#ideasFeed')[0];
    page.emitPalette({ Home: { visible: true }, Work: { color: '#111111' } });
    expect(rows('#ideasFeed')[0]).toBe(before);
    page.emitPalette({ Work: { color: '#222222' } });
    expect(rows('#ideasFeed')[0]).not.toBe(before);
  });

  it('removes the ideas when another person is signed in', async () => {
    page.finishAuth('someone-else');
    await vi.waitFor(() => expect(page.emit).toBeTruthy());
    expect(rows('#pinnedFeed')).toEqual([]);
    expect(rows('#ideasFeed')).toEqual([]);
  });
});
