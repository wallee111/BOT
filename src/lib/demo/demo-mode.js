// src/lib/demo/demo-mode.js

const DEMO_KEY = 'bot_demo_mode';

/** Check if current session is in demo mode */
export function isDemo() {
  return sessionStorage.getItem(DEMO_KEY) === 'true';
}

/** Enter demo mode and navigate to capture page */
export function startDemo() {
  sessionStorage.setItem(DEMO_KEY, 'true');
  window.location.href = '/index.html';
}

/** Prefix of the sessionStorage keys that hold the demo visitor's edits. */
export const DEMO_STATE_PREFIX = 'bot_demo_v1:';

/** Remove every saved demo edit (keeps the demo mode flag). */
export function clearDemoState() {
  const keys = [];
  for (let i = 0; i < sessionStorage.length; i++) {
    const key = sessionStorage.key(i);
    if (key && key.startsWith(DEMO_STATE_PREFIX)) keys.push(key);
  }
  keys.forEach((key) => sessionStorage.removeItem(key));
}

/** Start the demo again from the seed data. */
export function resetDemo({ reload = () => window.location.reload() } = {}) {
  clearDemoState();
  reload();
}

/** Exit demo mode (called before real sign-in) */
export function exitDemo() {
  sessionStorage.removeItem(DEMO_KEY);
  clearDemoState();
}

/**
 * The Account page has nothing to show a demo visitor, so in demo mode
 * every Account link becomes a "Sign in" link.
 */
export function markDemoNav() {
  if (!isDemo()) return;
  document.querySelectorAll('a[href="account.html"], a[href="/account.html"]').forEach((link) => {
    link.setAttribute('href', '/signin.html');
    if (link.hasAttribute('aria-label')) link.setAttribute('aria-label', 'Sign in');
    const label = link.querySelector('.bottom-nav__label');
    if (label) {
      label.textContent = 'Sign in';
    } else if (link.children.length === 0) {
      link.textContent = 'Sign in';
    }
  });
}

/** Inject a "Demo Mode" banner at the top of the page */
export function injectDemoBanner() {
  if (!isDemo()) return;
  if (document.getElementById('demo-banner')) return;

  const banner = document.createElement('div');
  banner.id = 'demo-banner';
  banner.innerHTML = `
    <span>Demo Mode</span>
    <a href="/signin.html">Sign up for full experience &rarr;</a>
    <button type="button">Reset demo</button>
  `;
  banner.setAttribute('style', [
    'position: fixed',
    'top: 0',
    'left: 0',
    'right: 0',
    'z-index: 9999',
    'display: flex',
    'align-items: center',
    'justify-content: center',
    'gap: 12px',
    'padding: 6px 16px',
    'background: #ffca28',
    'color: #18182d',
    'font-size: 13px',
    'font-weight: 600',
    'font-family: inherit',
  ].join(';'));

  const link = banner.querySelector('a');
  link.setAttribute('style', [
    'color: #18182d',
    'text-decoration: underline',
    'font-weight: 500',
  ].join(';'));

  const resetButton = banner.querySelector('button');
  resetButton.setAttribute('style', [
    'background: transparent',
    'border: 1px solid #18182d',
    'border-radius: 999px',
    'padding: 1px 10px',
    'color: #18182d',
    'font: inherit',
    'font-weight: 500',
    'cursor: pointer',
  ].join(';'));
  resetButton.addEventListener('click', () => resetDemo());

  document.body.prepend(banner);
  markDemoNav();

  // Push page content down so nothing hides behind the banner
  document.body.style.paddingTop = banner.offsetHeight + 'px';
}
