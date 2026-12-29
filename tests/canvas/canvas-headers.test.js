// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/lib/haptics.js', () => ({ hapticImpact: vi.fn(), hapticSelection: vi.fn() }));

// jsdom has no CSS.escape
vi.stubGlobal('CSS', { escape: (value) => value });

const { createHeaderManager } = await import('../../src/js/canvas-headers.js');

describe('header pill navigation', () => {
  let engine;
  let state;
  let pill;

  beforeEach(() => {
    document.body.innerHTML = '<div id="viewport"><div id="surface"></div></div><div id="pills"></div>';
    state = { panX: 0, panY: 0, zoom: 1 };
    engine = { getState: () => state, animateTo: vi.fn(), snapToGrid: (x, y) => ({ x, y }) };
    createHeaderManager(document.getElementById('surface'), document.getElementById('pills'), engine)
      .addHeader('h1', 'Plans', 400, 200);
    pill = document.querySelector('.canvas-header-pill');
  });

  it.each([0.25, 1, 3])('pans to the header at 100%% zoom when the zoom is %s', (zoom) => {
    state.zoom = zoom;
    pill.click();
    expect(engine.animateTo).toHaveBeenCalledTimes(1);
    expect(engine.animateTo).toHaveBeenCalledWith(24 - 400, 24 - 200, 1);
  });

  it('stops below the iPhone status bar', () => {
    document.getElementById('viewport').style.scrollPaddingTop = '86px';
    pill.click();
    expect(engine.animateTo).toHaveBeenCalledWith(24 - 400, 86 - 200, 1);
  });
});
