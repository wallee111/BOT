import { escapeHtml } from '../lib/utils.js';
import { sanitizeNoteHtml } from '../lib/sanitize.js';
import { buildNoteUrl } from '../lib/deep-links.js';
import { showToast } from '../lib/toast.js';
import { hapticImpact, hapticSelection } from '../lib/haptics.js';
import { TOUCH_PAN_THRESHOLD } from './canvas-engine.js';

const DEFAULT_WIDTH = 340;
const MIN_WIDTH = 240;
const MAX_WIDTH = 640;
const DEFAULT_BODY_HEIGHT = 320;
const MIN_BODY_HEIGHT = 120;
const MAX_BODY_HEIGHT = 800;

const NOTE_BADGE_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';

function parseTranslate(el) {
  const match = (el.style.transform || '').match(/translate\(\s*([^,]+),\s*([^)]+)\)/);
  return {
    x: parseFloat(match?.[1]) || 0,
    y: parseFloat(match?.[2]) || 0,
  };
}

function toNotesMap(notesOrMap) {
  if (notesOrMap instanceof Map) return notesOrMap;
  if (Array.isArray(notesOrMap)) {
    return new Map(notesOrMap.filter((n) => n?.id).map((n) => [n.id, n]));
  }
  return new Map();
}

export function createNoteCardManager(surfaceEl, engine, options = {}) {
  const dragStates = new WeakMap();
  const prevFingerprints = new Map();
  let latestNotesMap = new Map();
  let selectionManager = null;
  let focusedCard = null;
  const LONG_PRESS_MS = 450;
  const LONG_PRESS_MOVE_TOLERANCE = TOUCH_PAN_THRESHOLD; // a pan ends the long press

  function focusCard(cardEl) {
    if (focusedCard === cardEl) return;
    unfocusCard();
    focusedCard = cardEl;
    cardEl?.classList.add('is-focused');
  }

  function unfocusCard() {
    if (!focusedCard) return;
    focusedCard.classList.remove('is-focused');
    focusedCard = null;
  }

  function computeFingerprint(note) {
    if (!note) return '__missing__';
    return `${note.title || ''}|${note.updatedAt || 0}|${note.content || ''}`;
  }

  function renderCardInterior(el, noteId, note, savedBodyHeight) {
    const url = buildNoteUrl(noteId);
    const titleText = note ? (note.title || '').trim() || 'Untitled' : 'Deleted note';
    el.setAttribute('aria-label', `${titleText} note card`);
    el.classList.toggle('is-missing', !note);

    const openLinkHtml = note
      ? `<a class="canvas-note-card__open" href="${escapeHtml(url)}" title="Open in Notes" aria-label="Open ${escapeHtml(titleText)} in Notes">Open in Notes &#8599;</a>`
      : '';

    const bodyInnerHtml = note
      ? `<div class="canvas-note-card__content">${
          sanitizeNoteHtml(note.content || '') || '<p class="canvas-note-card__empty">Empty note</p>'
        }</div>`
      : `<div class="canvas-note-card__missing">
           <p>Note was deleted</p>
         </div>`;

    el.innerHTML = `
      <div class="canvas-note-card__header">
        <span class="canvas-note-card__icon" aria-hidden="true">${NOTE_BADGE_ICON}</span>
        <span class="canvas-note-card__title">${escapeHtml(titleText)}</span>
        ${openLinkHtml}
        <button type="button" class="canvas-note-card__remove" aria-label="Remove note from canvas">&times;</button>
      </div>
      <div class="canvas-note-card__body">
        ${bodyInnerHtml}
      </div>
      <div class="canvas-note-card__resize-handle" data-resize="se"></div>
    `;

    // Ensure read-only preview: disable any contenteditable spans or checkboxes inside preview
    el.querySelectorAll('.canvas-note-card__content [contenteditable]').forEach((node) => {
      node.setAttribute('contenteditable', 'false');
    });
    el.querySelectorAll('.canvas-note-card__content input[type="checkbox"]').forEach((cb) => {
      cb.disabled = true;
    });

    const bodyEl = el.querySelector('.canvas-note-card__body');
    if (bodyEl) {
      const h = Number(savedBodyHeight) || Number(el.dataset.bodyHeight) || 0;
      if (h > 0) {
        bodyEl.style.maxHeight = `${h}px`;
      }
    }

    const openLink = el.querySelector('.canvas-note-card__open');
    if (openLink) {
      openLink.addEventListener('click', (e) => {
        e.stopPropagation();
        if (options.onOpenNote) {
          e.preventDefault();
          options.onOpenNote(noteId, url);
        }
      });
    }

    el.querySelector('.canvas-note-card__remove')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (focusedCard === el) unfocusCard();
      prevFingerprints.delete(noteId);
      el.remove();
      options.onNoteCardRemoved?.(noteId);
    });

    initNoteDrag(el);
    initNoteResize(el, noteId);
  }

  function addNoteCard(noteId, x, y, notesSource, savedWidth, savedBodyHeight) {
    const cleanId = String(noteId || '').trim();
    if (!cleanId) return null;

    const notesMap = toNotesMap(notesSource);
    notesMap.forEach((v, k) => latestNotesMap.set(k, v));
    const note = latestNotesMap.get(cleanId) || null;

    const el = document.createElement('div');
    el.className = 'canvas-note-card';
    el.dataset.noteId = cleanId;
    if (savedBodyHeight) el.dataset.bodyHeight = String(savedBodyHeight);
    el.style.transform = `translate(${Number(x) || 0}px, ${Number(y) || 0}px)`;
    el.style.width = `${Number(savedWidth) || DEFAULT_WIDTH}px`;
    el.setAttribute('role', 'region');
    el.setAttribute('tabindex', '0');

    renderCardInterior(el, cleanId, note, savedBodyHeight);
    prevFingerprints.set(cleanId, computeFingerprint(note));

    const ensureFocused = (event) => {
      if (focusedCard === el) return;
      // On touch, wait for the tap (click): a drag pans the canvas
      if (event?.type === 'pointerdown' && engine.pansFrom?.(el)) return;
      if (event?.target?.closest?.('.canvas-note-card__remove')) return;
      focusCard(el);
    };
    el.addEventListener('pointerdown', ensureFocused, { capture: true });
    el.addEventListener('focusin', ensureFocused);
    el.addEventListener('click', ensureFocused);

    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.target?.closest?.('button, a')) {
        if (el.classList.contains('is-missing')) return;
        e.preventDefault();
        const url = buildNoteUrl(cleanId);
        if (options.onOpenNote) {
          options.onOpenNote(cleanId, url);
        } else {
          window.location.href = url;
        }
      }
    });

    attachLongPressSelection(el);
    surfaceEl.appendChild(el);
    return el;
  }

  function removeNoteCard(noteId) {
    const cleanId = String(noteId || '').trim();
    if (!cleanId) return;
    const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(cleanId) : cleanId;
    const el = surfaceEl.querySelector(`.canvas-note-card[data-note-id="${escaped}"]`);
    if (el) {
      if (focusedCard === el) unfocusCard();
      el.remove();
    }
    prevFingerprints.delete(cleanId);
  }

  function updateAllNotes(notesArray) {
    latestNotesMap = toNotesMap(notesArray);
    surfaceEl.querySelectorAll('.canvas-note-card').forEach((cardEl) => {
      const noteId = cardEl.dataset.noteId;
      if (!noteId) return;
      if (cardEl.getAttribute('data-culled') === 'true') {
        prevFingerprints.delete(noteId);
        return;
      }
      const note = latestNotesMap.get(noteId) || null;
      const fp = computeFingerprint(note);
      if (prevFingerprints.get(noteId) === fp) return;
      prevFingerprints.set(noteId, fp);
      renderCardInterior(cardEl, noteId, note, Number(cardEl.dataset.bodyHeight) || 0);
    });
  }

  function dehydrateCard(cardEl) {
    if (!cardEl || cardEl.getAttribute('data-culled') === 'true') return;
    const measuredHeight = cardEl.offsetHeight || 200;
    cardEl.dataset.culledHeight = String(measuredHeight);
    cardEl.style.minHeight = `${measuredHeight}px`;
    const bodyEl = cardEl.querySelector('.canvas-note-card__body');
    if (bodyEl) bodyEl.innerHTML = '';
    cardEl.setAttribute('data-culled', 'true');
  }

  function hydrateCard(cardEl) {
    if (!cardEl || cardEl.getAttribute('data-culled') !== 'true') return;
    cardEl.removeAttribute('data-culled');
    cardEl.style.minHeight = '';
    const noteId = cardEl.dataset.noteId;
    if (!noteId) return;
    const note = latestNotesMap.get(noteId) || null;
    renderCardInterior(cardEl, noteId, note, Number(cardEl.dataset.bodyHeight) || 0);
    prevFingerprints.set(noteId, computeFingerprint(note));
  }

  function initNoteDrag(cardEl) {
    const headerEl = cardEl.querySelector('.canvas-note-card__header');
    if (!headerEl) return;

    const ds = {
      isPointerDown: false,
      isDragging: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      cardStartX: 0,
      cardStartY: 0,
    };
    dragStates.set(cardEl, ds);

    headerEl.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.canvas-note-card__remove, .canvas-note-card__open')) return;
      if (e.isPrimary === false) return;
      if (engine.pansFrom?.(cardEl)) return; // the canvas pans
      e.stopPropagation();

      if (selectionManager && selectionManager.startGroupDrag(e, cardEl)) {
        ds.isPointerDown = false;
        ds.isDragging = false;
        return;
      }

      const pos = parseTranslate(cardEl);
      ds.isPointerDown = true;
      ds.isDragging = false;
      ds.pointerId = e.pointerId;
      ds.startX = e.clientX;
      ds.startY = e.clientY;
      ds.cardStartX = pos.x;
      ds.cardStartY = pos.y;
      try {
        headerEl.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore in synthetic tests
      }
    });

    headerEl.addEventListener('pointermove', (e) => {
      if (!ds.isPointerDown || e.pointerId !== ds.pointerId) return;
      const zoom = engine.getState().zoom || 1;
      const dx = (e.clientX - ds.startX) / zoom;
      const dy = (e.clientY - ds.startY) / zoom;
      if (!ds.isDragging && Math.hypot(e.clientX - ds.startX, e.clientY - ds.startY) < 4) {
        return;
      }
      ds.isDragging = true;
      cardEl.classList.add('is-dragging');
      cardEl.style.transform = `translate(${ds.cardStartX + dx}px, ${ds.cardStartY + dy}px)`;
    });

    const endDrag = (e) => {
      if (!ds.isPointerDown || e.pointerId !== ds.pointerId) return;
      try {
        headerEl.releasePointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
      const wasDragging = ds.isDragging;
      ds.isPointerDown = false;
      ds.isDragging = false;
      ds.pointerId = null;
      cardEl.classList.remove('is-dragging');

      if (wasDragging) {
        const pos = parseTranslate(cardEl);
        const snapped = engine.snapToGrid(pos.x, pos.y);
        cardEl.style.transform = `translate(${snapped.x}px, ${snapped.y}px)`;
        hapticImpact('light');
        options.onNoteCardMoved?.(cardEl.dataset.noteId, snapped.x, snapped.y);
      }
    };

    headerEl.addEventListener('pointerup', endDrag);
    headerEl.addEventListener('pointercancel', endDrag);
  }

  function initNoteResize(cardEl, noteId) {
    const handle = cardEl.querySelector('.canvas-note-card__resize-handle');
    if (!handle) return;

    let resizing = false;
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let startWidth = DEFAULT_WIDTH;
    let startHeight = DEFAULT_BODY_HEIGHT;

    handle.addEventListener('pointerdown', (e) => {
      if (e.isPrimary === false) return;
      e.stopPropagation();
      resizing = true;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startWidth = cardEl.offsetWidth || parseInt(cardEl.style.width, 10) || DEFAULT_WIDTH;
      const bodyEl = cardEl.querySelector('.canvas-note-card__body');
      startHeight =
        bodyEl?.offsetHeight ||
        parseInt(bodyEl?.style.maxHeight || '', 10) ||
        DEFAULT_BODY_HEIGHT;
      cardEl.classList.add('is-resizing');
      try {
        handle.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
    });

    handle.addEventListener('pointermove', (e) => {
      if (!resizing || e.pointerId !== pointerId) return;
      const zoom = engine.getState().zoom || 1;
      const nextWidth = Math.max(
        MIN_WIDTH,
        Math.min(MAX_WIDTH, Math.round(startWidth + (e.clientX - startX) / zoom))
      );
      const nextHeight = Math.max(
        MIN_BODY_HEIGHT,
        Math.min(MAX_BODY_HEIGHT, Math.round(startHeight + (e.clientY - startY) / zoom))
      );
      cardEl.style.width = `${nextWidth}px`;
      cardEl.dataset.bodyHeight = String(nextHeight);
      const bodyEl = cardEl.querySelector('.canvas-note-card__body');
      if (bodyEl) bodyEl.style.maxHeight = `${nextHeight}px`;
    });

    const endResize = (e) => {
      if (!resizing || e.pointerId !== pointerId) return;
      resizing = false;
      pointerId = null;
      cardEl.classList.remove('is-resizing');
      try {
        handle.releasePointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
      const width = parseInt(cardEl.style.width, 10) || DEFAULT_WIDTH;
      const bodyHeight = Number(cardEl.dataset.bodyHeight) || DEFAULT_BODY_HEIGHT;
      options.onNoteCardResized?.(noteId, width, bodyHeight);
    };

    handle.addEventListener('pointerup', endResize);
    handle.addEventListener('pointercancel', endResize);
  }

  function attachLongPressSelection(cardEl) {
    let timer = null;
    let startX = 0;
    let startY = 0;

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    cardEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || !selectionManager) return;
      startX = e.clientX;
      startY = e.clientY;
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        if (selectionManager.isSelected(cardEl)) {
          selectionManager.deselectItem(cardEl);
        } else {
          selectionManager.selectItem(cardEl);
          hapticSelection();
          showToast('Selected for group move', { timeout: 900 });
        }
      }, LONG_PRESS_MS);
    });

    cardEl.addEventListener('pointermove', (e) => {
      if (!timer) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > LONG_PRESS_MOVE_TOLERANCE) {
        clearTimer();
      }
    });

    ['pointerup', 'pointercancel', 'pointerleave'].forEach((evt) => {
      cardEl.addEventListener(evt, clearTimer);
    });
  }

  function destroy() {
    unfocusCard();
    prevFingerprints.clear();
  }

  return {
    addNoteCard,
    removeNoteCard,
    updateAllNotes,
    focusCard,
    unfocusCard,
    isFocused: (el) => focusedCard === el,
    getFocusedCard: () => focusedCard,
    dehydrateCard,
    hydrateCard,
    setSelectionManager: (sm) => {
      selectionManager = sm;
    },
    destroy,
  };
}
