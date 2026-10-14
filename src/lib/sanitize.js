import DOMPurify from 'dompurify';

// Note bodies are stored as HTML written by a contenteditable editor. Every
// path that turns stored note HTML back into DOM must go through here.
const NOTE_CONFIG = {
  // Checklist items use <span contenteditable="true"> inside the editor.
  ADD_ATTR: ['contenteditable'],
};

export function sanitizeNoteHtml(html = '') {
  return DOMPurify.sanitize(html, NOTE_CONFIG);
}

// DOMParser builds an inert document: scripts don't run and onerror handlers
// don't fire, unlike assigning innerHTML to a detached element.
export function htmlToText(html = '') {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.body.textContent || '';
}
