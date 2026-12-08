# Phase 3 — Product Upgrades, Canvas Performance & iOS App Store Readiness — Design Spec

**Date:** 2026-12-08
**Status:** Approved by Will on 2026-12-08 (D1–D6 all confirmed; recommended defaults chosen + Apple Sign-In enabled on both iOS and Web)
**Target Branch:** `phase-3-product-ios` (cut from `main` after merging `phase-1-data-layer`, `chore/functions-sdk-upgrade`, and `phase-2-hygiene`)
**Roadmap Ref:** `docs/superpowers/plans/2026-12-08-audit-roadmap.md` ("Phase 3 — Outline") & `docs/audits/2026-12-08-codebase-audit.md` (§4.10, §4.11)

---

## 1. Overview & Goals

With Phase 1 (data/auth/demo stability) and Phase 2 (shared app shell, unified idea bubble, bundle splitting, service-worker precaching, and environment isolation) complete, **Phase 3** transforms Bucket of Thoughts from three siloed tools (Ideas, Notes, Canvas) into a cohesive spatial thinking workspace and prepares the Capacitor 8 iOS app for App Store submission.

Phase 3 is organized into **Task 0 (Pre-Phase-3 Carryovers & Residual Fixes)** followed by **four independent feature tracks**:

- **Task 0 — Carryovers & Residual Storage Fixes:** Complete Phase 2 Tasks 14 (Firestore rules emulator tests) and 15 (Cloud Functions schema parity + `/api/**` rewrite), fix `categories.renameCategory()` dropping `visible: false` / writing empty docs / orphaning Canvas category cards, fix `categories.getPalette()` resurrecting deleted category colors, and split `active-storage.js` dynamically so Demo Mode never boots Firestore IndexedDB and Production never bundles `seed-data.js`.
- **Track A — Ideas ↔ Notes ↔ Canvas Bridge:** One-click **"Promote Idea to Note"** (idea text + metadata + chronological thread comments → sanitized rich Note) and **"Pin Note to Canvas"** (place, move, resize, and preview rich Notes directly on the spatial Canvas alongside category cards and headers).
- **Track B — Global Command Palette (`Cmd/Ctrl + K` + Mobile Trigger):** Mounted once through `initAppShell()`, lazy-loaded on first use so `account.html` stays zero-Firestore on load, offering instant fuzzy search across Ideas, Notes, Categories, Canvas items, and quick actions with URL deep-linking across the MPA.
- **Track C — Canvas Accessibility & Performance:** WCAG 2.2 AA keyboard navigation (`Tab` cycling with auto-pan, `ArrowKey` / `Shift+ArrowKey` movement, `Alt+ArrowKey` resize, `Delete` removal, `+`/`-`/`0` zoom, `aria-live` announcements), macOS trackpad pan-vs-pinch (`ctrlKey` wheel) polish, and spatial frustum viewport culling for 60fps performance at 100–300+ items on iOS `WKWebView`.
- **Track D — iOS App Store Readiness (Capacitor 8 + SwiftPM):** Native Google Sign-In + **Sign in with Apple** (Guideline 4.8) via `@capacitor-firebase/authentication` bridged into Firebase JS Auth (`skipNativeAuth: true`), in-app **Delete Account & All Data** (Guideline 5.1.1(v)), `Info.plist` + `App.entitlements` + `PrivacyInfo.xcprivacy` (ITMS-91053), `capacitor.config.json` `WKWebView` fixes, and `@capacitor/haptics` tactile feedback.

### Out of Scope (Future)
- Real-time multi-user collaborative canvases or shared notes
- Rich media attachments (images, PDFs, audio) inside Notes or Ideas
- Nested note folder hierarchies
- Android Play Store packaging (Capacitor plugins chosen here are Android-compatible for future parity)

---

## 2. Task 0 — Pre-Phase-3 Carryovers & Storage Hygiene Architecture

### 2.1 Carryovers from Phase 2
1. **Firestore Rules Unit Tests (Phase 2 Task 14):** Uses `@firebase/rules-unit-testing` against the local Firestore emulator (`--project demo-bot`, port `8080`) via `vitest.rules.config.js` once OpenJDK is installed (`brew install openjdk` or `brew install --cask temurin`). Covers `ideas`, `ideas/{id}/comments`, `categorySettings` (including non-existent scoped-ID deletes), `canvasLayouts` (including Track A's new `noteCards` field), `notes`, `noteFolders`, and `todos`.
2. **Cloud Functions Schema Parity & Hosting Rewrite (Phase 2 Task 15):** Once PR #6 (`chore/functions-sdk-upgrade`) merges, updates `functions/` to write `priority: ''` (instead of `0`), `category: categories[0] || ''`, `tags: extractTags(text)`, and user-scoped `categorySettings` IDs (`${uid}_${encodeURIComponent(name.trim().toLowerCase())}`) via `.set(..., { merge: true })`, plus adds `/api/**` → `api` in `firebase.json` hosting rewrites.

### 2.2 Residual Category & Canvas Rename Fixes (`src/lib/storage/domains/categories.js`)
Three post-Phase-2 audit edge cases are resolved in the storage layer:
1. **Authoritative `getPalette()` refresh:** `fetchFromFirestore()` queries all `categorySettings` documents for `userId`. Merging `{ ...localSettings, ...fresh }` in `getPalette()` resurrected deleted category colors from stale `localStorage`. `getPalette()` will replace `categorySettingsCache` and `localStorage` with `fresh` and return `{ ...fresh }`.
2. **`renameCategory()` preserves `visible: false` and skips empty docs:**
   - Computes `finalColor = existingNew.color || preservedColor || ''` and `finalVisible = typeof existingNew.visible === 'boolean' ? existingNew.visible : (preservedVisible === false ? false : true)`.
   - Writes `newRef` to Firestore **only** if `Boolean(finalColor) || finalVisible === false`. If both are default (`color: ''`, `visible: true`), no redundant default document is created in Firestore or `localStorage`.
3. **Cross-store Canvas card rename (`categories.onCategoryRenamed`):**
   - `createCanvasStore` and `createDemoCanvas` gain `renameCategoryCard(currentName, nextName)`:
     - Loads current layout; checks `cards` case-insensitively for `currentName`.
     - If no card matches, does nothing (no unnecessary Firestore write).
     - If `nextName` is **already** on the canvas (category merge), drops the duplicate `currentName` card so two cards do not render the same category; otherwise renames `card.categoryName = nextName` in place, preserving `{ x, y, width, bodyHeight }`, and calls `save(layout)`.
   - Wired in `src/lib/storage/create-storage.js` and `src/lib/demo/demo-storage.js`.

### 2.3 Dynamic Storage Split & Side-Effect-Free `storage/index.js`
Currently `src/lib/storage/active-storage.js` statically imports both `./index.js` and `../demo/demo-storage.js`, and `./index.js` calls `initializeFirestore(...)` and schedules `setTimeout(replayLegacyQueue, 1000)` at module import time.
- **`src/lib/storage/index.js`:** Wrap `db`, `storage`, the `WRITE_FAILED_EVENT` listener, and the `1000ms` legacy queue replay inside lazy singletons `getDb()` and `getProdStorage()`. Importing `./index.js` now has **zero top-level side effects**.
- **`vite.config.js`:** Advance `build.target` from `'es2020'` to `'es2022'` (supported by Safari 15.0+ / iOS 15.0+, matching `ios/App/CapApp-SPM/Package.swift` `platforms: [.iOS(.v15)]`).
- **`src/lib/storage/active-storage.js`:** Resolve the active backend via top-level `await import(...)`:
  ```javascript
  import { isDemo } from '../demo/demo-mode.js';

  const activeStorage = isDemo()
    ? (await import('../demo/demo-storage.js')).getDemoStorage()
    : (await import('./index.js')).getProdStorage();

  export function getActiveStorage() {
    return activeStorage;
  }
  ```
  - **Result:** All 8 caller modules keep synchronous `const { ideas, ... } = getActiveStorage()` without prop-drilling; Rollup emits separate dynamic chunks so Demo Mode downloads/executes **0 bytes** of `vendor-firestore`, and Production downloads **0 bytes** of `seed-data.js` (~15 kB).
- **`onDomReady(fn)` in `src/lib/app-shell.js`:** Because top-level `await` across a dynamic chunk yields past HTML parse completion, `DOMContentLoaded` may fire before entry module bodies register listeners. All page entry modules replace `document.addEventListener('DOMContentLoaded', fn)` with `onDomReady(fn)` (`document.readyState === 'loading'` check).

---

## 3. Data Model, Firestore Rules & URL Deep-Link Contracts

### 3.1 `comments.getAll(ideaId)` Addition
`src/lib/storage/domains/comments.js` currently exposes `subscribe` and `getCached`, meaning an unexpanded idea thread on a fresh device has an empty `localStorage` cache.
- Add `async getAll(ideaId)` to both `createCommentsStore` and `createDemoComments`:
  - Queries `ideas/${ideaId}/comments` ordered by `createdAt asc`, normalizes timestamps to milliseconds, updates `comments_v1_cache`, and returns the array.
  - Falls back to `getCached(ideaId)` if offline or if the read fails.

### 3.2 `ideas` Optional Promotion Link Field
When an idea is promoted to a Note, the idea document optionally records:
```javascript
{
  // ...existing idea fields...
  promotedToNoteId?: string // ID of the created note in `notes/{noteId}`
}
```
- **Firestore rules compatibility:** `firestore.rules` `match /ideas/{ideaId}` `allow update` validates `userId`, `text` (≤ 10,000), `categories` (≤ 50), and `tags` (≤ 100) without restricting optional metadata keys. Adding an optional `validStringLength(request.resource.data.get('promotedToNoteId', ''), 128)` guard keeps the field bounded.
- Add `ideas.setPromotedNoteId(ideaId, noteId)` to `src/lib/storage/domains/ideas.js` and `src/lib/demo/demo-storage.js`.

### 3.3 Extended `canvasLayouts/{userId}` Schema (Backwards-Compatible)
To support pinning rich Notes onto the spatial Canvas without breaking existing saved layouts or cached `canvas_layout_v1` payloads, `canvasLayouts/{userId}` gains a `noteCards` array alongside `cards` and `headers`:

```javascript
{
  userId: string,
  cards: [
    {
      categoryName: string, // non-empty trimmed category name
      x: number,            // grid-snapped surface X
      y: number,            // grid-snapped surface Y
      width: number,        // 0 (default 320) or [240..600]
      bodyHeight: number    // 0 (default 400) or [120..800]
    }
  ],
  headers: [
    {
      id: string,           // UUID or 'hdr-...'
      text: string,         // non-empty trimmed header label
      x: number,
      y: number
    }
  ],
  noteCards: [              // NEW in Phase 3 (defaults to [] when absent)
    {
      noteId: string,       // references notes/{noteId}
      x: number,            // grid-snapped surface X
      y: number,            // grid-snapped surface Y
      width: number,        // 0 (default 320) or [240..600]
      bodyHeight: number    // 0 (default 280) or [120..800]
    }
  ],
  viewport: {
    panX: number,
    panY: number,
    zoom: number            // clamped [0.1..3.0] in storage, [0.25..3.0] in engine
  }
}
```

- **Normalization (`normalizeCanvasLayout` in `src/lib/storage/domains/canvas.js`):**
  - Maps `data?.noteCards` (default `[]`), trims `noteId`, coerces numeric `x`, `y`, `width`, `bodyHeight`, filters out empty `noteId`, and deduplicates by `noteId` (first wins) so the same note cannot be duplicated in layout state.
- **Demo Mode (`src/lib/demo/demo-storage.js` & `seed-data.js`):**
  - `isLayout(v)` continues accepting layouts with `Array.isArray(v.cards) && Array.isArray(v.headers)` (and normalizes `noteCards: Array.isArray(v.noteCards) ? v.noteCards : []`).
  - `SEED_CANVAS_LAYOUT` includes 1–2 pinned seed notes so portfolio visitors see the Ideas + Notes spatial board immediately in Demo Mode.

### 3.4 `firestore.rules` Updates
```javascript
match /ideas/{ideaId} {
  // ...existing create/read/delete...
  allow update: if ownsResource(resource)
    && request.resource.data.userId == resource.data.userId
    && validStringLength(request.resource.data.text, 10000)
    && validArrayLength(request.resource.data.get('categories', []), 50)
    && validArrayLength(request.resource.data.get('tags', []), 100)
    && validStringLength(request.resource.data.get('promotedToNoteId', ''), 128);
}

match /canvasLayouts/{userId} {
  allow create: if isSignedIn()
    && userId == request.auth.uid
    && request.resource.data.userId == request.auth.uid
    && validArrayLength(request.resource.data.get('cards', []), 1000)
    && validArrayLength(request.resource.data.get('headers', []), 100)
    && validArrayLength(request.resource.data.get('noteCards', []), 500);
  allow read: if isSignedIn() && userId == request.auth.uid;
  allow delete: if isSignedIn() && userId == request.auth.uid;
  allow update: if isSignedIn()
    && userId == request.auth.uid
    && (!request.resource.data.keys().hasAny(['userId']) || request.resource.data.userId == request.auth.uid)
    && validArrayLength(request.resource.data.get('cards', []), 1000)
    && validArrayLength(request.resource.data.get('headers', []), 100)
    && validArrayLength(request.resource.data.get('noteCards', []), 500);
}
```
> **Deployment rule:** Rules changes are tested in `tests/rules/firestore.rules.test.js` first, deployed to `BOT-Dev` via `./deploy-backend.sh BOT-Dev`, and deployed to `prod` **only** with Will's explicit approval.

### 3.5 Cross-Page URL Deep-Link Contract (`src/lib/deep-links.js`)
Because BOT is a multi-page app (MPA), Track A (toast actions & note card click-through) and Track B (Command Palette results) navigate across pages via query parameters parsed by a shared `src/lib/deep-links.js` helper:

| Target URL | Behavior on Target Page Load |
| :--- | :--- |
| `/index.html?action=new-idea` | Focuses `#text` quick-capture input and scrolls top into view. |
| `/notes.html?note=<noteId>` | Resets `activeFolderId = null` ("All Notes" so folder filter cannot hide the target note), selects `<noteId>`, switches mobile panel to `'editor'`, and scrolls the list item into view. |
| `/notes.html?action=new-note` | Calls `createNote()` immediately after initial snapshot loads and focuses `#notesEditorTitle`. |
| `/canvas.html?focus=category:<name>` | Smoothly centers viewport on `.canvas-card[data-category="<name>"]` and focuses it. |
| `/canvas.html?focus=header:<id>` | Smoothly centers viewport on `.canvas-header[data-header-id="<id>"]` and selects/focuses it. |
| `/canvas.html?focus=note:<noteId>` | Smoothly centers viewport on `.canvas-note-card[data-note-id="<noteId>"]` and focuses it. |
| `/review.html?idea=<ideaId>` | Sets status filter to `'all'` if the target idea is archived, clears conflicting filters, scrolls `.idea-bubble[data-idea-id="<ideaId>"]` into view with a brief highlight pulse, and opens it in `#detailPane` on desktop (`>= 1024px`). |
| `/review.html?category=<name>` | Applies single-category filter `<name>` (clearing stale `review_category_filter_v1` override for this visit). |
| `/review.html?q=<query>` | Opens Review search input `#q` pre-filled with `<query>` and runs filter. |

After consuming a one-shot action parameter (`?action=new-idea`, `?action=new-note`, `?focus=...`), the page strips the consumed param with `window.history.replaceState(null, '', cleanUrl)` so browser refresh does not re-create duplicate notes or fight user panning.

---

## 4. Track A — Ideas ↔ Notes ↔ Canvas Bridge Design

```mermaid
flowchart LR
    I["Idea + Thread Comments"] -->|"Promote to Note"| N["Rich Note (notes/{id})"]
    I -.->|"promotedToNoteId"| N
    N -->|"Pin to Canvas"| C["Canvas Note Card (canvasLayouts.noteCards)"]
    C -->|"Open in Notes"| N
```

### 4.1 Promote Idea to Note (`src/lib/idea-promotion.js`)
- **Formatting pipeline (`buildNoteFromIdea(idea, comments)`):**
  1. **Title:** First non-empty line of `idea.text` (collapsed whitespace). If longer than 80 characters, truncated at word boundary + `…` (guaranteed ≤ 500 chars for `firestore.rules`). Fallback: `'Captured Idea'`.
  2. **Body HTML (escaped before tag assembly, then passed through `sanitizeNoteHtml`):**
     - Idea paragraphs: splits `idea.text` on `\n\n` into `<p>` blocks (single `\n` → `<br>`), with every text segment escaped via `escapeHtml`.
     - Source metadata line: `<p><em>Promoted from idea · ${dateStr}${categoriesSuffix}</em></p>`.
     - Thread comments section (when `comments.length > 0`, sorted oldest → newest):
       `<h2>Comments</h2><ul><li><strong>${timeLabel}:</strong> ${escapedCommentWithBreaks}</li>…</ul>`.
     - Guard total HTML length ≤ 99,500 chars (under the 100,000-char `firestore.rules` cap).
- **Execution (`promoteIdeaToNote({ idea, storage, archiveIdea = false, folderId = null })`):**
  1. If `idea.promotedToNoteId` already points to an existing note in `pageNotes`, the caller can jump straight to `/notes.html?note=${idea.promotedToNoteId}` (or confirm creating a fresh copy if the note was deleted).
  2. Fetches `const thread = await storage.comments.getAll(idea.id)`.
  3. Saves `const note = await storage.pageNotes.save({ title, content, folderId })`.
  4. Records `await storage.ideas.setPromotedNoteId(idea.id, note.id)` (and optionally `await storage.ideas.setArchived(idea.id, true)` if `archiveIdea` is enabled).
  5. Shows toast `"Promoted to Note"` with action `{ label: 'Open Note', onClick: () => location.assign('/notes.html?note=' + encodeURIComponent(note.id)) }`.
- **UI Placement:**
  - `renderIdeaBubble()` (`src/lib/idea-bubble.js`) adds a `.idea-promote` icon button (`data-promote-id="${id}"`, document-arrow SVG, `aria-label="Promote idea to note"` or `"Open promoted note"` with `.is-active` styling when `idea.promotedToNoteId` is set) inside `.idea-actions` next to Pin and Comments.
  - Shared delegated handler `wireIdeaPromote(container, { findIdea, storage })` wires Capture (`index.js`), Review (`review.js`), Canvas cards (`canvas-cards.js`), and Detail/Thread panes with zero duplicate logic.

### 4.2 Pin Note to Canvas (`src/js/canvas-notes.js` + `notes.html` + `canvas.html`)
- **From Notes Editor (`notes.html` / `src/js/notes.js`):**
  - Add `#pinNoteToCanvasBtn` (spatial grid/pin icon, `aria-label="Pin note to canvas"`) in `.notes-editor-actions` beside `#moveNoteBtn` and `#deleteNoteBtn`.
  - When clicked:
    - Calls `const layout = await canvas.load()`.
    - If `layout.noteCards.some(n => n.noteId === activeNoteId)`: shows toast `"Already on Canvas"` with action `"View on Canvas"` → `/canvas.html?focus=note:${id}`.
    - Otherwise computes a non-overlapping grid-snapped position near the current viewport center `(panX, panY, zoom)`, appends `{ noteId: activeNoteId, x, y, width: 320, bodyHeight: 280 }`, calls `await canvas.save(layout)`, updates button active state, and shows toast `"Pinned to Canvas"` with action `"Open Canvas"`.
- **From Canvas (`canvas.html` / `src/js/canvas.js`):**
  - Add `#addNoteBtn` (`"Add Note"`) to `.canvas-add-overlay` between `Add List` and `Header`, with an anchored `#canvasNoteMenu` (`md3-menu`) listing available notes (title + folder label, excluding notes already on canvas) with an inline filter input when `> 8` notes exist.
- **Canvas Note Card Component (`createNoteCardManager` in `src/js/canvas-notes.js`):**
  - Element `.canvas-note-card[data-note-id="<id>"]` (`role="region"`, `tabindex="0"`, `aria-label="${title} note"`).
  - Header: note icon + `.canvas-note-card__title` + `"Open ↗"` link button (`/notes.html?note=<id>`) + `×` remove-from-canvas button (unpins from canvas layout without deleting the Note itself).
  - Body: read-only `.canvas-note-card__body` rendering `sanitizeNoteHtml(note.content)` (with interactive checklist checkboxes optionally read-only on canvas, click-through to edit in Notes) + updated timestamp/folder pill.
  - Missing/deleted note resilience: if a `noteId` in `layout.noteCards` no longer exists in `pageNotes`, renders a compact `"Note was deleted"` card state with a `"Remove"` button (never crashes).
  - Full parity with category cards: header drag + grid snap, SE corner resize (`240–600px` width, `120–800px` bodyHeight), marquee & touch long-press group selection (`canvas-selection.js`), live `pageNotes.subscribe()` diff updates, keyboard movement/resize, and viewport culling.

---

## 5. Track B — Global Command Palette Design

### 5.1 Zero-Overhead Mount in `app-shell.js`
To preserve Phase 2's bundle split (especially `account.html` loading **0 kB** of Firestore on initial visit):
1. `initAppShell()` calls `initCommandPaletteShell({ page, window })` from a tiny `src/lib/command-palette-trigger.js` (~1.2 kB).
2. `initCommandPaletteShell`:
   - Injects a consistent Search button (`#commandPaletteBtn`, magnifying glass + `⌘K` kbd hint on desktop sidebar, icon button in mobile `.top-bar__controls` / Notes header / Canvas zoom bar).
   - Listens on `document` for `keydown` matching `(e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k'`.
   - On first trigger, dynamically imports `import('./command-palette.js')`, which in turn calls `getActiveStorage()` and opens the palette modal immediately (showing instant Quick Commands on frame 1 while storage snapshots resolve in `< 15ms` from memory/IndexedDB).

### 5.2 Search Scoring & Result Groups (`src/lib/command-search.js`)
Pure function `searchWorkspace(query, { ideas, notes, categories, canvasLayout, currentPage })`:
- **Empty query (`""`):** Shows **Quick Actions** (`New Idea`, `New Note`, `Toggle Theme`, page jumps excluding `currentPage`) + **Recent Notes / Pinned Ideas** (top 5).
- **Non-empty query:** Scores items using case-insensitive ranked matching:
  - `100` — exact match
  - `85` — prefix match on title / command / category
  - `70` — word-boundary prefix match (`"design"` matching `"System Design"`)
  - `55` — contiguous substring match in title / idea text / `#tag`
  - `40` — contiguous substring match in stripped note body (`htmlToText(note.content)`)
  - `25` — ordered fuzzy character subsequence match (capped to query length ≤ 32 to stay `O(N)`)
- Returns up to `20` results grouped into `Actions`, `Notes`, `Ideas`, `Categories`, and `Canvas`, each carrying `{ id, group, title, subtitle, badge, matchRanges, action: { type: 'navigate', url } | { type: 'run', fn } }`.

### 5.3 Modal UX & Accessibility
- Rendered once into `document.body` (`<div class="cmd-palette-backdrop">`).
- `role="dialog" aria-modal="true" aria-label="Search and commands"`.
- Search `<input role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="cmdPaletteListbox" aria-activedescendant="...">`.
- Keyboard contract:
  - `ArrowDown` / `ArrowUp`: cycles active option (wraps top ↔ bottom) and calls `scrollIntoView({ block: 'nearest' })`.
  - `Enter`: executes active option (`Cmd/Ctrl + Enter` opens URL results in a new tab on desktop).
  - `Escape` or backdrop click: closes dialog and restores focus to the exact element focused prior to opening.
  - `Tab` / `Shift+Tab`: trapped inside the dialog.
- Mobile / iOS adaptation: anchored near the top (`top: calc(env(safe-area-inset-top, 0px) + 12px)`) with `max-height: 55vh` (adapting to `window.visualViewport.height`) so the iOS software keyboard never covers the result list.

---

## 6. Track C — Canvas Accessibility & Performance Design

### 6.1 WCAG 2.2 AA Keyboard Navigation (`src/lib/canvas-keyboard.js`)
A pure, unit-tested keyboard controller wired into `src/js/canvas.js` alongside a dedicated screen-reader live region `<div id="canvasLiveAnnouncer" class="visually-hidden" role="status" aria-live="polite" aria-atomic="true"></div>` in `canvas.html`:

| Key Binding | Context | Action |
| :--- | :--- | :--- |
| `Tab` / `Shift+Tab` | Canvas items | Moves focus across headers, category cards, and note cards; auto-pans viewport (`engine.animateTo`) if the newly focused item lies outside the visible viewport inset. |
| `ArrowUp/Down/Left/Right` | Focused card / note card / header (or multi-selection) | Moves item(s) by **1 grid step (`40px`)**, snaps, triggers `debouncedSave()`, auto-pans if near viewport edge, and announces new coordinates in `#canvasLiveAnnouncer`. |
| `Shift + ArrowKeys` | Focused item (or multi-selection) | Moves item(s) by **5 grid steps (`200px`)**. |
| `ArrowKeys` (`Shift+ArrowKeys`) | `#canvasViewport` focused | Pans the canvas viewport by `80px` (`240px` with `Shift`). |
| `Alt + ArrowLeft/Right` | Focused category card or note card | Resizes card `width` by `±40px` within `[240, 600]` and announces new width. |
| `Alt + ArrowUp/Down` | Focused category card or note card | Resizes card `bodyHeight` by `±40px` within `[120, 800]` and announces new height. |
| `Enter` | Focused `.canvas-header` | Enters inline header text edit mode (`contentEditable = 'true'`). |
| `Enter` | Focused `.canvas-note-card` | Navigates to `/notes.html?note=<noteId>` to edit note. |
| `Delete` / `Backspace` | Focused item (`e.target === itemEl`, not editing text) | Removes category/note card from canvas (or deletes header) and moves focus to the nearest remaining item or `#addCategoryBtn`. |
| `+` or `=` / `-` / `0` | Anywhere on Canvas outside text inputs (no `Cmd/Ctrl`) | Zooms in (`+10%`), zooms out (`-10%`), or resets zoom (`100%`). |
| `Escape` | Canvas | Priority order: closes open menu/thread panel → exits inline edit → clears multi-selection → unfocuses active card/header. |

### 6.2 Trackpad Pan-vs-Pinch-Zoom Classifier (`src/lib/canvas-wheel.js`)
Fixes the current `canvas-engine.js` `onWheel` behavior where two-finger macOS trackpad scrolling unexpectedly zooms instead of panning:
1. **Pinch-to-zoom & modifier zoom (`e.ctrlKey || e.metaKey`):** Always zooms smoothly around cursor `(clientX, clientY)` using exponential scaling `newZoom = clamp(zoom * Math.exp(-e.deltaY * 0.01), 0.25, 3.0)` — **even when hovering over a card**, preventing macOS Safari/Chrome from zooming the whole browser UI.
2. **Card inner scroll (`!e.ctrlKey && !e.metaKey` over `.canvas-card__body` or `.canvas-note-card__body`):** If the card body has scrollable overflow (`scrollHeight > clientHeight`) in the scroll direction, lets native scrolling proceed without moving the canvas.
3. **Two-finger pan (`!e.ctrlKey && !e.metaKey` on canvas or non-scrollable card):** Pans the canvas (`panX -= e.deltaX`, `panY -= e.deltaY`).
4. **Safari `GestureEvent` guard:** Calls `e.preventDefault()` on `gesturestart` / `gesturechange` inside `viewportEl` so iPadOS/macOS WebKit does not fight pointer/wheel pinch handlers.

### 6.3 Spatial Viewport Culling (`src/lib/canvas-culling.js`)
To sustain 60fps pan/zoom on iOS `WKWebView` with 100–300+ cards/notes (3,000–5,000+ inner DOM nodes):
- **Frustum Math (`computeVisibleItemIds`):**
  Given `{ panX, panY, zoom }`, `{ width: vw, height: vh }`, and `overscanPx = 320`:
  $$\text{minX} = \frac{-\text{panX} - \text{overscanPx}}{\text{zoom}}, \quad \text{maxX} = \frac{\text{vw} - \text{panX} + \text{overscanPx}}{\text{zoom}}$$
  $$\text{minY} = \frac{-\text{panY} - \text{overscanPx}}{\text{zoom}}, \quad \text{maxY} = \frac{\text{vh} - \text{panY} + \text{overscanPx}}{\text{zoom}}$$
  An item `{ id, x, y, width, height }` intersects the active frustum iff `x + width >= minX && x <= maxX && y + height >= minY && y <= maxY`.
- **Shell-Preserving Dehydration Strategy:**
  - Activation threshold: culling activates automatically when total canvas items `>= 40` (or can be forced in tests via `cullingThreshold`). Below 40 items, all items remain hydrated.
  - **Never culled:** Any item that is currently `:focus` / `.is-focused`, `.is-selected` (marquee/group drag), `.is-dragging`, `.is-resizing`, or contains an open inline editor.
  - **Dehydrated state (`data-culled="true"`):** The outer `.canvas-card` / `.canvas-note-card` shell stays in `#canvasSurface` at `translate(x, y)` with its last measured `offsetWidth` and `offsetHeight` locked via inline `minHeight`, while its heavy `.canvas-card__body` / `.canvas-note-card__body` subtree is detached (and swipe listeners cleaned up).
    - *Why keep the outer shell?* Screen readers, `Tab` focus order, and marquee lasso selection continue to see every item on the board! As soon as a user `Tab`s to a culled shell or pans within `320px` of it, the culler rehydrates its body in a single `requestAnimationFrame` batch.

---

## 7. Track D — iOS App Store Readiness Architecture (Capacitor 8 + SwiftPM)

### 7.1 Native + Web Authentication Architecture
`ios/App/CapApp-SPM/Package.swift` manages Capacitor 8 plugins via **Swift Package Manager** (minimum deployment target iOS 15).

```mermaid
sequenceDiagram
    participant UI as signin.html (WebView)
    participant AuthJS as src/lib/auth.js
    participant CapPlugin as @capacitor-firebase/authentication
    participant iOS as Native ASAuthorization / GoogleSignIn
    participant FBWeb as Firebase JS SDK (Auth + Firestore IndexedDB)

    UI->>AuthJS: signInWithApple() / signInWithGoogle()
    alt Native iOS (Capacitor.isNativePlatform())
        AuthJS->>CapPlugin: signInWithApple({ skipNativeAuth: true })
        CapPlugin->>iOS: Present native iOS sheet (Face ID / Touch ID)
        iOS-->>CapPlugin: idToken + rawNonce (or Google idToken + accessToken)
        CapPlugin-->>AuthJS: credential tokens
        AuthJS->>FBWeb: signInWithCredential(auth, OAuthProvider / GoogleAuthProvider)
        FBWeb-->>UI: Authenticated Firebase User (IndexedDB persisted)
    else Web Browser (PWA)
        AuthJS->>FBWeb: signInWithPopup(auth, provider)
        FBWeb-->>UI: Authenticated Firebase User
    end
```

1. **Firebase JS Auth Initialization (`src/lib/auth.js`):**
   - On `isCapacitor() === true`: calls `initializeAuth(app, { persistence: indexedDBLocalPersistence })` instead of `getAuth(app)` (which loads browser popup/iframe redirect resolvers that stall on `capacitor://` origins).
   - Removes the legacy `signInWithRedirect` / `getRedirectResult` Capacitor branch.
2. **Sign in with Apple (App Store Guideline 4.8) + Web Parity:**
   - Exposes `signInWithApple()` alongside `signInWithGoogle()` in `src/lib/auth.js`.
   - Captures Apple's one-time `displayName` on initial authorization and persists it via `updateProfile(user, { displayName })` if `user.displayName` is empty.
   - Works on **Web** too (`signInWithPopup(auth, new OAuthProvider('apple.com'))`) once Apple provider is enabled in Firebase Auth, so users who register via Sign in with Apple on iOS can also sign in on desktop web.
   - `signin.html` displays **Continue with Apple** and **Continue with Google** buttons with equal visual hierarchy per Apple Human Interface Guidelines.
3. **In-App Account & Data Deletion (App Store Guideline 5.1.1(v)):**
   - Apple rejects any app with account sign-in that lacks an in-app account deletion flow.
   - `account.html` + `src/lib/account-deletion.js` adds a **"Delete Account"** danger section with a two-step confirmation dialog (`showConfirmDialog` requiring explicit confirmation).
   - Execution order:
     1. Re-verify recent auth (if `deleteUser` later throws `auth/requires-recent-login`, prompts fresh native/popup re-authentication via `reauthenticateWithCredential` / `reauthenticateWithPopup`, then retries).
     2. Deletes all Firestore user data in batches (`ideas` + each idea's `comments` subcollection, `notes`, `noteFolders`, `categorySettings`, `canvasLayouts/{uid}`, `todos`).
     3. Calls Firebase Auth `deleteUser(currentUser)` (and `FirebaseAuthentication.signOut()` on native).
     4. Clears all `localStorage`, `sessionStorage`, and Firestore IndexedDB persistence (`signOutAndClear`) and redirects to `/signin.html`.

### 7.2 `capacitor.config.json`, `Info.plist`, Entitlements & Privacy Manifest
1. **`capacitor.config.json`:**
   - **Remove `"limitsNavigationsToAppBoundDomains": true`:** Without a matching `WKAppBoundDomains` whitelist in `Info.plist` (which rejects wildcards and caps at 10 domains), iOS `WKWebView` blocks cross-origin requests to Firebase Auth/Firestore APIs. Because BOT bundles all app HTML/JS/CSS locally in `dist/`, standard Capacitor navigation rules (`allowNavigation`) are safer and compatible with Firebase IndexedDB + WebSockets.
   - **Change `"contentInset": "always"` → `"automatic"` (or remove):** Prevents double safe-area offsetting against CSS `env(safe-area-inset-*)` with `viewport-fit=cover`.
   - **Add `plugins.FirebaseAuthentication`:**
     ```json
     "FirebaseAuthentication": {
       "skipNativeAuth": true,
       "providers": ["apple.com", "google.com"]
     }
     ```
2. **`ios/App/App/Info.plist`:**
   - Add `CFBundleURLTypes` entry for `$(PRODUCT_BUNDLE_IDENTIFIER)` (`com.bot.bucketofthoughts`) and placeholder/documented `REVERSED_CLIENT_ID` from `GoogleService-Info.plist` (`com.googleusercontent.apps.<CLIENT_ID>`).
   - Add `<key>ITSAppUsesNonExemptEncryption</key><false/>` so TestFlight builds skip manual export-compliance gating.
3. **`ios/App/App/App.entitlements`:**
   - Declare `com.apple.developer.applesignin` = `["Default"]` and reference it via `CODE_SIGN_ENTITLEMENTS` in `App.xcodeproj`.
4. **`ios/App/App/PrivacyInfo.xcprivacy` (Apple Required Reason APIs — ITMS-91053):**
   - `NSPrivacyTracking`: `false`, `NSPrivacyTrackingDomains`: `[]`.
   - `NSPrivacyAccessedAPITypes`:
     - `NSPrivacyAccessedAPICategoryUserDefaults` (`CA92.1`)
     - `NSPrivacyAccessedAPICategoryFileTimestamp` (`C617.1`)
     - `NSPrivacyAccessedAPICategoryDiskSpace` (`E174.1`)
     - `NSPrivacyAccessedAPICategorySystemBootTime` (`35F9.1`)
   - `NSPrivacyCollectedDataTypes`: User ID, Email Address, Name, and Other User Content (ideas/notes/canvas) — linked to user, **not** used for tracking, purpose `AppFunctionality`.

### 7.3 Native Haptics & Safe-Area Polish
- **`src/lib/haptics.js`:** Wraps `@capacitor/haptics` (`impact`, `selectionChanged`, `notification`) behind `isNativePlatform()` checks so Web and Vitest `jsdom` execute as zero-throw no-ops.
- Trigger points:
  - Swipe-to-archive threshold crossed (`selectionChanged`) and archive committed (`impact('medium')`).
  - Idea pin toggle & priority dot cycle (`impact('light')`).
  - Canvas drag drop grid-snap & touch long-press multi-select (`impact('light')` / `selectionChanged`, replacing raw `navigator.vibrate(10)` which is unsupported on iOS Safari/`WKWebView`).
- **Safe-area & touch-target check:** Ensures mobile 6-item bottom navigation bar, Notes formatting toolbar (when iOS keyboard raises `visualViewport`), Canvas floating buttons, and Command Palette dialog respect `env(safe-area-inset-*)` and maintain ≥ `44×44pt` hit areas.

### 7.4 Separation of Automated Code Work vs Manual Console Steps (Will)
Code and configuration files can be authored and unit-tested locally without credentials, while the following external console setups require Will's account access before running on a physical iPhone or submitting to TestFlight:
1. **Apple Developer Portal:** Enable **Sign in with Apple** capability on App ID `com.bot.bucketofthoughts`; create a Services ID + Private Key (`.p8`) if enabling Sign in with Apple on Web (`bucket0f-thoughts.firebaseapp.com`).
2. **Firebase Console (`bucket0f-thoughts` prod & `device-dev-1-c0700` BOT-Dev):**
   - Enable **Apple** sign-in provider under *Authentication → Sign-in method*.
   - Register iOS app `com.bot.bucketofthoughts` (with Apple Team ID & App Store ID), download **`GoogleService-Info.plist`**, place it at `ios/App/App/GoogleService-Info.plist`, and paste its `REVERSED_CLIENT_ID` into `ios/App/App/Info.plist` `CFBundleURLSchemes`.
3. **Xcode (`npm run cap:open`):** Select Apple Developer Team under *Signing & Capabilities*, confirm *Sign in with Apple* capability is active, verify `GoogleService-Info.plist` and `PrivacyInfo.xcprivacy` are in *Copy Bundle Resources*, and archive for TestFlight.
4. **App Store Connect:** Privacy Nutrition Labels matching `PrivacyInfo.xcprivacy`, screenshots, support URL, privacy policy URL, and reviewer demo credentials (or note pointing reviewers to `"Try Demo"` + Sign in with Apple).

---

## 8. Product & UX Decisions for Will to Confirm

Before executing Phase 3, please confirm or adjust these recommended defaults:

| # | Track | Question | Recommended Default | Alternatives |
| :--- | :--- | :--- | :--- | :--- |
| **D1** | Track A | When a user clicks **"Promote Idea to Note"**, what should happen to the original Idea? | **Keep the Idea active**, mark `promotedToNoteId` (changing the button tooltip/state to *"Open promoted note"*), and show a toast with an **"Open Note"** button. | Auto-archive the source Idea upon promotion (with Undo), or prompt every time. |
| **D2** | Track A | Should Canvas Note Cards render as **read-only rich previews** (click `"Open ↗"` or press `Enter` to edit in Notes) or allow **inline `contenteditable` editing** directly on Canvas? | **Read-only rich preview with 1-click `"Open in Notes ↗"`** (avoids competing `contenteditable` auto-savers, mobile toolbar clutter, and zoom-scaled cursor bugs on Canvas). | Full inline rich-text editing inside Canvas Note Cards. |
| **D3** | Track B | Should **Sign in with Apple** also appear on the **Web** sign-in page (`signin.html`), or **only inside the iOS Capacitor app**? | **Show on both iOS and Web** (requires configuring Apple Services ID `.p8` key in Firebase Auth so iOS Apple-ID users can also log in from desktop browsers). | Show `#appleSignInBtn` only when `Capacitor.isNativePlatform()` is true (zero Apple Web Services ID setup needed). |
| **D4** | Track C | How should a **physical mouse scroll wheel** behave on Canvas? | **Two-finger trackpad / unmodified wheel pans; `Ctrl/Cmd + Wheel` & trackpad pinch zooms** (matches Figma, Miro, and Apple Freeform). | Auto-detect discrete mouse wheel (`deltaMode === 1`) to zoom while smooth trackpad (`deltaMode === 0`) pans. |
| **D5** | Track D | iOS home-screen display name (`CFBundleDisplayName` in `Info.plist`, currently `"BOT"`): keep `"BOT"` or change? | **Keep `"BOT"`** on the home screen icon (never truncates under iOS icon labels) while App Store listing title is **"Bucket of Thoughts"**. | Change `CFBundleDisplayName` to `"Thoughts"` or `"Bucket of Thoughts"`. |
| **D6** | Task 0 | Prerequisites for Carryover Tasks 0.1 & 0.2: ready to install OpenJDK (`brew install --cask temurin`) and is PR #6 (`chore/functions-sdk-upgrade`) merged? | Run Task 0.1 if `java -version` succeeds and Task 0.2 if PR #6 is merged; otherwise skip and keep non-blocking for Tracks A–D. | Block Phase 3 branch start until both prerequisites are ready. |

---

## 9. Verification & Testing Matrix

- **Unit & Integration (`npm test` — Vitest + `jsdom`):**
  - `tests/storage/categories.test.js` & `tests/storage/canvas.test.js`: palette deletion authority, `visible: false` rename preservation, no empty docs, cross-store canvas category rename & merge deduplication, `noteCards` normalization.
  - `tests/storage/active-storage.test.js` & `tests/lib/no-direct-storage-imports.test.js`: lazy dynamic import isolation (no Firestore boot in Demo Mode).
  - `tests/lib/idea-promotion.test.js`: HTML escaping, comment ordering, title truncation, 100k limit, duplicate promotion link, demo + prod parity.
  - `tests/lib/command-search.test.js` & `tests/lib/command-palette.test.js`: fuzzy ranking, XSS-safe highlight ranges, keyboard combobox navigation, focus restoration, deep-link generation.
  - `tests/lib/deep-links.test.js`: query parsing and URL cleanup for Notes, Canvas, Review, and Capture.
  - `tests/lib/canvas-keyboard.test.js`, `tests/lib/canvas-wheel.test.js`, `tests/lib/canvas-culling.test.js`: grid movement (`40px` / `200px`), resize clamping, `aria-live` strings, trackpad pan vs `ctrlKey` pinch zoom, frustum culling math & shell preservation for focused/selected cards.
  - `tests/lib/native-auth.test.js`, `tests/lib/account-deletion.test.js`, `tests/lib/haptics.test.js`: mocked `@capacitor-firebase/authentication` Apple/Google credential handoff, Apple first-login `displayName` persistence, multi-collection account wipe, and web no-op haptics.
- **Firestore Security Rules (`npm run test:rules`):** Emulator validation for `noteCards` size limits (`<= 500`), `promotedToNoteId` length (`<= 128`), and account deletion permissions.
- **Production Bundle & Build Check (`npm run build`):** Verify `signin.html` and `account.html` initial chunks still exclude `vendor-firestore`, and `dist/sw.js` precaches all new hashed chunks.
- **iOS Native Sync (`npm run cap:sync`):** Verify `ios/App/CapApp-SPM/Package.swift` resolves `@capacitor-firebase/authentication` and `@capacitor/haptics` cleanly and builds in Xcode without warnings.
