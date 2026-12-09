// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createNoteCardManager } from '../../src/js/canvas-notes.js';

function makeFakeEngine() {
  return {
    getState: () => ({ panX: 0, panY: 0, zoom: 1 }),
    snapToGrid: (x, y) => ({
      x: Math.round(x / 20) * 20,
      y: Math.round(y / 20) * 20,
    }),
    isDesktop: () => true,
  };
}

describe('createNoteCardManager', () => {
  let viewportEl;
  let surfaceEl;
  let engine;

  beforeEach(() => {
    document.body.innerHTML = '<div id="vp"><div id="surf"></div></div>';
    viewportEl = document.getElementById('vp');
    surfaceEl = document.getElementById('surf');
    engine = makeFakeEngine();
  });

  it('renders a sanitized rich-preview note card with Open in Notes link and remove button', () => {
    const onNoteCardRemoved = vi.fn();
    const mgr = createNoteCardManager(surfaceEl, engine, { onNoteCardRemoved });

    const note = {
      id: 'n1',
      title: 'Architecture Spec',
      content: '<p>Keep <strong>offline-first</strong></p><script>alert(1)</script>',
      updatedAt: 1000,
    };

    const el = mgr.addNoteCard('n1', 120, 240, new Map([['n1', note]]), 340, 280);
    expect(el.classList.contains('canvas-note-card')).toBe(true);
    expect(el.dataset.noteId).toBe('n1');
    expect(el.style.transform).toBe('translate(120px, 240px)');
    expect(el.style.width).toBe('340px');
    expect(el.querySelector('.canvas-note-card__title').textContent).toBe('Architecture Spec');
    expect(el.querySelector('.canvas-note-card__content script')).toBeNull();
    expect(el.querySelector('.canvas-note-card__content strong').textContent).toBe('offline-first');

    const openLink = el.querySelector('.canvas-note-card__open');
    expect(openLink.getAttribute('href')).toBe('/notes.html?note=n1');

    el.querySelector('.canvas-note-card__remove').click();
    expect(surfaceEl.querySelector('.canvas-note-card')).toBeNull();
    expect(onNoteCardRemoved).toHaveBeenCalledWith('n1');
  });

  it('renders a graceful deleted-note fallback state when noteId is missing', () => {
    const mgr = createNoteCardManager(surfaceEl, engine);
    const el = mgr.addNoteCard('missing-id', 40, 80, new Map());
    expect(el.classList.contains('is-missing')).toBe(true);
    expect(el.textContent).toContain('Note was deleted');
    expect(el.querySelector('.canvas-note-card__open')).toBeNull();
  });

  it('updates card DOM when note content changes and skips untouched cards via fingerprint', () => {
    const mgr = createNoteCardManager(surfaceEl, engine);
    const n1 = { id: 'n1', title: 'Draft 1', content: '<p>Alpha</p>', updatedAt: 10 };
    const n2 = { id: 'n2', title: 'Stable', content: '<p>Unchanged</p>', updatedAt: 10 };
    const initialMap = new Map([
      ['n1', n1],
      ['n2', n2],
    ]);

    const card1 = mgr.addNoteCard('n1', 0, 0, initialMap);
    const card2 = mgr.addNoteCard('n2', 400, 0, initialMap);
    const originalCard2ContentNode = card2.querySelector('.canvas-note-card__content').firstElementChild;

    mgr.updateAllNotes([
      { id: 'n1', title: 'Draft 2', content: '<p>Beta</p>', updatedAt: 20 },
      n2,
    ]);

    expect(card1.querySelector('.canvas-note-card__title').textContent).toBe('Draft 2');
    expect(card1.querySelector('.canvas-note-card__content').textContent).toContain('Beta');
    // Untouched n2 card preserved its exact DOM child without re-parsing
    expect(card2.querySelector('.canvas-note-card__content').firstElementChild).toBe(
      originalCard2ContentNode
    );
  });

  it('navigates to Notes when Enter is pressed on a focused note card', () => {
    const onOpenNote = vi.fn();
    const mgr = createNoteCardManager(surfaceEl, engine, { onOpenNote });
    const note = { id: 'n-enter', title: 'Spec', content: '<p>Hello</p>', updatedAt: 1 };
    const el = mgr.addNoteCard('n-enter', 0, 0, new Map([['n-enter', note]]));

    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onOpenNote).toHaveBeenCalledWith('n-enter', '/notes.html?note=n-enter');
  });
});
