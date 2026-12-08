// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { initThemeToggle } from '../../src/lib/theme.js';

describe('initThemeToggle', () => {
  it('toggles data-theme and saves it', () => {
    document.body.innerHTML = '<button id="themeToggleSidebar"></button>';
    localStorage.setItem('bot_theme_v1', 'dark');
    initThemeToggle();
    document.getElementById('themeToggleSidebar').click();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem('bot_theme_v1')).toBe('light');
  });
});
