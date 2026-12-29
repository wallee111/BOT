// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/lib/haptics.js', () => ({ hapticImpact: vi.fn(), hapticSelection: vi.fn() }));

const { initSwipeGestures, closeOpenItemOnTouch, isClosingTouch, SWIPE_REVEAL_DISTANCE } = await import('../../src/js/idea-bubble.js');
const css = readFileSync('src/styles/style.v1.css', 'utf8');
const rule = (selector) => css.split(`${selector} {`)[1].split('}')[0];

describe('left swipe on an idea', () => {
  let row;
  let bubble;
  let onArchive;
  const swipe = (distance, release = true) => {
    const send = (type, x) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 10 });
      Object.assign(event, { pointerId: 1 });
      Object.defineProperty(event, 'isPrimary', { value: true });
      bubble.dispatchEvent(event);
    };
    send('pointerdown', 300);
    send('pointermove', 300 + distance);
    if (release) send('pointerup', 300 + distance);
  };

  beforeEach(() => {
    document.body.innerHTML = '<div id="feed"><div class="idea-row"><div class="swipe-actions"></div><div class="idea-bubble"><button class="idea-hide"></button></div></div></div>';
    row = document.querySelector('.idea-row');
    bubble = document.querySelector('.idea-bubble');
    onArchive = vi.fn();
    initSwipeGestures(document.getElementById('feed'), { onArchive });
  });

  it('never moves the idea more than the reveal distance', () => {
    swipe(-250, false);
    expect(bubble.style.transform).toBe(`translateX(${-SWIPE_REVEAL_DISTANCE}px)`);
  });

  it('stays open at the reveal distance', () => {
    swipe(-SWIPE_REVEAL_DISTANCE);
    expect(row.classList.contains('idea-row--open')).toBe(true);
    expect(bubble.style.transform).toBe(`translateX(-${SWIPE_REVEAL_DISTANCE}px)`);
  });

  it('archives with a right swipe on a closed idea', () => {
    swipe(100);
    expect(onArchive).toHaveBeenCalledTimes(1);
  });

  it('only closes with a right swipe on an open idea', () => {
    swipe(-SWIPE_REVEAL_DISTANCE);
    swipe(100);
    expect(onArchive).not.toHaveBeenCalled();
    expect(row.classList.contains('idea-row--open')).toBe(false);
    expect(bubble.style.transform).toBe('');
    swipe(100);
    expect(onArchive).toHaveBeenCalledTimes(1);
  });

  it('only closes with a tap on a button of an open idea, and the next tap works', () => {
    const hide = document.querySelector('.idea-hide');
    const onHide = vi.fn();
    hide.addEventListener('click', onHide);
    const tap = () => ['pointerdown', 'pointerup', 'click'].forEach((type) =>
      hide.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 })));
    swipe(-SWIPE_REVEAL_DISTANCE);
    tap();
    expect(row.classList.contains('idea-row--open')).toBe(false);
    expect(onHide).not.toHaveBeenCalled();
    tap();
    expect(onHide).toHaveBeenCalledTimes(1);
  });
});

describe('initSwipeGestures', () => {
  it('runs an action once after many renders of the same list', () => {
    document.body.innerHTML = '<div id="feed"><div class="idea-row"><button data-del-idea="a"></button></div></div>';
    const feed = document.getElementById('feed');
    const onDelete = vi.fn();
    for (let i = 0; i < 3; i += 1) initSwipeGestures(feed, { onDelete });
    document.querySelector('[data-del-idea]').click();
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});

describe('closeOpenItemOnTouch', () => {
  it('leaves Edit and Delete usable', () => {
    document.body.innerHTML = '<div id="list"><div class="swipe-item swipe-item--open"><button class="swipe-btn"></button></div></div>';
    const list = document.getElementById('list');
    const button = document.querySelector('.swipe-btn');
    const close = vi.fn();
    const onClick = vi.fn();
    closeOpenItemOnTouch(list, '.swipe-item--open', close);
    button.addEventListener('click', onClick);
    const down = new MouseEvent('pointerdown', { bubbles: true });
    button.dispatchEvent(down);
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(close).not.toHaveBeenCalled();
    expect(isClosingTouch(down)).toBe(false);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('swipe action styles', () => {
  it('uses a panel as wide as the reveal distance, with the buttons stacked', () => {
    const panel = rule('.swipe-item > .swipe-actions');
    expect(panel).toContain(`width: ${SWIPE_REVEAL_DISTANCE}px`);
    expect(panel).toContain('flex-direction: column');
  });

  it('removes the global button padding that made the icons very small', () => {
    expect(rule('.swipe-item > .swipe-actions > .swipe-btn')).toMatch(/padding: 0;/);
    expect(rule('.swipe-item > .swipe-actions svg')).toContain('width: 24px');
  });

  it('lets the Review list receive horizontal swipes on a touch screen', () => {
    expect(rule('\n.swipe-item')).toContain('touch-action: pan-y');
  });
});
