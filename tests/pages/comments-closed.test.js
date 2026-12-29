// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeAll } from 'vitest';

vi.mock('../../src/lib/storage/active-storage.js', () => ({
  getActiveStorage: () => ({ comments: { subscribe: () => () => {}, getCached: () => [], getCount: () => 0 } }),
}));

const { initComments, attachThread, openThread, closeThread } = await import('../../src/js/comments.js');

describe('the comments box of an idea', () => {
  let box;
  beforeAll(() => {
    document.body.innerHTML = '<div class="idea-bubble"><div class="idea-body"></div></div>';
    attachThread(document.querySelector('.idea-bubble'), 'a');
    box = document.querySelector('.thread-notes');
  });
  const style = () => getComputedStyle(box);

  it('is hidden before initComments runs, because saved ideas show before the sign-in check', () => {
    expect(style().maxHeight).toMatch(/^0(px)?$/);
    initComments();
  });

  it('takes no space when it is closed: no line, and it cancels the gap of the card', () => {
    const css = readFileSync('src/styles/style.v1.css', 'utf8');
    const gap = css.split('\n.idea-bubble {')[1].split('}')[0].match(/gap: (\d+px)/)[1];
    expect(style().marginTop).toBe(`-${gap}`);
    expect(style().borderTopWidth).toBe('0px');
    expect(style().maxHeight).toMatch(/^0(px)?$/);
  });

  it('has its line and space when it is open, and none after it closes', () => {
    openThread('a');
    expect(style().marginTop).toBe('0.75rem');
    expect(style().borderTopWidth).not.toBe('0px'); // jsdom cannot read 1px from a border with var()
    closeThread('a');
    expect(style().borderTopWidth).toBe('0px');
  });

  it('has a send button with room for its icon', () => {
    const button = box.querySelector('.thread-send-btn');
    expect(getComputedStyle(button).padding).toMatch(/^0(px)?$/);
    expect(button.querySelector('svg').getAttribute('width')).toBe('20');
  });
});
