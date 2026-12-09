const CARD_SELECTOR = '.canvas-card, .canvas-note-card';

function parseTranslate(el) {
  const match = (el?.style?.transform || '').match(/translate\(\s*([^,]+),\s*([^)]+)\)/);
  return {
    x: parseFloat(match?.[1]) || 0,
    y: parseFloat(match?.[2]) || 0,
  };
}

export function computeSurfaceFrustum(
  { panX = 0, panY = 0, zoom = 1 } = {},
  { width = 0, height = 0 } = {},
  overscan = 320
) {
  const z = Number(zoom) || 1;
  return {
    minX: (-panX - overscan) / z,
    maxX: (width - panX + overscan) / z,
    minY: (-panY - overscan) / z,
    maxY: (height - panY + overscan) / z,
  };
}

export function isRectInFrustum(rect, frustum) {
  return (
    rect.x + rect.width >= frustum.minX &&
    rect.x <= frustum.maxX &&
    rect.y + rect.height >= frustum.minY &&
    rect.y <= frustum.maxY
  );
}

function isProtectedCard(el, doc) {
  if (
    el.classList.contains('is-focused') ||
    el.classList.contains('is-selected') ||
    el.classList.contains('is-dragging') ||
    el.classList.contains('is-resizing')
  ) {
    return true;
  }
  if (el.querySelector('.inline-edit, .canvas-card__add-idea.is-editing')) {
    return true;
  }
  const active = doc?.activeElement;
  if (active && (active === el || el.contains(active))) {
    return true;
  }
  return false;
}

export function createViewportCuller({
  viewportEl,
  surfaceEl,
  engine,
  dehydrate,
  hydrate,
  threshold = 40,
  overscan = 320,
} = {}) {
  if (!viewportEl || !surfaceEl || !engine) {
    return {
      update: () => {},
      schedule: () => {},
      destroy: () => {},
    };
  }

  let rafId = null;
  const doc = surfaceEl.ownerDocument || document;

  function update() {
    rafId = null;
    const cards = [...surfaceEl.querySelectorAll(CARD_SELECTOR)];
    if (cards.length < threshold) {
      for (const el of cards) {
        if (el.getAttribute('data-culled') === 'true') {
          hydrate?.(el);
        }
      }
      return;
    }

    const viewRect = viewportEl.getBoundingClientRect?.() || { width: 0, height: 0 };
    if (!viewRect.width && !viewRect.height) return;

    const frustum = computeSurfaceFrustum(engine.getState(), viewRect, overscan);

    for (const el of cards) {
      if (isProtectedCard(el, doc)) {
        if (el.getAttribute('data-culled') === 'true') {
          hydrate?.(el);
        }
        continue;
      }

      const pos = parseTranslate(el);
      const width =
        el.offsetWidth ||
        parseInt(el.style.width, 10) ||
        (el.classList.contains('canvas-note-card') ? 340 : 320);
      const height =
        el.offsetHeight ||
        Number(el.dataset.culledHeight) ||
        Number(el.dataset.bodyHeight) ||
        260;

      const visible = isRectInFrustum({ x: pos.x, y: pos.y, width, height }, frustum);
      const isCulled = el.getAttribute('data-culled') === 'true';

      if (visible && isCulled) {
        hydrate?.(el);
      } else if (!visible && !isCulled) {
        dehydrate?.(el);
      }
    }
  }

  function schedule() {
    if (rafId != null) return;
    rafId = requestAnimationFrame(update);
  }

  function onFocusIn(e) {
    const card = e.target?.closest?.(CARD_SELECTOR);
    if (card && card.getAttribute('data-culled') === 'true') {
      hydrate?.(card);
    }
  }

  surfaceEl.addEventListener('focusin', onFocusIn);

  return {
    update,
    schedule,
    destroy() {
      if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      surfaceEl.removeEventListener('focusin', onFocusIn);
    },
  };
}
