// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { exitDemo, isDemo, markDemoNav } from '../../src/lib/demo/demo-mode.js';

describe('demo mode', () => {
  beforeEach(() => { sessionStorage.clear(); document.body.innerHTML = ''; });

  it('exitDemo clears the flag and demo state', () => {
    sessionStorage.setItem('bot_demo_mode', 'true');
    sessionStorage.setItem('bot_demo_v1:ideas', '[]');
    exitDemo();
    expect(isDemo()).toBe(false);
    expect(sessionStorage.getItem('bot_demo_v1:ideas')).toBeNull();
  });

  it('markDemoNav turns every Account link into a Sign in link', () => {
    sessionStorage.setItem('bot_demo_mode', 'true');
    document.body.innerHTML = `
      <a id="side" href="account.html">Account</a>
      <a id="icon" class="icon-link" href="account.html" aria-label="Account"><svg></svg></a>
      <a id="bottom" class="bottom-nav__item" href="account.html"><svg></svg><span class="bottom-nav__label">Account</span></a>`;
    markDemoNav();
    for (const id of ['side', 'icon', 'bottom']) {
      expect(document.getElementById(id).getAttribute('href')).toBe('/signin.html');
    }
    expect(document.getElementById('side').textContent).toBe('Sign in');
    expect(document.getElementById('icon').getAttribute('aria-label')).toBe('Sign in');
    expect(document.querySelector('#bottom .bottom-nav__label').textContent).toBe('Sign in');
    expect(document.querySelector('#bottom svg')).not.toBeNull();
  });

  it('markDemoNav does nothing outside demo mode', () => {
    document.body.innerHTML = '<a id="side" href="account.html">Account</a>';
    markDemoNav();
    expect(document.getElementById('side').getAttribute('href')).toBe('account.html');
  });
});
