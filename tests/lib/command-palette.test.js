// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { initCommandPaletteTrigger } from '../../src/lib/command-palette-trigger.js';

describe('command-palette & trigger', () => {
  beforeEach(() => {
    sessionStorage.setItem('bot_demo_mode', 'true');
    localStorage.clear();
    document.documentElement.setAttribute('data-theme', 'dark');
    document.body.innerHTML = `
      <aside class="desktop-sidebar">
        <div class="sidebar-header"><h2>BOT</h2></div>
        <nav class="sidebar-nav"><a href="index.html">Capture</a></nav>
      </aside>
      <header class="top-bar"><div class="top-bar__title"><h1>Test</h1></div></header>
      <button id="priorFocusBtn" type="button">Prior Focus</button>
    `;
  });

  it('command-palette-trigger.js has zero static imports of active-storage or storage/index (preserves account.html bundle split)', () => {
    const src = readFileSync(
      resolve(process.cwd(), 'src/lib/command-palette-trigger.js'),
      'utf8'
    );
    expect(src).not.toMatch(/from\s+['"][^'"]*active-storage/);
    expect(src).not.toMatch(/from\s+['"][^'"]*storage\/index/);
  });

  it('injects desktop sidebar and mobile search triggers, opens dialog on Ctrl+K, navigates options, runs action on Enter, and restores focus on Escape', async () => {
    const navigate = vi.fn();
    const cleanup = initCommandPaletteTrigger({
      page: 'index',
      window,
      navigate,
    });

    expect(document.getElementById('commandPaletteSidebarBtn')).not.toBeNull();
    expect(document.getElementById('commandPaletteMobileBtn')).not.toBeNull();

    const priorBtn = document.getElementById('priorFocusBtn');
    priorBtn.focus();
    expect(document.activeElement).toBe(priorBtn);

    // Open with Ctrl+K
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })
    );

    const dialog = await vi.waitFor(() => {
      const el = document.querySelector('#commandPaletteDialog[role="dialog"]');
      expect(el).not.toBeNull();
      expect(el.hidden).toBe(false);
      return el;
    });

    const input = dialog.querySelector('[role="combobox"]');
    expect(document.activeElement).toBe(input);

    const options = [...dialog.querySelectorAll('[role="option"]')];
    expect(options.length).toBeGreaterThan(2);
    expect(options[0].classList.contains('is-selected')).toBe(true);
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id);

    // ArrowDown selects second option ("New Note")
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    const updatedOptions = [...dialog.querySelectorAll('[role="option"]')];
    expect(updatedOptions[1].classList.contains('is-selected')).toBe(true);
    expect(input.getAttribute('aria-activedescendant')).toBe(updatedOptions[1].id);

    // Filter to "Toggle Theme" and press Enter
    input.value = 'Toggle Theme';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(dialog.hidden).toBe(true);

    // Re-open via mobile button, filter to a note, test Escape focus restoration
    priorBtn.focus();
    document.getElementById('commandPaletteMobileBtn').click();
    await vi.waitFor(() => expect(dialog.hidden).toBe(false));

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dialog.hidden).toBe(true);
    expect(document.activeElement).toBe(priorBtn);

    // Re-open, select "New Note", press Enter -> calls navigate
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true })
    );
    await vi.waitFor(() => expect(dialog.hidden).toBe(false));
    input.value = 'New Note';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(navigate).toHaveBeenCalledWith('/notes.html?action=new-note');

    cleanup();
  });
});
