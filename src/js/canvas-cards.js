/**
 * Canvas Cards — category card with full idea-bubble components.
 *
 * Features:
 * - Immediate drag from card header (no hold delay)
 * - Full idea-bubble with swipe gestures (archive, edit, delete)
 * - Category chips, priority dots
 * - Resizable by dragging corner handles
 * - Snap-to-grid on drop
 */

import { getCategoryAppearance, escapeHtml, extractTags, formatTextContent } from '../lib/utils.js';
import { renderIdeaBubble, openInlineEditor, PRIORITY_BADGES, PRIORITY_CYCLE } from '../lib/idea-bubble.js';
import { getActiveStorage } from '../lib/storage/active-storage.js';
const storage = getActiveStorage();
const { ideas } = storage;
import { initSwipeGestures, cleanupSwipeGestures } from './idea-bubble.js';
import { updateNoteCount } from './comments.js';
import { showToast } from '../lib/toast.js';
import { showConfirmDialog } from '../lib/confirm-dialog.js';
import { attachPromoteAction } from '../lib/idea-promotion.js';
import { hapticImpact, hapticSelection } from '../lib/haptics.js';
import { TOUCH_PAN_THRESHOLD } from './canvas-engine.js';

const DEFAULT_WIDTH = 320;
const MIN_WIDTH = 240;
const MAX_WIDTH = 600;
const DEFAULT_BODY_HEIGHT = 400;
const MIN_BODY_HEIGHT = 120;
const MAX_BODY_HEIGHT = 800;


export function createCardManager(surfaceEl, engine, options = {}) {
    const dragStates = new WeakMap();
    const resizeStates = new WeakMap();
    let selectionManager = null;
    let focusedCard = null;
    let latestIdeas = [];
    let latestPalette = {};
    const LONG_PRESS_MS = 450;
    const LONG_PRESS_MOVE_TOLERANCE = TOUCH_PAN_THRESHOLD; // a pan ends the long press
    const detachPromote = attachPromoteAction(surfaceEl, {
        findIdea: (id) => ideas.getCached().find((i) => i.id === id),
        storage,
    });

    function focusCard(cardEl) {
        if (focusedCard === cardEl) return;
        unfocusCard();
        focusedCard = cardEl;
        cardEl.classList.add('is-focused');
    }

    function unfocusCard() {
        if (!focusedCard) return;

        // Close any open inline editor before removing focus
        const editor = focusedCard.querySelector('.inline-edit');
        if (editor) {
            const cancelBtn = editor.querySelector('.inline-edit__cancel');
            if (cancelBtn) {
                cancelBtn.click();
            } else {
                // Fallback: manually restore the hidden idea-text and remove editor
                const textEl = editor.previousElementSibling;
                if (textEl && textEl.classList.contains('idea-text')) textEl.hidden = false;
                editor.remove();
            }
        }

        // Close any open add-idea input, mirroring closeInput() in openAddIdeaInput
        const addRow = focusedCard.querySelector('.canvas-card__add-idea');
        if (addRow && addRow.classList.contains('is-editing')) {
            // Find the categoryName from the card's dataset to re-attach the click handler
            const categoryName = focusedCard.dataset.category || '';
            addRow.classList.remove('is-editing');
            addRow.innerHTML = '<button type="button" class="canvas-card__add-btn">+ Add idea</button>';
            const btn = addRow.querySelector('.canvas-card__add-btn');
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                openAddIdeaInput(addRow, categoryName);
            });
        }

        focusedCard.classList.remove('is-focused');
        focusedCard = null;
    }

    function isFocused(cardEl) {
        return focusedCard === cardEl;
    }

    // ── Add Card ────────────────────────────────────────────────

    function addCard(categoryName, x, y, ideasList, palette, savedWidth, savedBodyHeight) {
        if (Array.isArray(ideasList)) latestIdeas = ideasList;
        if (palette) latestPalette = palette;
        const el = document.createElement('div');
        el.className = 'canvas-card';
        el.dataset.category = categoryName;
        el.style.transform = `translate(${x}px, ${y}px)`;
        el.setAttribute('role', 'region');
        el.setAttribute('aria-label', `${categoryName} category`);
        el.setAttribute('tabindex', '0');

        const width = savedWidth || DEFAULT_WIDTH;
        el.style.width = `${width}px`;

        const appearance = getCategoryAppearance(categoryName, palette);

        el.innerHTML = `
            <div class="canvas-card__header">
                <span class="canvas-card__color ${escapeHtml(appearance.classes)}" ${appearance.style ? `style="${escapeHtml(appearance.style)}"` : ''} aria-hidden="true"></span>
                <span class="canvas-card__title">${escapeHtml(categoryName)}</span>
                <button type="button" class="canvas-card__remove" aria-label="Remove ${escapeHtml(categoryName)} from canvas">&times;</button>
            </div>
            <div class="canvas-card__body">
                <div class="canvas-card__ideas"></div>
            </div>
            <div class="canvas-card__resize-handle canvas-card__resize-handle--se" data-resize="se"></div>
        `;

        // Show focus ring as soon as the user interacts (pointer or keyboard).
        // On touch, wait for the tap: the click listener below focuses the card.
        const ensureFocused = (event) => {
            if (isFocused(el)) return;
            if (event.type === 'pointerdown' && engine.pansFrom?.(el)) return;
            if (event?.target?.closest('.canvas-card__remove')) return;
            focusCard(el);
        };
        el.addEventListener('pointerdown', ensureFocused, { capture: true });
        el.addEventListener('focusin', ensureFocused);

        // Apply saved body height
        const bodyEl = el.querySelector('.canvas-card__body');
        if (bodyEl && savedBodyHeight) {
            bodyEl.style.maxHeight = `${savedBodyHeight}px`;
        }

        // Populate with full idea-bubbles
        populateCardIdeas(el, categoryName, latestIdeas, latestPalette);

        // Remove button
        el.querySelector('.canvas-card__remove').addEventListener('click', (e) => {
            e.stopPropagation();
            if (focusedCard === el) unfocusCard();
            cleanupCardSwipe(el);
            el.remove();
            options.onCardRemoved?.(categoryName);
        });

        // Drag from header only — immediate, no hold delay
        initCardDrag(el);

        // Resize from corner handle
        initCardResize(el);

        // Tap anywhere on card to focus it
        el.addEventListener('click', (e) => {
            if (isFocused(el)) return;
            if (e.target.closest('.canvas-card__remove')) return;
            focusCard(el);
        });

        // Long-press on touch to toggle selection for group moves (mobile)
        attachLongPressSelection(el);

        surfaceEl.appendChild(el);
        return el;
    }

    function removeCard(categoryName) {
        const el = surfaceEl.querySelector(`.canvas-card[data-category="${CSS.escape(categoryName)}"]`);
        if (el) {
            if (focusedCard === el) unfocusCard();
            cleanupCardSwipe(el);
            el.remove();
        }
    }

    // ── Idea Bubbles ────────────────────────────────────────────

    // Not named `ideas`: that would hide the ideas store from the swipe actions below
    function populateCardIdeas(cardEl, categoryName, ideasList, palette) {
        const container = cardEl.querySelector('.canvas-card__ideas');
        if (!container) return;

        const bodyEl = cardEl.querySelector('.canvas-card__body');
        const savedScrollTop = bodyEl ? bodyEl.scrollTop : 0;

        // Cleanup previous swipe gestures
        cleanupCardSwipe(cardEl);

        const lowerName = categoryName.trim().toLowerCase();
        const filtered = ideasList.filter(idea => {
            if (idea.archived || idea.hidden) return false;
            const cats = idea.categories || (idea.category ? [idea.category] : []);
            return cats.some(c => c.trim().toLowerCase() === lowerName);
        });

        container.innerHTML = '';

        if (filtered.length === 0) {
            container.innerHTML = '<p class="canvas-card__empty">No ideas yet</p>';
        }

        filtered.forEach(idea => {
            const row = document.createElement('div');
            row.className = 'idea-row';
            row.dataset.id = idea.id;
            row.dataset.text = idea.text || '';

            // Swipe action buttons (revealed on left swipe)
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

            // Build full idea-bubble
            const bubble = buildIdeaBubble(idea, palette);
            row.appendChild(bubble);
            container.appendChild(row);

            // Show persistent note count badge
            updateNoteCount(bubble, idea.id);
        });

        // Init swipe gestures on the ideas container
        initSwipeGestures(container, {
            onEdit: (row, ideaId) => {
                editIdea(row, ideaId);
            },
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
                                } catch (undoErr) {
                                    console.error('Failed to undo archive:', undoErr);
                                    showToast('Failed to undo', { tone: 'error' });
                                }
                            }
                        }
                    });
                } catch (err) {
                    console.error('Failed to archive idea:', err);
                    row.style.opacity = '';
                    row.style.pointerEvents = '';
                    showToast('Failed to archive', { tone: 'error' });
                }
            },
        });

        // "+ Add Idea" button at bottom of list
        appendAddIdeaButton(container, categoryName);

        // Restore scroll position after re-render (defer one frame so layout is committed)
        if (bodyEl && savedScrollTop > 0) {
            requestAnimationFrame(() => { bodyEl.scrollTop = savedScrollTop; });
        }

        // Pre-seed fingerprint so the first updateAllCards call skips this card
        const fingerprint = filtered.map(i => `${i.id}|${i.text}|${i.priority}|${i.pinned}|${i.promotedToNoteId || ''}`).join('\n');
        prevCardIdeas.set(categoryName, fingerprint);
    }

    function appendAddIdeaButton(container, categoryName) {
        const addRow = document.createElement('div');
        addRow.className = 'canvas-card__add-idea';
        addRow.innerHTML = '<button type="button" class="canvas-card__add-btn">+ Add idea</button>';

        const btn = addRow.querySelector('.canvas-card__add-btn');
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            openAddIdeaInput(addRow, categoryName);
        });

        container.appendChild(addRow);
    }

    function openAddIdeaInput(addRow, categoryName) {
        if (addRow.classList.contains('is-editing')) return;
        addRow.classList.add('is-editing');
        addRow.innerHTML = `
            <textarea class="canvas-card__add-input" placeholder="New idea..." rows="2" aria-label="New idea for ${escapeHtml(categoryName)}"></textarea>
            <div class="canvas-card__add-actions">
                <button type="button" class="canvas-card__add-save">Add</button>
                <button type="button" class="canvas-card__add-cancel">Cancel</button>
            </div>
        `;

        const textarea = addRow.querySelector('.canvas-card__add-input');
        const saveBtn = addRow.querySelector('.canvas-card__add-save');
        const cancelBtn = addRow.querySelector('.canvas-card__add-cancel');

        textarea.focus();

        // Auto-scroll the card body to show the full input area
        const bodyEl = addRow.closest('.canvas-card__body');
        if (bodyEl) {
            requestAnimationFrame(() => { bodyEl.scrollTop = bodyEl.scrollHeight; });
        }

        const closeInput = () => {
            addRow.classList.remove('is-editing');
            addRow.innerHTML = '<button type="button" class="canvas-card__add-btn">+ Add idea</button>';
            addRow.querySelector('.canvas-card__add-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                openAddIdeaInput(addRow, categoryName);
            });
        };

        const submitIdea = async () => {
            const text = textarea.value.trim();
            if (!text) { closeInput(); return; }

            saveBtn.disabled = true;
            textarea.disabled = true;

            try {
                const id = crypto.randomUUID?.() || `idea-${Date.now()}-${Math.random().toString(16).slice(2)}`;
                const tags = extractTags(text);
                await ideas.save({
                    id,
                    text,
                    category: categoryName,
                    categories: [categoryName],
                    tags,
                    priority: '',
                    createdAt: Date.now()
                });
                showToast('Idea added', { timeout: 1500 });
                closeInput();
            } catch (err) {
                console.error('Failed to add idea:', err);
                showToast('Failed to add idea', { tone: 'error' });
                saveBtn.disabled = false;
                textarea.disabled = false;
            }
        };

        saveBtn.addEventListener('click', submitIdea);
        cancelBtn.addEventListener('click', closeInput);

        textarea.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closeInput();
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitIdea();
            }
        });
    }

    function buildIdeaBubble(idea, palette) {
        const el = renderIdeaBubble(idea, { palette, variant: 'canvas' });

        // Priority dot cycling
        const priorityDot = el.querySelector('.priority-dot');
        if (priorityDot) {
            priorityDot.addEventListener('click', async (e) => {
                e.stopPropagation();
                const dot = e.currentTarget;
                const current = dot.dataset.priority || '';
                const idx = PRIORITY_CYCLE.indexOf(current);
                const next = PRIORITY_CYCLE[(idx + 1) % PRIORITY_CYCLE.length];
                hapticSelection();

                dot.dataset.priority = next;
                dot.textContent = PRIORITY_BADGES[next] || '⚫';

                const nextTitle = next
                    ? `${next.charAt(0).toUpperCase() + next.slice(1)} priority - click to change`
                    : 'No priority - click to set';
                dot.setAttribute('aria-label', nextTitle);
                dot.title = nextTitle;

                const bubble = dot.closest('.idea-bubble');
                if (bubble) {
                    PRIORITY_CYCLE.forEach(p => bubble.classList.remove(`priority-${p}`));
                    if (next) bubble.classList.add(`priority-${next}`);
                }

                try {
                    await ideas.updatePriority(dot.dataset.id, next);
                } catch (err) {
                    console.error('Failed to update priority:', err);
                }
            });
        }

        // Pin button
        const pinBtn = el.querySelector('.idea-pin');
        if (pinBtn) {
            pinBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const btn = e.currentTarget;
                const isPinned = btn.dataset.pinned === 'true';
                hapticImpact('light');
                btn.disabled = true;
                try {
                    await ideas.setPinned(btn.dataset.id, !isPinned);
                    btn.dataset.pinned = String(!isPinned);
                    btn.setAttribute('aria-pressed', String(!isPinned));
                    btn.classList.toggle('is-active', !isPinned);
                    showToast(isPinned ? 'Unpinned' : 'Pinned!', { timeout: 1200 });
                } catch (err) {
                    console.error('Failed to pin idea:', err);
                }
                btn.disabled = false;
            });
        }

        return el;
    }

    // ── Inline Editor ───────────────────────────────────────────

    function editIdea(row, ideaId) {
        const bubble = row.querySelector('.idea-bubble');
        const textEl = bubble?.querySelector('.idea-text');
        openInlineEditor(bubble, {
            text: row.dataset.text ?? textEl?.textContent ?? '',
            onSave: async (newText) => {
                try {
                    await ideas.updateText(ideaId, newText);
                } catch (err) {
                    console.error('Failed to update idea:', err);
                    showToast('Failed to save', { tone: 'error' });
                    throw err;
                }
                row.dataset.text = newText;
                if (textEl) textEl.innerHTML = formatTextContent(newText);
                showToast('Saved', { timeout: 1500 });
            },
        });
    }

    function cleanupCardSwipe(cardEl) {
        const container = cardEl.querySelector('.canvas-card__ideas');
        if (container) cleanupSwipeGestures(container);
    }

    // ── Update all cards (diff-based) ─────────────────────────────
    // Track previous ideas per card to avoid full re-renders on every snapshot

    const prevCardIdeas = new Map(); // categoryName → serialized idea IDs + texts

    function updateAllCards(ideasList, palette) {
        if (Array.isArray(ideasList)) latestIdeas = ideasList;
        if (palette) latestPalette = palette;
        const cards = surfaceEl.querySelectorAll('.canvas-card');
        cards.forEach(cardEl => {
            const categoryName = cardEl.dataset.category;
            if (!categoryName) return;

            if (cardEl.getAttribute('data-culled') === 'true') {
                prevCardIdeas.delete(categoryName);
                return;
            }

            // Build a lightweight fingerprint of ideas for this card
            const lowerName = categoryName.trim().toLowerCase();
            const relevant = latestIdeas.filter(idea => {
                if (idea.archived || idea.hidden) return false;
                const cats = idea.categories || (idea.category ? [idea.category] : []);
                return cats.some(c => c.trim().toLowerCase() === lowerName);
            });
            const fingerprint = relevant.map(i => `${i.id}|${i.text}|${i.priority}|${i.pinned}|${i.promotedToNoteId || ''}`).join('\n');

            // Only re-render if ideas actually changed for this card
            if (prevCardIdeas.get(categoryName) === fingerprint) return;
            prevCardIdeas.set(categoryName, fingerprint);

            populateCardIdeas(cardEl, categoryName, latestIdeas, latestPalette || {});
        });
    }

    function dehydrateCard(cardEl) {
        if (!cardEl || cardEl.getAttribute('data-culled') === 'true') return;
        const measuredHeight = cardEl.offsetHeight || 220;
        cardEl.dataset.culledHeight = String(measuredHeight);
        cardEl.style.minHeight = `${measuredHeight}px`;
        cleanupCardSwipe(cardEl);
        const ideasContainer = cardEl.querySelector('.canvas-card__ideas');
        if (ideasContainer) {
            ideasContainer.innerHTML = '';
        }
        cardEl.setAttribute('data-culled', 'true');
    }

    function hydrateCard(cardEl) {
        if (!cardEl || cardEl.getAttribute('data-culled') !== 'true') return;
        cardEl.removeAttribute('data-culled');
        cardEl.style.minHeight = '';
        const categoryName = cardEl.dataset.category;
        if (categoryName) {
            populateCardIdeas(cardEl, categoryName, latestIdeas, latestPalette || {});
        }
    }

    // ── Drag (header only, immediate — no hold delay) ───────────

    function initCardDrag(cardEl) {
        const headerEl = cardEl.querySelector('.canvas-card__header');
        if (!headerEl) return;

        const ds = {
            isPointerDown: false,
            isDragging: false,
            didDrag: false,
            pointerId: null,
            startX: 0,
            startY: 0,
            cardStartX: 0,
            cardStartY: 0,
        };
        dragStates.set(cardEl, ds);

        headerEl.addEventListener('pointerdown', (e) => {
            if (e.target.closest('.canvas-card__remove')) return;
            if (!e.isPrimary) return;
            if (engine.pansFrom?.(cardEl)) return; // the canvas pans

            e.stopPropagation(); // prevent canvas pan/marquee

            // If part of a multi-selection, delegate to group drag
            if (selectionManager && selectionManager.startGroupDrag(e, cardEl)) {
                ds.isPointerDown = false;
                ds.isDragging = false; // group drag takes over
                ds.didDrag = false;
                ds.pointerId = null;
                return;
            }

            const alreadyFocused = isFocused(cardEl);
            if (!alreadyFocused) {
                focusCard(cardEl);
            }

            ds.isPointerDown = true;
            ds.pointerId = e.pointerId;
            ds.startX = e.clientX;
            ds.startY = e.clientY;

            const pos = parseTranslate(cardEl);
            ds.cardStartX = pos.x;
            ds.cardStartY = pos.y;
            ds.didDrag = false;

            // If already focused, allow immediate drag; otherwise wait for small move
            if (alreadyFocused) {
                ds.isDragging = true;
                headerEl.setPointerCapture(e.pointerId);
                cardEl.classList.add('is-dragging');
            } else {
                ds.isDragging = false;
            }
        });

        headerEl.addEventListener('pointermove', (e) => {
            // Check if group drag is active
            if (selectionManager?.isGroupDragging()) {
                selectionManager.handleGroupDragMove(e);
                return;
            }
            if (!ds.isPointerDown || e.pointerId !== ds.pointerId) return;

            if (!ds.isDragging) {
                const moveThreshold = 6;
                if (Math.abs(e.clientX - ds.startX) > moveThreshold || Math.abs(e.clientY - ds.startY) > moveThreshold) {
                    ds.isDragging = true;
                    headerEl.setPointerCapture(e.pointerId);
                    cardEl.classList.add('is-dragging');
                } else {
                    return;
                }
            }

            const zoom = engine.getState().zoom;
            const dx = (e.clientX - ds.startX) / zoom;
            const dy = (e.clientY - ds.startY) / zoom;
            cardEl.style.transform = `translate(${ds.cardStartX + dx}px, ${ds.cardStartY + dy}px)`;
            ds.didDrag = true;
        });

        headerEl.addEventListener('pointerup', (e) => {
            // Check if group drag is active
            if (selectionManager?.isGroupDragging()) {
                selectionManager.finishGroupDrag();
                return;
            }
            if (!ds.isPointerDown || e.pointerId !== ds.pointerId) return;
            ds.isPointerDown = false;

            if (ds.isDragging) {
                const pos = parseTranslate(cardEl);
                const snapped = engine.snapToGrid(pos.x, pos.y);
                cardEl.style.transform = `translate(${snapped.x}px, ${snapped.y}px)`;
                hapticImpact('light');

                try { headerEl.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
                cardEl.classList.remove('is-dragging');
                ds.isDragging = false;
                ds.pointerId = null;

                options.onCardMoved?.(cardEl.dataset.category, snapped.x, snapped.y);
                return;
            }

            ds.pointerId = null;
            ds.didDrag = false;
        });

        headerEl.addEventListener('pointercancel', (e) => {
            ds.isPointerDown = false;
            if (ds.isDragging) {
                try { headerEl.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
                cardEl.classList.remove('is-dragging');
            }
            ds.isDragging = false;
            ds.pointerId = null;
            ds.didDrag = false;
        });
    }

    // ── Resize (SE corner handle) ───────────────────────────────

    function initCardResize(cardEl) {
        const handle = cardEl.querySelector('.canvas-card__resize-handle--se');
        if (!handle) return;

        const bodyEl = cardEl.querySelector('.canvas-card__body');

        const rs = {
            isResizing: false,
            pointerId: null,
            startX: 0,
            startY: 0,
            startWidth: 0,
            startBodyHeight: 0,
        };
        resizeStates.set(handle, rs);

        handle.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            if (!e.isPrimary) return;

            rs.isResizing = true;
            rs.pointerId = e.pointerId;
            rs.startX = e.clientX;
            rs.startY = e.clientY;
            rs.startWidth = cardEl.offsetWidth;
            rs.startBodyHeight = bodyEl ? bodyEl.offsetHeight : DEFAULT_BODY_HEIGHT;

            handle.setPointerCapture(e.pointerId);
            cardEl.classList.add('is-resizing');
        });

        handle.addEventListener('pointermove', (e) => {
            if (!rs.isResizing || e.pointerId !== rs.pointerId) return;

            const zoom = engine.getState().zoom;
            const dx = (e.clientX - rs.startX) / zoom;
            const dy = (e.clientY - rs.startY) / zoom;

            const newWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, rs.startWidth + dx));
            cardEl.style.width = `${newWidth}px`;

            if (bodyEl) {
                const newHeight = Math.max(MIN_BODY_HEIGHT, Math.min(MAX_BODY_HEIGHT, rs.startBodyHeight + dy));
                bodyEl.style.maxHeight = `${newHeight}px`;
            }
        });

        handle.addEventListener('pointerup', (e) => {
            if (!rs.isResizing || e.pointerId !== rs.pointerId) return;

            try { handle.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
            cardEl.classList.remove('is-resizing');
            rs.isResizing = false;
            rs.pointerId = null;

            // Snap width to grid
            const gridSize = engine.getGridSize();
            const rawWidth = cardEl.offsetWidth;
            const snappedWidth = Math.round(rawWidth / gridSize) * gridSize;
            const finalWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, snappedWidth));
            cardEl.style.width = `${finalWidth}px`;

            // Snap body height to grid
            let finalBodyHeight = null;
            if (bodyEl) {
                const rawHeight = bodyEl.offsetHeight;
                const snappedHeight = Math.round(rawHeight / gridSize) * gridSize;
                finalBodyHeight = Math.max(MIN_BODY_HEIGHT, Math.min(MAX_BODY_HEIGHT, snappedHeight));
                bodyEl.style.maxHeight = `${finalBodyHeight}px`;
            }

            options.onCardResized?.(cardEl.dataset.category, finalWidth, finalBodyHeight);
        });

        handle.addEventListener('pointercancel', (e) => {
            if (!rs.isResizing) return;
            try { handle.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
            cardEl.classList.remove('is-resizing');
            rs.isResizing = false;
            rs.pointerId = null;
        });
    }

    function parseTranslate(el) {
        const match = el.style.transform.match(/translate\(\s*([^,]+),\s*([^)]+)\)/);
        return {
            x: parseFloat(match?.[1]) || 0,
            y: parseFloat(match?.[2]) || 0,
        };
    }

    // ── Lifecycle ───────────────────────────────────────────────

    function destroy() {
        const cards = surfaceEl.querySelectorAll('.canvas-card');
        cards.forEach(cardEl => cleanupCardSwipe(cardEl));
    }

    function attachLongPressSelection(cardEl) {
        if (!cardEl) return;

        let timer = null;
        let startX = 0;
        let startY = 0;

        const clearTimer = () => {
            if (timer) {
                clearTimeout(timer);
                timer = null;
            }
        };

        cardEl.addEventListener('pointerdown', (e) => {
            if (!selectionManager) return;
            if (e.pointerType !== 'touch') return;
            if (e.target.closest('.canvas-card__remove') || e.target.closest('.canvas-card__resize-handle')) return;

            startX = e.clientX;
            startY = e.clientY;
            clearTimer();
            timer = setTimeout(() => {
                timer = null;
                const alreadySelected = selectionManager.isSelected(cardEl);
                if (alreadySelected) {
                    selectionManager.deselectItem?.(cardEl);
                    showToast('Removed from selection', { timeout: 900 });
                } else {
                    selectionManager.selectItem(cardEl);
                    hapticSelection();
                    showToast('Selected for group move', { timeout: 900 });
                }
            }, LONG_PRESS_MS);
        });

        cardEl.addEventListener('pointermove', (e) => {
            if (!timer) return;
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_TOLERANCE) {
                clearTimer();
            }
        });

        ['pointerup', 'pointercancel', 'pointerleave'].forEach(evt => {
            cardEl.addEventListener(evt, clearTimer);
        });
    }

    return {
        addCard,
        removeCard,
        updateAllCards,
        setSelectionManager: (sm) => { selectionManager = sm; },
        focusCard,
        unfocusCard,
        isFocused,
        getFocusedCard: () => focusedCard,
        dehydrateCard,
        hydrateCard,
        destroy,
    };
}
