import { generateLocalId } from '../utils.js';

const LOCAL_CANVAS_KEY = 'canvas_layout_v1';

const DEFAULT_CANVAS_LAYOUT = {
  cards: [],
  headers: [],
  noteCards: [],
  viewport: { panX: 0, panY: 0, zoom: 1.0 },
};

function snap20(val) {
  return Math.round((Number(val) || 0) / 20) * 20;
}

export function normalizeCanvasLayout(data) {
  const seenNoteIds = new Set();
  const noteCards = [];
  if (Array.isArray(data?.noteCards)) {
    for (const raw of data.noteCards) {
      const noteId = typeof raw?.noteId === 'string' ? raw.noteId.trim() : '';
      if (!noteId || seenNoteIds.has(noteId)) continue;
      seenNoteIds.add(noteId);
      noteCards.push({
        noteId,
        x: Number(raw.x) || 0,
        y: Number(raw.y) || 0,
        width: Number(raw.width) || 0,
        bodyHeight: Number(raw.bodyHeight) || 0,
      });
    }
  }

  return {
    cards: Array.isArray(data?.cards)
      ? data.cards.map(c => ({
          categoryName: (c.categoryName || '').trim(),
          x: Number(c.x) || 0, y: Number(c.y) || 0,
          width: Number(c.width) || 0, bodyHeight: Number(c.bodyHeight) || 0,
        })).filter(c => c.categoryName)
      : [],
    headers: Array.isArray(data?.headers)
      ? data.headers.map(h => ({
          id: h.id || generateLocalId('hdr'),
          text: (h.text || '').trim() || 'Header',
          x: Number(h.x) || 0, y: Number(h.y) || 0,
        }))
      : [],
    noteCards,
    viewport: {
      panX: Number(data?.viewport?.panX) || 0,
      panY: Number(data?.viewport?.panY) || 0,
      zoom: Math.max(0.1, Math.min(3.0, Number(data?.viewport?.zoom) || 1.0)),
    },
  };
}

export function createCanvasStore(deps) {
  const { firestore, auth, localStorage, emitEvent } = deps;

  // The local copy is stamped with the user it belongs to. An open Canvas
  // tab can still save after its user signed out in another tab; the stamp
  // stops the next user from loading that layout. Saves stamp it at once
  // (no await), so the unload flush still writes synchronously.
  let lastKnownUserId = null;

  // Returns { layout, legacy }. A legacy copy was saved before the user
  // stamp existed: it has no userId key at all (writeToLocal always writes
  // the key, even as null), so it is not proof of another user's layout.
  function readFromLocal(userId) {
    try {
      const stored = localStorage.getItem(LOCAL_CANVAS_KEY);
      if (!stored || !userId) return null;
      const data = JSON.parse(stored);
      if (data?.userId === userId) return { layout: normalizeCanvasLayout(data), legacy: false };
      if (data && typeof data === 'object' && !('userId' in data)) {
        return { layout: normalizeCanvasLayout(data), legacy: true };
      }
      return null;
    } catch {
      return null;
    }
  }

  function writeToLocal(layout) {
    try {
      localStorage.setItem(LOCAL_CANVAS_KEY, JSON.stringify({ ...layout, userId: lastKnownUserId }));
    } catch {
      // ignore
    }
  }

  async function fetchFromFirestore(userId) {
    if (!userId) return null;
    const docRef = firestore.doc('canvasLayouts', userId);
    const snap = await firestore.getDoc(docRef);
    if (!snap.exists()) return null;
    return normalizeCanvasLayout(snap.data());
  }

  async function load() {
    let userId = null;
    try {
      userId = await auth.getCurrentUserId();
    } catch {
      // treat as signed out
    }
    if (userId) lastKnownUserId = userId;
    const local = readFromLocal(userId);
    let remoteRead = false;
    try {
      const remote = await fetchFromFirestore(userId);
      remoteRead = true;
      if (remote) return remote;
    } catch {
      // fall through to local
    }
    if (local?.legacy) {
      // Adopt a legacy copy only when Firestore confirms this user has no
      // layout yet: stamp it and save it, so it is adopted once.
      if (!remoteRead) return normalizeCanvasLayout(DEFAULT_CANVAS_LAYOUT);
      writeToLocal(local.layout);
      firestore.setDoc(firestore.doc('canvasLayouts', userId), { ...local.layout, userId })
        .catch(error => console.warn('[canvasStore] Firestore save failed:', error));
      return local.layout;
    }
    return local?.layout ?? normalizeCanvasLayout(DEFAULT_CANVAS_LAYOUT);
  }

  // The page controller (src/js/canvas.js) owns the single save debounce,
  // so this writes at once: localStorage first, then Firestore.
  async function save(layout) {
    const normalized = normalizeCanvasLayout(layout);
    writeToLocal(normalized);

    try {
      const userId = await auth.getCurrentUserId();
      if (!userId) return;
      lastKnownUserId = userId;
      const docRef = firestore.doc('canvasLayouts', userId);
      // firestore.rules require userId on create of canvasLayouts/{userId}.
      emitEvent?.('bot:write-started', { type: 'saveCanvasLayout' });
      await firestore.setDoc(docRef, { ...normalized, userId });
    } catch (error) {
      console.warn('[canvasStore] Firestore save failed:', error);
    }
  }

  async function renameCategoryCard(currentName, nextName) {
    const current = (currentName || '').trim();
    const next = (nextName || '').trim();
    if (!current || !next || current === next) return false;

    const layout = await load();
    const currentLower = current.toLowerCase();
    const nextLower = next.toLowerCase();
    const hasMatch = layout.cards.some(c => c.categoryName.toLowerCase() === currentLower);
    if (!hasMatch) return false;

    const nextAlreadyExists =
      currentLower !== nextLower &&
      layout.cards.some(c => c.categoryName.toLowerCase() === nextLower);

    const nextCards = nextAlreadyExists
      ? layout.cards.filter(c => c.categoryName.toLowerCase() !== currentLower)
      : layout.cards.map(c =>
          c.categoryName.toLowerCase() === currentLower ? { ...c, categoryName: next } : c
        );

    await save({ ...layout, cards: nextCards });
    return true;
  }

  async function pinNote(noteId, coords = {}) {
    const cleanId = typeof noteId === 'string' ? noteId.trim() : '';
    if (!cleanId) throw new Error('noteId is required');

    const layout = await load();
    const existing = layout.noteCards.find((n) => n.noteId === cleanId);
    if (existing) {
      return { added: false, card: existing };
    }

    const zoom = layout.viewport?.zoom || 1;
    const baseX = (-Number(layout.viewport?.panX || 0)) / zoom + 160 + (layout.noteCards.length % 6) * 40;
    const baseY = (-Number(layout.viewport?.panY || 0)) / zoom + 120 + (layout.noteCards.length % 6) * 40;
    const card = {
      noteId: cleanId,
      x: snap20(coords.x !== undefined ? coords.x : baseX),
      y: snap20(coords.y !== undefined ? coords.y : baseY),
      width: Number(coords.width) || 0,
      bodyHeight: Number(coords.bodyHeight) || 0,
    };

    await save({
      ...layout,
      noteCards: [...layout.noteCards, card],
    });
    return { added: true, card };
  }

  async function unpinNote(noteId) {
    const cleanId = typeof noteId === 'string' ? noteId.trim() : '';
    if (!cleanId) return false;

    const layout = await load();
    const exists = layout.noteCards.some((n) => n.noteId === cleanId);
    if (!exists) return false;

    await save({
      ...layout,
      noteCards: layout.noteCards.filter((n) => n.noteId !== cleanId),
    });
    return true;
  }

  function subscribe(callback) {
    let unsubscribe = () => {};

    auth.getCurrentUserId().then(userId => {
      if (!userId) return;
      lastKnownUserId = userId;
      const docRef = firestore.doc('canvasLayouts', userId);
      unsubscribe = firestore.onSnapshot(docRef, (snap) => {
        if (!snap.exists()) {
          callback(normalizeCanvasLayout(DEFAULT_CANVAS_LAYOUT));
          return;
        }
        callback(normalizeCanvasLayout(snap.data()));
      }, (error) => {
        console.warn('[canvasStore] snapshot listener error:', error);
      });
    }).catch(error => {
      console.error('[canvasStore] error getting user ID for subscription:', error);
    });

    return () => unsubscribe();
  }

  return { load, save, subscribe, renameCategoryCard, pinNote, unpinNote };
}
