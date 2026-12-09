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

  it('leaves the auth guard and theme code to the app shell', () => {
    const jsDir = resolve(root, 'src/js');
    const pageModules = readdirSync(jsDir).filter((f) => f.endsWith('.js') && f !== 'signin.js');
    for (const file of pageModules) {
      const source = readFileSync(resolve(jsDir, file), 'utf8');
      expect(source, file).not.toContain('bot_theme_v1');
      expect(source, file).not.toContain('ensureAuthSession(');
    }
  });

  describe('navigation', () => {
    const NAV_ORDER = ['index.html', 'review.html', 'notes.html', 'canvas.html', 'categories.html', 'account.html'];
    const NAV_PAGES = NAV_ORDER;
    const block = (html, open, close) => {
      const start = html.indexOf(open);
      return start === -1 ? '' : html.slice(start, html.indexOf(close, start));
    };
    const links = (html) => [...html.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
    const href = (tag) => tag.match(/href="([^"]+)"/)?.[1];

    for (const page of NAV_PAGES) {
      it(`${page}: the sidebar and the bottom nav use one order, with the page marked`, () => {
        const html = read(page);
        const sidebar = links(block(html, '<nav class="sidebar-nav"', '</nav>'));
        const bottom = links(block(html, '<nav class="bottom-nav"', '</nav>'));
        expect(sidebar.map(href), 'sidebar').toEqual(NAV_ORDER);
        expect(bottom.map(href), 'bottom nav').toEqual(NAV_ORDER);
        for (const nav of [sidebar, bottom]) {
          const current = nav.filter((tag) => tag.includes('aria-current="page"'));
          expect(current.map(href)).toEqual([page]);
        }
      });
    }
  });
});
