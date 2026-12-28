const STORAGE_KEY = 'novel-pwa-reader-settings';

export const VALID_THEMES = ['light', 'dark', 'sepia'];
export const VALID_RATES = [0.8, 1.0, 1.2];

export const DEFAULT_SETTINGS = {
  theme: 'light',
  fontSize: 18,
  lineHeight: 1.8,
  speechRate: 1.0,
  voiceURI: '',
  dailyGoalWords: 1000,
  wordMarkEnabled: true,
};

const THEME_COLORS = {
  light: '#1E3A5F',
  dark: '#111827',
  sepia: '#3E3223',
};

function clamp(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      theme: VALID_THEMES.includes(parsed.theme) ? parsed.theme : DEFAULT_SETTINGS.theme,
      fontSize: clamp(parsed.fontSize, 14, 26, DEFAULT_SETTINGS.fontSize),
      lineHeight: Number(clamp(parsed.lineHeight, 1.4, 2.3, DEFAULT_SETTINGS.lineHeight).toFixed(2)),
      speechRate: VALID_RATES.includes(Number(parsed.speechRate))
        ? Number(parsed.speechRate)
        : DEFAULT_SETTINGS.speechRate,
      voiceURI:
        typeof parsed.voiceURI === 'string'
          ? parsed.voiceURI
          : DEFAULT_SETTINGS.voiceURI,
      dailyGoalWords: Math.round(
        clamp(parsed.dailyGoalWords, 100, 100000, DEFAULT_SETTINGS.dailyGoalWords)
      ),
      wordMarkEnabled:
        typeof parsed.wordMarkEnabled === 'boolean'
          ? parsed.wordMarkEnabled
          : DEFAULT_SETTINGS.wordMarkEnabled,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial) {
  const current = loadSettings();
  const next = {
    theme: VALID_THEMES.includes(partial.theme) ? partial.theme : current.theme,
    fontSize:
      partial.fontSize !== undefined
        ? clamp(partial.fontSize, 14, 26, current.fontSize)
        : current.fontSize,
    lineHeight:
      partial.lineHeight !== undefined
        ? Number(clamp(partial.lineHeight, 1.4, 2.3, current.lineHeight).toFixed(2))
        : current.lineHeight,
    speechRate:
      partial.speechRate !== undefined && VALID_RATES.includes(Number(partial.speechRate))
        ? Number(partial.speechRate)
        : current.speechRate,
    voiceURI:
      partial.voiceURI !== undefined
        ? typeof partial.voiceURI === 'string'
          ? partial.voiceURI
          : ''
        : current.voiceURI,
    dailyGoalWords:
      partial.dailyGoalWords !== undefined
        ? Math.round(clamp(partial.dailyGoalWords, 100, 100000, current.dailyGoalWords))
        : current.dailyGoalWords,
    wordMarkEnabled:
      partial.wordMarkEnabled !== undefined
        ? Boolean(partial.wordMarkEnabled)
        : current.wordMarkEnabled,
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors in private mode
  }

  applySettings(next);
  return next;
}

export function applySettings(settings) {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.style.setProperty('--reader-font-size', `${settings.fontSize}px`);
  root.style.setProperty('--reader-line-height', String(settings.lineHeight));

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', THEME_COLORS[settings.theme] || THEME_COLORS.light);
  }
}
