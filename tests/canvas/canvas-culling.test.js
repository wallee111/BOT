// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  computeSurfaceFrustum,
  isRectInFrustum,
  createViewportCuller,
} from '../../src/lib/canvas-culling.js';
import { createCardManager } from '../../src/js/canvas-cards.js';

function makeFakeEngine(initial = { panX: 0, panY: 0, zoom: 1 }) {
  const state = { ...initial };
  return {
    getState: () => ({ ...state }),
    setState: (next) => Object.assign(state, next),
    snapToGrid: (x, y) => ({ x, y }),
    isDesktop: () => true,
  };
}

describe('canvas-culling (60fps large board viewport culling)', () => {
  beforeEach(() => {
    sessionStorage.setItem('bot_demo_mode', 'true');
    document.body.innerHTML = '<div id="vp"><div id="surf"></div></div>';
  });

  it('computes exact surface-space frustum accounting for pan, zoom, and overscan', () => {
    const frustum = computeSurfaceFrustum(
      { panX: -400, panY: -200, zoom: 0.5 },
      { width: 1000, height: 800 },
      320
    );
    expect(frustum).toEqual({
      minX: 160,
      maxX: 3440,
      minY: -240,
      maxY: 2640,
    });

    expect(isRectInFrustum({ x: 200, y: 100, width: 320, height: 240 }, frustum)).toBe(true);
    expect(isRectInFrustum({ x: 5000, y: 100, width: 320, height: 240 }, frustum)).toBe(false);
  });

  it('leaves all cards hydrated below threshold (40 items)', () => {
    const viewportEl = document.getElementById('vp');
    const surfaceEl = document.getElementById('surf');
    viewportEl.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
    const engine = makeFakeEngine();
    const cardMgr = createCardManager(surfaceEl, engine);

    for (let i = 0; i < 10; i += 1) {
      cardMgr.addCard(`Cat-${i}`, i * 2000, 0, [], {});
    }

    const culler = createViewportCuller({
      viewportEl,
      surfaceEl,
      engine,
      dehydrate: (el) => cardMgr.dehydrateCard(el),
      hydrate: (el) => cardMgr.hydrateCard(el),
      threshold: 40,
    });
    culler.update();

    expect(surfaceEl.querySelectorAll('[data-culled="true"]')).toHaveLength(0);
    culler.destroy();
  });

  it('dehydrates off-screen card bodies on 150-card boards, preserves focusable shells, skips active/selected cards, and rehydrates on pan', () => {
    const viewportEl = document.getElementById('vp');
    const surfaceEl = document.getElementById('surf');
    viewportEl.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800 });
    const engine = makeFakeEngine({ panX: 0, panY: 0, zoom: 1 });
    const cardMgr = createCardManager(surfaceEl, engine);

    const sampleIdeas = [
      { id: 'i-1', text: 'Visible idea', categories: ['Cat-0'], createdAt: 100 },
      { id: 'i-50', text: 'Far away idea', categories: ['Cat-50'], createdAt: 200 },
      { id: 'i-60', text: 'Selected far idea', categories: ['Cat-60'], createdAt: 300 },
    ];

    const cards = [];
    for (let i = 0; i < 150; i += 1) {
      const card = cardMgr.addCard(`Cat-${i}`, (i % 15) * 800, Math.floor(i / 15) * 700, sampleIdeas, {});
      cards.push(card);
    }

    // Mark off-screen Cat-60 as selected -> must NOT be culled
    cards[60].classList.add('is-selected');

    const culler = createViewportCuller({
      viewportEl,
      surfaceEl,
      engine,
      dehydrate: (el) => cardMgr.dehydrateCard(el),
      hydrate: (el) => cardMgr.hydrateCard(el),
      threshold: 40,
      overscan: 320,
    });
    culler.update();

    // Near card Cat-0 at (0, 0) stays hydrated
    expect(cards[0].getAttribute('data-culled')).toBeNull();
    expect(cards[0].querySelector('.idea-bubble')).not.toBeNull();

    // Far card Cat-50 at (5 * 800 = 4000, 3 * 700 = 2100) is dehydrated, but outer shell stays focusable
    expect(cards[50].getAttribute('data-culled')).toBe('true');
    expect(cards[50].getAttribute('tabindex')).toBe('0');
    expect(cards[50].querySelector('.canvas-card__ideas').children).toHaveLength(0);

    // Selected card Cat-60 stays hydrated even though off-screen
    expect(cards[60].getAttribute('data-culled')).toBeNull();
    expect(cards[60].querySelector('.idea-bubble')).not.toBeNull();

    // Pan viewport directly over Cat-50 (4000, 2100) -> rehydrates cleanly!
    engine.setState({ panX: -3900, panY: -2000, zoom: 1 });
    culler.update();

    expect(cards[50].getAttribute('data-culled')).toBeNull();
    expect(cards[50].querySelector('.idea-bubble')).not.toBeNull();
    expect(cards[50].textContent).toContain('Far away idea');

    culler.destroy();
  });
});
