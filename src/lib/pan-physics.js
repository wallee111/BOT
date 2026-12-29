/**
 * The feel of the canvas pan: what happens to the board after you let go.
 * `canvas-engine.js` uses these values. To tune them live, see `canvas-physics-panel.js`.
 */

export const DEFAULT_PAN_PHYSICS = Object.freeze({
    glide: 150,   // ms: the time the glide takes to slow down (0 = no glide)
    strength: 1,  // how much of the finger speed goes into the glide
    topSpeed: 5,  // px per ms: the fastest glide
    softness: 50, // ms: how much the board trails behind the finger (0 = none)
});

/** Slower than this when you let go: you placed the board, so it does not glide. px per ms */
const MIN_FLICK_SPEED = 0.15;
/** Slower than this, the glide ends. px per ms */
const MIN_GLIDE_SPEED = 0.02;
/** The finger speed is the average over this time, so a pause before you let go gives no glide. ms */
const VELOCITY_WINDOW = 100;

export function createVelocityTracker() {
    let samples = [];
    const trim = (time) => { samples = samples.filter((s) => time - s.time <= VELOCITY_WINDOW); };

    return {
        reset: () => { samples = []; },
        add(time, x, y) {
            trim(time);
            samples.push({ time, x, y });
        },
        /** Speed at `time`, in px per ms */
        velocity(time) {
            trim(time);
            const first = samples[0];
            const last = samples[samples.length - 1];
            const elapsed = first ? time - first.time : 0;
            if (elapsed <= 0) return { x: 0, y: 0 };
            return { x: (last.x - first.x) / elapsed, y: (last.y - first.y) / elapsed };
        },
    };
}

/** The speed at the start of the glide, or null when there is no glide */
export function launchVelocity(finger, physics) {
    const speed = Math.hypot(finger.x, finger.y);
    if (physics.glide <= 0 || physics.strength <= 0 || speed < MIN_FLICK_SPEED) return null;
    const scale = Math.min(speed * physics.strength, physics.topSpeed) / speed;
    return { x: finger.x * scale, y: finger.y * scale };
}

/** One frame of the glide. The result is the same at 60 and at 120 frames per second. */
export function stepGlide(velocity, dt, glide) {
    const decay = Math.exp(-dt / glide);
    const next = { x: velocity.x * decay, y: velocity.y * decay };
    return {
        dx: velocity.x * glide * (1 - decay),
        dy: velocity.y * glide * (1 - decay),
        velocity: Math.hypot(next.x, next.y) < MIN_GLIDE_SPEED ? null : next,
    };
}

/** The part of the distance to the finger that the board covers in one frame (0 to 1) */
export function followRatio(dt, softness) {
    return softness > 0 ? 1 - Math.exp(-dt / softness) : 1;
}
