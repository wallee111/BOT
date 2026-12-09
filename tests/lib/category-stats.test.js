import { describe, it, expect } from 'vitest';
import { countIdeasByCategory } from '../../src/lib/category-stats.js';

describe('countIdeasByCategory', () => {
  it('counts an idea once under each of its categories', () => {
    const r = countIdeasByCategory([{ categories: ['Work', 'Home'], category: 'Work' }]);
    expect(r.active).toEqual({ Work: 1, Home: 1 });
  });

  it('reads the legacy category field when categories is missing', () => {
    expect(countIdeasByCategory([{ category: 'Old' }]).active).toEqual({ Old: 1 });
  });

  it('counts an idea as uncategorized only when both fields are empty', () => {
    const r = countIdeasByCategory([{ categories: [], category: '' }, { categories: ['A'] }]);
    expect(r.uncategorizedActive).toBe(1);
  });

  it('puts archived ideas in the archived counts', () => {
    const r = countIdeasByCategory([{ categories: ['A'], archived: true }]);
    expect(r.archived).toEqual({ A: 1 });
    expect(r.active).toEqual({});
    expect(r.uncategorizedArchived).toBe(0);
  });

  it('returns empty counts for a missing list', () => {
    expect(countIdeasByCategory(undefined)).toEqual({ active: {}, archived: {}, uncategorizedActive: 0, uncategorizedArchived: 0 });
  });
});
