import { escapeHtml, normalizeCategories } from './utils.js';
import { sanitizeNoteHtml } from './sanitize.js';
import { buildNoteUrl } from './deep-links.js';
import { showToast } from './toast.js';

const MAX_TITLE_LENGTH = 120;

function formatMetaTimestamp(createdAt) {
  if (!createdAt) return '';
  const d = new Date(Number(createdAt));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function buildNoteFromIdea(idea = {}, comments = []) {
  const rawText = String(idea?.text || '').trim();
  const lines = rawText.split(/\r?\n/);
  const firstNonEmptyLine = (lines.find((l) => l.trim().length > 0) || '').trim();
  const title = firstNonEmptyLine
    ? firstNonEmptyLine.slice(0, MAX_TITLE_LENGTH)
    : 'Untitled Idea';

  const cats = normalizeCategories([
    ...(Array.isArray(idea?.categories) ? idea.categories : []),
    idea?.category,
  ]);
  const metaParts = [];
  if (cats.length > 0) {
    metaParts.push(`Categories: ${cats.map((c) => escapeHtml(c)).join(', ')}`);
  }
  const tsLabel = formatMetaTimestamp(idea?.createdAt);
  if (tsLabel) {
    metaParts.push(`Captured ${escapeHtml(tsLabel)}`);
  }

  const htmlChunks = [];
  if (metaParts.length > 0) {
    htmlChunks.push(`<p><em>${metaParts.join(' · ')}</em></p>`);
  }

  const paragraphs = rawText
    ? rawText.split(/\r?\n\s*\r?\n/)
    : [];
  for (const para of paragraphs) {
    const escapedLines = para
      .split(/\r?\n/)
      .map((line) => escapeHtml(line))
      .join('<br>');
    htmlChunks.push(`<p>${escapedLines}</p>`);
  }

  const validComments = Array.isArray(comments)
    ? comments
        .filter((c) => c && String(c.text || '').trim().length > 0)
        .slice()
        .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0))
    : [];

  if (validComments.length > 0) {
    htmlChunks.push('<h3>Thread Comments</h3>');
    const items = validComments.map((c) => {
      const commentBody = String(c.text || '')
        .trim()
        .split(/\r?\n/)
        .map((line) => escapeHtml(line))
        .join('<br>');
      return `<li>${commentBody}</li>`;
    });
    htmlChunks.push(`<ul>${items.join('')}</ul>`);
  }

  const content = sanitizeNoteHtml(htmlChunks.join(''));
  return { title, content };
}

export async function promoteIdeaToNote({
  idea,
  storage,
  archiveIdea = false,
  folderId = null,
} = {}) {
  if (!idea?.id) throw new Error('idea.id is required');
  if (!storage?.pageNotes || !storage?.ideas) {
    throw new Error('storage with pageNotes and ideas is required');
  }

  // Always check latest idea state in cache in case promotedToNoteId was already set
  const latestIdea =
    storage.ideas.getCached?.().find((i) => i.id === idea.id) || idea;
  const existingNoteId = (latestIdea.promotedToNoteId || idea.promotedToNoteId || '').trim();

  if (existingNoteId) {
    let existingNote = storage.pageNotes
      .getCached?.()
      ?.find((n) => n.id === existingNoteId);
    if (!existingNote && typeof storage.pageNotes.getAll === 'function') {
      const allNotes = await storage.pageNotes.getAll();
      existingNote = allNotes.find((n) => n.id === existingNoteId);
    }
    if (existingNote) {
      return { note: existingNote, alreadyExisted: true };
    }
  }

  const threadComments =
    typeof storage.comments?.getAll === 'function'
      ? await storage.comments.getAll(latestIdea.id)
      : storage.comments?.getCached?.(latestIdea.id) || [];

  const { title, content } = buildNoteFromIdea(latestIdea, threadComments);
  const savedNote = await storage.pageNotes.save({
    title,
    content,
    folderId,
  });

  if (typeof storage.ideas.setPromotedNoteId === 'function') {
    await storage.ideas.setPromotedNoteId(latestIdea.id, savedNote.id);
  }
  if (archiveIdea && typeof storage.ideas.setArchived === 'function') {
    await storage.ideas.setArchived(latestIdea.id, true);
  }

  return { note: savedNote, alreadyExisted: false };
}

function syncPromoteButtonDom(doc, ideaId, noteId) {
  if (!doc?.querySelectorAll) return;
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(String(ideaId)) : String(ideaId);
  doc.querySelectorAll(`.idea-promote[data-promote-id="${escaped}"]`).forEach((el) => {
    el.classList.add('is-active');
    el.dataset.promotedNoteId = noteId;
    el.setAttribute('aria-label', 'Open promoted note');
    el.setAttribute('title', 'Open promoted note');
  });
}

export function attachPromoteAction(
  container,
  {
    findIdea,
    storage,
    navigate = (url) => {
      window.location.href = url;
    },
  } = {}
) {
  if (!container) return () => {};

  const handler = async (e) => {
    const btn = e.target?.closest?.('.idea-promote[data-promote-id]');
    if (!btn || btn.disabled) return;
    e.stopPropagation();

    const ideaId = btn.dataset.promoteId;
    if (!ideaId) return;

    const idea =
      findIdea?.(ideaId) ||
      storage?.ideas?.getCached?.()?.find((i) => i.id === ideaId);
    if (!idea) return;

    btn.disabled = true;
    try {
      const result = await promoteIdeaToNote({ idea, storage });
      const doc = btn.ownerDocument || document;
      syncPromoteButtonDom(doc, ideaId, result.note.id);

      if (result.alreadyExisted) {
        navigate(buildNoteUrl(result.note.id));
        return;
      }

      showToast('Promoted to Note', {
        timeout: 5000,
        action: {
          label: 'Open Note',
          onClick: () => navigate(buildNoteUrl(result.note.id)),
        },
      });
    } catch (err) {
      console.error('[idea-promotion] Failed to promote idea:', err);
      showToast('Could not promote to note', { tone: 'error' });
    } finally {
      btn.disabled = false;
    }
  };

  container.addEventListener('click', handler);
  return () => container.removeEventListener('click', handler);
}
