// Stamps dist/sw.js after the Vite build:
// - a unique build ID, so every build gets a fresh cache version, and
// - the precache list: every page and every hashed asset in dist/, so the
//   whole app (canvas, notes, demo included) works offline after one visit.
// A missing placeholder fails the build, because a broken service worker
// would keep serving stale files.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative } from 'node:path';
import { buildPrecacheList, stampServiceWorker } from './sw-precache.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(__dirname, '../dist');
const swPath = resolve(distDir, 'sw.js');

if (!existsSync(swPath)) {
  console.error('[stamp-sw] dist/sw.js not found. Run vite build first.');
  process.exit(1);
}

function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = resolve(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [relative(distDir, full)];
  });
}

const buildId = Date.now().toString(36);
const urls = buildPrecacheList(listFiles(distDir));

try {
  writeFileSync(swPath, stampServiceWorker(readFileSync(swPath, 'utf8'), { buildId, urls }));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
console.log(`[stamp-sw] stamped dist/sw.js with build id ${buildId} and ${urls.length} precache URLs`);
