// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createCanvasKeyboardController } from '../../src/lib/canvas-keyboard.js';

function makeFakeEngine(initial = { panX: 0, panY: 0, zoom: 1 }) {
  const state = { ...initial };
  return {
    getState: () => ({ ...state }),
    getGridSize: () => 40,
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    zoomReset: vi.fn(),
    animateTo: vi.fn((px, py, z) => {
      state.panX = px;
      state.panY = py;
      state.zoom = z;
    }),
  };
}

describe('createCanvasKeyboardController (WCAG 2.2 AA)', () => {
  let viewportEl;
  let surfaceEl;
  let announcerEl;
  let engine;

  beforeEach(() => {
    document.body.innerHTML = `
      <div id="canvasViewport" tabindex="0">
        <div id="canvasSurface">
          <div class="canvas-card" id="cardWork" data-category="Work" aria-label="Work category" tabindex="0" style="transform: translate(80px, 120px); width: 320px;">
            <div class="canvas-card__body" style="max-height: 400px;">
              <textarea id="inlineInput">hello</textarea>
            </div>
          </div>
          <div class="canvas-header" id="hdr1" data-header-id="hdr-1" aria-label="Sprint section header" tabindex="0" style="transform: translate(480px, 40px);">
            <div class="canvas-header__text" contenteditable="false">Sprint</div>
          </div>
        </div>
      </div>
      <div id="canvasLiveAnnouncer" role="status" aria-live="polite"></div>
    `;
    viewportEl = document.getElementById('canvasViewport');
    surfaceEl = document.getElementById('canvasSurface');
    announcerEl = document.getElementById('canvasLiveAnnouncer');
    viewportEl.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      width: 1000,
      height: 700,
    });
    engine = makeFakeEngine();
  });

  it('moves a focused card by 40px on ArrowRight and 200px on Shift+ArrowDown with aria-live announcements', () => {
    const onItemMoved = vi.fn();
    const ctrl = createCanvasKeyboardController({
      viewportEl,
      surfaceEl,
      announcerEl,
      engine,
      onItemMoved,
    });

    const card = document.getElementById('cardWork');
    card.focus();

    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(card.style.transform).toBe('translate(120px, 120px)');
    expect(onItemMoved).toHaveBeenCalledWith(card, 120, 120);
    expect(announcerEl.textContent).toBe('Work category moved to X 120, Y 120');

    card.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true })
    );
    expect(card.style.transform).toBe('translate(120px, 320px)');
    expect(onItemMoved).toHaveBeenLastCalledWith(card, 120, 320);

    ctrl.destroy();
  });

  it('moves all multi-selected items together on ArrowKeys and calls onGroupMoved', () => {
    const card = document.getElementById('cardWork');
    const hdr = document.getElementById('hdr1');
    const selected = new Set([card, hdr]);
    const onGroupMoved = vi.fn();

    const ctrl = createCanvasKeyboardController({
      viewportEl,
      surfaceEl,
      announcerEl,
      engine,
      selectionManager: {
        getSelectedItems: () => selected,
        isSelected: (el) => selected.has(el),
      },
      onGroupMoved,
    });

    card.focus();
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(card.style.transform).toBe('translate(40px, 120px)');
    expect(hdr.style.transform).toBe('translate(440px, 40px)');
    expect(onGroupMoved).toHaveBeenCalledWith([
      { el: card, x: 40, y: 120 },
      { el: hdr, x: 440, y: 40 },
    ]);

    ctrl.destroy();
  });

  it('resizes a focused card on Alt+ArrowRight / Alt+ArrowDown within bounds and announces dimensions', () => {
    const onItemResized = vi.fn();
    const ctrl = createCanvasKeyboardController({
      viewportEl,
      surfaceEl,
      announcerEl,
      engine,
      onItemResized,
    });

    const card = document.getElementById('cardWork');
    card.focus();

    card.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true })
    );
    expect(card.style.width).toBe('360px');
    expect(onItemResized).toHaveBeenCalledWith(card, 360, 400);
    expect(announcerEl.textContent).toContain('360 by 400');

    ctrl.destroy();
  });

  it('removes a focused card shell on Delete/Backspace, shifts focus safely, and ignores Backspace inside editable inputs', () => {
    const onItemRemoved = vi.fn((el) => el.remove());
    const ctrl = createCanvasKeyboardController({
      viewportEl,
      surfaceEl,
      announcerEl,
      engine,
      onItemRemoved,
    });

    // Inside textarea -> ignored
    const textarea = document.getElementById('inlineInput');
    textarea.focus();
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
    expect(onItemRemoved).not.toHaveBeenCalled();

    // On card shell -> removes and moves focus to remaining item
    const card = document.getElementById('cardWork');
    card.focus();
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
    expect(onItemRemoved).toHaveBeenCalledWith(card);
    expect(document.activeElement).toBe(document.getElementById('hdr1'));

    ctrl.destroy();
  });

  it('supports +, -, 0 zoom shortcuts outside editable inputs (ignoring Cmd/Ctrl browser zoom) and auto-pans when focusing off-screen items', () => {
    const ctrl = createCanvasKeyboardController({
      viewportEl,
      surfaceEl,
      announcerEl,
      engine,
    });

    viewportEl.focus();
    viewportEl.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));
    expect(engine.zoomIn).toHaveBeenCalledTimes(1);

    viewportEl.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true }));
    expect(engine.zoomOut).toHaveBeenCalledTimes(1);

    viewportEl.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true }));
    expect(engine.zoomReset).toHaveBeenCalledTimes(1);

    // Cmd/Ctrl + '+' is browser zoom -> ignored
    viewportEl.dispatchEvent(
      new KeyboardEvent('keydown', { key: '+', metaKey: true, bubbles: true })
    );
    expect(engine.zoomIn).toHaveBeenCalledTimes(1);

    // Off-screen focus triggers engine.animateTo
    const hdr = document.getElementById('hdr1');
    hdr.style.transform = 'translate(3000px, 2400px)';
    hdr.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(engine.animateTo).toHaveBeenCalled();

    ctrl.destroy();
  });
});
