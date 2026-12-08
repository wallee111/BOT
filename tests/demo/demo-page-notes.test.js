import { describe, it, expect } from 'vitest';
import { getDemoStorage } from '../../src/lib/demo/demo-storage.js';

describe('demo pageNotes.save', () => {
  it('stamps a new updatedAt on edit', async () => {
    const { pageNotes } = getDemoStorage();
    const note = { ...pageNotes.getCached()[0], updatedAt: 1000, title: 'edited' };
    await pageNotes.save(note);
    expect(pageNotes.getCached().find(n => n.id === note.id).updatedAt).toBeGreaterThan(1000);
  });

  it('keeps updatedAt when preserveTimestamp is true', async () => {
    const { pageNotes } = getDemoStorage();
    const note = { ...pageNotes.getCached()[0], updatedAt: 1000, folderId: null };
    await pageNotes.save(note, { preserveTimestamp: true });
    expect(pageNotes.getCached().find(n => n.id === note.id).updatedAt).toBe(1000);
  });
});
