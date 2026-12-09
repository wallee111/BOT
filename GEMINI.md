# Bucket of Thoughts (BOT) — Project Architecture & Developer Notes

> **Last updated:** 2026-12-09 (Phase 3 Product & iOS App Store readiness complete)

## 1. Project Overview

**Bucket of Thoughts (BOT)** is an offline-first idea capture, Apple-Notes-style rich notes, and spatial freeform canvas application built for Web (PWA on Firebase Hosting) and iOS (Capacitor 8).

- **Production Firebase Project:** `bucket0f-thoughts` (alias `prod`)
- **Dev Firebase Project:** `device-dev-1-c0700` (alias `BOT-Dev`)
- **Web Firebase config:** `src/lib/firebase-config.js` reads `VITE_FIREBASE_*` from `.env.production` (`npm run build`: Hosting and iOS, prod) or `.env.development` (`npm run dev`, BOT-Dev). Vitest also uses the BOT-Dev values. The old `development` alias in `.firebaserc` (it pointed to prod) is removed.
- **iOS Bundle ID:** `com.bot.bucketofthoughts`

## 2. Current Stack & Repository Layout

### Primary App (Root — Vanilla JS Multi-Page App)
- **Build & Test:** Vite `7.2.7`, Vitest `3.2.4` (`jsdom`), Tailwind CSS `3.4` + custom Material Design 3 CSS tokens (`#18182d` dark base, `#ffca28` primary accent), DOMPurify `3.4`.
- **HTML Entry Points (auto-discovered by `vite.config.js`):**
  - `index.html` → `src/js/index.js` — Quick-capture bar + Pinned / Feed / Hidden dashboard
  - `review.html` → `src/js/review.js` — Search, multi-category filter, status filter, priority/date sort
  - `categories.html` → `src/js/categories.js` — Category rename, color picker, feed visibility toggle, pie-chart breakdowns
  - `canvas.html` → `src/js/canvas.js` (+ `canvas-engine.js`, `canvas-cards.js`, `canvas-headers.js`, `canvas-notes.js`, `canvas-selection.js`, `canvas-overlay-drag.js`, `src/lib/canvas-wheel.js`, `src/lib/canvas-keyboard.js`, `src/lib/canvas-culling.js`) — Infinite pan/zoom spatial board of category lists, pinned rich notes, and headers with WCAG 2.2 AA keyboard controls and frustum culling
  - `notes.html` → `src/js/notes.js` (+ `src/lib/idea-promotion.js`) — Three-panel (desktop) / drill-down (mobile) rich-text Notes & Folders editor with Idea → Note promotion and Pin to Canvas
  - `account.html` → `src/js/account.js` (+ lazy `src/lib/account-deletion.js`) — User email display, theme switch, sign-out, and App Store Guideline 5.1.1(v) in-app account & data deletion
  - `signin.html` → `src/js/signin.js` (+ `src/lib/native-auth.js`) — Native iOS & Web Sign in with Apple + Google OAuth sign-in + "Try Demo" entry
  - `demo.html` — Portfolio demo landing page (`sessionStorage.bot_demo_mode = 'true'`)
- **Global Shell & Search (`src/lib/`):** `app-shell.js`, `deep-links.js`, `command-palette-trigger.js` + lazy `command-palette.js` & `command-search.js` (`Cmd/Ctrl+K` fuzzy search across Ideas, Notes, Categories, Canvas, and Quick Actions), `haptics.js` (`@capacitor/haptics`).

### Domain Data Layer (`src/lib/storage/`)
Decomposed from the legacy `src/lib/storage.js` monolith into a dependency-injected factory (`createStorage(deps)`):
- `src/lib/storage/index.js` — Production wiring using `initializeFirestore` with `persistentLocalCache` + `persistentMultipleTabManager()`. Listens for `bot:write-failed` events and replays any legacy `ideas_mutation_queue_v1` entries once on startup.
- `src/lib/storage/domain-store.js` — Generic collection store (`subscribe`, `getAll`, `getCached`, `save`, `update`, `delete`) backed by Firestore SDK's IndexedDB cache + in-memory cache.
- `src/lib/storage/write-runner.js` — Fire-and-forget optimistic executor wrapper around Firestore SDK writes.
- `src/lib/storage/domains/`:
  - `ideas.js` (`ideas` collection)
  - `categories.js` (`categorySettings` collection + localStorage palette cache)
  - `canvas.js` (`canvasLayouts/{userId}` document, 1500ms debounced save)
  - `comments.js` (`ideas/{ideaId}/comments` subcollection; UI controller in `src/js/comments.js`)
  - `page-notes.js` (`notes` collection, sanitized via `src/lib/sanitize.js`)
  - `note-folders.js` (`noteFolders` collection, cascades folder delete to `folderId: null` on notes)
  - `todos.js` (`todos` collection — morning/afternoon/evening slots; UI currently archived off `index.html`, module preserved in `src/js/todos.js`)
- `src/lib/demo/` — `demo-mode.js`, `demo-storage.js`, `seed-data.js` (in-memory mock matching `createStorage` API).

### Backend & Secondary Directories
- `firestore.rules` & `firestore.indexes.json` — User-scoped security rules and composite indexes.
- `functions/` — Firebase Cloud Functions v2 Express API (`exports.api`) authenticated via `X-API-Key` (`API_KEY` and `OWNER_USER_ID` secrets) for external AI/tool access to `ideas` and `categories`.
- `ios/` — Capacitor 8 Xcode project.
- `react-app/`, `BucketofThoughts/`, `Front-end-dev/` and `run-bot-agent.sh` — moved on 2026-12-08 to the local `experimental` branch (not pushed). Restore with `git checkout experimental -- <path>`.

## 3. Commands

```bash
npm run dev              # Start Vite dev server on :5173 (uses BOT-Dev)
npm test                 # Run Vitest unit suite (247 tests across 37 files)
npm run test:rules       # Run Firestore security rules unit tests in the local emulator (OpenJDK 27)
npm run build            # Build MPA into dist/ and stamp build ID into dist/sw.js (dist/ is not in Git; `firebase deploy --only hosting` runs this build first)
(cd functions && npm test) # Run Jest tests for Cloud Functions API (13 tests across 4 files)
./deploy-backend.sh <BOT-Dev|prod> # Deploy Firestore rules & indexes safely
npm run cap:sync         # Build web assets and sync to ios/ (Capacitor 8 SwiftPM)
```

## 4. Working Tree State & Active Known Issues (2026-12 Audit)

> **Current Branch:** `phase-3-product-ios` (merged `phase-1-data-layer`, `chore/functions-sdk-upgrade`, and `phase-2-hygiene` into local `main` first). All Phase 1, Phase 2 (including carryovers 14 & 15), and Phase 3 tasks are complete and verified locally. No changes have been pushed or deployed to Firebase yet.

### Priority Bugs to Fix Next
1. ✅ Fixed (Phase 1 Task 1) **Canvas Firestore `create` fails silently (`src/lib/storage/domains/canvas.js` vs `firestore.rules`):** `canvas.save()` writes `normalized` without `userId`, violating `request.resource.data.userId == request.auth.uid` in `firestore.rules` on initial document creation, while `catch {}` swallows the `PERMISSION_DENIED` error.
2. ✅ Fixed (Phase 1 Task 2 — rules deploy pending: BOT-Dev and prod) **Category document ID collision & missing `userId` on rename (`src/lib/storage/domains/categories.js`):** `categoryDocId` uses only the category name (`categorySettings/work`) in a top-level collection instead of scoping by `userId`, causing multi-user collisions that trip `firestoreAllowed = false`. `renameCategory()` also omits `userId` on `setDoc` and reads potentially non-existent docs (rejected by `ownsResource`).
3. **Notes page auth-guard crash & frozen `updatedAt` (`src/js/notes.js`, `src/lib/storage/domains/page-notes.js`):**
   - ✅ Fixed (Phase 1 Task 4) `ensureAuthSession({ requireAuth: true })` throws `Error('AUTH_REQUIRED')` when logged out, which `notes.js` does not `try/catch` (fails to redirect to `/signin.html`).
   - ✅ Fixed (Phase 1 Task 3) `scheduleSave()` spreads `{ ...note }` (preserving old `updatedAt`), and `page-notes.js` uses `note.updatedAt ?? now`, so `updatedAt` never advances on edit.
   - ✅ Fixed (Phase 1 Task 4) `notes.js` is missing theme toggle listeners and `beforeunload` save flushing, and `notes.html` swaps the mobile bottom-nav order of `Canvas` and `Notes`.
4. **Demo Mode leaks & resets (`src/js/canvas-cards.js`, `src/js/category-dropdown.js`, `src/lib/demo/demo-storage.js`, `src/js/signin.js`):**
   - ✅ Fixed (Phase 1 Task 6) `canvas-cards.js` and `category-dropdown.js` import production `storage` directly instead of `activeStorage`.
   - ✅ Fixed (Phase 1 Task 7) `demo-storage.js` is purely in-memory, so every MPA page navigation wipes user edits back to seed data (should persist to `sessionStorage`).
   - ✅ Fixed (Phase 1 Task 8) `signin.js` never calls `exitDemo()`, trapping users in Demo Mode after signing in.
5. ✅ Fixed (Phase 1 Task 5) **Comments `skipFirst` drops remote updates (`src/lib/storage/domains/comments.js`):** When `localStorage` has cached comments, `skipFirst = true` discards the initial `onSnapshot` from Firestore, hiding remote additions/deletions.
6. ✅ Fixed (sign-out: Phase 1 Task 9; bundle splitting: Phase 2 Task 5) **Sign-out cache cleanup & bundle splitting (`src/js/account.js`, `vite.config.js`):** Sign-out leaves `canvas_layout_v1` and `comments_v1_cache` behind; `vite.config.js` `manualChunks` pulls shared code into a 99 kB `canvas` chunk preloaded on every page (even `signin.html`).

### Phase 2 — Hygiene (branch `phase-2-hygiene`, plan `docs/superpowers/plans/2026-12-08-audit-phase-2-hygiene.md`)
1. ✅ `dist/` is not in Git; `firebase deploy --only hosting` builds first (Task 1).
2. ✅ Inline edits derive hashtags from the new text on every page; Review uses live category updates, no 30 s poll (Task 2, §4.5).
3. ✅ Categories page counts every category of an idea (Task 3, §4.4).
4. ✅ `#text` allows 10 000 characters; `signin.html` applies the saved theme (Task 4, §4.6).
5. ✅ `signin.html` loads no Firestore or canvas code; the service worker precaches every page and hashed asset (Task 5, §4.7, §4.8).
6. ✅ Sign-out reaches other open tabs; Canvas ignores another user's local layout; Account loads Firestore only when needed (Task 6, Phase 1 review M2/M3/M5/M6).
7. ✅ One app shell (`src/lib/app-shell.js`) for the auth guard, demo banner, theme and `#sidebarSync` status on every page (Task 7).
8. ✅ One nav order on every page; Categories is the 6th bottom-nav item (Task 8).
9. ✅ One idea bubble and inline editor (`src/lib/idea-bubble.js`) for Capture, Review and Canvas (Task 9).
10. ✅ Note saves run one at a time (`src/lib/serial-saver.js`); unload-flush comments say "best effort" (Task 10, Phase 1 review M4/M7).
11. ✅ Old root notes are in `docs/archive/` (Task 11).
12. ✅ `react-app/`, `BucketofThoughts/`, `Front-end-dev/`, `run-bot-agent.sh` are on the local `experimental` branch (Task 12).
13. ✅ Firebase web config comes from `.env.production` / `.env.development`; `npm run dev` uses BOT-Dev (Task 13, §4.9).
14. ✅ Firestore rules unit tests across all collections in the emulator (Phase 3 Task 0.3 / carryover Task 14).
15. ✅ Cloud Functions schema parity (`priority: ''`, primary `category`, hashtag extraction, user-scoped `categorySettings` doc IDs) and Hosting `/api/**` rewrite (Phase 3 Task 0.4 / carryover Task 15, §4.10).

### Phase 3 — Product & iOS App Store Readiness (branch `phase-3-product-ios`, plan `docs/superpowers/plans/2026-12-08-audit-phase-3-product-ios.md`)
1. ✅ Post-Phase-2 audit bugfixes (`getPalette()` deleted-color resurrection, `renameCategory` `visible: false` + canvas card rename/dedup, dynamic Demo vs. Prod storage split + `onDomReady`) (Tasks 0.1–0.2).
2. ✅ Track A — Ideas ↔ Notes ↔ Canvas bridge: cross-page URL deep links (`src/lib/deep-links.js`), XSS-safe Promote Idea + Thread Comments → Rich Note (`src/lib/idea-promotion.js`), and Pin Rich Note → Spatial Canvas (`src/js/canvas-notes.js`, `canvasLayouts.noteCards`) (Tasks 1–5).
3. ✅ Track B — Global `Cmd/Ctrl + K` Command Palette & mobile search button across all pages (`src/lib/command-search.js`, `src/lib/command-palette-trigger.js`, lazy `src/lib/command-palette.js`) preserving zero-Firestore initial bundles on `signin.html` and `account.html` (Tasks 6–7).
4. ✅ Track C — Canvas UX, WCAG 2.2 AA keyboard controls, and performance: Figma/Freeform trackpad pan vs. pinch-zoom (`src/lib/canvas-wheel.js`), keyboard movement/resize/delete/zoom/auto-pan/live announcements (`src/lib/canvas-keyboard.js`), and 320px-overscan viewport frustum culling for 100–300+ card boards (`src/lib/canvas-culling.js`) (Tasks 8–10).
5. ✅ Track D — iOS App Store readiness: native + web Sign in with Apple & Google Sign-In (`@capacitor-firebase/authentication`, `src/lib/native-auth.js`), Guideline 5.1.1(v) in-app account & Firestore data deletion (`src/lib/account-deletion.js`), `@capacitor/haptics` tactile feedback (`src/lib/haptics.js`), and `capacitor.config.json` + `Info.plist` + `App.entitlements` + `PrivacyInfo.xcprivacy` synced into `CapApp-SPM` (Tasks 11–14).

## 5. Changelog

Audit source: `docs/audits/2026-12-08-codebase-audit.md`. Plan: `docs/superpowers/plans/2026-12-08-audit-phase-1-stabilize.md`.

- 2026-12-08 — refactor(storage): finish write-runner migration and rename thread-notes to comments — audit ref: Roadmap P1.1
- 2026-12-08 — feat(capture): replace capture FAB with quick-capture bar and load theme-init externally — audit ref: none (open work)
- 2026-12-08 — build: rebuild dist for the write-runner migration — audit ref: none (open work)
- 2026-12-08 — fix(canvas): include userId in layout writes and flush pending save on pagehide — audit ref: Critical #1
- 2026-12-08 — fix(categories): scope settings doc ids by user and include userId on rename — audit ref: Critical #2 — rules compiled (dry run); BOT-Dev and prod rules deploy pending (Will runs ./deploy-backend.sh)
- 2026-12-08 — fix(notes): advance updatedAt on edit and keep it on folder moves — audit ref: Critical #3.2
- 2026-12-08 — fix(notes): redirect when signed out, wire theme toggle, flush save on pagehide, fix nav order — audit ref: Critical #3.1, #3.3, Medium §4.3
- 2026-12-08 — fix(comments): apply the first Firestore snapshot and wait for auth before listening — audit ref: Medium §4.1
- 2026-12-08 — fix(demo): route every page through getActiveStorage so demo never touches Firestore — audit ref: Critical #4.1 (also categories.js + categories.html demo bounce)
- 2026-12-08 — fix(categories): stop shadowing the ideas store in loadData — audit ref: none (found during Phase 1 Task 6 verification)
- 2026-12-08 — fix(demo): persist demo state in sessionStorage and add a Reset demo button — audit ref: Critical #4.2
- 2026-12-08 — fix(demo): exit demo mode on sign-in and show Sign in in place of Account — audit ref: Critical #4.3
- 2026-12-08 — fix(auth): clear all per-user caches and Firestore persistence on sign-out — audit ref: Medium §4.2, Roadmap P1.3
- 2026-12-08 — build: rebuild dist for Phase 1 audit fixes — audit ref: none
- 2026-12-08 — Phase 1 complete (98 Vitest tests, 8 Jest tests, build OK). **Pending (Will):** deploy `firestore.rules` (categorySettings delete rule, Task 2) with `./deploy-backend.sh BOT-Dev`, then `prod`; signed-in browser checks for canvas save, notes save, and sign-out.
- 2026-12-08 — fix(categories): migrate legacy docs without a prior read and let scoped docs win — audit ref: final review I1 (Critical #2 follow-up)
- 2026-12-08 — fix(auth): keep unsynced offline writes on sign-out and never hang the redirect — audit ref: final review I2 + M2
- 2026-12-08 — fix(demo): fall back to seed data when saved demo state has the wrong shape — audit ref: final review I3
- 2026-12-08 — fix(notes): save the edited note, not the one on screen, when switching notes — audit ref: final review I4
- 2026-12-08 — fix(demo): rename the category on ideas when a demo visitor renames it — audit ref: final review I5
- 2026-12-08 — build: rebuild dist for final-review fixes — audit ref: none
- 2026-12-08 — Final review follow-ups deferred to Phase 2: open Canvas tab can re-write the previous user's layout after sign-out in another tab (stamp local layout with uid); unload flush is best-effort; account.html now loads the Firestore module; `review_category_filter_v1` survives sign-out; notes `isSaving` overlap; other open tabs stop syncing when sign-out clears the offline cache.
- 2026-12-08 — chore(functions): move the Cloud Functions runtime to Node.js 24 — audit ref: none (Node.js 20 decommissioned 2026-10-30 blocked deploys); Firestore rules + indexes deployed to prod by Will
- 2026-12-08 — chore(functions): upgrade firebase-functions 6.6.0 → 7.4.0 and firebase-admin 12.7.0 → 14.6.0 — audit ref: none (deploy warned about an outdated firebase-functions); no code changes needed (modular imports, v2 onRequest, params secrets); 8 Jest tests green; prod functions dry run OK; not deployed
- 2026-12-08 — build: stop tracking dist/ and build before every hosting deploy — audit ref: Roadmap P2.3 (Phase 2 plan: docs/superpowers/plans/2026-12-08-audit-phase-2-hygiene.md)
- 2026-12-08 — fix(ideas): derive hashtags from the new text on every text edit — audit ref: Medium §4.5
- 2026-12-08 — perf(review): use live category updates in place of a 30 s poll and a second ideas fetch — audit ref: Medium §4.5
- 2026-12-08 — fix(categories): count every category of an idea, not only the first — audit ref: Medium §4.4
- 2026-12-08 — fix(ui): allow 10000-character ideas and apply the saved theme on sign-in — audit ref: Medium §4.6
- 2026-12-08 — perf(build): keep Firestore and canvas code out of the sign-in page bundle — audit ref: Roadmap P2.1, Medium §4.7 — signin.html JS 566 kB (173 kB gzip) → 198 kB (66 kB gzip)
- 2026-12-08 — fix(sw): precache every page and hashed asset from the build output — audit ref: Roadmap P2.1, Medium §4.8 — 38 URLs; checked offline with the preview server stopped
- 2026-12-08 — fix(auth): tell other tabs about sign-out and ignore another user's canvas layout — audit ref: Phase 1 final review M3, M5, M6 (M2 remainder: the signal is used by the app shell in Task 7)
- 2026-12-08 — feat(shell): add one app shell for auth guard, demo banner, theme and sync status — audit ref: Roadmap P2.2
- 2026-12-08 — fix(nav): use one navigation order on every page and reach Categories on mobile — audit ref: Roadmap P2.2 — order: Capture, Review, Notes, Canvas, Categories, Account (Will's choice: 6th bottom-nav item)
- 2026-12-08 — feat(ideas): add one idea bubble renderer and inline editor — audit ref: Roadmap P2.2
- 2026-12-08 — fix(notes): run note saves one at a time so a late save cannot clear the busy flag — audit ref: Phase 1 final review M4, M7
- 2026-12-08 — docs: archive the old root notes into docs/archive — audit ref: Roadmap P2.3
- 2026-12-08 — chore: move the subprojects to the experimental branch — audit ref: Roadmap P2.3 (Will's choice)
- 2026-12-08 — feat(config): read the Firebase config from .env files; dev uses BOT-Dev — audit ref: Roadmap P2.4 (Will's choice)
- 2026-12-08 — Phase 2 complete except Tasks 14 (needs Java) and 15 (waits for PR #6) — 190 Vitest tests, 8 Jest tests, build OK. **Pending (Will):** signed-in browser checks; BOT-Dev Google sign-in from localhost.
- 2026-12-08 — fix: Phase 2 final review — canvas adopts a legacy unstamped layout once; Review clears is-editing on every editor close and no longer reads all ideas twice at start-up; idea bubble accepts only known priorities — 196 Vitest tests, 8 Jest tests, build OK — audit ref: Phase 2 final review C1, I2–I4
- 2026-12-08 — docs(plans): add approved Phase 3 design spec and implementation plan — audit ref: Phase 3 Roadmap
- 2026-12-08 — fix(categories): trust remote palette deletes, keep visibility on rename, and rename canvas cards — audit ref: Post-Phase-2 audit residual #1 & #2
- 2026-12-08 — perf(storage): split demo and prod storage dynamically and avoid import-time Firestore boot — audit ref: Post-Phase-2 audit residual #3
- 2026-12-08 — fix(api): align Cloud Functions idea/category schema with web app and add /api/** rewrite — audit ref: Medium §4.10 (Phase 2 Task 15 carryover)
- 2026-12-08 — test(rules): cover every collection's Firestore security rules in the emulator — audit ref: Roadmap P2.4 (Phase 2 Task 14 carryover)
- 2026-12-08 — feat(nav): add cross-page URL deep-link parser and handlers for Capture, Review, Notes, and Canvas — audit ref: Roadmap P3.1 & P3.2
- 2026-12-08 — feat(storage): add comments.getAll and ideas.setPromotedNoteId for note promotion — audit ref: Roadmap P3.1
- 2026-12-08 — feat(notes): promote ideas and their thread comments into rich notes — audit ref: Roadmap P3.1
- 2026-12-08 — feat(canvas): support noteCards in canvasLayouts storage, demo seed, and Firestore rules — audit ref: Roadmap P3.1
- 2026-12-08 — feat(canvas): pin rich notes onto the spatial canvas and click through to edit — audit ref: Roadmap P3.1
- 2026-12-08 — feat(search): add fuzzy workspace search and XSS-safe match highlighter for command palette — audit ref: Roadmap P3.2
- 2026-12-08 — feat(shell): mount global Cmd/Ctrl+K command palette and mobile search trigger across all pages — audit ref: Roadmap P3.2
- 2026-12-08 — fix(canvas): pan on two-finger trackpad scroll and zoom smoothly on trackpad pinch or Ctrl/Cmd+wheel — audit ref: Roadmap P3.4
- 2026-12-08 — feat(canvas): add WCAG 2.2 AA keyboard movement, resize, zoom shortcuts, auto-pan, and live announcements — audit ref: Roadmap P3.4
- 2026-12-08 — perf(canvas): cull off-screen card bodies outside the viewport frustum for 60fps large boards — audit ref: Roadmap P3.4
- 2026-12-08 — feat(auth): add native iOS and web Sign in with Apple and Google Sign-In via Capacitor Firebase Auth — audit ref: Medium §4.11, Roadmap P3.3
- 2026-12-08 — feat(account): add in-app account and Firestore data deletion for App Store Guideline 5.1.1(v) — audit ref: Medium §4.11
- 2026-12-08 — feat(ios): add Capacitor haptics feedback for swipe-to-archive, pin toggles, and canvas grid snap — audit ref: Medium §4.11, Roadmap P3.3
- 2026-12-08 — chore(ios): configure Capacitor 8 SPM plugins, Info.plist URL schemes, Apple Sign-In entitlement, and PrivacyInfo.xcprivacy — audit ref: Medium §4.11, Roadmap P3.3
- 2026-12-09 — docs: record Phase 3 completion and iOS App Store release checklist — 247 Vitest tests (37 files), 13 Cloud Functions Jest tests (4 files), 7 Firestore emulator rules suites, `plutil -lint` OK, build & bundle split OK. **Pending (Will):** `./deploy-backend.sh BOT-Dev` / `prod` for updated `firestore.rules`; Apple Developer Portal + Firebase Console Apple Sign-In & `GoogleService-Info.plist` setup before Xcode Archive.
- 2026-12-09 — fix(ios): Debug builds sign with a free Apple team (no Sign in with Apple entitlement); native sign-in no longer hangs on the Capacitor plugin proxy; iOS app registered in prod Firebase with GoogleService-Info.plist and the Google Sign-In URL scheme — Google sign-in checked on a real iPhone by Will
