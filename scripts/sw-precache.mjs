// Pure helpers for scripts/stamp-sw.mjs. Kept apart so Vitest can test them.

// Static files that are not app pages: never precache them.
const SKIP = new Set(['sw.js', '404.html']);

/**
 * Build the service-worker precache list from the files in dist/.
 * @param {string[]} files paths relative to dist/
 * @returns {string[]} sorted, unique URLs with a leading slash, plus '/'
 */
export function buildPrecacheList(files) {
  const urls = new Set(['/']);
  for (const raw of files) {
    const file = raw.replace(/\\/g, '/');
    if (SKIP.has(file) || file.endsWith('.map')) continue;
    const isRootFile = !file.includes('/');
    const keep =
      (isRootFile && file.endsWith('.html') && !file.startsWith('google')) ||
      (isRootFile && file.endsWith('.js')) ||
      file === 'manifest.json' ||
      file.startsWith('assets/') ||
      file.startsWith('icons/');
    if (keep) urls.add(`/${file}`);
  }
  return [...urls].sort();
}

/**
 * Put the build id and the precache list into the service-worker source.
 * Throws when a placeholder is missing, so a broken worker fails the build.
 */
export function stampServiceWorker(source, { buildId, urls }) {
  for (const placeholder of ['__BUILD_ID__', '__PRECACHE_URLS__']) {
    if (!source.includes(placeholder)) {
      throw new Error(`[stamp-sw] placeholder ${placeholder} not found in sw.js`);
    }
  }
  return source
    .replaceAll('__BUILD_ID__', buildId)
    .replace('__PRECACHE_URLS__', JSON.stringify(urls));
}
