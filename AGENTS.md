# Bucket of Thoughts (BOT): Agent Guide

This is the single source of instructions for every AI tool. `CLAUDE.md` and `GEMINI.md` only import this file. Edit this file, not those.

BOT is an offline-first app to capture ideas, write rich notes, and arrange both on an infinite canvas. It runs on the web (PWA on Firebase Hosting) and on iOS (Capacitor 8). It is a **vanilla JavaScript multi-page app**: no React, no TypeScript, no router. Each `*.html` file in the root is one page.

## Find the right file

| To change… | Open first | Then |
| :--- | :--- | :--- |
| Capture page (feed tabs, pinned ideas, quick-capture bar) | `src/js/index.js` | `index.html`, `src/lib/feed-tabs.js`, `src/lib/keyboard-inset.js` |
| Review page (search, filters, sort) | `src/js/review.js` | `review.html` |
| Notes page (editor, folders) | `src/js/notes.js` | `notes.html`, `src/lib/serial-saver.js`, `src/styles/notes.css` |
| Canvas page (start-up, wiring, toolbar) | `src/js/canvas.js` | `canvas.html`, `src/styles/canvas.css` |
| Canvas pan, zoom, grid | `src/js/canvas-engine.js` | `src/lib/canvas-wheel.js` |
| Canvas pan feel (glide, softness) | `src/lib/pan-physics.js` | `src/js/canvas-physics-panel.js` (sliders, only in dev and `VITE_PAN_PHYSICS=1` builds) |
| Canvas category cards | `src/js/canvas-cards.js` | `src/lib/idea-bubble.js` |
| Canvas note cards / headers / lasso | `src/js/canvas-notes.js` / `canvas-headers.js` / `canvas-selection.js` | `src/lib/storage/domains/canvas.js` |
| Canvas keyboard control / speed on big boards | `src/lib/canvas-keyboard.js` / `src/lib/canvas-culling.js` | |
| Categories page | `src/js/categories.js` | `src/lib/category-stats.js` |
| Category menu on an idea | `src/js/category-dropdown.js` | `src/lib/storage/domains/categories.js` |
| Account page, account deletion | `src/js/account.js` | `src/lib/account-deletion.js`, `src/lib/sign-out.js` |
| Sign-in (web and iOS) | `src/lib/auth.js` | `src/lib/native-auth.js`, `src/js/signin.js` |
| How an idea looks, inline edit, priority | `src/lib/idea-bubble.js` | Used by Capture, Review and Canvas |
| Swipe actions on an idea | `src/js/idea-bubble.js` | Same file name as above, different job |
| Comment threads | `src/js/comments.js` | `src/lib/storage/domains/comments.js` |
| Promote an idea to a note | `src/lib/idea-promotion.js` | |
| Command palette (`Cmd/Ctrl+K`) | `src/lib/command-palette.js` | `command-search.js` (matching), `command-palette-trigger.js` (shortcut) |
| Links between pages (`?note=`, `?focus=`) | `src/lib/deep-links.js` | |
| Auth guard, theme, sync status, demo banner | `src/lib/app-shell.js` | `theme.js`, `sync-status.js` |
| How data is saved or loaded | `src/lib/storage/domains/<name>.js` | `domain-store.js`, `write-runner.js` |
| Demo mode | `src/lib/demo/demo-storage.js` | `demo-mode.js`, `seed-data.js` |
| Who can read or write data | `firestore.rules` | `tests/rules/firestore.rules.test.js` |
| External API | `functions/src/routes/` | `functions/index.js` |
| Colors, type, shared components | `src/styles/md3-*.css` | `main.css`, then `style.v1.css` (app layout) |
| Service worker, offline files | `public/sw.js` | `scripts/stamp-sw.mjs`, `scripts/sw-precache.mjs` |
| iOS project | `ios/App/App/` | `capacitor.config.json` |
| Security headers, hosting | `firebase.json` | |

For layers, data model, storage keys and data flow, read [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

## Rules

**Data**
- Page code gets data only through `getActiveStorage()` from `src/lib/storage/active-storage.js`. Never import `storage/index.js` in a page. If you do, demo mode reaches real data. (`tests/lib/no-direct-storage-imports.test.js` checks this.)
- When you add or change a store method, make the same change in `src/lib/demo/demo-storage.js`.
- Every Firestore document has a `userId`. A new collection needs a rule in `firestore.rules`, a rules test, and an entry in `src/lib/account-deletion.js`.
- A new `localStorage` key that holds user data goes in `USER_DATA_KEYS` in `src/lib/sign-out.js`.
- `functions/src/lib/category-id.js` repeats helpers from the web app. Keep the two the same.

**Security**
- Pass all note HTML through `sanitizeNoteHtml` (`src/lib/sanitize.js`) before it goes in the DOM.
- Escape all user text with `escapeHtml` or `formatTextContent` (`src/lib/utils.js`).
- Keep `firestore.rules` scoped to `request.auth.uid`.
- Do not add inline `<script>` code to a page. The hosting CSP blocks it. (Vite moves `type="module"` scripts into files, so those work.)

**Page start-up**
- Start page code with `onDomReady(fn)` and `initAppShell({ page })` from `src/lib/app-shell.js`.
- `onDomReady` must never call `fn` immediately. Page constants would not exist yet, and the page would be blank.
- Never return a Capacitor plugin object from an `async` function. It is a Proxy that answers `then`, so the promise never ends. Return a plain object (see `src/lib/native-auth.js`).
- `signin.html` and `account.html` must not load Firestore at start.

**Work**
- Add a test in `tests/` for each fix. Run `npm test` and `npm run build` before you say that work is complete.
- Add one line to [docs/CHANGELOG.md](./docs/CHANGELOG.md) for each fix or feature.
- If you add, move or delete a source file, update the table above and `docs/ARCHITECTURE.md`.
- Never deploy to `prod` without Will's OK. Always name the target project.

## Commands

```bash
npm run dev                          # Dev server on :5173, uses the BOT-Dev project
npm test                             # Vitest unit tests (tests/, not tests/rules/)
npm run test:rules                   # Firestore rules tests in the emulator (needs Homebrew openjdk)
(cd functions && npm test)           # Jest tests for the API
npm run build                        # Production build into dist/, uses the prod project
npm run cap:sync                     # Build, then copy the web app into ios/
./deploy-backend.sh <BOT-Dev|prod>   # Deploy Firestore rules and indexes
```

To deploy, or to release on iOS, read [docs/guides/deployment.md](./docs/guides/deployment.md).

## Folders

```text
*.html                 Pages. Vite finds each one automatically.
src/js/                Page controllers and the UI modules that they own
src/lib/               Shared modules
src/lib/storage/       Data layer: one store for each kind of data
src/lib/demo/          Demo mode: the same API, no Firestore
src/styles/            CSS
public/                Files copied as they are. Everything here becomes public.
functions/             Cloud Functions API (Express, CommonJS)
ios/                   Xcode project (Capacitor, Swift Package Manager)
scripts/               Build scripts
tests/                 Vitest tests, in folders that match src/
design/                Pencil design files (.pen)
docs/                  All documentation. Start at docs/README.md.
```

`dist/` and `ios/App/App/public/` are build output. Do not edit them.
