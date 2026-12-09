// Counts ideas per category for the Categories page.
// An idea counts once under each of its categories. Older ideas have only the
// legacy `category` field, so both fields are read.
import { normalizeCategories } from './utils.js';

export function countIdeasByCategory(ideas = []) {
    const result = { active: {}, archived: {}, uncategorizedActive: 0, uncategorizedArchived: 0 };
    for (const idea of Array.isArray(ideas) ? ideas : []) {
        const names = normalizeCategories([
            ...(Array.isArray(idea?.categories) ? idea.categories : []),
            idea?.category,
        ]);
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
