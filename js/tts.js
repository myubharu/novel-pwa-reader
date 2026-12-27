export class TtsController {
  constructor({ rate = 1.0, onStateChange = () => {} } = {}) {
    this.supported =
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance === 'function';
    this.rate = rate;
    this.onStateChange = onStateChange;

    this.paragraphs = [];
    this.currentIndex = 0;
    this.status = 'idle'; // 'idle' | 'playing' | 'paused'
    this._sessionId = 0;
    this._selectedVoice = null;

    if (this.supported) {
      this._pickEnglishVoice();
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', () => {
          this._pickEnglishVoice();
        });
      }
    }
  }

  _pickEnglishVoice() {
    if (!this.supported) return;
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return;

    const preferred =
      voices.find((v) => v.lang === 'en-US' && v.localService) ||
      voices.find((v) => v.lang === 'en-US') ||
      voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en-') && v.localService) ||
      voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en'));

    this._selectedVoice = preferred || null;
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
    this._speakCurrent();
  }

  pause() {
    if (!this.supported) return;
    this._sessionId += 1;
    window.speechSynthesis.cancel();
    if (this.status === 'playing') {
      this.status = 'paused';
      this._emit();
    }
  }

  stop({ silent = false } = {}) {
    this._sessionId += 1;
    if (this.supported) {
      window.speechSynthesis.cancel();
    }
    this.status = 'idle';
    this.currentIndex = 0;
    if (!silent) {
      this._emit();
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
      this.status = 'idle';
      this.currentIndex = 0;
      this._emit();
      return;
    }

    if (!this._selectedVoice) {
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
