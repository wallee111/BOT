// Counts and filters ideas per category (Categories page, Category feed).
// An idea counts once under each of its categories. Older ideas have only the
// legacy `category` field, so both fields are read.
import { normalizeCategories } from './utils.js';

export const UNCATEGORIZED = '__uncategorized__';

const categoryNames = (idea) => normalizeCategories([
    ...(Array.isArray(idea?.categories) ? idea.categories : []),
    idea?.category,
]);

/** The ideas in one category. The match ignores case. */
export function filterIdeasByCategory(ideas, category) {
    if (category === UNCATEGORIZED) return ideas.filter((idea) => categoryNames(idea).length === 0);
    const key = (category || '').trim().toLowerCase();
    return ideas.filter((idea) => categoryNames(idea).some((name) => name.toLowerCase() === key));
}

export function countIdeasByCategory(ideas = []) {
    const result = { active: {}, archived: {}, uncategorizedActive: 0, uncategorizedArchived: 0 };
    for (const idea of Array.isArray(ideas) ? ideas : []) {
        const names = categoryNames(idea);
        const bucket = idea?.archived ? result.archived : result.active;
        if (names.length === 0) {
            if (idea?.archived) result.uncategorizedArchived++;
            else result.uncategorizedActive++;
            continue;
        }
        for (const name of names) bucket[name] = (bucket[name] || 0) + 1;
    }
    return result;
}
