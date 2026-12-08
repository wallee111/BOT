const { normalizeCategories } = require('./category-id');

function transformIdea(doc) {
  const data = doc.data() || {};
  const categories = normalizeCategories([
    ...(Array.isArray(data.categories) ? data.categories : []),
    typeof data.category === 'string' ? data.category : '',
  ]);
  const priority = typeof data.priority === 'string' ? data.priority : '';

  return {
    id: doc.id,
    text: data.text ?? '',
    category: categories[0] || '',
    categories,
    tags: Array.isArray(data.tags) ? data.tags : [],
    priority,
    pinned: Boolean(data.pinned),
    archived: Boolean(data.archived),
    createdAt: data.createdAt && typeof data.createdAt.toDate === 'function'
      ? data.createdAt.toDate().toISOString()
      : null,
  };
}

function transformCategory(doc) {
  const data = doc.data() || {};
  return {
    id: doc.id,
    name: data.name,
    color: data.color || null,
    visible: typeof data.visible === 'boolean' ? data.visible : true,
  };
}

module.exports = { transformIdea, transformCategory };
