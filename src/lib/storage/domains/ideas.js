import { createDomainStore } from '../domain-store.js';
import { normalizeCategories, extractTags } from '../../utils.js';

const COLLECTION = 'ideas';

// A copy of the ideas in localStorage, so Capture can show them at once on the
// next page load, before Firebase has checked the user. Sign-out removes it
// (USER_DATA_KEYS in sign-out.js).
const START_COPY_KEY = 'ideas_start_v1';
const START_COPY_MAX = 500; // plus all pinned ideas

function normalizeIdeaObject(source = {}, fallbackId) {
  const data = source || {};
  const timestamp = data.createdAt ?? data.created_at;
  let createdAt = Date.now();
  if (typeof timestamp === 'number') {
    createdAt = timestamp;
  } else if (timestamp?.toMillis) {
    createdAt = timestamp.toMillis();
  }
  const primaryCategory = (data.category || '').trim();
  const categories = normalizeCategories([
    ...(Array.isArray(data.categories) ? data.categories : []),
    primaryCategory,
  ]);
  return {
    id: data.id || fallbackId,
    text: data.text ?? '',
    category: categories[0] || '',
    categories,
    tags: Array.isArray(data.tags) ? data.tags : [],
    priority: data.priority || '',
    createdAt,
    archived: Boolean(data.archived),
    hidden: Boolean(data.hidden),
    pinned: Boolean(data.pinned),
    pinnedAt: Number(data.pinnedAt) || 0, // 0: not pinned, or pinned before this field existed
    promotedToNoteId: typeof data.promotedToNoteId === 'string' ? data.promotedToNoteId : '',
  };
}

export function createIdeasStore(deps, writer) {
  const { firestore, auth, localStorage, perfMonitor } = deps;

  const store = createDomainStore({
    collectionName: COLLECTION,
    normalize: normalizeIdeaObject,
    serialize: (item) => item,
    sortFn: (a, b) => a.createdAt - b.createdAt,
    emitCachedOnSubscribe: true,
  }, deps);

  const collectionRef = firestore.collection(COLLECTION);

  // --- Copy for a fast start ---

  function getStartCopy() {
    try {
      const copy = JSON.parse(localStorage.getItem(START_COPY_KEY));
      if (copy?.userId && Array.isArray(copy.ideas)) return copy;
    } catch { /* damaged copy: start without it */ }
    return { userId: null, ideas: [] };
  }

  async function saveStartCopy(items) {
    const userId = await auth.getCurrentUserId();
    if (!userId) return;
    // Items are sorted from old to new
    const active = items.filter((i) => !i.archived);
    const firstKept = active.length - START_COPY_MAX;
    const ideas = active.filter((idea, index) => idea.pinned || index >= firstKept);
    try {
      localStorage.setItem(START_COPY_KEY, JSON.stringify({ userId, ideas }));
    } catch {
      localStorage.removeItem(START_COPY_KEY); // storage full: no copy is better than an old one
    }
  }

  function subscribe(callback) {
    return store.subscribe((items) => {
      callback(items);
      saveStartCopy(items).catch((err) => console.warn('[ideas] Could not save the start copy', err));
    });
  }

  // --- Mutation executors ---

  writer.register('saveIdea', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    const firestorePayload = { ...payload };
    if (typeof firestorePayload.createdAt === 'number') {
      firestorePayload.createdAt = firestore.Timestamp.fromMillis(firestorePayload.createdAt);
    }
    await firestore.setDoc(docRef, firestorePayload);
    perfMonitor.trackWrite(1);
  });

  writer.register('setIdeaArchived', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    const update = { archived: payload.archived };
    if (payload.archived) update.pinned = false;
    await firestore.updateDoc(docRef, update);
    perfMonitor.trackWrite(1);
  });

  writer.register('setIdeaHidden', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    const update = { hidden: payload.hidden };
    if (payload.hidden) update.pinned = false;
    await firestore.updateDoc(docRef, update);
    perfMonitor.trackWrite(1);
  });

  writer.register('setIdeaPinned', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    await firestore.updateDoc(docRef, { pinned: payload.pinned, pinnedAt: payload.pinnedAt });
    perfMonitor.trackWrite(1);
  });

  writer.register('setIdeaCategories', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    await firestore.updateDoc(docRef, {
      category: payload.category,
      categories: payload.categories,
    });
    perfMonitor.trackWrite(1);
  });

  writer.register('deleteIdea', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    await firestore.deleteDoc(docRef);
    perfMonitor.trackWrite(1);
  });

  writer.register('updateIdeaText', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    const update = { text: payload.text };
    if (payload.tags !== undefined) update.tags = payload.tags;
    await firestore.updateDoc(docRef, update);
    perfMonitor.trackWrite(1);
  });

  writer.register('updateIdeaPriority', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    await firestore.updateDoc(docRef, { priority: payload.priority });
    perfMonitor.trackWrite(1);
  });

  writer.register('setIdeaPromotedNoteId', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    await firestore.updateDoc(docRef, { promotedToNoteId: payload.noteId });
    perfMonitor.trackWrite(1);
  });

  // --- Public API ---

  async function save(idea) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    const id = idea.id || firestore.doc(collectionRef).id;
    const normalized = normalizeIdeaObject({ ...idea, id, userId });
    const payload = {
      id: normalized.id,
      text: normalized.text,
      category: normalized.category,
      categories: normalized.categories,
      tags: normalized.tags,
      priority: normalized.priority,
      createdAt: normalized.createdAt,
      archived: normalized.archived,
      hidden: normalized.hidden,
      pinned: normalized.pinned,
      pinnedAt: normalized.pinnedAt,
      userId,
    };

    await writer.run({
      type: 'saveIdea',
      payload,
      userId,
      applyLocal: () => {
        store.updateCache((items) => {
          const idx = items.findIndex((i) => i.id === id);
          if (idx >= 0) {
            items[idx] = normalizeIdeaObject(payload, id);
          } else {
            items.push(normalizeIdeaObject(payload, id));
          }
          return items;
        });
      },
    });

    return true;
  }

  async function setArchived(id, archived) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    await writer.run({
      type: 'setIdeaArchived',
      payload: { id, archived },
      userId,
      applyLocal: () => {
        store.updateCache((items) =>
          items.map((i) => {
            if (i.id !== id) return i;
            const updated = { ...i, archived };
            if (archived) updated.pinned = false;
            return updated;
          })
        );
      },
    });

    return true;
  }

  async function setHidden(id, hidden) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    await writer.run({
      type: 'setIdeaHidden',
      payload: { id, hidden },
      userId,
      applyLocal: () => {
        store.updateCache((items) =>
          items.map((i) => {
            if (i.id !== id) return i;
            const updated = { ...i, hidden };
            if (hidden) updated.pinned = false;
            return updated;
          })
        );
      },
    });

    return true;
  }

  async function setPinned(id, pinned) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    const pinnedAt = pinned ? Date.now() : 0;

    await writer.run({
      type: 'setIdeaPinned',
      payload: { id, pinned, pinnedAt },
      userId,
      applyLocal: () => {
        store.updateCache((items) =>
          items.map((i) => (i.id === id ? { ...i, pinned, pinnedAt } : i))
        );
      },
    });

    return true;
  }

  async function setCategories(id, categoryArray) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    const categories = normalizeCategories(categoryArray);
    const category = categories[0] || '';

    await writer.run({
      type: 'setIdeaCategories',
      payload: { id, category, categories },
      userId,
      applyLocal: () => {
        store.updateCache((items) =>
          items.map((i) => (i.id === id ? { ...i, category, categories } : i))
        );
      },
    });

    return true;
  }

  // Tags always follow the text unless the caller gives them explicitly.
  async function updateText(id, text, tags = extractTags(text)) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    const payload = { id, text };
    if (tags !== undefined) payload.tags = tags;

    await writer.run({
      type: 'updateIdeaText',
      payload,
      userId,
      applyLocal: () => {
        store.updateCache((items) =>
          items.map((i) => {
            if (i.id !== id) return i;
            const updated = { ...i, text };
            if (tags !== undefined) updated.tags = tags;
            return updated;
          })
        );
      },
    });

    return true;
  }

  async function updatePriority(id, priority) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    await writer.run({
      type: 'updateIdeaPriority',
      payload: { id, priority },
      userId,
      applyLocal: () => {
        store.updateCache((items) =>
          items.map((i) => (i.id === id ? { ...i, priority } : i))
        );
      },
    });

    return true;
  }

  async function setPromotedNoteId(id, noteId = '') {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    const normalizedNoteId = typeof noteId === 'string' ? noteId : '';
    await writer.run({
      type: 'setIdeaPromotedNoteId',
      payload: { id, noteId: normalizedNoteId },
      userId,
      applyLocal: () => {
        store.updateCache((items) =>
          items.map((i) => (i.id === id ? { ...i, promotedToNoteId: normalizedNoteId } : i))
        );
      },
    });

    return true;
  }

  async function deleteIdea(id) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');

    // Capture categories before deletion for orphan check
    const cached = store.getCached();
    const deletedItem = cached.find((i) => i.id === id);
    const deletedCategories = deletedItem?.categories || [];

    await writer.run({
      type: 'deleteIdea',
      payload: { id },
      userId,
      applyLocal: () => {
        store.updateCache((items) => items.filter((i) => i.id !== id));
      },
    });

    // Check for orphaned categories
    if (deletedCategories.length > 0 && api.onCategoriesOrphaned) {
      const remaining = store.getCached();
      const usedCategories = new Set();
      for (const item of remaining) {
        for (const cat of item.categories || []) {
          usedCategories.add(cat.toLowerCase());
        }
      }
      const orphaned = deletedCategories.filter(
        (cat) => !usedCategories.has(cat.toLowerCase())
      );
      if (orphaned.length > 0) {
        api.onCategoriesOrphaned(orphaned);
      }
    }

    return true;
  }

  async function getUniqueCategories() {
    const allIdeas = await store.getAll();
    const seen = new Set();
    const result = [];
    for (const idea of allIdeas) {
      for (const cat of idea.categories || []) {
        const lower = cat.toLowerCase();
        if (!seen.has(lower)) {
          seen.add(lower);
          result.push(cat);
        }
      }
    }
    return result;
  }

  const api = {
    // Base store methods
    subscribe,
    getStartCopy,
    getAll: store.getAll,
    getCached: store.getCached,
    updateCache: store.updateCache,
    _setCache: store._setCache,

    // Ideas-specific mutations
    save,
    setArchived,
    setHidden,
    setPinned,
    setCategories,
    updateText,
    updatePriority,
    setPromotedNoteId,
    delete: deleteIdea,

    // Queries
    getUniqueCategories,

    // Cross-store wiring (set by createStorage)
    onCategoriesOrphaned: null,
  };

  return api;
}
