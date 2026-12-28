# Audit Roadmap — Execution Index

**Source report:** `docs/audits/2026-12-08-codebase-audit.md` (section 6, "Prioritized Roadmap"). The original is at `~/.gemini/antigravity/brain/85f3579e-…/codebase_audit_report.md`.
**Verified against the code:** 2026-12-08. Every Phase 1 claim matches the code. Two findings that the report did not list are added below.

## How the work is recorded

- **One fix = one commit**, in Conventional Commits style (`fix(scope):`, `refactor(scope):`, `build:`, `docs:`, `chore:`).
- **One fix = one changelog line** in [`docs/CHANGELOG.md`](../../CHANGELOG.md), with an audit reference. The same file lists the status of each audit item.
- `dist/` is rebuilt **once for each phase**, in its own `build:` commit (until Phase 2 removes `dist/` from Git).
- Each phase has its own detailed plan in `docs/superpowers/plans/`. Write a phase's plan only after the previous phase has merged, because each phase changes the files that the next phase refactors.

## Order and status

| Phase | Plan | Status | Size |
| :--- | :--- | :--- | :--- |
| 0 — Commit the open `phase-1-data-layer` work | Phase 1 plan, Task 0 | **Done** (merged, PR #5) | 4 commits |
| 1 — Stabilize data and demo bugs | [2026-12-08-audit-phase-1-stabilize.md](./2026-12-08-audit-phase-1-stabilize.md) | **Done** (merged, PR #5) | 10 tasks |
| 2 — Hygiene, bundle size, tests | [2026-12-08-audit-phase-2-hygiene.md](./2026-12-08-audit-phase-2-hygiene.md) | **Done** (merged, PR #7; Tasks 14 & 15 completed in Phase 3 Tasks 0.3 & 0.4) | 16 tasks |
| 3 — Product and iOS upgrades | [2026-12-08-audit-phase-3-product-ios.md](./2026-12-08-audit-phase-3-product-ios.md) ([spec](../specs/2026-12-08-phase-3-product-ios-design.md)) | **Done** (merged, PRs #8 and #9; deployed to prod 2026-12-09). App Store steps that remain are in the [deployment guide](../../guides/deployment.md#before-an-app-store-release) | 19 tasks across Tracks 0, A, B, C, D |

## Findings added during verification (not in the report)

1. `src/js/categories.js` also imports production `storage` directly, so demo visitors who open Categories go to Firestore or to sign-in. → Phase 1 Task 6.
2. The `categorySettings` delete rule uses `ownsResource(resource)`. That rule refuses a delete of a doc that does not exist, which sets `firestoreAllowed = false` for the session. → Phase 1 Task 2 (rules change; BOT-Dev first, `prod` deploy only with Will's OK).

## Phase 1 — Stabilize (detailed plan ready)

| Task | Audit ref | Commit subject |
| :--- | :--- | :--- |
| 0 | — | 4 commits for the open work + docs |
| 1 | Critical #1 | `fix(canvas): include userId in layout writes and flush pending save on pagehide` |
| 2 | Critical #2 | `fix(categories): scope settings doc ids by user and include userId on rename` |
| 3 | Critical #3.2 | `fix(notes): advance updatedAt on edit and keep it on folder moves` |
| 4 | Critical #3.1/#3.3, §4.3 | `fix(notes): redirect when signed out, wire theme toggle, flush save on pagehide, fix nav order` |
| 5 | §4.1 | `fix(comments): apply the first Firestore snapshot and wait for auth before listening` |
| 6 | Critical #4.1 | `fix(demo): route every page through getActiveStorage so demo never touches Firestore` |
| 7 | Critical #4.2 | `fix(demo): persist demo state in sessionStorage and add a Reset demo button` |
| 8 | Critical #4.3 | `fix(demo): exit demo mode on sign-in and show Sign in in place of Account` |
| 9 | §4.2, P1.3 | `fix(auth): clear all per-user caches and Firestore persistence on sign-out` |
| 10 | — | `build:` + `docs:` wrap-up, then prod rules deploy and PR (Will decides) |

## Phase 2 — Outline (to become a detailed plan)

Quick fixes come first, so that the refactors start from correct behavior.

1. **Review keeps hashtags on inline edit** (§4.5): call `extractTags(newValue)` in `review.js:736`. Remove the double fetch and the 30 s `setInterval`, and use `categories.subscribe()`.
2. **Categories page counts all categories of an idea** (§4.4): aggregate from `idea.categories`, not `idea.category`.
3. **Small UI fixes** (§4.6): `#text` `maxlength` 500 → 10 000 (to match `firestore.rules`). Add `theme-init.js` to `signin.html`.
4. **Vite chunks** (P2.1, §4.7): remove the `'canvas'` rule in `manualChunks`. Target: `signin.html` loads no Firestore chunk and no canvas chunk. Measure the size before and after, and record the values in the commit message. The report's figure of "<40 kB" is a guess; check it.
5. **Service-worker precache from the build** (P2.1, §4.8): `scripts/stamp-sw.mjs` writes every HTML page and every hashed `/assets/*` file into `PRECACHE_URLS`.
6. **Shared app shell** (P2.2): `src/lib/app-shell.js`. It does the nav (one order everywhere, plus a Categories link on mobile), the theme toggle (moves every page to `src/lib/theme.js` from Phase 1), a real `#sidebarSync` status, and the auth/demo guard. One page per commit.
7. **One idea-bubble renderer and inline editor** (P2.2) for `index.js`, `review.js` and `canvas-cards.js`. One commit for each caller.
8. **Remove `dist/` from Git** (P2.3): add `dist/` to `.gitignore`, run `git rm -r --cached dist`, and add a `predeploy` build hook to `firebase.json` hosting.
9. **Archive the old root `.md` logs** into `docs/archive/` (P2.3).
10. **Move the subprojects** `BucketofThoughts/`, `Front-end-dev/` and `react-app/` (P2.3). **Will decides:** delete them, move them to an `experimental` branch, or move them to a separate repo.
11. **Environments** (P2.3, §4.9): remove the `"development"` alias from `.firebaserc`. Read the Firebase config from `import.meta.env.VITE_FIREBASE_*`, with `.env.development` (BOT-Dev) and `.env.production` (prod).
12. **Rules unit tests** (P2.4): `@firebase/rules-unit-testing` with the Firestore emulator. This needs Java and `firebase-tools`; check these are on the machine. Cover `ideas`, `categorySettings` (including Phase 1's scoped-ID delete rule), `canvasLayouts`, `notes`, `noteFolders`, `comments`.

**In the report, but not in its roadmap. Put it in Phase 2:**
13. **Cloud Functions schema drift** (§4.10): add a hosting rewrite for `/api/**`, write `priority: ''`, set the primary `category`, and use the scoped `categorySettings` ID from Phase 1 Task 2. Tests: `(cd functions && npm test)`.

## Phase 3 — Outline (each feature needs a design first)

Each item below is a new feature. It gets its own `superpowers:brainstorming` session, then a spec in `docs/superpowers/specs/`, then a plan. Do not start one before Phase 2 task 6 (the app shell) is merged.

1. **Ideas ↔ Notes ↔ Canvas bridge:** "Promote idea to note" (idea + comments → rich note) and "Pin note to Canvas".
2. **Command palette (`Cmd/Ctrl + K`):** fuzzy search across ideas, notes, categories and canvas headers.
3. **iOS App Store readiness** (§4.11): native `@capacitor-firebase/authentication` (Google + Sign in with Apple, Guideline 4.8). Fix `Info.plist` (`CFBundleURLTypes`). Remove `limitsNavigationsToAppBoundDomains`, or add `WKAppBoundDomains`. Add Haptics. This needs Apple Developer account setup, which only Will can do.
4. **Canvas accessibility and performance:** keyboard card movement and focus cycling, pinch-zoom polish, and viewport culling above about 100 items.

## Decisions that are Will's

- Phase 1 Task 8: in demo mode, the Account links become "Sign in" links. Confirm this, or choose to hide them.
- Phase 1 Task 10: the `prod` rules deploy, and the PR to `main`.
- ~~Phase 2 task 10: what to do with the three subprojects.~~ Decided: local `experimental` branch (Phase 2 Task 12).
