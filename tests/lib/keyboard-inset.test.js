// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { watchKeyboardInset } from '../../src/lib/keyboard-inset.js';

function fakeWindow({ layoutHeight = 874 } = {}) {
  const viewport = new EventTarget();
  Object.assign(viewport, { height: layoutHeight, offsetTop: 0, scale: 1 });
  const root = document.createElement('html');
  Object.defineProperty(root, 'clientHeight', { value: layoutHeight });
  return {
    visualViewport: viewport,
    document: { documentElement: root },
    scrollTo: vi.fn(),
  };
}

function setViewport(win, values) {
  Object.assign(win.visualViewport, values);
  win.visualViewport.dispatchEvent(new Event('resize'));
}

describe('watchKeyboardInset', () => {
  let win;
  let root;
  beforeEach(() => {
    win = fakeWindow();
    root = win.document.documentElement;
    watchKeyboardInset(win);
  });

  it('leaves the page alone while the keyboard is closed', () => {
    expect(root.classList.contains('keyboard-open')).toBe(false);
    expect(root.style.getPropertyValue('--keyboard-inset')).toBe('');
  });

  it('publishes the keyboard height and marks the page when the keyboard opens', () => {
    setViewport(win, { height: 538 });
    expect(root.classList.contains('keyboard-open')).toBe(true);
    expect(root.style.getPropertyValue('--keyboard-inset')).toBe('336px');
  });

  it('undoes the scroll that iOS adds, and does not count it as less keyboard', () => {
    setViewport(win, { height: 538, offsetTop: 200 });
    expect(root.style.getPropertyValue('--keyboard-inset')).toBe('336px');
    expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('clears everything when the keyboard closes', () => {
    setViewport(win, { height: 538 });
    setViewport(win, { height: 874 });
    expect(root.classList.contains('keyboard-open')).toBe(false);
    expect(root.style.getPropertyValue('--keyboard-inset')).toBe('');
  });

  it('ignores small changes (browser toolbars) and pinch zoom', () => {
    setViewport(win, { height: 790 });
    expect(root.classList.contains('keyboard-open')).toBe(false);
    setViewport(win, { height: 437, scale: 2 });
    expect(root.classList.contains('keyboard-open')).toBe(false);
  });

  it('makes room for the small iOS toolbar when a text field has focus', () => {
    win.document.activeElement = document.createElement('textarea');
    win.scrollY = 68;
    setViewport(win, { height: 806 });
    expect(root.style.getPropertyValue('--keyboard-inset')).toBe('68px');
    expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('does nothing in a browser without visualViewport', () => {
    expect(() => watchKeyboardInset({ document: win.document })).not.toThrow();
  });
});
