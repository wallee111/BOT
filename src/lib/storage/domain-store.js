// Generic store for a user-scoped Firestore collection.
//
// Offline persistence belongs to the Firestore SDK (persistent IndexedDB
// cache, see storage/index.js). This store only keeps an in-memory copy so
// pages can read synchronously (getCached) and apply optimistic updates.

const DEFAULT_MEMORY_TTL = 5 * 60 * 1000;

export function createDomainStore(config, deps) {
  const {
    collectionName, normalize, serialize, sortFn,
    emitCachedOnSubscribe = false, memoryTTL = DEFAULT_MEMORY_TTL,
  } = config;
  const { firestore, auth, perfMonitor } = deps;

  const collectionRef = firestore.collection(collectionName);

  let memory = null;
  let memoryAt = 0;
  let activeListeners = 0;

  function setMemory(items) {
    memory = items;
    memoryAt = Date.now();
  }

  function sortItems(items) {
    return sortFn ? items.sort(sortFn) : items;
  }

  function getCached() {
    return memory ? [...memory] : [];
  }

  function _setCache(items) {
    setMemory(items);
  }

  function updateCache(mutator) {
    const working = memory ? [...memory] : [];
    const next = sortItems(mutator(working) || []);
    setMemory(next);
    return next;
  }

  // Memory is current while a snapshot listener is attached; otherwise it is
  // trusted for memoryTTL to avoid re-reading the collection on every call.
  function isMemoryFresh() {
    if (!memory) return false;
    return activeListeners > 0 || (Date.now() - memoryAt) < memoryTTL;
  }

  function subscribe(callback) {
    let unsubscribe = () => {};
    // The listener attaches only after the async auth lookup. If the caller
    // unsubscribes before then, skip attaching so the listener can't leak.
    let cancelled = false;
    let attached = false;

    if (emitCachedOnSubscribe && memory && memory.length > 0) {
      callback([...memory]);
    }

    auth.getCurrentUserId().then(userId => {
      if (!userId || cancelled) return;
      const q = firestore.query(collectionRef, firestore.where('userId', '==', userId));
      attached = true;
      activeListeners += 1;
      unsubscribe = firestore.onSnapshot(q, (snapshot) => {
        const items = sortItems(snapshot.docs.map(doc => normalize(doc.data() || {}, doc.id)));
        setMemory(items);
        callback(items);
      }, (error) => {
        console.error(`[${collectionName}] Snapshot error:`, error);
        if (memory) callback([...memory]);
      });
    }).catch(error => {
      console.error(`[${collectionName}] Auth error in subscribe:`, error);
    });

    return () => {
      cancelled = true;
      if (attached) {
        attached = false;
        activeListeners -= 1;
      }
      unsubscribe();
    };
  }

  // Base save — domain stores that use the write runner override this
  async function save(item) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');
    const id = item.id || firestore.doc(collectionRef).id;
    const payload = serialize({ ...item, id, userId });
    const docRef = firestore.doc(collectionRef, id);
    await firestore.setDoc(docRef, payload);
    perfMonitor.trackWrite(1);
    return { ...item, id, userId };
  }

  async function deleteItem(id) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');
    const docRef = firestore.doc(collectionRef, id);
    await firestore.deleteDoc(docRef);
    perfMonitor.trackWrite(1);
    updateCache(items => items.filter(i => i.id !== id));
    return true;
  }

  async function update(id, fields) {
    const userId = await auth.getCurrentUserId();
    if (!userId) throw new Error('User must be authenticated');
    const docRef = firestore.doc(collectionRef, id);
    await firestore.updateDoc(docRef, fields);
    perfMonitor.trackWrite(1);
    updateCache(items => items.map(i => i.id === id ? { ...i, ...fields } : i));
    return true;
  }

  async function getAll({ force = false } = {}) {
    if (!force && isMemoryFresh()) {
      perfMonitor.trackCacheHit(collectionName);
      return [...memory];
    }
    perfMonitor.trackCacheMiss(collectionName);
    try {
      return await fetchFromFirestore();
    } catch (error) {
      console.error(`[${collectionName}] Firestore fetch failed, using memory`, error);
      return getCached();
    }
  }

  // With the persistent cache, getDocs answers from IndexedDB when offline.
  async function fetchFromFirestore() {
    perfMonitor.startTimer(`fetch_${collectionName}`);
    const userId = await auth.getCurrentUserId();
    if (!userId) return [];
    const q = firestore.query(collectionRef, firestore.where('userId', '==', userId));
    const snapshot = await firestore.getDocs(q);
    perfMonitor.trackRead(snapshot.size);
    const items = sortItems(snapshot.docs.map(doc => normalize(doc.data() || {}, doc.id)));
    setMemory(items);
    perfMonitor.endTimer(`fetch_${collectionName}`);
    return [...items];
  }

  return {
    subscribe, save, delete: deleteItem, update, getAll, getCached,
    updateCache, _setCache,
  };
}
