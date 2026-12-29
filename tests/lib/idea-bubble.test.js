// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderIdeaBubble, openInlineEditor, PRIORITY_CYCLE, PRIORITY_BADGES } from '../../src/lib/idea-bubble.js';

const idea = (over = {}) => ({ id: 'i1', text: 'hello #tag', categories: ['Work', 'Home'], priority: 'high', pinned: false, createdAt: Date.now(), ...over });
const palette = { Work: { color: '#26c6da' } };

describe('renderIdeaBubble', () => {
  it('escapes HTML in the idea text', () => {
    const el = renderIdeaBubble(idea({ text: '<img src=x onerror=alert(1)>' }), { palette, variant: 'feed' });
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('.idea-text').textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('renders one chip for each category, with the palette color', () => {
    const el = renderIdeaBubble(idea(), { palette, variant: 'feed' });
    const chips = [...el.querySelectorAll('.category-chip')];
    expect(chips.map(c => c.textContent)).toEqual(['Work', 'Home']);
    expect(chips[0].getAttribute('style')).toContain('#26c6da');
  });

  it('renders an Uncategorized chip when the idea has no category', () => {
    const el = renderIdeaBubble(idea({ categories: [], category: '' }), { palette, variant: 'feed' });
    expect(el.querySelector('.category-chip.uncategorized').textContent).toBe('Uncategorized');
  });

  it('sets the idea id, the pinned and priority classes, and the priority badge', () => {
    const el = renderIdeaBubble(idea({ pinned: true }), { palette, variant: 'feed' });
    expect(el.dataset.ideaId).toBe('i1');
    expect(el.classList.contains('is-pinned')).toBe(true);
    expect(el.classList.contains('priority-high')).toBe(true);
    expect(el.querySelector('.priority-dot').textContent).toBe(PRIORITY_BADGES.high);
    expect(PRIORITY_CYCLE).toEqual(['', 'urgent', 'high', 'medium', 'low']);
  });

  it('shows the actions each variant needs', () => {
    const feed = renderIdeaBubble(idea(), { palette, variant: 'feed' });
    const canvas = renderIdeaBubble(idea(), { palette, variant: 'canvas' });
    const review = renderIdeaBubble(idea(), { palette, variant: 'review' });
    expect(feed.querySelector('.idea-hide')).not.toBeNull();
    expect(feed.querySelector('.category-add-btn')).not.toBeNull();
    expect(feed.querySelector('[data-category-chip]')).not.toBeNull();
    expect(canvas.querySelector('.idea-hide')).toBeNull();
    expect(canvas.querySelector('.category-add-btn')).toBeNull();
    expect(canvas.querySelector('[data-category-chip]')).toBeNull();
    expect(review.querySelector('.idea-hide')).toBeNull();
    expect(review.querySelector('.idea-text-preview')).not.toBeNull();
  });

  it('renders an unknown priority as no priority, without injecting attributes or throwing', () => {
    for (const priority of ['x" onmouseover="alert(1)', 'high low', 42, { a: 1 }]) {
      const el = renderIdeaBubble(idea({ priority }), { palette, variant: 'feed' });
      const dot = el.querySelector('.priority-dot');
      expect(dot.hasAttribute('onmouseover')).toBe(false);
      expect(dot.dataset.priority).toBe('');
      expect([...el.classList].some(c => c.startsWith('priority-'))).toBe(false);
    }
  });

  it('labels the hide button Unhide in the hidden view', () => {
    const el = renderIdeaBubble(idea(), { palette, variant: 'feed', hiddenView: true });
    expect(el.querySelector('.idea-hide').dataset.action).toBe('unhide');
  });

  it('shows the hide button as an icon, with its name in the label and the tooltip', () => {
    const hide = renderIdeaBubble(idea(), { palette, variant: 'feed' }).querySelector('.idea-hide');
    const unhide = renderIdeaBubble(idea(), { palette, variant: 'feed', hiddenView: true }).querySelector('.idea-hide');
    for (const [btn, label] of [[hide, 'Hide idea'], [unhide, 'Unhide idea']]) {
      expect(btn.textContent.trim()).toBe('');
      expect(btn.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(btn.getAttribute('aria-label')).toBe(label);
      expect(btn.title).toBe(label);
    }
    expect(hide.innerHTML).not.toBe(unhide.innerHTML);
  });

  it('renders the promote-to-note action button and marks it active when promotedToNoteId is set', () => {
    const unpromoted = renderIdeaBubble(idea({ promotedToNoteId: '' }), { palette, variant: 'feed' });
    const btn = unpromoted.querySelector('.idea-promote');
    expect(btn).not.toBeNull();
    expect(btn.dataset.promoteId).toBe('i1');
    expect(btn.classList.contains('is-active')).toBe(false);
    expect(btn.getAttribute('aria-label')).toBe('Promote to note');

    const promoted = renderIdeaBubble(idea({ promotedToNoteId: 'note-42' }), { palette, variant: 'review' });
    const activeBtn = promoted.querySelector('.idea-promote');
    expect(activeBtn.classList.contains('is-active')).toBe(true);
    expect(activeBtn.dataset.promotedNoteId).toBe('note-42');
    expect(activeBtn.getAttribute('aria-label')).toBe('Open promoted note');
  });
});

describe('openInlineEditor', () => {
  let bubble;
  beforeEach(() => {
    document.body.innerHTML = '';
    bubble = renderIdeaBubble(idea(), { palette, variant: 'feed' });
    document.body.appendChild(bubble);
  });
  const save = () => bubble.querySelector('.inline-edit__save');
  const input = () => bubble.querySelector('.inline-edit__input');

  it('opens a textarea with the text and hides the text', () => {
    openInlineEditor(bubble, { text: 'hello #tag', onSave: vi.fn() });
    expect(input().value).toBe('hello #tag');
    expect(bubble.querySelector('.idea-text').hidden).toBe(true);
  });

  it('does not call onSave for an empty value, and keeps the editor open', () => {
    const onSave = vi.fn();
    openInlineEditor(bubble, { text: 'hello', onSave });
    input().value = '   ';
    save().click();
    expect(onSave).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input());
  });

  it('closes without onSave when the text did not change', () => {
    const onSave = vi.fn();
    openInlineEditor(bubble, { text: 'hello', onSave });
    save().click();
    expect(onSave).not.toHaveBeenCalled();
    expect(bubble.querySelector('.inline-edit')).toBeNull();
  });

  it('calls onSave once with the trimmed text, then closes', async () => {
    const onSave = vi.fn(async () => {});
    openInlineEditor(bubble, { text: 'hello', onSave });
    input().value = '  new text  ';
    save().click();
    save()?.click();
    await vi.waitFor(() => expect(bubble.querySelector('.inline-edit')).toBeNull());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('new text');
    expect(bubble.querySelector('.idea-text').hidden).toBe(false);
  });

  it('enables the buttons again and stays open when onSave rejects', async () => {
    let reject;
    const onSave = vi.fn(() => new Promise((_, r) => { reject = r; }));
    openInlineEditor(bubble, { text: 'hello', onSave });
    input().value = 'changed';
    save().click();
    expect(save().disabled).toBe(true);
    reject(new Error('offline'));
    await vi.waitFor(() => expect(save().disabled).toBe(false));
    expect(bubble.querySelector('.inline-edit')).not.toBeNull();
  });

  it('cancels with Escape and calls onCancel', () => {
    const onCancel = vi.fn();
    openInlineEditor(bubble, { text: 'hello', onSave: vi.fn(), onCancel });
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(bubble.querySelector('.inline-edit')).toBeNull();
  });

  it('saves with Cmd or Ctrl + Enter', async () => {
    const onSave = vi.fn(async () => {});
    openInlineEditor(bubble, { text: 'hello', onSave });
    input().value = 'via keyboard';
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith('via keyboard'));
  });

  it('calls onClose once on every close path, and not when a save fails', async () => {
    const paths = {
      unchanged: () => save().click(),
      saved: () => { input().value = 'new'; save().click(); },
      cancelled: () => input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    };
    for (const [name, act] of Object.entries(paths)) {
      const onClose = vi.fn();
      openInlineEditor(bubble, { text: 'hello', onSave: vi.fn(async () => {}), onClose });
      act();
      await vi.waitFor(() => expect(bubble.querySelector('.inline-edit'), name).toBeNull());
      expect(onClose, name).toHaveBeenCalledTimes(1);
    }
    const onClose = vi.fn();
    openInlineEditor(bubble, { text: 'hello', onSave: vi.fn(async () => { throw new Error('x'); }), onClose });
    input().value = 'new';
    save().click();
    await vi.waitFor(() => expect(save().disabled).toBe(false));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('returns null and opens no second editor when one is open', () => {
    expect(openInlineEditor(bubble, { text: 'a', onSave: vi.fn() })).not.toBeNull();
    expect(openInlineEditor(bubble, { text: 'a', onSave: vi.fn() })).toBeNull();
    expect(bubble.querySelectorAll('.inline-edit')).toHaveLength(1);
  });
});
