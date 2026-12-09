// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildNoteFromIdea,
  promoteIdeaToNote,
  attachPromoteAction,
} from '../../src/lib/idea-promotion.js';

describe('idea-promotion', () => {
  beforeEach(() => {
    sessionStorage.clear();
    document.body.innerHTML = '';
    vi.resetModules();
  });

  it('escapes HTML in idea text and comments while formatting paragraphs and chronological comments', () => {
    const idea = {
      id: 'i1',
      text: 'Ship Phase 3 <script>alert(1)</script>\n\nInclude iOS Sign in with Apple #ios',
      categories: ['Product'],
      createdAt: Date.UTC(2026, 11, 8, 12, 0),
    };
    const comments = [
      { id: 'c2', text: 'Second point', createdAt: 2000 },
      { id: 'c1', text: 'First <b>point</b>', createdAt: 1000 },
    ];
    const { title, content } = buildNoteFromIdea(idea, comments);
    expect(title).toBe('Ship Phase 3 <script>alert(1)</script>');
    expect(content).not.toContain('<script>');
    expect(content).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(content).toContain('&lt;b&gt;point&lt;/b&gt;');
    expect(content.indexOf('First')).toBeLessThan(content.indexOf('Second'));
  });

  it('creates a note via pageNotes.save, sets promotedToNoteId, keeps idea active, and reuses existing note if still present', async () => {
    const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    const demo = getDemoStorage();
    const idea = (await demo.ideas.getAll())[0];
    await demo.comments.add(idea.id, 'Key detail from thread');

    const first = await promoteIdeaToNote({ idea, storage: demo });
    expect(first.alreadyExisted).toBe(false);
    expect(first.note.id).toBeTruthy();
    expect(first.note.content).toContain('Key detail from thread');

    const updatedIdea = demo.ideas.getCached().find((i) => i.id === idea.id);
    expect(updatedIdea.promotedToNoteId).toBe(first.note.id);
    expect(updatedIdea.archived).toBe(false);

    const second = await promoteIdeaToNote({ idea: updatedIdea, storage: demo });
    expect(second.alreadyExisted).toBe(true);
    expect(second.note.id).toBe(first.note.id);

    // If the promoted note was deleted, promoting again creates a fresh note
    await demo.pageNotes.delete(first.note.id);
    const third = await promoteIdeaToNote({ idea: updatedIdea, storage: demo });
    expect(third.alreadyExisted).toBe(false);
    expect(third.note.id).not.toBe(first.note.id);
  });

  it('attachPromoteAction promotes on click, updates button state, and navigates immediately if already promoted', async () => {
    const { getDemoStorage } = await import('../../src/lib/demo/demo-storage.js');
    const demo = getDemoStorage();
    const idea = (await demo.ideas.getAll())[0];
    const navigate = vi.fn();

    const container = document.createElement('div');
    container.innerHTML = `<button type="button" class="idea-promote" data-promote-id="${idea.id}">Promote</button>`;
    document.body.appendChild(container);

    attachPromoteAction(container, {
      findIdea: (id) => demo.ideas.getCached().find((i) => i.id === id),
      storage: demo,
      navigate,
    });

    const btn = container.querySelector('.idea-promote');
    btn.click();

    await vi.waitFor(() => {
      expect(btn.classList.contains('is-active')).toBe(true);
    });
    expect(btn.getAttribute('aria-label')).toBe('Open promoted note');
    expect(navigate).not.toHaveBeenCalled();

    // Second click on an already-promoted idea opens the existing note directly
    btn.click();
    await vi.waitFor(() => {
      expect(navigate).toHaveBeenCalledTimes(1);
    });
    expect(navigate.mock.calls[0][0]).toMatch(/^\/notes\.html\?note=/);
  });
});
