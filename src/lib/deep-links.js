const VALID_CANVAS_FOCUS_KINDS = new Set(['category', 'header', 'note']);

export function parseDeepLink(search = '') {
  const params = new URLSearchParams(search || '');
  const action = (params.get('action') || '').trim() || null;
  const noteId = (params.get('note') || '').trim() || null;
  const ideaId = (params.get('idea') || '').trim() || null;
  const category = (params.get('category') || '').trim() || null;
  const query = (params.get('q') || '').trim() || null;

  let canvasFocus = null;
  const rawFocus = (params.get('focus') || '').trim();
  if (rawFocus) {
    const colonIdx = rawFocus.indexOf(':');
    if (colonIdx > 0) {
      const kind = rawFocus.slice(0, colonIdx).trim();
      const target = rawFocus.slice(colonIdx + 1).trim();
      if (VALID_CANVAS_FOCUS_KINDS.has(kind) && target) {
        canvasFocus = { kind, target };
      }
    }
  }

  return {
    action,
    noteId,
    ideaId,
    category,
    query,
    canvasFocus,
  };
}

export function consumeUrlParams(win = window, keys = []) {
  if (!win?.location || !win?.history?.replaceState || !Array.isArray(keys) || keys.length === 0) {
    return;
  }
  const params = new URLSearchParams(win.location.search || '');
  let changed = false;
  for (const key of keys) {
    if (params.has(key)) {
      params.delete(key);
      changed = true;
    }
  }
  if (!changed) return;

  const rest = params.toString();
  const nextUrl = `${win.location.pathname}${rest ? `?${rest}` : ''}${win.location.hash || ''}`;
  win.history.replaceState(win.history.state ?? null, '', nextUrl);
}

export function buildNoteUrl(noteId) {
  return `/notes.html?note=${encodeURIComponent(String(noteId || ''))}`;
}

export function buildCanvasFocusUrl(kind, target) {
  return `/canvas.html?focus=${encodeURIComponent(`${kind}:${target}`)}`;
}

export function buildReviewUrl({ ideaId, category, query } = {}) {
  const params = new URLSearchParams();
  if (ideaId) params.set('idea', String(ideaId));
  if (category) params.set('category', String(category));
  if (query) params.set('q', String(query));
  const qs = params.toString();
  return qs ? `/review.html?${qs}` : '/review.html';
}
