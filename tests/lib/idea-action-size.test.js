import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (file) => readFileSync(resolve(__dirname, '../../src', file), 'utf8');

// Figma: BOT Components › 2. Small parts › Idea Action and Hide Button.
describe('idea action button size', () => {
  it('pin, comments and promote are 32x28', () => {
    const rule = read('styles/style.v1.css').match(/\.idea-pin,\s*\.idea-thread,\s*\.idea-promote \{([^}]*)\}/)[1];
    expect(rule).toMatch(/[^-]width: 32px/);
    expect(rule).toMatch(/[^-]height: 28px/);
  });

  it('the hide button is 28px high', () => {
    expect(read('styles/style.v1.css').match(/\.idea-hide \{([^}]*)\}/)[1]).toMatch(/[^-]height: 28px/);
  });

  it('canvas cards do not set their own size', () => {
    expect(read('styles/canvas.css')).not.toMatch(/\.idea-(pin|thread|promote|hide)\b/);
  });
});
