// Tabs that switch between feed panels (WAI-ARIA tabs pattern).
// Each tab names its panel with aria-controls and its feed with data-feed.

/**
 * @param {HTMLElement} tablist
 * @param {{ onChange?: (feed: string) => void }} options
 */
export function createFeedTabs(tablist, { onChange } = {}) {
  const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
  const panelOf = (tab) => tablist.ownerDocument.getElementById(tab.getAttribute('aria-controls'));
  let active = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') || tabs[0];

  function select(tab) {
    if (!tab || tab === active) return;
    active = tab;
    tabs.forEach((item) => {
      const isActive = item === tab;
      item.setAttribute('aria-selected', String(isActive));
      item.classList.toggle('is-active', isActive);
      item.tabIndex = isActive ? 0 : -1;
      const panel = panelOf(item);
      if (panel) panel.hidden = !isActive;
    });
    onChange?.(tab.dataset.feed);
  }

  tablist.addEventListener('click', (e) => select(e.target.closest('[role="tab"]')));

  tablist.addEventListener('keydown', (e) => {
    const index = tabs.indexOf(active);
    const next = {
      ArrowLeft: tabs[(index - 1 + tabs.length) % tabs.length],
      ArrowRight: tabs[(index + 1) % tabs.length],
      Home: tabs[0],
      End: tabs[tabs.length - 1],
    }[e.key];
    if (!next) return;
    e.preventDefault();
    select(next);
    next.focus();
  });

  return { get active() { return active.dataset.feed; } };
}
