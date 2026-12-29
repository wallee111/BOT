// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const page = vi.hoisted(() => ({ emit: null, copy: { userId: null, ideas: [] } }));

vi.mock('../../src/lib/storage/active-storage.js', () => ({
  getActiveStorage: () => ({
    ideas: {
      getStartCopy: () => page.copy,
      getUniqueCategories: async () => [],
      subscribe: (fn) => { page.emit = fn; return () => {}; },
    },
    categories: { getPalette: async () => ({}), subscribe: () => () => {}, getByRecentUsage: (list) => list },
  }),
}));
vi.mock('../../src/lib/auth.js', () => ({ auth: { currentUser: null } }));
vi.mock('../../src/lib/app-shell.js', () => ({
  initAppShell: async () => ({ user: { uid: 'u' }, demo: false }),
  onDomReady: (fn) => queueMicrotask(fn),
}));
vi.mock('../../src/js/comments.js', () => ({
  initComments: vi.fn(), attachThread: vi.fn(), toggleThread: vi.fn(), cleanupComments: vi.fn(),
}));

const KEY = 'capture_feed_category_v1';
const IDEAS = [
  { id: 'h', text: 'h', categories: ['Health'], createdAt: 1 },
  { id: 'w', text: 'w', categories: ['Work'], createdAt: 2 },
  { id: 'none', text: 'none', categories: [], createdAt: 3 },
];
const $ = (sel) => document.querySelector(sel);
const shown = () => [...document.querySelectorAll('#categoryFeed .idea-row')].map((row) => row.dataset.id);
const menuIsOpen = () => $('#feedCategoryMenu').classList.contains('is-open');
const label = () => $('#tabCategoryLabel').textContent;
const pick = (name) => [...document.querySelectorAll('#feedCategoryMenu .md3-menu__item')]
  .find((item) => item.textContent.startsWith(name)).click();

// Each call is a new visit to the page
async function openPage() {
  vi.resetModules();
  page.emit = null;
  const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
  document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)[1];
  await import('../../src/js/index.js');
  await vi.waitFor(() => expect(page.emit).toBeTruthy());
  page.emit(IDEAS);
}

describe('the category of the Category tab', () => {
  beforeEach(() => {
    window.matchMedia = () => ({ matches: false });
    localStorage.clear();
    sessionStorage.clear();
    page.copy = { userId: null, ideas: [] };
  });

  it('is the last picked one on the next visit', async () => {
    await openPage();
    expect(label()).toBe('Category');
    $('#tabCategory').click();
    pick('Health');
    pick('Work');
    await openPage();
    expect(label()).toBe('Work');
    $('#tabCategory').click();
    expect(shown()).toEqual(['w']);
  });

  it('shows on the first tap; the second tap opens the list, the third closes it', async () => {
    localStorage.setItem(KEY, 'Work');
    await openPage();
    $('#tabCategory').click();
    expect(shown()).toEqual(['w']);
    expect(menuIsOpen()).toBe(false);
    $('#tabCategory').click();
    expect(menuIsOpen()).toBe(true);
    $('#tabCategory').click();
    expect(menuIsOpen()).toBe(false);
    $('#tabMain').click();
    $('#tabCategory').click();
    expect(menuIsOpen()).toBe(false);
  });

  it('opens the list on the first tap when none is picked yet', async () => {
    await openPage();
    $('#tabCategory').click();
    expect(menuIsOpen()).toBe(true);
  });

  it('can be Uncategorized', async () => {
    await openPage();
    $('#tabCategory').click();
    pick('Uncategorized');
    await openPage();
    expect(label()).toBe('Uncategorized');
    $('#tabCategory').click();
    expect(shown()).toEqual(['none']);
  });

  it('does not go from one user to another', async () => {
    localStorage.setItem(KEY, 'Work');
    page.copy = { userId: 'someone-else', ideas: IDEAS };
    await openPage();
    expect(label()).toBe('Category');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('is separate in demo mode', async () => {
    localStorage.setItem(KEY, 'Work');
    sessionStorage.setItem('bot_demo_mode', 'true');
    await openPage();
    expect(label()).toBe('Category');
    $('#tabCategory').click();
    pick('Health');
    expect(localStorage.getItem(KEY)).toBe('Work');
    await openPage();
    expect(label()).toBe('Health');
  });
});
