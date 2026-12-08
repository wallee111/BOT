# Audit Phase 1 — Stabilize Data & Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the four critical audit findings and the Phase 1 roadmap items, with one small commit and one changelog entry for each fix.

**Architecture:** Fix each bug at the storage-domain layer first, under a Vitest test that uses `FakeFirestore`. Then fix the page controller that calls it. One new module (`active-storage.js`) makes demo/prod selection a single decision. One new module (`sign-out.js`) makes sign-out cleanup testable.

**Tech Stack:** Vanilla JS ES modules, Vite 7, Vitest 3 (jsdom), Firebase JS SDK v12 (Firestore `persistentLocalCache`), Firestore security rules.

**Spec:** `docs/audits/2026-12-08-codebase-audit.md` — section 3 (Critical #1–#4), section 4 items 1–2, section 6 "Phase 1". Roadmap index: `docs/superpowers/plans/2026-12-08-audit-roadmap.md`.

## Global Constraints

- Branch: `phase-1-data-layer`. Do all Phase 1 commits here, after Task 0 has made the tree clean.
- Commit style: Conventional Commits, as the history uses (`fix(scope):`, `refactor(scope):`, `build:`, `docs:`). Each message ends with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- One task = one commit. Each task's commit also contains its `GEMINI.md` changelog line (see "Documentation rule" below).
- Before every commit run `npm test`. Expected: all suites pass.
- Do not rebuild `dist/` in Tasks 1–9. Task 10 rebuilds it once (`npm run build`) in its own `build:` commit.
- Sanitize all `contentEditable` note HTML through `src/lib/sanitize.js`. Escape user text with `escapeHtml` / `formatTextContent` from `src/lib/utils.js`.
- `firestore.rules` stays scoped to `request.auth.uid`. Deploy rules only with `./deploy-backend.sh BOT-Dev`. Never use the `development` alias. A `prod` deploy needs Will's explicit OK in chat.
- Do not add new npm dependencies in Phase 1.

### Documentation rule (every task)

1. Add one line to the `## 5. Changelog` section of `GEMINI.md` (Task 0 creates the section). Use this format:
   `- 2026-MM-DD — <commit subject> — audit ref: <Critical #N | Medium §4.N | Roadmap P1.N>`
2. In `GEMINI.md` section 4 ("Priority Bugs to Fix Next"), add `✅ Fixed (Phase 1 Task N)` at the start of the item, or of its sub-bullet, that the task fixes.

## Review Focus

1. **A user with category docs made before Task 2 (legacy IDs such as `categorySettings/work`).** Colors must still show, and the next write must move the doc to the scoped ID. Pinned by `migrates a legacy doc to the scoped id on write` in Task 2.
2. **A shared browser: User A signs out, then User B signs in.** User B must not see User A's canvas, comments or category colors. Pinned by `clearLocalUserData removes every per-user key` in Task 9.
3. **The user leaves the page less than 800 ms after a canvas move, or less than 1000 ms after a note edit.** The edit must persist. Pinned by the `pagehide` flush steps in Tasks 1 and 4 (manual browser check), and by `save writes userId immediately (no internal debounce)` in Task 1.
4. **Demo state in `sessionStorage` that is corrupt or over quota.** The demo must fall back to seed data and must not crash. Pinned by `falls back to seed data when stored state is invalid JSON` in Task 7.
5. **A second tab is open during sign-out.** `clearIndexedDbPersistence` then rejects with `failed-precondition`. Sign-out must still clear `localStorage` and redirect. Pinned by `still clears local data when persistence reset fails` in Task 9.

---

### Task 0: Commit the open work, store the audit, start the changelog

The working tree has three topics: (a) the storage migration to `write-runner.js` and the `thread-notes` → `comments` rename, (b) the quick-capture bar and the external `theme-init.js`, (c) a rebuilt `dist/`. `src/js/index.js` contains changes for (a) and (b), and interactive `git add -p` is not available. Thus commit 1 leaves `index.html` broken until commit 2. This is acceptable on a feature branch.

**Files:**
- Create: `docs/audits/2026-12-08-codebase-audit.md` (already copied from the Antigravity report during planning)
- Modify: `GEMINI.md` (add `## 5. Changelog`)

- [ ] **Step 1: Run both test suites**

Run: `npm test && (cd functions && npm test)`
Expected: Vitest `70 passed`, Jest all pass.

- [ ] **Step 2: Commit the storage layer and the UI rename**

```bash
git add src/lib tests src/js/comments.js src/js/canvas.js src/js/canvas-cards.js src/js/review.js
git commit -m "refactor(storage): finish write-runner migration and rename thread-notes to comments"
```

- [ ] **Step 3: Commit the capture bar and theme-init changes**

```bash
git add index.html account.html canvas.html categories.html demo.html review.html src/js/index.js src/styles/style.v1.css
git commit -m "feat(capture): replace capture FAB with quick-capture bar and load theme-init externally"
```

- [ ] **Step 4: Commit the rebuilt dist**

```bash
git add -A dist
git commit -m "build: rebuild dist for the write-runner migration"
```

- [ ] **Step 5: Add the changelog section to `GEMINI.md`, then commit the docs**

Add `## 5. Changelog` at the end of `GEMINI.md`, with one line for each of the three commits above. Then:

```bash
git add GEMINI.md docs/audits/2026-12-08-codebase-audit.md docs/superpowers/plans/2026-12-08-audit-phase-1-stabilize.md docs/superpowers/plans/2026-12-08-audit-roadmap.md
git commit -m "docs: add architecture notes, 2026-12-08 audit report, and Phase 1 plan"
```

- [ ] **Step 6: Verify the tree is clean**

Run: `git status --short`
Expected: no output (`CLAUDE.md` is in `.gitignore`).

---

### Task 1: Canvas layout saves to Firestore (Critical #1)

**Files:**
- Modify: `src/lib/storage/domains/canvas.js:4,78-93`
- Modify: `src/js/canvas.js:329-343` (`debouncedSave`), near `:255` (unload listeners)
- Test: `tests/storage/canvas.test.js`

**Interfaces:**
- Produces: `canvas.save(layout) -> Promise<void>`. It writes `localStorage` at once, then writes Firestore at once, with the payload `{ ...normalizeCanvasLayout(layout), userId }`. The store has no internal debounce. `src/js/canvas.js` owns the single 800 ms debounce.

- [ ] **Step 1: Write the failing tests**

```js
it('save writes userId immediately (no internal debounce)', async () => {
  await canvas.save({ cards: [{ categoryName: 'work', x: 1, y: 2, width: 100, bodyHeight: 50 }], headers: [], viewport: { panX: 0, panY: 0, zoom: 1 } });
  const doc = deps.firestore._data.get('canvasLayouts/test-user');
  expect(doc.userId).toBe('test-user');
  expect(doc.cards[0].categoryName).toBe('work');
});

it('save does not write Firestore when signed out', async () => {
  deps = createTestDeps({ auth: { getCurrentUserId: async () => null } });
  canvas = createCanvasStore(deps);
  await canvas.save({ cards: [], headers: [], viewport: {} });
  expect(deps.firestore._data.size).toBe(0);
  expect(deps.localStorage.getItem('canvas_layout_v1')).not.toBeNull();
});
```

- [ ] **Step 2: Run the tests to verify that they fail**

Run: `npx vitest run tests/storage/canvas.test.js`
Expected: FAIL — `doc` is `undefined` (the write waits 1500 ms and has no `userId`).

- [ ] **Step 3: Implement**

In `domains/canvas.js`, remove `SAVE_DEBOUNCE_MS` and `_saveTimer`. Make `save` an `async` function: write local, get `userId`, return if there is none, then `setDoc(docRef, { ...normalized, userId })`. Replace the empty `catch` with `console.warn('[canvasStore] Firestore save failed:', error)`. In `src/js/canvas.js`, extract the body of the `debouncedSave` timer into `function saveNow()`. Add `function flushPendingSave()`: when `saveTimer` is pending, clear it and call `saveNow()`. Register `window.addEventListener('pagehide', flushPendingSave)`. Also call it from the existing `visibilitychange` handler when `document.visibilityState === 'hidden'`. Fix the comment in `debouncedSave` that names the old 1500 ms debounce.

- [ ] **Step 4: Run the tests to verify that they pass**

Run: `npm test`
Expected: PASS (all suites).

- [ ] **Step 5: Manual check in the browser preview**

Start the dev server. Sign in to a BOT-Dev or test account on the Canvas page. Move a card, and within 1 s click "Notes" in the nav. Go back to Canvas. Expected: the card is where you dropped it. If Firestore is reachable, the console shows no `[canvasStore] Firestore save failed` warning.

- [ ] **Step 6: Update `GEMINI.md`, then commit**

```bash
git add src/lib/storage/domains/canvas.js src/js/canvas.js tests/storage/canvas.test.js GEMINI.md
git commit -m "fix(canvas): include userId in layout writes and flush pending save on pagehide"
```

---

### Task 2: User-scoped category settings and a working rename (Critical #2)

**Files:**
- Modify: `src/lib/storage/domains/categories.js:30-31` (`categoryDocId`), `:101-129` (`fetchFromFirestore`), `:170-290` (`setColor`, `setVisibility`, `removeCategorySetting`), `:334-364` (`renameCategory`)
- Modify: `firestore.rules:85-95` (`categorySettings` delete rule)
- Test: `tests/storage/categories.test.js`

**Interfaces:**
- Produces: `categoryDocId(userId: string, name: string) -> string`, which returns `` `${userId}_${encodeURIComponent(name.trim().toLowerCase())}` ``.
- Produces (internal): `legacyDocIds: Map<string /* lower-case name */, string /* doc id */>`. `fetchFromFirestore` fills it for each owned doc whose ID does not start with `` `${userId}_` ``.

- [ ] **Step 1: Write the failing tests**

```js
it('setColor writes to a user-scoped doc id with userId', async () => {
  await categories.setColor('Work', '#ff0000');
  const doc = deps.firestore._data.get('categorySettings/test-user_work');
  expect(doc).toMatchObject({ userId: 'test-user', name: 'Work', color: '#ff0000' });
  expect(deps.firestore._data.has('categorySettings/work')).toBe(false);
});

it('two users styling the same name write separate docs', async () => {
  const firestore = deps.firestore;
  const other = createCategoriesStore(createTestDeps({ firestore, auth: { getCurrentUserId: async () => 'user-b' } }));
  await categories.setColor('Work', '#ff0000');
  await other.setColor('Work', '#00ff00');
  expect(firestore._data.get('categorySettings/test-user_work').color).toBe('#ff0000');
  expect(firestore._data.get('categorySettings/user-b_work').color).toBe('#00ff00');
});

it('migrates a legacy doc to the scoped id on write', async () => {
  deps.firestore._seed('categorySettings', 'work', { userId: 'test-user', name: 'Work', color: '#111111' });
  const palette = await categories.getPalette({ force: true });
  expect(palette.Work.color).toBe('#111111');
  await categories.setColor('Work', '#222222');
  expect(deps.firestore._data.has('categorySettings/work')).toBe(false);
  expect(deps.firestore._data.get('categorySettings/test-user_work').color).toBe('#222222');
});

it('renameCategory writes userId and keeps the color', async () => {
  await categories.setColor('Work', '#ff0000');
  await categories.renameCategory('Work', 'Job');
  expect(deps.firestore._data.get('categorySettings/test-user_job')).toMatchObject({ userId: 'test-user', name: 'Job', color: '#ff0000' });
  expect(deps.firestore._data.has('categorySettings/test-user_work')).toBe(false);
});
```

Use the existing setup of `tests/storage/categories.test.js` for `renameCategory`'s ideas wiring. If the file has no rename setup, call it with no ideas seeded.

- [ ] **Step 2: Run the tests to verify that they fail**

Run: `npx vitest run tests/storage/categories.test.js`
Expected: FAIL — docs are written to `categorySettings/work`, and the rename payload has no `userId`.

- [ ] **Step 3: Implement**

- Change `categoryDocId` to the signature above. Pass the `userId` that each method already reads (`renameCategory` and `removeCategorySetting` must read it with `auth.getCurrentUserId()`).
- In `fetchFromFirestore`, record legacy IDs in `legacyDocIds`.
- Add `async function deleteLegacyDoc(name)`. When `legacyDocIds` has the lower-case name, it deletes that doc and removes the map entry. Call it after each successful scoped write or delete in `setColor`, `setVisibility`, `removeCategorySetting` and `renameCategory` (for the old name).
- In `renameCategory`, remove both `getDoc` calls. Take `preservedColor` from `categorySettingsCache[current]?.color` (call `ensureCache()` first), and `newRefHasColor` from `categorySettingsCache[next]?.color`. The payload is `{ userId, name: next, color? }`. Delete the old scoped doc only when the cache had an entry for `current`.

- [ ] **Step 4: Change the delete rule for docs that do not exist**

In `firestore.rules`, add the helper `function ownsScopedId(id) { return isSignedIn() && id.matches(request.auth.uid + '_.*'); }`. Replace the `categorySettings` delete rule with:

```
allow delete: if resource == null ? ownsScopedId(settingId) : ownsResource(resource);
```

Reason: `setColor(name, '')` deletes the scoped doc, which possibly does not exist yet. With the current rule, that delete is refused and sets `firestoreAllowed = false`.

- [ ] **Step 5: Run the tests to verify that they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Deploy the rules to BOT-Dev and check them**

Run: `./deploy-backend.sh BOT-Dev`
Expected: the deploy succeeds. Do not deploy to `prod` in this task. Write "prod rules deploy pending" in the changelog line.

- [ ] **Step 7: Update `GEMINI.md`, then commit**

```bash
git add src/lib/storage/domains/categories.js firestore.rules tests/storage/categories.test.js GEMINI.md
git commit -m "fix(categories): scope settings doc ids by user and include userId on rename"
```

---

### Task 3: Note edits advance `updatedAt` (Critical #3.2)

**Files:**
- Modify: `src/lib/storage/domains/page-notes.js:69-83` (`save`)
- Modify: `src/js/notes.js:517,994` (folder moves)
- Modify: `src/lib/demo/demo-storage.js:297-309` (demo `pageNotes.save` wrapper)
- Test: `tests/storage/page-notes.test.js`

**Interfaces:**
- Produces: `pageNotes.save(note, { preserveTimestamp = false } = {}) -> Promise<note>`. `updatedAt` is `Date.now()`, unless `preserveTimestamp` is true. Then it is `note.updatedAt ?? Date.now()`. The demo `pageNotes.save` has the same signature and behavior.

- [ ] **Step 1: Write the failing tests**

```js
it('save stamps a new updatedAt on edit', async () => {
  const note = await pageNotes.save({ title: 'a', content: '' });
  const edited = await pageNotes.save({ ...note, updatedAt: 1000, title: 'b' });
  expect(edited.updatedAt).toBeGreaterThan(1000);
});

it('save keeps updatedAt when preserveTimestamp is true', async () => {
  const note = await pageNotes.save({ title: 'a', content: '' });
  const moved = await pageNotes.save({ ...note, updatedAt: 1000, folderId: 'f1' }, { preserveTimestamp: true });
  expect(moved.updatedAt).toBe(1000);
});
```

If `save` does not return the payload today, assert on `pageNotes.getCached().find(n => n.id === note.id).updatedAt` instead.

- [ ] **Step 2: Run the tests to verify that they fail**

Run: `npx vitest run tests/storage/page-notes.test.js`
Expected: FAIL — `updatedAt` stays `1000` in the first test.

- [ ] **Step 3: Implement** the signature above in `page-notes.js` and in the demo wrapper. Pass `{ preserveTimestamp: true }` at `notes.js:517`, `notes.js:994` and `demo-storage.js:309` (the folder moves).

- [ ] **Step 4: Run the tests to verify that they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Update `GEMINI.md`, then commit**

```bash
git add src/lib/storage/domains/page-notes.js src/js/notes.js src/lib/demo/demo-storage.js tests/storage/page-notes.test.js GEMINI.md
git commit -m "fix(notes): advance updatedAt on edit and keep it on folder moves"
```

---

### Task 4: Notes page guard, theme toggle, save flush, nav order (Critical #3.1, #3.3, Medium §4.3)

The page controllers have no unit tests. Verify this task in the browser preview.

**Files:**
- Create: `src/lib/theme.js`
- Modify: `src/js/notes.js:295-320` (`scheduleSave`), `:1006-1046` (`init`)
- Modify: `notes.html:244-261` (mobile bottom nav)
- Test: `tests/lib/theme.test.js`

**Interfaces:**
- Produces: `initThemeToggle(buttonIds = ['themeToggle', 'themeToggleSidebar']) -> void` in `src/lib/theme.js`. It applies the saved `bot_theme_v1` value (default `'dark'`) to `document.documentElement[data-theme]`, saves it, and toggles on click. It is a copy of the behavior in `src/js/index.js:985-998`. Only `notes.js` uses it in Phase 1. The Phase 2 app shell moves the other pages to it.

- [ ] **Step 1: Write the failing test**

```js
it('initThemeToggle toggles data-theme and saves it', () => {
  document.body.innerHTML = '<button id="themeToggleSidebar"></button>';
  localStorage.setItem('bot_theme_v1', 'dark');
  initThemeToggle();
  document.getElementById('themeToggleSidebar').click();
  expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  expect(localStorage.getItem('bot_theme_v1')).toBe('light');
});
```

- [ ] **Step 2: Run it to verify that it fails**

Run: `npx vitest run tests/lib/theme.test.js`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/lib/theme.js`**, then change `notes.js`:
  - In `init()`, wrap `ensureAuthSession({ requireAuth: true })` in `try/catch`. On a throw, or on a `null` user, set `window.location.href = '/signin.html'` and return.
  - Call `initThemeToggle()` at module load.
  - Extract the timer body of `scheduleSave` into `async function saveCurrentNote()`. Add `flushPendingSave()` (clear the pending `saveTimer`, then call `saveCurrentNote()`). Register it on `pagehide`, and on `visibilitychange` when hidden.
- [ ] **Step 4: Change the order of the `notes.html` bottom nav** to `Capture | Review | Notes | Canvas | Account`. Copy the markup order from `index.html:203-220`.

- [ ] **Step 5: Run the tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 6: Manual check in the browser preview**

1. Signed out (in a fresh tab with no demo flag), open `/notes.html`. Expected: a redirect to `/signin.html`, with no uncaught error in the console.
2. Signed in, click the sidebar theme button. Expected: the theme changes.
3. Edit a note, and within 1 s click "Capture". Go back to Notes. Expected: the edit is saved, and the note is at the top of the list.
4. At the mobile viewport, compare the bottom nav on `/index.html` and `/notes.html`. Expected: the same order.

- [ ] **Step 7: Update `GEMINI.md`, then commit**

```bash
git add src/lib/theme.js tests/lib/theme.test.js src/js/notes.js notes.html GEMINI.md
git commit -m "fix(notes): redirect when signed out, wire theme toggle, flush save on pagehide, fix nav order"
```

---

### Task 5: Comments apply the first Firestore snapshot (Medium §4.1)

**Files:**
- Modify: `src/lib/storage/domains/comments.js:47-90` (`subscribe`)
- Test: `tests/storage/comments.test.js`

**Interfaces:**
- Produces: `comments.subscribe(ideaId, callback, onError) -> () => void`. It sends the cached comments at once (as it does today). It then starts `onSnapshot` only after `auth.getCurrentUserId()` gives a user, and applies every snapshot, the first one included. When `unsubscribe` runs before the user ID is known, the listener never starts.

- [ ] **Step 1: Write the failing tests**

```js
it('applies the first snapshot even when the cache has comments', async () => {
  comments._seedCache('i1', [{ id: 'stale', text: 'old', userId: 'test-user', createdAt: 1 }]);
  deps.firestore._seed('ideas/i1/comments', 'c1', { text: 'fresh', userId: 'test-user', createdAt: 2 });
  const callback = vi.fn();
  comments.subscribe('i1', callback);
  await vi.waitFor(() => expect(callback.mock.calls.at(-1)[0].map(c => c.id)).toEqual(['c1']));
});

it('does not listen when no user is signed in', async () => {
  deps = createTestDeps({ auth: { getCurrentUserId: async () => null } });
  comments = createCommentsStore(deps);
  comments.subscribe('i1', vi.fn());
  await Promise.resolve();
  expect(deps.firestore._listeners).toHaveLength(0);
});
```

Use the factory name that `tests/storage/comments.test.js` already imports.

- [ ] **Step 2: Run them to verify that they fail**

Run: `npx vitest run tests/storage/comments.test.js`
Expected: FAIL — the last callback still shows `stale`, and a listener exists with no user.

- [ ] **Step 3: Implement** — remove `skipFirst`. Start the listener inside `auth.getCurrentUserId().then(...)`, and use an `active` flag that the returned `unsubscribe` sets to false. Follow the pattern of `canvas.subscribe` in `domains/canvas.js:95-115`.

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Update `GEMINI.md`, then commit**

```bash
git add src/lib/storage/domains/comments.js tests/storage/comments.test.js GEMINI.md
git commit -m "fix(comments): apply the first Firestore snapshot and wait for auth before listening"
```

---

### Task 6: One module picks demo or prod storage (Critical #4.1, Roadmap P1.2)

**Files:**
- Create: `src/lib/storage/active-storage.js`
- Modify (replace the direct `storage` import and the local `activeStorage` line): `src/js/index.js`, `review.js`, `notes.js`, `comments.js`, `canvas.js`, `canvas-cards.js`, `category-dropdown.js`, `categories.js`
- Modify: `src/js/categories.js` (skip the auth guard in demo mode and inject the demo banner, as `notes.js:1008-1019` does)
- Test: `tests/storage/active-storage.test.js`, `tests/lib/no-direct-storage-imports.test.js`

**Interfaces:**
- Produces: `getActiveStorage() -> Storage` from `src/lib/storage/active-storage.js`. It returns `getDemoStorage()` when `isDemo()` is true, and otherwise `storage` from `./index.js`. Callers use: `const { ideas, categories } = getActiveStorage();`.

- [ ] **Step 1: Write the failing tests**

```js
// tests/storage/active-storage.test.js
vi.mock('../../src/lib/storage/index.js', () => ({ storage: { kind: 'prod' } }));
it('returns demo storage in demo mode', async () => {
  sessionStorage.setItem('bot_demo_mode', 'true');
  const { getActiveStorage } = await import('../../src/lib/storage/active-storage.js');
  const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
  expect(getActiveStorage()).toBe(getDemoStorage());
});
it('returns prod storage otherwise', async () => {
  sessionStorage.removeItem('bot_demo_mode');
  const { getActiveStorage } = await import('../../src/lib/storage/active-storage.js');
  expect(getActiveStorage()).toEqual({ kind: 'prod' });
});

// tests/lib/no-direct-storage-imports.test.js
it('no page module imports prod storage directly', () => {
  const files = globSync('src/js/*.js');
  const offenders = files.filter(f => readFileSync(f, 'utf8').includes('lib/storage/index.js'));
  expect(offenders).toEqual([]);
});
```

Use `glob` (already a devDependency) and `node:fs`.

- [ ] **Step 2: Run them to verify that they fail**

Run: `npx vitest run tests/storage/active-storage.test.js tests/lib/no-direct-storage-imports.test.js`
Expected: FAIL — module not found, and 8 offenders.

- [ ] **Step 3: Implement** the module, and change the 8 files to use it. In `categories.js`, guard with `isDemo()` as `notes.js` does.

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Manual check in the browser preview** — open `/demo.html` and start the demo. On Capture, change an idea's category with the dropdown. On Canvas, archive an idea from a card. Open Categories. Expected: no Firestore network requests (filter `read_network_requests` on `firestore.googleapis.com`), and Categories shows the demo data. It must not redirect to sign-in.

- [ ] **Step 6: Update `GEMINI.md`, then commit**

```bash
git add src/lib/storage/active-storage.js src/js tests/storage/active-storage.test.js tests/lib/no-direct-storage-imports.test.js GEMINI.md
git commit -m "fix(demo): route every page through getActiveStorage so demo never touches Firestore"
```

---

### Task 7: Demo edits survive page navigation, plus a Reset button (Critical #4.2)

**Files:**
- Modify: `src/lib/demo/demo-storage.js` (`createMemoryStore`, `createDemoCategories`, `createDemoCanvas`, `createDemoComments`, `getDemoStorage`)
- Modify: `src/lib/demo/demo-mode.js` (`resetDemo`, banner button)
- Test: `tests/demo/demo-storage.test.js`

**Interfaces:**
- Produces: the storage key prefix `bot_demo_v1:`, with one key for each domain: `bot_demo_v1:ideas`, `:categories`, `:canvas`, `:comments`, `:pageNotes`, `:noteFolders`, `:todos`.
- Produces: `loadDemoState(key, seed) -> any` and `saveDemoState(key, value) -> void` (internal to `demo-storage.js`). Load gives back `seed` if the stored value is missing or is not valid JSON. Save ignores quota errors.
- Produces: `clearDemoState() -> void` in `demo-mode.js`. It removes every `sessionStorage` key that starts with `bot_demo_v1:`. Task 8's `exitDemo()` also calls it.
- Produces: `resetDemo({ reload = () => window.location.reload() } = {}) -> void` in `demo-mode.js`. It removes every `bot_demo_v1:*` key from `sessionStorage` (it keeps `bot_demo_mode`), then calls `reload()`. The parameter exists because jsdom cannot stub `window.location.reload`.

- [ ] **Step 1: Write the failing tests**

```js
beforeEach(() => { sessionStorage.clear(); vi.resetModules(); });

it('keeps a saved idea after a module reload (page navigation)', async () => {
  let { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
  await getDemoStorage().ideas.save({ id: 'demo-x', text: 'kept' });
  vi.resetModules();
  ({ getDemoStorage } = await import('../../src/lib/demo/demo-storage.js'));
  expect(getDemoStorage().ideas.getCached().some(i => i.id === 'demo-x')).toBe(true);
});

it('falls back to seed data when stored state is invalid JSON', async () => {
  sessionStorage.setItem('bot_demo_v1:ideas', '{not json');
  const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
  const { SEED_IDEAS } = await import('../../src/lib/demo/seed-data.js');
  expect(getDemoStorage().ideas.getCached()).toHaveLength(SEED_IDEAS.length);
});

it('resetDemo removes all demo state keys', async () => {
  sessionStorage.setItem('bot_demo_v1:ideas', '[]');
  sessionStorage.setItem('bot_demo_mode', 'true');
  const reload = vi.fn();
  const { resetDemo } = await import('../../src/lib/demo/demo-mode.js');
  resetDemo({ reload });
  expect(sessionStorage.getItem('bot_demo_v1:ideas')).toBeNull();
  expect(sessionStorage.getItem('bot_demo_mode')).toBe('true');
  expect(reload).toHaveBeenCalled();
});
```

- [ ] **Step 2: Run them to verify that they fail**

Run: `npx vitest run tests/demo/demo-storage.test.js`
Expected: FAIL — the idea is lost after the reload, and `resetDemo` is not exported.

- [ ] **Step 3: Implement** — give `createMemoryStore` an option `{ persistKey }`. It loads with `loadDemoState`, and calls `saveDemoState` inside `notify()`. The three custom stores do the same with their own state variable (`palette`, `layout`, the comments map). Add a "Reset demo" `<button>` to the banner in `injectDemoBanner()` that calls `resetDemo()`.

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Manual check in the browser preview** — start the demo, capture an idea, go to Review, then Canvas, then back to Capture. Expected: the idea is still there. Click "Reset demo". Expected: the seed data comes back.

- [ ] **Step 6: Update `GEMINI.md`, then commit**

```bash
git add src/lib/demo tests/demo GEMINI.md
git commit -m "fix(demo): persist demo state in sessionStorage and add a Reset demo button"
```

---

### Task 8: Signing in leaves demo mode (Critical #4.3)

**Files:**
- Modify: `src/js/signin.js:88-118`
- Modify: `src/lib/demo/demo-mode.js` (`markDemoNav`)
- Test: `tests/demo/demo-mode.test.js`

**Interfaces:**
- Consumes: `exitDemo()` (exists in `demo-mode.js:16-19`). Change it to also call `clearDemoState()` (from Task 7).
- Produces: `markDemoNav() -> void`. In demo mode, it changes each link to `/account.html` so that its label says "Sign in" and its `href` is `/signin.html`. `injectDemoBanner()` calls it.

**Decision for Will to confirm:** the audit says to "hide/badge excluded nav items". This plan turns the Account links into "Sign in" links in demo mode. Categories works in demo after Task 6, so it stays as it is.

- [ ] **Step 1: Write the failing tests**

```js
it('exitDemo clears the flag and demo state', async () => {
  sessionStorage.setItem('bot_demo_mode', 'true');
  sessionStorage.setItem('bot_demo_v1:ideas', '[]');
  const { exitDemo, isDemo } = await import('../../src/lib/demo/demo-mode.js');
  exitDemo();
  expect(isDemo()).toBe(false);
  expect(sessionStorage.getItem('bot_demo_v1:ideas')).toBeNull();
});

it('markDemoNav turns Account links into Sign in links', async () => {
  sessionStorage.setItem('bot_demo_mode', 'true');
  document.body.innerHTML = '<a href="/account.html"><span class="nav-label">Account</span></a>';
  const { markDemoNav } = await import('../../src/lib/demo/demo-mode.js');
  markDemoNav();
  const a = document.querySelector('a');
  expect(a.getAttribute('href')).toBe('/signin.html');
  expect(a.textContent).toContain('Sign in');
});
```

Check the real nav label markup in `index.html:203-220`, and match the selector to it.

- [ ] **Step 2: Run them to verify that they fail**

Run: `npx vitest run tests/demo/demo-mode.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement** — in `signin.js`, call `exitDemo()` just before each `window.location.href = 'index.html'` (the background `getCurrentUser()` branch and the post-`signInWithGoogle` branch). Add `markDemoNav()`, and call it from `injectDemoBanner()`.

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Update `GEMINI.md`, then commit**

```bash
git add src/js/signin.js src/lib/demo/demo-mode.js tests/demo/demo-mode.test.js GEMINI.md
git commit -m "fix(demo): exit demo mode on sign-in and show Sign in in place of Account"
```

---

### Task 9: Sign-out clears all per-user data (Medium §4.2, Roadmap P1.3)

**Files:**
- Create: `src/lib/sign-out.js`
- Modify: `src/lib/storage/index.js` (export `resetLocalPersistence`)
- Modify: `src/js/account.js:45-57`
- Modify: `src/js/index.js:69`, `src/js/canvas.js:75` (remove the dead `ideas_v1_cache` reads; in `canvas.js` use `ideas.getCached()` for the instant render)
- Test: `tests/lib/sign-out.test.js`

**Interfaces:**
- Produces: `USER_DATA_KEYS: string[]` = `['ideas_v1_cache', 'canvas_layout_v1', 'comments_v1_cache', 'category_settings_v1', 'category_settings_v1_ts', 'category_usage_v1', 'ideas_mutation_queue_v1']`.
- Produces: `clearLocalUserData(localStorage) -> void`. It removes `USER_DATA_KEYS`, and it keeps `bot_theme_v1`.
- Produces: `signOutAndClear({ signOut, localStorage, resetPersistence }) -> Promise<void>`. It calls `signOut()`, then `clearLocalUserData`, then `resetPersistence()`. It catches and logs a `resetPersistence` error. It always clears `localStorage`, even when `signOut` throws.
- Produces: `resetLocalPersistence() -> Promise<void>` in `storage/index.js`: `await terminate(db); await clearIndexedDbPersistence(db);`.

- [ ] **Step 1: Write the failing tests**

```js
it('clearLocalUserData removes every per-user key', () => {
  const ls = new FakeLocalStorage();
  USER_DATA_KEYS.forEach(k => ls.setItem(k, 'x'));
  ls.setItem('bot_theme_v1', 'light');
  clearLocalUserData(ls);
  USER_DATA_KEYS.forEach(k => expect(ls.getItem(k)).toBeNull());
  expect(ls.getItem('bot_theme_v1')).toBe('light');
});

it('still clears local data when persistence reset fails', async () => {
  const ls = new FakeLocalStorage();
  ls.setItem('canvas_layout_v1', 'x');
  const resetPersistence = vi.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'failed-precondition' }));
  await signOutAndClear({ signOut: vi.fn().mockResolvedValue(), localStorage: ls, resetPersistence });
  expect(ls.getItem('canvas_layout_v1')).toBeNull();
  expect(resetPersistence).toHaveBeenCalled();
});

it('clears local data even when signOut throws', async () => {
  const ls = new FakeLocalStorage();
  ls.setItem('comments_v1_cache', 'x');
  await expect(signOutAndClear({ signOut: vi.fn().mockRejectedValue(new Error('net')), localStorage: ls, resetPersistence: vi.fn() })).rejects.toThrow('net');
  expect(ls.getItem('comments_v1_cache')).toBeNull();
});
```

- [ ] **Step 2: Run them to verify that they fail**

Run: `npx vitest run tests/lib/sign-out.test.js`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement** `src/lib/sign-out.js` and `resetLocalPersistence`. In `account.js`, replace the `try/finally` body with `await signOutAndClear({ signOut: signOutUser, localStorage, resetPersistence: resetLocalPersistence })` inside `try/finally`, and keep the redirect in the `finally` block. Remove the two `ideas_v1_cache` reads.

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Manual check in the browser preview** — sign in, open Canvas, then sign out from Account. In DevTools (`javascript_tool`), check that `Object.keys(localStorage)` has none of `USER_DATA_KEYS`.

- [ ] **Step 6: Update `GEMINI.md`, then commit**

```bash
git add src/lib/sign-out.js src/lib/storage/index.js src/js/account.js src/js/index.js src/js/canvas.js tests/lib/sign-out.test.js GEMINI.md
git commit -m "fix(auth): clear all per-user caches and Firestore persistence on sign-out"
```

---

### Task 10: Phase 1 wrap-up — build, full verification, docs

**Files:**
- Modify: `dist/**` (rebuild)
- Modify: `GEMINI.md` (section 4 statuses, section 3 test count)

- [ ] **Step 1: Run both suites and the build**

Run: `npm test && (cd functions && npm test) && npm run build`
Expected: all pass. The build finishes and stamps `dist/sw.js`.

- [ ] **Step 2: Smoke test of the production build** — run `npm run preview`, then open each page in the browser preview: Capture, Review, Categories, Canvas, Notes, Account, Sign-in, Demo. Expected: no console errors on any page.

- [ ] **Step 3: Commit the build**

```bash
git add -A dist
git commit -m "build: rebuild dist for Phase 1 audit fixes"
```

- [ ] **Step 4: Update `GEMINI.md`** — the test count in section 3, every section 4 item that is now fixed, and a closing changelog line. Add "Pending: prod rules deploy for categorySettings delete rule (Task 2)". Then commit:

```bash
git add GEMINI.md
git commit -m "docs: record Phase 1 audit fixes in GEMINI.md"
```

- [ ] **Step 5: Ask Will** whether to deploy `firestore.rules` to `prod` (`./deploy-backend.sh prod`), and whether to open a PR from `phase-1-data-layer` to `main`.
