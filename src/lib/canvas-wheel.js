const LINE_HEIGHT_PX = 16;
const PAGE_HEIGHT_PX = 400;
const WHEEL_ZOOM_SENSITIVITY = 0.008;

export function normalizeWheelDeltas({ deltaX = 0, deltaY = 0, deltaMode = 0 } = {}) {
  const multiplier =
    deltaMode === 1 ? LINE_HEIGHT_PX : deltaMode === 2 ? PAGE_HEIGHT_PX : 1;
  // Normalize -0 to +0 for clean equality checks
  const dx = (Number(deltaX) || 0) * multiplier;
  const dy = (Number(deltaY) || 0) * multiplier;
  return {
    dx: dx === 0 ? 0 : dx,
    dy: dy === 0 ? 0 : dy,
  };
}

function canScrollVertically(bodyEl, dy) {
  if (!bodyEl || dy === 0) return false;
  const hostCard = bodyEl.closest?.('.canvas-card, .canvas-note-card');
  if (hostCard && !hostCard.classList.contains('is-focused')) {
    return false;
  }
  const scrollHeight = Number(bodyEl.scrollHeight) || 0;
  const clientHeight = Number(bodyEl.clientHeight) || 0;
  const scrollTop = Number(bodyEl.scrollTop) || 0;
  if (scrollHeight <= clientHeight + 1) return false;
  if (dy > 0) {
    return scrollTop + clientHeight < scrollHeight - 1;
  }
  return scrollTop > 0;
}

export function classifyWheelEvent(event = {}) {
  if (event.ctrlKey || event.metaKey) {
    return { action: 'zoom' };
  }

  const { dx, dy } = normalizeWheelDeltas(event);
  const bodyEl = event.target?.closest?.('.canvas-card__body, .canvas-note-card__body');
  if (bodyEl && Math.abs(dy) >= Math.abs(dx) && canScrollVertically(bodyEl, dy)) {
    return { action: 'native-scroll' };
  }

  return {
    action: 'pan',
    dx: dx === 0 ? 0 : -dx,
    dy: dy === 0 ? 0 : -dy,
  };
}

export function computeWheelZoom({
  state,
  deltaY = 0,
  deltaMode = 0,
  clientX = 0,
  clientY = 0,
  viewportRect = { left: 0, top: 0, width: 0, height: 0 },
  zoomMin = 0.25,
  zoomMax = 3.0,
} = {}) {
  const { dy } = normalizeWheelDeltas({ deltaY, deltaMode });
  const factor = Math.exp(-dy * WHEEL_ZOOM_SENSITIVITY);
  const nextZoom = Math.max(zoomMin, Math.min(zoomMax, state.zoom * factor));
  if (nextZoom === state.zoom) {
    return { panX: state.panX, panY: state.panY, zoom: state.zoom };
  }

  const cursorX = clientX - (viewportRect.left || 0);
  const cursorY = clientY - (viewportRect.top || 0);
  const scale = nextZoom / state.zoom;

  return {
    panX: cursorX - scale * (cursorX - state.panX),
    panY: cursorY - scale * (cursorY - state.panY),
    zoom: nextZoom,
  };
}
