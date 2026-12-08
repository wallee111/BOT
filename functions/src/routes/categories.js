const { Router } = require('express');
const { db } = require('../lib/firestore');
const { transformCategory } = require('../lib/transform');
const { categoryDocId, HEX_COLOR_PATTERN } = require('../lib/category-id');

const router = Router();
const MAX_CATEGORY_NAME_LENGTH = 100;

// GET /api/categories
router.get('/', async (req, res) => {
  try {
    const userId = process.env.OWNER_USER_ID;
    const snapshot = await db.collection('categorySettings')
      .where('userId', '==', userId)
      .get();

    const categories = snapshot.docs.map(transformCategory);
    res.json({ success: true, data: categories });
  } catch (err) {
    console.error('GET /categories error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

// POST /api/categories
// Body: { name, color?, visible? }
router.post('/', async (req, res) => {
  try {
    const { name, color, visible } = req.body;
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'name is required' });
    }
    const trimmedName = name.trim();
    if (trimmedName.length > MAX_CATEGORY_NAME_LENGTH) {
      return res.status(400).json({ success: false, error: `name must be at most ${MAX_CATEGORY_NAME_LENGTH} characters` });
    }

    const userId = process.env.OWNER_USER_ID;
    const payload = {
      userId,
      name: trimmedName,
    };

    if (color !== undefined && color !== null && color !== '') {
      if (typeof color !== 'string' || !HEX_COLOR_PATTERN.test(color.trim())) {
        return res.status(400).json({ success: false, error: 'color must be a 6-digit hex color like #ffca28' });
      }
      payload.color = color.trim().toLowerCase();
    }

    if (typeof visible === 'boolean') {
      payload.visible = visible;
    }

    const docId = categoryDocId(userId, trimmedName);
    const ref = db.collection('categorySettings').doc(docId);
    await ref.set(payload, { merge: true });
    const doc = await ref.get();

    res.status(201).json({ success: true, data: transformCategory(doc) });
  } catch (err) {
    console.error('POST /categories error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
});

module.exports = router;
