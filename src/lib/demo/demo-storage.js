import {
  SEED_IDEAS,
  SEED_CATEGORY_PALETTE,
  SEED_CANVAS_LAYOUT,
  SEED_PAGE_NOTES,
  SEED_NOTE_FOLDERS,
  SEED_THREAD_NOTES,
  SEED_TODOS,
} from './seed-data.js';
import { DEMO_STATE_PREFIX } from './demo-mode.js';
import { extractTags } from '../utils.js';
import { normalizeCanvasLayout } from '../storage/domains/canvas.js';

let instance = null;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isList = (v) => Array.isArray(v);
const isLayout = (v) => isPlainObject(v) && Array.isArray(v.cards) && Array.isArray(v.headers);

// Demo edits live in sessionStorage, so they survive MPA page navigation
// inside the tab. Missing, unparsable or wrong-shape state (e.g. after a
// seed change) falls back to the seed data, so a page can never get stuck.
function loadDemoState(key, seed, isValid) {
  try {
    const stored = globalThis.sessionStorage?.getItem(DEMO_STATE_PREFIX + key);
    if (!stored) return seed;
    const parsed = JSON.parse(stored);
    return isValid(parsed) ? parsed : seed;
  } catch {
    return seed;
  }
}

function saveDemoState(key, value) {
  try {
    globalThis.sessionStorage?.setItem(DEMO_STATE_PREFIX + key, JSON.stringify(value));
  } catch {
    // Quota or private mode: keep the in-memory copy only.
  }
}

function createMemoryStore(initialItems, { sortFn, persistKey } = {}) {
  let items = [...(persistKey ? loadDemoState(persistKey, initialItems, isList) : initialItems)];
  const listeners = new Set();

  function sorted(arr) {
    return sortFn ? arr.sort(sortFn) : arr;
  }

  function notify() {
    if (persistKey) saveDemoState(persistKey, items);
    const snapshot = [...items];
    for (const cb of listeners) cb(snapshot);
  }

  function subscribe(callback) {
    listeners.add(callback);
    callback([...items]);
    return () => listeners.delete(callback);
  }

  function getCached() {
    return [...items];
  }

  function getAll() {
    return Promise.resolve([...items]);
  }

  function updateCache(mutator) {
    items = sorted(mutator([...items]));
    notify();
  }

  function _setCache(newItems) {
    items = sorted([...newItems]);
    notify();
  }

  function save(item) {
    const idx = items.findIndex((i) => i.id === item.id);
    let savedItem;
    if (idx >= 0) {
      savedItem = { ...items[idx], ...item };
      items[idx] = savedItem;
    } else {
      savedItem = { ...item, id: item.id || 'demo-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6) };
      items.push(savedItem);
    }
    items = sorted([...items]);
    notify();
    return Promise.resolve(savedItem);
  }

  function update(id, fields) {
    const idx = items.findIndex((i) => i.id === id);
    if (idx >= 0) {
      items[idx] = { ...items[idx], ...fields };
      notify();
    }
    return Promise.resolve();
  }

  function deleteItem(id) {
    items = items.filter((i) => i.id !== id);
    notify();
    return Promise.resolve();
  }

  return { subscribe, getCached, getAll, updateCache, _setCache, save, update, delete: deleteItem };
}

function createDemoIdeas() {
  const store = createMemoryStore(SEED_IDEAS, {
    sortFn: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
    persistKey: 'ideas',
  });

  function setArchived(id, archived) {
    return store.update(id, { archived, pinned: false });
  }
  function setHidden(id, hidden) {
    return store.update(id, { hidden, pinned: false });
  }
  function setPinned(id, pinned) {
    return store.update(id, { pinned, pinnedAt: pinned ? Date.now() : 0 });
  }
  function setCategories(id, categories) {
    return store.update(id, { categories, category: categories[0] || '' });
  }
  function updateText(id, text, tags = extractTags(text)) {
    return store.update(id, { text, tags });
  }
  function updatePriority(id, priority) {
    return store.update(id, { priority });
  }
  function setPromotedNoteId(id, noteId = '') {
    return store.update(id, { promotedToNoteId: typeof noteId === 'string' ? noteId : '' });
  }
  function deleteIdea(id) {
    return store.delete(id);
  }
  function getUniqueCategories() {
    const cats = new Set();
    for (const idea of store.getCached()) {
      for (const c of idea.categories || []) cats.add(c);
    }
    return [...cats];
  }

  return {
    subscribe: store.subscribe,
    getCached: store.getCached,
    getAll: store.getAll,
    updateCache: store.updateCache,
    _setCache: store._setCache,
    save: store.save,
    setArchived,
    setHidden,
    setPinned,
    setCategories,
    updateText,
    updatePriority,
    setPromotedNoteId,
    delete: deleteIdea,
    deleteIdea,
    getUniqueCategories,
    // Demo data is in memory at once, so there is no separate copy
    getStartCopy: () => ({ userId: null, ideas: store.getCached() }),
    onCategoriesOrphaned: null,
  };
}

function createDemoCategories() {
  let palette = { ...loadDemoState('categories', SEED_CATEGORY_PALETTE, isPlainObject) };
  const listeners = new Set();

  function notify() {
    saveDemoState('categories', palette);
    for (const cb of listeners) cb({ ...palette });
  }

  function subscribe(callback) {
    listeners.add(callback);
    callback({ ...palette });
    return () => listeners.delete(callback);
  }

  function getPalette() {
    return Promise.resolve({ ...palette });
  }

  function setColor(category, color) {
    palette[category] = { ...(palette[category] || { visible: true }), color };
    notify();
    return Promise.resolve();
  }

  function setVisibility(category, visible) {
    palette[category] = { ...(palette[category] || { color: '#9e9e9e' }), visible };
    notify();
    return Promise.resolve();
  }

  function removeCategorySetting(category) {
    delete palette[category];
    notify();
    return Promise.resolve();
  }

  function renameCategory(currentName, nextName) {
    if (palette[currentName]) {
      palette[nextName] = palette[currentName];
      delete palette[currentName];
    }
    notify();
    return Promise.resolve();
  }

  function cleanupUnused() { return Promise.resolve(); }

  function trackUsage() {}

  function getByRecentUsage(categories) {
    return categories;
  }

  return {
    subscribe,
    getPalette,
    setColor,
    setVisibility,
    removeCategorySetting,
    renameCategory,
    cleanupUnused,
    trackUsage,
    getByRecentUsage,
    getIdeasForRename: null,
  };
}

function createDemoCanvas() {
  let layout = normalizeCanvasLayout(
    JSON.parse(JSON.stringify(loadDemoState('canvas', SEED_CANVAS_LAYOUT, isLayout)))
  );
  const listeners = new Set();

  function notify() {
    for (const cb of listeners) cb(JSON.parse(JSON.stringify(layout)));
  }

  function subscribe(callback) {
    listeners.add(callback);
    callback(JSON.parse(JSON.stringify(layout)));
    return () => listeners.delete(callback);
  }

  function load() {
    return Promise.resolve(JSON.parse(JSON.stringify(layout)));
  }

  function save(newLayout) {
    layout = normalizeCanvasLayout(JSON.parse(JSON.stringify(newLayout)));
    saveDemoState('canvas', layout);
    return Promise.resolve();
  }

  async function renameCategoryCard(currentName, nextName) {
    const current = (currentName || '').trim();
    const next = (nextName || '').trim();
    if (!current || !next || current === next) return false;
    const currentLower = current.toLowerCase();
    const nextLower = next.toLowerCase();
    const hasMatch = layout.cards.some((c) => (c.categoryName || '').trim().toLowerCase() === currentLower);
    if (!hasMatch) return false;
    const nextAlreadyExists =
      currentLower !== nextLower &&
      layout.cards.some((c) => (c.categoryName || '').trim().toLowerCase() === nextLower);
    const nextCards = nextAlreadyExists
      ? layout.cards.filter((c) => (c.categoryName || '').trim().toLowerCase() !== currentLower)
      : layout.cards.map((c) =>
          (c.categoryName || '').trim().toLowerCase() === currentLower ? { ...c, categoryName: next } : c
        );
    await save({ ...layout, cards: nextCards });
    notify();
    return true;
  }

  async function pinNote(noteId, coords = {}) {
    const cleanId = typeof noteId === 'string' ? noteId.trim() : '';
    if (!cleanId) throw new Error('noteId is required');
    const existing = layout.noteCards.find((n) => n.noteId === cleanId);
    if (existing) return { added: false, card: { ...existing } };

    const zoom = layout.viewport?.zoom || 1;
    const snap20 = (v) => Math.round((Number(v) || 0) / 20) * 20;
    const baseX = (-Number(layout.viewport?.panX || 0)) / zoom + 160 + (layout.noteCards.length % 6) * 40;
    const baseY = (-Number(layout.viewport?.panY || 0)) / zoom + 120 + (layout.noteCards.length % 6) * 40;
    const card = {
      noteId: cleanId,
      x: snap20(coords.x !== undefined ? coords.x : baseX),
      y: snap20(coords.y !== undefined ? coords.y : baseY),
      width: Number(coords.width) || 0,
      bodyHeight: Number(coords.bodyHeight) || 0,
    };
    await save({ ...layout, noteCards: [...layout.noteCards, card] });
    notify();
    return { added: true, card };
  }

  async function unpinNote(noteId) {
    const cleanId = typeof noteId === 'string' ? noteId.trim() : '';
    if (!cleanId) return false;
    if (!layout.noteCards.some((n) => n.noteId === cleanId)) return false;
    await save({ ...layout, noteCards: layout.noteCards.filter((n) => n.noteId !== cleanId) });
    notify();
    return true;
  }

  return { load, save, subscribe, renameCategoryCard, pinNote, unpinNote };
}

function createDemoComments() {
  const threads = JSON.parse(JSON.stringify(loadDemoState('comments', SEED_THREAD_NOTES, isPlainObject)));
  const listenersByIdea = new Map();

  function notifyIdea(ideaId) {
    saveDemoState('comments', threads);
    const notes = threads[ideaId] || [];
    const listeners = listenersByIdea.get(ideaId);
    if (listeners) {
      for (const cb of listeners) cb([...notes]);
    }
  }

  function subscribe(ideaId, callback) {
    if (!listenersByIdea.has(ideaId)) listenersByIdea.set(ideaId, new Set());
    listenersByIdea.get(ideaId).add(callback);
    callback([...(threads[ideaId] || [])]);
    return () => listenersByIdea.get(ideaId)?.delete(callback);
  }

  function add(ideaId, text) {
    if (!threads[ideaId]) threads[ideaId] = [];
    const note = {
      id: 'demo-thread-' + Date.now(),
      text,
      createdAt: Date.now(),
      userId: 'demo-user',
    };
    threads[ideaId].push(note);
    notifyIdea(ideaId);
    return Promise.resolve(note);
  }

  function deleteNote(ideaId, noteId) {
    if (threads[ideaId]) {
      threads[ideaId] = threads[ideaId].filter((n) => n.id !== noteId);
      notifyIdea(ideaId);
    }
    return Promise.resolve();
  }

  function update(ideaId, noteId, text) {
    const notes = threads[ideaId];
    if (notes) {
      const note = notes.find((n) => n.id === noteId);
      if (note) note.text = text;
      notifyIdea(ideaId);
    }
    return Promise.resolve();
  }

  function getCached(ideaId) {
    return [...(threads[ideaId] || [])];
  }

  function getAll(ideaId) {
    return Promise.resolve(
      [...(threads[ideaId] || [])].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    );
  }

  function getCount(ideaId) {
    return (threads[ideaId] || []).length;
  }

  function _seedCache(ideaId, notes) {
    threads[ideaId] = [...notes];
  }

  return { subscribe, getAll, add, delete: deleteNote, update, getCached, getCount, _seedCache };
}

export function getDemoStorage() {
  if (instance) return instance;

  const ideas = createDemoIdeas();
  const categories = createDemoCategories();
  const pageNotesBase = createMemoryStore(SEED_PAGE_NOTES, {
    sortFn: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
    persistKey: 'pageNotes',
  });
  // Match the production pageNotes.save signature and timestamp rule.
  const pageNotes = {
    ...pageNotesBase,
    save: (note, { preserveTimestamp = false } = {}) => pageNotesBase.save({
      ...note,
      updatedAt: preserveTimestamp ? (note.updatedAt ?? Date.now()) : Date.now(),
    }),
  };
  const noteFoldersBase = createMemoryStore(SEED_NOTE_FOLDERS, {
    sortFn: (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
    persistKey: 'noteFolders',
  });
  const noteFolders = {
    ...noteFoldersBase,
    // Mirror the production cascade: notes in a deleted folder move to "No folder".
    delete: async (id) => {
      const notesInFolder = pageNotes.getCached().filter((n) => n.folderId === id);
      for (const note of notesInFolder) {
        await pageNotes.save({ ...note, folderId: null }, { preserveTimestamp: true });
      }
      return noteFoldersBase.delete(id);
    },
  };
  const canvas = createDemoCanvas();
  const comments = createDemoComments();
  const todosBase = createMemoryStore(SEED_TODOS, {
    sortFn: (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
    persistKey: 'todos',
  });
  const todos = {
    subscribe: todosBase.subscribe,
    getCached: todosBase.getCached,
    getAll: todosBase.getAll,
    add: ({ slot, text = '' }) => {
      const id = 'demo-todo-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      const now = Date.now();
      return todosBase.save({ id, slot, text, completed: false, sortOrder: now, createdAt: now }).then(() => id);
    },
    updateText: (id, text) => todosBase.update(id, { text }),
    setCompleted: (id, completed) => todosBase.update(id, { completed }),
    delete: (id) => todosBase.delete(id),
  };

  ideas.onCategoriesOrphaned = (cats) => categories.cleanupUnused(cats);
  categories.getIdeasForRename = () => ideas.getCached();

  // Like production renameCategory: rename the category on every idea that
  // has it, move the palette entry (color and visibility), and update canvas cards.
  const renamePaletteEntry = categories.renameCategory;
  categories.renameCategory = async (currentName, nextName) => {
    const current = (currentName || '').trim();
    const next = (nextName || '').trim();
    if (!current || !next || current === next) return { updatedIdeas: 0 };
    const currentLower = current.toLowerCase();
    let updatedIdeas = 0;
    ideas.updateCache((items) => items.map((idea) => {
      const cats = idea.categories || (idea.category ? [idea.category] : []);
      if (!cats.some((c) => (c || '').trim().toLowerCase() === currentLower)) return idea;
      updatedIdeas += 1;
      const seen = new Set();
      const updated = [];
      for (const c of cats) {
        const mapped = (c || '').trim().toLowerCase() === currentLower ? next : (c || '').trim();
        if (mapped && !seen.has(mapped.toLowerCase())) {
          seen.add(mapped.toLowerCase());
          updated.push(mapped);
        }
      }
      return { ...idea, categories: updated, category: updated[0] || '' };
    }));
    await renamePaletteEntry(current, next);
    await canvas.renameCategoryCard(current, next);
    return { updatedIdeas };
  };

  instance = {
    ideas,
    categories,
    pageNotes,
    noteFolders,
    canvas,
    comments,
    todos,
    replayLegacyQueue: () => Promise.resolve(0),
  };

  return instance;
}
