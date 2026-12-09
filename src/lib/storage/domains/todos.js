import { createDomainStore } from '../domain-store.js';

const COLLECTION = 'todos';

export const TODO_SLOTS = ['morning', 'afternoon', 'evening'];

function normalizeTodo(source = {}, fallbackId) {
  const data = source || {};
  const ts = data.createdAt ?? data.created_at;
  let createdAt = Date.now();
  if (typeof ts === 'number') createdAt = ts;
  else if (ts?.toMillis) createdAt = ts.toMillis();

  const slot = TODO_SLOTS.includes(data.slot) ? data.slot : 'morning';

  return {
    id: data.id || fallbackId,
    text: data.text ?? '',
    completed: Boolean(data.completed),
    slot,
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : createdAt,
    createdAt,
  };
}

export function createTodosStore(deps, writer) {
  const { firestore, auth, perfMonitor } = deps;

  const store = createDomainStore({
    collectionName: COLLECTION,
    normalize: normalizeTodo,
    serialize: (item) => item,
    sortFn: (a, b) => a.sortOrder - b.sortOrder,
    emitCachedOnSubscribe: true,
  }, deps);

  const collectionRef = firestore.collection(COLLECTION);

  writer.register('saveTodo', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    const fsPayload = { ...payload };
    if (typeof fsPayload.createdAt === 'number') {
      fsPayload.createdAt = firestore.Timestamp.fromMillis(fsPayload.createdAt);
    }
    await firestore.setDoc(docRef, fsPayload);
    perfMonitor.trackWrite(1);
  });

  writer.register('updateTodoText', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    await firestore.updateDoc(docRef, { text: payload.text });
    perfMonitor.trackWrite(1);
  });

  writer.register('updateTodoCompleted', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    await firestore.updateDoc(docRef, { completed: payload.completed });
    perfMonitor.trackWrite(1);
  });

  writer.register('deleteTodo', async (payload) => {
    const docRef = firestore.doc(collectionRef, payload.id);
    await firestore.deleteDoc(docRef);
    perfMonitor.trackWrite(1);
  });

  async function add({ slot, text = '' }) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');
    const id = firestore.doc(collectionRef).id;
    const createdAt = Date.now();
    const payload = {
      id, userId, text, completed: false, slot,
      sortOrder: createdAt, createdAt,
    };
    await writer.run({
      type: 'saveTodo',
      payload,
      userId,
      applyLocal: () => {
        store.updateCache((items) => {
          items.push(normalizeTodo(payload, id));
          return items;
        });
      },
    });
    return id;
  }

  async function updateText(id, text) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');
    await writer.run({
      type: 'updateTodoText',
      payload: { id, text },
      userId,
      applyLocal: () => {
        store.updateCache((items) => items.map((t) => t.id === id ? { ...t, text } : t));
      },
    });
  }

  async function setCompleted(id, completed) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');
    await writer.run({
      type: 'updateTodoCompleted',
      payload: { id, completed },
      userId,
      applyLocal: () => {
        store.updateCache((items) => items.map((t) => t.id === id ? { ...t, completed } : t));
      },
    });
  }

  async function deleteTodo(id) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');
    await writer.run({
      type: 'deleteTodo',
      payload: { id },
      userId,
      applyLocal: () => {
        store.updateCache((items) => items.filter((t) => t.id !== id));
      },
    });
  }

  return {
    subscribe: store.subscribe,
    getAll: store.getAll,
    getCached: store.getCached,
    add,
    updateText,
    setCompleted,
    delete: deleteTodo,
  };
}
