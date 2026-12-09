import { escapeHtml, normalizeCategories } from './utils.js';
import { htmlToText } from './sanitize.js';
import {
  buildNoteUrl,
  buildCanvasFocusUrl,
  buildReviewUrl,
} from './deep-links.js';

const WORD_BOUNDARY_RE = /[\s\-_/#:(]/;

function mergeRanges(ranges = [], maxLen = Infinity) {
  const valid = ranges
    .map(([s, e]) => [Math.max(0, Number(s) || 0), Math.min(maxLen, Number(e) || 0)])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);

  const merged = [];
  for (const [start, end] of valid) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

export function scoreMatch(query = '', candidate = '') {
  const q = String(query || '').trim().toLowerCase();
  const text = String(candidate || '');
  if (!q) return { score: 0, ranges: [] };
  if (!text) return null;

  const lower = text.toLowerCase();

  // 1. Exact prefix
  if (lower.startsWith(q)) {
    const lengthPenalty = Math.min(150, text.length - q.length);
    return {
      score: 1000 - lengthPenalty,
      ranges: [[0, q.length]],
    };
  }

  // 2. Word-boundary prefix
  let searchFrom = 1;
  while (searchFrom < lower.length) {
    const idx = lower.indexOf(q, searchFrom);
    if (idx === -1) break;
    if (WORD_BOUNDARY_RE.test(lower[idx - 1])) {
      return {
        score: 820 - Math.min(180, idx),
        ranges: [[idx, idx + q.length]],
      };
    }
    searchFrom = idx + 1;
  }

  // 3. Contiguous substring anywhere
  const subIdx = lower.indexOf(q);
  if (subIdx !== -1) {
    return {
      score: 620 - Math.min(180, subIdx),
      ranges: [[subIdx, subIdx + q.length]],
    };
  }

  // 4. Fuzzy subsequence
  const indices = [];
  let cursor = 0;
  for (let i = 0; i < q.length; i += 1) {
    const ch = q[i];
    if (ch === ' ') continue;
    const found = lower.indexOf(ch, cursor);
    if (found === -1) return null;
    indices.push(found);
    cursor = found + 1;
  }

  if (indices.length === 0) return null;

  let consecutiveBonus = 0;
  let boundaryBonus = 0;
  for (let i = 0; i < indices.length; i += 1) {
    const pos = indices[i];
    if (pos === 0 || WORD_BOUNDARY_RE.test(lower[pos - 1])) {
      boundaryBonus += 18;
    }
    if (i > 0 && indices[i] === indices[i - 1] + 1) {
      consecutiveBonus += 24;
    }
  }
  const span = indices[indices.length - 1] - indices[0] + 1;
  const spanPenalty = Math.min(160, Math.max(0, span - indices.length) * 3);
  const score = Math.min(
    490,
    Math.max(40, 220 + consecutiveBonus + boundaryBonus - spanPenalty)
  );

  const rawRanges = indices.map((idx) => [idx, idx + 1]);
  return {
    score,
    ranges: mergeRanges(rawRanges, text.length),
  };
}

export function highlightMatches(text = '', ranges = []) {
  const str = String(text ?? '');
  if (!str) return '';
  const merged = mergeRanges(ranges, str.length);
  if (merged.length === 0) return escapeHtml(str);

  let html = '';
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      html += escapeHtml(str.slice(cursor, start));
    }
    html += `<mark>${escapeHtml(str.slice(start, end))}</mark>`;
    cursor = end;
  }
  if (cursor < str.length) {
    html += escapeHtml(str.slice(cursor));
  }
  return html;
}

function buildSnippet(text = '', ranges = [], maxLen = 96) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return { text: '', ranges: [] };
  if (clean.length <= maxLen || !ranges.length) {
    const truncated = clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
    return { text: truncated, ranges };
  }

  const firstStart = ranges[0][0];
  const windowStart = Math.max(0, firstStart - 24);
  const windowEnd = Math.min(clean.length, windowStart + maxLen);
  const prefix = windowStart > 0 ? '…' : '';
  const suffix = windowEnd < clean.length ? '…' : '';
  const slice = `${prefix}${clean.slice(windowStart, windowEnd)}${suffix}`;
  const shift = prefix.length - windowStart;
  const shiftedRanges = ranges
    .map(([s, e]) => [s + shift, e + shift])
    .filter(([s, e]) => e > prefix.length && s < slice.length - suffix.length);

  return { text: slice, ranges: shiftedRanges };
}

const PAGE_ROUTES = [
  { page: 'index', title: 'Go to Capture', subtitle: 'Quick-capture bar & feed', url: '/index.html' },
  { page: 'review', title: 'Go to Review', subtitle: 'Filter, sort, and inspect ideas', url: '/review.html' },
  { page: 'notes', title: 'Go to Notes', subtitle: 'Rich notes & folders', url: '/notes.html' },
  { page: 'canvas', title: 'Go to Canvas', subtitle: 'Infinite spatial board', url: '/canvas.html' },
  { page: 'categories', title: 'Go to Categories', subtitle: 'Colors, visibility & stats', url: '/categories.html' },
  { page: 'account', title: 'Go to Account', subtitle: 'Theme & account settings', url: '/account.html' },
];

function buildQuickActions(currentPage = '') {
  const baseActions = [
    {
      id: 'action:new-idea',
      kind: 'action',
      group: 'Quick Actions',
      title: 'New Idea',
      subtitle: 'Jump to quick capture',
      url: '/index.html?action=new-idea',
      actionId: 'new-idea',
    },
    {
      id: 'action:new-note',
      kind: 'action',
      group: 'Quick Actions',
      title: 'New Note',
      subtitle: 'Create a blank rich note',
      url: '/notes.html?action=new-note',
      actionId: 'new-note',
    },
    {
      id: 'action:toggle-theme',
      kind: 'action',
      group: 'Quick Actions',
      title: 'Toggle Theme',
      subtitle: 'Switch between dark and light mode',
      url: null,
      actionId: 'toggle-theme',
    },
  ];

  const navActions = PAGE_ROUTES.filter((r) => r.page !== currentPage).map((r) => ({
    id: `action:nav:${r.page}`,
    kind: 'action',
    group: 'Navigation',
    title: r.title,
    subtitle: r.subtitle,
    url: r.url,
    actionId: `nav:${r.page}`,
  }));

  return [...baseActions, ...navActions];
}

export function searchWorkspace(
  query = '',
  {
    ideas = [],
    notes = [],
    categories = [],
    canvasLayout = null,
    currentPage = '',
    limit = 30,
  } = {}
) {
  const q = String(query || '').trim();
  const quickActions = buildQuickActions(currentPage);
  const notesList = Array.isArray(notes) ? notes : [];
  const ideasList = Array.isArray(ideas) ? ideas : [];
  const notesById = new Map(notesList.filter((n) => n?.id).map((n) => [n.id, n]));

  if (!q) {
    const results = quickActions.map((a) => ({
      ...a,
      score: 100,
      titleHtml: escapeHtml(a.title),
      subtitleHtml: escapeHtml(a.subtitle || ''),
    }));

    const recentNotes = notesList
      .slice()
      .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
      .slice(0, 4);

    for (const note of recentNotes) {
      const title = (note.title || '').trim() || 'Untitled';
      const plain = htmlToText(note.content || '').replace(/\s+/g, ' ').trim();
      const subtitle = plain.slice(0, 80) || 'Rich note';
      results.push({
        id: note.id,
        kind: 'note',
        group: 'Recent Notes',
        title,
        subtitle,
        titleHtml: escapeHtml(title),
        subtitleHtml: escapeHtml(subtitle),
        url: buildNoteUrl(note.id),
        score: 90,
      });
    }

    const featuredIdeas = ideasList
      .filter((i) => !i.archived && !i.hidden)
      .slice()
      .sort((a, b) => {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
        return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
      })
      .slice(0, 4);

    for (const idea of featuredIdeas) {
      const firstLine = String(idea.text || '').split(/\r?\n/)[0].slice(0, 90) || 'Idea';
      const cats = normalizeCategories([
        ...(Array.isArray(idea.categories) ? idea.categories : []),
        idea.category,
      ]);
      const subtitle = cats.length ? cats.join(', ') : 'Uncategorized';
      results.push({
        id: idea.id,
        kind: 'idea',
        group: 'Ideas',
        title: firstLine,
        subtitle,
        titleHtml: escapeHtml(firstLine),
        subtitleHtml: escapeHtml(subtitle),
        url: buildReviewUrl({ ideaId: idea.id }),
        score: 80,
      });
    }

    return results.slice(0, limit);
  }

  const scored = [];

  // 1. Quick actions
  for (const action of quickActions) {
    const titleMatch = scoreMatch(q, action.title);
    const subMatch = scoreMatch(q, action.subtitle);
    if (!titleMatch && !subMatch) continue;
    const bestScore = Math.max(
      titleMatch ? titleMatch.score : 0,
      subMatch ? Math.round(subMatch.score * 0.7) : 0
    );
    scored.push({
      ...action,
      score: bestScore,
      titleHtml: highlightMatches(action.title, titleMatch?.ranges || []),
      subtitleHtml: highlightMatches(action.subtitle, subMatch?.ranges || []),
    });
  }

  // 2. Rich Notes
  for (const note of notesList) {
    if (!note?.id) continue;
    const title = (note.title || '').trim() || 'Untitled';
    const plainBody = htmlToText(note.content || '').replace(/\s+/g, ' ').trim();
    const titleMatch = scoreMatch(q, title);
    const bodyMatch = scoreMatch(q, plainBody);
    if (!titleMatch && !bodyMatch) continue;

    const score = Math.max(
      titleMatch ? Math.round(titleMatch.score * 1.1) + 40 : 0,
      bodyMatch ? Math.round(bodyMatch.score * 0.88) : 0
    );
    const snippet = buildSnippet(plainBody, bodyMatch?.ranges || []);
    const subtitleText = snippet.text || 'Rich note';
    scored.push({
      id: note.id,
      kind: 'note',
      group: 'Notes',
      title,
      subtitle: subtitleText,
      titleHtml: highlightMatches(title, titleMatch?.ranges || []),
      subtitleHtml: snippet.text
        ? highlightMatches(snippet.text, snippet.ranges)
        : escapeHtml(subtitleText),
      url: buildNoteUrl(note.id),
      score,
    });
  }

  // 3. Ideas
  for (const idea of ideasList) {
    if (!idea?.id) continue;
    const rawText = String(idea.text || '').replace(/\s+/g, ' ').trim();
    const cats = normalizeCategories([
      ...(Array.isArray(idea.categories) ? idea.categories : []),
      idea.category,
    ]);
    const tags = Array.isArray(idea.tags) ? idea.tags.map((t) => `#${t}`).join(' ') : '';
    const metaLabel = [cats.join(', '), tags].filter(Boolean).join(' · ') || 'Idea';

    const textMatch = scoreMatch(q, rawText);
    const metaMatch = scoreMatch(q, metaLabel);
    if (!textMatch && !metaMatch) continue;

    let score = Math.max(
      textMatch ? textMatch.score : 0,
      metaMatch ? Math.round(metaMatch.score * 0.85) : 0
    );
    if (!idea.archived) score += 60;
    if (idea.pinned) score += 15;

    const titleSnippet = buildSnippet(rawText, textMatch?.ranges || [], 88);
    const displayMeta = idea.archived ? `${metaLabel} (Archived)` : metaLabel;
    scored.push({
      id: idea.id,
      kind: 'idea',
      group: 'Ideas',
      title: titleSnippet.text || 'Idea',
      subtitle: displayMeta,
      titleHtml: highlightMatches(titleSnippet.text || 'Idea', titleSnippet.ranges),
      subtitleHtml: metaMatch
        ? highlightMatches(displayMeta, metaMatch.ranges)
        : escapeHtml(displayMeta),
      url: buildReviewUrl({ ideaId: idea.id }),
      score,
    });
  }

  // 4. Categories
  const allCategories = normalizeCategories([
    ...(Array.isArray(categories) ? categories : []),
    ...ideasList.flatMap((i) => [
      ...(Array.isArray(i.categories) ? i.categories : []),
      i.category,
    ]),
  ]);
  for (const catName of allCategories) {
    const match = scoreMatch(q, catName);
    if (!match) continue;
    scored.push({
      id: `category:${catName}`,
      kind: 'category',
      group: 'Categories',
      title: catName,
      subtitle: 'Filter ideas by category',
      titleHtml: highlightMatches(catName, match.ranges),
      subtitleHtml: escapeHtml('Filter ideas by category'),
      url: buildReviewUrl({ category: catName }),
      score: match.score + 20,
    });
  }

  // 5. Canvas items (headers, category cards, note cards)
  if (canvasLayout && typeof canvasLayout === 'object') {
    for (const hdr of canvasLayout.headers || []) {
      const label = (hdr.text || '').trim();
      if (!label || !hdr.id) continue;
      const match = scoreMatch(q, label);
      if (!match) continue;
      scored.push({
        id: `canvas:header:${hdr.id}`,
        kind: 'canvas',
        group: 'Canvas',
        title: label,
        subtitle: 'Canvas section header',
        titleHtml: highlightMatches(label, match.ranges),
        subtitleHtml: escapeHtml('Canvas section header'),
        url: buildCanvasFocusUrl('header', hdr.id),
        score: match.score + 10,
      });
    }

    for (const card of canvasLayout.cards || []) {
      const catName = (card.categoryName || '').trim();
      if (!catName) continue;
      const match = scoreMatch(q, catName);
      if (!match) continue;
      scored.push({
        id: `canvas:category:${catName}`,
        kind: 'canvas',
        group: 'Canvas',
        title: `${catName} (Canvas list)`,
        subtitle: 'Jump to category card on Canvas',
        titleHtml: `${highlightMatches(catName, match.ranges)} ${escapeHtml('(Canvas list)')}`,
        subtitleHtml: escapeHtml('Jump to category card on Canvas'),
        url: buildCanvasFocusUrl('category', catName),
        score: match.score,
      });
    }

    for (const nc of canvasLayout.noteCards || []) {
      const note = notesById.get(nc.noteId);
      const label = (note?.title || '').trim() || '';
      if (!label) continue;
      const match = scoreMatch(q, label);
      if (!match) continue;
      scored.push({
        id: `canvas:note:${nc.noteId}`,
        kind: 'canvas',
        group: 'Canvas',
        title: `${label} (Pinned on Canvas)`,
        subtitle: 'Jump to note card on Canvas',
        titleHtml: `${highlightMatches(label, match.ranges)} ${escapeHtml('(Pinned on Canvas)')}`,
        subtitleHtml: escapeHtml('Jump to note card on Canvas'),
        url: buildCanvasFocusUrl('note', nc.noteId),
        score: match.score,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}
