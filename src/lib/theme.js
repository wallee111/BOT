// Shared light/dark theme toggle.
// public/theme-init.js applies the saved theme before first paint; this module
// wires the toggle buttons after the page loads.

const THEME_KEY = 'bot_theme_v1';

function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
}

// Pages with their own theme control (the Account switch) listen for
// 'bot:theme-change' to show the current theme.
export const THEME_CHANGE_EVENT = 'bot:theme-change';

export function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    const next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    document.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: next }));
    return next;
}

export function initThemeToggle(buttonIds = ['themeToggle', 'themeToggleSidebar']) {
    applyTheme(localStorage.getItem(THEME_KEY) || 'dark');

    for (const id of buttonIds) {
        document.getElementById(id)?.addEventListener('click', toggleTheme);
    }
}
