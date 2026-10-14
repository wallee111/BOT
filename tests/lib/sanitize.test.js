// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { sanitizeNoteHtml, htmlToText } from '../../src/lib/sanitize.js';

describe('sanitizeNoteHtml', () => {
  afterEach(() => { delete window.__pwned; });

  it('removes event-handler attributes and script tags', () => {
    const out = sanitizeNoteHtml('<p>hi</p><img src="x" onerror="window.__pwned=1"><script>window.__pwned=1</script>');
    expect(out).not.toMatch(/onerror/i);
    expect(out).not.toMatch(/<script/i);
    expect(out).toContain('<p>hi</p>');
  });

  it('removes javascript: URLs', () => {
    const out = sanitizeNoteHtml('<a href="javascript:alert(1)">x</a>');
    expect(out).not.toMatch(/javascript:/i);
  });

  it('keeps the formatting the editor produces', () => {
    const html = '<h1>Title</h1><h2>Sub</h2><p><b>bold</b> <i>it</i></p>'
      + '<ul><li>one</li></ul><ol><li>two</li></ol>';
    expect(sanitizeNoteHtml(html)).toBe(html);
  });

  it('keeps checklist items (checkbox + contenteditable span)', () => {
    const html = '<div class="notes-checklist-item"><input type="checkbox" checked="">'
      + '<span contenteditable="true">task</span></div>';
    const out = sanitizeNoteHtml(html);
    expect(out).toContain('type="checkbox"');
    expect(out).toContain('checked');
    expect(out).toContain('contenteditable="true"');
    expect(out).toContain('class="notes-checklist-item"');
  });
});

describe('htmlToText', () => {
  it('returns text content without executing handlers', async () => {
    const spy = vi.fn();
    window.__onerrorSpy = spy;
    const text = htmlToText('<p>hello</p><img src="x" onerror="window.__onerrorSpy()">');
    await new Promise(r => setTimeout(r, 20));
    expect(text).toBe('hello');
    expect(spy).not.toHaveBeenCalled();
    delete window.__onerrorSpy;
  });

  it('handles empty input', () => {
    expect(htmlToText('')).toBe('');
    expect(htmlToText()).toBe('');
  });
});
