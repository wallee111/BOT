import "../styles/signin.css";
import "../styles/main.css";
import "../styles/style.v1.css";
import { signInWithGoogle, signInWithApple, getCurrentUser } from '../lib/auth.js';
import { showToast } from '../lib/toast.js';
import { startDemo, exitDemo } from '../lib/demo/demo-mode.js';

const googleButton = document.getElementById('googleSignInBtn');
const appleButton = document.getElementById('appleSignInBtn');
const statusMessage = document.getElementById('statusMessage');

function showStatus(message, type = 'info') {
  if (!statusMessage) return;
  statusMessage.className = `status-message ${type}`;
  statusMessage.textContent = message;
  statusMessage.hidden = false;
}

function clearStatus() {
  if (!statusMessage) return;
  statusMessage.hidden = true;
  statusMessage.textContent = '';
}

function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return new Promise((resolve, reject) => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'absolute';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      ok ? resolve() : reject(new Error('copy-failed'));
    } catch (e) {
      reject(e);
    }
  });
}

function showUnauthorizedDomainHelp(hostname, message) {
  showStatus(message, 'error');
  try {
    if (!statusMessage) return;
    const details = document.createElement('div');
    details.style.marginTop = '8px';
    const label = document.createElement('div');
    label.style.marginBottom = '6px';
    label.textContent =
      'Add this domain in Firebase Console → Authentication → Settings → Authorized domains:';
    const code = document.createElement('code');
    code.textContent = hostname;
    code.style.padding = '2px 6px';
    code.style.background = 'rgba(255,255,255,0.12)';
    code.style.borderRadius = '4px';
    code.style.marginRight = '8px';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Copy domain';
    btn.style.marginLeft = '6px';
    btn.style.padding = '4px 8px';
    btn.style.borderRadius = '6px';
    btn.style.border = '1px solid currentColor';
    btn.style.background = 'transparent';
    btn.style.cursor = 'pointer';
    btn.addEventListener('click', async () => {
      try {
        await copyToClipboard(hostname);
        showToast('Domain copied to clipboard');
      } catch {
        showToast('Unable to copy. Please copy manually.', { tone: 'error' });
      }
    });
    const row = document.createElement('div');
    row.append(code, btn);
    details.append(label, row);
    statusMessage.appendChild(details);
  } catch {
    // no-op
  }
}

function isUserCancelledAuth(error) {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === '1001' ||
    msg.includes('canceled') ||
    msg.includes('cancelled') ||
    msg.includes('user canceled')
  );
}

function setButtonsBusy(busy, activeBtn, busyText, idleText) {
  if (googleButton) googleButton.disabled = busy;
  if (appleButton) appleButton.disabled = busy;
  const labelEl = activeBtn?.querySelector('.oauth-btn__label');
  const nextText = busy ? busyText : idleText;
  if (labelEl) {
    labelEl.textContent = nextText;
  } else if (activeBtn) {
    activeBtn.textContent = nextText;
  }
}

async function handleOAuthClick({ button, providerName, idleText, signInFn }) {
  if (!button) return;
  clearStatus();
  setButtonsBusy(true, button, 'Signing in…', idleText);
  try {
    await signInFn();
    exitDemo();
    window.location.href = 'index.html';
  } catch (error) {
    if (isUserCancelledAuth(error)) {
      setButtonsBusy(false, button, 'Signing in…', idleText);
      return;
    }
    console.error(`[signin] ${providerName} sign-in failed`, error);
    let message = `Unable to sign in with ${providerName}. Please try again.`;
    const code = error?.code || '';
    switch (code) {
      case 'auth/popup-blocked':
        message = 'Pop-up blocked. Allow pop-ups for this site and try again.';
        break;
      case 'auth/network-request-failed':
        message = 'Network error. Check your connection and try again.';
        break;
      case 'auth/unauthorized-domain':
        message = 'This domain isn’t authorized for sign-in.';
        break;
      case 'auth/operation-not-allowed':
        message = `${providerName} sign-in isn’t enabled in Firebase Authentication yet.`;
        break;
      case 'auth/account-exists-with-different-credential':
        message = 'An account already exists with the same email using another sign-in provider.';
        break;
      case 'auth/internal-error':
      case 'auth/cookie-policy-rejected':
        message = 'Sign-in failed. Allow third-party cookies or try again.';
        break;
      case 'auth/invalid-api-key':
      case 'auth/invalid-credential':
        message = 'Configuration error. Please refresh and try again.';
        break;
    }
    if (code === 'auth/unauthorized-domain') {
      showUnauthorizedDomainHelp(window.location.hostname, message);
    } else {
      showStatus(message, 'error');
    }
    showToast(message, { tone: 'error' });
    setButtonsBusy(false, button, 'Signing in…', idleText);
  }
}

// Non-blocking background check for an existing signed-in user
getCurrentUser()
  .then((user) => {
    if (user) {
      exitDemo();
      window.location.href = 'index.html';
    }
  })
  .catch((error) => {
    console.error('[signin] Background auth check error:', error);
  });

document.getElementById('tryDemoBtn')?.addEventListener('click', () => startDemo());

googleButton?.addEventListener('click', () =>
  handleOAuthClick({
    button: googleButton,
    providerName: 'Google',
    idleText: 'Continue with Google',
    signInFn: signInWithGoogle,
  })
);

appleButton?.addEventListener('click', () =>
  handleOAuthClick({
    button: appleButton,
    providerName: 'Apple',
    idleText: 'Continue with Apple',
    signInFn: signInWithApple,
  })
);
