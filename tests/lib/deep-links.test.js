import { describe, it, expect, vi } from 'vitest';
import {
  parseDeepLink,
  consumeUrlParams,
  buildNoteUrl,
  buildCanvasFocusUrl,
  buildReviewUrl,
} from '../../src/lib/deep-links.js';

describe('deep-links', () => {
  describe('parseDeepLink', () => {
    it('parses note, action, idea, category, query, and canvas focus targets', () => {
      expect(parseDeepLink('?note=abc-123')).toMatchObject({
        noteId: 'abc-123',
        action: null,
        canvasFocus: null,
      });

      expect(parseDeepLink('?action=new-note')).toMatchObject({
        action: 'new-note',
        noteId: null,
      });

      expect(parseDeepLink('?idea=i-9&category=Work&q=offline')).toMatchObject({
        ideaId: 'i-9',
        category: 'Work',
        query: 'offline',
      });

      expect(parseDeepLink('?focus=category:System%20Design')).toMatchObject({
        canvasFocus: { kind: 'category', target: 'System Design' },
      });

      expect(parseDeepLink('?focus=header:hdr-1')).toMatchObject({
        canvasFocus: { kind: 'header', target: 'hdr-1' },
      });

      expect(parseDeepLink('?focus=note:n-42')).toMatchObject({
        canvasFocus: { kind: 'note', target: 'n-42' },
      });
    });

    it('preserves colons inside canvas focus target names and rejects invalid kinds', () => {
      expect(parseDeepLink('?focus=category:Phase%203:%20iOS')).toMatchObject({
        canvasFocus: { kind: 'category', target: 'Phase 3: iOS' },
      });

      expect(parseDeepLink('?focus=unknown:x').canvasFocus).toBeNull();
      expect(parseDeepLink('?focus=category:').canvasFocus).toBeNull();
      expect(parseDeepLink('').canvasFocus).toBeNull();
    });
  });

  describe('URL builders', () => {
    it('encodes special characters safely in note, canvas, and review URLs', () => {
      expect(buildNoteUrl('note/1#a')).toBe('/notes.html?note=note%2F1%23a');
      expect(buildCanvasFocusUrl('category', 'C++ / #tags')).toBe(
        `/canvas.html?focus=${encodeURIComponent('category:C++ / #tags')}`
      );
      expect(buildReviewUrl({ category: 'C++ / #tags', query: 'a&b' })).toBe(
        '/review.html?category=C%2B%2B+%2F+%23tags&q=a%26b'
      );
      expect(buildReviewUrl({ ideaId: 'idea-42' })).toBe('/review.html?idea=idea-42');
      expect(buildReviewUrl({})).toBe('/review.html');
    });
  });

  describe('consumeUrlParams', () => {
    it('removes only consumed query keys while preserving unrelated params and hash', () => {
      const replaceState = vi.fn();
      const fakeWin = {
        location: {
          pathname: '/notes.html',
          search: '?note=abc-123&keep=1',
          hash: '#editor',
        },
        history: {
          state: { from: 'test' },
          replaceState,
        },
      };

      consumeUrlParams(fakeWin, ['note']);
      expect(replaceState).toHaveBeenCalledWith(
        { from: 'test' },
        '',
        '/notes.html?keep=1#editor'
      );
    });

    it('omits trailing ? when all query params are consumed and does nothing when keys are absent', () => {
      const replaceState = vi.fn();
      const fakeWin = {
        location: {
          pathname: '/canvas.html',
          search: '?focus=note%3An-1',
          hash: '',
        },
        history: {
          state: null,
          replaceState,
        },
      };

      consumeUrlParams(fakeWin, ['focus']);
      expect(replaceState).toHaveBeenCalledWith(null, '', '/canvas.html');

      replaceState.mockClear();
      consumeUrlParams(fakeWin, ['missing']);
      expect(replaceState).not.toHaveBeenCalled();
    });
  });
});
