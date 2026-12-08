// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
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

  it('sends bot:theme-change with the new theme on each toggle', () => {
    document.body.innerHTML = '<button id="themeToggle"></button>';
    localStorage.setItem('bot_theme_v1', 'dark');
    initThemeToggle();
    const listener = vi.fn();
    document.addEventListener('bot:theme-change', listener);
    document.getElementById('themeToggle').click();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].detail).toBe('light');
    document.removeEventListener('bot:theme-change', listener);
  });
});
