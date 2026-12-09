import { describe, it, expect } from 'vitest';
import { buildPrecacheList, stampServiceWorker } from '../../scripts/sw-precache.mjs';

describe('buildPrecacheList', () => {
  it('lists every page and every hashed asset', () => {
    const urls = buildPrecacheList([
      'index.html', 'notes.html', 'assets/notes-abc.js', 'assets/a.css',
      'sw.js', 'icons/icon-192.png', 'manifest.json',
    ]);
    expect(urls).toEqual([
      '/', '/assets/a.css', '/assets/notes-abc.js', '/icons/icon-192.png',
      '/index.html', '/manifest.json', '/notes.html',
    ]);
  });

  it('keeps the root scripts that every page loads', () => {
    expect(buildPrecacheList(['theme-init.js', 'sw-register.js'])).toEqual(['/', '/sw-register.js', '/theme-init.js']);
  });

  it('drops the service worker, source maps, notes and other files', () => {
    const urls = buildPrecacheList([
      'index.html', 'sw.js', 'assets/a.js.map', 'Githu work flow.md',
      'google5eb795d20744dc5f.html', '404.html', 'css/old.css',
    ]);
    expect(urls).toEqual(['/', '/index.html']);
  });

  it('uses forward slashes for paths from any platform', () => {
    expect(buildPrecacheList(['assets\\x.js'])).toEqual(['/', '/assets/x.js']);
  });
});

describe('stampServiceWorker', () => {
  it('replaces both placeholders', () => {
    const out = stampServiceWorker("const V='__BUILD_ID__'; const U=__PRECACHE_URLS__;", { buildId: 'b1', urls: ['/'] });
    expect(out).toBe('const V=\'b1\'; const U=["/"];');
  });

  it('throws when the build id placeholder is missing', () => {
    expect(() => stampServiceWorker('const U=__PRECACHE_URLS__;', { buildId: 'b', urls: [] })).toThrow(/__BUILD_ID__/);
  });

  it('throws when the precache placeholder is missing', () => {
    expect(() => stampServiceWorker("const V='__BUILD_ID__';", { buildId: 'b', urls: [] })).toThrow(/__PRECACHE_URLS__/);
  });
});
