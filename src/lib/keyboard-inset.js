// On phones the on-screen keyboard covers the page and does not resize it.
// This publishes the covered height as --keyboard-inset, and sets
// .keyboard-open on <html>, so CSS can lift bottom-fixed content above it.

// Browser toolbars also change the visual viewport, but by less than this.
const MIN_KEYBOARD_HEIGHT = 120;
// With a hardware keyboard, iOS shows only a toolbar (about 68px) for the
// focused text field.
const MIN_TOOLBAR_HEIGHT = 40;

const isTextField = (el) => Boolean(el?.matches?.('input, textarea, [contenteditable="true"]'));

export function watchKeyboardInset(win = window) {
  const viewport = win.visualViewport;
  if (!viewport) return;
  const root = win.document.documentElement;

  const update = () => {
    const covered = Math.round(root.clientHeight - viewport.height);
    const minimum = isTextField(win.document.activeElement) ? MIN_TOOLBAR_HEIGHT : MIN_KEYBOARD_HEIGHT;
    // A pinch zoom also makes the visual viewport smaller
    const isOpen = viewport.scale <= 1.01 && covered >= minimum;

    root.classList.toggle('keyboard-open', isOpen);
    if (!isOpen) {
      root.style.removeProperty('--keyboard-inset');
      return;
    }
    root.style.setProperty('--keyboard-inset', `${covered}px`);
    // iOS scrolls the page to show the focused field. The layout already
    // makes room for the keyboard, so that scroll would hide the top.
    if (viewport.offsetTop > 0 || win.scrollY > 0) win.scrollTo(0, 0);
  };

  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  update();
}
