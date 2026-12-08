# Bucket of Thoughts (BOT) — Full Codebase Audit & Improvement Report

> **Audit Date:** December 8, 2026  
> **Audited Branch:** `phase-1-data-layer` (including uncommitted working-tree refactor)  
> **Codebase Size:** ~22.3k lines across 8 HTML entry points, 25 JS modules, 7 DI storage domains, 10 CSS files, 10 Vitest suites (70 tests), and a Cloud Functions v2 API (8 Jest tests).

---

## 1. Executive Scorecard & Ranking

| Dimension | Score | Grade | Summary Verdict |
| :--- | :---: | :---: | :--- |
| **Data Layer Architecture** | **8.0 / 10** | **B+** | The recent decomposition from an 1,867-line `storage.js` god-object into pure DI factories (`createStorage`) + Firestore IndexedDB persistence is genuinely well-designed and testable. Held back by several subtle rule/payload mismatches in bespoke stores. |
| **Code Cleanliness & Modularity** | **6.2 / 10** | **C+** | `src/lib/` is clean and modern, but page controllers (`review.js` at 1,193 LOC, `notes.js` at 1,046 LOC, `index.js` at 1,000 LOC, `categories.js` at 983 LOC) and `style.v1.css` (4,015 LOC) are monolithic and duplicate UI logic (theme toggles, idea bubbles, inline editors, swipe handlers). |
| **Reliability & Data Integrity** | **5.5 / 10** | **C** | Critical silent failures exist: new users cannot persist Canvas layouts to Firestore, multi-user `categorySettings` doc IDs collide, editing Notes never updates `updatedAt`, and `notes.html` crashes instead of redirecting when logged out. |
| **Security & Privacy** | **7.2 / 10** | **B-** | Good CSP headers, DOMPurify sanitization on Notes, `escapeHtml` discipline, and timing-safe API key auth in Functions. Penalized by cross-user `localStorage`/IndexedDB residue after sign-out and `.firebaserc` aliasing `"development"` to production. |
| **Performance & Bundling** | **6.5 / 10** | **C+** | Fast first paint and zero framework overhead, **but** a `manualChunks` misconfiguration forces every page—including `signin.html`—to preload a 99 kB `canvas` chunk and the 426 kB Firebase Firestore bundle. |
| **Testing & CI/CD** | **6.0 / 10** | **C+** | Storage unit tests (`FakeFirestore`) are fast (70 tests in <1s) and clean, but **0% of UI controllers** (`src/js/*`) and **0% of `firestore.rules`** are tested—which is why rule/payload mismatches slipped through. |
| **Repo Hygiene & Mobile Readiness** | **4.8 / 10** | **D+** | 36 built `dist/` files tracked in Git, 20+ stale root `.md` logs, an abandoned `react-app/` scaffold, two standalone Claude SDK subprojects, and an iOS WebView OAuth flow (`signInWithRedirect`) that will break under WKWebView / App Store Review. |
| **OVERALL PROJECT RANKING** | **6.4 / 10** | **B- / C+** | **Strong product vision and an impressive recent storage refactor, currently undermined by MPA duplication, unfinished migrations, and silent integration bugs.** |

---

## 2. Architecture Snapshot

```mermaid
flowchart TD
    subgraph Pages["Multi-Page HTML + Controllers (src/js/)"]
        IDX["index.html / index.js (1000 LOC)"]
        REV["review.html / review.js (1193 LOC)"]
        CAN["canvas.html / canvas.js + 5 modules (2975 LOC)"]
        NOT["notes.html / notes.js (1046 LOC)"]
        CAT["categories.html / categories.js (983 LOC)"]
        ACC["account.html + signin.html + demo.html"]
    end

    subgraph SharedUI["Shared UI Helpers"]
        CD["category-dropdown.js ⚠️ bypasses demo"]
        CC["canvas-cards.js ⚠️ bypasses demo"]
        CM["comments.js (853 LOC)"]
        IB["idea-bubble.js"]
    end

    subgraph DataLayer["DI Storage Layer (src/lib/storage/ & demo/)"]
        CS["createStorage(deps)"]
        DM["getDemoStorage() (in-memory only)"]
        DS["createDomainStore + writeRunner"]
        BESPOKE["Bespoke Stores: categories / canvas / comments"]
    end

    subgraph Backend["Firebase Backend (bucket0f-thoughts)"]
        FS[("Firestore + IndexedDB Cache")]
        RULES["firestore.rules"]
        FN["Cloud Functions v2 (/api)"]
    end

    Pages --> SharedUI
    Pages --> CS
    Pages -. "isDemo()" .-> DM
    CD -- "Hardcoded import!" --> CS
    CC -- "Hardcoded import!" --> CS
    CS --> DS
    CS --> BESPOKE
    DS --> FS
    BESPOKE --> FS
    FS --- RULES
    FN --> FS
```

---

## 3. Critical & High-Severity Issues Found

> [!CAUTION]
> **Critical Findings #1–#4 cause silent data loss, broken multi-user isolation, or uncaught runtime crashes in production.** None of these were caught by unit tests because `FakeFirestore` does not enforce `firestore.rules` and UI controllers have no tests.

### 🔴 Critical #1 — New Users' Canvas Layouts Never Save to Firestore (Silent Data Loss)
- **Where:** [canvas.js (domain)](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/storage/domains/canvas.js#L78-L93) vs [firestore.rules](file:///Users/willdo/Documents/10-Code/BoT-main/firestore.rules#L97-L109)
- **What happens:** `firestore.rules` requires `request.resource.data.userId == request.auth.uid` on `allow create` for `canvasLayouts/{userId}`. However, `normalizeCanvasLayout()` returns only `{ cards, headers, viewport }`—**omitting `userId`**—and `setDoc(docRef, normalized)` writes it inside a bare `catch { /* ignore */ }`.
- **Impact:** Every new user's `canvasLayouts/{userId}` creation fails with `PERMISSION_DENIED`, silently swallowed. Their canvas only ever lives in that single browser's `localStorage` and never syncs across devices.
- **Compounding risk:** `canvas.js` controller debounces saves by `800ms` ([src/js/canvas.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/canvas.js#L329-L343)) on top of `domains/canvas.js`'s `1500ms` debounce (**2.3s total delay**) with no `beforeunload` flush—navigating to another MPA page within 2.3s drops the write completely.

### 🔴 Critical #2 — Multi-User Document ID Collision & Broken Rename in `categorySettings`
- **Where:** [categories.js (domain)](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/storage/domains/categories.js#L30-L31) (`categoryDocId`), [setColor](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/storage/domains/categories.js#L206), [renameCategory](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/storage/domains/categories.js#L335-L364), and [firestore.rules](file:///Users/willdo/Documents/10-Code/BoT-main/firestore.rules#L85-L95)
- **What happens:**
  1. `categorySettings` is a **top-level collection**, yet document IDs are generated purely from the category name (`encodeURIComponent(name.toLowerCase())` → `categorySettings/work`) **without `userId`**. Once User A styles `"Work"`, User B trying to style `"Work"` hits User A's document, triggers `PERMISSION_DENIED`, and trips `firestoreAllowed = false` ([line 92](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/storage/domains/categories.js#L90-L97)), disabling Firestore category sync for User B's entire session.
  2. In `renameCategory()`, `setDoc(newRef, payload, { merge: true })` ([line 358](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/storage/domains/categories.js#L354-L358)) omits `userId` completely (rejected by `createsOwnResource`), and `getDoc(oldRef)` / `getDoc(newRef)` ([lines 340–343](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/storage/domains/categories.js#L340-L343)) are rejected by `ownsResource(resource)` whenever a doc doesn't exist yet (`resource == null`).

### 🔴 Critical #3 — Logged-Out Visit to `notes.html` Crashes Instead of Redirecting + Frozen `updatedAt`
- **Where:** [notes.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/notes.js#L1006-L1014), [auth.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/auth.js#L69-L80), [page-notes.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/storage/domains/page-notes.js#L69-L83)
- **What happens:**
  1. `ensureAuthSession({ requireAuth: true })` **throws** `Error('AUTH_REQUIRED')` when unauthenticated (it never returns `null`). Every other page wraps it in `try/catch`, but `notes.js` does not—causing an uncaught promise rejection that aborts `init()` and leaves unauthenticated visitors on a dead Notes screen instead of redirecting to `/signin.html`.
  2. When auto-saving edits ([notes.js#L307-L311](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/notes.js#L307-L311)), `notes.js` passes `{ ...note, title, content }` (which still contains the old numeric `note.updatedAt`). In [page-notes.js#L81](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/storage/domains/page-notes.js#L81), `updatedAt: note.updatedAt ?? now` preserves the old timestamp forever. Edited notes never update their timestamp or sort to the top.
  3. `notes.js` also lacks theme-toggle event listeners (`#themeToggleSidebar` on [notes.html#L23](file:///Users/willdo/Documents/10-Code/BoT-main/notes.html#L23) does nothing) and lacks a `beforeunload` save flush for its `1000ms` auto-save timer.

### 🔴 Critical #4 — Demo Mode Has 3 Breaking Flaws (Firestore Leakage, Page-Nav Wipe, Sign-In Trap)
- **Where:** [canvas-cards.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/canvas-cards.js#L13-L14), [category-dropdown.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/category-dropdown.js#L2-L3), [demo-storage.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/demo/demo-storage.js#L11-L13), [signin.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/signin.js#L88-L118)
- **What happens:**
  1. **Bypasses mock store:** Both `canvas-cards.js` and `category-dropdown.js` import real `storage` directly instead of `activeStorage`. Editing categories on Capture/Review or interacting with cards on Canvas in Demo Mode hits real Firestore (failing with auth errors—or mutating a real signed-in user's Firestore data!).
  2. **Wipes on every nav click:** `demo-storage.js` stores changes in a JS heap variable (`let instance = null`). Because BOT is an MPA, clicking from `Capture` → `Review` → `Canvas` reloads the document and **erases every idea or edit the demo visitor just made**.
  3. **Cannot exit Demo Mode via Sign-In:** `exitDemo()` is defined in [demo-mode.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/demo/demo-mode.js#L16-L19) but **never called anywhere in the codebase**. Clicking *"Sign up for full experience →"* and signing in with Google leaves `sessionStorage.bot_demo_mode === 'true'`, trapping the user in Demo Mode.

---

## 4. Medium & Architectural Issues

### 🟠 Data Sync, Caching & Privacy
1. **Comments `skipFirst` discards remote updates** ([comments.js (domain)](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/storage/domains/comments.js#L55-L71)): Whenever `localStorage` has cached comments for an idea, `skipFirst = true` causes `onSnapshot` to `return` and ignore the initial authoritative snapshot from Firestore. Comments added or deleted on another device will never appear unless a *second* live edit happens while the thread is open. Also, `comments.subscribe()` does not await `auth.getCurrentUserId()`.
2. **Incomplete Sign-Out Cleanup & Pre-Auth Leak** ([account.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/account.js#L52-L55), [src/js/canvas.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/canvas.js#L73-L91)):
   - Sign-out removes `ideas_v1_cache` (a dead key) and `category_settings_v1`, but leaves `canvas_layout_v1`, `comments_v1_cache`, `category_settings_v1_ts`, and Firestore's IndexedDB `persistentLocalCache` intact.
   - `src/js/canvas.js` renders `canvas_layout_v1` **before** checking auth, and `canvas.load()` falls back to `local` when Firestore has no doc—so User B signing in on a shared browser inherits User A's canvas layout.
   - Both [index.js#L69](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/index.js#L69) and [canvas.js#L75](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/canvas.js#L75) still read `localStorage.getItem('ideas_v1_cache')`, which is never written anymore.

### 🟠 Frontend UX & Consistency Bugs
3. **Mobile Bottom Nav Swaps Icons Between Pages** ([index.html](file:///Users/willdo/Documents/10-Code/BoT-main/index.html#L203-L220) vs [notes.html](file:///Users/willdo/Documents/10-Code/BoT-main/notes.html#L244-L261)): Five pages render `Capture | Review | Notes | Canvas | Account`, while `notes.html` renders `Capture | Review | Canvas | Notes | Account`—causing the Notes and Canvas tabs to jump under the user's thumb! Moreover, `Categories` was removed from mobile bottom nav with no link from Account or Review, making Categories **completely unreachable on mobile/iOS**.
4. **Multi-Category Ideas Undercounted on Categories Page** ([src/js/categories.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/categories.js#L790-L806)): Aggregates stats solely from `idea.category` (the first string) instead of `idea.categories`, ignoring secondary categories assigned via the multi-category `+` menu.
5. **Inline Edit on Review Drops Hashtag Updates** ([src/js/review.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/review.js#L736)): Calls `ideas.updateText(ideaId, newValue)` without `extractTags(newValue)` (unlike `index.js`), leaving `idea.tags` stale in Firestore and wiping `tags` to `[]` in Demo Mode. `review.js` also double-fetches ideas on startup (`refreshIdeas({ force: true })` + `ideas.subscribe`) and runs a `30s` `setInterval` poll ([line 1173](file:///Users/willdo/Documents/10-Code/BoT-main/src/js/review.js#L1173-L1176)) instead of `categories.subscribe()`.
6. **Dead UI & Arbitrary Limits:** `#sidebarSync` exists in all 6 app HTML files with zero JS wiring; `#text` on [index.html#L92](file:///Users/willdo/Documents/10-Code/BoT-main/index.html#L92) enforces `maxlength="500"` while inline editing and `firestore.rules` allow `10,000` chars; `signin.html` is missing `<script src="/theme-init.js"></script>`.

### 🟠 Bundling, PWA, DevOps & iOS Gaps
7. **Bundle Bloat on Every Page** ([vite.config.js](file:///Users/willdo/Documents/10-Code/BoT-main/vite.config.js#L20-L34)): `manualChunks` groups `canvas-*` files into `'canvas'`. Because `canvas-cards.js` imports `storage`, Rollup hoists shared data modules into a `99.2 kB` `canvas-*.js` chunk that is `modulepreload`ed on **every page**—even `signin.html`, which downloads **~560 kB of JS + 123 kB of CSS** and boots Firestore IndexedDB just to render a "Continue with Google" button.
8. **Broken Offline PWA Precache** ([public/sw.js](file:///Users/willdo/Documents/10-Code/BoT-main/public/sw.js#L2-L12)): `PRECACHE_URLS` omits `/canvas.html`, `/notes.html`, `/demo.html`, and **all Vite-hashed `/assets/*` JS/CSS bundles**. Going offline before visiting a page serves either nothing or an HTML shell whose JS module fails to load.
9. **Dangerous `.firebaserc` & Prod-Only Local Dev** ([.firebaserc](file:///Users/willdo/Documents/10-Code/BoT-main/.firebaserc#L2-L6), [firebase.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/firebase.js#L3-L10)): `.firebaserc` maps `"development": "bucket0f-thoughts"` (production!), and `src/lib/firebase.js` hardcodes production Firebase credentials with no `.env` (`VITE_FIREBASE_*`) switching for `BOT-Dev`.
10. **Cloud Functions Schema Drift & Missing Rewrite** ([functions/index.js](file:///Users/willdo/Documents/10-Code/BoT-main/functions/index.js#L25-L30), [functions/src/routes/ideas.js](file:///Users/willdo/Documents/10-Code/BoT-main/functions/src/routes/ideas.js#L73-L83)): `exports.api` mounts `/api/ideas` without a `firebase.json` Hosting rewrite (creating `/api/api/ideas` on the raw Function URL), writes `priority: 0` (number instead of string `''`), omits primary `category`, and creates `categorySettings` docs with random IDs.
11. **iOS Capacitor Auth & `Info.plist` Blockers** ([capacitor.config.json](file:///Users/willdo/Documents/10-Code/BoT-main/capacitor.config.json#L9), [Info.plist](file:///Users/willdo/Documents/10-Code/BoT-main/ios/App/App/Info.plist), [auth.js](file:///Users/willdo/Documents/10-Code/BoT-main/src/lib/auth.js#L114-L117)): `limitsNavigationsToAppBoundDomains: true` is enabled without `WKAppBoundDomains` in `Info.plist` (which breaks WebKit storage/navigation), `CFBundleURLTypes` is missing, and Firebase JS `signInWithRedirect` inside a `capacitor://` WKWebView fails under iOS ITP / Google's embedded-WebView OAuth restrictions (and Apple requires **Sign in with Apple** alongside third-party social login for App Store approval!).

---

## 5. My Honest Opinion on the Latest Version

Here is my candid take taking over as lead developer:

1. **The product itself has real soul and clarity.** Unlike bloated PKM tools (Notion/Obsidian), BOT's core loop—**fast frictionless capture → lightweight triage/review → spatial freeform canvas + Apple-Notes-style scratchpad**—makes immediate intuitive sense. The dark navy + warm amber (`#18182d` / `#ffca28`) aesthetic, keyboard-friendly quick-capture bar, inline thread comments, and tactile spatial canvas feel cohesive and genuinely pleasant to use. Adding **Demo Mode** for portfolio visitors was a smart product move.
2. **The `phase-1-data-layer` storage refactor was the exact right engineering call.** Breaking up the 1,867-line `storage.js` monolith into dependency-injected stores and letting Firebase's native IndexedDB `persistentLocalCache` replace the hand-rolled localStorage mutation queue eliminated ~500 lines of fragile sync code.
3. **However, the codebase is suffering from "multi-agent drift" and an MPA ceiling.** You can tell multiple AI sessions/agents touched different parts of the repo over several months without a single source of architectural truth:
   - You have a live Vanilla JS MPA, an untouched 3-button `react-app/` scaffold from January, two separate Claude SDK agent apps (`BucketofThoughts/` and `Front-end-dev/`), 20+ root markdown logs, and 36 compiled `dist/` files committed to Git.
   - Because it's a 7-page Vanilla MPA with no HTML templating or component layer, every navbar, theme toggle, auth guard, and idea-bubble renderer is copy-pasted across 5–6 files—and **every single copy has drifted slightly** (different bottom-nav orders, missing `try/catch` in Notes, missing tag extraction in Review, missing demo awareness in shared helpers).
   - Most importantly, **Demo Mode right now hurts your portfolio impression instead of helping it**: if a recruiter or user captures a thought and clicks "Review" or "Canvas", their thought disappears, and if they try to edit a card on Canvas or sign in afterward, it breaks. Fixing those bugs immediately will transform how polished the app feels.

---

## 6. How I Would Improve This App — Prioritized Roadmap

> [!IMPORTANT]
> **Strategic Recommendation on React vs. Vanilla JS:** Do **not** pause everything for an 8–12 week Big-Bang React rewrite right now. The Vanilla app is already 95% feature-complete and fast, while `react-app/` has 0% of features built. First stabilize and ship the current app (Phases 1–2 below take days, not months). Then, if you still want SPA transitions and component reuse, either convert the existing Vanilla MPA into a lightweight client-routed shell **or** migrate incrementally sharing `src/lib/storage/` directly—not maintaining two separate apps.

### Phase 1: Stabilize & Fix Data/Demo Bugs (Immediate — Days 1–2)
1. **Finish & commit `phase-1-data-layer` cleanly** after fixing the regressions found in this audit:
   - Add `userId` to `canvas.save()` payload + add `pagehide`/`beforeunload` flush (and collapse the double `800ms + 1500ms` debounce into one `800ms` debounce).
   - Scope `categorySettings` doc IDs by user (`${userId}_${encodeURIComponent(name)}`) with a transparent fallback read for legacy docs, and include `userId` in `renameCategory()`.
   - Wrap `notes.js` `ensureAuthSession` in `try/catch` → redirect to `/signin.html`; fix `pageNotes.save()` to always stamp `updatedAt = Date.now()` unless `preserveTimestamp` is explicitly passed; wire `#themeToggleSidebar` and `pagehide` flush on `notes.js`.
   - Remove `skipFirst` in `domains/comments.js` and await `auth.getCurrentUserId()` before `onSnapshot`.
2. **Make Demo Mode rock-solid for visitors:**
   - Centralize `getActiveStorage()` in one module (`src/lib/storage/active-storage.js`) so `canvas-cards.js`, `category-dropdown.js`, and every page automatically get demo or prod storage—impossible to accidentally hit Firestore in demo mode.
   - Persist `demo-storage.js` state into `sessionStorage` so captured ideas, notes, and canvas moves survive navigating between Capture, Review, Canvas, and Notes within the tab (plus add a *"Reset Demo"* button in the demo banner).
   - Call `exitDemo()` in `signin.js` on sign-in, and hide/badge excluded nav items cleanly instead of silently bouncing `Account`/`Categories`.
3. **Harden Sign-Out:** Clear `canvas_layout_v1`, `comments_v1_cache`, `category_settings_v1*`, and call Firestore `terminate()` + `clearIndexedDbPersistence()` on sign-out.

### Phase 2: Architecture Hygiene, Bundle Diet & Test Coverage (Week 1)
1. **Fix Vite Chunking & CSS/JS Payload:**
   - Remove the overly broad `manualChunks` `'canvas'` rule in `vite.config.js` and decouple `signin.js` from `storage/index.js` so `signin.html` loads <40 kB instead of ~680 kB.
   - Generate the Service Worker precache manifest at build time in `scripts/stamp-sw.mjs` (including `/canvas.html`, `/notes.html`, `/demo.html`, and hashed `/assets/*`).
2. **Eliminate MPA Copy-Paste Drift:**
   - Extract one shared shell/boot module (`src/lib/app-shell.js`) that renders or validates consistent desktop/mobile navigation (including a way to reach **Categories** on mobile!), wires theme toggles, mounts a real offline/write-status indicator in `#sidebarSync`, and runs the auth/demo guard uniformly.
   - Unify `idea-bubble` rendering and inline editing across `index.js`, `review.js`, and `canvas-cards.js` (fixing hashtag re-extraction on Review and multi-category counting on `categories.js`).
3. **Clean Up the Repo & Environments:**
   - Untrack `dist/` from Git (add `dist/` to `.gitignore`; build before `firebase deploy` via `firebase.json` `predeploy` hook).
   - Archive the 20+ historical root `.md` logs into `docs/archive/`, remove or move `BucketofThoughts/`, `Front-end-dev/`, and `react-app/` out of the main web root (or onto an experimental branch).
   - Remove the dangerous `"development": "bucket0f-thoughts"` alias from `.firebaserc` and wire `.env.development` (`BOT-Dev`) vs `.env.production` (`prod`) via `import.meta.env.VITE_FIREBASE_*`.
4. **Test the Boundaries That Actually Break:**
   - Add `@firebase/rules-unit-testing` against `firestore.rules` so every domain store (`ideas`, `categories`, `canvas`, `notes`, `comments`) is verified against the real security rules.

### Phase 3: High-Impact Product & iOS Upgrades (Weeks 2–4)
1. **Bridge Ideas ↔ Notes ↔ Canvas (Product Superpower):**
   - Right now *Ideas* and *Notes* feel like two separate apps sharing a sidebar. Add **"Promote Idea to Note"** (turns an idea + its thread comments into a rich Note) and **"Pin Note to Canvas"** (place individual notes or pinned ideas onto the spatial Canvas, not just whole category lists).
2. **Global Command Palette (`Cmd/Ctrl + K`):**
   - Instant fuzzy search & jump across all Ideas, Notes, Categories, and Canvas headers from anywhere in the app, plus quick keyboard actions.
3. **True iOS App Store Readiness:**
   - Replace web `signInWithRedirect` on Capacitor with native `@capacitor-firebase/authentication` (Google + **Sign in with Apple**, which Apple mandates under Guideline 4.8 when offering Google Sign-In).
   - Fix `Info.plist` (`CFBundleURLTypes` / remove `limitsNavigationsToAppBoundDomains` until `WKAppBoundDomains` is properly configured) and add Capacitor Haptics on swipe-to-archive / card snap.
4. **Canvas Performance & Accessibility:**
   - Add keyboard card movement/focus cycling on Canvas, pinch-zoom polish, and viewport culling if boards grow past 100+ items.
