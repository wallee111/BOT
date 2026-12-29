/**
 * Pan physics panel: sliders that change the feel of the canvas pan while you use it.
 *
 * A design tool, not a feature for users. `canvas.js` loads it only on the dev server and in
 * builds with VITE_PAN_PHYSICS=1. When the feel is right, put the values in
 * DEFAULT_PAN_PHYSICS (`src/lib/pan-physics.js`).
 */

import '../styles/canvas-physics-panel.css';
import { DEFAULT_PAN_PHYSICS } from '../lib/pan-physics.js';
import { showToast } from '../lib/toast.js';

const STORAGE_KEY = 'dev_pan_physics';

const CONTROLS = [
    { key: 'glide', label: 'Glide', hint: 'How long the board moves after you let go', min: 0, max: 1200, step: 25, unit: ' ms' },
    { key: 'strength', label: 'Throw', hint: 'How far a flick sends the board', min: 0, max: 2.5, step: 0.05, unit: '×' },
    { key: 'topSpeed', label: 'Top speed', hint: 'The limit for a fast flick', min: 0.5, max: 12, step: 0.5, unit: ' px/ms' },
    { key: 'softness', label: 'Softness', hint: 'How much the board trails your finger', min: 0, max: 200, step: 5, unit: ' ms' },
];

const PRESETS = {
    Off: { glide: 0, strength: 1, topSpeed: 5, softness: 0 },
    Light: { glide: 100, strength: 0.9, topSpeed: 4, softness: 25 },
    Default: { ...DEFAULT_PAN_PHYSICS },
    Floaty: { glide: 650, strength: 1.1, topSpeed: 7, softness: 80 },
};

function loadSaved() {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
        return Object.fromEntries(CONTROLS.map(({ key }) => [key, saved[key]]).filter(([, v]) => Number.isFinite(v)));
    } catch {
        return {};
    }
}

export function createPhysicsPanel(containerEl, engine) {
    const root = document.createElement('div');
    root.className = 'pan-physics';
    root.innerHTML = `
        <button type="button" class="pan-physics__toggle" aria-expanded="false" aria-controls="panPhysicsPanel" aria-label="Pan physics">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>
            </svg>
        </button>
        <section class="pan-physics__panel" id="panPhysicsPanel" aria-label="Pan physics" hidden>
            <div class="pan-physics__presets">
                ${Object.keys(PRESETS).map((name) => `<button type="button" data-preset="${name}" aria-pressed="false">${name}</button>`).join('')}
            </div>
            ${CONTROLS.map((c) => `
                <label class="pan-physics__row">
                    <span class="pan-physics__label">${c.label}</span>
                    <input type="range" data-key="${c.key}" min="${c.min}" max="${c.max}" step="${c.step}">
                    <output data-value="${c.key}"></output>
                    <span class="pan-physics__hint">${c.hint}</span>
                </label>`).join('')}
            <button type="button" class="pan-physics__copy">Copy values</button>
        </section>`;

    const toggle = root.querySelector('.pan-physics__toggle');
    const panel = root.querySelector('.pan-physics__panel');

    function render() {
        const values = engine.getPhysics();
        CONTROLS.forEach(({ key, unit }) => {
            root.querySelector(`[data-key="${key}"]`).value = values[key];
            root.querySelector(`[data-value="${key}"]`).textContent = `${values[key]}${unit}`;
        });
        root.querySelectorAll('[data-preset]').forEach((button) => {
            const preset = PRESETS[button.dataset.preset];
            button.setAttribute('aria-pressed', String(CONTROLS.every(({ key }) => preset[key] === values[key])));
        });
    }

    function change(values) {
        engine.setPhysics(values);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(engine.getPhysics()));
        render();
    }

    toggle.addEventListener('click', () => {
        panel.hidden = !panel.hidden;
        toggle.setAttribute('aria-expanded', String(!panel.hidden));
    });
    root.addEventListener('input', (e) => {
        if (e.target.dataset.key) change({ [e.target.dataset.key]: Number(e.target.value) });
    });
    root.addEventListener('click', async (e) => {
        const preset = e.target.closest('[data-preset]');
        if (preset) change(PRESETS[preset.dataset.preset]);
        if (!e.target.closest('.pan-physics__copy')) return;
        const text = JSON.stringify(engine.getPhysics());
        try {
            await navigator.clipboard.writeText(text);
            showToast('Pan values copied');
        } catch {
            showToast(text, { timeout: 10000 });
        }
    });

    engine.setPhysics(loadSaved());
    render();
    containerEl.append(root);
    return root;
}
