const { Router } = require('express');
const { Timestamp } = require('firebase-admin/firestore');
const { db } = require('../lib/firestore');
const { transformIdea } = require('../lib/transform');
const {
  VALID_PRIORITIES,
  normalizeCategories,
  extractTags,
  normalizeTags,
} = require('../lib/category-id');

const router = Router();
const MAX_IDEA_TEXT_LENGTH = 10000;
const MAX_CATEGORIES = 50;
const MAX_TAGS = 100;

// GET /api/ideas
// Query params: category, pinned, archived, tags, search, limit
router.get('/', async (req, res) => {
  try {
    const { category, pinned, archived, tags, search, limit } = req.query;
    const userId = process.env.OWNER_USER_ID;

    const snapshot = await db.collection('ideas').where('userId', '==', userId).get();
    let ideas = snapshot.docs.map(transformIdea);

    if (category) {
      ideas = ideas.filter(i => i.categories.includes(category));
    }
    if (pinned !== undefined) {
      ideas = ideas.filter(i => i.pinned === (pinned === 'true'));
    }
    if (archived !== undefined) {
      ideas = ideas.filter(i => i.archived === (archived === 'true'));
    } else {
      ideas = ideas.filter(i => !i.archived); // default: exclude archived
    }
    if (tags) {
      const tagList = tags.split(',').map(t => t.trim().toLowerCase());
      ideas = ideas.filter(i => tagList.some(t => i.tags.includes(t)));
    }
    if (search) {
      const term = search.toLowerCase();
      ideas = ideas.filter(i => i.text.toLowerCase().includes(term));
    }
    if (limit) {
      ideas = ideas.slice(0, parseInt(limit, 10));
    }

    res.json({ success: true, data: ideas });
  } catch (err) {
    console.error('GET /ideas error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// GET /api/ideas/:id
router.get('/:id', async (req, res) => {
  try {
    const doc = await db.collection('ideas').doc(req.params.id).get();
    if (!doc.exists || doc.data().userId !== process.env.OWNER_USER_ID) {
      return res.status(404).json({ success: false, error: 'Idea not found' });
    }
    res.json({ success: true, data: transformIdea(doc) });
  } catch (err) {
    console.error('GET /ideas/:id error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// POST /api/ideas
// Body: { text, category?, categories?, tags?, priority?, pinned? }
router.post('/', async (req, res) => {
  try {
    const { text, category, categories, tags, priority, pinned } = req.body;
    if (!text || typeof text !== 'string' || text.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'text is required' });
    }
    const trimmedText = text.trim();
    if (trimmedText.length > MAX_IDEA_TEXT_LENGTH) {
      return res.status(400).json({ success: false, error: `text must be at most ${MAX_IDEA_TEXT_LENGTH} characters` });
    }

    const normalizedPriority = priority === undefined || priority === null ? '' : priority;
    if (typeof normalizedPriority !== 'string' || !VALID_PRIORITIES.has(normalizedPriority)) {
      return res.status(400).json({ success: false, error: 'priority must be one of "", "urgent", "high", "medium", "low"' });
    }

    const normalizedCategories = normalizeCategories([
      ...(Array.isArray(categories) ? categories : []),
      typeof category === 'string' ? category : '',
    ]);
    if (normalizedCategories.length > MAX_CATEGORIES) {
      return res.status(400).json({ success: false, error: `categories must have at most ${MAX_CATEGORIES} items` });
    }

    const mergedTags = normalizeTags([
      ...extractTags(trimmedText),
      ...(Array.isArray(tags) ? tags : []),
    ]);
    if (mergedTags.length > MAX_TAGS) {
      return res.status(400).json({ success: false, error: `tags must have at most ${MAX_TAGS} items` });
    }

    const userId = process.env.OWNER_USER_ID;

    const newIdea = {
      text: trimmedText,
      category: normalizedCategories[0] || '',
      categories: normalizedCategories,
      tags: mergedTags,
      priority: normalizedPriority,
      pinned: Boolean(pinned),
      archived: false,
      hidden: false,
      userId,
      createdAt: Timestamp.now(),
    };

    const ref = await db.collection('ideas').add(newIdea);
    const doc = await ref.get();

    res.status(201).json({ success: true, data: transformIdea(doc) });
  } catch (err) {
    console.error('POST /ideas error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// PATCH /api/ideas/:id
// Body: any of { text, pinned, archived, priority }
router.patch('/:id', async (req, res) => {
  try {
    const ref = db.collection('ideas').doc(req.params.id);
    const existing = await ref.get();

    if (!existing.exists || existing.data().userId !== process.env.OWNER_USER_ID) {
      return res.status(404).json({ success: false, error: 'Idea not found' });
    }

    const updates = {};

    if (req.body.text !== undefined) {
      if (typeof req.body.text !== 'string' || req.body.text.trim().length === 0) {
        return res.status(400).json({ success: false, error: 'text must be a non-empty string' });
      }
      const trimmedText = req.body.text.trim();
      if (trimmedText.length > MAX_IDEA_TEXT_LENGTH) {
        return res.status(400).json({ success: false, error: `text must be at most ${MAX_IDEA_TEXT_LENGTH} characters` });
      }
      updates.text = trimmedText;
      updates.tags = extractTags(trimmedText);
    }

    if (req.body.priority !== undefined) {
      if (typeof req.body.priority !== 'string' || !VALID_PRIORITIES.has(req.body.priority)) {
        return res.status(400).json({ success: false, error: 'priority must be one of "", "urgent", "high", "medium", "low"' });
      }
      updates.priority = req.body.priority;
    }

    if (req.body.pinned !== undefined) {
      updates.pinned = Boolean(req.body.pinned);
    }

    if (req.body.archived !== undefined) {
      updates.archived = Boolean(req.body.archived);
      if (updates.archived) {
        updates.pinned = false;
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ success: false, error: 'No valid fields to update' });
    }

    await ref.update(updates);
    const updated = await ref.get();
    res.json({ success: true, data: transformIdea(updated) });
  } catch (err) {
    console.error('PATCH /ideas/:id error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// POST /api/ideas/:id/categories
// Body: { categories: ["Updates", "Design"] }
router.post('/:id/categories', async (req, res) => {
  try {
    const { categories } = req.body;
    if (!Array.isArray(categories) || categories.length === 0) {
      return res.status(400).json({ success: false, error: 'categories must be a non-empty array' });
    }

    const ref = db.collection('ideas').doc(req.params.id);
    const existing = await ref.get();
    if (!existing.exists || existing.data().userId !== process.env.OWNER_USER_ID) {
      return res.status(404).json({ success: false, error: 'Idea not found' });
    }

    const prevData = existing.data() || {};
    const mergedCategories = normalizeCategories([
      ...(Array.isArray(prevData.categories) ? prevData.categories : []),
      typeof prevData.category === 'string' ? prevData.category : '',
      ...categories,
    ]);
    if (mergedCategories.length === 0 || mergedCategories.length > MAX_CATEGORIES) {
      return res.status(400).json({ success: false, error: `categories must contain 1..${MAX_CATEGORIES} valid strings` });
    }

    await ref.update({
      categories: mergedCategories,
      category: mergedCategories[0] || '',
    });
    const updated = await ref.get();
    res.json({ success: true, data: transformIdea(updated) });
  } catch (err) {
    console.error('POST /ideas/:id/categories error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// POST /api/ideas/:id/tags
// Body: { tags: ["ux", "design"] }
router.post('/:id/tags', async (req, res) => {
  try {
    const { tags } = req.body;
    if (!Array.isArray(tags) || tags.length === 0) {
      return res.status(400).json({ success: false, error: 'tags must be a non-empty array' });
    }

    const ref = db.collection('ideas').doc(req.params.id);
    const existing = await ref.get();
    if (!existing.exists || existing.data().userId !== process.env.OWNER_USER_ID) {
      return res.status(404).json({ success: false, error: 'Idea not found' });
    }

    const prevTags = Array.isArray(existing.data()?.tags) ? existing.data().tags : [];
    const mergedTags = normalizeTags([...prevTags, ...tags]);
    if (mergedTags.length === 0 || mergedTags.length > MAX_TAGS) {
      return res.status(400).json({ success: false, error: `tags must contain 1..${MAX_TAGS} valid strings` });
    }

    await ref.update({ tags: mergedTags });
    const updated = await ref.get();
    res.json({ success: true, data: transformIdea(updated) });
  } catch (err) {
    console.error('POST /ideas/:id/tags error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

module.exports = router;
