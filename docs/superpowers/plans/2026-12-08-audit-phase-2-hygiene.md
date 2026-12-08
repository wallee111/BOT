# Audit Phase 2 — Hygiene, Bundle Size, Tests — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the remaining audit bugs, make the bundle and offline cache correct, put shared page code in one place, clean the repository, and add tests for the Firestore rules.

**Architecture:** Quick fixes come first, so that the refactors start from correct behavior. Each fix moves its logic into a small pure module in `src/lib/` that has a Vitest test, and the page controller (`src/js/*.js`) calls that module. The app shell (Task 7) and the idea bubble (Task 9) then remove the duplicate code from each page, one page for each commit.

**Tech Stack:** Vanilla JS ES modules, Vite 7, Vitest 3 (jsdom per file), Firebase JS SDK v12, Cloud Functions v2 (Node.js 24, Jest), `@firebase/rules-unit-testing` with the Firestore emulator.

**Spec:** `docs/audits/2026-12-08-codebase-audit.md` (sections 4.4–4.10, roadmap P2.1–P2.4) and `docs/superpowers/plans/2026-12-08-audit-roadmap.md` ("Phase 2 — Outline"). The Phase 1 final-review follow-ups are recorded in `GEMINI.md` `## 5. Changelog` (the "deferred to Phase 2" line).

**Branch:** `phase-2-hygiene`, cut from `phase-1-data-layer` at `a936d9c`. PR #5 (Phase 1) is **not merged** yet. When PR #5 merges, rebase this branch on `main` (`git rebase --onto main a936d9c phase-2-hygiene`) before you open the Phase 2 PR. Base the Phase 2 PR on `main`.

## Global Constraints

- Write each fix test-first: the test fails, then passes. Page controllers have no unit tests, so put the logic in a `src/lib/` module and test that module.
- One commit for each change. Use Conventional Commits. End each commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Add one line for each commit to `GEMINI.md` `## 5. Changelog`: `- 2026-12-DD — <commit subject> — audit ref: <ref>`.
- Page modules get storage only from `getActiveStorage()` in `src/lib/storage/active-storage.js`. `tests/lib/no-direct-storage-imports.test.js` must stay green.
- Sanitize note HTML with `src/lib/sanitize.js`. Escape user text with `escapeHtml` / `formatTextContent` from `src/lib/utils.js`.
- Keep `firestore.rules` scoped to `request.auth.uid`. This plan does not change the rules; Task 14 only tests them.
- Never use the `.firebaserc` `development` alias. Deploy rules only with `./deploy-backend.sh <BOT-Dev|prod>`. Do not bypass its y/n prompt. A `prod` deploy needs Will's explicit OK.
- Do not push, merge, or deploy without Will's request.
- After Task 1, `dist/` is not in Git. Do not add `build:` commits after Task 1.
- Test commands: `npm test` (Vitest), `(cd functions && npm test)` (Jest), `npm run build`.

## Decisions that are Will's (answer before the task starts)

| Task | Decision | Default if Will does not choose |
| :--- | :--- | :--- |
| 8 | Where Categories goes on mobile: a 6th bottom-nav item, or a link in the Review page header | Stop and ask |
| 12 | The three subprojects (`BucketofThoughts/`, `Front-end-dev/`, `react-app/`): delete, move to an `experimental` branch, or move to a separate repo | Skip the task |
| 13 | `npm run dev` connects to BOT-Dev (`device-dev-1-c0700`) in place of prod | Stop and ask |
| 14 | Install a Java runtime (for example `brew install --cask temurin`). Only Will can do this. | Skip the task |
| 15 | Start only after the `chore/functions-sdk-upgrade` PR merges (session "Upgrade firebase-functions SDK") | Wait |

## Review Focus

1. **Signed-out user on a cached page.** The app shell guard (Task 7) must send a signed-out user to `/signin.html` on every page, and must never send a demo visitor there. Test both cases in `tests/lib/app-shell.test.js`.
2. **Offline first load after the precache change.** A user who installed the old service worker gets the new one. Every page and every hashed asset loads offline after one online visit. Task 5 tests that the stamped list holds every HTML page and every `/assets/*` file, and that the stamp fails the build when a placeholder is missing.
3. **Ideas whose `categories` array and `category` field disagree** (older docs have only `category`; newer docs have both). Task 3 counts each name once for each idea, and counts the idea as uncategorized only when both are empty.
4. **An edit that removes every hashtag.** Task 2 must write `tags: []`, not leave the old tags.
5. **A Firebase config that is missing at build time.** Task 13 must stop the build with a clear error when a `VITE_FIREBASE_*` value is empty, not build an app that fails at runtime.

---

### Task 1: Remove `dist/` from Git and build on deploy

**Audit ref:** P2.3. This task is first, so that no later task needs a `build:` commit.

**Files:**
- Modify: `.gitignore` (add `dist/`)
- Modify: `firebase.json` (add `"predeploy": ["npm run build"]` to `hosting`)
- Modify: `GEMINI.md` (deploy notes)

- [ ] **Step 1: Check what reads `dist/`**

Run: `grep -rn "dist" capacitor.config.* package.json deploy-backend.sh 2>/dev/null`
Expected: `webDir: 'dist'` in the Capacitor config, and `build`/`cap:sync` scripts that run `npm run build` first. No script expects `dist/` to come from Git.

- [ ] **Step 2: Untrack `dist/`**

Run: `git rm -r --cached dist && echo "dist/" >> .gitignore`
Expected: 36 files staged as deleted; `dist/` stays on disk.

- [ ] **Step 3: Add the predeploy hook and check it**

Add `"predeploy": ["npm run build"]` as the first key of the `hosting` object in `firebase.json`.
Run: `node -e "JSON.parse(require('fs').readFileSync('firebase.json','utf8')).hosting.predeploy"` and `npm run build`
Expected: no JSON error; the build passes and `[stamp-sw] stamped dist/sw.js` prints.

- [ ] **Step 4: Commit**

```bash
git add .gitignore firebase.json GEMINI.md
git commit -m "build: stop tracking dist/ and build before every hosting deploy"
```

---

### Task 2: Ideas keep their hashtags when the text changes

**Audit ref:** §4.5. Today `review.js` calls `ideas.updateText(id, text)` with no tags, so the old tags stay. The fix goes in the store, so that text and tags always agree for every caller.

**Files:**
- Modify: `src/lib/storage/domains/ideas.js:237` (`updateText`)
- Modify: `src/lib/demo/demo-storage.js` (demo `updateText`, same rule)
- Modify: `src/js/review.js:734-737` (update the local cache with the new tags)
- Test: `tests/storage/ideas.test.js`, `tests/demo/demo-storage.test.js`

**Interfaces:**
- Produces: `updateText(id: string, text: string, tags?: string[]) => Promise<void>`. When `tags` is `undefined`, the store writes `tags: extractTags(text)`.

- [ ] **Step 1: Write the failing tests**

```js
it('derives tags from the new text when no tags are given', async () => {
  // seed idea { id: 'a', text: 'old #one', tags: ['one'] }
  await storage.ideas.updateText('a', 'new #two #Three');
  expect(firestoreDoc('ideas/a').tags).toEqual(['two', 'three']);
});
it('writes an empty tag list when the new text has no hashtags', async () => {
  await storage.ideas.updateText('a', 'no tags now');
  expect(firestoreDoc('ideas/a').tags).toEqual([]);
});
it('keeps explicit tags when the caller gives them', async () => {
  await storage.ideas.updateText('a', 'text #x', ['custom']);
  expect(firestoreDoc('ideas/a').tags).toEqual(['custom']);
});
```

Add the first two cases for the demo store in `tests/demo/demo-storage.test.js`.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/storage/ideas.test.js tests/demo/demo-storage.test.js`
Expected: FAIL — `tags` is still `['one']`.

- [ ] **Step 3: Implement**

In `ideas.js`, change the signature to `updateText(id, text, tags = extractTags(text))` and import `extractTags` from `../../utils.js`. Do the same in the demo store. In `review.js`, update `ideasCache` with `{ text: newValue, tags: extractTags(newValue) }`.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm test`
Expected: PASS, all files.

- [ ] **Step 5: Commit**

```bash
git add src/lib/storage/domains/ideas.js src/lib/demo/demo-storage.js src/js/review.js tests/storage/ideas.test.js tests/demo/demo-storage.test.js GEMINI.md
git commit -m "fix(ideas): derive hashtags from the new text on every text edit"
```

- [ ] **Step 6: Remove the Review double fetch and the 30 s poll**

`review.js` loads ideas with `refreshIdeas({ force: true })` and then also with `ideas.subscribe` (line 944). It also polls categories every 30 s (line 1171). Do these changes:
- Remove the `setInterval` block at line 1171.
- Call `categories.subscribe(() => { updateCategoryList(); refreshCategoryPalette({ force: true }); })` after the `ideas.subscribe` call, and call its unsubscribe in the `beforeunload` handler.
- In the initial `Promise.all` (line 930), remove `refreshIdeas({ force: true })`. The `ideas.subscribe` callback renders the first snapshot.

First check that the demo categories store has `subscribe`: `grep -n "subscribe" src/lib/demo/demo-storage.js`. If it does not, add a test in `tests/demo/demo-storage.test.js` that `categories.subscribe(cb)` calls `cb` once and returns a function, then add the method.

Run: `npm test && npm run build`
Expected: PASS. Then open `review.html` in demo mode with the preview tools: ideas show, no console errors, and the Network panel shows no repeat request every 30 s.

- [ ] **Step 7: Commit**

```bash
git add src/js/review.js src/lib/demo/demo-storage.js tests/demo/demo-storage.test.js GEMINI.md
git commit -m "perf(review): use live category updates in place of a 30 s poll and a second ideas fetch"
```

---

### Task 3: The Categories page counts every category of an idea

**Audit ref:** §4.4. `categories.js:790-806` counts only `idea.category`.

**Files:**
- Create: `src/lib/category-stats.js`
- Modify: `src/js/categories.js:780-806` (`loadData`)
- Test: `tests/lib/category-stats.test.js`

**Interfaces:**
- Produces: `countIdeasByCategory(ideas: object[]) => { active: Record<string, number>, archived: Record<string, number>, uncategorizedActive: number, uncategorizedArchived: number }`. It reads names with `normalizeCategories([...(idea.categories || []), idea.category])` from `src/lib/utils.js`.

- [ ] **Step 1: Write the failing tests**

```js
it('counts an idea once under each of its categories', () => {
  const r = countIdeasByCategory([{ categories: ['Work', 'Home'], category: 'Work' }]);
  expect(r.active).toEqual({ Work: 1, Home: 1 });
});
it('reads the legacy category field when categories is missing', () => {
  expect(countIdeasByCategory([{ category: 'Old' }]).active).toEqual({ Old: 1 });
});
it('counts an idea as uncategorized only when both fields are empty', () => {
  const r = countIdeasByCategory([{ categories: [], category: '' }, { categories: ['A'] }]);
  expect(r.uncategorizedActive).toBe(1);
});
it('puts archived ideas in the archived counts', () => {
  const r = countIdeasByCategory([{ categories: ['A'], archived: true }]);
  expect(r.archived).toEqual({ A: 1 });
  expect(r.active).toEqual({});
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/lib/category-stats.test.js`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `countIdeasByCategory` and use it in `loadData`**

Replace the two `forEach` loops in `loadData` with one call. Keep the variable names that the rest of `loadData` uses.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/category-stats.js src/js/categories.js tests/lib/category-stats.test.js GEMINI.md
git commit -m "fix(categories): count every category of an idea, not only the first"
```

---

### Task 4: Small UI fixes

**Audit ref:** §4.6.

**Files:**
- Modify: `index.html:92` (`maxlength="500"` → `maxlength="10000"`, the limit in `firestore.rules:55`)
- Modify: `signin.html` (add `<script src="/theme-init.js"></script>` in `<head>`, at the same place as in `index.html:11`)
- Test: `tests/lib/html-pages.test.js`

- [ ] **Step 1: Write the failing tests**

```js
// reads each root *.html file with fs
it('loads theme-init.js on every page', () => {
  for (const page of htmlPages) expect(read(page)).toContain('<script src="/theme-init.js"></script>');
});
it('lets the capture box hold the 10000 characters that the rules allow', () => {
  expect(read('index.html')).toMatch(/id="text"[^>]*maxlength="10000"/);
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/lib/html-pages.test.js`
Expected: FAIL on `signin.html` and on `maxlength="500"`.

- [ ] **Step 3: Make the two HTML changes**

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add index.html signin.html tests/lib/html-pages.test.js GEMINI.md
git commit -m "fix(ui): allow 10000-character ideas and apply the saved theme on sign-in"
```

---

### Task 5: Smaller chunks and a precache list from the build

**Audit ref:** P2.1, §4.7, §4.8.

**Files:**
- Modify: `vite.config.js` (`manualChunks`)
- Modify: `scripts/stamp-sw.mjs`
- Create: `scripts/sw-precache.mjs` (pure functions)
- Modify: `public/sw.js:2-12` (replace the list with a placeholder)
- Test: `tests/lib/sw-precache.test.js`

**Interfaces:**
- Produces: `buildPrecacheList(files: string[]) => string[]` — input is paths relative to `dist/`. It returns `'/'`, every `*.html` page, every `assets/*` file, `manifest.json` and `icons/*`, each with a leading `/`, sorted, with no duplicates. It drops `sw.js` and source maps.
- Produces: `stampServiceWorker(source: string, { buildId: string, urls: string[] }) => string` — it replaces `'__BUILD_ID__'` and `'__PRECACHE_URLS__'`. It throws an `Error` when either placeholder is missing.

- [ ] **Step 1: Measure the current chunks**

Run: `mkdir -p .superpowers/tmp && npm run build 2>&1 | grep -E "assets/.*\.js" > .superpowers/tmp/chunks-before.txt; cat .superpowers/tmp/chunks-before.txt; grep -o 'assets/[^"]*\.js' dist/signin.html`
Expected: a list of sizes. Record the `signin.html` chunks and their gzip sizes for the commit message.

- [ ] **Step 2: Split the chunks**

In `manualChunks`: remove the `'canvas'` rule. Return `'vendor-firestore'` for ids that contain `node_modules/@firebase/firestore` or `node_modules/firebase/firestore`, before the general `vendor-firebase` rule.
Run: `npm run build && grep -o 'assets/[^"]*\.js' dist/signin.html && grep -l "vendor-firestore" dist/assets/signin-*.js || echo "signin does not import firestore"`
Expected: `signin does not import firestore`, and no `canvas-*.js` in the `signin.html` list. If signin still imports Firestore, find the import path (`npx vite build --debug` or read the signin chunk's imports) and remove it; record a ruling.
Record the before and after sizes in the commit message.

- [ ] **Step 3: Commit the chunk change**

```bash
git add vite.config.js GEMINI.md
git commit -m "perf(build): keep Firestore and canvas code out of the sign-in page bundle"
```

- [ ] **Step 4: Write the failing precache tests**

```js
it('lists every page and every hashed asset', () => {
  const urls = buildPrecacheList(['index.html', 'notes.html', 'assets/notes-abc.js', 'assets/a.css', 'sw.js', 'icons/icon-192.png', 'manifest.json']);
  expect(urls).toEqual(['/', '/assets/a.css', '/assets/notes-abc.js', '/icons/icon-192.png', '/index.html', '/manifest.json', '/notes.html']);
});
it('replaces both placeholders', () => {
  const out = stampServiceWorker("const V='__BUILD_ID__'; const U=__PRECACHE_URLS__;", { buildId: 'b1', urls: ['/'] });
  expect(out).toBe("const V='b1'; const U=[\"/\"];");
});
it('throws when a placeholder is missing', () => {
  expect(() => stampServiceWorker("const V='x';", { buildId: 'b', urls: [] })).toThrow(/__BUILD_ID__/);
});
```

- [ ] **Step 5: Run the tests to see them fail**

Run: `npx vitest run tests/lib/sw-precache.test.js`
Expected: FAIL — module not found.

- [ ] **Step 6: Implement**

Write the two functions in `scripts/sw-precache.mjs`. In `public/sw.js`, set `const PRECACHE_URLS = __PRECACHE_URLS__;`. In `scripts/stamp-sw.mjs`, list `dist/` recursively, call both functions, and exit with code 1 when `stampServiceWorker` throws (a broken service worker must fail the build).

- [ ] **Step 7: Run the tests and the build**

Run: `npm test && npm run build && grep -c '"/assets/' dist/sw.js`
Expected: PASS; the count equals the number of files in `dist/assets/`.

- [ ] **Step 8: Check offline load**

Use the preview tools on `npm run preview`: load `index.html` once, set the network offline, then open `notes.html`, `canvas.html` and `demo.html`.
Expected: each page loads from the cache, with no failed requests for `/assets/*`.

- [ ] **Step 9: Commit**

```bash
git add scripts/sw-precache.mjs scripts/stamp-sw.mjs public/sw.js tests/lib/sw-precache.test.js GEMINI.md
git commit -m "fix(sw): precache every page and hashed asset from the build output"
```

---

### Task 6: Sign-out reaches every key and every tab

**Audit ref:** Phase 1 final review M2 (remainder), M3, M5, M6.

**Files:**
- Modify: `src/lib/sign-out.js` (`USER_DATA_KEYS`; broadcast)
- Modify: `src/lib/storage/active-storage.js` (lazy `resetLocalPersistence`)
- Modify: `src/js/account.js`
- Modify: `src/lib/storage/domains/canvas.js` (stamp the local layout with the user id)
- Test: `tests/lib/sign-out.test.js`, `tests/storage/canvas.test.js`

**Interfaces:**
- Produces: `SIGN_OUT_SIGNAL_KEY = 'bot_signed_out_at'`. `signOutAndClear` writes `Date.now()` to it after it clears the keys.
- Produces: `watchSignOutFromOtherTabs({ window, onSignedOut }) => () => void` in `src/lib/sign-out.js`. It listens for the `storage` event on `SIGN_OUT_SIGNAL_KEY` and calls `onSignedOut()`. Task 7's app shell calls it with `onSignedOut: () => window.location.replace('/signin.html')`.
- Produces: the canvas local layout holds `userId`. `canvas.load()` ignores a local layout whose `userId` is not the current user.

- [ ] **Step 1: Write the failing tests**

- `clearLocalUserData` removes `review_category_filter_v1` (M6).
- `signOutAndClear` writes `bot_signed_out_at`.
- `watchSignOutFromOtherTabs` calls `onSignedOut` for a `storage` event with key `bot_signed_out_at`, does not call it for other keys, and stops after the returned function runs.
- `canvas.load()` returns the empty layout when the local layout has `userId: 'other'` (M3).
- `canvas.save()` writes `userId` into the local copy.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/lib/sign-out.test.js tests/storage/canvas.test.js`
Expected: FAIL on each new case.

- [ ] **Step 3: Implement**

For M5: in `active-storage.js`, change the `resetLocalPersistence` re-export to `export async function resetLocalPersistence() { const m = await import('./index.js'); return m.resetLocalPersistence(); }`, and the same for `waitForPendingWritesWithin`. Then `account.html` does not load the Firestore module until the user signs out.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/sign-out.js src/lib/storage/active-storage.js src/js/account.js src/lib/storage/domains/canvas.js tests/lib/sign-out.test.js tests/storage/canvas.test.js GEMINI.md
git commit -m "fix(auth): tell other tabs about sign-out and ignore another user's canvas layout"
```

---

### Task 7: The shared app shell

**Audit ref:** P2.2. Each page has its own auth guard, demo banner, and theme toggle copy, and `#sidebarSync` is empty on every page.

**Files:**
- Create: `src/lib/app-shell.js`
- Create: `src/lib/sync-status.js`
- Test: `tests/lib/app-shell.test.js`, `tests/lib/sync-status.test.js`

**Interfaces:**
- Consumes: `initThemeToggle()` (`src/lib/theme.js`), `isDemo`, `injectDemoBanner`, `markDemoNav` (`src/lib/demo/demo-mode.js`), `ensureAuthSession` (`src/lib/auth.js`), `watchSignOutFromOtherTabs` (Task 6).
- Produces: `initAppShell({ page: string, requireAuth = true, trackPendingWrites = true, deps = defaultDeps }) => Promise<{ user: object|null, demo: boolean }>`. It returns `null` and calls `deps.redirect('/signin.html')` when auth is required, the visitor is not in demo mode, and there is no user (or `ensureAuthSession` throws). In demo mode it calls `injectDemoBanner()` and `markDemoNav()` and does not check auth. In all cases it calls `initThemeToggle()`, starts `watchSignOutFromOtherTabs` (signed-in only), and starts the sync status. With `trackPendingWrites: false` the sync status shows only online or offline and does not load the Firestore module (`account.js` passes `false`, so the Task 6 M5 fix stays).
- Produces: `createSyncStatus({ element, window, waitForPendingWrites }) => { update(): Promise<void>, stop(): void }`. States, set as `element.dataset.state` and `element.textContent`: `offline` ("Offline") when `navigator.onLine` is false; `pending` ("Saving…") while `waitForPendingWrites` has not resolved; `synced` ("Synced"). In demo mode the element shows `demo` ("Demo"). It listens to `online` / `offline`.

- [ ] **Step 1: Write the failing tests**

`app-shell.test.js` (jsdom), with injected `deps`:
- signed-out, not demo → `redirect('/signin.html')` called, returns `user: null`.
- `ensureAuthSession` throws → `redirect('/signin.html')` called.
- demo → no `ensureAuthSession` call, no redirect, `injectDemoBanner` and `markDemoNav` called.
- signed-in → returns the user; a click on `#themeToggle` changes `data-theme`.
- `requireAuth: false` (sign-in page) → no redirect when signed out.
- `trackPendingWrites: false` → `waitForPendingWrites` is never called.

`sync-status.test.js`: `offline` when `navigator.onLine` is false; `pending` then `synced` as the `waitForPendingWrites` promise resolves; an `online` event runs `update()`.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/lib/app-shell.test.js tests/lib/sync-status.test.js`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement both modules**

`app-shell.js` loads `injectDemoBanner` with a dynamic `import()`, as the pages do now, so that signed-in pages do not load demo code.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/app-shell.js src/lib/sync-status.js tests/lib/app-shell.test.js tests/lib/sync-status.test.js GEMINI.md
git commit -m "feat(shell): add one app shell for auth guard, demo banner, theme and sync status"
```

- [ ] **Step 6: Move each page to the app shell, one commit for each page**

Order: `review.js`, `categories.js`, `index.js`, `canvas.js`, `notes.js`, `account.js`. For each page:
1. Replace the page's `if (!isDemo()) { ensureAuthSession … }` block and its `injectDemoBanner` block with `const { user, demo } = await initAppShell({ page: '<name>' }); if (!demo && !user) return;`. For `account.js`, pass `trackPendingWrites: false`.
2. Delete the page's own `// --- Theme Toggle ---` block (or its `initThemeToggle()` call).
3. Run `npm test && npm run build`. Expected: PASS.
4. Open the page with the preview tools in demo mode. Expected: the page loads, the demo banner shows, the theme toggle works, the sync status shows "Demo", and no console errors.
5. Commit: `refactor(<page>): use the shared app shell`.

After the last page, add a test in `tests/lib/html-pages.test.js`: no file in `src/js/` contains `bot_theme_v1` or `ensureAuthSession(`, except `signin.js`. Run it, then commit it with the `account.js` change.

---

### Task 8: One navigation order on every page

**Audit ref:** P2.2. The sidebar order is Capture, Review, Categories, Canvas, Notes, Account. The bottom nav order is Capture, Review, Notes, Canvas, Account, with no Categories link.

**Decision (Will):** where Categories goes on mobile. Do not start this task without the answer.

**Files:**
- Modify: `index.html`, `review.html`, `categories.html`, `notes.html`, `canvas.html`, `account.html` (sidebar `<aside>` and `.bottom-nav`)
- Test: `tests/lib/html-pages.test.js`

**Interfaces:**
- Produces: one order for both navs: Capture, Review, Notes, Canvas, Categories, Account. On mobile, Categories goes where Will chose.

- [ ] **Step 1: Write the failing test**

For each of the six pages: the `href` order in `<aside>` equals `['index.html','review.html','notes.html','canvas.html','categories.html','account.html']`, and the `.bottom-nav` order equals the mobile order that Will chose. Exactly one nav item has `aria-current="page"`, and it is the page's own link.

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run tests/lib/html-pages.test.js`
Expected: FAIL on the sidebar order.

- [ ] **Step 3: Edit the six HTML files**

If Will chose a 6th bottom-nav item, check that six items fit at 375 px wide with `resize_window` preset `mobile`, and copy the Categories icon from the sidebar.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add *.html tests/lib/html-pages.test.js GEMINI.md
git commit -m "fix(nav): use one navigation order on every page and reach Categories on mobile"
```

---

### Task 9: One idea bubble and one inline editor

**Audit ref:** P2.2. `index.js:565` (`buildIdeaElement`), `canvas-cards.js:390` (`buildIdeaBubble`), and the swipe items in `review.js` build the same bubble. `index.js:742` and `canvas-cards.js:516` have the same inline editor.

**Files:**
- Create: `src/lib/idea-bubble.js`
- Modify: `src/js/index.js`, `src/js/canvas-cards.js`, `src/js/review.js`
- Test: `tests/lib/idea-bubble.test.js`

**Interfaces:**
- Produces: `renderIdeaBubble(idea: object, { palette: object, variant: 'feed'|'canvas'|'review' }) => HTMLElement`. It escapes text with `formatTextContent`, renders category chips with `getCategoryAppearance`, and sets `data-idea-id`. The variant changes only the CSS class and which action buttons show.
- Produces: `openInlineEditor(bubble: HTMLElement, { text: string, onSave: (newText: string) => Promise<void>, onCancel?: () => void }) => { close(): void }`. Save with an empty trimmed value focuses the textarea and does not call `onSave`. Escape cancels. `Cmd/Ctrl + Enter` saves. Save buttons are disabled while `onSave` runs and enabled again if it rejects.

- [ ] **Step 1: Write the failing tests**

- `renderIdeaBubble` escapes `<img src=x onerror=alert(1)>` in the text (no `img` element in the output).
- It renders one chip for each category, with the palette color.
- `openInlineEditor`: empty save does not call `onSave`; a save calls `onSave('new text')` once; a rejected `onSave` enables the buttons again; Escape calls `onCancel` and removes the editor.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/lib/idea-bubble.test.js`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/lib/idea-bubble.js`**

Start from the markup in `index.js:buildIdeaElement`, because it is the most complete. Keep the class names that the CSS uses (`grep` them in `src/styles/` before you rename anything).

- [ ] **Step 4: Run the tests to see them pass and commit**

Run: `npm test`
Expected: PASS.

```bash
git add src/lib/idea-bubble.js tests/lib/idea-bubble.test.js GEMINI.md
git commit -m "feat(ideas): add one idea bubble renderer and inline editor"
```

- [ ] **Step 5: Move each caller, one commit for each caller**

Order: `index.js`, `canvas-cards.js`, `review.js`. `onSave` calls `ideas.updateText(id, newText)` (Task 2 derives the tags). Delete the caller's own builder and editor. For each caller: run `npm test && npm run build`, check the page in demo mode with the preview tools (edit an idea, add a `#tag`, save, cancel with Escape), then commit `refactor(<page>): use the shared idea bubble`.

---

### Task 10: Notes saves never overlap

**Audit ref:** Phase 1 final review M4, M7. A second save can start while the first is in flight and then reset `isSaving` too early (`notes.js:307-321`).

**Files:**
- Create: `src/lib/serial-saver.js`
- Modify: `src/js/notes.js` (`saveCurrentNote`, the `isSaving` flag, and the "safe in localStorage" comment)
- Test: `tests/lib/serial-saver.test.js`

**Interfaces:**
- Produces: `createSerialSaver(save: (value) => Promise<void>) => { run(value): Promise<void>, isBusy(): boolean, idle(): Promise<void> }`. Calls run one at a time in order. A call that arrives while one runs waits, and only the newest waiting value is saved (older waiting values are dropped). `isBusy()` is true until the queue is empty.

- [ ] **Step 1: Write the failing tests**

- Two `run` calls: `save` is called the second time only after the first promise resolves.
- Three quick calls while the first runs: `save` gets the first and the third values, not the second.
- `isBusy()` is true during a save and false after `idle()` resolves.
- A rejected save does not block the next one.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/lib/serial-saver.test.js`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement and use it in `notes.js`**

Replace `isSaving` with `saver.isBusy()`. Change the comment about "safe in localStorage" to say that the unload flush is best effort, and that Firestore's offline cache keeps the write only if the page lives long enough to queue it (M4).

- [ ] **Step 4: Run the tests to see them pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/serial-saver.js src/js/notes.js tests/lib/serial-saver.test.js GEMINI.md
git commit -m "fix(notes): run note saves one at a time so a late save cannot clear the busy flag"
```

---

### Task 11: Archive the old root notes

**Audit ref:** P2.3.

**Files:**
- Move: every tracked root `*.md` except `GEMINI.md` → `docs/archive/` (19 files: `ACCESSIBILITY_AUDIT.md` … `USERID_FIX.md`, including `SKILLS.md`)
- Create: `docs/archive/README.md` (one line: what these files are, and that they are kept for history)
- Modify: any file that links to a moved file

- [ ] **Step 1: Find the links**

Run: `mkdir -p .superpowers/tmp && git ls-files '*.md' | grep -v / | grep -v GEMINI.md > .superpowers/tmp/root-md.txt; for f in $(cat .superpowers/tmp/root-md.txt); do grep -rln --exclude-dir=node_modules --exclude-dir=dist "$f" . ; done | sort -u`
Expected: a short list of files to update.

- [ ] **Step 2: Move the files and fix the links**

Run: `mkdir -p docs/archive && git mv $(cat .superpowers/tmp/root-md.txt) docs/archive/`
Do not move `CLAUDE.md` or `skillsmaxxx.md`; Git ignores them.

- [ ] **Step 3: Check**

Run: `git ls-files '*.md' | grep -v /` and repeat the Step 1 search for `](./<name>` links.
Expected: only `GEMINI.md`; no broken links.

- [ ] **Step 4: Commit**

```bash
git add -A docs/archive GEMINI.md
git commit -m "docs: archive the old root notes into docs/archive"
```

---

### Task 12: The subprojects (Will decides)

**Audit ref:** P2.3. 32 tracked files: `BucketofThoughts/` (Python), `Front-end-dev/` (TypeScript), `react-app/` (React port). The folders on disk are 232 MB, 126 MB and 389 MB, mostly untracked `node_modules`.

Do the option that Will chose:
- **Delete:** `git rm -r BucketofThoughts Front-end-dev react-app`. Commit `chore: remove the unused subprojects`. Do not delete the untracked files on disk; tell Will they are there.
- **`experimental` branch:** `git branch experimental` (keeps them as they are now), then `git rm -r` here, and commit `chore: move the subprojects to the experimental branch`. Do not push the branch.
- **Separate repo:** Will makes the repo. Then `git rm -r` here and commit `chore: move the subprojects to their own repository`.

Check: `npm test && npm run build` still pass, and `grep -rn "react-app\|Front-end-dev\|BucketofThoughts" --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=docs .` finds nothing that the app or the scripts use.

---

### Task 13: Firebase config from the environment

**Audit ref:** P2.3, §4.9.

**Decision (Will):** `npm run dev` connects to BOT-Dev. This changes local development: you see BOT-Dev data, and `localhost` must be an authorized sign-in domain in BOT-Dev. Do not start this task without the answer.

**Files:**
- Modify: `.firebaserc` (remove `"development": "bucket0f-thoughts"`)
- Modify: `src/lib/firebase.js`
- Create: `src/lib/firebase-config.js`
- Create: `.env.production` (prod web config, the values now in `firebase.js`), `.env.development` (BOT-Dev web config)
- Modify: `CLAUDE.md`, `GEMINI.md` (remove the warning about the `development` alias)
- Test: `tests/lib/firebase-config.test.js`

**Interfaces:**
- Produces: `readFirebaseConfig(env: Record<string,string>) => { apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId }`, from `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`. It throws `Error('Missing Firebase config: VITE_FIREBASE_<NAME>')` for the first empty value. `firebase.js` calls `readFirebaseConfig(import.meta.env)`.

Firebase web config values are public identifiers, not secrets, so both `.env.*` files go in Git. `.gitignore` ignores only `.env`. Do not read or change `.env`.

- [ ] **Step 1: Get the BOT-Dev web config**

Run: `firebase apps:list WEB --project BOT-Dev`, then `firebase apps:sdkconfig WEB <appId> --project BOT-Dev`
Expected: a config object. If BOT-Dev has no web app, stop and ask Will to make one; do not make it yourself.

- [ ] **Step 2: Write the failing tests**

- All six values present → returns the object with the six keys.
- `VITE_FIREBASE_APP_ID: ''` → throws `Missing Firebase config: VITE_FIREBASE_APP_ID`.

- [ ] **Step 3: Run the tests to see them fail**

Run: `npx vitest run tests/lib/firebase-config.test.js`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement, and write both `.env.*` files**

- [ ] **Step 5: Check both modes**

Run: `npm test && npm run build && grep -l "bucket0f-thoughts" dist/assets/*.js && npx vite build --mode development --outDir .superpowers/tmp/dev-build && grep -l "device-dev-1-c0700" .superpowers/tmp/dev-build/assets/*.js`
Expected: the production build holds the prod project id; the development build holds the BOT-Dev id. `cap:sync` still uses `npm run build`, so iOS stays on prod.

- [ ] **Step 6: Commit**

```bash
git add .firebaserc src/lib/firebase.js src/lib/firebase-config.js .env.production .env.development tests/lib/firebase-config.test.js CLAUDE.md GEMINI.md
git commit -m "chore(env): read the Firebase config per mode and remove the misleading development alias"
```

---

### Task 14: Firestore rules unit tests

**Audit ref:** P2.4.

**Prerequisite (Will):** a Java runtime. Check with `java -version`. On 2026-12-08 the machine had none. `firebase-tools` 15.8.0 is installed.

**Files:**
- Modify: `package.json` (devDependency `@firebase/rules-unit-testing`; script `"test:rules": "firebase emulators:exec --only firestore --project demo-bot 'vitest run --config vitest.rules.config.js'"`)
- Modify: `firebase.json` (`"emulators": { "firestore": { "port": 8080 } }`)
- Create: `vitest.rules.config.js` (includes only `tests/rules/**`)
- Modify: `vitest.config.js` (add `tests/rules/**` to `exclude`)
- Create: `tests/rules/firestore.rules.test.js`

The `demo-` project id keeps the emulator offline: it can never reach a real project.

- [ ] **Step 1: Install and check the emulator**

Run: `npm i -D @firebase/rules-unit-testing && npm run test:rules`
Expected: the emulator starts, and Vitest reports "No test files found". That proves the tool chain.

- [ ] **Step 2: Write the rule tests**

Use `initializeTestEnvironment({ projectId: 'demo-bot', firestore: { rules: readFileSync('firestore.rules','utf8') } })`, and `assertSucceeds` / `assertFails`. For each collection: the owner can read and write; another user cannot read or write; a signed-out user cannot read; a write with the wrong `userId` fails. Plus these cases:
- `ideas`: `text` of 10000 characters succeeds; 10001 fails.
- `categorySettings`: the owner deletes `${uid}_work` that does not exist → succeeds (Phase 1 scoped-id rule); another user deletes `${uid}_work` → fails; the owner deletes a legacy doc they own → succeeds.
- `canvasLayouts`, `notes`, `noteFolders`, `comments`: owner-only read and write, and the `userId` must match `request.auth.uid` on create.

- [ ] **Step 3: Run the tests**

Run: `npm run test:rules`
Expected: PASS. A rules test that fails is a finding about `firestore.rules`. Do not change the rules in this plan: record the failure in the ledger, mark the test `it.fails` with a comment, and tell Will.

- [ ] **Step 4: Check that the main suite still ignores the rules tests**

Run: `npm test`
Expected: PASS; no `tests/rules` file runs.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json firebase.json vitest.rules.config.js vitest.config.js tests/rules GEMINI.md
git commit -m "test(rules): cover every collection's Firestore rules with the emulator"
```

---

### Task 15: Cloud Functions write the same data shape as the web app

**Audit ref:** §4.10.

**Prerequisite:** the `chore/functions-sdk-upgrade` PR has merged. Rebase on it first, because both change `functions/`.

**Files:**
- Modify: `functions/src/routes/ideas.js` (`POST /`, `PATCH /:id`)
- Modify: `functions/src/routes/categories.js` (`POST /`)
- Modify: `functions/src/lib/transform.js`
- Modify: `firebase.json` (hosting `rewrites`: `{ "source": "/api/**", "function": { "functionId": "api" } }`)
- Test: `functions/src/routes/ideas.test.js`, `functions/src/routes/categories.test.js` (new), `functions/src/lib/transform.test.js`

**Interfaces:**
- Consumes: the web app's idea shape (`src/lib/storage/domains/ideas.js:15-30`): `priority: ''` by default; `category` = the first name in `categories`; `tags` from the text.
- Consumes: the scoped id `${userId}_${encodeURIComponent(name.trim().toLowerCase())}` (`categoryDocId` in `src/lib/storage/domains/categories.js`). Copy the function into `functions/src/lib/category-id.js`; the web and functions packages do not share code.

- [ ] **Step 1: Write the failing tests**

- `POST /api/ideas` with `{ text: 'hi #a', categories: ['Work','Home'] }` writes `category: 'Work'`, `priority: ''`, `tags: ['a']`.
- `POST /api/ideas` with no `priority` writes `''`, not `0`. `transformIdea` returns `''` for a missing priority. Update the two `transform.test.js` cases that expect `0`.
- `POST /api/categories` with `{ name: 'Work' }` writes the doc `${OWNER_USER_ID}_work` with `set`, not `add`, and a second POST with the same name does not make a second doc.

- [ ] **Step 2: Run the tests to see them fail**

Run: `(cd functions && npm test)`
Expected: FAIL on the new cases.

- [ ] **Step 3: Implement, and add the hosting rewrite**

- [ ] **Step 4: Run the tests to see them pass**

Run: `(cd functions && npm test) && node -e "JSON.parse(require('fs').readFileSync('firebase.json','utf8'))"`
Expected: PASS; valid JSON.

- [ ] **Step 5: Commit**

```bash
git add functions/src firebase.json GEMINI.md
git commit -m "fix(api): write ideas and categories in the same shape as the web app"
```

Do not deploy. The functions deploy and the hosting deploy are Will's.

---

### Task 16: Wrap-up

- [ ] **Step 1: Run every suite**

Run: `npm test && (cd functions && npm test) && npm run build` and, if Task 14 ran, `npm run test:rules`
Expected: all PASS.

- [ ] **Step 2: Update the docs**

In `GEMINI.md`: mark the Phase 2 items ✅ in section 4, and record any task that was skipped and why. In `docs/superpowers/plans/2026-12-08-audit-roadmap.md`: set Phase 2 status to "Done" (or "Done except Tasks N, M").

- [ ] **Step 3: Commit**

```bash
git add GEMINI.md docs/superpowers/plans/2026-12-08-audit-roadmap.md
git commit -m "docs: record Phase 2 results"
```

- [ ] **Step 4: Rebase and PR (Will decides)**

If PR #5 has merged: `git rebase --onto main a936d9c phase-2-hygiene`, run Step 1 again, then ask Will before you push and open the PR.

## Out of scope

- Unit tests for whole page controllers. This plan moves logic out of them into tested `src/lib/` modules instead, and checks each page in demo mode with the preview tools.
- Signed-in browser checks. Only Will can sign in. List them in the PR for Will.
- Phase 3 features (each needs a design first).
