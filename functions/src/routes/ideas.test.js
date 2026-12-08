const express = require('express');

const mockDocsMap = new Map();
let mockAutoId = 0;

jest.mock('../lib/firestore', () => ({
  db: {
    collection: (collName) => ({
      where: (field, op, val) => ({
        get: async () => ({
          docs: [...mockDocsMap.entries()]
            .filter(([key, d]) => key.startsWith(`${collName}/`) && d[field] === val)
            .map(([key, d]) => ({ id: key.split('/')[1], exists: true, data: () => d })),
        }),
      }),
      doc: (id) => ({
        id,
        get: async () => {
          const d = mockDocsMap.get(`${collName}/${id}`);
          return { id, exists: Boolean(d), data: () => d };
        },
        update: async (fields) => {
          const key = `${collName}/${id}`;
          mockDocsMap.set(key, { ...mockDocsMap.get(key), ...fields });
        },
      }),
      add: async (payload) => {
        const id = `idea-${++mockAutoId}`;
        mockDocsMap.set(`${collName}/${id}`, payload);
        return {
          id,
          get: async () => ({ id, exists: true, data: () => mockDocsMap.get(`${collName}/${id}`) }),
        };
      },
    }),
  },
}));

const ideasRouter = require('./ideas');

function invoke(app, method, path, body) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, async () => {
      try {
        const port = server.address().port;
        const res = await fetch(`http://127.0.0.1:${port}${path}`, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
        });
        const json = await res.json();
        resolve({ status: res.status, body: json });
      } catch (err) {
        reject(err);
      } finally {
        server.close();
      }
    });
  });
}

describe('/api/ideas routes schema parity', () => {
  let app;

  beforeEach(() => {
    mockDocsMap.clear();
    mockAutoId = 0;
    process.env.OWNER_USER_ID = 'owner-1';
    app = express();
    app.use(express.json());
    app.use('/api/ideas', ideasRouter);
  });

  it('POST /api/ideas writes string priority "", primary category, and extracted hashtags', async () => {
    const res = await invoke(app, 'POST', '/api/ideas', {
      text: 'Ship API parity #Backend #v3',
      categories: ['Work', 'API'],
    });
    expect(res.status).toBe(201);
    const stored = mockDocsMap.get('ideas/idea-1');
    expect(stored.priority).toBe('');
    expect(stored.category).toBe('Work');
    expect(stored.categories).toEqual(['Work', 'API']);
    expect(stored.tags).toEqual(['backend', 'v3']);
  });

  it('POST /api/ideas rejects invalid priority values or text over 10000 chars', async () => {
    const badPriority = await invoke(app, 'POST', '/api/ideas', {
      text: 'Hello',
      priority: 'super-critical',
    });
    expect(badPriority.status).toBe(400);

    const tooLong = await invoke(app, 'POST', '/api/ideas', {
      text: 'x'.repeat(10001),
    });
    expect(tooLong.status).toBe(400);
  });

  it('PATCH /api/ideas/:id re-extracts hashtags on text edit and unpins on archive', async () => {
    await invoke(app, 'POST', '/api/ideas', {
      text: 'Initial #old',
      pinned: true,
    });
    const patchRes = await invoke(app, 'PATCH', '/api/ideas/idea-1', {
      text: 'Updated #fresh',
      archived: true,
    });
    expect(patchRes.status).toBe(200);
    const stored = mockDocsMap.get('ideas/idea-1');
    expect(stored.tags).toEqual(['fresh']);
    expect(stored.archived).toBe(true);
    expect(stored.pinned).toBe(false);
  });

  it('POST /api/ideas/:id/categories updates both categories array and primary category', async () => {
    await invoke(app, 'POST', '/api/ideas', { text: 'Uncategorized thought' });
    const res = await invoke(app, 'POST', '/api/ideas/idea-1/categories', {
      categories: ['Design', 'Canvas'],
    });
    expect(res.status).toBe(200);
    const stored = mockDocsMap.get('ideas/idea-1');
    expect(stored.category).toBe('Design');
    expect(stored.categories).toEqual(['Design', 'Canvas']);
  });
});
