import { loadBasicDict, lookupWordSync } from './dict.js';

const DB_NAME = 'novel-pwa-reader-db';
const DB_VERSION = 5;
const STORE_WORKS = 'works';
const STORE_PROGRESS = 'progress';
const STORE_DAILY_LOGS = 'dailyLogs';
const STORE_READING_SESSIONS = 'readingSessions';
const STORE_WORD_STOCKS = 'wordStocks';
const STORE_WORD_NOTES = 'wordNotes';

const MIN_VALID_READING_SECONDS = 5;
const MIN_VALID_WPM = 20;
const MAX_VALID_WPM = 500;
const MIN_TTS_MODE_SECONDS = 15;
const MIN_TTS_MODE_RATIO = 0.2;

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
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      reject(new Error('この環境では IndexedDB を利用できません。'));
      return;
    }

    let settled = false;
    let blockedTimer = null;
    const clearBlockedTimer = () => {
      if (blockedTimer !== null) {
        clearTimeout(blockedTimer);
        blockedTimer = null;
      }
    };

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      clearBlockedTimer();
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
      if (!db.objectStoreNames.contains(STORE_READING_SESSIONS)) {
        const sessionStore = db.createObjectStore(STORE_READING_SESSIONS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        sessionStore.createIndex('date', 'date', { unique: false });
        sessionStore.createIndex('workId', 'workId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_WORD_STOCKS)) {
        const stockStore = db.createObjectStore(STORE_WORD_STOCKS, {
          keyPath: 'id',
        });
        stockStore.createIndex('workId', 'workId', { unique: false });
        stockStore.createIndex('chapterKey', 'chapterKey', { unique: false });
        stockStore.createIndex('status', 'status', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_WORD_NOTES)) {
        db.createObjectStore(STORE_WORD_NOTES, { keyPath: 'word' });
      }
    };

    request.onblocked = () => {
      if (settled || blockedTimer !== null) return;
      // Allow a brief grace period for other tabs to close via onversionchange
      blockedTimer = setTimeout(() => {
        blockedTimer = null;
        if (settled) return;
        settled = true;
        dbPromise = null;
        const err = new Error(
          'IndexedDB の更新が別タブまたは旧セッションにブロックされています。他のタブを閉じて再試行してください。'
        );
        err.name = 'IndexedDBBlockedError';
        reject(err);
      }, 2500);
    };

    request.onsuccess = () => {
      clearBlockedTimer();
      const db = request.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // ignore close errors
        }
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      if (settled) {
        try {
          db.close();
        } catch {
          // ignore
        }
        return;
      }
      settled = true;
      resolve(db);
    };

    request.onerror = () => {
      clearBlockedTimer();
      if (settled) return;
      settled = true;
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

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_WORKS, STORE_PROGRESS], 'readwrite');
    const worksStore = tx.objectStore(STORE_WORKS);
    const progressStore = tx.objectStore(STORE_PROGRESS);

    let existingWork = undefined;
    let existingProgress = undefined;
    let completedGets = 0;
    let resultPayload = null;

    const finalizePut = () => {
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

      resultPayload = {
        mode,
        work: workRecord,
        addedCount,
        updatedCount,
        totalChapters: mergedChapters.length,
      };
    };

    const onGetSuccess = () => {
      completedGets += 1;
      if (completedGets === 2) {
        try {
          finalizePut();
        } catch (err) {
          reject(err);
        }
      }
    };

    const workReq = worksStore.get(parsedWork.workId);
    workReq.onsuccess = () => {
      existingWork = workReq.result;
      onGetSuccess();
    };
    workReq.onerror = () => reject(workReq.error);

    const progressReq = progressStore.get(parsedWork.workId);
    progressReq.onsuccess = () => {
      existingProgress = progressReq.result;
      onGetSuccess();
    };
    progressReq.onerror = () => reject(progressReq.error);

    tx.oncomplete = () => resolve(resultPayload);
    tx.onerror = () => reject(tx.error || new Error('IndexedDB 保存に失敗しました'));
    tx.onabort = () => reject(tx.error || new Error('トランザクションが中断されました'));
  });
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

export function determineReadingMode(readingSeconds, ttsSeconds) {
  const safeReading = Math.max(0, Math.round(Number(readingSeconds) || 0));
  const safeTts = Math.max(0, Math.round(Number(ttsSeconds) || 0));
  if (
    safeTts >= MIN_TTS_MODE_SECONDS &&
    safeTts / Math.max(safeReading, 1) >= MIN_TTS_MODE_RATIO
  ) {
    return 'tts';
  }
  return 'silent';
}

function normalizeReadingSession(record) {
  const words = Math.max(0, Math.round(Number(record.words) || 0));
  const readingSeconds = Math.max(0, Math.round(Number(record.readingSeconds) || 0));
  const ttsSeconds = Math.max(0, Math.round(Number(record.ttsSeconds) || 0));
  const jaPeekCount = Math.max(0, Math.round(Number(record.jaPeekCount) || 0));
  const mode = record.mode === 'tts' ? 'tts' : 'silent';
  const wpmValid = Boolean(record.wpmValid);

  return {
    id: record.id,
    date: String(record.date || ''),
    workId: String(record.workId || ''),
    chapterId: String(record.chapterId || ''),
    words,
    readingSeconds,
    ttsSeconds,
    mode,
    jaPeekCount,
    wpmValid,
    completedAt: String(record.completedAt || ''),
  };
}

export async function addReadingSession({
  date,
  workId,
  chapterId,
  words = 0,
  readingSeconds = 0,
  ttsSeconds = 0,
  jaPeekCount = 0,
}) {
  const safeWords = Math.max(0, Math.round(Number(words) || 0));
  const safeReading = Math.max(0, Math.round(Number(readingSeconds) || 0));
  const safeTts = Math.min(
    safeReading,
    Math.max(0, Math.round(Number(ttsSeconds) || 0))
  );
  const safePeeks = Math.max(0, Math.round(Number(jaPeekCount) || 0));
  const wpmCheck = evaluateReadingWpm(safeWords, safeReading);
  const mode = determineReadingMode(safeReading, safeTts);

  const sessionRecord = {
    date,
    workId,
    chapterId,
    words: safeWords,
    readingSeconds: safeReading,
    ttsSeconds: safeTts,
    mode,
    jaPeekCount: safePeeks,
    wpmValid: wpmCheck.isValid,
    completedAt: new Date().toISOString(),
  };

  const db = await openDB();
  const tx = db.transaction([STORE_READING_SESSIONS], 'readwrite');
  const store = tx.objectStore(STORE_READING_SESSIONS);
  const id = await reqToPromise(store.add(sessionRecord));
  await txDone(tx);

  return normalizeReadingSession({ ...sessionRecord, id });
}

export async function removeLatestReadingSessionForToday({
  date,
  workId,
  chapterId,
}) {
  const db = await openDB();
  const tx = db.transaction([STORE_READING_SESSIONS], 'readwrite');
  const store = tx.objectStore(STORE_READING_SESSIONS);

  let daySessions = [];
  if (typeof store.index === 'function') {
    try {
      daySessions = await reqToPromise(store.index('date').getAll(date));
    } catch {
      const all = await reqToPromise(store.getAll());
      daySessions = all.filter((s) => s && s.date === date);
    }
  } else {
    const all = await reqToPromise(store.getAll());
    daySessions = all.filter((s) => s && s.date === date);
  }

  const matches = daySessions
    .filter((s) => s && s.workId === workId && s.chapterId === chapterId)
    .sort((a, b) => {
      const timeCmp = String(b.completedAt || '').localeCompare(
        String(a.completedAt || '')
      );
      if (timeCmp !== 0) return timeCmp;
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });

  if (matches.length === 0) {
    await txDone(tx);
    return null;
  }

  const target = matches[0];
  store.delete(target.id);
  await txDone(tx);
  return normalizeReadingSession(target);
}

export async function getAllReadingSessions() {
  const db = await openDB();
  const tx = db.transaction([STORE_READING_SESSIONS], 'readonly');
  const records = await reqToPromise(
    tx.objectStore(STORE_READING_SESSIONS).getAll()
  );
  return records
    .filter((r) => r && typeof r.date === 'string')
    .map(normalizeReadingSession)
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt));
}

export async function getReadingSessionsByWork(workId) {
  const db = await openDB();
  const tx = db.transaction([STORE_READING_SESSIONS], 'readonly');
  const store = tx.objectStore(STORE_READING_SESSIONS);
  let records = [];
  if (typeof store.index === 'function') {
    try {
      records = await reqToPromise(store.index('workId').getAll(workId));
    } catch {
      const all = await reqToPromise(store.getAll());
      records = all.filter((r) => r && r.workId === workId);
    }
  } else {
    const all = await reqToPromise(store.getAll());
    records = all.filter((r) => r && r.workId === workId);
  }
  return records
    .map(normalizeReadingSession)
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt));
}

export function normalizeStockWord(surface) {
  return String(surface || '')
    .trim()
    .replace(/’/g, "'")
    .toLowerCase();
}

export function buildChapterKey(workId, chapterId) {
  return `${workId}::${chapterId}`;
}

export function buildWordStockId(workId, chapterId, normalizedWord) {
  return `${workId}::${chapterId}::${normalizedWord}`;
}

function normalizeWordStockRecord(record) {
  const workId = String(record.workId || '');
  const chapterId = String(record.chapterId || '');
  const word = normalizeStockWord(record.word || record.surface || '');
  const chapterKey = record.chapterKey || buildChapterKey(workId, chapterId);
  const id = record.id || buildWordStockId(workId, chapterId, word);

  return {
    id,
    workId,
    chapterId,
    chapterKey,
    word,
    surface: String(record.surface || word),
    contextSentence: String(record.contextSentence || ''),
    paragraphIndex: Math.max(0, Math.floor(Number(record.paragraphIndex) || 0)),
    status: record.status === 'checked' ? 'checked' : 'stocked',
    createdAt: String(record.createdAt || ''),
  };
}

function sortChapterWordStocks(list) {
  return [...list].sort((a, b) => {
    const statusOrderA = a.status === 'checked' ? 1 : 0;
    const statusOrderB = b.status === 'checked' ? 1 : 0;
    if (statusOrderA !== statusOrderB) return statusOrderA - statusOrderB;
    if (a.paragraphIndex !== b.paragraphIndex) {
      return a.paragraphIndex - b.paragraphIndex;
    }
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export async function toggleWordStock({
  workId,
  chapterId,
  surface,
  contextSentence = '',
  paragraphIndex = 0,
}) {
  const word = normalizeStockWord(surface);
  if (!workId || !chapterId || !word) {
    return { action: 'noop', stock: null };
  }

  const chapterKey = buildChapterKey(workId, chapterId);
  const id = buildWordStockId(workId, chapterId, word);
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_WORD_STOCKS], 'readwrite');
    const store = tx.objectStore(STORE_WORD_STOCKS);
    let outcome = { action: 'noop', stock: null };

    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const existing = getReq.result;
      if (existing && existing.status !== 'checked') {
        store.delete(id);
        outcome = { action: 'removed', stock: normalizeWordStockRecord(existing) };
      } else {
        const record = normalizeWordStockRecord({
          id,
          workId,
          chapterId,
          chapterKey,
          word,
          surface: String(surface || word).trim(),
          contextSentence: String(contextSentence || '').trim(),
          paragraphIndex,
          status: 'stocked',
          createdAt: new Date().toISOString(),
        });
        store.put(record);
        outcome = { action: 'added', stock: record };
      }
    };
    getReq.onerror = () => reject(getReq.error);

    tx.oncomplete = () => resolve(outcome);
    tx.onerror = () => reject(tx.error || new Error('単語ストックの保存に失敗しました'));
    tx.onabort = () => reject(tx.error || new Error('トランザクションが中断されました'));
  });
}

export async function getChapterWordStocks(workId, chapterId) {
  const chapterKey = buildChapterKey(workId, chapterId);
  const db = await openDB();
  const tx = db.transaction([STORE_WORD_STOCKS], 'readonly');
  const store = tx.objectStore(STORE_WORD_STOCKS);

  let records = [];
  if (typeof store.index === 'function') {
    try {
      records = await reqToPromise(store.index('chapterKey').getAll(chapterKey));
    } catch {
      const all = await reqToPromise(store.getAll());
      records = all.filter((r) => r && r.chapterKey === chapterKey);
    }
  } else {
    const all = await reqToPromise(store.getAll());
    records = all.filter((r) => r && r.chapterKey === chapterKey);
  }

  return sortChapterWordStocks(records.map(normalizeWordStockRecord));
}

export async function updateWordStockStatus(id, status) {
  const nextStatus = status === 'checked' ? 'checked' : 'stocked';
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_WORD_STOCKS], 'readwrite');
    const store = tx.objectStore(STORE_WORD_STOCKS);
    let updated = null;

    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const existing = getReq.result;
      if (!existing) return;
      updated = normalizeWordStockRecord({
        ...existing,
        status: nextStatus,
      });
      store.put(updated);
    };
    getReq.onerror = () => reject(getReq.error);

    tx.oncomplete = () => resolve(updated);
    tx.onerror = () => reject(tx.error || new Error('単語ステータスの更新に失敗しました'));
    tx.onabort = () => reject(tx.error || new Error('トランザクションが中断されました'));
  });
}

export async function deleteWordStock(id) {
  const db = await openDB();
  const tx = db.transaction([STORE_WORD_STOCKS], 'readwrite');
  tx.objectStore(STORE_WORD_STOCKS).delete(id);
  await txDone(tx);
}

export async function getAllWordStocks() {
  const db = await openDB();
  const tx = db.transaction([STORE_WORD_STOCKS], 'readonly');
  const records = await reqToPromise(tx.objectStore(STORE_WORD_STOCKS).getAll());
  return records
    .filter((r) => r && typeof r.id === 'string')
    .map(normalizeWordStockRecord)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function deleteWordStocksByWord(rawWord) {
  const targetWord = normalizeStockWord(rawWord);
  if (!targetWord) return 0;

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_WORD_STOCKS], 'readwrite');
    const store = tx.objectStore(STORE_WORD_STOCKS);
    let deletedCount = 0;

    const getAllReq = store.getAll();
    getAllReq.onsuccess = () => {
      const all = getAllReq.result || [];
      for (const rec of all) {
        if (rec && normalizeStockWord(rec.word || rec.surface) === targetWord) {
          store.delete(rec.id);
          deletedCount += 1;
        }
      }
    };
    getAllReq.onerror = () => reject(getAllReq.error);

    tx.oncomplete = () => resolve(deletedCount);
    tx.onerror = () => reject(tx.error || new Error('単語ストックの削除に失敗しました'));
    tx.onabort = () => reject(tx.error || new Error('トランザクションが中断されました'));
  });
}

function createEmptyWordNote(word) {
  return {
    word,
    meaning: '',
    mastered: false,
    reviewCount: 0,
    lastReviewedAt: null,
    updatedAt: '',
  };
}

function normalizeWordNoteRecord(wordKey, record) {
  const word = normalizeStockWord(wordKey || (record && record.word) || '');
  if (!record) return createEmptyWordNote(word);
  return {
    word,
    meaning: typeof record.meaning === 'string' ? record.meaning : '',
    mastered: Boolean(record.mastered),
    reviewCount: Math.max(0, Math.round(Number(record.reviewCount) || 0)),
    lastReviewedAt:
      typeof record.lastReviewedAt === 'string' && record.lastReviewedAt
        ? record.lastReviewedAt
        : null,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
  };
}

export async function getWordNote(rawWord) {
  const word = normalizeStockWord(rawWord);
  if (!word) return null;
  const db = await openDB();
  const tx = db.transaction([STORE_WORD_NOTES], 'readonly');
  const record = await reqToPromise(tx.objectStore(STORE_WORD_NOTES).get(word));
  return record ? normalizeWordNoteRecord(word, record) : null;
}

export async function getAllWordNotes() {
  const db = await openDB();
  const tx = db.transaction([STORE_WORD_NOTES], 'readonly');
  const records = await reqToPromise(tx.objectStore(STORE_WORD_NOTES).getAll());
  return records
    .filter((r) => r && typeof r.word === 'string')
    .map((r) => normalizeWordNoteRecord(r.word, r));
}

export async function saveWordNote(note) {
  const word = normalizeStockWord(note && note.word);
  if (!word) {
    throw new Error('単語が指定されていません。');
  }

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_WORD_NOTES], 'readwrite');
    const store = tx.objectStore(STORE_WORD_NOTES);
    let saved = null;

    const getReq = store.get(word);
    getReq.onsuccess = () => {
      const existing = normalizeWordNoteRecord(word, getReq.result);
      saved = {
        word,
        meaning:
          note.meaning !== undefined
            ? String(note.meaning ?? '').trim()
            : existing.meaning,
        mastered:
          note.mastered !== undefined ? Boolean(note.mastered) : existing.mastered,
        reviewCount:
          note.reviewCount !== undefined
            ? Math.max(0, Math.round(Number(note.reviewCount) || 0))
            : existing.reviewCount,
        lastReviewedAt:
          note.lastReviewedAt !== undefined
            ? note.lastReviewedAt || null
            : existing.lastReviewedAt,
        updatedAt: new Date().toISOString(),
      };
      store.put(saved);
    };
    getReq.onerror = () => reject(getReq.error);

    tx.oncomplete = () => resolve(saved);
    tx.onerror = () => reject(tx.error || new Error('単語メモの保存に失敗しました'));
    tx.onabort = () => reject(tx.error || new Error('トランザクションが中断されました'));
  });
}

export async function getAggregatedVocabulary() {
  const [db, basicDict] = await Promise.all([openDB(), loadBasicDict()]);
  const tx = db.transaction(
    [STORE_WORKS, STORE_WORD_STOCKS, STORE_WORD_NOTES],
    'readonly'
  );
  const worksStore = tx.objectStore(STORE_WORKS);
  const stocksStore = tx.objectStore(STORE_WORD_STOCKS);
  const notesStore = tx.objectStore(STORE_WORD_NOTES);

  const [works, rawStocks, rawNotes] = await Promise.all([
    reqToPromise(worksStore.getAll()),
    reqToPromise(stocksStore.getAll()),
    reqToPromise(notesStore.getAll()),
  ]);

  const workTitleMap = new Map();
  const chapterMetaMap = new Map();
  const vocabMeaningMap = new Map();

  for (const work of works || []) {
    if (!work || !work.workId) continue;
    workTitleMap.set(work.workId, work.title || work.workId);
    const sortedChapters = sortChaptersById(work.chapters || []);
    sortedChapters.forEach((ch, idx) => {
      if (!ch || !ch.chapterId) return;
      chapterMetaMap.set(buildChapterKey(work.workId, ch.chapterId), {
        chapterTitle: ch.title || ch.chapterId,
        chapterNumber: idx + 1,
      });
      if (Array.isArray(ch.vocab)) {
        for (const v of ch.vocab) {
          if (!v || typeof v.word !== 'string' || typeof v.meaning !== 'string') continue;
          const normKey = normalizeStockWord(v.word);
          const trimmedMeaning = v.meaning.trim();
          if (normKey && trimmedMeaning && !vocabMeaningMap.has(normKey)) {
            vocabMeaningMap.set(normKey, trimmedMeaning);
          }
        }
      }
    });
  }

  const noteMap = new Map();
  for (const n of rawNotes || []) {
    if (n && typeof n.word === 'string') {
      const normalized = normalizeWordNoteRecord(n.word, n);
      noteMap.set(normalized.word, normalized);
    }
  }

  const groups = new Map();
  for (const raw of rawStocks || []) {
    if (!raw || typeof raw.id !== 'string') continue;
    const stock = normalizeWordStockRecord(raw);
    if (!stock.word) continue;
    let bucket = groups.get(stock.word);
    if (!bucket) {
      bucket = [];
      groups.set(stock.word, bucket);
    }
    bucket.push(stock);
  }

  const aggregated = [];
  for (const [word, stocks] of groups.entries()) {
    stocks.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const latest = stocks[0];
    const workIdSet = new Set();
    const occurrences = stocks.map((s) => {
      workIdSet.add(s.workId);
      const chMeta = chapterMetaMap.get(buildChapterKey(s.workId, s.chapterId));
      return {
        id: s.id,
        workId: s.workId,
        workTitle: workTitleMap.get(s.workId) || s.workId,
        chapterId: s.chapterId,
        chapterTitle: chMeta ? chMeta.chapterTitle : s.chapterId,
        chapterNumber: chMeta ? chMeta.chapterNumber : null,
        contextSentence: s.contextSentence,
        paragraphIndex: s.paragraphIndex,
        createdAt: s.createdAt,
      };
    });

    const note = noteMap.get(word) || createEmptyWordNote(word);
    const vocabMeaning = vocabMeaningMap.get(word) || '';
    const dictHit = lookupWordSync(word, basicDict);
    const dictMeaning = dictHit.found ? dictHit.meaning : '';
    const dictLemma = dictHit.found ? dictHit.lemma : word;

    // 3-tier meaning resolution: 1. user manual memo > 2. chapter vocab > 3. offline basic dict
    const autoMeaning = vocabMeaning || dictMeaning || '';
    const autoSource = vocabMeaning ? 'vocab' : dictMeaning ? 'dict' : null;
    const resolvedMeaning = note.meaning || autoMeaning;
    const resolvedSource = note.meaning ? 'user' : autoSource;

    aggregated.push({
      word,
      displayWord: latest.surface || word,
      count: stocks.length,
      latestAt: latest.createdAt || '',
      workIds: [...workIdSet],
      occurrences,
      meaning: note.meaning,
      vocabMeaning,
      dictMeaning,
      dictLemma,
      autoMeaning,
      autoSource,
      resolvedMeaning,
      resolvedSource,
      mastered: note.mastered,
      reviewCount: note.reviewCount,
      lastReviewedAt: note.lastReviewedAt,
    });
  }

  aggregated.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    const timeCmp = b.latestAt.localeCompare(a.latestAt);
    if (timeCmp !== 0) return timeCmp;
    return a.word.localeCompare(b.word);
  });

  return aggregated;
}
