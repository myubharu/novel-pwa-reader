import { loadSettings, saveSettings, applySettings } from './settings.js';
import {
  renderLibraryView,
  renderEpisodeListView,
  renderReaderView,
} from './views.js';

const appRoot = document.getElementById('app');
const settingsModal = document.getElementById('settings-modal');
const confirmModal = document.getElementById('confirm-modal');
const confirmMessageEl = document.getElementById('confirm-modal-message');
const confirmOkBtn = document.getElementById('confirm-ok-btn');
const confirmCancelBtn = document.getElementById('confirm-cancel-btn');
const toastRegion = document.getElementById('toast-region');

let currentSettings = loadSettings();
applySettings(currentSettings);

let activeCleanup = null;
let renderSeq = 0;

/* ---------- Toast ---------- */
function showToast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : ''}`;
  el.textContent = message;
  toastRegion.appendChild(el);

  requestAnimationFrame(() => el.classList.add('is-visible'));

  const duration = type === 'error' ? 4200 : 2600;
  setTimeout(() => {
    el.classList.remove('is-visible');
    setTimeout(() => el.remove(), 220);
  }, duration);
}

/* ---------- Confirm Modal ---------- */
let pendingConfirmResolve = null;

function closeConfirm(result) {
  confirmModal.hidden = true;
  if (pendingConfirmResolve) {
    const resolve = pendingConfirmResolve;
    pendingConfirmResolve = null;
    resolve(result);
  }
}

function confirmAction(message) {
  confirmMessageEl.textContent = message;
  confirmModal.hidden = false;
  confirmCancelBtn.focus();
  return new Promise((resolve) => {
    pendingConfirmResolve = resolve;
  });
}

confirmOkBtn.addEventListener('click', () => closeConfirm(true));
confirmCancelBtn.addEventListener('click', () => closeConfirm(false));
confirmModal.addEventListener('click', (e) => {
  if (e.target === confirmModal) closeConfirm(false);
});

/* ---------- Settings Modal ---------- */
const fontSizeInput = document.getElementById('setting-font-size');
const fontSizeVal = document.getElementById('setting-font-size-val');
const lineHeightInput = document.getElementById('setting-line-height');
const lineHeightVal = document.getElementById('setting-line-height-val');
const themeChoiceBtns = Array.from(document.querySelectorAll('[data-theme-choice]'));

function syncSettingsModalUi() {
  fontSizeInput.value = String(currentSettings.fontSize);
  fontSizeVal.textContent = `${currentSettings.fontSize}px`;
  lineHeightInput.value = String(currentSettings.lineHeight);
  lineHeightVal.textContent = currentSettings.lineHeight.toFixed(1);

  themeChoiceBtns.forEach((btn) => {
    const selected = btn.getAttribute('data-theme-choice') === currentSettings.theme;
    btn.classList.toggle('is-selected', selected);
    btn.setAttribute('aria-checked', selected ? 'true' : 'false');
  });
}

function updateSettings(partial) {
  currentSettings = saveSettings(partial);
  syncSettingsModalUi();
  return currentSettings;
}

function openSettingsModal() {
  syncSettingsModalUi();
  settingsModal.hidden = false;
}

function closeSettingsModal() {
  settingsModal.hidden = true;
}

document.querySelectorAll('[data-close-modal="settings-modal"]').forEach((btn) => {
  btn.addEventListener('click', closeSettingsModal);
});

settingsModal.addEventListener('click', (e) => {
  if (e.target === settingsModal) closeSettingsModal();
});

themeChoiceBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    updateSettings({ theme: btn.getAttribute('data-theme-choice') });
  });
});

fontSizeInput.addEventListener('input', () => {
  updateSettings({ fontSize: Number(fontSizeInput.value) });
});

document.getElementById('font-size-dec').addEventListener('click', () => {
  updateSettings({ fontSize: currentSettings.fontSize - 1 });
});

document.getElementById('font-size-inc').addEventListener('click', () => {
  updateSettings({ fontSize: currentSettings.fontSize + 1 });
});

lineHeightInput.addEventListener('input', () => {
  updateSettings({ lineHeight: Number(lineHeightInput.value) });
});

document.getElementById('line-height-dec').addEventListener('click', () => {
  updateSettings({ lineHeight: Number((currentSettings.lineHeight - 0.1).toFixed(1)) });
});

document.getElementById('line-height-inc').addEventListener('click', () => {
  updateSettings({ lineHeight: Number((currentSettings.lineHeight + 0.1).toFixed(1)) });
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!settingsModal.hidden) closeSettingsModal();
    if (!confirmModal.hidden) closeConfirm(false);
  }
});

/* ---------- Hash Router ---------- */
function parseRoute(hash) {
  const cleaned = (hash || '').replace(/^#\/?/, '');
  if (!cleaned || cleaned === 'library') {
    return { name: 'library' };
  }
  const parts = cleaned.split('/').map((seg) => {
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  });

  if (parts[0] === 'work' && parts[1]) {
    return { name: 'work', workId: parts[1] };
  }
  if (parts[0] === 'reader' && parts[1] && parts[2]) {
    return { name: 'reader', workId: parts[1], chapterId: parts[2] };
  }
  return { name: 'library' };
}

function navigate(hash) {
  if (window.location.hash === hash) {
    renderCurrentRoute();
  } else {
    window.location.hash = hash;
  }
}

const ctx = {
  navigate,
  showToast,
  confirmAction,
  openSettingsModal,
  getSettings: () => currentSettings,
  updateSettings,
};

async function renderCurrentRoute() {
  const seq = ++renderSeq;

  if (typeof activeCleanup === 'function') {
    try {
      activeCleanup();
    } catch {
      // ignore cleanup error
    }
    activeCleanup = null;
  }

  const route = parseRoute(window.location.hash);

  let cleanup = null;
  if (route.name === 'work') {
    cleanup = await renderEpisodeListView(appRoot, ctx, route.workId);
    window.scrollTo({ top: 0, behavior: 'auto' });
  } else if (route.name === 'reader') {
    cleanup = await renderReaderView(appRoot, ctx, route.workId, route.chapterId);
  } else {
    cleanup = await renderLibraryView(appRoot, ctx);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  if (seq !== renderSeq) {
    if (typeof cleanup === 'function') cleanup();
    return;
  }
  activeCleanup = cleanup;
}

window.addEventListener('hashchange', renderCurrentRoute);

/* ---------- Service Worker Registration ---------- */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service Worker registration requires HTTPS or localhost
    });
  });
}

/* ---------- Bootstrap ---------- */
if (!window.location.hash) {
  window.history.replaceState(null, '', '#library');
}
renderCurrentRoute();
