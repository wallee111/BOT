// One idea bubble and one inline editor for the Capture feed, the Review
// list and the Canvas cards. Callers wire their own click handlers (pin,
// priority, comments) on the element this returns.
import { escapeHtml, formatTextContent, formatTime, getCategoryAppearance, normalizeCategories } from './utils.js';

export const PRIORITY_CYCLE = ['', 'urgent', 'high', 'medium', 'low'];
export const PRIORITY_BADGES = {
    urgent: '\u{1F534}',
    high: '\u{1F7E0}',
    medium: '\u{1F7E1}',
    low: '⚪',
    '': '⚫',
};

const PIN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l3.5 3.5h-2v6l2.5 2.5v1.5l-4-2.3-4 2.3v-1.5L10.5 13V7H8.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"></path></svg>';
const THREAD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-4.5L12 21l-2.5-3.5H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path><path d="M8.5 9.5h7M8.5 13h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"></path></svg>';
const PROMOTE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path><path d="M15 3h6v6M21 3l-8.5 8.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path></svg>';
// The Figma "Visibility off" icon, and its open-eye pair for the Hidden tab.
const HIDE_ICON = '<svg viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8.04975 3.807C9.79679 3.5988 11.564 3.96811 13.0814 4.85854C14.5988 5.74896 15.7832 7.11156 16.4535 8.73825C16.5164 8.90709 16.5164 9.09291 16.4535 9.26175C16.1779 9.93 15.8136 10.5581 15.3705 11.1292"></path><path d="M10.563 10.6185C10.1386 11.0284 9.57029 11.2551 8.98035 11.25C8.3904 11.2449 7.82608 11.0083 7.40891 10.5911C6.99174 10.1739 6.75511 9.6096 6.74998 9.01965C6.74486 8.42971 6.97164 7.86136 7.3815 7.437"></path><path d="M13.1093 13.1243C12.1144 13.7136 11.0044 14.0821 9.85465 14.2047C8.70486 14.3272 7.54215 14.2011 6.44542 13.8347C5.34869 13.4683 4.34359 12.8704 3.49832 12.0813C2.65305 11.2923 1.98739 10.3307 1.5465 9.26175C1.48362 9.09291 1.48362 8.90709 1.5465 8.73825C2.21147 7.12564 3.3815 5.77219 4.881 4.881"></path><path d="M1.5 1.5L16.5 16.5"></path></svg>';
const UNHIDE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"></path><circle cx="12" cy="12" r="3"></circle></svg>';

export function priorityTitle(priority = '') {
    return priority
        ? `${priority.charAt(0).toUpperCase() + priority.slice(1)} priority - click to change`
        : 'No priority - click to set';
}

function timeLabel(createdAt) {
    const olderThanDay = (Date.now() - createdAt) > 24 * 60 * 60 * 1000;
    return olderThanDay
        ? `${new Date(createdAt).toLocaleDateString([], { month: '2-digit', day: '2-digit' })} ${formatTime(createdAt)}`
        : formatTime(createdAt);
}

export function ideaCategories(idea) {
    return normalizeCategories([
        ...(Array.isArray(idea?.categories) ? idea.categories : []),
        idea?.category,
    ]);
}

/**
 * Fill a .category-chip-list. Interactive chips carry the data attributes
 * that the category dropdown uses (Capture and Review).
 */
export function renderCategoryChips(container, categories, palette = {}, { interactive = true } = {}) {
    if (!container) return;
    container.replaceChildren();
    const ideaId = container.closest('.category-chip-group')?.dataset.ideaId || '';
    const names = normalizeCategories(categories || []);
    const makeChip = (name, label, className, style) => {
        const chip = document.createElement('span');
        chip.className = className;
        if (style) {
            style.split(';').forEach((rule) => {
                const [prop, value] = rule.split(':');
                if (prop && value) chip.style.setProperty(prop.trim(), value.trim());
            });
        }
        chip.textContent = label;
        if (interactive) {
            chip.dataset.categoryChip = ideaId;
            chip.dataset.ideaId = ideaId;
            chip.dataset.categoryName = name;
            chip.style.cursor = 'pointer';
        }
        container.appendChild(chip);
    };
    if (!names.length) {
        makeChip('__uncategorized__', 'Uncategorized', 'category-chip uncategorized');
        return;
    }
    for (const name of names) {
        const appearance = getCategoryAppearance(name, palette);
        makeChip(name, name, ['category-chip', appearance?.classes].filter(Boolean).join(' '), appearance?.style);
    }
}

/**
 * @param {object} idea
 * @param {{ palette?: object, variant: 'feed'|'canvas'|'review', hiddenView?: boolean }} options
 * @returns {HTMLElement} the .idea-bubble element
 */
export function renderIdeaBubble(idea, { palette = {}, variant, hiddenView = false } = {}) {
    const el = document.createElement('div');
    el.className = 'idea-bubble';
    el.dataset.ideaId = idea.id;
    if (idea.pinned) el.classList.add('is-pinned');
    // Ideas can arrive from the API with any priority value; accept only the
    // known ones, because the value goes into a class and HTML attributes.
    const priority = PRIORITY_CYCLE.includes(idea.priority) ? idea.priority : '';
    if (priority) el.classList.add(`priority-${priority}`);

    const id = escapeHtml(String(idea.id));
    const title = priorityTitle(priority);
    const pinned = Boolean(idea.pinned);
    const promotedNoteId = typeof idea.promotedToNoteId === 'string' ? idea.promotedToNoteId.trim() : '';
    const isPromoted = Boolean(promotedNoteId);
    const promoteLabel = isPromoted ? 'Open promoted note' : 'Promote to note';
    const promoteAttr = isPromoted ? ` data-promoted-note-id="${escapeHtml(promotedNoteId)}"` : '';
    const editable = variant !== 'canvas';
    const addButton = editable
        ? `<button type="button" class="category-add-btn" data-category-add-trigger="${id}" aria-label="Add category" aria-haspopup="dialog"><span aria-hidden="true">+</span></button>`
        : '';
    const hideLabel = hiddenView ? 'Unhide idea' : 'Hide idea';
    const hideButton = variant === 'feed'
        ? `<button type="button" class="idea-hide" data-id="${id}" data-action="${hiddenView ? 'unhide' : 'hide'}" title="${hideLabel}" aria-label="${hideLabel}">${hiddenView ? UNHIDE_ICON : HIDE_ICON}</button>`
        : '';
    const textClass = variant === 'review' ? 'idea-text idea-text-preview' : 'idea-text';

    el.innerHTML = `
        <div class="idea-body">
            <div class="idea-header">
                <div class="category-chip-group" data-idea-id="${id}">
                    <div class="category-chip-list"></div>
                    ${addButton}
                </div>
                <div class="idea-meta">
                    <button type="button" class="priority-dot" data-id="${id}" data-priority="${priority}" title="${title}" aria-label="${title}">${PRIORITY_BADGES[priority] || PRIORITY_BADGES['']}</button>
                    <div class="idea-time">${timeLabel(Number(idea.createdAt) || 0)}</div>
                </div>
            </div>
            <p class="${textClass}">${formatTextContent(idea.text)}</p>
            <div class="idea-footer">
                <div class="idea-actions">
                    <button type="button" class="idea-pin${pinned ? ' is-active' : ''}" data-id="${id}" data-pinned="${pinned}" aria-pressed="${pinned}" aria-label="${pinned ? 'Unpin idea' : 'Pin idea'}">${PIN_ICON}</button>
                    <button type="button" class="idea-thread" data-thread-id="${id}" aria-label="Comments">${THREAD_ICON}</button>
                    <button type="button" class="idea-promote${isPromoted ? ' is-active' : ''}" data-promote-id="${id}"${promoteAttr} title="${promoteLabel}" aria-label="${promoteLabel}">${PROMOTE_ICON}</button>
                </div>
                ${hideButton}
            </div>
        </div>`;

    renderCategoryChips(el.querySelector('.category-chip-list'), ideaCategories(idea), palette, { interactive: editable });
    return el;
}

/**
 * Open an inline text editor in place of the bubble's text.
 * - An empty value keeps the editor open and focuses it.
 * - Unchanged text closes the editor without onSave.
 * - The buttons stay disabled while onSave runs; if it rejects they are
 *   enabled again and the editor stays open.
 * - Escape cancels; Cmd/Ctrl + Enter saves.
 * - onClose runs once on every close path; onCancel only on cancel.
 * @returns {{ close(): void } | null} null when an editor is already open
 */
export function openInlineEditor(bubble, { text, onSave, onCancel, onClose }) {
    if (!bubble || bubble.querySelector('.inline-edit')) return null;
    const textEl = bubble.querySelector('.idea-text');
    if (!textEl) return null;

    const editor = document.createElement('div');
    editor.className = 'inline-edit';
    editor.innerHTML = `
        <textarea class="inline-edit__input" rows="3" aria-label="Edit idea text"></textarea>
        <div class="inline-edit__actions">
            <button type="button" class="inline-edit__save">Save</button>
            <button type="button" class="inline-edit__cancel">Cancel</button>
        </div>`;
    const textarea = editor.querySelector('textarea');
    const saveBtn = editor.querySelector('.inline-edit__save');
    const cancelBtn = editor.querySelector('.inline-edit__cancel');
    textarea.value = text || '';

    textEl.hidden = true;
    textEl.after(editor);
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);

    let saving = false;
    // onClose runs on every close path (saved, unchanged, cancelled), so a
    // page can undo its own "editing" state in one place.
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        editor.remove();
        textEl.hidden = false;
        onClose?.();
    };
    const setBusy = (busy) => {
        saving = busy;
        saveBtn.disabled = busy;
        cancelBtn.disabled = busy;
    };
    const save = async () => {
        if (saving) return;
        const value = textarea.value.trim();
        if (!value) {
            textarea.focus();
            return;
        }
        if (value === (text || '').trim()) {
            close();
            return;
        }
        setBusy(true);
        try {
            await onSave(value);
            close();
        } catch (error) {
            console.error('[idea-bubble] Save failed:', error);
            setBusy(false);
            textarea.focus();
        }
    };
    const cancel = () => {
        if (saving) return;
        close();
        onCancel?.();
    };

    saveBtn.addEventListener('click', (e) => { e.stopPropagation(); save(); });
    cancelBtn.addEventListener('click', (e) => { e.stopPropagation(); cancel(); });
    textarea.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); cancel(); }
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); }
    });

    return { close };
}
