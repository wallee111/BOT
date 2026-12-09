import "../styles/account.css";
import "../styles/main.css";
import "../styles/style.v1.css";
import { getCurrentUserProfile, signOutUser } from '../lib/auth.js';
import { initAppShell, onDomReady } from '../lib/app-shell.js';
import { initThemeToggle, THEME_CHANGE_EVENT } from '../lib/theme.js';
import { showConfirmDialog } from '../lib/confirm-dialog.js';
import { showPromptDialog } from '../lib/prompt-dialog.js';
import { showToast } from '../lib/toast.js';
import { signOutAndClear } from '../lib/sign-out.js';
import { resetLocalPersistence, waitForPendingWritesWithin } from '../lib/storage/persistence.js';

const userEmailDisplay = document.getElementById('userEmailDisplay');
const signOutBtn = document.getElementById('signOutBtn');
const deleteAccountBtn = document.getElementById('deleteAccountBtn');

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

if (deleteAccountBtn) {
  deleteAccountBtn.addEventListener('click', async () => {
    const typed = await showPromptDialog(
      'Permanently delete your account and all ideas, notes, categories, and canvas boards? Type DELETE to confirm.',
      {
        placeholder: 'Type DELETE to confirm',
        confirmLabel: 'Delete Permanently',
      }
    );
    if (typed === null) return;
    if (typed.trim().toUpperCase() !== 'DELETE') {
      showToast('Account deletion cancelled — type DELETE to confirm.', { tone: 'info' });
      return;
    }

    deleteAccountBtn.disabled = true;
    if (signOutBtn) signOutBtn.disabled = true;
    deleteAccountBtn.textContent = 'Deleting account…';

    try {
      const { deleteAccountAndData } = await import('../lib/account-deletion.js');
      await deleteAccountAndData();
      window.location.replace('signin.html');
    } catch (error) {
      console.error('[account] Account deletion failed:', error);
      const cancelled =
        error?.code === 'auth/popup-closed-by-user' ||
        String(error?.message || '').toLowerCase().includes('cancel');
      showToast(
        cancelled
          ? 'Re-authentication cancelled. Your account was not deleted.'
          : 'Could not complete account deletion. Please sign in again and retry.',
        { tone: 'error' }
      );
      deleteAccountBtn.disabled = false;
      if (signOutBtn) signOutBtn.disabled = false;
      deleteAccountBtn.textContent = 'Delete Account & Data';
    }
  });
}

onDomReady(() => {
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
