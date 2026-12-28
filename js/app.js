import { loadSettings, saveSettings, applySettings } from './settings.js';
import {
  isSpeechSynthesisSupported,
  getEnglishVoices,
  speakVoicePreview,
} from './tts.js';
import {
  renderLibraryView,
  renderImportView,
  renderEpisodeListView,
  renderReaderView,
} from './views.js';
import { renderVocabView } from './vocabView.js';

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
  if (type === 'micro') {
    toastRegion.querySelectorAll('.toast-micro').forEach((old) => old.remove());
  }

  const el = document.createElement('div');
  const typeClass =
    type === 'error'
      ? 'toast-error'
      : type === 'success'
        ? 'toast-success'
        : type === 'micro'
          ? 'toast-micro'
          : '';
  el.className = `toast ${typeClass}`.trim();
  el.textContent = message;
  toastRegion.appendChild(el);

  requestAnimationFrame(() => el.classList.add('is-visible'));

  const duration = type === 'error' ? 4200 : type === 'micro' ? 1000 : 2600;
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
const voiceSelect = document.getElementById('setting-voice');
const voicePreviewBtn = document.getElementById('voice-preview-btn');
const voiceHintEl = document.getElementById('setting-voice-hint');
const dailyGoalInput = document.getElementById('setting-daily-goal');
const dailyGoalVal = document.getElementById('setting-daily-goal-val');
const goalPresetBtns = Array.from(document.querySelectorAll('[data-goal-preset]'));

const settingsListeners = new Set();
const beforePreviewListeners = new Set();

function populateVoiceOptions() {
  if (!voiceSelect || !voicePreviewBtn || !voiceHintEl) return;

  if (!isSpeechSynthesisSupported()) {
    voiceSelect.innerHTML = '';
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '未対応のブラウザ';
    voiceSelect.appendChild(opt);
    voiceSelect.disabled = true;
    voicePreviewBtn.disabled = true;
    voiceHintEl.textContent = 'このブラウザは音声読み上げ（Web Speech API）に対応していません。';
    voiceHintEl.hidden = false;
    return;
  }

  const voices = getEnglishVoices();
  voiceSelect.disabled = false;
  voicePreviewBtn.disabled = false;
  voiceSelect.innerHTML = '';

  const autoOpt = document.createElement('option');
  autoOpt.value = '';
  autoOpt.textContent = '自動（デフォルト）';
  voiceSelect.appendChild(autoOpt);

  for (const voice of voices) {
    const opt = document.createElement('option');
    opt.value = voice.voiceURI;
    opt.textContent = `${voice.name} (${voice.lang})`;
    voiceSelect.appendChild(opt);
  }

  const savedURI = currentSettings.voiceURI || '';
  const hasSavedMatch = savedURI && voices.some((v) => v.voiceURI === savedURI);

  if (hasSavedMatch) {
    voiceSelect.value = savedURI;
    voiceHintEl.hidden = true;
  } else if (voices.length === 0) {
    voiceSelect.value = '';
    voiceHintEl.textContent = '利用可能な英語音声を読み込み中です…';
    voiceHintEl.hidden = false;
  } else if (savedURI) {
    voiceSelect.value = '';
    voiceHintEl.textContent = '保存された音声が見つからないため、デフォルト音声を使用します。';
    voiceHintEl.hidden = false;
  } else {
    voiceSelect.value = '';
    voiceHintEl.hidden = true;
  }
}

if (isSpeechSynthesisSupported()) {
  populateVoiceOptions();
  if (typeof window.speechSynthesis.addEventListener === 'function') {
    window.speechSynthesis.addEventListener('voiceschanged', populateVoiceOptions);
  } else if ('onvoiceschanged' in window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = populateVoiceOptions;
  }
} else {
  populateVoiceOptions();
}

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

  if (dailyGoalInput && dailyGoalVal) {
    if (document.activeElement !== dailyGoalInput) {
      dailyGoalInput.value = String(currentSettings.dailyGoalWords);
    }
    dailyGoalVal.textContent = `${currentSettings.dailyGoalWords.toLocaleString('en-US')} words`;
    goalPresetBtns.forEach((btn) => {
      const preset = Number(btn.getAttribute('data-goal-preset'));
      const active = preset === currentSettings.dailyGoalWords;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  populateVoiceOptions();
}

function updateSettings(partial) {
  currentSettings = saveSettings(partial);
  syncSettingsModalUi();
  settingsListeners.forEach((listener) => {
    try {
      listener(currentSettings);
    } catch {
      // ignore listener errors
    }
  });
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

voiceSelect.addEventListener('change', () => {
  updateSettings({ voiceURI: voiceSelect.value });
});

voicePreviewBtn.addEventListener('click', () => {
  beforePreviewListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore
    }
  });
  const ok = speakVoicePreview(
    currentSettings.voiceURI,
    currentSettings.speechRate,
    'Hello, this is a sample voice.'
  );
  if (!ok) {
    showToast('このブラウザは音声読み上げに対応していません。', 'error');
  }
});

if (dailyGoalInput) {
  const commitDailyGoal = () => {
    const parsed = Number(dailyGoalInput.value);
    if (Number.isFinite(parsed) && parsed >= 100) {
      updateSettings({ dailyGoalWords: parsed });
    }
  };
  dailyGoalInput.addEventListener('input', commitDailyGoal);
  dailyGoalInput.addEventListener('blur', () => {
    const parsed = Number(dailyGoalInput.value);
    if (!Number.isFinite(parsed) || parsed < 100) {
      dailyGoalInput.value = String(currentSettings.dailyGoalWords);
    } else {
      updateSettings({ dailyGoalWords: parsed });
      dailyGoalInput.value = String(currentSettings.dailyGoalWords);
    }
  });
}

goalPresetBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = Number(btn.getAttribute('data-goal-preset'));
    if (dailyGoalInput) dailyGoalInput.value = String(preset);
    updateSettings({ dailyGoalWords: preset });
  });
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

  if (parts[0] === 'import') {
    return { name: 'import' };
  }
  if (parts[0] === 'vocab') {
    return { name: 'vocab' };
  }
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
  onSettingsChange: (listener) => {
    settingsListeners.add(listener);
    return () => settingsListeners.delete(listener);
  },
  onBeforePreview: (listener) => {
    beforePreviewListeners.add(listener);
    return () => beforePreviewListeners.delete(listener);
  },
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
  if (route.name === 'import') {
    cleanup = await renderImportView(appRoot, ctx);
    window.scrollTo({ top: 0, behavior: 'auto' });
  } else if (route.name === 'vocab') {
    cleanup = await renderVocabView(appRoot, ctx);
    window.scrollTo({ top: 0, behavior: 'auto' });
  } else if (route.name === 'work') {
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
  const hadController = Boolean(navigator.serviceWorker.controller);
  let hasReloadedForUpdate = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || hasReloadedForUpdate) return;
    hasReloadedForUpdate = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        registration.update().catch(() => {});
      })
      .catch(() => {
        // Service Worker registration requires HTTPS or localhost
      });
  });
}

/* ---------- Bootstrap ---------- */
if (!window.location.hash) {
  window.history.replaceState(null, '', '#library');
}
renderCurrentRoute();
