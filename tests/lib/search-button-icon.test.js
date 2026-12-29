// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { initCommandPaletteTrigger } from '../../src/lib/command-palette-trigger.js';

describe('the search button on Canvas and Notes', () => {
  it('has room for a 20px icon, whatever the global button padding is', () => {
    const style = document.createElement('style');
    style.textContent = `button { padding: 10px 16px; }\n${readFileSync('src/styles/command-palette.css', 'utf8')}`;
    document.head.append(style);
    document.body.innerHTML = '<div id="canvasToolbar"></div>';
    initCommandPaletteTrigger({ page: 'canvas', window });

    const button = document.getElementById('commandPaletteMobileBtn');
    expect(getComputedStyle(button).padding).toMatch(/^0(px)?$/);
    expect(getComputedStyle(button.querySelector('svg')).width).toBe('20px');
  });
});
