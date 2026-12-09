import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  Timestamp,
  setLogLevel,
} from 'firebase/firestore';

let testEnv;

beforeAll(async () => {
  setLogLevel('error');
  const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-bot',
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules,
    },
  });
});

afterAll(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

const nowTs = () => Timestamp.now();

describe('Firestore security rules', () => {
  describe('ideas/{ideaId}', () => {
    it('allows owner CRUD within bounds and allows 10,000-character ideas', async () => {
      const aliceDb = testEnv.authenticatedContext('alice').firestore();
      const ref = doc(aliceDb, 'ideas', 'idea-1');

      await assertSucceeds(
        setDoc(ref, {
          userId: 'alice',
          text: 'x'.repeat(10000),
          categories: ['Work'],
          tags: ['focus'],
          archived: false,
          hidden: false,
          pinned: true,
          createdAt: nowTs(),
        })
      );

      await assertSucceeds(getDoc(ref));
      await assertSucceeds(updateDoc(ref, { text: 'Updated thought', pinned: false, promotedToNoteId: 'note-123' }));
      await assertFails(updateDoc(ref, { promotedToNoteId: 'n'.repeat(129) }));
      await assertSucceeds(deleteDoc(ref));
    });

    it('rejects text > 10,000 chars, categories > 50, tags > 100, unauthenticated access, and userId spoofing', async () => {
      const aliceDb = testEnv.authenticatedContext('alice').firestore();
      const bobDb = testEnv.authenticatedContext('bob').firestore();
      const anonDb = testEnv.unauthenticatedContext().firestore();

      await assertFails(
        setDoc(doc(aliceDb, 'ideas', 'too-long'), {
          userId: 'alice',
          text: 'x'.repeat(10001),
          createdAt: nowTs(),
        })
      );

      await assertFails(
        setDoc(doc(aliceDb, 'ideas', 'too-many-cats'), {
          userId: 'alice',
          text: 'ok',
          categories: Array.from({ length: 51 }, (_, i) => `c-${i}`),
          createdAt: nowTs(),
        })
      );

      await assertFails(
        setDoc(doc(aliceDb, 'ideas', 'too-many-tags'), {
          userId: 'alice',
          text: 'ok',
          tags: Array.from({ length: 101 }, (_, i) => `t-${i}`),
          createdAt: nowTs(),
        })
      );

      await assertFails(
        setDoc(doc(aliceDb, 'ideas', 'spoof'), {
          userId: 'bob',
          text: 'spoofed',
          createdAt: nowTs(),
        })
      );

      await assertSucceeds(
        setDoc(doc(aliceDb, 'ideas', 'alice-idea'), {
          userId: 'alice',
          text: 'private',
          createdAt: nowTs(),
        })
      );

      await assertFails(getDoc(doc(bobDb, 'ideas', 'alice-idea')));
      await assertFails(getDoc(doc(anonDb, 'ideas', 'alice-idea')));
      await assertFails(updateDoc(doc(aliceDb, 'ideas', 'alice-idea'), { userId: 'bob' }));
      await assertFails(deleteDoc(doc(bobDb, 'ideas', 'alice-idea')));
    });
  });

  describe('ideas/{ideaId}/comments/{commentId}', () => {
    it('allows parent-idea owner CRUD up to 5,000 chars and denies non-owners', async () => {
      const aliceDb = testEnv.authenticatedContext('alice').firestore();
      const bobDb = testEnv.authenticatedContext('bob').firestore();

      await setDoc(doc(aliceDb, 'ideas', 'idea-1'), {
        userId: 'alice',
        text: 'Parent idea',
        createdAt: nowTs(),
      });

      const aliceComment = doc(aliceDb, 'ideas', 'idea-1', 'comments', 'c-1');
      await assertSucceeds(
        setDoc(aliceComment, {
          userId: 'alice',
          text: 'y'.repeat(5000),
          createdAt: nowTs(),
        })
      );
      await assertSucceeds(getDoc(aliceComment));
      await assertSucceeds(updateDoc(aliceComment, { text: 'Edited thread note' }));

      await assertFails(
        setDoc(doc(aliceDb, 'ideas', 'idea-1', 'comments', 'too-long'), {
          userId: 'alice',
          text: 'y'.repeat(5001),
          createdAt: nowTs(),
        })
      );

      const bobComment = doc(bobDb, 'ideas', 'idea-1', 'comments', 'c-1');
      await assertFails(getDoc(bobComment));
      await assertFails(
        setDoc(doc(bobDb, 'ideas', 'idea-1', 'comments', 'c-2'), {
          userId: 'bob',
          text: 'Intruder comment',
          createdAt: nowTs(),
        })
      );

      await assertSucceeds(deleteDoc(aliceComment));
    });
  });

  describe('categorySettings/{settingId}', () => {
    it('enforces hex colors, name bounds, and exact user-scoped non-existent deletes', async () => {
      const aliceDb = testEnv.authenticatedContext('alice').firestore();
      const bobDb = testEnv.authenticatedContext('bob').firestore();
      const dotUserDb = testEnv.authenticatedContext('user.1').firestore();

      const aliceDoc = doc(aliceDb, 'categorySettings', 'alice_work');
      await assertSucceeds(
        setDoc(aliceDoc, {
          userId: 'alice',
          name: 'Work',
          color: '#ffca28',
          visible: true,
        })
      );
      await assertSucceeds(getDoc(aliceDoc));
      await assertFails(getDoc(doc(bobDb, 'categorySettings', 'alice_work')));

      await assertFails(
        setDoc(doc(aliceDb, 'categorySettings', 'alice_badcolor'), {
          userId: 'alice',
          name: 'BadColor',
          color: 'red',
        })
      );

      await assertFails(
        setDoc(doc(aliceDb, 'categorySettings', 'alice_long'), {
          userId: 'alice',
          name: 'n'.repeat(101),
        })
      );

      // Deleting a non-existent doc succeeds only for the exact owner prefix `${uid}_`
      await assertSucceeds(deleteDoc(doc(aliceDb, 'categorySettings', 'alice_missing')));
      await assertFails(deleteDoc(doc(bobDb, 'categorySettings', 'alice_missing')));
      // Exact slice check prevents `.` in uid from matching `userX1_work`
      await assertFails(deleteDoc(doc(dotUserDb, 'categorySettings', 'userX1_work')));
      await assertSucceeds(deleteDoc(doc(dotUserDb, 'categorySettings', 'user.1_work')));
    });
  });

  describe('canvasLayouts/{userId}', () => {
    it('allows owner layout CRUD within card/header limits and denies cross-user access', async () => {
      const aliceDb = testEnv.authenticatedContext('alice').firestore();
      const bobDb = testEnv.authenticatedContext('bob').firestore();

      const aliceLayout = doc(aliceDb, 'canvasLayouts', 'alice');
      await assertSucceeds(
        setDoc(aliceLayout, {
          userId: 'alice',
          cards: [{ category: 'Work', x: 0, y: 0 }],
          headers: [{ id: 'h-1', text: 'Board', x: 0, y: -40 }],
          noteCards: [{ noteId: 'n-1', x: 360, y: 0 }],
          transform: { x: 0, y: 0, scale: 1 },
        })
      );
      await assertSucceeds(getDoc(aliceLayout));
      await assertSucceeds(updateDoc(aliceLayout, { cards: [], noteCards: [{ noteId: 'n-2', x: 40, y: 80 }] }));

      await assertFails(getDoc(doc(bobDb, 'canvasLayouts', 'alice')));
      await assertFails(
        setDoc(doc(aliceDb, 'canvasLayouts', 'bob'), {
          userId: 'alice',
          cards: [],
          headers: [],
        })
      );
      await assertFails(
        updateDoc(aliceLayout, {
          headers: Array.from({ length: 101 }, (_, i) => ({ id: `h-${i}` })),
        })
      );
      await assertFails(
        updateDoc(aliceLayout, {
          noteCards: Array.from({ length: 501 }, (_, i) => ({ noteId: `n-${i}` })),
        })
      );
      await assertFails(updateDoc(aliceLayout, { userId: 'bob' }));
    });
  });

  describe('notes/{noteId} and noteFolders/{folderId}', () => {
    it('validates title/content/folderId bounds and enforces owner isolation', async () => {
      const aliceDb = testEnv.authenticatedContext('alice').firestore();
      const bobDb = testEnv.authenticatedContext('bob').firestore();

      const folderRef = doc(aliceDb, 'noteFolders', 'f-1');
      await assertSucceeds(
        setDoc(folderRef, {
          userId: 'alice',
          name: 'Product Specs',
          sortOrder: 0,
          createdAt: nowTs(),
          updatedAt: nowTs(),
        })
      );

      const noteRef = doc(aliceDb, 'notes', 'n-1');
      await assertSucceeds(
        setDoc(noteRef, {
          userId: 'alice',
          title: 'Phase 3 Plan',
          content: '<p>Hello world</p>',
          folderId: null,
          createdAt: nowTs(),
          updatedAt: nowTs(),
        })
      );
      await assertSucceeds(updateDoc(noteRef, { folderId: 'f-1', updatedAt: nowTs() }));

      await assertFails(
        setDoc(doc(aliceDb, 'notes', 'bad-folder'), {
          userId: 'alice',
          title: 'Bad',
          content: '',
          folderId: 123,
          createdAt: nowTs(),
          updatedAt: nowTs(),
        })
      );
      await assertFails(
        setDoc(doc(aliceDb, 'notes', 'long-title'), {
          userId: 'alice',
          title: 't'.repeat(501),
          content: '',
          folderId: null,
          createdAt: nowTs(),
          updatedAt: nowTs(),
        })
      );

      await assertFails(getDoc(doc(bobDb, 'notes', 'n-1')));
      await assertFails(getDoc(doc(bobDb, 'noteFolders', 'f-1')));
    });
  });

  describe('todos/{todoId}', () => {
    it('enforces morning/afternoon/evening slot enum and owner isolation', async () => {
      const aliceDb = testEnv.authenticatedContext('alice').firestore();
      const bobDb = testEnv.authenticatedContext('bob').firestore();

      const todoRef = doc(aliceDb, 'todos', 't-1');
      await assertSucceeds(
        setDoc(todoRef, {
          userId: 'alice',
          text: 'Ship rules suite',
          completed: false,
          slot: 'morning',
          createdAt: nowTs(),
        })
      );
      await assertSucceeds(updateDoc(todoRef, { completed: true, slot: 'evening' }));

      await assertFails(
        setDoc(doc(aliceDb, 'todos', 'bad-slot'), {
          userId: 'alice',
          text: 'Late night',
          completed: false,
          slot: 'midnight',
          createdAt: nowTs(),
        })
      );
      await assertFails(getDoc(doc(bobDb, 'todos', 't-1')));
    });
  });
});
