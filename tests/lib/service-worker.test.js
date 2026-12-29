import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(__dirname, '../../public/sw.js'), 'utf8')
  .replaceAll('__BUILD_ID__', 'b1').replace('__PRECACHE_URLS__', '["/","/index.html"]');

function startWorker({ cached = {}, network }) {
  const handlers = {};
  const cache = {
    addAll: vi.fn(),
    put: vi.fn(),
    match: vi.fn(async (request, options = {}) => {
      const url = new URL(request.url);
      return cached[options.ignoreSearch ? url.pathname : url.pathname + url.search];
    }),
  };
  const self = {
    location: { origin: 'https://bot.test' },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
  };
  const caches = { open: vi.fn(async () => cache), match: cache.match, keys: vi.fn(async () => []), delete: vi.fn() };
  const fetch = vi.fn(network);
  new Function('self', 'caches', 'fetch', source)(self, caches, fetch);
  const open = async (path) => {
    let response;
    handlers.fetch({
      request: { method: 'GET', mode: 'navigate', url: `https://bot.test${path}` },
      respondWith: (r) => { response = r; },
    });
    return response;
  };
  return { open, fetch, cache };
}

describe('service worker: opening a page', () => {
  it('answers from the cache and does not wait for the network', async () => {
    const { open, fetch } = startWorker({ cached: { '/index.html': 'cached page' }, network: () => new Promise(() => {}) });
    expect(await open('/index.html')).toBe('cached page');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('finds the page when the address has parameters', async () => {
    const { open } = startWorker({ cached: { '/notes.html': 'notes' }, network: () => new Promise(() => {}) });
    expect(await open('/notes.html?note=n1')).toBe('notes');
  });

  it('uses the network for a page that is not in the cache, and does not keep it', async () => {
    const { open, cache } = startWorker({ network: async () => 'from network' });
    expect(await open('/__/auth/handler?code=x')).toBe('from network');
    expect(cache.put).not.toHaveBeenCalled();
  });
});
