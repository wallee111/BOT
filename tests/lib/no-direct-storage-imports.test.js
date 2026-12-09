import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { globSync } from 'glob';

// Page modules must get storage from getActiveStorage(), so demo mode can
// never reach Firestore by accident.
describe('page modules', () => {
  it('no page module imports prod storage directly', () => {
    const files = globSync('src/js/*.js');
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.filter(f => readFileSync(f, 'utf8').includes('lib/storage/index.js'));
    expect(offenders).toEqual([]);
  });
});
