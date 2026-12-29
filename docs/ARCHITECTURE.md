# Architecture

How the parts of BOT connect. To find the file for a specific change, use the table in [AGENTS.md](../AGENTS.md).

## 1. The big picture

```text
  index.html  review.html  notes.html  canvas.html  categories.html  account.html  signin.html  demo.html
       │           │            │           │              │               │            │
       ▼           ▼            ▼           ▼              ▼               ▼            ▼
  ┌──────────────────────── src/js/ : one controller for each page ───────────────────────────────┐
  │  index.js   review.js   notes.js   canvas.js (+ 7 canvas-*.js)  categories.js  account.js …   │
  └───────────────┬──────────────────────────────┬────────────────────────────────────────────────┘
                  ▼                              ▼
   src/lib/app-shell.js                 src/lib/storage/active-storage.js
   auth guard, theme, sync status,      demo or production?
   demo banner, command palette            │                    │
                  │                  production                demo
                  ▼                        ▼                    ▼
   src/lib/auth.js                src/lib/storage/index.js   src/lib/demo/demo-storage.js
   web popup or iOS plugin        create-storage.js          in memory + sessionStorage
                  │               7 domain stores
                  ▼                        ▼
           Firebase Auth          Firestore SDK (offline cache in IndexedDB)
                                           │   protected by firestore.rules
                                           ▼
                                       Firestore  ◄── functions/ (Express API, X-API-Key)
```

Two Firebase projects exist:

| Alias | Project ID | Used by |
| :--- | :--- | :--- |
| `prod` | `bucket0f-thoughts` | `npm run build` (Hosting and iOS), through `.env.production` |
| `BOT-Dev` | `device-dev-1-c0700` | `npm run dev` and Vitest, through `.env.development` |

## 2. Pages

Vite finds every `*.html` file in the root and makes it an entry point.

| Page | Controller | Modules that only this page uses | URL parameters |
| :--- | :--- | :--- | :--- |
| `index.html` (Capture) | `src/js/index.js` | | `action` |
| `review.html` | `src/js/review.js` | | `q`, `category`, `idea` |
| `notes.html` | `src/js/notes.js` | `src/lib/serial-saver.js` | `note`, `action` |
| `canvas.html` | `src/js/canvas.js` | `src/js/canvas-*.js`, `src/lib/canvas-*.js` | `focus` (`category:`, `header:` or `note:`) |
| `categories.html` | `src/js/categories.js` | `src/lib/category-stats.js` | |
| `account.html` | `src/js/account.js` | `src/lib/account-deletion.js` | |
| `signin.html` | `src/js/signin.js` | | |
| `demo.html` | script in the page | | |
| `404.html` | none | | |

`src/lib/deep-links.js` reads and builds all URL parameters.

**Start-up of a page**

1. `public/theme-init.js` sets the saved theme before the first paint.
2. The page module loads. `active-storage.js` selects demo or production storage.
3. `onDomReady(fn)` runs the page code after the module has finished its top-level code.
4. Capture shows the ideas from `ideas_start_v1` (last visit) at once, before the session check.
5. `initAppShell({ page })` checks the session. A signed-out visitor goes to `/signin.html`.
6. The page subscribes to its stores and renders.

**Do not make the first paint wait for the network.** `src/lib/auth.js` uses `getAuth()` only on `signin.html` and `account.html`, because its popup helper loads a Google frame before Firebase gives the user. The service worker opens pages from its cache.

## 3. UI modules (`src/js/`)

| File | Job |
| :--- | :--- |
| `idea-bubble.js` | Swipe actions on an idea. It does **not** render ideas; `src/lib/idea-bubble.js` does. |
| `comments.js` | Comment threads on an idea, inline or in the detail pane |
| `category-dropdown.js` | The menu that edits the categories of an idea |
| `canvas-engine.js` | Pan, zoom, grid, and screen-to-canvas coordinates |
| `canvas-cards.js` | Category cards with their ideas |
| `canvas-notes.js` | Rich notes pinned on the canvas |
| `canvas-headers.js` | Text headers and their navigation pills |
| `canvas-selection.js` | Lasso selection and group moves |
| `canvas-overlay-drag.js` | Moves the "add" overlay along the screen edge |
| `canvas-physics-panel.js` | Sliders to tune the pan. Only on the dev server and in `VITE_PAN_PHYSICS=1` builds |
| `todos.js` | To-do list. **Not in use:** the UI was removed in 2026-10; the store and the rules remain. |

## 4. Shared modules (`src/lib/`)

| Group | Files |
| :--- | :--- |
| Shell | `app-shell.js`, `theme.js`, `sync-status.js`, `sign-out.js` |
| Auth and Firebase | `auth.js` (public API), `native-auth.js` (web popup or iOS plugin), `firebase.js`, `firebase-config.js` |
| Account | `account-deletion.js` |
| Ideas | `idea-bubble.js` (renderer and inline editor), `idea-promotion.js` (idea and comments → note) |
| Search and links | `command-palette-trigger.js`, `command-palette.js` (loaded on first use), `command-search.js`, `deep-links.js` |
| Canvas logic | `pan-physics.js` (glide after a pan), `canvas-wheel.js` (trackpad and mouse), `canvas-keyboard.js`, `canvas-culling.js` (hides cards that are off screen) |
| Dialogs and feedback | `confirm-dialog.js`, `prompt-dialog.js`, `toast.js`, `haptics.js`, `feed-tabs.js` (tabs on Capture), `keyboard-inset.js` (keyboard height for CSS) |
| Helpers | `utils.js`, `sanitize.js`, `serial-saver.js`, `category-stats.js`, `performance.js` |

## 5. Data layer (`src/lib/storage/`)

| File | Job |
| :--- | :--- |
| `active-storage.js` | **The only entry point for pages.** Returns demo or production storage. |
| `index.js` | Starts Firestore with its offline cache, and connects the stores to it |
| `create-storage.js` | Builds the 7 stores from injected dependencies. Tests use it with a fake Firestore. |
| `domain-store.js` | Generic store: subscribe, read, and an in-memory copy |
| `write-runner.js` | Starts a write and returns immediately. Reports a failed write as an event. |
| `persistence.js` | Offline-cache helpers for sign-out and sync status. Loads Firestore only when called. |
| `utils.js` | Local IDs and error checks |
| `auth-gate.js` | **Not in use.** No file imports it. |

### Data model

The limits are in `firestore.rules`.

| Store (`domains/`) | Firestore path | Main fields |
| :--- | :--- | :--- |
| `ideas.js` | `ideas/{id}` | `text` (max 10 000), `categories[]`, `category` (always the first of `categories`), `tags[]`, `priority` (`''`, `urgent`, `high`, `medium`, `low`), `pinned`, `pinnedAt` (ms, 0 when not pinned), `hidden`, `archived`, `promotedToNoteId` |
| `comments.js` | `ideas/{id}/comments/{id}` | `text` (max 5 000) |
| `categories.js` | `categorySettings/{userId}_{name}` | `name`, `color`, `visible` |
| `page-notes.js` | `notes/{id}` | `title` (max 500), `content` (HTML, max 100 000), `folderId` or `null` |
| `note-folders.js` | `noteFolders/{id}` | `name`, `sortOrder`. A delete moves the notes to "no folder". |
| `canvas.js` | `canvasLayouts/{userId}` | `cards[]`, `headers[]`, `noteCards[]`, `viewport`. One document for each user. |
| `todos.js` | `todos/{id}` | `text`, `completed`, `slot`. Not in use. |

Every document has a `userId`. `create-storage.js` connects the stores that affect each other: a category rename also updates the ideas and the canvas card.

### How a write works

1. The page calls a store, for example `ideas.save()`.
2. The store changes its in-memory copy, so the page can show the change at once.
3. `write-runner.js` starts the Firestore write and does not wait. Firestore keeps the write in IndexedDB while the device is offline.
4. If the server refuses the write, `bot:write-failed` shows a toast. The next snapshot removes the local change.

This applies to `ideas`, `notes`, `noteFolders` and `todos`. The `categories`, `canvas` and `comments` stores write to Firestore directly and also keep a copy in `localStorage`.

**Known limit:** a canvas save writes the full layout. If two devices change the canvas at the same time, the last save wins.

### Browser storage

| Key | Content | Removed at sign-out |
| :--- | :--- | :--- |
| `ideas_start_v1` | All pinned ideas and the newest 500 others, for a fast start of Capture | Yes |
| `canvas_layout_v1` | Canvas layout | Yes |
| `comments_v1_cache` | Comments | Yes |
| `category_settings_v1`, `category_settings_v1_ts`, `category_usage_v1` | Category colors, their age, and use count | Yes |
| `review_category_filter_v1` | Review filter | Yes |
| `capture_feed_category_v1` | Last category picked on the Capture Category tab | Yes |
| `ideas_v1_cache`, `ideas_mutation_queue_v1` | Old keys. The app no longer writes them. | Yes |
| `bot_theme_v1` | Light or dark theme | No |
| `review_sort_preference_v1`, `category_sort_preference_v1` | Sort order on Review and Categories | No |
| `bot_signed_out_at` | Tells other tabs to sign out | No |
| `bot_demo_mode`, `bot_demo_v1:*` (`sessionStorage`) | Demo mode and its data | At the end of the session or on demo exit |

### Events

`bot:theme-change` is sent on `document`. The other two are sent on `window`.

| Event | Sent by | Used by |
| :--- | :--- | :--- |
| `bot:write-started` | stores | `sync-status.js` ("Saving…") |
| `bot:write-failed` | `write-runner.js` | `storage/index.js` (error toast) |
| `bot:theme-change` | `theme.js` | `account.js` (theme switch) |

## 6. Sign-in

- **Web:** Firebase popup, for Google and Apple.
- **iOS:** the `@capacitor-firebase/authentication` plugin shows the native sheet. `native-auth.js` then gives the credential to the Firebase web SDK, so the rest of the app works the same.
- **Sign-out** (`sign-out.js`): wait for unsent writes, sign out, clear the user's keys, tell the other tabs, then clear the offline cache. If writes are still unsent, the offline cache stays, because it has the only copy.
- **Account deletion** (`account-deletion.js`): delete comments, then ideas, then the other collections, then the auth user. Comments go first because their rule reads the parent idea.

## 7. API (`functions/`)

One Express app, exported as `api`, for external tools. Hosting sends `/api/**` to it. Each request needs the `X-API-Key` header. The API works only on the data of one user, `OWNER_USER_ID`. `API_KEY` and `OWNER_USER_ID` are in Secret Manager.

| Method and path | Job |
| :--- | :--- |
| `GET /api/ideas`, `GET /api/ideas/:id` | Read ideas |
| `POST /api/ideas`, `PATCH /api/ideas/:id` | Create or change an idea |
| `POST /api/ideas/:id/categories`, `POST /api/ideas/:id/tags` | Add categories or tags |
| `GET /api/categories`, `POST /api/categories` | Read or save category settings |

## 8. Styles (`src/styles/`)

`main.css` loads Tailwind, `md3-tokens.css` (colors), `md3-typography.css`, `md3-components.css` and `command-palette.css`. Every page then loads `style.v1.css`, which has most of the app layout. `canvas.css`, `notes.css`, `account.css` and `signin.css` are each for one page. `tailwind.css` is **not in use**.

## 9. Build and offline

- `vite.config.js` puts Firestore, the other Firebase code, and other packages in separate chunks. Thus the sign-in page does not load Firestore.
- `scripts/stamp-sw.mjs` runs after the build. It writes a new build ID and the list of all pages and assets into `dist/sw.js`, so the full app works offline after one visit.
- The build removes `console.log`, `console.info` and `console.debug`.

## 10. Tests

| Folder | Covers |
| :--- | :--- |
| `tests/storage/` | Stores, with `tests/helpers/fake-firestore.js` |
| `tests/lib/` | Shared modules, HTML pages, import rules |
| `tests/canvas/`, `tests/pages/`, `tests/demo/`, `tests/ios/` | Canvas logic, page start-up, demo mode, iOS config files |
| `tests/rules/` | `firestore.rules` in the emulator (`npm run test:rules` only) |
| `functions/src/**/*.test.js` | The API (Jest) |
