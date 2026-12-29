// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DEFAULT_PAN_PHYSICS, stepGlide, launchVelocity, createVelocityTracker } from '../../src/lib/pan-physics.js';
import { createCanvasEngine } from '../../src/js/canvas-engine.js';
import { createPhysicsPanel } from '../../src/js/canvas-physics-panel.js';

let engine;
let viewport;
let reduceMotion;
let cardClicks;

const fire = (el, type, x, y) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.assign(e, { pointerId: 1, isPrimary: true, pointerType: 'touch' });
  Object.defineProperty(e, 'timeStamp', { value: performance.now() });
  el.dispatchEvent(e);
  return e;
};
/** A flick to the right: 100px in 100ms (1px per ms) */
const flick = ({ pause = 0, end = 'pointerup' } = {}) => {
  fire(viewport, 'pointerdown', 100, 100);
  for (let i = 1; i <= 10; i++) {
    vi.advanceTimersByTime(10);
    fire(viewport, 'pointermove', 100 + i * 10, 100);
  }
  vi.advanceTimersByTime(pause);
  fire(viewport, end, 200, 100);
};
const panX = () => engine.getState().panX;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'Date'] });
  localStorage.clear();
  reduceMotion = false;
  cardClicks = 0;
  vi.stubGlobal('matchMedia', (query) => ({ matches: query.includes('reduced-motion') && reduceMotion }));
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  document.body.innerHTML = '<div id="viewport"><div id="surface"><div class="canvas-card"></div></div></div>';
  viewport = document.getElementById('viewport');
  viewport.querySelector('.canvas-card').addEventListener('click', () => { cardClicks++; });
  engine = createCanvasEngine(viewport, document.getElementById('surface'));
  engine.setPhysics({ glide: 325, strength: 1, topSpeed: 5, softness: 0 }); // fixed, whatever the default is
});
afterEach(() => {
  engine.destroy();
  vi.useRealTimers();
});

describe('the glide after a pan', () => {
  it('goes on after a flick, slows down and stops', () => {
    flick();
    expect(panX()).toBe(100);
    vi.advanceTimersByTime(200);
    const early = panX() - 100;
    vi.advanceTimersByTime(200);
    const late = panX() - 100 - early;
    expect(early).toBeGreaterThan(100);
    expect(late).toBeGreaterThan(0);
    expect(late).toBeLessThan(early);

    vi.advanceTimersByTime(3000);
    const end = panX();
    expect(end).toBeGreaterThan(400); // about speed × glide = 325px
    expect(end).toBeLessThan(430);
    vi.advanceTimersByTime(500);
    expect(panX()).toBe(end);
  });

  it.each([
    ['a pause before you let go', () => flick({ pause: 150 })],
    ['a canceled touch', () => flick({ end: 'pointercancel' })],
    ['glide set to 0', () => { engine.setPhysics({ glide: 0 }); flick(); }],
    ['"reduce motion" on', () => { reduceMotion = true; flick(); }],
  ])('does not start with %s', (_, act) => {
    act();
    vi.advanceTimersByTime(1000);
    expect(panX()).toBe(100);
  });

  it('stops under a new touch, and that touch does not tap the card', () => {
    const card = viewport.querySelector('.canvas-card');
    flick();
    vi.advanceTimersByTime(100);
    fire(card, 'pointerdown', 150, 100);
    const caught = panX();
    vi.advanceTimersByTime(500);
    fire(card, 'pointerup', 150, 100);
    expect(fire(card, 'mousedown', 150, 100).defaultPrevented).toBe(true); // keeps the focus where it is
    fire(card, 'click', 150, 100);
    vi.advanceTimersByTime(500);
    expect(panX()).toBe(caught);
    expect(cardClicks).toBe(0);

    fire(card, 'pointerdown', 150, 100);
    fire(card, 'pointerup', 150, 100);
    fire(card, 'click', 150, 100);
    expect(cardClicks).toBe(1);
  });

  it('stops for a zoom button and for a new layout', () => {
    flick();
    vi.advanceTimersByTime(50);
    engine.zoomReset();
    vi.advanceTimersByTime(2000);
    expect(panX()).toBe(0);
    flick();
    vi.advanceTimersByTime(50);
    engine.setState({ panX: 7, panY: 0, zoom: 1 });
    vi.advanceTimersByTime(1000);
    expect(panX()).toBe(7);
  });
});

describe('the default feel', () => {
  it('has the values that Will chose', () => {
    expect(DEFAULT_PAN_PHYSICS).toEqual({ glide: 150, strength: 1, topSpeed: 5, softness: 50 });
  });

  it('trails the finger, glides a little and stops', () => {
    engine.setPhysics(DEFAULT_PAN_PHYSICS);
    flick();
    expect(panX()).toBeLessThan(100);
    vi.advanceTimersByTime(3000);
    const end = panX();
    expect(end).toBeGreaterThan(230); // 100px drag + about 150px glide
    expect(end).toBeLessThan(260);
    vi.advanceTimersByTime(500);
    expect(panX()).toBe(end);
  });
});

describe('softness', () => {
  it('makes the board trail the finger, then reach it', () => {
    engine.setPhysics({ softness: 80 });
    fire(viewport, 'pointerdown', 100, 100);
    fire(viewport, 'pointermove', 200, 100);
    vi.advanceTimersByTime(50);
    expect(panX()).toBeGreaterThan(10);
    expect(panX()).toBeLessThan(90);
    vi.advanceTimersByTime(1500);
    expect(panX()).toBe(100);
  });
});

describe('pan physics', () => {
  it('glides the same distance at 60 and at 120 frames per second', () => {
    const run = (dt) => {
      let velocity = { x: 2, y: 0 };
      let distance = 0;
      while (velocity) ({ velocity, dx: distance } = ((s) => ({ ...s, dx: distance + s.dx }))(stepGlide(velocity, dt, 325)));
      return distance;
    };
    expect(Math.abs(run(1000 / 60) - run(1000 / 120))).toBeLessThan(1);
  });

  it('limits the speed and keeps the direction', () => {
    const v = launchVelocity({ x: 30, y: 40 }, { ...DEFAULT_PAN_PHYSICS, topSpeed: 5 });
    expect(v.x).toBeCloseTo(3);
    expect(v.y).toBeCloseTo(4);
    expect(launchVelocity({ x: 0.05, y: 0 }, DEFAULT_PAN_PHYSICS)).toBeNull();
  });

  it('has no speed without a movement', () => {
    const tracker = createVelocityTracker();
    expect(tracker.velocity(0)).toEqual({ x: 0, y: 0 });
    tracker.add(5, 10, 10);
    expect(tracker.velocity(5)).toEqual({ x: 0, y: 0 });
  });
});

describe('the physics panel', () => {
  it('changes the engine live, and keeps the values after a reload', () => {
    const panel = createPhysicsPanel(document.body, engine);
    const slider = panel.querySelector('[data-key="glide"]');
    slider.value = '700';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(engine.getPhysics().glide).toBe(700);
    expect(panel.querySelector('[data-value="glide"]').textContent).toBe('700 ms');

    engine.setPhysics(DEFAULT_PAN_PHYSICS);
    createPhysicsPanel(document.body, engine);
    expect(engine.getPhysics().glide).toBe(700);
  });

  it('sets a preset with one tap', () => {
    const panel = createPhysicsPanel(document.body, engine);
    panel.querySelector('[data-preset="Off"]').click();
    expect(engine.getPhysics().glide).toBe(0);
    panel.querySelector('[data-preset="Default"]').click();
    expect(engine.getPhysics()).toEqual({ ...DEFAULT_PAN_PHYSICS });
  });
});
