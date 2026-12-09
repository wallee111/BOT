// Lightweight global Cmd/Ctrl+K shortcut and sidebar/mobile search button
// injector. Intentionally has ZERO storage imports so pages like account.html
// never preload Firestore until the user opens the Command Palette.

const SEARCH_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';

function isMacPlatform(win) {
  const platform = win?.navigator?.userAgentData?.platform || win?.navigator?.platform || '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function initCommandPaletteTrigger({
  page = '',
  window: win = window,
  navigate,
} = {}) {
  const doc = win.document;
  let paletteControllerPromise = null;

  async function openOrTogglePalette(priorFocusEl) {
    if (!paletteControllerPromise) {
      paletteControllerPromise = import('./command-palette.js').then((mod) =>
        mod.getCommandPaletteController({ page, window: win, navigate })
      );
    }
    const ctrl = await paletteControllerPromise;
    ctrl.setContext({ page, navigate });
    if (ctrl.isOpen()) {
      ctrl.close();
    } else {
      await ctrl.open({ priorFocus: priorFocusEl || doc.activeElement });
    }
  }

  // 1. Desktop sidebar trigger
  const sidebar = doc.querySelector('.desktop-sidebar');
  if (sidebar && !doc.getElementById('commandPaletteSidebarBtn')) {
    const shortcutLabel = isMacPlatform(win) ? '⌘K' : 'Ctrl K';
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.id = 'commandPaletteSidebarBtn';
    btn.className = 'cmd-trigger-sidebar';
    btn.setAttribute('aria-label', `Search workspace (${shortcutLabel})`);
    btn.setAttribute('aria-keyshortcuts', 'Control+K Meta+K');
    btn.innerHTML = `
      <span class="cmd-trigger-sidebar__left">${SEARCH_ICON}<span>Search…</span></span>
      <kbd class="cmd-trigger-sidebar__kbd">${shortcutLabel}</kbd>
    `;
    btn.addEventListener('click', () => {
      openOrTogglePalette(doc.activeElement).catch(console.error);
    });

    const header = sidebar.querySelector('.sidebar-header');
    if (header && header.nextSibling) {
      sidebar.insertBefore(btn, header.nextSibling);
    } else {
      sidebar.prepend(btn);
    }
  }

  // 2. Mobile / compact header trigger
  const makeMobileBtn = (id) => {
    const btn = doc.createElement('button');
    btn.type = 'button';
    if (id) btn.id = id;
    btn.className = 'cmd-trigger-mobile';
    btn.setAttribute('aria-label', 'Search workspace');
    btn.title = 'Search (⌘K)';
    btn.innerHTML = SEARCH_ICON;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openOrTogglePalette(doc.activeElement).catch(console.error);
    });
    return btn;
  };

  if (!doc.getElementById('commandPaletteMobileBtn')) {
    const topBar = doc.querySelector('.top-bar');
    const canvasToolbar = doc.getElementById('canvasToolbar');
    const notesFoldersHeader = doc.querySelector('.notes-folders-panel__header');
    const notesListHeader = doc.querySelector('.notes-list-panel__header');
    const settingsHeading = doc.querySelector('.settings-card h1');

    if (topBar) {
      let controls = topBar.querySelector('.top-bar__controls');
      if (!controls) {
        controls = doc.createElement('div');
        controls.className = 'top-bar__controls flex items-center gap-2';
        topBar.appendChild(controls);
      }
      controls.prepend(makeMobileBtn('commandPaletteMobileBtn'));
    } else if (canvasToolbar) {
      canvasToolbar.prepend(makeMobileBtn('commandPaletteMobileBtn'));
    } else if (notesFoldersHeader) {
      notesFoldersHeader.appendChild(makeMobileBtn('commandPaletteMobileBtn'));
      if (notesListHeader) {
        notesListHeader.appendChild(makeMobileBtn('commandPaletteMobileListBtn'));
      }
    } else if (settingsHeading && settingsHeading.parentElement) {
      const row = doc.createElement('div');
      row.className = 'cmd-settings-header-row';
      settingsHeading.parentElement.insertBefore(row, settingsHeading);
      row.appendChild(settingsHeading);
      row.appendChild(makeMobileBtn('commandPaletteMobileBtn'));
    }
  }

  // 3. Global Cmd/Ctrl + K listener
  const onKeyDown = (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === 'k') {
      e.preventDefault();
      openOrTogglePalette(doc.activeElement).catch(console.error);
    }
  };
  win.addEventListener('keydown', onKeyDown);

  return () => {
    win.removeEventListener('keydown', onKeyDown);
  };
}
