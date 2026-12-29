/**
 * Canvas Engine — pan, zoom, grid, coordinate transforms.
 *
 * Usage:
 *   const engine = createCanvasEngine(viewportEl, surfaceEl, { onViewportChange });
 *   engine.setState({ panX, panY, zoom });
 *   engine.destroy();
 */

import { classifyWheelEvent, computeWheelZoom } from '../lib/canvas-wheel.js';
import {
    DEFAULT_PAN_PHYSICS, createVelocityTracker, launchVelocity, stepGlide, followRatio,
} from '../lib/pan-physics.js';

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 3.0;
const ZOOM_STEP = 0.1;
const GRID_SIZE = 40;
const ZOOM_ANIMATION_MS = 300;

/** Touch: a finger that moves more than this pans the canvas. Less is a tap or a long press. */
export const TOUCH_PAN_THRESHOLD = 10;
const ITEM_SELECTOR = '.canvas-card, .canvas-note-card, .canvas-header';

// Gesture detection thresholds for mobile touch
const PINCH_DETECTION_THRESHOLD = 10; // pixels change in distance to detect pinch (reduced for faster detection)
const TWO_FINGER_PAN_THRESHOLD = 15; // pixels movement before confirming pan (increased to prevent accidental pan during pinch)
const PINCH_ZOOM_SENSITIVITY = 0.8; // Sensitivity factor for pinch zoom (0.8 = 80% of distance change applied to zoom)

export function createCanvasEngine(viewportEl, surfaceEl, options = {}) {
    const state = {
        panX: 0,
        panY: 0,
        zoom: 1.0,
        isPanning: false,
        panPointerId: null,
        panStartX: 0,
        panStartY: 0,
        panStartPanX: 0,
        panStartPanY: 0,
    };

    // Multi-touch pinch and two-finger pan tracking
    const activePointers = new Map();
    let pinchState = null; // { initialDist, initialZoom, initialPanX, initialPanY, mode: 'detecting'|'pinch'|'pan', startMid }
    let pendingPan = null; // a touch on an item that can still be a tap: { pointerId, x, y }
    let twoFingerPanState = null; // { startMidX, startMidY, startPanX, startPanY }

    let animationId = null;

    // Pan physics: `target` is where the finger or the glide wants the canvas to be
    let physics = { ...DEFAULT_PAN_PHYSICS };
    const fingerSpeed = createVelocityTracker();
    const target = { x: 0, y: 0 };
    let glideVelocity = null;
    let motionId = null;
    let lastFrameTime = 0;
    let caughtGlide = false; // this touch stopped a glide, so it is not a tap

    // Desktop vs mobile detection
    const isDesktop = () => window.matchMedia('(pointer: fine)').matches;

    // Space key held = pan mode on desktop
    let spaceHeld = false;

    function onKeyDown(e) {
        if (e.code === 'Space' && !e.repeat && !e.target.closest('input, textarea, [contenteditable]')) {
            spaceHeld = true;
            viewportEl.classList.add('is-space-pan');
            e.preventDefault();
        }
    }

    function onKeyUp(e) {
        if (e.code === 'Space') {
            spaceHeld = false;
            viewportEl.classList.remove('is-space-pan');
        }
    }

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);

    // ── Transform ───────────────────────────────────────────────

    function applyTransform() {
        surfaceEl.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
        updateGridBackground();
        options.onViewportChange?.({
            panX: state.panX,
            panY: state.panY,
            zoom: state.zoom,
        });
    }

    function updateGridBackground() {
        const scaledSize = GRID_SIZE * state.zoom;
        const offsetX = state.panX % scaledSize;
        const offsetY = state.panY % scaledSize;
        viewportEl.style.backgroundSize = `${scaledSize}px ${scaledSize}px`;
        viewportEl.style.backgroundPosition = `${offsetX}px ${offsetY}px`;
    }

    // ── Pan (pointer events) ────────────────────────────────────

    /**
     * Touch: a drag that starts on this card or header pans the canvas, and a tap focuses it.
     * A focused or selected item keeps the drag for itself (scroll, swipe, move).
     */
    function pansFrom(itemEl) {
        return !isDesktop() && !itemEl.matches('.is-focused, .is-selected');
    }

    function startPan(e) {
        pendingPan = null;
        stopMotion();
        stopAnimation();
        fingerSpeed.reset();
        fingerSpeed.add(e.timeStamp, e.clientX, e.clientY);
        state.isPanning = true;
        options.onGestureStart?.();
        state.panPointerId = e.pointerId;
        state.panStartX = e.clientX;
        state.panStartY = e.clientY;
        state.panStartPanX = state.panX;
        state.panStartPanY = state.panY;

        viewportEl.setPointerCapture(e.pointerId);
        viewportEl.classList.add('is-panning');
    }

    // ── Pan physics (glide after you let go, soft drag) ─────────

    function currentPhysics() {
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        return reduceMotion ? { ...physics, glide: 0, softness: 0 } : physics;
    }

    function panTo(x, y) {
        target.x = x;
        target.y = y;
        if (currentPhysics().softness > 0) {
            startMotion();
            return;
        }
        state.panX = x;
        state.panY = y;
        applyTransform();
    }

    function startMotion() {
        if (motionId) return;
        lastFrameTime = performance.now();
        motionId = requestAnimationFrame(onMotionFrame);
    }

    function stopMotion() {
        if (motionId) cancelAnimationFrame(motionId);
        motionId = null;
        glideVelocity = null;
    }

    function onMotionFrame(now) {
        const dt = Math.min(64, Math.max(0, now - lastFrameTime));
        lastFrameTime = now;
        const { glide, softness } = currentPhysics();

        if (glideVelocity && glide > 0) {
            const step = stepGlide(glideVelocity, dt, glide);
            target.x += step.dx;
            target.y += step.dy;
            glideVelocity = step.velocity;
        } else {
            glideVelocity = null;
        }

        const ratio = followRatio(dt, softness);
        state.panX += (target.x - state.panX) * ratio;
        state.panY += (target.y - state.panY) * ratio;
        const arrived = Math.hypot(target.x - state.panX, target.y - state.panY) < 0.3;
        if (arrived) {
            state.panX = target.x;
            state.panY = target.y;
        }
        motionId = arrived && !glideVelocity ? null : requestAnimationFrame(onMotionFrame);
        applyTransform();
    }

    /** A touch on a moving canvas stops it and holds it. It does not reach the cards. */
    function onPointerDownCapture(e) {
        caughtGlide = false;
        if (!motionId || state.isPanning) return;
        stopMotion();
        if (isDesktop() || !e.isPrimary || activePointers.size > 0) return;
        e.stopPropagation();
        caughtGlide = true;
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        startPan(e);
    }

    /** The browser sends mousedown (which moves the focus) and click after a tap */
    function blockTapAfterCatch(e) {
        if (!caughtGlide) return;
        e.preventDefault();
        e.stopPropagation();
    }

    function onPointerDown(e) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        // Two fingers → gesture detection mode (pinch vs two-finger pan)
        if (activePointers.size === 2) {
            cancelPan();
            startGestureDetection();
            return;
        }

        // More than two fingers → ignore
        if (activePointers.size > 2) {
            return;
        }

        if (!e.isPrimary) return;

        // On a card or header, wait: the finger can still make a tap
        const item = e.target.closest(ITEM_SELECTOR);
        if (item && pansFrom(item)) {
            pendingPan = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
            return;
        }

        // Otherwise pan only on empty space
        if (e.target !== viewportEl && e.target !== surfaceEl) return;

        // Desktop: primary click is reserved for marquee selection.
        // Pan only via middle-mouse (button 1) or Space+primary click.
        if (isDesktop()) {
            const isMiddleMouse = e.button === 1;
            const isSpaceDrag = spaceHeld && e.button === 0;
            if (!isMiddleMouse && !isSpaceDrag) return; // let selection manager handle primary click
        }

        startPan(e);
    }

    function onPointerMove(e) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        // Two-finger gesture handling (pinch or pan)
        if (activePointers.size === 2 && pinchState) {
            handleTwoFingerGesture();
            return;
        }

        if (pendingPan?.pointerId === e.pointerId) {
            const moved = Math.hypot(e.clientX - pendingPan.x, e.clientY - pendingPan.y);
            if (moved > TOUCH_PAN_THRESHOLD) startPan(e); // from here, so the canvas does not jump
            return;
        }

        // Single-finger or mouse pan
        if (!state.isPanning || e.pointerId !== state.panPointerId) return;

        const dx = e.clientX - state.panStartX;
        const dy = e.clientY - state.panStartY;
        fingerSpeed.add(e.timeStamp, e.clientX, e.clientY);
        panTo(state.panStartPanX + dx, state.panStartPanY + dy);
    }

    function onPointerUp(e) {
        activePointers.delete(e.pointerId);
        if (pendingPan?.pointerId === e.pointerId) pendingPan = null;

        if (activePointers.size < 2) {
            pinchState = null;
            twoFingerPanState = null;
        }

        if (e.pointerId === state.panPointerId) {
            state.isPanning = false;
            state.panPointerId = null;
            try { viewportEl.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
            viewportEl.classList.remove('is-panning');

            if (e.type === 'pointerup') {
                glideVelocity = launchVelocity(fingerSpeed.velocity(e.timeStamp), currentPhysics());
                if (glideVelocity) {
                    if (!motionId) {
                        target.x = state.panX;
                        target.y = state.panY;
                    }
                    startMotion();
                }
            }
        }
    }

    function onPointerCancel(e) {
        onPointerUp(e);
    }

    function cancelPan() {
        pendingPan = null;
        stopMotion();
        if (state.isPanning && state.panPointerId != null) {
            try { viewportEl.releasePointerCapture(state.panPointerId); } catch (_) { /* ignore */ }
        }
        state.isPanning = false;
        state.panPointerId = null;
        viewportEl.classList.remove('is-panning');
        viewportEl.classList.remove('is-pinching');
    }

    // ── Two-finger gesture detection (pinch vs pan) ────────────

    function getPointerDistance() {
        const pts = Array.from(activePointers.values());
        if (pts.length < 2) return 0;
        const dx = pts[1].x - pts[0].x;
        const dy = pts[1].y - pts[0].y;
        return Math.sqrt(dx * dx + dy * dy);
    }

    function getPointerMidpoint() {
        const pts = Array.from(activePointers.values());
        if (pts.length < 2) return { x: 0, y: 0 };
        return {
            x: (pts[0].x + pts[1].x) / 2,
            y: (pts[0].y + pts[1].y) / 2,
        };
    }

    function startGestureDetection() {
        options.onGestureStart?.();
        const mid = getPointerMidpoint();
        pinchState = {
            initialDist: getPointerDistance(),
            initialZoom: state.zoom,
            initialPanX: state.panX,
            initialPanY: state.panY,
            mode: 'detecting', // 'detecting' | 'pinch' | 'pan'
            startMid: mid,
            lastMid: mid, // track previous midpoint for per-frame pan delta
        };
    }

    function handleTwoFingerGesture() {
        if (!pinchState) return;

        const currentDist = getPointerDistance();
        const currentMid = getPointerMidpoint();

        // Still detecting which gesture
        if (pinchState.mode === 'detecting') {
            const distChange = Math.abs(currentDist - pinchState.initialDist);
            const midChange = Math.sqrt(
                Math.pow(currentMid.x - pinchState.startMid.x, 2) +
                Math.pow(currentMid.y - pinchState.startMid.y, 2)
            );

            // If distance between fingers changes significantly → pinch
            if (distChange > PINCH_DETECTION_THRESHOLD) {
                pinchState.mode = 'pinch';
                viewportEl.classList.add('is-pinching');
            }
            // If midpoint moves significantly without distance change → pan
            else if (midChange > TWO_FINGER_PAN_THRESHOLD) {
                pinchState.mode = 'pan';
                twoFingerPanState = {
                    startMidX: pinchState.startMid.x,
                    startMidY: pinchState.startMid.y,
                    startPanX: state.panX,
                    startPanY: state.panY,
                };
                viewportEl.classList.add('is-panning');
            }
        }

        // Execute pinch zoom (with simultaneous midpoint pan, like native iOS Maps)
        if (pinchState.mode === 'pinch') {
            if (pinchState.initialDist === 0) return;

            // Calculate zoom based on distance change between fingers
            const distanceRatio = currentDist / pinchState.initialDist;
            // Apply sensitivity: blend between no zoom (1.0) and full ratio (distanceRatio)
            const targetZoom = pinchState.initialZoom * distanceRatio;
            const smoothedZoom = pinchState.initialZoom + (targetZoom - pinchState.initialZoom) * PINCH_ZOOM_SENSITIVITY;
            const newZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, smoothedZoom));

            // Zoom toward the midpoint between fingers
            const rect = viewportEl.getBoundingClientRect();
            const cursorX = currentMid.x - rect.left;
            const cursorY = currentMid.y - rect.top;

            const zoomRatio = newZoom / state.zoom;
            state.panX = cursorX - zoomRatio * (cursorX - state.panX);
            state.panY = cursorY - zoomRatio * (cursorY - state.panY);
            state.zoom = newZoom;

            // Also apply per-frame midpoint delta so the canvas pans with the fingers
            const midDx = currentMid.x - (pinchState.lastMid ? pinchState.lastMid.x : currentMid.x);
            const midDy = currentMid.y - (pinchState.lastMid ? pinchState.lastMid.y : currentMid.y);
            state.panX += midDx;
            state.panY += midDy;

            applyTransform();
        }

        // Update lastMid after processing so the next frame has an accurate delta
        pinchState.lastMid = { x: currentMid.x, y: currentMid.y };

        // Execute two-finger pan
        if (pinchState.mode === 'pan' && twoFingerPanState) {
            const dx = currentMid.x - twoFingerPanState.startMidX;
            const dy = currentMid.y - twoFingerPanState.startMidY;
            state.panX = twoFingerPanState.startPanX + dx;
            state.panY = twoFingerPanState.startPanY + dy;
            applyTransform();
        }
    }

    // ── Pan & Zoom (wheel / trackpad pinch + Safari gesture events) ──

    function onWheel(e) {
        const decision = classifyWheelEvent(e);
        if (decision.action === 'native-scroll') {
            return;
        }

        e.preventDefault();
        stopMotion();

        if (decision.action === 'pan') {
            if (decision.dx === 0 && decision.dy === 0) return;
            state.panX += decision.dx;
            state.panY += decision.dy;
            applyTransform();
            return;
        }

        options.onGestureStart?.();
        const rect = viewportEl.getBoundingClientRect();
        const next = computeWheelZoom({
            state,
            deltaY: e.deltaY,
            deltaMode: e.deltaMode,
            clientX: e.clientX,
            clientY: e.clientY,
            viewportRect: rect,
            zoomMin: ZOOM_MIN,
            zoomMax: ZOOM_MAX,
        });
        if (next.zoom === state.zoom) return;

        state.panX = next.panX;
        state.panY = next.panY;
        state.zoom = next.zoom;
        applyTransform();
    }

    let safariGestureStartZoom = null;

    function onSafariGestureStart(e) {
        e.preventDefault();
        stopMotion();
        options.onGestureStart?.();
        safariGestureStartZoom = state.zoom;
    }

    function onSafariGestureChange(e) {
        if (safariGestureStartZoom == null) return;
        e.preventDefault();
        const scaleFactor = Number(e.scale) || 1;
        const nextZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, safariGestureStartZoom * scaleFactor));
        if (nextZoom === state.zoom) return;

        const rect = viewportEl.getBoundingClientRect();
        const cursorX = (typeof e.clientX === 'number' ? e.clientX : rect.left + rect.width / 2) - rect.left;
        const cursorY = (typeof e.clientY === 'number' ? e.clientY : rect.top + rect.height / 2) - rect.top;
        const ratio = nextZoom / state.zoom;
        state.panX = cursorX - ratio * (cursorX - state.panX);
        state.panY = cursorY - ratio * (cursorY - state.panY);
        state.zoom = nextZoom;
        applyTransform();
    }

    function onSafariGestureEnd(e) {
        e.preventDefault();
        safariGestureStartZoom = null;
    }

    // ── Animated transitions ────────────────────────────────────

    function stopAnimation() {
        if (animationId) cancelAnimationFrame(animationId);
        animationId = null;
    }

    function animateTo(targetPanX, targetPanY, targetZoom, durationMs = ZOOM_ANIMATION_MS) {
        stopMotion();
        stopAnimation();

        const startPanX = state.panX;
        const startPanY = state.panY;
        const startZoom = state.zoom;
        const startTime = performance.now();

        function step(now) {
            const elapsed = now - startTime;
            const t = Math.min(1, elapsed / durationMs);
            // easeInOutQuad
            const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

            state.panX = startPanX + (targetPanX - startPanX) * ease;
            state.panY = startPanY + (targetPanY - startPanY) * ease;
            state.zoom = startZoom + (targetZoom - startZoom) * ease;
            applyTransform();

            if (t < 1) {
                animationId = requestAnimationFrame(step);
            } else {
                animationId = null;
            }
        }
        animationId = requestAnimationFrame(step);
    }

    // ── Public API helpers ──────────────────────────────────────

    function snapToGrid(x, y) {
        return {
            x: Math.round(x / GRID_SIZE) * GRID_SIZE,
            y: Math.round(y / GRID_SIZE) * GRID_SIZE,
        };
    }

    function viewportToSurface(clientX, clientY) {
        const rect = viewportEl.getBoundingClientRect();
        return {
            x: (clientX - rect.left - state.panX) / state.zoom,
            y: (clientY - rect.top - state.panY) / state.zoom,
        };
    }

    function zoomIn() {
        const newZoom = Math.min(ZOOM_MAX, state.zoom + ZOOM_STEP);
        const rect = viewportEl.getBoundingClientRect();
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        const scale = newZoom / state.zoom;
        animateTo(
            cx - scale * (cx - state.panX),
            cy - scale * (cy - state.panY),
            newZoom,
            150
        );
    }

    function zoomOut() {
        const newZoom = Math.max(ZOOM_MIN, state.zoom - ZOOM_STEP);
        const rect = viewportEl.getBoundingClientRect();
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        const scale = newZoom / state.zoom;
        animateTo(
            cx - scale * (cx - state.panX),
            cy - scale * (cy - state.panY),
            newZoom,
            150
        );
    }

    function zoomReset() {
        animateTo(0, 0, 1.0);
    }

    // ── Lifecycle ───────────────────────────────────────────────

    viewportEl.addEventListener('pointerdown', onPointerDownCapture, { capture: true });
    viewportEl.addEventListener('mousedown', blockTapAfterCatch, { capture: true });
    viewportEl.addEventListener('click', blockTapAfterCatch, { capture: true });
    viewportEl.addEventListener('pointerdown', onPointerDown);
    viewportEl.addEventListener('pointermove', onPointerMove);
    viewportEl.addEventListener('pointerup', onPointerUp);
    viewportEl.addEventListener('pointercancel', onPointerCancel);
    viewportEl.addEventListener('wheel', onWheel, { passive: false });
    viewportEl.addEventListener('gesturestart', onSafariGestureStart, { passive: false });
    viewportEl.addEventListener('gesturechange', onSafariGestureChange, { passive: false });
    viewportEl.addEventListener('gestureend', onSafariGestureEnd, { passive: false });

    // Apply initial transform
    applyTransform();

    function destroy() {
        viewportEl.removeEventListener('pointerdown', onPointerDownCapture, { capture: true });
        viewportEl.removeEventListener('mousedown', blockTapAfterCatch, { capture: true });
        viewportEl.removeEventListener('click', blockTapAfterCatch, { capture: true });
        viewportEl.removeEventListener('pointerdown', onPointerDown);
        viewportEl.removeEventListener('pointermove', onPointerMove);
        viewportEl.removeEventListener('pointerup', onPointerUp);
        viewportEl.removeEventListener('pointercancel', onPointerCancel);
        viewportEl.removeEventListener('wheel', onWheel);
        viewportEl.removeEventListener('gesturestart', onSafariGestureStart);
        viewportEl.removeEventListener('gesturechange', onSafariGestureChange);
        viewportEl.removeEventListener('gestureend', onSafariGestureEnd);
        document.removeEventListener('keydown', onKeyDown);
        document.removeEventListener('keyup', onKeyUp);
        stopMotion();
        stopAnimation();
    }

    return {
        getState: () => ({ panX: state.panX, panY: state.panY, zoom: state.zoom }),
        isDesktop,
        pansFrom,
        isSpaceHeld: () => spaceHeld,
        getPhysics: () => ({ ...physics }),
        setPhysics: (values) => { physics = { ...physics, ...values }; },
        setState: ({ panX, panY, zoom }) => {
            stopMotion();
            state.panX = panX ?? state.panX;
            state.panY = panY ?? state.panY;
            state.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom ?? state.zoom));
            applyTransform();
        },
        animateTo,
        zoomIn,
        zoomOut,
        zoomReset,
        snapToGrid,
        viewportToSurface,
        getGridSize: () => GRID_SIZE,
        destroy,
    };
}
