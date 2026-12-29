import "../styles/main.css";
import "../styles/style.v1.css";
import "../styles/canvas.css";
import { getActiveStorage } from '../lib/storage/active-storage.js';
import { isDemo } from '../lib/demo/demo-mode.js';
const storage = getActiveStorage();
const { ideas, categories, canvas, pageNotes } = storage;
import { getCategoryAppearance, escapeHtml } from '../lib/utils.js';
import { auth } from '../lib/auth.js';
import { initAppShell, onDomReady } from '../lib/app-shell.js';
import { showToast } from '../lib/toast.js';
import { createCanvasEngine } from './canvas-engine.js';
import { createCardManager } from './canvas-cards.js';
import { createHeaderManager } from './canvas-headers.js';
import { createNoteCardManager } from './canvas-notes.js';
import { createSelectionManager } from './canvas-selection.js';
import { initComments, attachThread, openThread, closeThread } from './comments.js';
import { createOverlayDragController } from './canvas-overlay-drag.js';
import { parseDeepLink, consumeUrlParams } from '../lib/deep-links.js';
import { attachPromoteAction } from '../lib/idea-promotion.js';
import { createCanvasKeyboardController } from '../lib/canvas-keyboard.js';
import { createViewportCuller } from '../lib/canvas-culling.js';

// ── DOM refs ────────────────────────────────────────────────────

const viewportEl = document.getElementById('canvasViewport');
const surfaceEl = document.getElementById('canvasSurface');
const liveAnnouncerEl = document.getElementById('canvasLiveAnnouncer');
const addCategoryBtn = document.getElementById('addCategoryBtn');
const addNoteBtn = document.getElementById('addNoteBtn');
const addHeaderBtn = document.getElementById('addHeaderBtn');
const addOverlay = document.querySelector('.canvas-add-overlay');
const categoryMenu = document.getElementById('canvasCategoryMenu');
const categoryMenuContent = document.getElementById('canvasCategoryMenuContent');
const noteMenu = document.getElementById('canvasNoteMenu');
const noteMenuContent = document.getElementById('canvasNoteMenuContent');
const headerPillsContainer = document.getElementById('headerPills');
const zoomInBtn = document.getElementById('zoomInBtn');
const zoomOutBtn = document.getElementById('zoomOutBtn');
const zoomLevelDisplay = document.getElementById('zoomLevel');
const threadPanel = document.getElementById('canvasThreadPanel');
const threadPanelBody = document.getElementById('canvasThreadBody');
const threadPanelClose = document.getElementById('threadPanelClose');

// ── State ───────────────────────────────────────────────────────

let allIdeas = [];
let allNotes = [];
let categoryPalette = {};
let layout = { cards: [], headers: [], noteCards: [], viewport: { panX: 0, panY: 0, zoom: 1.0 } };
let engine = null;
let cardManager = null;
let headerManager = null;
let noteCardManager = null;
let selectionMgr = null;
let keyboardCtrl = null;
let viewportCuller = null;
let saveTimer = null;
let activeThreadIdeaId = null;
let threadPanelTrigger = null;
let closePanelTimer = null;
let overlayDragCtrl = null;
// Guard flag: true while we are flushing a save to Firestore so the echoed
// snapshot from subscribeToCanvasLayout does not trigger a redundant re-render.
let isSavingLocally = false;
// Guard flag: prevents debouncedSave from overwriting Firestore data with an
// empty layout before the initial Firestore load has completed.
let layoutLoaded = false;

// ── Init ────────────────────────────────────────────────────────

onDomReady(async () => {
    // 1. Init engine immediately (no data dependency)
    engine = createCanvasEngine(viewportEl, surfaceEl, {
        onViewportChange: ({ zoom }) => {
            zoomLevelDisplay.textContent = `${Math.round(zoom * 100)}%`;
            zoomLevelDisplay.setAttribute('aria-label', `Zoom level: ${Math.round(zoom * 100)}%`);
            viewportCuller?.schedule();
            debouncedSave();
        },
        onGestureStart: () => {
            cardManager?.unfocusCard();
            noteCardManager?.unfocusCard();
        },
    });

    // 2. Render cached data INSTANTLY (before auth resolves)
    if (!isDemo()) {
        const storedLayout = JSON.parse(localStorage.getItem('canvas_layout_v1') || 'null');
        // Use the cached layout only when it belongs to the signed-in user
        // (the canvas store stamps it with userId).
        const cachedLayout = storedLayout && auth.currentUser && storedLayout.userId === auth.currentUser.uid
            ? storedLayout
            : null;
        const cachedIdeas = ideas.getCached();
        const cachedNotes = pageNotes.getCached();
        const cachedPalette = JSON.parse(localStorage.getItem('category_settings_v1') || '{}');

        if (cachedLayout) {
            layout = {
                cards: Array.isArray(cachedLayout.cards) ? cachedLayout.cards : [],
                headers: Array.isArray(cachedLayout.headers) ? cachedLayout.headers : [],
                noteCards: Array.isArray(cachedLayout.noteCards) ? cachedLayout.noteCards : [],
                viewport: cachedLayout.viewport || { panX: 0, panY: 0, zoom: 1.0 },
            };
            allIdeas = cachedIdeas;
            allNotes = cachedNotes;
            categoryPalette = cachedPalette;

            engine.setState(layout.viewport);
            zoomLevelDisplay.textContent = `${Math.round(layout.viewport.zoom * 100)}%`;
            zoomLevelDisplay.setAttribute('aria-label', `Zoom level: ${Math.round(layout.viewport.zoom * 100)}%`);
        }
    }

    // 3. Init managers (needed for both cached and fresh render)
    cardManager = createCardManager(surfaceEl, engine, {
        onCardMoved: (categoryName, x, y) => {
            updateLayoutCard(categoryName, x, y);
            debouncedSave();
        },
        onCardRemoved: (categoryName) => {
            removeLayoutCard(categoryName);
            updateCanvasEmptyState();
            debouncedSave();
        },
        onCardResized: (categoryName, width, bodyHeight) => {
            updateLayoutCardSize(categoryName, width, bodyHeight);
            debouncedSave();
        },
    });

    headerManager = createHeaderManager(surfaceEl, headerPillsContainer, engine, {
        onHeaderMoved: (id, x, y) => {
            updateLayoutHeader(id, { x, y });
            debouncedSave();
        },
        onHeaderTextChanged: (id, text) => {
            updateLayoutHeader(id, { text });
            debouncedSave();
        },
        onHeaderDeleted: (id) => {
            removeLayoutHeader(id);
            updateCanvasEmptyState();
            debouncedSave();
        },
    });

    noteCardManager = createNoteCardManager(surfaceEl, engine, {
        onNoteCardMoved: (noteId, x, y) => {
            updateLayoutNoteCard(noteId, { x, y });
            debouncedSave();
        },
        onNoteCardRemoved: (noteId) => {
            removeLayoutNoteCard(noteId);
            updateCanvasEmptyState();
            debouncedSave();
        },
        onNoteCardResized: (noteId, width, bodyHeight) => {
            updateLayoutNoteCard(noteId, { width, bodyHeight });
            debouncedSave();
        },
    });

    selectionMgr = createSelectionManager(viewportEl, surfaceEl, engine, {
        onGroupMoved: (movedItems) => {
            movedItems.forEach(({ el, x, y }) => {
                if (el.classList.contains('canvas-card')) {
                    updateLayoutCard(el.dataset.category, x, y);
                } else if (el.classList.contains('canvas-header')) {
                    updateLayoutHeader(el.dataset.headerId, { x, y });
                } else if (el.classList.contains('canvas-note-card')) {
                    updateLayoutNoteCard(el.dataset.noteId, { x, y });
                }
            });
            debouncedSave();
        },
    });
    cardManager.setSelectionManager(selectionMgr);
    headerManager.setSelectionManager(selectionMgr);
    noteCardManager.setSelectionManager(selectionMgr);

    viewportCuller = createViewportCuller({
        viewportEl,
        surfaceEl,
        engine,
        dehydrate: (el) =>
            el.classList.contains('canvas-note-card')
                ? noteCardManager?.dehydrateCard(el)
                : cardManager?.dehydrateCard(el),
        hydrate: (el) =>
            el.classList.contains('canvas-note-card')
                ? noteCardManager?.hydrateCard(el)
                : cardManager?.hydrateCard(el),
    });

    keyboardCtrl = createCanvasKeyboardController({
        viewportEl,
        surfaceEl,
        announcerEl: liveAnnouncerEl,
        engine,
        selectionManager: selectionMgr,
        onItemMoved: (el, x, y) => {
            if (el.classList.contains('canvas-card')) {
                updateLayoutCard(el.dataset.category, x, y);
            } else if (el.classList.contains('canvas-header')) {
                updateLayoutHeader(el.dataset.headerId, { x, y });
            } else if (el.classList.contains('canvas-note-card')) {
                updateLayoutNoteCard(el.dataset.noteId, { x, y });
            }
            debouncedSave();
        },
        onGroupMoved: (movedItems) => {
            movedItems.forEach(({ el, x, y }) => {
                if (el.classList.contains('canvas-card')) {
                    updateLayoutCard(el.dataset.category, x, y);
                } else if (el.classList.contains('canvas-header')) {
                    updateLayoutHeader(el.dataset.headerId, { x, y });
                } else if (el.classList.contains('canvas-note-card')) {
                    updateLayoutNoteCard(el.dataset.noteId, { x, y });
                }
            });
            debouncedSave();
        },
        onItemResized: (el, width, bodyHeight) => {
            if (el.classList.contains('canvas-card')) {
                updateLayoutCardSize(el.dataset.category, width, bodyHeight);
            } else if (el.classList.contains('canvas-note-card')) {
                updateLayoutNoteCard(el.dataset.noteId, { width, bodyHeight });
            }
            debouncedSave();
        },
        onItemRemoved: (el) => {
            selectionMgr?.deselectItem?.(el);
            if (el.classList.contains('canvas-card')) {
                const cat = el.dataset.category;
                cardManager.removeCard(cat);
                removeLayoutCard(cat);
            } else if (el.classList.contains('canvas-header')) {
                const id = el.dataset.headerId;
                headerManager.removeHeader(id);
                removeLayoutHeader(id);
            } else if (el.classList.contains('canvas-note-card')) {
                const noteId = el.dataset.noteId;
                noteCardManager.removeNoteCard(noteId);
                removeLayoutNoteCard(noteId);
            }
            updateCanvasEmptyState();
            debouncedSave();
        },
    });

    // 4. Render cached cards + headers + notes instantly (before auth)
    if (layout) {
        layout.cards.forEach(card => {
            cardManager.addCard(card.categoryName, card.x, card.y, allIdeas, categoryPalette, card.width, card.bodyHeight);
        });
        layout.headers.forEach(header => {
            headerManager.addHeader(header.id, header.text, header.x, header.y);
        });
        (layout.noteCards || []).forEach(nc => {
            noteCardManager.addNoteCard(nc.noteId, nc.x, nc.y, allNotes, nc.width, nc.bodyHeight);
        });
        viewportCuller?.schedule();
        console.log('[canvas] Rendered cached layout instantly');
    }
    updateCanvasEmptyState();

    // 5. Wire up toolbar + thread panel (no data dependency)
    // Unfocus card when tapping empty canvas
    viewportEl.addEventListener('click', (e) => {
        if (e.target === viewportEl || e.target === surfaceEl) {
            cardManager?.unfocusCard();
            noteCardManager?.unfocusCard();
        }
    });

    initToolbar();
    initComments();
    initThreadPanel();
    overlayDragCtrl = createOverlayDragController(addOverlay, viewportEl);
    // A design tool to tune the pan. A normal production build does not contain it.
    if (import.meta.env.DEV || import.meta.env.VITE_PAN_PHYSICS) {
        import('./canvas-physics-panel.js').then(({ createPhysicsPanel }) => createPhysicsPanel(viewportEl.parentElement, engine));
    }

    // 6. Auth check (UI is already showing cached data)
    const { user, demo } = await initAppShell({ page: 'canvas' });
    if (!demo && !user) return;

    // 7. Load fresh data from Firestore (reconcile with cache)
    const [savedLayout, palette, initialNotes] = await Promise.all([
        canvas.load(),
        categories.getPalette(),
        pageNotes.getAll(),
    ]);
    allNotes = initialNotes;

    // Update layout if Firestore has newer data
    const layoutChanged = JSON.stringify(savedLayout) !== JSON.stringify(layout);
    if (layoutChanged) {
        layout = savedLayout;
        engine.setState(layout.viewport);
        zoomLevelDisplay.textContent = `${Math.round(layout.viewport.zoom * 100)}%`;
        zoomLevelDisplay.setAttribute('aria-label', `Zoom level: ${Math.round(layout.viewport.zoom * 100)}%`);

        // Clear and re-render cards/headers/notes with fresh layout
        cardManager.unfocusCard();
        noteCardManager.unfocusCard();
        surfaceEl.querySelectorAll('.canvas-card, .canvas-header, .canvas-note-card').forEach(el => el.remove());
        headerPillsContainer.innerHTML = '';
        layout.cards.forEach(card => {
            cardManager.addCard(card.categoryName, card.x, card.y, allIdeas, categoryPalette, card.width, card.bodyHeight);
        });
        layout.headers.forEach(header => {
            headerManager.addHeader(header.id, header.text, header.x, header.y);
        });
        (layout.noteCards || []).forEach(nc => {
            noteCardManager.addNoteCard(nc.noteId, nc.x, nc.y, allNotes, nc.width, nc.bodyHeight);
        });
        updateCanvasEmptyState();
        viewportCuller?.schedule();
    } else {
        noteCardManager.updateAllNotes(allNotes);
        viewportCuller?.schedule();
    }

    categoryPalette = palette;

    // Firestore data loaded — safe to allow saves now
    layoutLoaded = true;

    const deepLink = parseDeepLink(window.location.search);
    if (deepLink.canvasFocus) {
        applyCanvasFocusDeepLink(deepLink.canvasFocus);
    }

    // 8. Real-time listeners as single source of truth
    const unsubscribe = ideas.subscribe((ideas) => {
        allIdeas = ideas;
        cardManager.updateAllCards(ideas, categoryPalette);
    });

    const unsubNotes = pageNotes.subscribe((notes) => {
        allNotes = notes;
        noteCardManager.updateAllNotes(notes);
    });

    // 9. Real-time canvas layout listener — receives changes from other devices.
    //    The isSavingLocally guard suppresses the echo of our own writes.
    const unsubLayout = canvas.subscribe((remoteLayout) => {
        if (isSavingLocally) return;
        if (JSON.stringify(remoteLayout) === JSON.stringify(layout)) return;

        layout = remoteLayout;
        engine.setState(layout.viewport);
        zoomLevelDisplay.textContent = `${Math.round(layout.viewport.zoom * 100)}%`;
        zoomLevelDisplay.setAttribute('aria-label', `Zoom level: ${Math.round(layout.viewport.zoom * 100)}%`);

        cardManager.unfocusCard();
        noteCardManager.unfocusCard();
        surfaceEl.querySelectorAll('.canvas-card, .canvas-header, .canvas-note-card').forEach(el => el.remove());
        headerPillsContainer.innerHTML = '';
        layout.cards.forEach(card => {
            cardManager.addCard(card.categoryName, card.x, card.y, allIdeas, categoryPalette, card.width, card.bodyHeight);
        });
        layout.headers.forEach(header => {
            headerManager.addHeader(header.id, header.text, header.x, header.y);
        });
        (layout.noteCards || []).forEach(nc => {
            noteCardManager.addNoteCard(nc.noteId, nc.x, nc.y, allNotes, nc.width, nc.bodyHeight);
        });
        updateCanvasEmptyState();
        viewportCuller?.schedule();
    });

    // 10. Real-time category settings listener — keeps palette current across devices.
    const unsubCategorySettings = categories.subscribe((palette) => {
        categoryPalette = palette;
        cardManager.updateAllCards(allIdeas, categoryPalette);
    });

    const onResize = () => viewportCuller?.schedule();
    window.addEventListener('resize', onResize);

    window.addEventListener('beforeunload', () => {
        unsubscribe();
        unsubNotes();
        unsubLayout();
        unsubCategorySettings();
        window.removeEventListener('resize', onResize);
        keyboardCtrl?.destroy();
        viewportCuller?.destroy();
    });
});

// ── Visibility Change ────────────────────────────────────────────
// Force palette refresh when the tab/app returns from the background.
// The real-time layout listener handles idea/layout sync automatically;
// this only needs to cover the palette (category settings).

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
        flushPendingSave();
        return;
    }
    if (document.visibilityState === 'visible') {
        categories.getPalette({ force: true }).then(palette => {
            categoryPalette = palette;
            cardManager?.updateAllCards(allIdeas, categoryPalette);
        }).catch(console.error);
    }
});

// ── Canvas Empty State ───────────────────────────────────────────

function updateCanvasEmptyState() {
    const hasContent =
        layout &&
        (layout.cards.length > 0 ||
            layout.headers.length > 0 ||
            (Array.isArray(layout.noteCards) && layout.noteCards.length > 0));
    const existing = viewportEl?.querySelector('.canvas-empty-state');

    if (!hasContent) {
        if (!existing && viewportEl) {
            const el = document.createElement('div');
            el.className = 'canvas-empty-state';
            el.setAttribute('aria-live', 'polite');
            el.innerHTML = `
                <p class="canvas-empty-state__headline">Your canvas is empty</p>
                <p class="canvas-empty-state__hint">Tap <strong>Add List</strong> to place a category on the canvas.</p>
            `;
            viewportEl.appendChild(el);
        }
    } else {
        existing?.remove();
    }
}

// ── Layout mutations ────────────────────────────────────────────

function updateLayoutCard(categoryName, x, y) {
    const card = layout.cards.find(c => c.categoryName === categoryName);
    if (card) {
        card.x = x;
        card.y = y;
    }
}

function removeLayoutCard(categoryName) {
    layout.cards = layout.cards.filter(c => c.categoryName !== categoryName);
}

function updateLayoutCardSize(categoryName, width, bodyHeight) {
    const card = layout.cards.find(c => c.categoryName === categoryName);
    if (card) {
        card.width = width;
        if (bodyHeight != null) card.bodyHeight = bodyHeight;
    }
}

function updateLayoutHeader(id, updates) {
    const header = layout.headers.find(h => h.id === id);
    if (header) Object.assign(header, updates);
}

function removeLayoutHeader(id) {
    layout.headers = layout.headers.filter(h => h.id !== id);
}

function updateLayoutNoteCard(noteId, updates) {
    if (!Array.isArray(layout.noteCards)) layout.noteCards = [];
    const card = layout.noteCards.find(n => n.noteId === noteId);
    if (card) Object.assign(card, updates);
}

function removeLayoutNoteCard(noteId) {
    if (!Array.isArray(layout.noteCards)) return;
    layout.noteCards = layout.noteCards.filter(n => n.noteId !== noteId);
}

function saveNow() {
    saveTimer = null;
    layout.viewport = engine.getState();
    isSavingLocally = true;
    canvas.save(layout);
    // Reset the guard after the Firestore round-trip completes.
    // canvas.save() writes at once (this debounce is the only one), so 4 s
    // covers the network round-trip. The JSON.stringify equality guard in
    // subscribeToCanvasLayout is a second safety net if the snapshot is late.
    setTimeout(() => { isSavingLocally = false; }, 4000);
}

function debouncedSave() {
    if (!layoutLoaded) return; // Don't save until Firestore data is loaded
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 800);
}

// Start a pending save at once when the page goes away (MPA navigation,
// tab close, app backgrounded). The localStorage copy is written at once;
// the Firestore write is best effort and is kept in its offline cache only
// if the page lives long enough to queue it.
function flushPendingSave() {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveNow();
}

window.addEventListener('pagehide', flushPendingSave);

// ── Toolbar ─────────────────────────────────────────────────────

function initToolbar() {
    // Zoom controls
    zoomInBtn.addEventListener('click', () => engine.zoomIn());
    zoomOutBtn.addEventListener('click', () => engine.zoomOut());

    // Add Category
    addCategoryBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeNoteMenu();
        if (!categoryMenu.hidden) {
            closeCategoryMenu();
            return;
        }
        openCategoryMenu();
    });

    // Add Note
    addNoteBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        closeCategoryMenu();
        if (noteMenu && !noteMenu.hidden) {
            closeNoteMenu();
            return;
        }
        openNoteMenu();
    });

    // Close dropdown on outside click
    document.addEventListener('click', (e) => {
        if (!categoryMenu.hidden && !categoryMenu.contains(e.target) && !addCategoryBtn.contains(e.target)) {
            closeCategoryMenu();
        }
        if (noteMenu && !noteMenu.hidden && !noteMenu.contains(e.target) && !addNoteBtn?.contains(e.target)) {
            closeNoteMenu();
        }
    });

    // Add Header
    addHeaderBtn.addEventListener('click', () => {
        const rect = viewportEl.getBoundingClientRect();
        const center = engine.viewportToSurface(rect.left + rect.width / 2, rect.top + rect.height / 2);
        const snapped = engine.snapToGrid(center.x - 60, center.y - 20);
        const id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `hdr-${Date.now()}-${Math.random().toString(16).slice(2)}`;

        layout.headers.push({ id, text: 'New Header', x: snapped.x, y: snapped.y });
        headerManager.addHeader(id, 'New Header', snapped.x, snapped.y);
        updateCanvasEmptyState();
        debouncedSave();
    });
}

// ── Category dropdown ───────────────────────────────────────────

function openCategoryMenu() {
    const onCanvas = new Set(layout.cards.map(c => c.categoryName.toLowerCase()));
    const available = new Set();

    allIdeas.forEach(idea => {
        if (idea.archived) return;
        const cats = idea.categories || (idea.category ? [idea.category] : []);
        cats.forEach(c => {
            const trimmed = c.trim();
            if (trimmed && !onCanvas.has(trimmed.toLowerCase())) {
                available.add(trimmed);
            }
        });
    });

    categoryMenuContent.innerHTML = '';

    if (available.size === 0) {
        const empty = document.createElement('div');
        empty.className = 'md3-menu__empty';
        empty.textContent = available.size === 0 && layout.cards.length > 0
            ? 'All categories are on canvas'
            : 'No categories found';
        categoryMenuContent.appendChild(empty);
    } else {
        Array.from(available).sort().forEach(cat => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'md3-menu__item';
            btn.setAttribute('role', 'menuitem');

            const appearance = getCategoryAppearance(cat, categoryPalette);
            const dot = document.createElement('span');
            dot.className = `canvas-category-dot ${appearance.classes}`;
            if (appearance.style) {
                appearance.style.split(';').forEach(rule => {
                    const [p, v] = rule.split(':');
                    if (p && v) dot.style.setProperty(p.trim(), v.trim());
                });
            }
            btn.appendChild(dot);

            const label = document.createElement('span');
            label.textContent = cat;
            btn.appendChild(label);

            btn.addEventListener('click', () => {
                addCategoryToCanvas(cat);
                closeCategoryMenu();
            });
            categoryMenuContent.appendChild(btn);
        });
    }

    // Position above the add button (opens upward since button is at bottom-right)
    // Use visualViewport when available — on mobile with keyboard open, innerHeight
    // includes the hidden area behind the keyboard, causing the menu to misposition.
    const rect = addCategoryBtn.getBoundingClientRect();
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const vw = window.visualViewport?.width ?? window.innerWidth;
    categoryMenu.style.position = 'fixed';
    categoryMenu.style.bottom = `${vh - rect.top + 4}px`;
    categoryMenu.style.right = `${vw - rect.right}px`;
    categoryMenu.style.top = 'auto';
    categoryMenu.style.left = 'auto';
    categoryMenu.hidden = false;
    addCategoryBtn.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => categoryMenu.classList.add('is-open'));
}

function closeCategoryMenu() {
    categoryMenu.classList.remove('is-open');
    addCategoryBtn.setAttribute('aria-expanded', 'false');
    // Delay hiding until the CSS close transition completes (~200 ms)
    setTimeout(() => {
        if (!categoryMenu.classList.contains('is-open')) {
            categoryMenu.hidden = true;
        }
    }, 200);
}

function addCategoryToCanvas(categoryName) {
    const rect = viewportEl.getBoundingClientRect();
    const center = engine.viewportToSurface(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const snapped = engine.snapToGrid(center.x - 160, center.y - 100);

    layout.cards.push({ categoryName, x: snapped.x, y: snapped.y, width: 0, bodyHeight: 0 });
    const newCard = cardManager.addCard(categoryName, snapped.x, snapped.y, allIdeas, categoryPalette, 0);
    if (newCard) {
        cardManager.focusCard?.(newCard);
        centerOnCard(newCard, snapped);
    }
    updateCanvasEmptyState();
    debouncedSave();
    showToast(`Added "${categoryName}" to canvas`, { timeout: 1500 });
}

function openNoteMenu() {
    if (!noteMenu || !noteMenuContent || !addNoteBtn) return;
    if (!Array.isArray(layout.noteCards)) layout.noteCards = [];
    const onCanvas = new Set(layout.noteCards.map((n) => n.noteId));
    const available = allNotes.filter((n) => n?.id && !onCanvas.has(n.id));

    noteMenuContent.innerHTML = '';
    if (available.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'md3-menu__empty';
        empty.textContent = allNotes.length > 0 ? 'All notes are on canvas' : 'No notes yet';
        noteMenuContent.appendChild(empty);
    } else {
        available.forEach((note) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'md3-menu__item';
            btn.setAttribute('role', 'menuitem');
            btn.textContent = (note.title || '').trim() || 'Untitled';
            btn.addEventListener('click', () => {
                addNoteToCanvas(note);
                closeNoteMenu();
            });
            noteMenuContent.appendChild(btn);
        });
    }

    const rect = addNoteBtn.getBoundingClientRect();
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const vw = window.visualViewport?.width ?? window.innerWidth;
    noteMenu.style.position = 'fixed';
    noteMenu.style.bottom = `${vh - rect.top + 4}px`;
    noteMenu.style.right = `${vw - rect.right}px`;
    noteMenu.style.top = 'auto';
    noteMenu.style.left = 'auto';
    noteMenu.hidden = false;
    addNoteBtn.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => noteMenu.classList.add('is-open'));
}

function closeNoteMenu() {
    if (!noteMenu || !addNoteBtn) return;
    noteMenu.classList.remove('is-open');
    addNoteBtn.setAttribute('aria-expanded', 'false');
    setTimeout(() => {
        if (!noteMenu.classList.contains('is-open')) {
            noteMenu.hidden = true;
        }
    }, 200);
}

function addNoteToCanvas(note) {
    if (!note?.id) return;
    if (!Array.isArray(layout.noteCards)) layout.noteCards = [];
    const rect = viewportEl.getBoundingClientRect();
    const center = engine.viewportToSurface(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const snapped = engine.snapToGrid(center.x - 170, center.y - 120);

    layout.noteCards.push({ noteId: note.id, x: snapped.x, y: snapped.y, width: 0, bodyHeight: 0 });
    const cardEl = noteCardManager.addNoteCard(note.id, snapped.x, snapped.y, allNotes, 0, 0);
    if (cardEl) {
        noteCardManager.focusCard?.(cardEl);
        centerOnCard(cardEl, snapped);
    }
    updateCanvasEmptyState();
    debouncedSave();
    showToast(`Pinned "${(note.title || '').trim() || 'Untitled'}" to canvas`, { timeout: 1500 });
}

function centerOnCard(cardEl, coords) {
    if (!cardEl || !engine) return;

    const { zoom } = engine.getState();
    const viewportRect = viewportEl.getBoundingClientRect();
    const width = cardEl.offsetWidth || 320;
    const height = cardEl.offsetHeight || 240;
    const surfaceCenterX = (coords?.x ?? 0) + width / 2;
    const surfaceCenterY = (coords?.y ?? 0) + height / 2;

    const targetPanX = (viewportRect.width / 2) - surfaceCenterX * zoom;
    const targetPanY = (viewportRect.height / 2) - surfaceCenterY * zoom;

    engine.animateTo(targetPanX, targetPanY, zoom, 220);
}

function applyCanvasFocusDeepLink(canvasFocus) {
    if (!canvasFocus) return;
    const { kind, target } = canvasFocus;

    if (kind === 'category') {
        const cardData = layout.cards.find(
            (c) => c.categoryName.toLowerCase() === target.toLowerCase()
        );
        if (cardData) {
            const cardEl = surfaceEl.querySelector(
                `.canvas-card[data-category="${CSS.escape(cardData.categoryName)}"]`
            );
            if (cardEl) {
                cardManager?.focusCard?.(cardEl);
                centerOnCard(cardEl, cardData);
                cardEl.focus?.({ preventScroll: true });
            }
        }
    } else if (kind === 'header') {
        headerManager?.navigateToHeader?.(target);
        const headerEl = surfaceEl.querySelector(
            `.canvas-header[data-header-id="${CSS.escape(target)}"]`
        );
        headerEl?.focus?.({ preventScroll: true });
    } else if (kind === 'note') {
        const noteCard = (layout.noteCards || []).find((n) => n.noteId === target);
        if (noteCard) {
            const noteEl = surfaceEl.querySelector(
                `.canvas-note-card[data-note-id="${CSS.escape(target)}"]`
            );
            if (noteEl) {
                centerOnCard(noteEl, noteCard);
                noteEl.focus?.({ preventScroll: true });
            }
        }
    }

    consumeUrlParams(window, ['focus']);
}

// ── Thread Panel ─────────────────────────────────────────────────

function initThreadPanel() {
    // Close panel button
    threadPanelClose?.addEventListener('click', closeThreadPanel);
    if (threadPanel) {
        attachPromoteAction(threadPanel, {
            findIdea: (id) => allIdeas.find((i) => i.id === id),
            storage,
        });
    }

    // Delegated click on thread icons inside canvas cards
    surfaceEl.addEventListener('click', (e) => {
        const trigger = e.target.closest('.idea-thread');
        if (!trigger || !trigger.dataset.threadId) return;

        e.stopPropagation();
        const ideaId = trigger.dataset.threadId;

        // If same idea is already open, close panel
        if (activeThreadIdeaId === ideaId) {
            closeThreadPanel();
            return;
        }

        openThreadPanel(ideaId, trigger);
    });

    // Close panel on Escape — prioritise thread panel over card unfocus
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (activeThreadIdeaId) {
                closeThreadPanel();
                return; // Don't also unfocus the card
            }
            cardManager?.unfocusCard();
        }
    });
}

function openThreadPanel(ideaId, triggerEl) {
    if (closePanelTimer) {
        clearTimeout(closePanelTimer);
        closePanelTimer = null;
    }

    // Always unsubscribe any existing Firestore listener for this ideaId before
    // re-attaching, to prevent duplicate subscriptions when the same idea is
    // reopened (Fix 3 + Fix 7 combined).
    if (activeThreadIdeaId) {
        closeThread(activeThreadIdeaId);
    }
    // Also clean up the target ideaId's subscription if it differs from the
    // previously active one (e.g. panel was closed mid-animation).
    if (ideaId !== activeThreadIdeaId) {
        closeThread(ideaId);
    }

    activeThreadIdeaId = ideaId;

    // Find the idea data
    const idea = allIdeas.find(i => i.id === ideaId);
    if (!idea) return;

    // Build panel content: show idea text + thread notes
    threadPanelBody.innerHTML = '';

    // Idea preview
    const preview = document.createElement('div');
    preview.className = 'canvas-thread-panel__preview';
    const isPromoted = Boolean((idea.promotedToNoteId || '').trim());
    const promoteLabel = isPromoted ? 'Open promoted note' : 'Promote to note';
    const promoteAttr = isPromoted ? ` data-promoted-note-id="${escapeHtml(idea.promotedToNoteId.trim())}"` : '';
    preview.innerHTML = `
        <p class="canvas-thread-panel__idea-text">${escapeHtml(idea.text)}</p>
        <div class="idea-actions" style="margin-top: 0.5rem;">
            <button type="button" class="idea-promote${isPromoted ? ' is-active' : ''}" data-promote-id="${escapeHtml(String(idea.id))}"${promoteAttr} title="${promoteLabel}" aria-label="${promoteLabel}">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path><path d="M15 3h6v6M21 3l-8.5 8.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path></svg>
            </button>
        </div>
    `;
    threadPanelBody.appendChild(preview);

    // Comments container (attachThread will add the thread UI here)
    const threadHost = document.createElement('div');
    threadHost.className = 'canvas-thread-panel__thread-host';
    threadPanelBody.appendChild(threadHost);

    // Attach and open thread
    attachThread(threadHost, ideaId);
    openThread(ideaId);

    // Store trigger for focus return on close
    threadPanelTrigger = triggerEl || null;

    // Show panel
    threadPanel.hidden = false;
    requestAnimationFrame(() => {
        threadPanel.classList.add('is-open');
        threadPanelClose?.focus();
    });
}

function closeThreadPanel() {
    const triggerToReturn = threadPanelTrigger;
    threadPanelTrigger = null;

    if (activeThreadIdeaId) {
        closeThread(activeThreadIdeaId);
        activeThreadIdeaId = null;
    }

    threadPanel.classList.remove('is-open');
    // Wait for CSS close transition to finish before hiding
    closePanelTimer = setTimeout(() => {
        if (!threadPanel.classList.contains('is-open')) {
            threadPanel.hidden = true;
            threadPanelBody.innerHTML = '';
        }
        closePanelTimer = null;
    }, 260);

    // Return focus to the element that triggered the panel
    if (triggerToReturn && typeof triggerToReturn.focus === 'function') {
        triggerToReturn.focus();
    }
}
