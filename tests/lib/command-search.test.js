// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  scoreMatch,
  highlightMatches,
  searchWorkspace,
} from '../../src/lib/command-search.js';

describe('command-search', () => {
  describe('scoreMatch', () => {
    it('ranks exact prefix > word-boundary prefix > substring > fuzzy subsequence', () => {
      const exactPrefix = scoreMatch('sys', 'System Design');
      const wordBoundary = scoreMatch('sys', 'Distributed System Notes');
      const midSubstring = scoreMatch('sys', 'My ecosystem note');
      const fuzzySubseq = scoreMatch('sys', 'Synchronous Yaml Store');

      expect(exactPrefix).not.toBeNull();
      expect(wordBoundary).not.toBeNull();
      expect(midSubstring).not.toBeNull();
      expect(fuzzySubseq).not.toBeNull();

      expect(exactPrefix.score).toBeGreaterThan(wordBoundary.score);
      expect(wordBoundary.score).toBeGreaterThan(midSubstring.score);
      expect(midSubstring.score).toBeGreaterThan(fuzzySubseq.score);
      expect(scoreMatch('zzz', 'System Design')).toBeNull();
    });
  });

  describe('highlightMatches', () => {
    it('escapes HTML safely in every slice while wrapping matched character ranges in <mark>', () => {
      const html = highlightMatches('<img onerror=alert(1)>', [[1, 4]]);
      expect(html).toBe('&lt;<mark>img</mark> onerror=alert(1)&gt;');
      expect(html).not.toContain('<img');
    });

    it('merges overlapping or adjacent ranges cleanly', () => {
      const html = highlightMatches('Bucket', [
        [0, 2],
        [2, 4],
      ]);
      expect(html).toBe('<mark>Buck</mark>et');
    });
  });

  describe('searchWorkspace', () => {
    const sampleContext = {
      currentPage: 'index',
      ideas: [
        {
          id: 'i-active',
          text: 'Design offline sync indicator #ux',
          categories: ['Product'],
          tags: ['ux'],
          pinned: true,
          archived: false,
          createdAt: 2000,
        },
        {
          id: 'i-archived',
          text: 'Design legacy sync banner',
          categories: ['Product'],
          tags: [],
          pinned: false,
          archived: true,
          createdAt: 3000,
        },
      ],
      notes: [
        {
          id: 'n-1',
          title: 'System Design Checklist',
          content: '<p>Verify <strong>Firestore</strong> offline persistence and CapApp-SPM</p>',
          updatedAt: 5000,
        },
      ],
      categories: ['Product', 'System Design'],
      canvasLayout: {
        cards: [{ categoryName: 'Product', x: 0, y: 0 }],
        headers: [{ id: 'hdr-1', text: 'System Architecture', x: 0, y: -40 }],
        noteCards: [{ noteId: 'n-1', x: 360, y: 0 }],
      },
    };

    it('returns quick actions (excluding current page nav) and recent/pinned items on empty query', () => {
      const results = searchWorkspace('', sampleContext);
      const titles = results.map((r) => r.title);
      expect(titles).toContain('New Idea');
      expect(titles).toContain('New Note');
      expect(titles).toContain('Toggle Theme');
      expect(titles).toContain('Go to Notes');
      expect(titles).not.toContain('Go to Capture');
      expect(results.some((r) => r.kind === 'note' && r.id === 'n-1')).toBe(true);
      expect(results.some((r) => r.kind === 'idea' && r.id === 'i-active')).toBe(true);
    });

    it('searches Note titles and HTML-stripped bodies, Ideas (ranking active above archived), Categories, and Canvas items', () => {
      const bodySearch = searchWorkspace('CapApp-SPM', sampleContext);
      expect(bodySearch[0]).toMatchObject({
        kind: 'note',
        id: 'n-1',
        url: '/notes.html?note=n-1',
      });

      const syncSearch = searchWorkspace('Design', sampleContext);
      const activeIdx = syncSearch.findIndex((r) => r.kind === 'idea' && r.id === 'i-active');
      const archivedIdx = syncSearch.findIndex((r) => r.kind === 'idea' && r.id === 'i-archived');
      expect(activeIdx).toBeGreaterThanOrEqual(0);
      expect(archivedIdx).toBeGreaterThan(activeIdx);

      const sysSearch = searchWorkspace('System', sampleContext);
      expect(sysSearch.some((r) => r.kind === 'category' && r.title === 'System Design')).toBe(true);
      expect(sysSearch.some((r) => r.kind === 'canvas' && r.url.includes('header%3Ahdr-1'))).toBe(true);
    });
  });
});
