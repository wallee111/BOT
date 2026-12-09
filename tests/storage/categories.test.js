import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createCategoriesStore } from '../../src/lib/storage/domains/categories.js';
import { createTestDeps } from '../helpers/create-test-storage.js';

describe('createCategoriesStore', () => {
  let deps, categories;

  beforeEach(() => {
    deps = createTestDeps();
    categories = createCategoriesStore(deps);
  });

  it('getPalette returns empty object when no settings exist', async () => {
    const palette = await categories.getPalette();
    expect(palette).toEqual({});
  });

  it('setColor stores color in localStorage and Firestore', async () => {
    await categories.setColor('work', '#ff0000');
    const palette = await categories.getPalette();
    expect(palette.work?.color).toBe('#ff0000');
  });

  it('setVisibility updates visibility flag', async () => {
    await categories.setVisibility('work', false);
    const palette = await categories.getPalette();
    expect(palette.work?.visible).toBe(false);
  });

  it('circuit breaker disables Firestore after permission-denied', async () => {
    const origSetDoc = deps.firestore.setDoc.bind(deps.firestore);
    deps.firestore.setDoc = vi.fn().mockRejectedValue({ code: 'permission-denied' });
    await categories.setColor('work', '#ff0000');
    deps.firestore.setDoc = vi.fn().mockResolvedValue(undefined);
    await categories.setColor('personal', '#00ff00');
    expect(deps.firestore.setDoc).not.toHaveBeenCalled();
  });

  it('setColor writes to a user-scoped doc id with userId', async () => {
    await categories.setColor('Work', '#ff0000');
    const doc = deps.firestore._data.get('categorySettings/test-user_work');
    expect(doc).toMatchObject({ userId: 'test-user', name: 'Work', color: '#ff0000' });
    expect(deps.firestore._data.has('categorySettings/work')).toBe(false);
  });

  it('two users styling the same name write separate docs', async () => {
    const firestore = deps.firestore;
    const other = createCategoriesStore(createTestDeps({ firestore, auth: { getCurrentUserId: async () => 'user-b' } }));
    await categories.setColor('Work', '#ff0000');
    await other.setColor('Work', '#00ff00');
    expect(firestore._data.get('categorySettings/test-user_work').color).toBe('#ff0000');
    expect(firestore._data.get('categorySettings/user-b_work').color).toBe('#00ff00');
  });

  it('migrates a legacy doc to the scoped id on write', async () => {
    deps.firestore._seed('categorySettings', 'work', { userId: 'test-user', name: 'Work', color: '#111111' });
    const palette = await categories.getPalette({ force: true });
    expect(palette.Work.color).toBe('#111111');
    await categories.setColor('Work', '#222222');
    expect(deps.firestore._data.has('categorySettings/work')).toBe(false);
    expect(deps.firestore._data.get('categorySettings/test-user_work').color).toBe('#222222');
  });

  it('migrates a legacy doc even when nothing read Firestore first', async () => {
    deps.firestore._seed('categorySettings', 'work', { userId: 'test-user', name: 'Work', color: '#111111' });
    await categories.setColor('Work', '#222222');
    expect(deps.firestore._data.has('categorySettings/work')).toBe(false);
    expect(deps.firestore._data.get('categorySettings/test-user_work').color).toBe('#222222');
  });

  it('a scoped doc wins over a legacy doc with the same name', async () => {
    // 'AAA' sorts before 'work', so the legacy doc is read last.
    const firestore = deps.firestore;
    const store = createCategoriesStore(createTestDeps({ firestore, auth: { getCurrentUserId: async () => 'AAA' } }));
    firestore._seed('categorySettings', 'AAA_work', { userId: 'AAA', name: 'Work', color: '#222222' });
    firestore._seed('categorySettings', 'work', { userId: 'AAA', name: 'Work', color: '#111111' });
    const palette = await store.getPalette({ force: true });
    expect(palette.Work.color).toBe('#222222');
  });

  it('a failed legacy delete does not switch off Firestore sync', async () => {
    deps.firestore._seed('categorySettings', 'work', { userId: 'test-user', name: 'Work', color: '#111111' });
    const realDelete = deps.firestore.deleteDoc.bind(deps.firestore);
    deps.firestore.deleteDoc = vi.fn(async (ref) => {
      if (ref.path === 'categorySettings/work') throw { code: 'permission-denied' };
      return realDelete(ref);
    });
    await categories.setColor('Work', '#222222');
    await categories.setColor('Life', '#333333');
    expect(deps.firestore._data.get('categorySettings/test-user_life').color).toBe('#333333');
  });

  it('renameCategory writes userId and keeps the color', async () => {
    await categories.setColor('Work', '#ff0000');
    await categories.renameCategory('Work', 'Job');
    expect(deps.firestore._data.get('categorySettings/test-user_job')).toMatchObject({ userId: 'test-user', name: 'Job', color: '#ff0000' });
    expect(deps.firestore._data.has('categorySettings/test-user_work')).toBe(false);
  });

  it('trackUsage records timestamp in localStorage', () => {
    categories.trackUsage('work');
    const raw = deps.localStorage.getItem('category_usage_v1');
    const usage = JSON.parse(raw);
    expect(typeof usage.work).toBe('number');
  });

  it('getByRecentUsage sorts by most recent first', () => {
    deps.localStorage.setItem('category_usage_v1', JSON.stringify({
      work: 100, personal: 200, school: 50,
    }));
    const sorted = categories.getByRecentUsage(['work', 'personal', 'school']);
    expect(sorted[0]).toBe('personal');
    expect(sorted[2]).toBe('school');
  });

  it('subscribe calls back with palette on snapshot', async () => {
    deps.firestore._seed('categorySettings', 'work', { name: 'work', color: '#ff0000', userId: 'test-user' });
    const callback = vi.fn();
    categories.subscribe(callback);
    await vi.waitFor(() => expect(callback).toHaveBeenCalled());
    const palette = callback.mock.calls[0][0];
    expect(palette.work?.color).toBe('#ff0000');
  });

  it('cleanupUnused removes setting and emits event', async () => {
    deps.firestore._seed('categorySettings', 'orphan', { name: 'orphan', userId: 'test-user' });
    await categories.cleanupUnused(['orphan']);
    expect(deps.emitEvent).toHaveBeenCalledWith('categoryDeleted', expect.objectContaining({ category: 'orphan' }));
  });

  it('getPalette({ force: true }) drops deleted category colors instead of resurrecting from local cache', async () => {
    await categories.setColor('Work', '#ff0000');
    await deps.firestore.deleteDoc(deps.firestore.doc('categorySettings', 'test-user_work'));
    const palette = await categories.getPalette({ force: true });
    expect(palette.Work).toBeUndefined();
  });

  it('renameCategory preserves visible: false and does not write an empty Firestore doc when settings are default', async () => {
    await categories.setVisibility('Secret', false);
    await categories.renameCategory('Secret', 'Private');
    const palette = await categories.getPalette();
    expect(palette.Private).toEqual({ visible: false });
    expect(palette.Secret).toBeUndefined();
    expect(deps.firestore._data.get('categorySettings/test-user_private')).toMatchObject({
      userId: 'test-user',
      name: 'Private',
      visible: false,
    });

    // Default category (no custom color, visible: true) writes no categorySettings doc on rename
    const sizeBefore = deps.firestore._data.size;
    await categories.renameCategory('PlainA', 'PlainB');
    expect(deps.firestore._data.size).toBe(sizeBefore);
    expect(deps.firestore._data.has('categorySettings/test-user_plainb')).toBe(false);
  });
});
