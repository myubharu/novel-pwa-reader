const WORD_REGEX = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const ENGLISH_TOKEN_REGEX = /([A-Za-z]+(?:['’-][A-Za-z]+)*)/g;

export const WORD_MILESTONES = [
  10000,
  50000,
  100000,
  300000,
  500000,
  1000000,
];

export function countWords(text) {
  if (typeof text !== 'string' || !text.trim()) return 0;
  const matches = text.match(WORD_REGEX);
  return matches ? matches.length : 0;
}

export function countChapterWords(chapter) {
  if (!chapter || !Array.isArray(chapter.paragraphs)) return 0;
  let total = 0;
  for (const paragraph of chapter.paragraphs) {
    if (paragraph && typeof paragraph.en === 'string') {
      total += countWords(paragraph.en);
    }
  }
  return total;
}

export function countWorkWords(work, readChapterIds = []) {
  const chapters = work && Array.isArray(work.chapters) ? work.chapters : [];
  const readSet = new Set(Array.isArray(readChapterIds) ? readChapterIds : []);
  const chapterWordMap = new Map();
  let totalWords = 0;
  let readWords = 0;

  for (const chapter of chapters) {
    const words = countChapterWords(chapter);
    chapterWordMap.set(chapter.chapterId, words);
    totalWords += words;
    if (readSet.has(chapter.chapterId)) {
      readWords += words;
    }
  }

  return {
    totalWords,
    readWords,
    chapterWordMap,
  };
}

export function formatWordCount(count) {
  const safe = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
  return safe.toLocaleString('en-US');
}

export function getMilestoneProgress(totalReadWords) {
  const safeWords = Number.isFinite(totalReadWords)
    ? Math.max(0, Math.round(totalReadWords))
    : 0;

  const nextMilestone = WORD_MILESTONES.find((m) => safeWords < m) ?? null;

  if (nextMilestone === null) {
    const topMilestone = WORD_MILESTONES[WORD_MILESTONES.length - 1];
    return {
      totalReadWords: safeWords,
      nextMilestone: topMilestone,
      remaining: 0,
      percent: 100,
      completedAll: true,
    };
  }

  const remaining = Math.max(0, nextMilestone - safeWords);
  const percent = Math.min(100, Math.max(0, (safeWords / nextMilestone) * 100));

  return {
    totalReadWords: safeWords,
    nextMilestone,
    remaining,
    percent,
    completedAll: false,
  };
}

function escapeTokenHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeTokenWord(word) {
  return String(word || '')
    .trim()
    .replace(/’/g, "'")
    .toLowerCase();
}

export function tokenizeEnglishParagraphHtml(text, stockedWordSet = new Set()) {
  const source = String(text ?? '');
  if (!source) return '';

  let html = '';
  let lastIndex = 0;
  let tokenIndex = 0;
  ENGLISH_TOKEN_REGEX.lastIndex = 0;
  let match;

  while ((match = ENGLISH_TOKEN_REGEX.exec(source)) !== null) {
    const start = match.index;
    const surface = match[0];
    if (start > lastIndex) {
      html += escapeTokenHtml(source.slice(lastIndex, start));
    }
    const normalized = normalizeTokenWord(surface);
    const isStocked = stockedWordSet.has(normalized);
    html += `<span class="word-token${isStocked ? ' is-stocked' : ''}" data-word="${escapeTokenHtml(normalized)}" data-char-offset="${start}" data-token-idx="${tokenIndex}">${escapeTokenHtml(surface)}</span>`;
    lastIndex = start + surface.length;
    tokenIndex += 1;
  }

  if (lastIndex < source.length) {
    html += escapeTokenHtml(source.slice(lastIndex));
  }

  return html;
}

export function extractContextSentence(paragraphText, targetWord = '', charOffset = -1) {
  const text = String(paragraphText || '');
  if (!text.trim()) return '';

  const sentenceRegex = /[^.!?]+(?:[.!?]+["”’')\]]*|$)/g;
  const sentences = [];
  let match;
  while ((match = sentenceRegex.exec(text)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (trimmed) {
      sentences.push({
        start: match.index,
        end: match.index + raw.length,
        text: trimmed,
      });
    }
  }

  if (sentences.length === 0) return text.trim();

  if (Number.isInteger(charOffset) && charOffset >= 0) {
    const byOffset = sentences.find(
      (s) => charOffset >= s.start && charOffset < s.end
    );
    if (byOffset) return byOffset.text;
  }

  const normalizedTarget = normalizeTokenWord(targetWord);
  if (normalizedTarget) {
    for (const s of sentences) {
      ENGLISH_TOKEN_REGEX.lastIndex = 0;
      let tok;
      while ((tok = ENGLISH_TOKEN_REGEX.exec(s.text)) !== null) {
        if (normalizeTokenWord(tok[0]) === normalizedTarget) {
          return s.text;
        }
      }
    }
  }

  return sentences[0].text;
}

export function highlightWordInSentenceHtml(sentence, normalizedWord) {
  const source = String(sentence ?? '');
  const target = normalizeTokenWord(normalizedWord);
  if (!source) return '';
  if (!target) return escapeTokenHtml(source);

  let html = '';
  let lastIndex = 0;
  ENGLISH_TOKEN_REGEX.lastIndex = 0;
  let match;

  while ((match = ENGLISH_TOKEN_REGEX.exec(source)) !== null) {
    const start = match.index;
    const surface = match[0];
    if (start > lastIndex) {
      html += escapeTokenHtml(source.slice(lastIndex, start));
    }
    if (normalizeTokenWord(surface) === target) {
      html += `<strong class="stock-context-hit">${escapeTokenHtml(surface)}</strong>`;
    } else {
      html += escapeTokenHtml(surface);
    }
    lastIndex = start + surface.length;
  }

  if (lastIndex < source.length) {
    html += escapeTokenHtml(source.slice(lastIndex));
  }

  return html;
}

export function maskWordInSentenceHtml(sentence, normalizedWord) {
  const source = String(sentence ?? '');
  const target = normalizeTokenWord(normalizedWord);
  if (!source) return '';
  if (!target) return escapeTokenHtml(source);

  let html = '';
  let lastIndex = 0;
  ENGLISH_TOKEN_REGEX.lastIndex = 0;
  let match;

  while ((match = ENGLISH_TOKEN_REGEX.exec(source)) !== null) {
    const start = match.index;
    const surface = match[0];
    if (start > lastIndex) {
      html += escapeTokenHtml(source.slice(lastIndex, start));
    }
    if (normalizeTokenWord(surface) === target) {
      html += `<span class="fc-blank">_____</span>`;
    } else {
      html += escapeTokenHtml(surface);
    }
    lastIndex = start + surface.length;
  }

  if (lastIndex < source.length) {
    html += escapeTokenHtml(source.slice(lastIndex));
  }

  return html;
}
