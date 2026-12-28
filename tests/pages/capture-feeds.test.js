// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const page = vi.hoisted(() => ({ emit: null }));

const ideas = {
  getCached: () => [],
  getUniqueCategories: vi.fn(async () => []),
  subscribe: vi.fn((fn) => { page.emit = fn; return () => {}; }),
};
const categories = {
  getPalette: vi.fn(async () => ({})),
  subscribe: vi.fn(() => () => {}),
  getByRecentUsage: (list) => list,
};

vi.mock('../../src/lib/storage/active-storage.js', () => ({ getActiveStorage: () => ({ ideas, categories }) }));
vi.mock('../../src/lib/auth.js', () => ({ auth: { currentUser: null } }));
vi.mock('../../src/lib/app-shell.js', () => ({
  initAppShell: vi.fn(async () => ({ user: { uid: 'u' }, demo: false })),
  onDomReady: (fn) => queueMicrotask(fn),
}));
vi.mock('../../src/js/comments.js', () => ({
  initComments: vi.fn(), attachThread: vi.fn(), toggleThread: vi.fn(), cleanupComments: vi.fn(),
}));

const $ = (sel) => document.querySelector(sel);
const shown = (feed) => [...document.querySelectorAll(`${feed} .idea-row`)].map((row) => row.dataset.id);
const visiblePanel = () => [...document.querySelectorAll('[role="tabpanel"]')].filter((p) => !p.hidden).map((p) => p.id);
const menuItems = () => [...document.querySelectorAll('#feedCategoryMenu .md3-menu__item')];
const menuIsOpen = () => $('#feedCategoryMenu').classList.contains('is-open');
const pick = (name) => menuItems().find((item) => item.textContent.startsWith(name)).click();

const IDEAS = [
  { id: 'old', text: 'old', categories: ['Health'], createdAt: 1 },
  { id: 'pin', text: 'pin', categories: ['Health'], createdAt: 2, pinned: true },
  { id: 'new', text: 'new', categories: ['Work'], createdAt: 3 },
  { id: 'plain', text: 'plain', categories: [], createdAt: 4 },
  { id: 'hid', text: 'hid', categories: ['Health'], createdAt: 5, hidden: true },
  { id: 'arch', text: 'arch', categories: ['Health'], createdAt: 6, archived: true },
];

describe('Capture page feeds', () => {
  beforeAll(async () => {
    window.matchMedia = () => ({ matches: false });
    const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
    document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)[1];
    await import('../../src/js/index.js');
    await vi.waitFor(() => expect(page.emit).toBeTruthy());
    page.emit(IDEAS);
  });

  it('has the tabs in the order Category, Feed, Hidden, and opens on Feed', () => {
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    expect(tabs.map((tab) => tab.textContent.trim())).toEqual(['Category', 'Feed', 'Hidden']);
    expect(visiblePanel()).toEqual(['mainPanel']);
  });

  it('shows pinned ideas, then the others with the newest first, on Feed', () => {
    expect(shown('#pinnedFeed')).toEqual(['pin']);
    expect(shown('#ideasFeed')).toEqual(['plain', 'new', 'old']);
  });

  describe('pinned ideas', () => {
    const toggle = () => $('#pinnedToggle');
    const PINS = [
      { id: 'pinned-first', text: 'a', categories: [], createdAt: 30, pinned: true, pinnedAt: 100 },
      { id: 'pinned-last', text: 'b', categories: [], createdAt: 10, pinned: true, pinnedAt: 200 },
      { id: 'pinned-before-pinnedAt', text: 'c', categories: [], createdAt: 20, pinned: true, pinnedAt: 0 },
    ];
    afterEach(() => page.emit(IDEAS));

    it('has no arrow when there is only one', () => {
      expect(toggle().hidden).toBe(true);
    });

    it('shows only the latest pin, with the full count and an arrow', () => {
      page.emit(PINS);
      expect(shown('#pinnedFeed')).toEqual(['pinned-last']);
      expect($('#pinnedCount').textContent).toBe('3');
      expect(toggle().hidden).toBe(false);
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });

    it('opens and closes the others, and stays open when new data arrives', () => {
      page.emit(PINS);
      toggle().click();
      expect(shown('#pinnedFeed')).toEqual(['pinned-last', 'pinned-first', 'pinned-before-pinnedAt']);
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      page.emit([...PINS]);
      expect(shown('#pinnedFeed')).toHaveLength(3);
      toggle().click();
      expect(shown('#pinnedFeed')).toEqual(['pinned-last']);
    });

    it('does not put the folded pins in the feed below', () => {
      page.emit(PINS);
      expect(shown('#ideasFeed')).toEqual([]);
    });
  });

  it('keeps the capture form outside the tab panels', () => {
    expect($('#ideaForm').closest('[role="tabpanel"]')).toBeNull();
  });

  it('shows only hidden ideas on Hidden', () => {
    $('#tabHidden').click();
    expect(visiblePanel()).toEqual(['hiddenPanel']);
    expect(shown('#hiddenFeed')).toEqual(['hid']);
    expect(shown('#ideasFeed')).toEqual([]);
  });

  it('asks for a category when Category is clicked', () => {
    $('#tabCategory').click();
    expect(visiblePanel()).toEqual(['categoryPanel']);
    expect(menuIsOpen()).toBe(true);
    expect(menuItems().map((item) => item.textContent)).toEqual(['Health2', 'Work1', 'Uncategorized1']);
    expect(shown('#categoryFeed')).toEqual([]);
  });

  it('shows all ideas of the picked category, pinned ones too, and names the tab', () => {
    pick('Health');
    expect(menuIsOpen()).toBe(false);
    expect(shown('#categoryFeed')).toEqual(['pin', 'old']);
    expect($('#tabCategoryLabel').textContent).toBe('Health');
  });

  it('keeps the feed on screen when new data arrives', () => {
    page.emit([...IDEAS, { id: 'extra', text: 'extra', categories: ['health'], createdAt: 7 }]);
    expect(visiblePanel()).toEqual(['categoryPanel']);
    expect(shown('#categoryFeed')).toEqual(['extra', 'pin', 'old']);
    page.emit(IDEAS);
  });

  it('can change to another category, and closes on a click outside', () => {
    $('#tabCategory').click();
    pick('Uncategorized');
    expect(shown('#categoryFeed')).toEqual(['plain']);
    $('#tabCategory').click();
    expect(menuIsOpen()).toBe(true);
    document.body.click();
    expect(menuIsOpen()).toBe(false);
  });

  it('moves between tabs with the arrow keys', () => {
    $('#tabCategory').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(visiblePanel()).toEqual(['mainPanel']);
    expect(document.activeElement).toBe($('#tabMain'));
  });
});
