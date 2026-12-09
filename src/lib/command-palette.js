import { searchWorkspace } from './command-search.js';
import { toggleTheme } from './theme.js';
import { escapeHtml } from './utils.js';

const KIND_ICONS = {
  action:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
  note:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  idea:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V18h6v-1.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2z"/></svg>',
  category:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5" fill="currentColor"/></svg>',
  canvas:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
};

const controllersByDoc = new WeakMap();

export function getCommandPaletteController({
  page = '',
  window: win = window,
  navigate,
} = {}) {
  const doc = win.document;
  if (controllersByDoc.has(doc)) {
    const existing = controllersByDoc.get(doc);
    existing.setContext({ page, navigate });
    return existing;
  }

  let currentPage = page;
  let navigateFn =
    navigate ||
    ((url) => {
      win.location.href = url;
    });
  let priorFocusEl = null;
  let currentResults = [];
  let selectedIndex = 0;
  let workspaceSnapshot = {
    ideas: [],
    notes: [],
    categories: [],
    canvasLayout: null,
  };

  // Build dialog DOM
  const dialogEl = doc.createElement('div');
  dialogEl.id = 'commandPaletteDialog';
  dialogEl.className = 'cmd-palette-overlay';
  dialogEl.hidden = true;
  dialogEl.setAttribute('role', 'dialog');
  dialogEl.setAttribute('aria-modal', 'true');
  dialogEl.setAttribute('aria-label', 'Command palette');

  dialogEl.innerHTML = `
    <div class="cmd-palette-modal">
      <div class="cmd-palette-input-row">
        <svg class="cmd-palette-search-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
        </svg>
        <input
          type="text"
          id="commandPaletteInput"
          class="cmd-palette-input"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls="commandPaletteListbox"
          aria-label="Search ideas, notes, canvas, and actions"
          placeholder="Search ideas, notes, canvas, or run an action…"
          autocomplete="off"
          spellcheck="false"
        />
        <button type="button" class="cmd-palette-esc" id="commandPaletteCloseBtn" aria-label="Close search">Esc</button>
      </div>
      <div id="commandPaletteListbox" class="cmd-palette-listbox" role="listbox" aria-label="Search results"></div>
    </div>
  `;
  doc.body.appendChild(dialogEl);

  const inputEl = dialogEl.querySelector('#commandPaletteInput');
  const listboxEl = dialogEl.querySelector('#commandPaletteListbox');
  const closeBtn = dialogEl.querySelector('#commandPaletteCloseBtn');

  async function loadWorkspaceData() {
    try {
      const { getActiveStorage } = await import('./storage/active-storage.js');
      const storage = getActiveStorage();

      // Seed immediately from synchronous caches first for instant UI
      const cachedIdeas = storage.ideas?.getCached?.() || [];
      const cachedNotes = storage.pageNotes?.getCached?.() || [];
      workspaceSnapshot = {
        ideas: cachedIdeas,
        notes: cachedNotes,
        categories: [],
        canvasLayout: null,
      };
      refreshResults();

      // Reconcile fresh async data without blocking initial open
      const [ideas, notes, palette, canvasLayout] = await Promise.all([
        storage.ideas?.getAll ? storage.ideas.getAll() : Promise.resolve(cachedIdeas),
        storage.pageNotes?.getAll ? storage.pageNotes.getAll() : Promise.resolve(cachedNotes),
        storage.categories?.getPalette ? storage.categories.getPalette() : Promise.resolve({}),
        storage.canvas?.load ? storage.canvas.load() : Promise.resolve(null),
      ]);
      workspaceSnapshot = {
        ideas: Array.isArray(ideas) ? ideas : cachedIdeas,
        notes: Array.isArray(notes) ? notes : cachedNotes,
        categories: Object.keys(palette || {}),
        canvasLayout,
      };
      if (!dialogEl.hidden) {
        refreshResults();
      }
    } catch (err) {
      console.warn('[command-palette] Could not load workspace data:', err);
    }
  }

  function renderResults() {
    if (currentResults.length === 0) {
      listboxEl.innerHTML = '<div class="cmd-palette-empty">No matching items found</div>';
      inputEl.removeAttribute('aria-activedescendant');
      return;
    }

    if (selectedIndex >= currentResults.length) selectedIndex = 0;
    if (selectedIndex < 0) selectedIndex = currentResults.length - 1;

    let html = '';
    let lastGroup = '';
    currentResults.forEach((item, idx) => {
      if (item.group && item.group !== lastGroup) {
        lastGroup = item.group;
        html += `<div class="cmd-palette-group" role="presentation">${escapeHtml(item.group)}</div>`;
      }
      const isSelected = idx === selectedIndex;
      const optId = `cmd-opt-${idx}`;
      const icon = KIND_ICONS[item.kind] || KIND_ICONS.action;
      html += `
        <div
          id="${optId}"
          class="cmd-palette-option${isSelected ? ' is-selected' : ''}"
          role="option"
          aria-selected="${isSelected}"
          data-index="${idx}"
        >
          <span class="cmd-palette-option__icon">${icon}</span>
          <div class="cmd-palette-option__body">
            <div class="cmd-palette-option__title">${item.titleHtml}</div>
            ${item.subtitleHtml ? `<div class="cmd-palette-option__subtitle">${item.subtitleHtml}</div>` : ''}
          </div>
        </div>
      `;
    });

    listboxEl.innerHTML = html;
    const activeId = `cmd-opt-${selectedIndex}`;
    inputEl.setAttribute('aria-activedescendant', activeId);
    const activeEl = listboxEl.querySelector(`#${activeId}`);
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }

  function updateSelection(nextIndex) {
    if (!currentResults.length) return;
    const count = currentResults.length;
    selectedIndex = ((nextIndex % count) + count) % count;

    listboxEl.querySelectorAll('.cmd-palette-option').forEach((optEl) => {
      const idx = Number(optEl.dataset.index);
      const isSel = idx === selectedIndex;
      optEl.classList.toggle('is-selected', isSel);
      optEl.setAttribute('aria-selected', String(isSel));
    });

    const activeId = `cmd-opt-${selectedIndex}`;
    inputEl.setAttribute('aria-activedescendant', activeId);
    listboxEl.querySelector(`#${activeId}`)?.scrollIntoView?.({ block: 'nearest' });
  }

  function refreshResults() {
    currentResults = searchWorkspace(inputEl.value, {
      ...workspaceSnapshot,
      currentPage,
    });
    selectedIndex = 0;
    renderResults();
  }

  function executeResult(item) {
    if (!item) return;
    if (item.actionId === 'toggle-theme') {
      toggleTheme();
      close();
      return;
    }
    if (item.url) {
      close({ restoreFocus: false });
      navigateFn(item.url);
    }
  }

  async function open({ priorFocus = null } = {}) {
    priorFocusEl = priorFocus || doc.activeElement;
    dialogEl.hidden = false;
    inputEl.value = '';
    selectedIndex = 0;
    refreshResults();
    inputEl.focus();
    await loadWorkspaceData();
  }

  function close({ restoreFocus = true } = {}) {
    if (dialogEl.hidden) return;
    dialogEl.hidden = true;
    if (restoreFocus && priorFocusEl && typeof priorFocusEl.focus === 'function') {
      priorFocusEl.focus();
    }
    priorFocusEl = null;
  }

  inputEl.addEventListener('input', refreshResults);

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      updateSelection(selectedIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      updateSelection(selectedIndex - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeResult(currentResults[selectedIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close({ restoreFocus: true });
    }
  });

  dialogEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close({ restoreFocus: true });
      return;
    }
    if (e.key === 'Tab') {
      // Trap Tab focus between input and close button
      const focusables = [inputEl, closeBtn].filter(Boolean);
      const currentIdx = focusables.indexOf(doc.activeElement);
      e.preventDefault();
      const nextIdx = e.shiftKey
        ? (currentIdx <= 0 ? focusables.length - 1 : currentIdx - 1)
        : (currentIdx + 1) % focusables.length;
      focusables[nextIdx]?.focus();
    }
  });

  closeBtn.addEventListener('click', () => close({ restoreFocus: true }));

  dialogEl.addEventListener('click', (e) => {
    if (e.target === dialogEl) {
      close({ restoreFocus: true });
      return;
    }
    const optEl = e.target.closest?.('.cmd-palette-option');
    if (optEl) {
      const idx = Number(optEl.dataset.index);
      executeResult(currentResults[idx]);
    }
  });

  const controller = {
    open,
    close,
    isOpen: () => !dialogEl.hidden,
    setContext: ({ page: nextPage, navigate: nextNavigate } = {}) => {
      if (nextPage !== undefined) currentPage = nextPage;
      if (nextNavigate) navigateFn = nextNavigate;
    },
  };

  controllersByDoc.set(doc, controller);
  return controller;
}
