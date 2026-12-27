const WORD_REGEX = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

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
