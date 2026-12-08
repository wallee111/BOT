import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '../..');
const read = (file) => readFileSync(resolve(root, file), 'utf8');
// App pages only. 404.html and the Google site-verification file are static.
const htmlPages = readdirSync(root).filter(
  (f) => f.endsWith('.html') && f !== '404.html' && !f.startsWith('google')
);

describe('HTML pages', () => {
  it('finds the app pages', () => {
    expect(htmlPages).toEqual(expect.arrayContaining(['index.html', 'signin.html', 'notes.html']));
  });

  it('loads theme-init.js on every page', () => {
    for (const page of htmlPages) {
      expect(read(page), page).toContain('<script src="/theme-init.js"></script>');
    }
  });

  it('lets the capture box hold the 10000 characters that the rules allow', () => {
    expect(read('index.html')).toMatch(/id="text"[^>]*maxlength="10000"/);
  });
});
