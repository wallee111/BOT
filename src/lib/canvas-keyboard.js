const ITEM_SELECTOR = '.canvas-card, .canvas-note-card, .canvas-header';

function parseTranslate(el) {
  const match = (el?.style?.transform || '').match(/translate\(\s*([^,]+),\s*([^)]+)\)/);
  return {
    x: parseFloat(match?.[1]) || 0,
    y: parseFloat(match?.[2]) || 0,
  };
}

function isEditableElement(target) {
  if (!target || typeof target.closest !== 'function') return false;
  if (target.closest('input, textarea, select, [contenteditable="true"]')) {
    return true;
  }
  return false;
}

function getItemLabel(el) {
  return (
    el.getAttribute('aria-label') ||
    el.dataset?.category ||
    el.querySelector?.('.canvas-note-card__title, .canvas-header__text')?.textContent?.trim() ||
    'Canvas item'
  );
}

export function createCanvasKeyboardController({
  viewportEl,
  surfaceEl,
  announcerEl = null,
  engine,
  selectionManager = null,
  onItemMoved,
  onGroupMoved,
  onItemResized,
  onItemRemoved,
  onHeaderEnterEdit,
} = {}) {
  if (!viewportEl || !surfaceEl || !engine) {
    return { destroy: () => {} };
  }

  function announce(message) {
    if (!announcerEl) return;
    // Clear first if identical so screen readers re-announce repeated nudges
    if (announcerEl.textContent === message) {
      announcerEl.textContent = '';
    }
    announcerEl.textContent = message;
  }

  function handleResize(e, itemEl) {
    const isCategoryCard = itemEl.classList.contains('canvas-card');
    const isNoteCard = itemEl.classList.contains('canvas-note-card');
    if (!isCategoryCard && !isNoteCard) return false;

    const maxWidth = isNoteCard ? 640 : 600;
    const minWidth = 240;
    const minHeight = 120;
    const maxHeight = 800;
    const step = (engine.getGridSize?.() || 40) * (e.shiftKey ? 3 : 1);

    const bodySelector = isNoteCard ? '.canvas-note-card__body' : '.canvas-card__body';
    const bodyEl = itemEl.querySelector(bodySelector);

    const currentWidth =
      parseInt(itemEl.style.width, 10) || itemEl.offsetWidth || (isNoteCard ? 340 : 320);
    const currentHeight =
      parseInt(bodyEl?.style?.maxHeight || '', 10) ||
      Number(itemEl.dataset.bodyHeight) ||
      bodyEl?.offsetHeight ||
      (isNoteCard ? 320 : 400);

    let nextWidth = currentWidth;
    let nextHeight = currentHeight;

    if (e.key === 'ArrowRight') nextWidth = Math.min(maxWidth, currentWidth + step);
    else if (e.key === 'ArrowLeft') nextWidth = Math.max(minWidth, currentWidth - step);
    else if (e.key === 'ArrowDown') nextHeight = Math.min(maxHeight, currentHeight + step);
    else if (e.key === 'ArrowUp') nextHeight = Math.max(minHeight, currentHeight - step);
    else return false;

    e.preventDefault();
    itemEl.style.width = `${nextWidth}px`;
    itemEl.dataset.bodyHeight = String(nextHeight);
    if (bodyEl) {
      bodyEl.style.maxHeight = `${nextHeight}px`;
    }

    onItemResized?.(itemEl, nextWidth, nextHeight);
    announce(`${getItemLabel(itemEl)} resized to ${nextWidth} by ${nextHeight}`);
    return true;
  }

  function handleArrowMove(e, itemEl) {
    const baseStep = engine.getGridSize?.() || 40;
    const step = baseStep * (e.shiftKey ? 5 : 1);
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return false;

    e.preventDefault();

    const selected = selectionManager?.getSelectedItems?.();
    if (selected && selected.size >= 2 && selectionManager.isSelected?.(itemEl)) {
      const movedItems = [];
      selected.forEach((el) => {
        const pos = parseTranslate(el);
        const nextX = pos.x + dx;
        const nextY = pos.y + dy;
        el.style.transform = `translate(${nextX}px, ${nextY}px)`;
        movedItems.push({ el, x: nextX, y: nextY });
      });
      onGroupMoved?.(movedItems);
      announce(`${movedItems.length} selected items moved to offset ${dx}, ${dy}`);
      return true;
    }

    const pos = parseTranslate(itemEl);
    const nextX = pos.x + dx;
    const nextY = pos.y + dy;
    itemEl.style.transform = `translate(${nextX}px, ${nextY}px)`;
    onItemMoved?.(itemEl, nextX, nextY);
    announce(`${getItemLabel(itemEl)} moved to X ${nextX}, Y ${nextY}`);
    return true;
  }

  function onKeyDown(e) {
    if (isEditableElement(e.target)) return;

    const isMod = e.metaKey || e.ctrlKey;
    const itemEl = e.target?.matches?.(ITEM_SELECTOR) ? e.target : null;

    // 1. Item-level shortcuts when focus is directly on a card/header shell
    if (itemEl && !isMod) {
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        if (e.altKey) {
          if (handleResize(e, itemEl)) return;
        } else if (handleArrowMove(e, itemEl)) {
          return;
        }
      }

      if (e.key === 'Enter' && itemEl.classList.contains('canvas-header')) {
        e.preventDefault();
        if (onHeaderEnterEdit) {
          onHeaderEnterEdit(itemEl);
        } else {
          const textEl = itemEl.querySelector('.canvas-header__text');
          if (textEl) {
            textEl.contentEditable = 'true';
            textEl.focus();
          }
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const allItems = [...surfaceEl.querySelectorAll(ITEM_SELECTOR)];
        const idx = allItems.indexOf(itemEl);
        const nextFocus =
          allItems[idx + 1] || allItems[idx - 1] || viewportEl;
        const label = getItemLabel(itemEl);

        if (onItemRemoved) {
          onItemRemoved(itemEl);
        } else {
          itemEl.remove();
        }
        announce(`${label} removed from canvas`);
        nextFocus?.focus?.({ preventScroll: true });
        return;
      }
    }

    // 2. Canvas zoom shortcuts (+ / =, -, 0) when no Cmd/Ctrl/Alt modifier is pressed
    if (!isMod && !e.altKey && !e.target?.closest?.('button, a')) {
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        engine.zoomIn?.();
        announce('Zoomed in');
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        engine.zoomOut?.();
        announce('Zoomed out');
      } else if (e.key === '0') {
        e.preventDefault();
        engine.zoomReset?.();
        announce('Zoom reset to 100%');
      }
    }
  }

  function onFocusIn(e) {
    const itemEl = e.target?.closest?.(ITEM_SELECTOR);
    if (!itemEl || !surfaceEl.contains(itemEl)) return;

    const viewRect = viewportEl.getBoundingClientRect?.();
    if (!viewRect || !viewRect.width || !viewRect.height) return;

    const { panX, panY, zoom } = engine.getState();
    const pos = parseTranslate(itemEl);
    const width = itemEl.offsetWidth || parseInt(itemEl.style.width, 10) || 320;
    const height = itemEl.offsetHeight || 200;

    const screenLeft = pos.x * zoom + panX;
    const screenTop = pos.y * zoom + panY;
    const screenRight = (pos.x + width) * zoom + panX;
    const screenBottom = (pos.y + height) * zoom + panY;

    const margin = 40;
    const isOffScreen =
      screenRight < margin ||
      screenLeft > viewRect.width - margin ||
      screenBottom < margin ||
      screenTop > viewRect.height - margin;

    if (isOffScreen) {
      const centerX = pos.x + width / 2;
      const centerY = pos.y + height / 2;
      const targetPanX = viewRect.width / 2 - centerX * zoom;
      const targetPanY = viewRect.height / 2 - centerY * zoom;
      engine.animateTo?.(targetPanX, targetPanY, zoom, 180);
    }
  }

  viewportEl.addEventListener('keydown', onKeyDown);
  surfaceEl.addEventListener('focusin', onFocusIn);

  return {
    announce,
    destroy() {
      viewportEl.removeEventListener('keydown', onKeyDown);
      surfaceEl.removeEventListener('focusin', onFocusIn);
    },
  };
}
