import "../styles/main.css";
import "../styles/style.v1.css";
import { getActiveStorage } from '../lib/storage/active-storage.js';
const storage = getActiveStorage();
const { ideas, categories } = storage;
import { escapeHtml, extractTags, formatTextContent } from '../lib/utils.js';
import { initAppShell, onDomReady } from '../lib/app-shell.js';
import { initComments, attachThread, toggleThread, cleanupComments } from './comments.js';
import { showToast } from '../lib/toast.js';
import { createCategoryDropdownController } from './category-dropdown.js';
import { initSwipeGestures } from './idea-bubble.js';
import { renderIdeaBubble, openInlineEditor, PRIORITY_BADGES, PRIORITY_CYCLE } from '../lib/idea-bubble.js';
import { showConfirmDialog } from '../lib/confirm-dialog.js';
import { parseDeepLink, consumeUrlParams } from '../lib/deep-links.js';
import { attachPromoteAction } from '../lib/idea-promotion.js';
import { hapticImpact, hapticSelection } from '../lib/haptics.js';
import { watchKeyboardInset } from '../lib/keyboard-inset.js';
import { createFeedTabs } from '../lib/feed-tabs.js';
import { isDemo, DEMO_STATE_PREFIX } from '../lib/demo/demo-mode.js';
import { countIdeasByCategory, filterIdeasByCategory, UNCATEGORIZED } from '../lib/category-stats.js';

// --- Constants ---
const CATEGORY_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base' });

// --- DOM Elements ---
const $ = sel => document.querySelector(sel);

// Dashboard sections
const pinnedSection = $('#pinnedSection');
const pinnedFeed = $('#pinnedFeed');
const ideasFeed = $('#ideasFeed');
const feedCount = $('#feedCount');
const pinnedCount = $('#pinnedCount');
const pinnedToggle = $('#pinnedToggle');
const mainPanel = $('#mainPanel');
const hiddenFeed = $('#hiddenFeed');
const categoryFeed = $('#categoryFeed');

// Feed tabs
const feedTabList = $('#feedTabs');
const categoryTab = $('#tabCategory');
const categoryTabLabel = $('#tabCategoryLabel');
const feedCategoryMenu = $('#feedCategoryMenu');

// Quick capture bar (bottom of the page on phones, top on desktop)
const captureForm = $('#ideaForm');
const textInput = $('#text');
const categorySelect = $('#categorySelect');
const prioritySelect = $('#prioritySelect');
const categoryNew = $('#categoryNew');
const categorySelectBtn = $('#categorySelectBtn');
const categoryLabel = $('#categoryLabel');
const saveBtn = $('.capture-form__send');

// Category Edit Dropdown
const categoryEditDropdown = document.getElementById('categoryEditDropdown');
const categoryEditDropdownContent = document.getElementById('categoryEditDropdownContent');

// --- Global State ---
let state = {
    allIdeas: [],
    availableCategories: [],
    categoryPalette: {},
    categoryUsage: {},
    activeFeed: 'main', // 'category' | 'main' | 'hidden'
    feedCategory: '', // the category that the Category tab shows
    pinsExpanded: false, // false: only the latest pinned idea is on screen
    openPins: new Set(), // ids of the long pinned ideas that show all their text
};

// --- Initialization ---
async function initialize() {
    console.log('[index] Initializing page...');

    // 1. Show the copy from the last visit at once. The sign-in check needs the
    //    network, which can take seconds on a phone. Sign-out removes the copy,
    //    and step 2 removes it from the screen if another person is signed in.
    const { userId: copyUserId, ideas: cachedIdeas } = ideas.getStartCopy();
    if (cachedIdeas.length) {
        state.categoryPalette = readCachedPalette();
        state.allIdeas = cachedIdeas;
        renderDashboard(cachedIdeas);
        // Populate category list from cache
        const cachedCats = new Set();
        cachedIdeas.forEach(i => {
            const cats = i.categories || (i.category ? [i.category] : []);
            cats.forEach(c => { if (c?.trim()) cachedCats.add(c.trim()); });
        });
        state.availableCategories = Array.from(cachedCats);
        console.log('[index] Rendered cached data instantly');
    }

    // 2. Auth check (runs while cached UI is already visible)
    const { user, demo } = await initAppShell({ page: 'index' });
    if (!demo && !user) return;
    if (!demo && cachedIdeas.length && copyUserId !== user.uid) {
        state.allIdeas = [];
        state.categoryPalette = {};
        state.availableCategories = [];
        setFeedCategory('');
        clearFeeds();
    }

    const deepLink = parseDeepLink(window.location.search);
    if (deepLink.action === 'new-idea') {
        consumeUrlParams(window, ['action']);
        requestAnimationFrame(() => textInput?.focus());
    }

    initComments();
    attachPromoteAction(document, {
        findIdea: (id) => state.allIdeas.find((i) => i.id === id),
        storage,
    });

    // To-do list archived 2026-10 — see src/js/todos.js to restore it.

    // 3. Refresh palette in background (don't block on it)
    refreshCategoryPalette().catch(console.error);

    // 4. Subscribe to real-time listener as single source of truth
    // This replaces the old pattern of getIdeas() + ideas.subscribe() (double fetch)
    const unsubscribe = ideas.subscribe((ideas) => {
        // The first data is most often the same as the copy on screen. Drawing it
        // again would close an open editor or thread for nothing.
        state.allIdeas = ideas;
        updateCategoryList().catch(console.error);
        if (!ideas.length || ideasKey(ideas) !== drawnIdeasKey) renderDashboard(ideas);
    });

    // 5. Real-time category settings listener — keeps palette current across devices.
    const unsubCategorySettings = categories.subscribe((palette) => {
        applyPalette(palette);
    });

    window.addEventListener('beforeunload', () => {
        unsubscribe();
        unsubCategorySettings();
        cleanupComments();
    });
}

function readCachedPalette() {
    try {
        return JSON.parse(localStorage.getItem('category_settings_v1')) || {};
    } catch {
        return {};
    }
}

// What the last drawing showed, as text. (Not the objects: a menu can edit those.)
let drawnIdeasKey = '';

// Archived ideas are not on this page, so they do not count as a difference
function ideasKey(ideas) {
    return JSON.stringify(ideas.filter((i) => !i.archived));
}

onDomReady(() => {
    initialize().catch(console.error);
    initQuickCapture();
    initFeedTabs();
    initReadMore();
    pinnedToggle?.addEventListener('click', () => {
        state.pinsExpanded = !state.pinsExpanded;
        renderDashboard(state.allIdeas);
    });
});

// --- Quick Capture Bar ---

// Desktop only: on phones, focusing on load would open the keyboard over the page.
const prefersAutoFocus = () =>
    window.matchMedia('(min-width: 1024px) and (pointer: fine)').matches;

function initQuickCapture() {
    captureForm?.addEventListener('submit', handleIdeaSave);
    watchKeyboardInset();
    publishCaptureBarHeight();
    // The bar moves with the keyboard, so an open menu must follow it
    window.visualViewport?.addEventListener('resize', () => {
        if (inputCategoryMenu?.classList.contains('is-open')) positionInputCategoryMenu();
    });

    // Keep the focus in the text field when a button is tapped. Without this,
    // iOS closes the keyboard and the bar jumps away from the finger.
    [captureForm, inputCategoryMenu].forEach((el) => {
        el?.addEventListener('mousedown', (e) => {
            if (e.target.closest('button')) e.preventDefault();
        });
    });

    // Show the category and send controls only while the bar is in use
    captureForm?.addEventListener('focusin', () => setCaptureActive(true));
    captureForm?.addEventListener('focusout', () => {
        // Wait for focus to land, so moving between controls in the bar keeps it open
        requestAnimationFrame(() => {
            const inMenu = inputCategoryMenu?.contains(document.activeElement);
            if (!captureForm.contains(document.activeElement) && !inMenu && !textInput.value.trim()) {
                setCaptureActive(false);
            }
        });
    });

    // Auto-resize textarea
    textInput?.addEventListener('input', () => {
        autoSizeTextInput();
        if (saveBtn) saveBtn.hidden = !textInput.value.trim();
    });

    // Enter saves; Shift+Enter adds a new line
    textInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            captureForm?.requestSubmit();
        }
    });

    // Category button (opens dropdown)
    categorySelectBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleInputCategoryMenu();
    });

    // Inline category text input — typing directly sets the category
    categoryNew?.addEventListener('input', () => {
        updateCategoryLabel();
    });

    // Escape closes the category menu first, then leaves the bar
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (inputCategoryMenu?.classList.contains('is-open')) {
            closeInputCategoryMenu();
            return;
        }
        if (captureForm?.contains(document.activeElement)) {
            document.activeElement.blur();
        }
    });

    if (saveBtn) saveBtn.hidden = true;
    if (prefersAutoFocus()) {
        textInput?.focus();
        // focusin does not fire when the window itself is not focused yet
        setCaptureActive(true);
    }
}

// Toasts sit just above the bar, which grows with the text and the controls
function publishCaptureBarHeight() {
    if (!captureForm || !window.ResizeObserver) return;
    new ResizeObserver(() => {
        document.body.style.setProperty('--capture-bar-height', `${captureForm.offsetHeight}px`);
    }).observe(captureForm);
}

function setCaptureActive(active) {
    captureForm?.classList.toggle('is-active', active);
}

function autoSizeTextInput() {
    if (!textInput) return;
    textInput.style.height = 'auto';
    textInput.style.height = `${Math.min(textInput.scrollHeight, 200)}px`;
}

function focusQuickCapture() {
    textInput?.focus();
    textInput?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

async function handleIdeaSave(e) {
    e.preventDefault();
    const text = textInput.value.trim();
    if (!text) return;

    const cat = categoryNew?.value?.trim() || categorySelect?.value?.trim() || '';
    const ideaCategories = cat ? [cat] : [];
    const priority = prioritySelect?.value || '';
    const tags = extractTags(text);
    const idea = {
        id: (window.crypto?.randomUUID?.()) || `idea-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        text,
        category: ideaCategories[0] || '',
        categories: ideaCategories,
        tags,
        priority,
        createdAt: Date.now()
    };

    try {
        await ideas.save(idea);
        if (idea.category) categories.trackUsage(idea.category);
        textInput.value = '';
        autoSizeTextInput();
        if (saveBtn) saveBtn.hidden = true;
        if (categoryNew) categoryNew.value = '';
        if (prioritySelect) prioritySelect.value = '';
        updateCategoryLabel();
        // No need to force-refetch — the snapshot listener will deliver the update
        showToast('Saved!', { tone: 'success', timeout: 1200 });
        // Stay in the bar so the next thought can be typed straight away
        textInput.focus();
    } catch (err) {
        console.error('Unable to save idea', err);
        showToast('Failed to save', { tone: 'error' });
    }
}

// --- Input Category Menu ---

const inputCategoryMenu = document.getElementById('inputCategoryMenu');

function toggleInputCategoryMenu() {
    if (!inputCategoryMenu || !categorySelectBtn) return;
    const isOpen = inputCategoryMenu.classList.contains('is-open');
    if (isOpen) { closeInputCategoryMenu(); return; }
    populateInputCategoryMenu();

    positionInputCategoryMenu();
    inputCategoryMenu.style.zIndex = '250';
    inputCategoryMenu.classList.add('is-open');
}

function positionInputCategoryMenu() {
    // Open toward the side with more space: up on phones, down on desktop
    const rect = categorySelectBtn.getBoundingClientRect();
    const pageHeight = document.documentElement.clientHeight;
    const spaceAbove = rect.top;
    const keyboard = parseFloat(document.documentElement.style.getPropertyValue('--keyboard-inset')) || 0;
    const spaceBelow = pageHeight - keyboard - rect.bottom;
    const opensUp = spaceAbove > spaceBelow;
    // Going up, stop below the status bar (main content starts under it)
    const topEdge = parseFloat(getComputedStyle($('.main-content-wrap')).paddingTop) || 0;
    const availableHeight = opensUp ? spaceAbove - topEdge - 8 : spaceBelow - 16;
    inputCategoryMenu.classList.toggle('md3-menu--up', opensUp);
    inputCategoryMenu.style.top = opensUp ? 'auto' : `${rect.bottom + 8}px`;
    inputCategoryMenu.style.bottom = opensUp ? `${pageHeight - rect.top + 8}px` : 'auto';
    inputCategoryMenu.style.left = `${rect.left}px`;
    inputCategoryMenu.style.maxHeight = `${Math.min(340, availableHeight)}px`;
}

function closeInputCategoryMenu() {
    inputCategoryMenu?.classList.remove('is-open');
}

function populateInputCategoryMenu() {
    if (!inputCategoryMenu) return;
    inputCategoryMenu.innerHTML = '';

    // New category search/create input
    const searchDiv = document.createElement('div');
    searchDiv.className = 'md3-menu__search';
    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'md3-menu__search-input';
    searchInput.placeholder = 'Search or create category...';
    searchInput.autocomplete = 'off';
    searchDiv.appendChild(searchInput);
    inputCategoryMenu.appendChild(searchDiv);

    const scrollArea = document.createElement('div');
    scrollArea.className = 'md3-menu__scroll';

    const currentCat = categoryNew?.value || '';

    function renderOptions(filter = '') {
        scrollArea.innerHTML = '';
        const term = filter.trim().toLowerCase();

        // Uncategorized option (only when no filter)
        if (!term) {
            const uncatBtn = document.createElement('button');
            uncatBtn.type = 'button';
            uncatBtn.className = 'md3-menu__item';
            uncatBtn.textContent = 'Uncategorized';
            if (!currentCat) uncatBtn.classList.add('is-selected');
            uncatBtn.onclick = () => selectInputCategory('');
            scrollArea.appendChild(uncatBtn);
        }

        const sorted = state.availableCategories
            .filter(c => c !== '__uncategorized__')
            .filter(c => !term || c.toLowerCase().includes(term))
            .sort((a, b) => CATEGORY_COLLATOR.compare(a, b));

        sorted.forEach(cat => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'md3-menu__item';
            btn.textContent = cat;
            if (currentCat === cat) btn.classList.add('is-selected');
            btn.onclick = () => selectInputCategory(cat);
            scrollArea.appendChild(btn);
        });

        // If typed text doesn't match any existing category, show "Create" option
        const exactMatch = term && sorted.some(c => c.toLowerCase() === term);
        if (term && !exactMatch) {
            const divider = document.createElement('div');
            divider.className = 'md3-menu__divider';
            scrollArea.appendChild(divider);

            const createBtn = document.createElement('button');
            createBtn.type = 'button';
            createBtn.className = 'md3-menu__item';
            createBtn.innerHTML = `<strong>Create &ldquo;${escapeHtml(filter.trim())}&rdquo;</strong>`;
            createBtn.onclick = () => selectInputCategory(filter.trim());
            scrollArea.appendChild(createBtn);
        }
    }

    renderOptions();
    inputCategoryMenu.appendChild(scrollArea);

    // Wire up search input
    searchInput.addEventListener('input', () => renderOptions(searchInput.value));
    searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const val = searchInput.value.trim();
            if (val) {
                selectInputCategory(val);
            }
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            closeInputCategoryMenu();
        }
    });
    // Prevent click from propagating (which would close the menu)
    searchInput.addEventListener('click', (e) => e.stopPropagation());

    // Focus the search input after menu opens
    requestAnimationFrame(() => searchInput.focus());
}

function selectInputCategory(category) {
    if (categoryNew) categoryNew.value = category;
    if (categorySelect) categorySelect.value = category;
    updateCategoryLabel();
    closeInputCategoryMenu();
    textInput?.focus();
}

function updateCategoryLabel() {
    const cat = categoryNew?.value?.trim() || categorySelect?.value?.trim() || '';
    if (categoryLabel) categoryLabel.textContent = cat || 'Category';
    if (categorySelectBtn) {
        categorySelectBtn.classList.toggle('has-category', !!cat);
    }
}

// Close input menu on global click
document.addEventListener('click', (e) => {
    if (inputCategoryMenu?.classList.contains('is-open')) {
        if (!inputCategoryMenu.contains(e.target) && !categorySelectBtn?.contains(e.target)) {
            closeInputCategoryMenu();
        }
    }
    // Category dropdown outside click
    if (categoryEditDropdown && !categoryEditDropdown.hidden) {
        const dropdownAnchor = categoryDropdown.getAnchor();
        const isAnchor = dropdownAnchor && (dropdownAnchor === e.target || dropdownAnchor.contains?.(e.target));
        if (!categoryEditDropdown.contains(e.target) && !isAnchor) categoryDropdown.close();
    }
});

// --- Feed Tabs ---

// The Category tab keeps the last picked category for the next visit. A demo
// visitor's choice stays with the demo, away from the choice of a real user.
const FEED_CATEGORY_KEY = 'capture_feed_category_v1';
const feedCategoryStore = () => (isDemo()
    ? { area: sessionStorage, key: DEMO_STATE_PREFIX + FEED_CATEGORY_KEY }
    : { area: localStorage, key: FEED_CATEGORY_KEY });

function readFeedCategory() {
    try {
        const { area, key } = feedCategoryStore();
        return area.getItem(key) || '';
    } catch {
        return '';
    }
}

function setFeedCategory(value) {
    state.feedCategory = value;
    if (categoryTabLabel) {
        categoryTabLabel.textContent = (value === UNCATEGORIZED ? 'Uncategorized' : value) || 'Category';
    }
    try {
        const { area, key } = feedCategoryStore();
        if (value) area.setItem(key, value);
        else area.removeItem(key);
    } catch {
        // storage full or blocked: the choice lasts until the page closes
    }
}

function initFeedTabs() {
    if (!feedTabList) return;
    setFeedCategory(readFeedCategory());

    // Capture phase: this runs before the tab changes the feed
    let feedBeforeClick = state.activeFeed;
    feedTabList.addEventListener('click', () => { feedBeforeClick = state.activeFeed; }, true);

    createFeedTabs(feedTabList, {
        onChange: (feed) => {
            state.activeFeed = feed;
            closeFeedCategoryMenu();
            renderDashboard(state.allIdeas);
        },
    });

    // The first click on Category shows the ideas of the last picked category. The
    // next click offers the choice, and so does the first when none is picked yet.
    // This listener comes after the tabs' own, so the feed has changed already.
    feedTabList.addEventListener('click', (e) => {
        if (!categoryTab?.contains(e.target)) return;
        if (feedBeforeClick !== 'category' && state.feedCategory) return;
        if (feedCategoryMenu.classList.contains('is-open')) closeFeedCategoryMenu();
        else openFeedCategoryMenu({ focus: e.detail === 0 }); // detail 0: keyboard
    });

    // The button in the empty Category feed
    categoryFeed?.addEventListener('click', (e) => {
        if (e.target.closest('[data-pick-category]')) openFeedCategoryMenu();
    });

    document.addEventListener('click', (e) => {
        const inside = feedCategoryMenu?.contains(e.target) || categoryTab?.contains(e.target)
            || e.target.closest('[data-pick-category]');
        if (!inside) closeFeedCategoryMenu();
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && feedCategoryMenu?.classList.contains('is-open')) {
            closeFeedCategoryMenu();
            categoryTab?.focus();
        }
    });
}

function openFeedCategoryMenu({ focus = false } = {}) {
    if (!feedCategoryMenu || !categoryTab) return;
    const { active, uncategorizedActive } = countIdeasByCategory(getActiveIdeas(state.allIdeas));
    const options = Object.keys(active)
        .sort((a, b) => CATEGORY_COLLATOR.compare(a, b))
        .map((name) => ({ value: name, label: name, count: active[name] }));
    if (uncategorizedActive) {
        options.push({ value: UNCATEGORIZED, label: 'Uncategorized', count: uncategorizedActive });
    }

    const list = document.createElement('div');
    list.className = 'md3-menu__scroll';
    options.forEach(({ value, label, count }) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'md3-menu__item';
        const isSelected = value === state.feedCategory;
        item.classList.toggle('is-selected', isSelected);
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('aria-checked', String(isSelected));
        const name = document.createElement('span');
        name.textContent = label;
        const total = document.createElement('span');
        total.className = 'feed-category-menu__count';
        total.textContent = count;
        item.append(name, total);
        item.addEventListener('click', () => {
            setFeedCategory(value);
            closeFeedCategoryMenu();
            renderDashboard(state.allIdeas);
            categoryFeed.closest('.feed-scroll').scrollTop = 0;
            categoryTab.focus();
        });
        list.appendChild(item);
    });
    if (!options.length) {
        list.innerHTML = '<p class="feed-category-menu__empty">No categories yet.</p>';
    }
    feedCategoryMenu.replaceChildren(list);

    const rect = categoryTab.getBoundingClientRect();
    feedCategoryMenu.style.top = `${rect.bottom + 8}px`;
    feedCategoryMenu.style.left = `${rect.left}px`;
    feedCategoryMenu.classList.add('is-open');
    categoryTab.setAttribute('aria-expanded', 'true');
    if (focus) requestAnimationFrame(() => (list.querySelector('.is-selected') || list.querySelector('button'))?.focus());
}

function closeFeedCategoryMenu() {
    feedCategoryMenu?.classList.remove('is-open');
    categoryTab?.setAttribute('aria-expanded', 'false');
}

// --- Dashboard Rendering ---

const getActiveIdeas = (ideas) => ideas.filter(i => !i.archived && !i.hidden);

function renderDashboard(ideas) {
    drawnIdeasKey = ideasKey(ideas);
    const ordered = [...ideas].sort((a, b) => b.createdAt - a.createdAt);
    const activePool = getActiveIdeas(ordered);
    computeCategoryUsage(activePool);

    renderFirstRunEmpty(ideas);

    // One idea can be in two feeds, and comment threads find an idea by its id.
    // So only the feed on screen has content.
    clearFeeds();

    if (state.activeFeed === 'category') {
        renderCategoryFeed(activePool);
    } else if (state.activeFeed === 'hidden') {
        renderHiddenFeed(ordered.filter(i => !i.archived && i.hidden));
    } else {
        renderPinnedSection(activePool.filter(i => i.pinned));
        renderFeedSection(activePool.filter(i => !i.pinned && !shouldHideFromFeed(i)));
    }
}

function clearFeeds() {
    [pinnedFeed, ideasFeed, categoryFeed, hiddenFeed].forEach(feed => feed?.replaceChildren());
}

function renderFirstRunEmpty(ideas) {
    if (!mainPanel) return;

    const existingEmpty = document.getElementById('firstRunEmpty');

    if (ideas.length === 0) {
        if (!existingEmpty) {
            const emptyEl = document.createElement('div');
            emptyEl.id = 'firstRunEmpty';
            emptyEl.className = 'dash-empty dash-empty--hero';
            emptyEl.setAttribute('aria-live', 'polite');
            emptyEl.innerHTML = `
                <p class="dash-empty__headline">No ideas yet</p>
                <p class="dash-empty__hint">Type in the box to capture your first thought.</p>
            `;
            mainPanel.prepend(emptyEl);
        }
    } else {
        existingEmpty?.remove();
    }
}

function renderPinnedSection(pinnedIdeas) {
    if (!pinnedFeed || !pinnedSection) return;

    // Latest pin first. Ideas pinned before pinnedAt existed use their creation time.
    const sorted = [...pinnedIdeas].sort((a, b) => (b.pinnedAt || b.createdAt) - (a.pinnedAt || a.createdAt));

    if (pinnedCount) pinnedCount.textContent = sorted.length ? `${sorted.length}` : '';

    if (sorted.length < 2) state.pinsExpanded = false;
    pinnedSection.classList.toggle('is-expanded', state.pinsExpanded);
    if (pinnedToggle) {
        pinnedToggle.hidden = sorted.length < 2;
        pinnedToggle.setAttribute('aria-expanded', String(state.pinsExpanded));
        pinnedToggle.setAttribute('aria-label', state.pinsExpanded
            ? 'Show only the latest pinned idea'
            : `Show all ${sorted.length} pinned ideas`);
    }

    if (!sorted.length) {
        pinnedFeed.innerHTML = '<p class="dash-empty">Pin your important ideas to see them here.</p>';
        return;
    }

    renderIdeaList(pinnedFeed, state.pinsExpanded ? sorted : sorted.slice(0, 1), { hiddenView: false });
    updateReadMore();
}

// Cut long pinned ideas to a few rows (.is-clamped) and give those a button.
function updateReadMore() {
    pinnedFeed.querySelectorAll('.idea-row').forEach((row) => {
        const textEl = row.querySelector('.idea-text');
        if (!textEl || textEl.hidden) return; // hidden: the inline editor is open
        const isOpen = state.openPins.has(row.dataset.id);
        textEl.classList.toggle('is-clamped', !isOpen);

        let button = row.querySelector('.idea-read-more');
        const isLong = isOpen || textEl.scrollHeight > textEl.clientHeight + 1;
        if (!isLong) {
            button?.remove();
            return;
        }
        if (!button) {
            button = document.createElement('button');
            button.type = 'button';
            button.className = 'idea-read-more';
            textEl.after(button);
        }
        button.textContent = isOpen ? 'Show less' : 'Read more';
        button.setAttribute('aria-expanded', String(isOpen));
    });
}

function initReadMore() {
    pinnedFeed?.addEventListener('click', (e) => {
        const button = e.target.closest('.idea-read-more');
        if (!button) return;
        const { id } = button.closest('.idea-row').dataset;
        if (!state.openPins.delete(id)) state.openPins.add(id);
        updateReadMore();
    });

    // Another width (a turned phone) changes how many rows the text needs
    if (!pinnedFeed || !window.ResizeObserver) return;
    let width = pinnedFeed.clientWidth;
    new ResizeObserver(() => {
        if (pinnedFeed.clientWidth === width) return;
        width = pinnedFeed.clientWidth;
        updateReadMore();
    }).observe(pinnedFeed);
}

function isCategoryHiddenInFeed(name) {
    const trimmed = (name || '').trim();
    if (!trimmed) return false;
    const entry = state.categoryPalette[trimmed];
    return entry && entry.visible === false;
}

// Mirrors the original feed: ideas in a category toggled hidden on the
// Categories page stay out of the feed.
function shouldHideFromFeed(idea) {
    const cats = getIdeaCategoriesList(idea);
    if (!cats.length) return isCategoryHiddenInFeed('__uncategorized__');
    return cats.some(cat => isCategoryHiddenInFeed(cat));
}

function renderFeedSection(feedIdeas) {
    if (!ideasFeed) return;

    const sorted = [...feedIdeas].sort((a, b) => b.createdAt - a.createdAt);

    if (feedCount) feedCount.textContent = sorted.length ? `${sorted.length}` : '';

    if (!sorted.length) {
        ideasFeed.innerHTML = '<p class="dash-empty">New ideas you capture will show up here.</p>';
        return;
    }

    renderIdeaList(ideasFeed, sorted, { hiddenView: false });
}

function renderCategoryFeed(activeIdeas) {
    if (!categoryFeed) return;

    if (!state.feedCategory) {
        categoryFeed.innerHTML = `
            <div class="dash-empty">
                <p class="dash-empty__hint">Pick a category to see its ideas.</p>
                <button type="button" class="dash-empty__action" data-pick-category>Choose category</button>
            </div>`;
        return;
    }

    const matches = filterIdeasByCategory(activeIdeas, state.feedCategory);
    if (!matches.length) {
        categoryFeed.innerHTML = '<p class="dash-empty">No ideas in this category.</p>';
        return;
    }
    renderIdeaList(categoryFeed, matches, { hiddenView: false });
}

function renderHiddenFeed(hiddenIdeas) {
    if (!hiddenFeed) return;
    renderIdeaList(hiddenFeed, hiddenIdeas, { hiddenView: true });
}

// --- Shared Idea List Renderer ---

function getIdeaCategoriesList(idea) {
    return Array.isArray(idea?.categories)
        ? idea.categories.filter(Boolean)
        : (idea?.category ? [idea.category] : []);
}

function computeCategoryUsage(ideas) {
    state.categoryUsage = {};
    ideas.forEach(idea => {
        const ts = Number(idea.createdAt) || 0;
        const cats = getIdeaCategoriesList(idea);
        if (!cats.length) {
            state.categoryUsage['__uncategorized__'] = Math.max(state.categoryUsage['__uncategorized__'] || 0, ts);
        }
        cats.forEach(cat => {
            const key = (cat || '').trim().toLowerCase();
            if (key) state.categoryUsage[key] = Math.max(state.categoryUsage[key] || 0, ts);
        });
    });
}

function buildIdeaElement(idea, { hiddenView = false } = {}) {
    const ideaEl = renderIdeaBubble(idea, { palette: state.categoryPalette, variant: 'feed', hiddenView });
    attachThread(ideaEl, idea.id);
    return ideaEl;
}

function renderIdeaList(container, list, { hiddenView = false } = {}) {
    categoryDropdown.close();
    container.innerHTML = '';

    if (!list.length) {
        container.innerHTML = `<p class="dash-empty">${hiddenView ? 'Ideas you hide will show up here.' : 'Nothing here yet.'}</p>`;
        return;
    }

    container.setAttribute('data-swipe-container', 'true');

    list.forEach(idea => {
        const row = document.createElement('div');
        row.className = 'idea-row';
        row.dataset.id = idea.id;

        const actions = document.createElement('div');
        actions.className = 'swipe-actions';
        actions.innerHTML = `
            <button type="button" class="swipe-btn swipe-btn--edit" data-edit-idea="${idea.id}" aria-label="Edit idea">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                </svg>
            </button>
            <button type="button" class="swipe-btn swipe-btn--delete" data-del-idea="${idea.id}" aria-label="Delete idea">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    <line x1="10" y1="11" x2="10" y2="17"></line>
                    <line x1="14" y1="11" x2="14" y2="17"></line>
                </svg>
            </button>
        `;
        row.appendChild(actions);

        const bubble = buildIdeaElement(idea, { hiddenView });
        row.appendChild(bubble);
        container.appendChild(row);
    });

    initSwipeGestures(container, {
        onEdit: (row, ideaId) => editIdea(row, ideaId),
        onDelete: async (row, ideaId) => {
            if (!ideaId) return;
            const confirmed = await showConfirmDialog('Delete this idea permanently?');
            if (!confirmed) return;
            row.style.opacity = '0.5';
            row.style.pointerEvents = 'none';
            try {
                await ideas.delete(ideaId);
                showToast('Idea deleted', { timeout: 2000 });
            } catch (err) {
                console.error('Failed to delete idea:', err);
                row.style.opacity = '';
                row.style.pointerEvents = '';
                showToast('Failed to delete', { tone: 'error' });
            }
        },
        onArchive: async (row) => {
            const ideaId = row?.dataset?.id;
            if (!ideaId) return;
            row.style.opacity = '0.5';
            row.style.pointerEvents = 'none';
            try {
                await ideas.setArchived(ideaId, true);
                showToast('Idea archived', {
                    timeout: 5000,
                    action: {
                        label: 'Undo',
                        onClick: async () => {
                            try {
                                await ideas.setArchived(ideaId, false);
                                showToast('Restored', { timeout: 1500 });
                            } catch { showToast('Failed to undo', { tone: 'error' }); }
                        }
                    }
                });
            } catch (err) {
                console.error('Failed to archive idea:', err);
                row.style.opacity = '';
                row.style.pointerEvents = '';
                showToast('Failed to archive', { tone: 'error' });
            }
        }
    });
}

// --- Inline Editor ---

function editIdea(row, ideaId) {
    const bubble = row.querySelector('.idea-bubble');
    const textEl = bubble?.querySelector('.idea-text');
    const idea = state.allIdeas.find(i => i.id === ideaId);
    openInlineEditor(bubble, {
        text: idea?.text ?? textEl?.textContent ?? '',
        onSave: async (newText) => {
            try {
                await ideas.updateText(ideaId, newText);
            } catch (err) {
                console.error('Failed to update idea:', err);
                showToast('Failed to save', { tone: 'error' });
                throw err;
            }
            if (textEl) textEl.innerHTML = formatTextContent(newText);
            showToast('Saved', { timeout: 1500 });
        },
    });
}

// --- Category Dropdown Controller ---

const categoryDropdown = createCategoryDropdownController({
    getDropdown: () => categoryEditDropdown,
    getContent: () => categoryEditDropdownContent,
    findIdea: (id) => state.allIdeas.find(i => i.id === id),
    getIdeaCategories: (idea) => getIdeaCategoriesList(idea),
    getAvailableCategories: () => state.availableCategories,
    onCategoriesChanged: () => Promise.all([updateCategoryList(), refreshCategoryPalette({ force: true })]),
    collator: CATEGORY_COLLATOR,
});

// --- Storage / Data ---

function applyPalette(palette) {
    const look = (settings) => JSON.stringify(Object.entries(settings)
        .map(([name, { color, visible }]) => [name, color || '', visible !== false])
        .filter(([, color, visible]) => color || !visible) // the rest have the default look
        .sort());
    const changed = look(palette) !== look(state.categoryPalette);
    state.categoryPalette = palette;
    if (changed && state.allIdeas.length) renderDashboard(state.allIdeas);
}

async function refreshCategoryPalette(options = {}) {
    try {
        applyPalette(await categories.getPalette({ force: !!options.force }) || {});
    } catch (e) {
        console.error('Unable to load category palette', e);
    }
}

async function updateCategoryList() {
    const uniqueCategories = await ideas.getUniqueCategories();
    const paletteCategories = Object.keys(state.categoryPalette || {});
    const combined = Array.from(new Set([...uniqueCategories, ...paletteCategories])).filter(Boolean);
    state.availableCategories = combined.slice();

    const sorted = categories.getByRecentUsage(combined);
    const current = categorySelect?.value;

    if (categorySelect) {
        categorySelect.innerHTML = '<option value="">Choose category...</option>';
        sorted.forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat;
            opt.textContent = cat;
            categorySelect.appendChild(opt);
        });
        if (current && combined.includes(current)) categorySelect.value = current;
        else categorySelect.value = '';
    }

    updateCategoryLabel();
}

// loadExistingIdeas removed — snapshot listener is now the single source of truth

// --- Event Delegation for Idea Interactions ---

document.addEventListener('click', (e) => {
    const target = e.target;

    // Pin button
    const pinBtn = target.closest('.idea-pin');
    if (pinBtn) {
        const id = pinBtn.dataset.id;
        const isPinned = pinBtn.dataset.pinned === 'true';
        hapticImpact('light');
        pinBtn.disabled = true;
        ideas.setPinned(id, !isPinned)
            .catch(err => console.error('Unable to pin', err))
            .finally(() => { pinBtn.disabled = false; });
        return;
    }

    // Hide/Unhide button
    const hideBtn = target.closest('.idea-hide');
    if (hideBtn) {
        const id = hideBtn.dataset.id;
        const action = hideBtn.dataset.action;
        hideBtn.disabled = true;
        ideas.setHidden(id, action === 'hide')
            .catch(err => console.error('Unable to hide', err))
            .finally(() => { hideBtn.disabled = false; });
        return;
    }

    // Priority dot click
    const priorityDot = target.closest('.priority-dot');
    if (priorityDot) {
        const id = priorityDot.dataset.id;
        const currentPriority = priorityDot.dataset.priority || '';
        const currentIndex = PRIORITY_CYCLE.indexOf(currentPriority);
        const nextIndex = (currentIndex + 1) % PRIORITY_CYCLE.length;
        const nextPriority = PRIORITY_CYCLE[nextIndex];
        hapticSelection();

        priorityDot.disabled = true;
        ideas.updatePriority(id, nextPriority)
            .then(() => {
                priorityDot.textContent = PRIORITY_BADGES[nextPriority] || '\u26AB';
                priorityDot.dataset.priority = nextPriority;
                const bubble = priorityDot.closest('.idea-bubble');
                if (bubble) {
                    PRIORITY_CYCLE.forEach(p => bubble.classList.remove(`priority-${p}`));
                    if (nextPriority) bubble.classList.add(`priority-${nextPriority}`);
                }
                showToast(nextPriority ? `Priority: ${nextPriority}` : 'Priority cleared', { timeout: 1000 });
            })
            .catch(err => console.error('Unable to update priority', err))
            .finally(() => { priorityDot.disabled = false; });
        return;
    }

    // Category chip click
    const chip = target.closest('[data-category-chip]');
    if (chip) {
        categoryDropdown.open(chip.dataset.categoryChip, chip, { mode: 'replace', targetCategory: chip.dataset.categoryName || '' });
        return;
    }
    const addTrig = target.closest('[data-category-add-trigger]');
    if (addTrig) {
        categoryDropdown.open(addTrig.dataset.categoryAddTrigger, addTrig, { mode: 'multi' });
        return;
    }
});

// Thread click handler
document.addEventListener('click', (e) => {
    const trigger = e.target.closest('.idea-thread');
    if (trigger && trigger.dataset.threadId) {
        e.stopPropagation();
        const ideaEl = trigger.closest('.idea-bubble, .idea-row');
        toggleThread(trigger.dataset.threadId, ideaEl);
        return;
    }

    // Desktop: click idea bubble → open in detail pane
    if (window.innerWidth < 1024) return;
    const ideaBubble = e.target.closest('.idea-bubble');
    if (!ideaBubble) return;
    const interactiveElement = e.target.closest('button, a, input, textarea, select, .category-chip, .inline-edit, .swipe-btn');
    if (interactiveElement) return;
    const threadBtn = ideaBubble.querySelector('.idea-thread');
    if (threadBtn && threadBtn.dataset.threadId) {
        toggleThread(threadBtn.dataset.threadId, ideaBubble);
    }
});

// --- Keyboard Shortcuts ---

document.addEventListener('keydown', (e) => {
    const isMeta = e.metaKey || e.ctrlKey;

    // Cmd/Ctrl + N - Jump to the quick capture bar
    if (isMeta && e.key === 'n') {
        e.preventDefault();
        focusQuickCapture();
        return;
    }

    // Escape for the capture bar is handled in initQuickCapture
    if (e.key === 'Escape') {
        if (!categoryEditDropdown?.hidden) {
            categoryDropdown.close();
            return;
        }
    }
});

// --- Visibility Change ---

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        // Ideas arrive via snapshot listener — only refresh palette & categories
        updateCategoryList().catch(console.error);
        refreshCategoryPalette({ force: true }).catch(console.error);
    }
});

window.addEventListener('categoryDeleted', () => Promise.all([updateCategoryList(), refreshCategoryPalette({ force: true })]));
window.addEventListener('categoryPaletteUpdated', () => refreshCategoryPalette({ force: true }));
