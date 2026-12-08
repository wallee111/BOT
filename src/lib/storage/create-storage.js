import { createWriteRunner } from './write-runner.js';
import { createIdeasStore } from './domains/ideas.js';
import { createCategoriesStore } from './domains/categories.js';
import { createPageNotesStore } from './domains/page-notes.js';
import { createNoteFoldersStore } from './domains/note-folders.js';
import { createCanvasStore } from './domains/canvas.js';
import { createCommentsStore } from './domains/comments.js';
import { createTodosStore } from './domains/todos.js';

export function createStorage(deps) {
  const writer = createWriteRunner(deps);

  const ideas = createIdeasStore(deps, writer);
  const categories = createCategoriesStore(deps);
  const pageNotes = createPageNotesStore(deps, writer);
  const noteFolders = createNoteFoldersStore(deps, writer, pageNotes);
  const canvas = createCanvasStore(deps);
  const comments = createCommentsStore(deps);
  const todos = createTodosStore(deps, writer);

  // Cross-store wiring
  ideas.onCategoriesOrphaned = (cats) => categories.cleanupUnused(cats);
  // Rename must see every idea, not only what is in memory on this page.
  categories.getIdeasForRename = () => ideas.getAll();
  categories.onCategoryRenamed = (currentName, nextName) =>
    canvas.renameCategoryCard(currentName, nextName);

  return {
    ideas, categories, pageNotes, noteFolders, canvas, comments, todos,
    replayLegacyQueue: () => writer.replayLegacyQueue(),
  };
}
