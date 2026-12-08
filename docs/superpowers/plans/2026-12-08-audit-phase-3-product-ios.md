# Audit Phase 3 — Product Upgrades, Canvas Performance & iOS App Store Readiness — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the remaining Phase 2 carryovers and residual storage fixes, connect Ideas ↔ Notes ↔ Canvas into one workflow, add a global `Cmd/Ctrl + K` Command Palette across every page, bring Canvas up to WCAG 2.2 AA keyboard accessibility and 60fps viewport-culled performance, and prepare the Capacitor 8 iOS app for App Store review (Guideline 4.8 Sign in with Apple, Guideline 5.1.1(v) Account Deletion, `PrivacyInfo.xcprivacy`, `Info.plist`, and Haptics).

**Architecture:** Every feature puts its domain logic, HTML generation, search scoring, frustum math, keyboard handling, and native Capacitor bridges into small, dependency-injected pure modules under `src/lib/` with full Vitest unit tests before wiring thin event glue in `src/js/*.js`. Dynamic `import()` boundaries keep `signin.html` and `account.html` free of `vendor-firestore` on initial load, keep `seed-data.js` out of signed-in production loads, and keep Demo Mode 100% isolated from Firestore IndexedDB.

**Tech Stack:** Vanilla JS ES2022 modules, Vite 7, Vitest 3 (`jsdom`), Firebase JS SDK v12, DOMPurify 3.4, Cloud Functions v2 (Node.js 24, Jest), `@firebase/rules-unit-testing` (Firestore emulator), Capacitor 8 (`CapApp-SPM` Swift Package Manager on iOS 15+), `@capacitor-firebase/authentication@^8.0.0`, `@capacitor/haptics@^8.0.0`.

**Spec:** `docs/superpowers/specs/2026-12-08-phase-3-product-ios-design.md`, `docs/superpowers/plans/2026-12-08-audit-roadmap.md` ("Phase 3 — Outline"), and `docs/audits/2026-12-08-codebase-audit.md` (§4.10, §4.11).

**Branch:** `phase-3-product-ios`, cut from `main` after Phase 1 (PR #5) and Phase 2 (`phase-2-hygiene`) merge (or cut from `phase-2-hygiene` if starting early and rebased onto `main` before opening the Phase 3 PR).

## Global Constraints

- Write each task **test-first** (Red → Green → Refactor): write the failing Vitest/Jest test, run it to confirm the expected failure, implement the minimal code, and re-run to confirm green.
- **One task/logical unit = one commit** in Conventional Commits style (`feat(scope):`, `fix(scope):`, `perf(scope):`, `test(scope):`, `chore(ios):`, `docs:`).
- Add one line per commit to `GEMINI.md` `## 5. Changelog`: `- 2026-12-DD — <commit subject> — audit ref: <ref>`.
- Page modules (`src/js/*.js`) obtain storage **only** from `src/lib/storage/active-storage.js` (or `src/lib/storage/persistence.js` for sign-out). `tests/lib/no-direct-storage-imports.test.js` must stay green on every commit.
- Every path that renders or stores Note HTML must sanitize via `sanitizeNoteHtml` (`src/lib/sanitize.js`). Escape raw user strings via `escapeHtml` (`src/lib/utils.js`) **before** assembling HTML tags.
- `dist/` is untracked (removed in Phase 2 Task 1); never commit `dist/`.
- Deploy `firestore.rules` **only** via `./deploy-backend.sh <BOT-Dev|prod>`. Never bypass its interactive confirmation prompt, and never deploy to `prod` without Will's explicit approval.
- Do not push, merge, or run `firebase deploy` without Will's explicit request.
- Standard verification commands: `npm test`, `(cd functions && npm test)`, `npm run build`, and (when OpenJDK is installed) `npm run test:rules`.

## Decisions that are Will's (Confirmed 2026-12-08)

All six product/config choices from Spec §8 were confirmed by Will on 2026-12-08:

| ID | Task | Decision | Confirmed Choice |
| :--- | :--- | :--- | :--- |
| **D1** | Task 3 | Original idea state after **"Promote Idea to Note"** | **Confirmed:** Keep active, set `promotedToNoteId`, show toast with `"Open Note"` action |
| **D2** | Task 5 | Canvas Note Cards editing model | **Confirmed:** Read-only rich preview on Canvas with 1-click `"Open in Notes ↗"` (and `Enter` key) |
| **D3** | Task 11 | **Sign in with Apple** button visibility on Web (`signin.html`) | **Confirmed:** Enable on **both iOS and Web** |
| **D4** | Task 8 | Physical mouse scroll wheel on Canvas | **Confirmed:** Unmodified scroll pans; `Ctrl/Cmd + Wheel` & trackpad pinch zooms (Figma/Freeform style) |
| **D5** | Task 14 | iOS home-screen icon label (`CFBundleDisplayName`) | **Confirmed:** Keep `"BOT"` (App Store title remains `"Bucket of Thoughts"`) |
| **D6** | Tasks 0.3 & 0.4 | OpenJDK & PR #6 (`chore/functions-sdk-upgrade`) | **Confirmed:** Merge branches into `main`, install OpenJDK, and execute both Tasks 0.3 & 0.4 |

## Review Focus

1. **Zero Firestore on `signin.html` and `account.html` initial load.** After Tasks 0.2, 7, and 12, verify against `dist/` that `signin.html` and `account.html` still do not statically import `vendor-firestore` (Command Palette and Account Deletion must lazy-load storage on user action).
2. **Zero Firestore IndexedDB boot in Demo Mode.** After Task 0.2, opening any page with `sessionStorage.bot_demo_mode = 'true'` must never evaluate `src/lib/storage/index.js` or start the 1000 ms `replayLegacyQueue` timer.
3. **XSS safety in Note Promotion & Command Palette.** User idea text like `<img src=x onerror=alert(1)>` must be escaped with `escapeHtml` before building `<p>`/`<li>` HTML in `buildNoteFromIdea` and before injecting `<mark>` highlight tags in `command-palette.js`.
4. **Backwards compatibility of `canvasLayouts/{userId}`.** Existing Firestore documents and `localStorage.canvas_layout_v1` objects without `noteCards` must load cleanly with `noteCards: []`, and `firestore.rules` must allow updates with or without `noteCards`.
5. **Apple App Store review blockers.** Both **Sign in with Apple** (Guideline 4.8), **In-App Account Deletion** (Guideline 5.1.1(v)), and **`PrivacyInfo.xcprivacy`** (ITMS-91053) must be complete before archiving an App Store Connect build.

---

## Task 0 — Pre-Phase-3 Carryovers & Quick Fixes

### Task 0.1: Fix `categories.getPalette()`, `renameCategory()` visibility/empty-doc bugs, and orphan Canvas cards on category rename

**Audit ref:** Post-Phase-2 audit residual #1 & #2.

**Files:**
- Modify: `src/lib/storage/domains/categories.js` (`getPalette`, `renameCategory`, `onCategoryRenamed` hook)
- Modify: `src/lib/storage/domains/canvas.js` (add `renameCategoryCard`)
- Modify: `src/lib/storage/create-storage.js` (wire `categories.onCategoryRenamed`)
- Modify: `src/lib/demo/demo-storage.js` (preserve `visible: false` on rename + wire `canvas.renameCategoryCard`)
- Test: `tests/storage/categories.test.js`, `tests/storage/canvas.test.js`, `tests/demo/demo-storage.test.js`

**Interfaces:**
- `canvas.renameCategoryCard(currentName: string, nextName: string) => Promise<boolean>` — renames matching `cards[].categoryName` (case-insensitive) or removes the old card if `nextName` already has a card on Canvas; returns `true` when layout changed and was saved.

- [ ] **Step 1: Write the failing tests**

Add to `tests/storage/categories.test.js`:
```js
it('getPalette({ force: true }) drops deleted category colors instead of resurrecting from local cache', async () => {
  await storage.categories.setColor('Work', '#ff0000');
  // Simulate remote deletion of Work setting doc on another device
  await firestoreMock.deleteDoc(firestoreMock.doc('categorySettings', `${USER_ID}_work`));
  const palette = await storage.categories.getPalette({ force: true });
  expect(palette.Work).toBeUndefined();
});

it('renameCategory preserves visible: false and does not write an empty Firestore doc when settings are default', async () => {
  await storage.categories.setVisibility('Secret', false);
  await storage.categories.renameCategory('Secret', 'Private');
  const palette = await storage.categories.getPalette();
  expect(palette.Private).toEqual({ visible: false });
  expect(palette.Secret).toBeUndefined();

  // Default category (no custom color, visible: true) writes no categorySettings doc on rename
  const writesBefore = firestoreMock.setDocCalls.length;
  await storage.categories.renameCategory('PlainA', 'PlainB');
  expect(firestoreMock.setDocCalls.length).toBe(writesBefore);
});
```

Add to `tests/storage/canvas.test.js`:
```js
it('renames a category card on canvas when categories.renameCategory runs, and deduplicates on merge', async () => {
  await storage.canvas.save({
    cards: [
      { categoryName: 'Work', x: 80, y: 120, width: 320, bodyHeight: 400 },
      { categoryName: 'Home', x: 440, y: 120, width: 320, bodyHeight: 400 },
    ],
    headers: [],
    viewport: { panX: 0, panY: 0, zoom: 1 },
  });
  await storage.categories.renameCategory('Work', 'Career');
  let loaded = await storage.canvas.load();
  expect(loaded.cards.map(c => c.categoryName)).toEqual(['Career', 'Home']);
  expect(loaded.cards[0].x).toBe(80);

  // Merging Career -> Home keeps Home and drops duplicate
  await storage.categories.renameCategory('Career', 'Home');
  loaded = await storage.canvas.load();
  expect(loaded.cards.map(c => c.categoryName)).toEqual(['Home']);
});
```

Mirror the Canvas card rename test in `tests/demo/demo-storage.test.js`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/storage/categories.test.js tests/storage/canvas.test.js tests/demo/demo-storage.test.js`
Expected: FAIL on resurrected `palette.Work`, lost `visible: false`, extra `setDoc`, and unchanged `cards[0].categoryName`.

- [ ] **Step 3: Implement**

1. In `src/lib/storage/domains/categories.js`:
   - In `getPalette()`: replace `{ ...localSettings, ...firestoreSettings }` and `{ ...localSettings, ...fresh }` with `firestoreSettings` / `fresh` directly (`fetchFromFirestore()` already persists the normalized snapshot to `categorySettingsCache` and `localStorage`).
   - In `renameCategory()`: read `preservedVisible = categorySettingsCache[current]?.visible`. Compute `finalColor = (existingNew.color || preservedColor || '').toLowerCase()` and `finalVisible = typeof existingNew.visible === 'boolean' ? existingNew.visible : (preservedVisible === false ? false : true)`. Write `newRef` to Firestore **only** when `Boolean(finalColor) || finalVisible === false`. Update `categorySettingsCache` accordingly, delete `oldRef` if `hadOldEntry`, and `await onCategoryRenamed?.(current, next)`.
   - Expose getter/setter `onCategoryRenamed` on `store`.
2. In `src/lib/storage/domains/canvas.js`: add `async function renameCategoryCard(currentName, nextName)` that loads layout, checks for a card matching `currentName.trim().toLowerCase()`, either removes it (if `nextName` already exists) or updates `card.categoryName = nextName.trim()`, calls `await save(layout)`, and returns `true` (`false` if untouched).
3. Wire `categories.onCategoryRenamed = (curr, next) => canvas.renameCategoryCard(curr, next)` in `src/lib/storage/create-storage.js` and `src/lib/demo/demo-storage.js`.

- [ ] **Step 4: Run tests to verify green**

Run: `npm test`
Expected: PASS across all test files.

- [ ] **Step 5: Commit**

```bash
git add src/lib/storage/domains/categories.js src/lib/storage/domains/canvas.js src/lib/storage/create-storage.js src/lib/demo/demo-storage.js tests/storage/categories.test.js tests/storage/canvas.test.js tests/demo/demo-storage.test.js GEMINI.md
git commit -m "fix(categories): trust remote palette deletes, keep visibility on rename, and rename canvas cards"
```

---

### Task 0.2: Dynamic storage split (`active-storage.js`), side-effect-free `storage/index.js`, and `onDomReady`

**Audit ref:** Post-Phase-2 audit residual #3.

**Files:**
- Modify: `vite.config.js` (`build.target: 'es2022'`)
- Modify: `src/lib/storage/index.js` (lazy `getDb()` + `getProdStorage()`, zero import-time side effects)
- Modify: `src/lib/storage/active-storage.js` (dynamic `await import(...)` based on `isDemo()`)
- Modify: `src/lib/app-shell.js` (export `onDomReady(fn)`)
- Modify: `src/js/index.js`, `src/js/review.js`, `src/js/notes.js`, `src/js/canvas.js`, `src/js/categories.js`, `src/js/account.js` (use `onDomReady` instead of raw `DOMContentLoaded`)
- Test: `tests/storage/active-storage.test.js`, `tests/lib/app-shell.test.js`

- [ ] **Step 1: Write the failing tests**

Update `tests/storage/active-storage.test.js`:
```js
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

const prodInitSpy = vi.fn(() => ({ kind: 'prod' }));
const demoInitSpy = vi.fn(() => ({ kind: 'demo' }));

vi.mock('../../src/lib/storage/index.js', () => ({ getProdStorage: prodInitSpy }));
vi.mock('../../src/lib/demo/demo-storage.js', () => ({ getDemoStorage: demoInitSpy }));

describe('getActiveStorage dynamic isolation', () => {
  beforeEach(() => {
    vi.resetModules();
    prodInitSpy.mockClear();
    demoInitSpy.mockClear();
  });

  it('loads only demo storage in demo mode and never initializes prod Firestore', async () => {
    sessionStorage.setItem('bot_demo_mode', 'true');
    const { getActiveStorage } = await import('../../src/lib/storage/active-storage.js');
    expect(getActiveStorage()).toEqual({ kind: 'demo' });
    expect(demoInitSpy).toHaveBeenCalledTimes(1);
    expect(prodInitSpy).not.toHaveBeenCalled();
  });

  it('loads only prod storage when not in demo mode and never initializes demo storage', async () => {
    sessionStorage.removeItem('bot_demo_mode');
    const { getActiveStorage } = await import('../../src/lib/storage/active-storage.js');
    expect(getActiveStorage()).toEqual({ kind: 'prod' });
    expect(prodInitSpy).toHaveBeenCalledTimes(1);
    expect(demoInitSpy).not.toHaveBeenCalled();
  });
});
```

Add `onDomReady` tests in `tests/lib/app-shell.test.js` covering both `readyState: 'loading'` (waits for `DOMContentLoaded`) and `readyState: 'complete'` (invokes synchronously/immediately).

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/storage/active-storage.test.js tests/lib/app-shell.test.js`
Expected: FAIL (`getProdStorage` / `onDomReady` missing; static imports load both).

- [ ] **Step 3: Implement**

1. In `src/lib/storage/index.js`: move `db = initializeFirestore(...)`, `storage = createStorage(...)`, `window.addEventListener(WRITE_FAILED_EVENT, ...)`, and `setTimeout(() => storage.replayLegacyQueue()..., 1000)` inside lazy singletons `getDb()` and `export function getProdStorage()`. Keep `resetLocalPersistence`, `waitForPendingWritesWithin`, and `waitForAllPendingWrites` calling `getDb()`.
2. In `vite.config.js`: update `target: 'es2020'` → `target: 'es2022'`.
3. In `src/lib/storage/active-storage.js`: use dynamic `await import('../demo/demo-storage.js')` vs `await import('./index.js')` to populate `activeStorage`, and re-export `resetLocalPersistence` / `waitForPendingWritesWithin` from `./persistence.js`.
4. In `src/lib/app-shell.js`: export `onDomReady(fn, doc = document)`:
   ```js
   export function onDomReady(fn, doc = document) {
     if (doc.readyState === 'loading') {
       doc.addEventListener('DOMContentLoaded', fn, { once: true });
     } else {
       fn();
     }
   }
   ```
5. Replace `document.addEventListener('DOMContentLoaded', ...)` with `onDomReady(...)` in `index.js`, `review.js`, `notes.js`, `canvas.js`, `categories.js`, and `account.js`.

- [ ] **Step 4: Verify tests and chunk isolation**

Run: `npm test && npm run build`
Expected: all tests PASS; `dist/assets/` emits separate chunks for `demo-storage-*` and `index-*` (Firestore storage), and neither `dist/signin.html` nor `dist/account.html` contains a static `<link rel="modulepreload">` for `vendor-firestore`.

- [ ] **Step 5: Commit**

```bash
git add vite.config.js src/lib/storage/index.js src/lib/storage/active-storage.js src/lib/app-shell.js src/js/index.js src/js/review.js src/js/notes.js src/js/canvas.js src/js/categories.js src/js/account.js tests/storage/active-storage.test.js tests/lib/app-shell.test.js GEMINI.md
git commit -m "perf(storage): split demo and prod storage dynamically and avoid import-time Firestore boot"
```

---

### Task 0.3: Carryover Phase 2 Task 14 — Firestore rules unit tests

**Audit ref:** P2.4 (Phase 2 Task 14 carryover).
**Prerequisite (Decision D6):** Requires Java 17+ (`java -version`). Will installs via `brew install --cask temurin` or `brew install openjdk`. If `java -version` is unavailable, mark skipped and proceed to Task 1.

**Files:**
- Modify: `package.json` (`@firebase/rules-unit-testing` devDep; `"test:rules": "firebase emulators:exec --only firestore --project demo-bot 'vitest run --config vitest.rules.config.js'"`)
- Modify: `firebase.json` (`"emulators": { "firestore": { "port": 8080 } }`)
- Create: `vitest.rules.config.js` (includes `tests/rules/**/*.test.js`)
- Modify: `vitest.config.js` (exclude `tests/rules/**` from default `npm test`)
- Create: `tests/rules/firestore.rules.test.js`

- [ ] **Step 1: Verify Java & emulator toolchain**

Run: `java -version && npm i -D @firebase/rules-unit-testing`
Expected: OpenJDK version prints; package installs cleanly.

- [ ] **Step 2: Configure `vitest.rules.config.js` and write rules test suite**

Cover owner read/write, cross-user denial, unauthenticated denial, and `userId` spoofing rejection across:
- `ideas/{ideaId}` (`text` 10,000 chars allowed, 10,001 rejected; `categories` ≤ 50; `tags` ≤ 100)
- `ideas/{ideaId}/comments/{commentId}` (parent-owner check; `text` ≤ 5,000)
- `categorySettings/{settingId}` (valid hex color `#ffca28` vs invalid `red`; non-existent scoped ID `${uid}_work` delete succeeds for owner and fails for other users)
- `canvasLayouts/{userId}` (`cards` ≤ 1,000; `headers` ≤ 100)
- `notes/{noteId}` (`title` ≤ 500; `content` ≤ 100,000; `folderId` string or `null`)
- `noteFolders/{folderId}` & `todos/{todoId}` (`slot` enum check)

- [ ] **Step 3: Run emulator rules suite & unit suite**

Run: `npm run test:rules && npm test`
Expected: `test:rules` PASSES in emulator; `npm test` PASSES without running `tests/rules/**`.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json firebase.json vitest.rules.config.js vitest.config.js tests/rules/firestore.rules.test.js GEMINI.md
git commit -m "test(rules): cover every collection's Firestore security rules in the emulator"
```

---

### Task 0.4: Carryover Phase 2 Task 15 — Cloud Functions schema parity & `/api/**` rewrite

**Audit ref:** §4.10 (Phase 2 Task 15 carryover).
**Prerequisite (Decision D6):** PR #6 (`chore/functions-sdk-upgrade`) merged and branch rebased onto it. Skip until PR #6 is merged.

**Files:**
- Create: `functions/src/lib/category-id.js` (`categoryDocId(userId, name)`)
- Modify: `functions/src/routes/ideas.js` (`POST /`, `PATCH /:id` → `priority: ''`, `category: categories[0] || ''`, `tags` derived from text)
- Modify: `functions/src/routes/categories.js` (`POST /` → idempotent `.doc(categoryDocId(userId, name)).set(..., { merge: true })`)
- Modify: `functions/src/lib/transform.js` (default `priority: ''` instead of `0`)
- Modify: `firebase.json` (add `{ "source": "/api/**", "function": { "functionId": "api" } }` to `hosting.rewrites`)
- Test: `functions/src/routes/ideas.test.js`, `functions/src/routes/categories.test.js`, `functions/src/lib/transform.test.js`

- [ ] **Step 1: Write failing Jest tests in `functions/`**

Assert `POST /api/ideas` writes `priority: ''`, `category: 'Work'`, `tags: ['a']` for `{ text: 'hi #a', categories: ['Work', 'Home'] }`, and `POST /api/categories` writes deterministic doc ID `${OWNER_USER_ID}_work`.

- [ ] **Step 2: Run `(cd functions && npm test)` to confirm FAIL**
- [ ] **Step 3: Implement route, transform, `category-id.js`, and `firebase.json` rewrite**
- [ ] **Step 4: Run `(cd functions && npm test)` and JSON validation to confirm PASS**
- [ ] **Step 5: Commit**

```bash
git add functions/src firebase.json GEMINI.md
git commit -m "fix(api): align Cloud Functions idea/category schema with web app and add /api/** rewrite"
```

---

## Track A — Ideas ↔ Notes ↔ Canvas Bridge

### Task 1: Cross-page URL deep-link helper (`src/lib/deep-links.js`) and page consumers

**Audit ref:** Roadmap P3.1 & P3.2 (shared navigation foundation for Note Promotion, Canvas Note Cards, and Command Palette).

**Files:**
- Create: `src/lib/deep-links.js`
- Modify: `src/js/index.js` (`?action=new-idea`)
- Modify: `src/js/notes.js` (`?note=<id>`, `?action=new-note`)
- Modify: `src/js/review.js` (`?idea=<id>`, `?category=<name>`, `?q=<query>`)
- Modify: `src/js/canvas.js` (`?focus=category:<name>|header:<id>|note:<id>`)
- Test: `tests/lib/deep-links.test.js`

**Interfaces:**
- `parseDeepLink(search: string) => { action: string|null, noteId: string|null, ideaId: string|null, category: string|null, query: string|null, canvasFocus: { kind: 'category'|'header'|'note', target: string }|null }`
- `consumeUrlParams(win: Window, keys: string[]) => void` — strips consumed query params via `win.history.replaceState` while preserving unrelated params/hashes.
- `buildNoteUrl(noteId)`, `buildCanvasFocusUrl(kind, target)`, `buildReviewUrl({ ideaId, category, query })`.

- [ ] **Step 1: Write failing unit tests in `tests/lib/deep-links.test.js`**

Test parsing of `?note=abc-123`, `?focus=category:System%20Design`, `?focus=header:hdr-1`, `?focus=note:n-42`, invalid `?focus=unknown:x` → `null`, URL builder encoding of special characters (`C++ / #tags`), and `consumeUrlParams` preserving unrelated query keys.

- [ ] **Step 2: Run `npx vitest run tests/lib/deep-links.test.js` to verify FAIL**
- [ ] **Step 3: Implement `src/lib/deep-links.js` and wire into `index.js`, `notes.js`, `review.js`, and `canvas.js`**

Key page rules:
- `notes.js`: after the first `pageNotes.subscribe` snapshot populates `state.notes`, if `deepLink.noteId` matches a note, set `state.activeFolderId = null`, call `selectNote(deepLink.noteId)`, and call `consumeUrlParams(window, ['note'])`. If `deepLink.action === 'new-note'`, consume `'action'` first, then call `createNote()`.
- `review.js`: apply `?q=`, `?category=`, or `?idea=` (switching `#status` to `'all'` if the target idea is archived so it is visible, scrolling the `.idea-bubble` into view, adding `.is-highlighted`, and opening in `#detailPane` on desktop).
- `canvas.js`: after `savedLayout` renders in step 7, resolve `deepLink.canvasFocus` (`category`, `header`, or `note`), call `centerOnCard` / `headerManager.navigateToHeader`, focus the element, and consume `'focus'`.

- [ ] **Step 4: Run `npm test && npm run build`**
- [ ] **Step 5: Commit**

```bash
git add src/lib/deep-links.js src/js/index.js src/js/notes.js src/js/review.js src/js/canvas.js tests/lib/deep-links.test.js GEMINI.md
git commit -m "feat(nav): add cross-page URL deep-link parser and handlers for Capture, Review, Notes, and Canvas"
```

---

### Task 2: Add `comments.getAll(ideaId)` and `ideas.setPromotedNoteId(ideaId, noteId)`

**Audit ref:** Roadmap P3.1.

**Files:**
- Modify: `src/lib/storage/domains/comments.js` (add `getAll(ideaId)`)
- Modify: `src/lib/storage/domains/ideas.js` (normalize `promotedToNoteId`, add `setPromotedNoteId`)
- Modify: `src/lib/demo/demo-storage.js` (add `comments.getAll` and `ideas.setPromotedNoteId`)
- Modify: `firestore.rules` (bound optional `promotedToNoteId` ≤ 128 chars on `ideas` update)
- Test: `tests/storage/comments.test.js`, `tests/storage/ideas.test.js`, `tests/demo/demo-storage.test.js`, `tests/rules/firestore.rules.test.js` (if Task 0.3 enabled)

- [ ] **Step 1: Write failing tests**

1. `tests/storage/comments.test.js`: `comments.getAll('idea-1')` queries `ideas/idea-1/comments` ordered by `createdAt asc`, converts `Timestamp` to ms, populates `comments_v1_cache`, and falls back to `getCached('idea-1')` when `getDocs` rejects (offline/error).
2. `tests/storage/ideas.test.js` & `tests/demo/demo-storage.test.js`: `ideas.setPromotedNoteId('idea-1', 'note-99')` updates cache and writes `{ promotedToNoteId: 'note-99' }`.

- [ ] **Step 2: Run `npx vitest run tests/storage/comments.test.js tests/storage/ideas.test.js tests/demo/demo-storage.test.js` to confirm FAIL**
- [ ] **Step 3: Implement in `comments.js`, `ideas.js`, `demo-storage.js`, and `firestore.rules`**
- [ ] **Step 4: Run `npm test` (and `npm run test:rules` if available) to confirm PASS**
- [ ] **Step 5: Commit**

```bash
git add src/lib/storage/domains/comments.js src/lib/storage/domains/ideas.js src/lib/demo/demo-storage.js firestore.rules tests/storage/comments.test.js tests/storage/ideas.test.js tests/demo/demo-storage.test.js GEMINI.md
git commit -m "feat(storage): add comments.getAll and ideas.setPromotedNoteId for note promotion"
```

---

### Task 3: Promote Idea to Note (`src/lib/idea-promotion.js`) & Idea Bubble action

**Audit ref:** Roadmap P3.1 (Decision D1).

**Files:**
- Create: `src/lib/idea-promotion.js`
- Modify: `src/lib/idea-bubble.js` (add `.idea-promote` button to `renderIdeaBubble`)
- Modify: `src/js/index.js`, `src/js/review.js`, `src/js/canvas-cards.js`, `src/js/comments.js` (wire delegated promote click via shared `handlePromoteClick`)
- Modify: `src/styles/style.v1.css` (style `.idea-promote` and `.idea-promote.is-active`)
- Test: `tests/lib/idea-promotion.test.js`, `tests/lib/idea-bubble.test.js`

**Interfaces:**
- `buildNoteFromIdea(idea, comments = [], { now?: number } = {}) => { title: string, content: string }`
- `promoteIdeaToNote({ idea, storage, archiveIdea = false, folderId = null }) => Promise<{ note: object, alreadyExisted: boolean }>`

- [ ] **Step 1: Write failing tests in `tests/lib/idea-promotion.test.js` and `tests/lib/idea-bubble.test.js`**

```js
it('escapes HTML in idea text and comments while formatting paragraphs and chronological comments', () => {
  const idea = {
    id: 'i1',
    text: 'Ship Phase 3 <script>alert(1)</script>\n\nInclude iOS Sign in with Apple #ios',
    categories: ['Product'],
    createdAt: Date.UTC(2026, 11, 8, 12, 0),
  };
  const comments = [
    { id: 'c2', text: 'Second point', createdAt: 2000 },
    { id: 'c1', text: 'First <b>point</b>', createdAt: 1000 },
  ];
  const { title, content } = buildNoteFromIdea(idea, comments);
  expect(title).toBe('Ship Phase 3 <script>alert(1)</script>');
  expect(content).not.toContain('<script>');
  expect(content).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  expect(content.indexOf('First')).toBeLessThan(content.indexOf('Second'));
});

it('creates a note via pageNotes.save, sets promotedToNoteId, and reuses existing note if still present', async () => {
  const demo = getDemoStorage();
  const idea = (await demo.ideas.getAll())[0];
  const first = await promoteIdeaToNote({ idea, storage: demo });
  expect(first.alreadyExisted).toBe(false);
  const updatedIdea = demo.ideas.getCached().find(i => i.id === idea.id);
  expect(updatedIdea.promotedToNoteId).toBe(first.note.id);

  const second = await promoteIdeaToNote({ idea: updatedIdea, storage: demo });
  expect(second.alreadyExisted).toBe(true);
  expect(second.note.id).toBe(first.note.id);
});
```

Also assert in `tests/lib/idea-bubble.test.js` that `renderIdeaBubble` renders `.idea-promote[data-promote-id]` and adds `.is-active` + `"Open promoted note"` label when `idea.promotedToNoteId` is truthy.

- [ ] **Step 2: Run `npx vitest run tests/lib/idea-promotion.test.js tests/lib/idea-bubble.test.js` to confirm FAIL**
- [ ] **Step 3: Implement `src/lib/idea-promotion.js`, update `renderIdeaBubble`, and wire click delegation**

Include `attachPromoteAction(container, { findIdea, storage, navigate })` in `src/lib/idea-promotion.js` so `index.js`, `review.js`, `canvas-cards.js`, and desktop `#detailPane` / `#canvasThreadPanel` share one 20-line handler that disables the button while promoting and triggers `showToast('Promoted to Note', { timeout: 5000, action: { label: 'Open Note', onClick: ... } })`.

- [ ] **Step 4: Run `npm test && npm run build` to confirm PASS**
- [ ] **Step 5: Commit**

```bash
git add src/lib/idea-promotion.js src/lib/idea-bubble.js src/js/index.js src/js/review.js src/js/canvas-cards.js src/js/comments.js src/styles/style.v1.css tests/lib/idea-promotion.test.js tests/lib/idea-bubble.test.js GEMINI.md
git commit -m "feat(notes): promote ideas and their thread comments into rich notes"
```

---

### Task 4: Extend `canvasLayouts` schema & `firestore.rules` with `noteCards`

**Audit ref:** Roadmap P3.1.

**Files:**
- Modify: `src/lib/storage/domains/canvas.js` (`DEFAULT_CANVAS_LAYOUT`, `normalizeCanvasLayout`, `pinNoteCard`, `removeNoteCard`)
- Modify: `src/lib/demo/demo-storage.js` (`createDemoCanvas` normalization + `pinNoteCard` / `removeNoteCard`)
- Modify: `src/lib/demo/seed-data.js` (seed 1 pinned note in `SEED_CANVAS_LAYOUT.noteCards`)
- Modify: `firestore.rules` (`validArrayLength(request.resource.data.get('noteCards', []), 500)`)
- Test: `tests/storage/canvas.test.js`, `tests/demo/demo-storage.test.js`, `tests/rules/firestore.rules.test.js`

**Interfaces:**
- `canvas.pinNote(noteId: string, coords?: { x?: number, y?: number, width?: number, bodyHeight?: number }) => Promise<{ added: boolean, card: object }>`
- `canvas.unpinNote(noteId: string) => Promise<boolean>`

- [ ] **Step 1: Write failing tests**

Test in `tests/storage/canvas.test.js`:
- Legacy layout documents without `noteCards` normalize to `noteCards: []`.
- `noteCards` entries trim `noteId`, coerce `x/y/width/bodyHeight` to numbers, drop blank `noteId`s, and deduplicate repeated `noteId`s.
- `canvas.pinNote('note-1')` places the note at a grid-snapped offset near the current viewport center without duplicating if `'note-1'` is already pinned.

- [ ] **Step 2: Run `npx vitest run tests/storage/canvas.test.js tests/demo/demo-storage.test.js` to confirm FAIL**
- [ ] **Step 3: Implement in `canvas.js`, `demo-storage.js`, `seed-data.js`, and `firestore.rules`**
- [ ] **Step 4: Run `npm test` (and `npm run test:rules` if available) to confirm PASS**
- [ ] **Step 5: Commit**

```bash
git add src/lib/storage/domains/canvas.js src/lib/demo/demo-storage.js src/lib/demo/seed-data.js firestore.rules tests/storage/canvas.test.js tests/demo/demo-storage.test.js GEMINI.md
git commit -m "feat(canvas): support noteCards in canvasLayouts storage, demo seed, and Firestore rules"
```

---

### Task 5: Pin Note to Canvas UI (`src/js/canvas-notes.js`, `canvas.html`, `notes.html`)

**Audit ref:** Roadmap P3.1 (Decision D2).

**Files:**
- Create: `src/js/canvas-notes.js` (`createNoteCardManager`)
- Modify: `canvas.html` (add `#addNoteBtn` in `.canvas-add-overlay` and `#canvasNoteMenu` dropdown)
- Modify: `src/js/canvas.js` (subscribe to `pageNotes`, mount `noteCardManager`, handle `layout.noteCards`, include `noteCards` in empty-state check and group drag)
- Modify: `src/js/canvas-selection.js` (include `.canvas-note-card` in marquee hit-testing)
- Modify: `notes.html` & `src/js/notes.js` (add `#pinNoteToCanvasBtn` in `.notes-editor-actions`)
- Modify: `src/styles/canvas.css` (`.canvas-note-card` styling, rich HTML preview typography, deleted-note fallback state)
- Test: `tests/canvas/canvas-notes.test.js`

- [ ] **Step 1: Write failing unit tests in `tests/canvas/canvas-notes.test.js`**

Test `createNoteCardManager(surfaceEl, engine, callbacks)` in `jsdom`:
- Renders `.canvas-note-card[data-note-id="n1"]` with sanitized HTML (`<script>` stripped via `sanitizeNoteHtml`), title, `"Open in Notes"` link (`/notes.html?note=n1`), and remove button.
- Renders graceful `"Note was deleted"` state when `noteId` is missing from `notesMap` without throwing.
- Updates card DOM when `updateAllNotes(notes)` receives edited note content, and skips untouched cards via fingerprint check.
- Clicking `.canvas-note-card__remove` removes the element and fires `onNoteCardRemoved('n1')`.

- [ ] **Step 2: Run `npx vitest run tests/canvas/canvas-notes.test.js` to confirm FAIL**
- [ ] **Step 3: Implement `src/js/canvas-notes.js` and wire into `canvas.html`, `canvas.js`, `canvas-selection.js`, `notes.html`, and `notes.js`**
- [ ] **Step 4: Run `npm test && npm run build` to confirm PASS**
- [ ] **Step 5: Commit**

```bash
git add src/js/canvas-notes.js canvas.html src/js/canvas.js src/js/canvas-selection.js notes.html src/js/notes.js src/styles/canvas.css tests/canvas/canvas-notes.test.js GEMINI.md
git commit -m "feat(canvas): pin rich notes onto the spatial canvas and click through to edit"
```

---

## Track B — Global Command Palette (`Cmd/Ctrl + K`)

### Task 6: Pure fuzzy search & workspace command index (`src/lib/command-search.js`)

**Audit ref:** Roadmap P3.2.

**Files:**
- Create: `src/lib/command-search.js`
- Test: `tests/lib/command-search.test.js`

**Interfaces:**
- `scoreMatch(query: string, candidate: string) => { score: number, ranges: Array<[number, number]> } | null`
- `highlightMatches(text: string, ranges: Array<[number, number]>) => string` — escapes every slice via `escapeHtml` and wraps matched slices in `<mark>`.
- `searchWorkspace(query: string, context: { ideas: object[], notes: object[], categories: string[], canvasLayout: object, currentPage: string }) => Array<CommandResult>`

- [ ] **Step 1: Write failing tests in `tests/lib/command-search.test.js`**

Test:
1. Empty query returns Quick Actions (`New Idea`, `New Note`, `Toggle Theme`, page navigation excluding `currentPage`) plus top recent Notes / pinned Ideas.
2. Exact prefix > word-boundary prefix > substring > fuzzy subsequence ranking (`"sys"` ranks `"System Design"` above `"My ecosystem note"`).
3. Searches across Note titles + `htmlToText(note.content)`, Idea text + `#tags` + categories (active ranked above archived), Category names, and Canvas `headers` + `cards` + `noteCards`.
4. `highlightMatches('<img onerror=alert(1)>', [[1, 4]])` produces escaped HTML `&lt;<mark>img</mark> onerror=alert(1)&gt;` with zero unescaped raw tags.

- [ ] **Step 2: Run `npx vitest run tests/lib/command-search.test.js` to confirm FAIL**
- [ ] **Step 3: Implement `src/lib/command-search.js`**
- [ ] **Step 4: Run `npx vitest run tests/lib/command-search.test.js` to confirm PASS**
- [ ] **Step 5: Commit**

```bash
git add src/lib/command-search.js tests/lib/command-search.test.js GEMINI.md
git commit -m "feat(search): add fuzzy workspace search and XSS-safe match highlighter for command palette"
```

---

### Task 7: Command Palette modal (`src/lib/command-palette.js`) & lazy shell mount (`src/lib/app-shell.js`)

**Audit ref:** Roadmap P3.2.

**Files:**
- Create: `src/lib/command-palette-trigger.js` (tiny ~1 kB `Cmd/Ctrl+K` listener + sidebar/mobile search button injector; dynamically imports `./command-palette.js` on first open)
- Create: `src/lib/command-palette.js` (ARIA combobox/listbox dialog, keyboard navigation, focus trap & restoration, live workspace queries via `getActiveStorage()`)
- Create: `src/styles/command-palette.css` (imported by `main.css` or `command-palette.js`)
- Modify: `src/lib/app-shell.js` (call `initCommandPaletteTrigger({ page, window: deps.window })` after auth/demo guard passes)
- Test: `tests/lib/command-palette.test.js`, `tests/lib/app-shell.test.js`

- [ ] **Step 1: Write failing tests in `tests/lib/command-palette.test.js`**

Test in `jsdom`:
- Pressing `Ctrl+K` / `Meta+K` opens `[role="dialog"]` and focuses `[role="combobox"]`.
- `ArrowDown` / `ArrowUp` updates `aria-activedescendant` and `.is-selected` across `[role="option"]` items (wrapping around).
- `Enter` runs the selected action (`Toggle Theme` flips theme in-place; navigation result calls `navigate(url)`).
- `Escape` closes the dialog and restores `.focus()` to the button that was focused before `Ctrl+K`.
- Bundle invariant test: inspect `npm run build` output or module graph to verify `command-palette-trigger.js` has **no** static import of `active-storage.js` or `storage/index.js`.

- [ ] **Step 2: Run `npx vitest run tests/lib/command-palette.test.js tests/lib/app-shell.test.js` to confirm FAIL**
- [ ] **Step 3: Implement `command-palette-trigger.js`, `command-palette.js`, `command-palette.css`, and wire into `app-shell.js`**

Ensure mobile trigger placement works cleanly on all 6 pages:
- Desktop sidebar: injects compact `"Search… ⌘K"` button below `.sidebar-header` in `.desktop-sidebar`.
- Mobile: injects `#commandPaletteMobileBtn` (search icon, `44×44px` hit target) into `.top-bar__controls` (`index.html`, `review.html`, `categories.html`, `account.html`; creates `.top-bar__controls` inside `.top-bar` on `review.html` if absent), into `.notes-folders-panel__header` & `.notes-list-panel__header` on `notes.html`, and into `#canvasToolbar` on `canvas.html`.

- [ ] **Step 4: Run `npm test && npm run build` and verify `account.html` chunk list**

Run: `npm test && npm run build && ! grep -q "vendor-firestore" dist/account.html dist/signin.html`
Expected: PASS; `dist/account.html` and `dist/signin.html` still have zero static `vendor-firestore` references.

- [ ] **Step 5: Commit**

```bash
git add src/lib/command-palette-trigger.js src/lib/command-palette.js src/styles/command-palette.css src/styles/main.css src/lib/app-shell.js tests/lib/command-palette.test.js tests/lib/app-shell.test.js GEMINI.md
git commit -m "feat(shell): mount global Cmd/Ctrl+K command palette and mobile search trigger across all pages"
```

---

## Track C — Canvas Accessibility & Performance

### Task 8: Trackpad pan-vs-pinch-zoom (`ctrlKey` wheel) polish (`src/lib/canvas-wheel.js` + `canvas-engine.js`)

**Audit ref:** Roadmap P3.4 (Decision D4).

**Files:**
- Create: `src/lib/canvas-wheel.js` (`classifyWheelEvent`, `computeWheelZoom`)
- Modify: `src/js/canvas-engine.js` (replace `onWheel` with `classifyWheelEvent`, add Safari `gesturestart`/`gesturechange` prevention)
- Test: `tests/canvas/canvas-wheel.test.js`

- [ ] **Step 1: Write failing tests in `tests/canvas/canvas-wheel.test.js`**

Test:
1. `ctrlKey: true, deltaY: -12` (macOS trackpad pinch-out) returns `{ action: 'zoom', nextZoom > zoom }` **even when `target` is inside `.canvas-card`**.
2. `ctrlKey: false, metaKey: false, deltaX: 20, deltaY: 35` on empty canvas returns `{ action: 'pan', dx: -20, dy: -35 }`.
3. `ctrlKey: false` inside `.canvas-card__body` whose `scrollHeight > clientHeight` and has room to scroll in `deltaY`'s direction returns `{ action: 'native-scroll' }` (does not pan or zoom canvas).
4. Zoom clamps cleanly to `[0.25, 3.0]` and anchors cursor coordinates `(clientX, clientY)`.

- [ ] **Step 2: Run `npx vitest run tests/canvas/canvas-wheel.test.js` to confirm FAIL**
- [ ] **Step 3: Implement `src/lib/canvas-wheel.js` and update `src/js/canvas-engine.js`**
- [ ] **Step 4: Run `npm test` to confirm PASS**
- [ ] **Step 5: Commit**

```bash
git add src/lib/canvas-wheel.js src/js/canvas-engine.js tests/canvas/canvas-wheel.test.js GEMINI.md
git commit -m "fix(canvas): pan on two-finger trackpad scroll and zoom smoothly on trackpad pinch or Ctrl/Cmd+wheel"
```

---

### Task 9: WCAG 2.2 AA Canvas keyboard navigation, movement, resize, zoom, and `aria-live` announcements

**Audit ref:** Roadmap P3.4.

**Files:**
- Create: `src/lib/canvas-keyboard.js` (`createCanvasKeyboardController`)
- Modify: `canvas.html` (add `tabindex="0"` on `#canvasViewport` and `<div id="canvasLiveAnnouncer" class="visually-hidden" role="status" aria-live="polite" aria-atomic="true"></div>`)
- Modify: `src/js/canvas.js`, `src/js/canvas-cards.js`, `src/js/canvas-headers.js`, `src/js/canvas-notes.js` (expose programmatic `moveItem`, `resizeItem`, `removeItem`, `enterEditMode` hooks and auto-pan when keyboard focus lands off-screen)
- Modify: `src/styles/canvas.css` (high-contrast `:focus-visible` ring on `#canvasViewport`, `.canvas-card`, `.canvas-note-card`, `.canvas-header`)
- Test: `tests/canvas/canvas-keyboard.test.js`

- [ ] **Step 1: Write failing tests in `tests/canvas/canvas-keyboard.test.js`**

Test in `jsdom`:
- Focusing a `.canvas-card` at `(80, 120)` and pressing `ArrowRight` moves it to `(120, 120)` (`+40px`), calls `onCardMoved`, and sets `#canvasLiveAnnouncer.textContent` to `"Work category moved to X 120, Y 120"`.
- `Shift + ArrowDown` moves by `+200px` (`5 × 40px`).
- Multi-selected items in `selectionMgr` all move together on `ArrowKeys` and fire `onGroupMoved`.
- `Alt + ArrowRight` / `Alt + ArrowDown` resizes a focused card within `[240..600]` × `[120..800]` and announces new dimensions.
- `Delete` / `Backspace` on a focused card shell removes it from canvas and moves focus safely; pressing `Backspace` inside an `<input>`, `<textarea>`, or `[contenteditable="true"]` is **ignored** by the canvas shortcut handler.
- `+` / `=` zooms in, `-` zooms out, `0` resets zoom when outside editable inputs (and ignores `Cmd/Ctrl + +/-/0` so browser zoom continues working).
- Focusing an off-screen item triggers `engine.animateTo(...)` to bring it within the viewport.

- [ ] **Step 2: Run `npx vitest run tests/canvas/canvas-keyboard.test.js` to confirm FAIL**
- [ ] **Step 3: Implement `src/lib/canvas-keyboard.js` and wire into Canvas modules**
- [ ] **Step 4: Run `npm test && npm run build` to confirm PASS**
- [ ] **Step 5: Commit**

```bash
git add src/lib/canvas-keyboard.js canvas.html src/js/canvas.js src/js/canvas-cards.js src/js/canvas-headers.js src/js/canvas-notes.js src/styles/canvas.css tests/canvas/canvas-keyboard.test.js GEMINI.md
git commit -m "feat(canvas): add WCAG 2.2 AA keyboard movement, resize, zoom shortcuts, auto-pan, and live announcements"
```

---

### Task 10: Spatial viewport culling (`src/lib/canvas-culling.js`) for 100–300+ item boards

**Audit ref:** Roadmap P3.4.

**Files:**
- Create: `src/lib/canvas-culling.js` (`computeSurfaceFrustum`, `isRectInFrustum`, `createViewportCuller`)
- Modify: `src/js/canvas-cards.js` & `src/js/canvas-notes.js` (support `dehydrateCard(el)` / `hydrateCard(el)` preserving outer focusable shell + locked dimensions while detaching inner body DOM and swipe listeners)
- Modify: `src/js/canvas.js` (schedule `culler.update()` via `requestAnimationFrame` on `onViewportChange`, layout load, and window resize)
- Test: `tests/canvas/canvas-culling.test.js`

- [ ] **Step 1: Write failing tests in `tests/canvas/canvas-culling.test.js`**

Test:
1. `computeSurfaceFrustum({ panX: -400, panY: -200, zoom: 0.5 }, { width: 1000, height: 800 }, 320)` computes exact surface-space `{ minX, maxX, minY, maxY }` accounting for zoom and overscan.
2. Below `threshold` (default `40` items), `culler.update()` leaves every card hydrated.
3. With `150` cards (`threshold: 40`), off-screen cards outside the `320px` overscan frustum get `data-culled="true"` and detach `.canvas-card__ideas` children while preserving `.canvas-card[tabindex="0"]` and locked `minHeight`; panning toward them rehydrates their inner ideas cleanly.
4. Cards that are `.is-focused`, `.is-selected`, `.is-dragging`, `.is-resizing`, or contain `.inline-edit` are **never** dehydrated even when panned off-screen.

- [ ] **Step 2: Run `npx vitest run tests/canvas/canvas-culling.test.js` to confirm FAIL**
- [ ] **Step 3: Implement `src/lib/canvas-culling.js` and wire dehydration/hydration into `canvas-cards.js`, `canvas-notes.js`, and `canvas.js`**
- [ ] **Step 4: Run `npm test && npm run build` to confirm PASS**
- [ ] **Step 5: Commit**

```bash
git add src/lib/canvas-culling.js src/js/canvas-cards.js src/js/canvas-notes.js src/js/canvas.js tests/canvas/canvas-culling.test.js GEMINI.md
git commit -m "perf(canvas): cull off-screen card bodies outside the viewport frustum for 60fps large boards"
```

---

## Track D — iOS App Store Readiness (Capacitor 8 + SwiftPM)

### Task 11: Native + Web Google & Apple Authentication (`@capacitor-firebase/authentication`)

**Audit ref:** §4.11, Roadmap P3.3, App Store Review Guideline 4.8 (Decision D3).

**Files:**
- Modify: `package.json` (add `@capacitor-firebase/authentication@^8.0.0`)
- Create: `src/lib/native-auth.js` (platform-aware credential bridge for Google & Sign in with Apple with injected deps for unit testing)
- Modify: `src/lib/auth.js` (`initializeAuth` with `indexedDBLocalPersistence` on native Capacitor; delegate `signInWithGoogle`, `signInWithApple`, and `signOutUser` through `native-auth.js`; remove broken `signInWithRedirect` Capacitor branch)
- Modify: `signin.html`, `src/js/signin.js`, `src/styles/signin.css` (add HIG-compliant `#appleSignInBtn` `"Continue with Apple"` with equal visual prominence to `#googleSignInBtn`, update subtitle copy, wire error handling including user-cancel quiet dismissal)
- Test: `tests/lib/native-auth.test.js`

- [ ] **Step 1: Install plugin and write failing tests in `tests/lib/native-auth.test.js`**

Run: `npm install @capacitor-firebase/authentication@^8.0.0`

Write unit tests in `tests/lib/native-auth.test.js` (mocking `@capacitor-firebase/authentication` and `firebase/auth`):
- On native (`isNative: true`), `signInWithGoogle()` calls `FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true })`, builds `GoogleAuthProvider.credential(idToken, accessToken)`, and passes it to `signInWithCredential`.
- On native (`isNative: true`), `signInWithApple()` calls `FirebaseAuthentication.signInWithApple({ skipNativeAuth: true })`, builds `OAuthProvider('apple.com').credential({ idToken, rawNonce })`, signs in with `signInWithCredential`, and **persists Apple's first-time `displayName`** via `updateProfile` when `firebaseUser.displayName` is empty.
- On web (`isNative: false`), `signInWithGoogle()` and `signInWithApple()` use `signInWithPopup` without importing `@capacitor-firebase/authentication` at page load.
- `signOutUser()` signs out of Firebase JS Auth and also calls `FirebaseAuthentication.signOut()` on native.

- [ ] **Step 2: Run `npx vitest run tests/lib/native-auth.test.js` to confirm FAIL**
- [ ] **Step 3: Implement `src/lib/native-auth.js`, update `src/lib/auth.js`, and add Sign in with Apple to `signin.html` + `src/js/signin.js`**
- [ ] **Step 4: Run `npm test && npm run build` and verify `signin.html` bundle size**

Run: `npm test && npm run build && ! grep -q "vendor-firestore" dist/signin.html`
Expected: PASS; `signin.html` still loads zero Firestore JS.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json src/lib/native-auth.js src/lib/auth.js signin.html src/js/signin.js src/styles/signin.css tests/lib/native-auth.test.js GEMINI.md
git commit -m "feat(auth): add native iOS and web Sign in with Apple and Google Sign-In via Capacitor Firebase Auth"
```

---

### Task 12: In-App Account & Data Deletion (App Store Guideline 5.1.1(v))

**Audit ref:** §4.11, App Store Review Guideline 5.1.1(v).

**Files:**
- Create: `src/lib/account-deletion.js` (`deleteAccountAndData`)
- Modify: `src/lib/auth.js` (export `reauthenticateCurrentUser()` and `deleteCurrentAuthUser()`)
- Modify: `account.html`, `src/js/account.js`, `src/styles/account.css` (add `"Delete Account"` danger card & confirmation flow; lazy-load `account-deletion.js` + storage only when the user clicks Delete Account so `account.html` stays zero-Firestore on initial load!)
- Test: `tests/lib/account-deletion.test.js`

- [ ] **Step 1: Write failing tests in `tests/lib/account-deletion.test.js`**

Test:
1. Deletes all user documents across `ideas` (including each idea's `comments` subcollection), `notes`, `noteFolders`, `categorySettings`, `todos`, and `canvasLayouts/{uid}`, then deletes the Firebase Auth user and clears local storage + IndexedDB persistence.
2. When `deleteAuthUser` rejects with `{ code: 'auth/requires-recent-login' }` on first attempt, calls `reauthenticate()` before wiping data (or retries `deleteAuthUser` after re-auth) so a user is never left with half-deleted data or stuck signed in.

- [ ] **Step 2: Run `npx vitest run tests/lib/account-deletion.test.js` to confirm FAIL**
- [ ] **Step 3: Implement `src/lib/account-deletion.js` and wire lazy import into `account.html` + `src/js/account.js`**
- [ ] **Step 4: Run `npm test && npm run build` and verify `dist/account.html` has no static `vendor-firestore` preload**
- [ ] **Step 5: Commit**

```bash
git add src/lib/account-deletion.js src/lib/auth.js account.html src/js/account.js src/styles/account.css tests/lib/account-deletion.test.js GEMINI.md
git commit -m "feat(account): add in-app account and Firestore data deletion for App Store Guideline 5.1.1(v)"
```

---

### Task 13: Native Haptics wrapper (`@capacitor/haptics`) across swipe, pin, and Canvas snap

**Audit ref:** §4.11, Roadmap P3.3.

**Files:**
- Modify: `package.json` (add `@capacitor/haptics@^8.0.0`)
- Create: `src/lib/haptics.js` (`hapticImpact`, `hapticSelection`, `hapticNotification`)
- Modify: `src/js/idea-bubble.js` (haptic tick when crossing swipe-to-archive threshold + medium impact on archive commit)
- Modify: `src/js/index.js`, `src/js/review.js`, `src/js/canvas-cards.js` (light impact on pin toggle and priority cycle)
- Modify: `src/js/canvas-cards.js`, `src/js/canvas-headers.js`, `src/js/canvas-notes.js` (light impact on grid-snap drop; replace `navigator.vibrate(10)` in long-press selection with `hapticSelection()`)
- Test: `tests/lib/haptics.test.js`

- [ ] **Step 1: Install `@capacitor/haptics` and write failing tests in `tests/lib/haptics.test.js`**

Run: `npm install @capacitor/haptics@^8.0.0`

Test:
- When `isNativePlatform()` is `false` (web/jsdom), `hapticImpact`, `hapticSelection`, and `hapticNotification` resolve quietly without loading or calling native plugin methods.
- When `isNativePlatform()` is `true`, calls `Haptics.impact({ style: ImpactStyle.Light })`, `Haptics.selectionChanged()`, and `Haptics.notification(...)`, swallowing any hardware/simulator rejection so UI handlers never fail due to haptics.

- [ ] **Step 2: Run `npx vitest run tests/lib/haptics.test.js` to confirm FAIL**
- [ ] **Step 3: Implement `src/lib/haptics.js` and wire tactile triggers**
- [ ] **Step 4: Run `npm test && npm run build` to confirm PASS**
- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json src/lib/haptics.js src/js/idea-bubble.js src/js/index.js src/js/review.js src/js/canvas-cards.js src/js/canvas-headers.js src/js/canvas-notes.js tests/lib/haptics.test.js GEMINI.md
git commit -m "feat(ios): add Capacitor haptics feedback for swipe-to-archive, pin toggles, and canvas grid snap"
```

---

### Task 14: iOS config (`capacitor.config.json`, `Info.plist`, `App.entitlements`, `PrivacyInfo.xcprivacy`), `cap sync`, and safe-area polish

**Audit ref:** §4.11, Roadmap P3.3 (Decision D5).

**Files:**
- Modify: `capacitor.config.json` (remove `"limitsNavigationsToAppBoundDomains": true`, change `"contentInset": "always"` → `"automatic"`, add `plugins.FirebaseAuthentication`)
- Modify: `ios/App/App/Info.plist` (add `CFBundleURLTypes` for `com.bot.bucketofthoughts` + `REVERSED_CLIENT_ID` slot, add `ITSAppUsesNonExemptEncryption = false`)
- Create: `ios/App/App/App.entitlements` (`com.apple.developer.applesignin` = `["Default"]`)
- Create: `ios/App/App/PrivacyInfo.xcprivacy` (Required Reason APIs `CA92.1`, `C617.1`, `E174.1`, `35F9.1` + non-tracking collected data disclosures)
- Modify: `ios/App/App.xcodeproj/project.pbxproj` (reference `App/App.entitlements` via `CODE_SIGN_ENTITLEMENTS` and include `PrivacyInfo.xcprivacy` in Resources build phase)
- Modify: `src/styles/main.css` / `src/styles/notes.css` / `src/styles/canvas.css` (verify 6-tab mobile bottom nav `env(safe-area-inset-bottom)` padding and `>= 44px` tap targets on 375px viewports)
- Create: `tests/ios/ios-config.test.js` (automated static validation of `capacitor.config.json`, `Info.plist`, `App.entitlements`, and `PrivacyInfo.xcprivacy` XML plists!)

- [ ] **Step 1: Write failing static validation tests in `tests/ios/ios-config.test.js`**

Write a fast Vitest node/xml test asserting:
- `capacitor.config.json` does **not** set `ios.limitsNavigationsToAppBoundDomains: true`, sets `ios.contentInset` to `'automatic'`, and configures `plugins.FirebaseAuthentication.skipNativeAuth === true` with `'apple.com'` and `'google.com'`.
- `ios/App/App/Info.plist` parses cleanly via `plutil -lint` (on macOS), contains `CFBundleURLTypes`, and sets `ITSAppUsesNonExemptEncryption` to `false`.
- `ios/App/App/App.entitlements` passes `plutil -lint` and declares `com.apple.developer.applesignin`.
- `ios/App/App/PrivacyInfo.xcprivacy` passes `plutil -lint` and declares `NSPrivacyTracking` = `false` plus `NSPrivacyAccessedAPICategoryUserDefaults` (`CA92.1`) and `NSPrivacyAccessedAPICategoryFileTimestamp` (`C617.1`).

- [ ] **Step 2: Run `npx vitest run tests/ios/ios-config.test.js` to confirm FAIL**
- [ ] **Step 3: Update `capacitor.config.json`, `Info.plist`, `App.entitlements`, `PrivacyInfo.xcprivacy`, CSS safe areas, and run `npm run cap:sync`**

Run: `npm run cap:sync && plutil -lint ios/App/App/Info.plist ios/App/App/App.entitlements ios/App/App/PrivacyInfo.xcprivacy`
Expected: `cap sync ios` updates `ios/App/CapApp-SPM/Package.swift` with `@capacitor-firebase/authentication` and `@capacitor/haptics`; `plutil -lint` reports `OK` for all three plist files.

- [ ] **Step 4: Run `npm test && npm run build` to confirm PASS**
- [ ] **Step 5: Commit**

```bash
git add capacitor.config.json ios/ src/styles/ tests/ios/ios-config.test.js GEMINI.md
git commit -m "chore(ios): configure Capacitor 8 SPM plugins, Info.plist URL schemes, Apple Sign-In entitlement, and PrivacyInfo.xcprivacy"
```

---

## Task 15: Full Verification, Backend Rules Gate & Manual iOS Release Checklist

- [ ] **Step 1: Run every automated test suite and production build**

Run:
```bash
npm test && (cd functions && npm test) && npm run build
```
And if OpenJDK is installed:
```bash
npm run test:rules
```
Expected: 100% PASS across Vitest, Jest, Rules Emulator, and Vite build + `stamp-sw.mjs`.

- [ ] **Step 2: Verify bundle invariants on `dist/`**

Run:
```bash
! grep -q "vendor-firestore" dist/signin.html dist/account.html && echo "Bundle split OK"
```
Expected: `Bundle split OK`.

- [ ] **Step 3: Update project documentation**

- Update `GEMINI.md` (`## 2. Current Stack`, `## 4. Working Tree State`, `## 5. Changelog`) marking Phase 3 tracks complete and recording any gated carryover tasks.
- Update `docs/superpowers/plans/2026-12-08-audit-roadmap.md` Phase 3 row to **Done** (with link to this plan and spec).

- [ ] **Step 4: Commit documentation wrap-up**

```bash
git add GEMINI.md docs/superpowers/plans/2026-12-08-audit-roadmap.md
git commit -m "docs: record Phase 3 completion and iOS App Store release checklist"
```

- [ ] **Step 5: Handoff to Will — Manual Console & Xcode Steps**

Present this checklist to Will (do **not** run deploys without his explicit instruction):
1. **Firestore Rules Deploy (Track A `noteCards` + `promotedToNoteId`):**
   - Run `./deploy-backend.sh BOT-Dev` first and test Note Promotion + Pin Note to Canvas on `localhost:5173`.
   - With Will's explicit approval, run `./deploy-backend.sh prod`.
2. **Apple Developer Portal (`developer.apple.com`):**
   - Under *Certificates, Identifiers & Profiles → Identifiers → `com.bot.bucketofthoughts`*, enable **Sign in with Apple** capability.
   - *(If Decision D3 = Web + iOS)* Create a Services ID (e.g. `com.bot.bucketofthoughts.web`) and Sign in with Apple `.p8` key, and configure the Firebase callback URL `https://bucket0f-thoughts.firebaseapp.com/__/auth/handler`.
3. **Firebase Console (`bucket0f-thoughts` & `device-dev-1-c0700`):**
   - Under *Authentication → Sign-in method*, enable **Apple** (add Services ID / Team ID / Key ID / `.p8` if enabling Web; iOS native requires only enabling the Apple provider).
   - Under *Project Settings → Your apps*, register iOS bundle `com.bot.bucketofthoughts` (with Apple Team ID), download **`GoogleService-Info.plist`** into `ios/App/App/GoogleService-Info.plist`, and paste its `REVERSED_CLIENT_ID` value (`com.googleusercontent.apps....`) into `ios/App/App/Info.plist` → `CFBundleURLSchemes`.
4. **Xcode Archive & TestFlight (`npm run cap:open`):**
   - Select Development Team under *Signing & Capabilities*, confirm *Sign in with Apple* is listed, verify `GoogleService-Info.plist` and `PrivacyInfo.xcprivacy` are in *Build Phases → Copy Bundle Resources*, test Google Sign-In, Sign in with Apple, Haptics, and Account Deletion on a physical iPhone, then *Product → Archive → Distribute App → App Store Connect*.
