// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ideas = {
  getUniqueCategories: vi.fn(() => new Promise(() => {})), // a full read that never ends
  subscribe: vi.fn(() => () => {}),
  updateText: vi.fn(),
};
const categories = { getPalette: vi.fn(async () => ({})), subscribe: vi.fn(() => () => {}) };

vi.mock('../../src/lib/storage/active-storage.js', () => ({ getActiveStorage: () => ({ ideas, categories }) }));
vi.mock('../../src/lib/app-shell.js', () => ({
  initAppShell: vi.fn(async () => ({ user: { uid: 'u' }, demo: false })),
  onDomReady: (fn) => document.addEventListener('DOMContentLoaded', fn, { once: true }),
}));
vi.mock('../../src/js/comments.js', () => ({
  initComments: vi.fn(), attachThread: vi.fn(), toggleThread: vi.fn(),
  cleanupComments: vi.fn(), closeDetailPane: vi.fn(), openInDetailPane: vi.fn(),
}));

describe('Review page start-up', () => {
  beforeEach(() => {
    const html = readFileSync(resolve(__dirname, '../../review.html'), 'utf8');
    document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)[1];
  });

  it('starts the live ideas listener without waiting for a full read of all ideas', async () => {
    await import('../../src/js/review.js');
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await vi.waitFor(() => expect(ideas.subscribe).toHaveBeenCalled());
    // The category list is built from the listener's ideas, not from a
    // second read at start-up.
    expect(ideas.getUniqueCategories).not.toHaveBeenCalled();
  });
});
