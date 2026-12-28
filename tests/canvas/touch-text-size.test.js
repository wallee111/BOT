import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// iOS zooms the page into a text field smaller than 16px, and the page stays
// zoomed in after the field closes.
const touchRules = (file) => {
    const css = readFileSync(resolve(__dirname, '../../src/styles', file), 'utf8');
    return [...css.matchAll(/@media \(pointer: coarse\) \{([\s\S]*?)\n\}/g)].map(m => m[1]).join('\n');
};

describe('text fields for ideas on touch screens', () => {
    it.each([
        ['canvas.css', '.canvas-card .inline-edit__input'],
        ['canvas.css', '.canvas-card__add-input'],
        ['style.v1.css', '.inline-edit__input'],
    ])('%s: %s is 16px', (file, selector) => {
        const rule = touchRules(file).split('}').find(r => r.split('{')[0].split(',').some(s => s.trim() === selector));
        expect(rule).toMatch(/font-size: 1rem/);
    });
});
