// Shared light/dark theme toggle.
// public/theme-init.js applies the saved theme before first paint; this module
// wires the toggle buttons after the page loads.

const THEME_KEY = 'bot_theme_v1';

function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
}

export function initThemeToggle(buttonIds = ['themeToggle', 'themeToggleSidebar']) {
    applyTheme(localStorage.getItem(THEME_KEY) || 'dark');

    const toggle = () => {
        const current = document.documentElement.getAttribute('data-theme') || 'dark';
        applyTheme(current === 'dark' ? 'light' : 'dark');
    };

    for (const id of buttonIds) {
        document.getElementById(id)?.addEventListener('click', toggle);
    }
}
