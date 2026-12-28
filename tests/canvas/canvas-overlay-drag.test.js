// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createOverlayDragController } from '../../src/js/canvas-overlay-drag.js';

// A 400x800 viewport. The menu is 50x200, 16px from the right edge, 100px from the bottom.
// jsdom has no layout, so the menu's rectangle is worked out from its styles.
const W = 50;
const H = 200;

function menuRect(el) {
  const [, dx = 0, dy = 0] = (el.style.transform.match(/translate\((-?[\d.]+)px, (-?[\d.]+)px\)/) || []).map(Number);
  const left = (el.style.left === '16px' ? 16 : 400 - 16 - W) + dx;
  const top = 800 - parseFloat(el.style.bottom) - H + dy;
  return { left, top, right: left + W, bottom: top + H, width: W, height: H };
}

describe('add menu drag', () => {
  let menu, handle, ctrl;

  const fire = (type, x, y, extra = {}) => handle.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, clientX: x, clientY: y, ...extra,
  }));

  beforeEach(() => {
    document.body.innerHTML = '<div id="vp"><div id="menu" style="bottom: 100px"></div></div>';
    const viewport = document.getElementById('vp');
    menu = document.getElementById('menu');
    viewport.getBoundingClientRect = () => ({ left: 0, top: 0, right: 400, bottom: 800, width: 400, height: 800 });
    menu.getBoundingClientRect = () => menuRect(menu);
    ctrl = createOverlayDragController(menu, viewport);
    handle = menu.querySelector('.canvas-add-overlay__drag-handle');
  });

  afterEach(() => ctrl.destroy());

  it('moves as far as the finger, with no hold first', () => {
    const top = menuRect(menu).top;
    fire('pointerdown', 360, 500);
    const moved = [];
    for (let i = 1; i <= 10; i++) {
      fire('pointermove', 360, 500 - 5 * i);
      moved.push(top - menuRect(menu).top);
    }
    expect(moved).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45, 50]);
  });

  // A fast finger or mouse can go a long way before the first event arrives
  it('does not lose the first step of a fast drag', () => {
    const top = menuRect(menu).top;
    fire('pointerdown', 360, 500);
    fire('pointermove', 360, 350);
    expect(top - menuRect(menu).top).toBe(150);
  });

  it('stays where the finger let go', () => {
    fire('pointerdown', 360, 500);
    fire('pointermove', 360, 400);
    const dropped = menuRect(menu).top;
    fire('pointerup', 360, 400);
    expect(menuRect(menu).top).toBe(dropped);
    expect(menu.style.bottom).toBe('200px');
    expect(menu.style.transform).toBe('');
  });

  it('goes to the nearest side', () => {
    fire('pointerdown', 360, 510);
    fire('pointermove', 350, 510);
    fire('pointermove', 60, 510);
    fire('pointerup', 60, 510);
    expect(ctrl.getSide()).toBe('left');
    expect(menuRect(menu).left).toBe(16);
  });

  it('does not move on a tap', () => {
    fire('pointerdown', 360, 510);
    fire('pointermove', 361, 512);
    fire('pointerup', 361, 512);
    expect(menu.style.bottom).toBe('100px');
    expect(menu.classList.contains('is-dragging')).toBe(false);
  });

  it('stays inside the viewport', () => {
    fire('pointerdown', 360, 510);
    fire('pointermove', 360, 500);
    fire('pointermove', 360, -2000);
    fire('pointerup', 360, -2000);
    expect(menuRect(menu).top).toBe(12);
    fire('pointerdown', 360, 20);
    fire('pointermove', 360, 30);
    fire('pointermove', 360, 3000);
    fire('pointerup', 360, 3000);
    expect(menuRect(menu).bottom).toBe(788);
  });

  it('ignores a second finger, and keeps the place when the system cancels the drag', () => {
    const top = menuRect(menu).top;
    fire('pointerdown', 360, 500);
    fire('pointermove', 360, 490);
    fire('pointermove', 360, 100, { pointerId: 2, isPrimary: false });
    expect(menuRect(menu).top).toBe(top - 10);
    fire('pointermove', 360, 450);
    fire('pointercancel', 0, 0);
    expect(menuRect(menu).top).toBe(top - 50);
    expect(ctrl.getSide()).toBe('right');
  });

  it('moves with the arrow keys', () => {
    const press = (key) => handle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    press('ArrowUp');
    expect(menu.style.bottom).toBe('140px');
    press('ArrowLeft');
    expect(ctrl.getSide()).toBe('left');
  });
});
