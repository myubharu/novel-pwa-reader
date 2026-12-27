const DB_NAME = 'novel-pwa-reader-db';
const DB_VERSION = 2;
const STORE_WORKS = 'works';
const STORE_PROGRESS = 'progress';
const STORE_DAILY_LOGS = 'dailyLogs';

const MIN_VALID_READING_SECONDS = 5;
const MIN_VALID_WPM = 20;
const MAX_VALID_WPM = 500;

const chapterCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

let dbPromise = null;

export function sortChaptersById(chapters) {
  return [...chapters].sort((a, b) =>
    chapterCollator.compare(a.chapterId, b.chapterId)
  );
}

function createEmptyProgress(workId) {
  return {
    workId,
    readChapterIds: [],
    lastChapterId: null,
    lastOpenedAt: null,
    chapterPositions: {},
  };
}

function normalizeProgress(workId, record) {
  if (!record) return createEmptyProgress(workId);
  return {
    workId,
    readChapterIds: Array.isArray(record.readChapterIds)
      ? [...new Set(record.readChapterIds)]
      : [],
    lastChapterId: record.lastChapterId || null,
    lastOpenedAt: record.lastOpenedAt || null,
    chapterPositions:
      record.chapterPositions && typeof record.chapterPositions === 'object'
        ? record.chapterPositions
        : {},
  };
}

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_WORKS)) {
        db.createObjectStore(STORE_WORKS, { keyPath: 'workId' });
      }
      if (!db.objectStoreNames.contains(STORE_PROGRESS)) {
        db.createObjectStore(STORE_PROGRESS, { keyPath: 'workId' });
      }
      if (!db.objectStoreNames.contains(STORE_DAILY_LOGS)) {
        db.createObjectStore(STORE_DAILY_LOGS, { keyPath: 'date' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('IndexedDB を開けませんでした'));
    };
  });

  return dbPromise;
}

function reqToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('トランザクションが中断されました'));
  });
}

export async function getAllWorksWithProgress() {
  const db = await openDB();
  const tx = db.transaction([STORE_WORKS, STORE_PROGRESS], 'readonly');
  const worksStore = tx.objectStore(STORE_WORKS);
  const progressStore = tx.objectStore(STORE_PROGRESS);

  const [works, progressList] = await Promise.all([
    reqToPromise(worksStore.getAll()),
    reqToPromise(progressStore.getAll()),
  ]);

  const progressMap = new Map(progressList.map((p) => [p.workId, p]));

  const items = works.map((work) => ({
    work: {
      ...work,
      chapters: sortChaptersById(work.chapters || []),
    },
    progress: normalizeProgress(work.workId, progressMap.get(work.workId)),
  }));

  items.sort((a, b) => {
    const timeA = a.progress.lastOpenedAt || a.work.importedAt || '';
    const timeB = b.progress.lastOpenedAt || b.work.importedAt || '';
    return timeB.localeCompare(timeA);
  });

  return items;
}

export async function getWork(workId) {
  const db = await openDB();
  const tx = db.transaction([STORE_WORKS], 'readonly');
  const work = await reqToPromise(tx.objectStore(STORE_WORKS).get(workId));
  if (!work) return null;
  return {
    ...work,
    chapters: sortChaptersById(work.chapters || []),
  };
}

export async function getProgress(workId) {
  const db = await openDB();
  const tx = db.transaction([STORE_PROGRESS], 'readonly');
  const record = await reqToPromise(tx.objectStore(STORE_PROGRESS).get(workId));
  return normalizeProgress(workId, record);
}

export async function importWork(parsedWork) {
  const db = await openDB();
  const tx = db.transaction([STORE_WORKS, STORE_PROGRESS], 'readwrite');
  const worksStore = tx.objectStore(STORE_WORKS);
  const progressStore = tx.objectStore(STORE_PROGRESS);

  const existingWork = await reqToPromise(worksStore.get(parsedWork.workId));
  const existingProgress = await reqToPromise(progressStore.get(parsedWork.workId));
  const nowIso = new Date().toISOString();

  let addedCount = 0;
  let updatedCount = 0;
  let mergedChapters = [];
  let mode = 'created';

  if (existingWork) {
    mode = 'merged';
    const chapterMap = new Map();
    for (const ch of existingWork.chapters || []) {
      chapterMap.set(ch.chapterId, ch);
    }

    for (const incoming of parsedWork.chapters) {
      if (chapterMap.has(incoming.chapterId)) {
        updatedCount += 1;
      } else {
        addedCount += 1;
      }
      chapterMap.set(incoming.chapterId, incoming);
    }

    mergedChapters = sortChaptersById([...chapterMap.values()]);
  } else {
    mergedChapters = sortChaptersById(parsedWork.chapters);
    addedCount = mergedChapters.length;
  }

  const workRecord = {
    workId: parsedWork.workId,
    title: parsedWork.title,
    level: parsedWork.level,
    updatedAt: parsedWork.updatedAt,
    importedAt: nowIso,
    chapters: mergedChapters,
  };

  worksStore.put(workRecord);

  // Preserve existing bookmark & reading history on re-import
  if (!existingProgress) {
    progressStore.put(createEmptyProgress(parsedWork.workId));
  }

  await txDone(tx);

  return {
    mode,
    work: workRecord,
    addedCount,
    updatedCount,
    totalChapters: mergedChapters.length,
  };
}

export async function deleteWork(workId) {
  const db = await openDB();
  const tx = db.transaction([STORE_WORKS, STORE_PROGRESS], 'readwrite');
  tx.objectStore(STORE_WORKS).delete(workId);
  tx.objectStore(STORE_PROGRESS).delete(workId);
  await txDone(tx);
}

export async function markChapterOpened(workId, chapterId) {
  const db = await openDB();
  const tx = db.transaction([STORE_PROGRESS], 'readwrite');
  const store = tx.objectStore(STORE_PROGRESS);
  const existing = await reqToPromise(store.get(workId));
  const progress = normalizeProgress(workId, existing);

  progress.lastChapterId = chapterId;
  progress.lastOpenedAt = new Date().toISOString();

  store.put(progress);
  await txDone(tx);
  return progress;
}

export async function setChapterRead(workId, chapterId, isRead) {
  const db = await openDB();
  const tx = db.transaction([STORE_PROGRESS], 'readwrite');
  const store = tx.objectStore(STORE_PROGRESS);
  const existing = await reqToPromise(store.get(workId));
  const progress = normalizeProgress(workId, existing);

  const readSet = new Set(progress.readChapterIds);
  if (isRead) {
    readSet.add(chapterId);
  } else {
    readSet.delete(chapterId);
  }
  progress.readChapterIds = [...readSet];

  store.put(progress);
  await txDone(tx);
  return progress;
}

export async function saveReadingPosition(workId, chapterId, paragraphIndex, scrollY) {
  const db = await openDB();
  const tx = db.transaction([STORE_PROGRESS], 'readwrite');
  const store = tx.objectStore(STORE_PROGRESS);
  const existing = await reqToPromise(store.get(workId));
  const progress = normalizeProgress(workId, existing);

  const nowIso = new Date().toISOString();
  progress.lastOpenedAt = nowIso;
  progress.chapterPositions[chapterId] = {
    paragraphIndex: Math.max(0, Math.floor(paragraphIndex || 0)),
    scrollY: Math.max(0, Math.round(scrollY || 0)),
    updatedAt: nowIso,
  };

  store.put(progress);
  await txDone(tx);
  return progress;
}

function createEmptyDailyLog(date) {
  return {
    date,
    words: 0,
    chapters: 0,
    readingSeconds: 0,
    jaPeekCount: 0,
    validWpmWords: 0,
    validWpmSeconds: 0,
  };
}

function normalizeDailyLog(date, record) {
  if (!record) return createEmptyDailyLog(date);
  const words = Math.max(0, Math.round(Number(record.words) || 0));
  const chapters = Math.max(0, Math.round(Number(record.chapters) || 0));
  const readingSeconds = Math.max(0, Math.round(Number(record.readingSeconds) || 0));
  const jaPeekCount = Math.max(0, Math.round(Number(record.jaPeekCount) || 0));
  const validWpmWords =
    typeof record.validWpmWords === 'number'
      ? Math.max(0, Math.round(record.validWpmWords))
      : readingSeconds > 0
        ? words
        : 0;
  const validWpmSeconds =
    typeof record.validWpmSeconds === 'number'
      ? Math.max(0, Math.round(record.validWpmSeconds))
      : readingSeconds;

  return {
    date,
    words,
    chapters,
    readingSeconds,
    jaPeekCount,
    validWpmWords,
    validWpmSeconds,
  };
}

export function evaluateReadingWpm(words, readingSeconds) {
  const safeWords = Math.max(0, Math.round(Number(words) || 0));
  const safeSeconds = Math.max(0, Math.round(Number(readingSeconds) || 0));
  if (safeWords <= 0 || safeSeconds < MIN_VALID_READING_SECONDS) {
    return { isValid: false, wpm: null };
  }
  const wpm = safeWords / (safeSeconds / 60);
  if (wpm < MIN_VALID_WPM || wpm > MAX_VALID_WPM) {
    return { isValid: false, wpm: null };
  }
  return { isValid: true, wpm: Math.round(wpm) };
}

export async function getAllDailyLogs() {
  const db = await openDB();
  const tx = db.transaction([STORE_DAILY_LOGS], 'readonly');
  const records = await reqToPromise(tx.objectStore(STORE_DAILY_LOGS).getAll());
  return records
    .filter((r) => r && typeof r.date === 'string')
    .map((r) => normalizeDailyLog(r.date, r))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function recordChapterReadLog({
  date,
  words = 0,
  readingSeconds = 0,
  jaPeekCount = 0,
}) {
  const safeWords = Math.max(0, Math.round(Number(words) || 0));
  const safeSeconds = Math.max(0, Math.round(Number(readingSeconds) || 0));
  const safePeeks = Math.max(0, Math.round(Number(jaPeekCount) || 0));
  const wpmCheck = evaluateReadingWpm(safeWords, safeSeconds);

  const db = await openDB();
  const tx = db.transaction([STORE_DAILY_LOGS], 'readwrite');
  const store = tx.objectStore(STORE_DAILY_LOGS);
  const existing = await reqToPromise(store.get(date));
  const log = normalizeDailyLog(date, existing);

  log.words += safeWords;
  log.chapters += 1;
  log.jaPeekCount += safePeeks;
  if (wpmCheck.isValid) {
    log.readingSeconds += safeSeconds;
    log.validWpmWords += safeWords;
    log.validWpmSeconds += safeSeconds;
  }

  store.put(log);
  await txDone(tx);

  return {
    log,
    isValidWpm: wpmCheck.isValid,
    wpm: wpmCheck.wpm,
  };
}

export async function revertChapterReadLog({
  date,
  words = 0,
  readingSeconds = 0,
  jaPeekCount = 0,
  wasValidWpm = false,
}) {
  const safeWords = Math.max(0, Math.round(Number(words) || 0));
  const safeSeconds = Math.max(0, Math.round(Number(readingSeconds) || 0));
  const safePeeks = Math.max(0, Math.round(Number(jaPeekCount) || 0));

  const db = await openDB();
  const tx = db.transaction([STORE_DAILY_LOGS], 'readwrite');
  const store = tx.objectStore(STORE_DAILY_LOGS);
  const existing = await reqToPromise(store.get(date));
  if (!existing) {
    await txDone(tx);
    return null;
  }

  const log = normalizeDailyLog(date, existing);
  log.words = Math.max(0, log.words - safeWords);
  log.chapters = Math.max(0, log.chapters - 1);
  log.jaPeekCount = Math.max(0, log.jaPeekCount - safePeeks);

  if (wasValidWpm) {
    log.readingSeconds = Math.max(0, log.readingSeconds - safeSeconds);
    log.validWpmWords = Math.max(0, log.validWpmWords - safeWords);
    log.validWpmSeconds = Math.max(0, log.validWpmSeconds - safeSeconds);
  }

  if (log.validWpmWords > log.words) {
    log.validWpmWords = log.words;
  }
  if (log.validWpmWords === 0 || log.chapters === 0) {
    log.validWpmWords = 0;
    log.validWpmSeconds = 0;
    log.readingSeconds = 0;
  }
  if (log.chapters === 0) {
    log.jaPeekCount = 0;
  }

  store.put(log);
  await txDone(tx);
  return log;
}
