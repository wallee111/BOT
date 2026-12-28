/**
 * Canvas Add Overlay Drag Controller
 *
 * Moves the add menu (list, note, header) by its dotted handle. The menu
 * follows the finger exactly, stays at the height where the user lets go, and
 * slides to the nearest side of the canvas.
 *
 * WCAG Compliance:
 * - 2.5.7: The arrow keys do the same as the drag
 * - 2.5.2: A tap does not move the menu
 * - 4.1.3: Position changes announced via aria-live region
 */

const DRAG_THRESHOLD = 4; // px of movement that starts a drag
const SIDE_MARGIN = 16; // px between the menu and the side of the canvas
const GAP = 12; // px between the menu and the controls above and below it
const KEY_STEP = 40; // px for each arrow key press

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function createOverlayDragController(overlayEl, viewportEl) {
    if (!overlayEl || !viewportEl) return null;

    // ── State ────────────────────────────────────────────────────────
    let currentSide = 'right'; // 'left' or 'right'
    // One finger or mouse from press to release:
    // { id, startX, startY, dragging, limits, dx, dy }
    let press = null;

    // Create drag handle
    const handle = document.createElement('div');
    handle.className = 'canvas-add-overlay__drag-handle';
    handle.setAttribute('role', 'button');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-label', 'Move toolbar. Drag, or use the arrow keys.');
    handle.innerHTML = `
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <circle cx="8" cy="6" r="1.5" fill="currentColor"/>
            <circle cx="16" cy="6" r="1.5" fill="currentColor"/>
            <circle cx="8" cy="12" r="1.5" fill="currentColor"/>
            <circle cx="16" cy="12" r="1.5" fill="currentColor"/>
            <circle cx="8" cy="18" r="1.5" fill="currentColor"/>
            <circle cx="16" cy="18" r="1.5" fill="currentColor"/>
        </svg>
    `;
    overlayEl.insertBefore(handle, overlayEl.firstChild);

    // Create aria-live region for position announcements
    const announcer = document.createElement('div');
    announcer.className = 'sr-only';
    announcer.setAttribute('role', 'status');
    announcer.setAttribute('aria-live', 'polite');
    announcer.setAttribute('aria-atomic', 'true');
    document.body.appendChild(announcer);

    // ── Position ─────────────────────────────────────────────────────

    // How far the menu can move from where it is now. Zero is always allowed,
    // so the menu never jumps when the user picks it up.
    function getMoveLimits() {
        const menu = overlayEl.getBoundingClientRect();
        const area = viewportEl.getBoundingClientRect();
        const edge = (selector, side, fallback) => {
            const rect = document.querySelector(selector)?.getBoundingClientRect();
            return rect?.height ? rect[side] : fallback;
        };
        const top = Math.max(area.top, edge('.canvas-zoom-overlay', 'bottom', area.top)) + GAP;
        const bottom = Math.min(
            area.bottom,
            edge('.bottom-nav', 'top', area.bottom),
            edge('.canvas-header-pills-bar:not(:empty)', 'top', area.bottom),
        ) - GAP;
        return {
            minX: Math.min(0, area.left + SIDE_MARGIN - menu.left),
            maxX: Math.max(0, area.right - SIDE_MARGIN - menu.right),
            minY: Math.min(0, top - menu.top),
            maxY: Math.max(0, bottom - menu.bottom),
        };
    }

    // Down is positive, as in clientY
    function shiftBottom(dy) {
        const bottom = parseFloat(window.getComputedStyle(overlayEl).bottom) || 0;
        overlayEl.style.bottom = `${bottom - dy}px`;
    }

    function applySide(side) {
        currentSide = side;
        overlayEl.style.left = side === 'left' ? `${SIDE_MARGIN}px` : 'auto';
        overlayEl.style.right = side === 'right' ? `${SIDE_MARGIN}px` : 'auto';
        overlayEl.dataset.side = side;
    }

    function moveToSide(side) {
        applySide(side);
        announcer.textContent = `Toolbar moved to ${side} side`;
    }

    // ── Drag ─────────────────────────────────────────────────────────

    function startDrag() {
        press.dragging = true;
        press.limits = getMoveLimits();
        overlayEl.classList.add('is-dragging');
        handle.setAttribute('aria-pressed', 'true');
    }

    // Always from the point of the press. Adding each step to the last position
    // counted the same movement again and again, and the menu ran away.
    function drag(e) {
        const { limits } = press;
        press.dx = clamp(e.clientX - press.startX, limits.minX, limits.maxX);
        press.dy = clamp(e.clientY - press.startY, limits.minY, limits.maxY);
        overlayEl.style.transform = `translate(${press.dx}px, ${press.dy}px)`;
    }

    function endDrag() {
        const dropped = overlayEl.getBoundingClientRect();
        const area = viewportEl.getBoundingClientRect();
        const center = dropped.left + dropped.width / 2;
        const side = center < area.left + area.width / 2 ? 'left' : 'right';

        overlayEl.classList.remove('is-dragging');
        handle.setAttribute('aria-pressed', 'false');

        // Put the menu in its final place, then slide it there from where it was dropped
        overlayEl.style.transform = '';
        shiftBottom(press.dy);
        applySide(side);
        const offsetX = dropped.left - overlayEl.getBoundingClientRect().left;
        if (offsetX) {
            overlayEl.style.transform = `translate(${offsetX}px, 0px)`;
            void overlayEl.offsetWidth; // apply the start position before the transition
            overlayEl.classList.add('is-settling');
            overlayEl.style.transform = '';
        }
        announcer.textContent = `Toolbar moved. It is on the ${side} side.`;
    }

    const onPointerDown = (e) => {
        if (press || !e.isPrimary || e.button > 0) return;
        e.preventDefault();
        e.stopPropagation(); // do not pan the canvas
        overlayEl.classList.remove('is-settling');
        press = { id: e.pointerId, startX: e.clientX, startY: e.clientY, dragging: false, limits: null, dx: 0, dy: 0 };
        try {
            handle.setPointerCapture(e.pointerId);
        } catch { /* the window listeners below still get the events */ }
    };

    const onPointerMove = (e) => {
        if (!press || e.pointerId !== press.id) return;
        if (!press.dragging) {
            if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) < DRAG_THRESHOLD) return;
            startDrag();
        }
        drag(e);
    };

    // The system can cancel a drag, for example for a call. Then the menu also stays where it is.
    const onPointerEnd = (e) => {
        if (!press || e.pointerId !== press.id) return;
        if (press.dragging) endDrag();
        press = null;
    };

    handle.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);

    // ── Keyboard Controls (WCAG 2.5.7 alternative) ──────────────────

    handle.addEventListener('keydown', (e) => {
        const step = (dy, message) => {
            const { minY, maxY } = getMoveLimits();
            shiftBottom(clamp(dy, minY, maxY));
            announcer.textContent = message;
        };
        const actions = {
            ArrowUp: () => step(-KEY_STEP, 'Toolbar moved up'),
            ArrowDown: () => step(KEY_STEP, 'Toolbar moved down'),
            ArrowLeft: () => moveToSide('left'),
            ArrowRight: () => moveToSide('right'),
            Enter: () => moveToSide(currentSide === 'left' ? 'right' : 'left'),
        };
        const action = actions[e.key === ' ' ? 'Enter' : e.key];
        if (!action) return;
        e.preventDefault();
        action();
    });

    // ── Init ─────────────────────────────────────────────────────────

    // Set initial side data attribute
    overlayEl.dataset.side = currentSide;

    return {
        getSide: () => currentSide,
        destroy: () => {
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerEnd);
            window.removeEventListener('pointercancel', onPointerEnd);
            announcer.remove();
            handle.remove();
        },
    };
}
