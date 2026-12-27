const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];

export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftLocalDate(baseDate, deltaDays) {
  const d = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() + deltaDays
  );
  return d;
}

export function calculateStreak(dailyLogs, todayDate = new Date()) {
  const activeDates = new Set();
  for (const log of dailyLogs || []) {
    if (log && typeof log.date === 'string' && (Number(log.words) || 0) > 0) {
      activeDates.add(log.date);
    }
  }

  const todayKey = getLocalDateKey(todayDate);
  const yesterdayDate = shiftLocalDate(todayDate, -1);
  const yesterdayKey = getLocalDateKey(yesterdayDate);

  let cursorDate = null;
  if (activeDates.has(todayKey)) {
    cursorDate = new Date(
      todayDate.getFullYear(),
      todayDate.getMonth(),
      todayDate.getDate()
    );
  } else if (activeDates.has(yesterdayKey)) {
    cursorDate = yesterdayDate;
  } else {
    return 0;
  }

  let streak = 0;
  while (activeDates.has(getLocalDateKey(cursorDate))) {
    streak += 1;
    cursorDate = shiftLocalDate(cursorDate, -1);
  }

  return streak;
}

export function getLast7DaysSeries(dailyLogs, todayDate = new Date()) {
  const logMap = new Map();
  for (const log of dailyLogs || []) {
    if (log && typeof log.date === 'string') {
      logMap.set(log.date, log);
    }
  }

  const series = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const d = shiftLocalDate(todayDate, offset);
    const key = getLocalDateKey(d);
    const record = logMap.get(key);
    const words = record ? Math.max(0, Math.round(Number(record.words) || 0)) : 0;
    const chapters = record ? Math.max(0, Math.round(Number(record.chapters) || 0)) : 0;
    const readingSeconds = record
      ? Math.max(0, Math.round(Number(record.readingSeconds) || 0))
      : 0;
    const jaPeekCount = record
      ? Math.max(0, Math.round(Number(record.jaPeekCount) || 0))
      : 0;
    const validWpmWords =
      record && typeof record.validWpmWords === 'number'
        ? Math.max(0, Math.round(record.validWpmWords))
        : readingSeconds > 0
          ? words
          : 0;
    const validWpmSeconds =
      record && typeof record.validWpmSeconds === 'number'
        ? Math.max(0, Math.round(record.validWpmSeconds))
        : readingSeconds;

    series.push({
      date: key,
      shortDate: `${d.getMonth() + 1}/${d.getDate()}`,
      weekday: WEEKDAYS_JA[d.getDay()],
      isToday: offset === 0,
      words,
      chapters,
      readingSeconds,
      jaPeekCount,
      validWpmWords,
      validWpmSeconds,
    });
  }

  return series;
}

export function computeDashboardStats(
  dailyLogs,
  dailyGoalWords = 1000,
  todayDate = new Date()
) {
  const safeGoal = Math.max(100, Math.round(Number(dailyGoalWords) || 1000));
  const streak = calculateStreak(dailyLogs, todayDate);
  const days = getLast7DaysSeries(dailyLogs, todayDate);
  const today = days[days.length - 1];
  const todayWords = today ? today.words : 0;
  const goalPercent = Math.min(100, Math.max(0, (todayWords / safeGoal) * 100));
  const goalAchieved = todayWords >= safeGoal;
  const remainingToday = Math.max(0, safeGoal - todayWords);

  let sumValidWpmWords = 0;
  let sumValidWpmSeconds = 0;
  let sumChapters = 0;
  let sumPeeks = 0;

  for (const day of days) {
    sumValidWpmWords += day.validWpmWords;
    sumValidWpmSeconds += day.validWpmSeconds;
    sumChapters += day.chapters;
    sumPeeks += day.jaPeekCount;
  }

  const avgWpm =
    sumValidWpmWords > 0 && sumValidWpmSeconds > 0
      ? Math.round(sumValidWpmWords / (sumValidWpmSeconds / 60))
      : null;

  const avgJaPeeksPerChapter =
    sumChapters > 0 ? Number((sumPeeks / sumChapters).toFixed(1)) : null;

  const maxDayWords = days.reduce((max, d) => Math.max(max, d.words), 0);
  const chartMax = Math.max(safeGoal * 1.18, maxDayWords * 1.15, 100);

  return {
    streak,
    todayWords,
    dailyGoalWords: safeGoal,
    goalPercent,
    goalAchieved,
    remainingToday,
    days,
    avgWpm,
    avgJaPeeksPerChapter,
    chartMax,
  };
}

export function formatCompactWords(words) {
  const n = Math.max(0, Math.round(Number(words) || 0));
  if (n >= 10000) {
    return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return n.toLocaleString('en-US');
}

export function computeSessionMetrics(
  sessions,
  { workId = 'all', range = '7d', todayDate = new Date() } = {}
) {
  const list = Array.isArray(sessions) ? sessions : [];
  const todayKey = getLocalDateKey(todayDate);
  const start7dKey = getLocalDateKey(shiftLocalDate(todayDate, -6));

  const workFiltered =
    workId && workId !== 'all'
      ? list.filter((s) => s && s.workId === workId)
      : list;

  const rangeFiltered =
    range === 'all'
      ? workFiltered
      : workFiltered.filter(
          (s) => s && typeof s.date === 'string' && s.date >= start7dKey && s.date <= todayKey
        );

  let silentWords = 0;
  let silentSeconds = 0;
  let ttsWords = 0;
  let ttsSeconds = 0;
  let totalPeeks = 0;

  for (const s of rangeFiltered) {
    totalPeeks += Math.max(0, Math.round(Number(s.jaPeekCount) || 0));
    if (s.wpmValid && s.readingSeconds > 0 && s.words > 0) {
      if (s.mode === 'tts') {
        ttsWords += s.words;
        ttsSeconds += s.readingSeconds;
      } else {
        silentWords += s.words;
        silentSeconds += s.readingSeconds;
      }
    }
  }

  const silentWpm =
    silentWords > 0 && silentSeconds > 0
      ? Math.round(silentWords / (silentSeconds / 60))
      : null;

  const ttsWpm =
    ttsWords > 0 && ttsSeconds > 0
      ? Math.round(ttsWords / (ttsSeconds / 60))
      : null;

  const avgJaPeeksPerChapter =
    rangeFiltered.length > 0
      ? Number((totalPeeks / rangeFiltered.length).toFixed(1))
      : null;

  return {
    workId,
    range,
    sessionCount: rangeFiltered.length,
    allTimeSessionCount: workFiltered.length,
    silentWpm,
    ttsWpm,
    avgJaPeeksPerChapter,
  };
}

export function computeWorkModeWpmMap(sessions) {
  const accum = new Map();
  for (const s of sessions || []) {
    if (!s || !s.workId || !s.wpmValid || s.readingSeconds <= 0 || s.words <= 0) {
      continue;
    }
    let entry = accum.get(s.workId);
    if (!entry) {
      entry = { silentWords: 0, silentSeconds: 0, ttsWords: 0, ttsSeconds: 0 };
      accum.set(s.workId, entry);
    }
    if (s.mode === 'tts') {
      entry.ttsWords += s.words;
      entry.ttsSeconds += s.readingSeconds;
    } else {
      entry.silentWords += s.words;
      entry.silentSeconds += s.readingSeconds;
    }
  }

  const result = new Map();
  for (const [workId, entry] of accum.entries()) {
    result.set(workId, {
      silentWpm:
        entry.silentWords > 0 && entry.silentSeconds > 0
          ? Math.round(entry.silentWords / (entry.silentSeconds / 60))
          : null,
      ttsWpm:
        entry.ttsWords > 0 && entry.ttsSeconds > 0
          ? Math.round(entry.ttsWords / (entry.ttsSeconds / 60))
          : null,
    });
  }
  return result;
}
