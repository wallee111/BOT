// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

const swipe = vi.hoisted(() => ({ handlers: null }));
const store = vi.hoisted(() => ({
  getCached: () => [],
  delete: vi.fn(async () => true),
  setArchived: vi.fn(async () => true),
  updateText: vi.fn(async () => true),
}));

vi.mock('../../src/lib/storage/active-storage.js', () => ({ getActiveStorage: () => ({ ideas: store }) }));
vi.mock('../../src/js/comments.js', () => ({ updateNoteCount: vi.fn() }));
vi.mock('../../src/js/idea-bubble.js', () => ({
  initSwipeGestures: (container, handlers) => { swipe.handlers = handlers; },
  cleanupSwipeGestures: vi.fn(),
}));

const { createCardManager } = await import('../../src/js/canvas-cards.js');

const IDEAS = [{ id: 'a', text: 'first', categories: ['Work'], createdAt: 1 }];
const toasts = () => [...document.querySelectorAll('.toast__message')].map((t) => t.textContent);

describe('swipe actions on a canvas card', () => {
  let row;

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '<div id="surface"></div>';
    const engine = { getState: () => ({ zoom: 1 }), snapToGrid: (x, y) => ({ x, y }), isDesktop: () => true };
    const card = createCardManager(document.getElementById('surface'), engine).addCard('Work', 0, 0, IDEAS, {});
    row = card.querySelector('.idea-row');
  });

  it('archives the idea on a right swipe, and can undo it', async () => {
    await swipe.handlers.onArchive(row);
    expect(store.setArchived).toHaveBeenCalledWith('a', true);
    expect(toasts()).toEqual(['Idea archived']);

    document.querySelector('.toast__action').click();
    expect(store.setArchived).toHaveBeenLastCalledWith('a', false);
  });

  it('deletes the idea after the user confirms', async () => {
    const done = swipe.handlers.onDelete(row, 'a');
    document.querySelector('.confirm-dialog__btn--confirm').click();
    await done;
    expect(store.delete).toHaveBeenCalledWith('a');
    expect(toasts()).toEqual(['Idea deleted']);
  });

  it('keeps the idea when the user cancels', async () => {
    const done = swipe.handlers.onDelete(row, 'a');
    document.querySelector('.confirm-dialog__btn--cancel').click();
    await done;
    expect(store.delete).not.toHaveBeenCalled();
  });

  it('saves an edit', async () => {
    swipe.handlers.onEdit(row, 'a');
    row.querySelector('.inline-edit__input').value = 'changed';
    row.querySelector('.inline-edit__save').click();
    await vi.waitFor(() => expect(store.updateText).toHaveBeenCalledWith('a', 'changed'));
  });
});
