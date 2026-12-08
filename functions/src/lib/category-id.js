const VALID_PRIORITIES = new Set(['', 'urgent', 'high', 'medium', 'low']);
const HEX_COLOR_PATTERN = /^#([0-9a-f]{6})$/i;

function categoryDocId(userId, category) {
  return `${userId}_${encodeURIComponent((category || '').trim().toLowerCase())}`;
}

function normalizeCategories(list = []) {
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const value = item.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(value);
    }
  }
  return result;
}

function extractTags(text = '') {
  if (typeof text !== 'string') return [];
  const matches = text.match(/(?:^|\s)(#[a-zA-Z0-9_\-]+)/g);
  if (!matches) return [];
  const tags = matches.map((tag) => tag.trim().slice(1).toLowerCase());
  return [...new Set(tags)];
}

function normalizeTags(list = []) {
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().replace(/^#+/, '').toLowerCase();
    if (!clean) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
}

module.exports = {
  VALID_PRIORITIES,
  HEX_COLOR_PATTERN,
  categoryDocId,
  normalizeCategories,
  extractTags,
  normalizeTags,
};
