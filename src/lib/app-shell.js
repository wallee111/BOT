// The shared page shell: one auth guard, demo banner, theme toggle,
// sign-out watch and sync status for every signed-in page.
//
// const { user, demo } = await initAppShell({ page: 'review' });
// if (!demo && !user) return; // the shell is sending the visitor to sign-in
import { ensureAuthSession } from './auth.js';
import { isDemo, injectDemoBanner, markDemoNav } from './demo/demo-mode.js';
import { initThemeToggle } from './theme.js';
import { clearLocalUserData, watchSignOutFromOtherTabs } from './sign-out.js';
import { createSyncStatus } from './sync-status.js';
import { waitForAllPendingWrites } from './storage/persistence.js';
import { initCommandPaletteTrigger } from './command-palette-trigger.js';

const SIGN_IN_URL = '/signin.html';

const defaultDeps = {
  isDemo,
  ensureAuthSession,
  redirect: (url) => window.location.replace(url),
  initThemeToggle,
  injectDemoBanner,
  markDemoNav,
  clearLocalUserData: () => clearLocalUserData(window.localStorage),
  watchSignOutFromOtherTabs,
  createSyncStatus,
  waitForPendingWrites: waitForAllPendingWrites,
  initCommandPaletteTrigger,
  get window() { return window; },
};

function startSyncStatus(deps, options) {
  const element = deps.window.document.getElementById('sidebarSync');
  if (!element) return;
  deps.createSyncStatus({ element, window: deps.window, ...options }).update();
}

/**
 * Run `fn` once the HTML document is parsed. Safe for modules whose
 * dependency graph uses top-level `await` (where `DOMContentLoaded` may have
 * already fired before the entry module finishes evaluating).
 */
export function onDomReady(fn, doc = document) {
  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', fn, { once: true });
  } else {
    // Module scripts run while readyState is 'interactive'. Calling fn now
    // would run the page code before the rest of the page module has
    // declared its constants (ReferenceError). A microtask runs fn just
    // after the module's top-level code ends.
    queueMicrotask(fn);
  }
}

/**
 * @param {{ page: string, requireAuth?: boolean, trackPendingWrites?: boolean, deps?: object }} options
 * @returns {Promise<{ user: object|null, demo: boolean }>}
 */
export async function initAppShell({ page, requireAuth = true, trackPendingWrites = true, deps = defaultDeps }) {
  deps.initThemeToggle();

  if (deps.isDemo()) {
    deps.injectDemoBanner();
    deps.markDemoNav();
    deps.initCommandPaletteTrigger?.({ page, window: deps.window });
    startSyncStatus(deps, { waitForPendingWrites: null, demo: true });
    return { user: null, demo: true };
  }

  let user = null;
  try {
    user = await deps.ensureAuthSession({ requireAuth });
  } catch (error) {
    console.warn(`[${page}] Auth required but failed:`, error);
  }

  if (!user) {
    if (requireAuth) {
      deps.clearLocalUserData();
      deps.redirect(SIGN_IN_URL);
    }
    return { user: null, demo: false };
  }

  deps.watchSignOutFromOtherTabs({ window: deps.window, onSignedOut: () => deps.redirect(SIGN_IN_URL) });
  deps.initCommandPaletteTrigger?.({ page, window: deps.window });
  startSyncStatus(deps, { waitForPendingWrites: trackPendingWrites ? deps.waitForPendingWrites : null });
  return { user, demo: false };
}
