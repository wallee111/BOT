// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  classifyWheelEvent,
  computeWheelZoom,
} from '../../src/lib/canvas-wheel.js';

describe('canvas-wheel (Figma/Freeform trackpad pan vs pinch-zoom)', () => {
  it('zooms when ctrlKey is true (macOS trackpad pinch or Ctrl+Wheel) even when target is inside a canvas card', () => {
    document.body.innerHTML = `
      <div class="canvas-card">
        <div class="canvas-card__body"><p id="inside">Idea</p></div>
      </div>
    `;
    const inside = document.getElementById('inside');

    const res = classifyWheelEvent({
      ctrlKey: true,
      metaKey: false,
      deltaX: 0,
      deltaY: -12,
      deltaMode: 0,
      target: inside,
    });
    expect(res.action).toBe('zoom');

    const zoomed = computeWheelZoom({
      state: { panX: 100, panY: 50, zoom: 1.0 },
      deltaY: -12,
      deltaMode: 0,
      clientX: 400,
      clientY: 300,
      viewportRect: { left: 0, top: 0, width: 800, height: 600 },
    });
    expect(zoomed.zoom).toBeGreaterThan(1.0);
    expect(zoomed.zoom).toBeLessThanOrEqual(3.0);
  });

  it('pans on unmodified two-finger trackpad scroll / mouse wheel over empty canvas', () => {
    document.body.innerHTML = '<div id="vp"><div id="surf"></div></div>';
    const surf = document.getElementById('surf');

    const res = classifyWheelEvent({
      ctrlKey: false,
      metaKey: false,
      deltaX: 20,
      deltaY: 35,
      deltaMode: 0,
      target: surf,
    });

    expect(res).toEqual({
      action: 'pan',
      dx: -20,
      dy: -35,
    });
  });

  it('delegates unmodified vertical wheel to native scroll when inside a focused scrollable card body with scroll room', () => {
    document.body.innerHTML = `
      <div class="canvas-card is-focused">
        <div class="canvas-card__body" id="body"><div id="item">Item</div></div>
      </div>
    `;
    const body = document.getElementById('body');
    Object.defineProperty(body, 'scrollHeight', { value: 600, configurable: true });
    Object.defineProperty(body, 'clientHeight', { value: 250, configurable: true });
    Object.defineProperty(body, 'scrollTop', { value: 40, writable: true, configurable: true });

    const res = classifyWheelEvent({
      ctrlKey: false,
      metaKey: false,
      deltaX: 0,
      deltaY: 30,
      deltaMode: 0,
      target: document.getElementById('item'),
    });

    expect(res.action).toBe('native-scroll');

    // Unfocused card body has pointer-events: none in CSS; even if targeted, canvas pans smoothly
    body.parentElement.classList.remove('is-focused');
    const unfocusedRes = classifyWheelEvent({
      ctrlKey: false,
      metaKey: false,
      deltaX: 0,
      deltaY: 30,
      deltaMode: 0,
      target: document.getElementById('item'),
    });
    expect(unfocusedRes.action).toBe('pan');
  });

  it('clamps zoom cleanly to [0.25, 3.0] and anchors cursor coordinates', () => {
    const viewportRect = { left: 10, top: 20, width: 800, height: 600 };
    const startState = { panX: 50, panY: -30, zoom: 1.0 };
    const clientX = 310; // cursorX = 300
    const clientY = 220; // cursorY = 200

    // Surface coordinate under cursor before zoom:
    const surfXBefore = (300 - startState.panX) / startState.zoom;
    const surfYBefore = (200 - startState.panY) / startState.zoom;

    const next = computeWheelZoom({
      state: startState,
      deltaY: -40,
      deltaMode: 0,
      clientX,
      clientY,
      viewportRect,
    });

    const surfXAfter = (300 - next.panX) / next.zoom;
    const surfYAfter = (200 - next.panY) / next.zoom;
    expect(surfXAfter).toBeCloseTo(surfXBefore, 5);
    expect(surfYAfter).toBeCloseTo(surfYBefore, 5);

    const maxClamped = computeWheelZoom({
      state: { panX: 0, panY: 0, zoom: 2.99 },
      deltaY: -500,
      deltaMode: 0,
      clientX,
      clientY,
      viewportRect,
    });
    expect(maxClamped.zoom).toBe(3.0);

    const minClamped = computeWheelZoom({
      state: { panX: 0, panY: 0, zoom: 0.26 },
      deltaY: 500,
      deltaMode: 0,
      clientX,
      clientY,
      viewportRect,
    });
    expect(minClamped.zoom).toBe(0.25);
  });
});
