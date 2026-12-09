import "../styles/account.css";
import "../styles/main.css";
import "../styles/style.v1.css";
import { getCurrentUserProfile, signOutUser } from '../lib/auth.js';
import { initAppShell } from '../lib/app-shell.js';
import { initThemeToggle, THEME_CHANGE_EVENT } from '../lib/theme.js';
import { showConfirmDialog } from '../lib/confirm-dialog.js';
import { signOutAndClear } from '../lib/sign-out.js';
import { resetLocalPersistence, waitForPendingWritesWithin } from '../lib/storage/persistence.js';

const userEmailDisplay = document.getElementById('userEmailDisplay');
const signOutBtn = document.getElementById('signOutBtn');

/**
 * Load and display the user's email
 */
async function loadProfile() {
  // No pending-writes check here: it would load Firestore on this page.
  const { user } = await initAppShell({ page: 'account', trackPendingWrites: false });
  if (!user) return;

  const currentProfile = await getCurrentUserProfile();
  if (!currentProfile) {
    console.warn('[account] No user profile found');
    window.location.href = 'signin.html';
    return;
  }

  if (userEmailDisplay) {
    userEmailDisplay.textContent = currentProfile.email || 'No email available';
  }
}

/**
 * Handle sign out
 */
if (signOutBtn) {
  signOutBtn.addEventListener('click', async () => {
    const confirmed = await showConfirmDialog('Sign out of your account?', { confirmLabel: 'Sign Out', tone: 'default' });
    if (!confirmed) return;
    try {
      await signOutAndClear({
        signOut: signOutUser,
        localStorage,
        resetPersistence: resetLocalPersistence,
        waitForSync: () => waitForPendingWritesWithin(2000),
      });
    } finally {
      window.location.href = 'signin.html';
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  loadProfile().catch((error) => {
    console.error('[account] Unable to load profile', error);
    window.location.href = 'signin.html';
  });
});

// --- Theme switch on the Account page ---
// The shell wires the sidebar and top-bar toggles; this page also has a
// labelled switch that shows the current theme.
function updateThemeSwitch() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  document.getElementById('themeToggleAccount')?.setAttribute('aria-checked', isDark ? 'true' : 'false');
  const label = document.getElementById('themeLabel');
  if (label) label.textContent = isDark ? 'Dark mode' : 'Light mode';
}

initThemeToggle(['themeToggleAccount']);
document.addEventListener(THEME_CHANGE_EVENT, updateThemeSwitch);
updateThemeSwitch();
