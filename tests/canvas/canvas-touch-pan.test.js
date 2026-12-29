// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../src/lib/haptics.js', () => ({ hapticImpact: vi.fn(), hapticSelection: vi.fn() }));
vi.mock('../../src/lib/storage/active-storage.js', () => ({ getActiveStorage: () => ({ ideas: { getCached: () => [] } }) }));
vi.stubGlobal('CSS', { escape: (value) => value });

const { createCanvasEngine } = await import('../../src/js/canvas-engine.js');
const { createCardManager } = await import('../../src/js/canvas-cards.js');
const { createNoteCardManager } = await import('../../src/js/canvas-notes.js');
const { createHeaderManager } = await import('../../src/js/canvas-headers.js');

let engine;
let cards;
let notes;
let card;
let note;
let header;
let desktop;

const fire = (el, type, x, y, id = 1) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.assign(e, { pointerId: id, isPrimary: id === 1, pointerType: desktop ? 'mouse' : 'touch' });
  el.dispatchEvent(e);
};
// As in a browser: after the pan starts, the viewport gets the events
const drag = (el, dx, dy) => {
  const viewport = document.getElementById('viewport');
  fire(el, 'pointerdown', 100, 100);
  for (let i = 1; i <= 10; i++) {
    fire(viewport.classList.contains('is-panning') ? viewport : el, 'pointermove', 100 + (dx * i) / 10, 100 + (dy * i) / 10);
  }
  fire(viewport.classList.contains('is-panning') ? viewport : el, 'pointerup', 100 + dx, 100 + dy);
};
const tap = (el) => {
  fire(el, 'pointerdown', 100, 100);
  fire(el, 'pointermove', 103, 102);
  fire(el, 'pointerup', 103, 102);
  el.click();
};
const pan = () => [engine.getState().panX, engine.getState().panY];

beforeEach(() => {
  desktop = false;
  vi.stubGlobal('matchMedia', () => ({ matches: desktop }));
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  document.body.innerHTML = '<div id="viewport"><div id="surface"></div></div><div id="pills"></div>';
  const surface = document.getElementById('surface');
  engine = createCanvasEngine(document.getElementById('viewport'), surface, {
    onGestureStart: () => { cards.unfocusCard(); notes.unfocusCard(); },
  });
  engine.setPhysics({ glide: 0, softness: 0 }); // the canvas follows the finger exactly
  cards = createCardManager(surface, engine);
  notes = createNoteCardManager(surface, engine);
  card = cards.addCard('Work', 40, 40, [], {});
  note = notes.addNoteCard('n1', 400, 40, [{ id: 'n1', title: 'Note', content: '' }]);
  createHeaderManager(surface, document.getElementById('pills'), engine).addHeader('h1', 'Plans', 0, 0);
  header = document.querySelector('.canvas-header');
});
afterEach(() => engine.destroy());

describe('touch drag on the canvas', () => {
  const items = [
    ['a card', () => card],
    ['the title bar of a card', () => card.querySelector('.canvas-card__header')],
    ['a note', () => note],
    ['the title bar of a note', () => note.querySelector('.canvas-note-card__header')],
    ['a header', () => header],
  ];

  it.each(items)('pans when it starts on %s, and does not focus or move it', (_, el) => {
    const before = [card, note, header].map((x) => x.style.transform);
    drag(el(), 100, 50);
    // The pan starts after the first 10px or more, so the canvas does not jump
    expect(pan()).toEqual([90, 45]);
    expect(document.querySelector('.is-focused, .is-selected')).toBeNull();
    expect([card, note, header].map((x) => x.style.transform)).toEqual(before);
  });

  it('a tap focuses a card or a note and does not pan', () => {
    tap(card);
    expect(card.classList.contains('is-focused')).toBe(true);
    tap(note);
    expect(note.classList.contains('is-focused')).toBe(true);
    expect(pan()).toEqual([0, 0]);
  });

  it('a tap on a header still selects it', () => {
    tap(header);
    expect(header.classList.contains('is-selected')).toBe(true);
    expect(pan()).toEqual([0, 0]);
  });

  it('the tap that selects a header does not press its ×, the next one does', () => {
    const button = header.querySelector('.canvas-header__delete');
    const click = () => button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    fire(header, 'pointerdown', 100, 100);
    fire(header, 'pointerup', 100, 100);
    click(); // the browser sends it here, because the button is now on top
    expect(header.isConnected).toBe(true);
    fire(button, 'pointerdown', 100, 100);
    click();
    expect(header.isConnected).toBe(false);
  });

  it('a focused card keeps the drag: the title bar moves the card', () => {
    tap(card);
    drag(card, 100, 50);
    expect(pan()).toEqual([0, 0]);
    expect(card.classList.contains('is-focused')).toBe(true);
    drag(card.querySelector('.canvas-card__header'), 80, 40);
    expect(pan()).toEqual([0, 0]);
    expect(card.style.transform).toBe('translate(120px, 80px)');
  });

  it('two fingers on cards zoom and do not leave a pan behind', () => {
    fire(card, 'pointerdown', 100, 100, 1);
    fire(note, 'pointerdown', 200, 100, 2);
    fire(note, 'pointermove', 260, 100, 2);
    fire(note, 'pointermove', 300, 100, 2);
    expect(engine.getState().zoom).toBeGreaterThan(1);
    const state = engine.getState();
    fire(note, 'pointerup', 300, 100, 2);
    fire(card, 'pointermove', 160, 160, 1);
    fire(card, 'pointerup', 160, 160, 1);
    expect(engine.getState()).toEqual(state);
  });

  it('on a computer, the mouse still moves a card by its title bar', () => {
    desktop = true;
    drag(card.querySelector('.canvas-card__header'), 80, 40);
    expect(pan()).toEqual([0, 0]);
    expect(card.style.transform).toBe('translate(120px, 80px)');
  });
});

describe('the look of a card on touch', () => {
  it('keeps the focus ring after a tap', () => {
    // main.css hides the browser's focus outline after a tap, but not on a focused card
    const [, selector] = readFileSync('src/styles/main.css', 'utf8').match(/(\[tabindex\]\S*:focus):not\(:focus-visible\) \{/);
    card.focus();
    expect(card.matches(selector)).toBe(false);
    cards.unfocusCard();
    expect(card.matches(selector)).toBe(true);
  });

  it('shows the hover buttons only with a mouse', () => {
    const css = readFileSync('src/styles/canvas.css', 'utf8');
    const outside = css.replace(/@media \(hover: hover\) \{[\s\S]*?\n\}/g, '');
    expect(outside).not.toMatch(/\.canvas-(card|header):hover/);
    // The browser keeps its own focus on a tapped card after a pan, so only .is-focused shows the ×
    expect(css).not.toMatch(/\.canvas-card:focus-within/);
  });

  it('does not let a tap press a hidden × on touch', () => {
    const css = readFileSync('src/styles/canvas.css', 'utf8');
    const touch = css.match(/@media \(hover: none\) \{[\s\S]*?\n\}/)[0];
    expect(touch).toContain('.canvas-card:not(.is-focused) .canvas-card__remove');
    expect(touch).toContain('.canvas-header:not(.is-selected) .canvas-header__delete');
    expect(touch).toContain('pointer-events: none');
  });
});
