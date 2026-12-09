const { transformIdea, transformCategory } = require('./transform');

function makeTimestamp(isoString) {
  return { toDate: () => new Date(isoString) };
}

describe('transformIdea', () => {
  it('converts a Firestore doc snapshot to a plain idea object matching web schema', () => {
    const ts = makeTimestamp('2026-02-27T10:00:00.000Z');
    const fakeDoc = {
      id: 'idea-abc',
      data: () => ({
        text: 'Build search filter',
        category: 'Updates',
        categories: ['Updates'],
        tags: ['ux'],
        priority: 'high',
        pinned: false,
        archived: false,
        hidden: false,
        userId: 'user-123',
        createdAt: ts,
      }),
    };

    const result = transformIdea(fakeDoc);

    expect(result).toEqual({
      id: 'idea-abc',
      text: 'Build search filter',
      category: 'Updates',
      categories: ['Updates'],
      tags: ['ux'],
      priority: 'high',
      pinned: false,
      archived: false,
      createdAt: '2026-02-27T10:00:00.000Z',
    });
    expect(result.userId).toBeUndefined();
  });

  it('defaults missing or legacy numeric 0 priority to empty string and includes legacy category field', () => {
    const fakeDoc = {
      id: 'idea-xyz',
      data: () => ({
        text: 'Minimal idea',
        category: 'LegacyCat',
        priority: 0,
        userId: 'user-123',
        createdAt: makeTimestamp('2026-01-01T00:00:00.000Z'),
      }),
    };

    const result = transformIdea(fakeDoc);

    expect(result.category).toBe('LegacyCat');
    expect(result.categories).toEqual(['LegacyCat']);
    expect(result.tags).toEqual([]);
    expect(result.pinned).toBe(false);
    expect(result.archived).toBe(false);
    expect(result.priority).toBe('');
  });
});

describe('transformCategory', () => {
  it('converts a Firestore category doc to a plain object', () => {
    const fakeDoc = {
      id: 'user-123_updates',
      data: () => ({
        name: 'Updates',
        color: '#ffca28',
        visible: false,
        userId: 'user-123',
      }),
    };

    const result = transformCategory(fakeDoc);

    expect(result).toEqual({
      id: 'user-123_updates',
      name: 'Updates',
      color: '#ffca28',
      visible: false,
    });
    expect(result.userId).toBeUndefined();
  });

  it('returns null color and visible true when optional fields are absent', () => {
    const fakeDoc = {
      id: 'cat-456',
      data: () => ({ name: 'General', userId: 'user-123' }),
    };
    const result = transformCategory(fakeDoc);
    expect(result.color).toBeNull();
    expect(result.visible).toBe(true);
  });
});
