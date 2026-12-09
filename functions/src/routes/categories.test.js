const express = require('express');

const mockDocsMap = new Map();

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
        set: async (payload, opts) => {
          const key = `${collName}/${id}`;
          const prev = opts?.merge ? (mockDocsMap.get(key) || {}) : {};
          mockDocsMap.set(key, { ...prev, ...payload });
        },
        get: async () => {
          const d = mockDocsMap.get(`${collName}/${id}`);
          return { id, exists: Boolean(d), data: () => d };
        },
      }),
    }),
  },
}));

const categoriesRouter = require('./categories');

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

describe('/api/categories routes schema parity', () => {
  let app;

  beforeEach(() => {
    mockDocsMap.clear();
    process.env.OWNER_USER_ID = 'owner-1';
    app = express();
    app.use(express.json());
    app.use('/api/categories', categoriesRouter);
  });

  it('POST /api/categories writes deterministic user-scoped doc ID and normalized hex color', async () => {
    const res = await invoke(app, 'POST', '/api/categories', {
      name: 'System Design',
      color: '#FFCA28',
    });
    expect(res.status).toBe(201);
    expect(res.body.data.id).toBe('owner-1_system%20design');
    const stored = mockDocsMap.get('categorySettings/owner-1_system%20design');
    expect(stored).toEqual({
      userId: 'owner-1',
      name: 'System Design',
      color: '#ffca28',
    });
  });

  it('POST /api/categories rejects invalid hex colors or names > 100 chars', async () => {
    const badColor = await invoke(app, 'POST', '/api/categories', {
      name: 'Work',
      color: 'yellow',
    });
    expect(badColor.status).toBe(400);

    const longName = await invoke(app, 'POST', '/api/categories', {
      name: 'a'.repeat(101),
    });
    expect(longName.status).toBe(400);
  });
});
