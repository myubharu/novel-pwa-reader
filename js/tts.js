export function isSpeechSynthesisSupported() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

function normalizeLang(lang) {
  return String(lang || '').replace('_', '-').toLowerCase();
}

export function getEnglishVoices() {
  if (!isSpeechSynthesisSupported()) return [];
  const voices = window.speechSynthesis.getVoices() || [];
  return voices
    .filter((v) => v && typeof v.lang === 'string' && v.lang.toLowerCase().startsWith('en'))
    .sort((a, b) => {
      const langCmp = normalizeLang(a.lang).localeCompare(normalizeLang(b.lang));
      if (langCmp !== 0) return langCmp;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
}

export function resolveEnglishVoice(preferredVoiceURI = '') {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (voices.length === 0) return null;

  if (preferredVoiceURI) {
    const matched = voices.find((v) => v.voiceURI === preferredVoiceURI);
    if (matched) return matched;
  }

  const preferred =
    voices.find((v) => normalizeLang(v.lang) === 'en-us' && v.localService) ||
    voices.find((v) => normalizeLang(v.lang) === 'en-us') ||
    voices.find((v) => normalizeLang(v.lang).startsWith('en-') && v.localService) ||
    voices.find((v) => normalizeLang(v.lang).startsWith('en'));

  return preferred || null;
}

export function speakVoicePreview(
  voiceURI = '',
  rate = 1.0,
  sampleText = 'Hello, this is a sample voice.'
) {
  if (!isSpeechSynthesisSupported()) return false;
  window.speechSynthesis.cancel();

  const voice = resolveEnglishVoice(voiceURI);
  const utterance = new SpeechSynthesisUtterance(sampleText);
  utterance.lang = voice ? voice.lang : 'en-US';
  if (voice) {
    utterance.voice = voice;
  }
  utterance.rate = Number(rate) || 1.0;

  window.speechSynthesis.speak(utterance);
  return true;
}

export class TtsController {
  constructor({ rate = 1.0, voiceURI = '', onStateChange = () => {} } = {}) {
    this.supported = isSpeechSynthesisSupported();
    this.rate = rate;
    this.voiceURI = typeof voiceURI === 'string' ? voiceURI : '';
    this.onStateChange = onStateChange;

    this.paragraphs = [];
    this.currentIndex = 0;
    this.status = 'idle'; // 'idle' | 'playing' | 'paused'
    this._sessionId = 0;
    this._selectedVoice = null;
    this._playedAccumulatedMs = 0;
    this._playTimerStartedAt = null;
    this._isBackgrounded = false;
    this._onVoicesChanged = () => {
      this._pickEnglishVoice();
    };

    if (this.supported) {
      this._pickEnglishVoice();
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', this._onVoicesChanged);
      }
    }
  }

  _pickEnglishVoice() {
    if (!this.supported) return;
    this._selectedVoice = resolveEnglishVoice(this.voiceURI);
  }

  setVoiceURI(voiceURI) {
    this.voiceURI = typeof voiceURI === 'string' ? voiceURI : '';
    this._pickEnglishVoice();
    if (this.status === 'playing') {
      this._speakCurrent();
    }
  }

  setParagraphs(paragraphs, initialIndex = 0) {
    this.stop({ silent: true });
    this.paragraphs = Array.isArray(paragraphs) ? paragraphs : [];
    const maxIndex = Math.max(0, this.paragraphs.length - 1);
    this.currentIndex = Math.min(Math.max(0, initialIndex), maxIndex);
    this._emit();
  }

  setStartIndex(index) {
    if (this.status === 'playing') return;
    const maxIndex = Math.max(0, this.paragraphs.length - 1);
    this.currentIndex = Math.min(Math.max(0, index), maxIndex);
    this._emit();
  }

  setRate(newRate) {
    this.rate = Number(newRate) || 1.0;
    if (this.status === 'playing') {
      // Restart current paragraph immediately with the new speech rate
      this._speakCurrent();
    } else {
      this._emit();
    }
  }

  togglePlayPause() {
    if (!this.supported || this.paragraphs.length === 0) return;
    if (this.status === 'playing') {
      this.pause();
    } else {
      this.play();
    }
  }

  _startPlayTimer() {
    if (this._playTimerStartedAt === null && !this._isBackgrounded) {
      this._playTimerStartedAt = Date.now();
    }
  }

  _pausePlayTimer() {
    if (this._playTimerStartedAt !== null) {
      this._playedAccumulatedMs += Math.max(0, Date.now() - this._playTimerStartedAt);
      this._playTimerStartedAt = null;
    }
  }

  setBackgrounded(isHidden) {
    this._isBackgrounded = Boolean(isHidden);
    if (this._isBackgrounded) {
      this._pausePlayTimer();
    } else if (this.status === 'playing') {
      this._startPlayTimer();
    }
  }

  getPlayedSeconds() {
    const activeMs =
      this._playTimerStartedAt !== null
        ? Math.max(0, Date.now() - this._playTimerStartedAt)
        : 0;
    return Math.round((this._playedAccumulatedMs + activeMs) / 1000);
  }

  resetPlayedTime() {
    this._playedAccumulatedMs = 0;
    this._playTimerStartedAt =
      this.status === 'playing' && !this._isBackgrounded ? Date.now() : null;
  }

  play(fromIndex = null) {
    if (!this.supported || this.paragraphs.length === 0) return;
    if (fromIndex !== null) {
      const maxIndex = Math.max(0, this.paragraphs.length - 1);
      this.currentIndex = Math.min(Math.max(0, fromIndex), maxIndex);
    }
    if (this.currentIndex >= this.paragraphs.length) {
      this.currentIndex = 0;
    }
    this.status = 'playing';
    this._startPlayTimer();
    this._speakCurrent();
  }

  pause() {
    if (!this.supported) return;
    this._sessionId += 1;
    this._pausePlayTimer();
    window.speechSynthesis.cancel();
    if (this.status === 'playing') {
      this.status = 'paused';
      this._emit();
    }
  }

  stop({ silent = false } = {}) {
    this._sessionId += 1;
    this._pausePlayTimer();
    if (this.supported) {
      window.speechSynthesis.cancel();
    }
    this.status = 'idle';
    this.currentIndex = 0;
    if (!silent) {
      this._emit();
    }
  }

  destroy() {
    this.stop({ silent: true });
    if (
      this.supported &&
      typeof window.speechSynthesis.removeEventListener === 'function'
    ) {
      window.speechSynthesis.removeEventListener('voiceschanged', this._onVoicesChanged);
    }
  }

  step(delta) {
    if (!this.supported || this.paragraphs.length === 0) return;
    const nextIndex = Math.min(
      Math.max(0, this.currentIndex + delta),
      this.paragraphs.length - 1
    );
    this.currentIndex = nextIndex;
    if (this.status === 'playing') {
      this._speakCurrent();
    } else {
      this._emit();
    }
  }

  _speakCurrent() {
    if (!this.supported || this.paragraphs.length === 0) return;

    this._sessionId += 1;
    const activeSession = this._sessionId;
    window.speechSynthesis.cancel();

    // Find next non-empty paragraph
    while (
      this.currentIndex < this.paragraphs.length &&
      !String(this.paragraphs[this.currentIndex] || '').trim()
    ) {
      this.currentIndex += 1;
    }

    if (this.currentIndex >= this.paragraphs.length) {
      this._pausePlayTimer();
      this.status = 'idle';
      this.currentIndex = 0;
      this._emit();
      return;
    }

    // Re-resolve voice in case async voices loaded or user preference changed
    if (
      !this._selectedVoice ||
      (this.voiceURI && this._selectedVoice.voiceURI !== this.voiceURI)
    ) {
      this._pickEnglishVoice();
    }

    const text = String(this.paragraphs[this.currentIndex]).trim();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = this._selectedVoice ? this._selectedVoice.lang : 'en-US';
    if (this._selectedVoice) {
      utterance.voice = this._selectedVoice;
    }
    utterance.rate = this.rate;

    utterance.onend = () => {
      if (activeSession !== this._sessionId) return;
      if (this.currentIndex + 1 < this.paragraphs.length) {
        this.currentIndex += 1;
        this._speakCurrent();
      } else {
        this._pausePlayTimer();
        this.status = 'idle';
        this.currentIndex = 0;
        this._emit();
      }
    };

    utterance.onerror = (event) => {
      if (activeSession !== this._sessionId) return;
      if (event && (event.error === 'canceled' || event.error === 'interrupted')) {
        return;
      }
      this._pausePlayTimer();
      this.status = 'idle';
      this._emit();
    };

    this._emit();
    window.speechSynthesis.speak(utterance);
  }

  _emit() {
    this.onStateChange({
      supported: this.supported,
      status: this.status,
      currentIndex: this.currentIndex,
      total: this.paragraphs.length,
      rate: this.rate,
    });
  }
}
