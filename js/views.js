import {
  getAllWorksWithProgress,
  getWork,
  getProgress,
  importWork,
  deleteWork,
  markChapterOpened,
  setChapterRead,
  saveReadingPosition,
  getAllDailyLogs,
  recordChapterReadLog,
  revertChapterReadLog,
  addReadingSession,
  removeLatestReadingSessionForToday,
  getAllReadingSessions,
  getReadingSessionsByWork,
  toggleWordStock,
  getChapterWordStocks,
  updateWordStockStatus,
  deleteWordStock,
  getAllWordNotes,
  getAggregatedVocabulary,
  normalizeStockWord,
} from './db.js';
import { readJsonFile, parseAndValidateWorkJson } from './importer.js';
import { TtsController, speakSingleWord } from './tts.js';
import { loadBasicDict, lookupWord, lookupWordSync } from './dict.js';
import { VALID_RATES } from './settings.js';
import {
  countChapterWords,
  countWorkWords,
  formatWordCount,
  getMilestoneProgress,
  tokenizeEnglishParagraphHtml,
  extractContextSentence,
  highlightWordInSentenceHtml,
} from './wordCount.js';
import {
  getLocalDateKey,
  computeDashboardStats,
  formatCompactWords,
  computeSessionMetrics,
  computeWorkModeWpmMap,
} from './dashboard.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateTime(isoString) {
  if (!isoString) return '未閲覧';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '未閲覧';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}/${m}/${d} ${hh}:${mm}`;
}

const ICONS = {
  back: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`,
  upload: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  circle: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/></svg>`,
  play: `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><polygon points="7,5 20,12 7,19"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>`,
  prev: `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="5" y="6" width="2.5" height="12" rx="1"/><polygon points="18,6 9,12 18,18"/></svg>`,
  next: `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="16.5" y="6" width="2.5" height="12" rx="1"/><polygon points="6,6 15,12 6,18"/></svg>`,
  stop: `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`,
  chevronRight: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`,
  chevronDown: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
  book: `<svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/></svg>`,
  flame: `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M13.5 2.3c.4 2.5-1.1 4.2-2.2 5.4-1.3 1.4-2.5 2.7-2.5 4.8 0 1.4.8 2.6 2 3.2-.4-.8-.3-1.9.4-2.8.4-.5.9-.9 1.3-1.4.2 1.2 1.1 2 1.8 2.8.8.9 1.2 1.8 1.2 2.9 0 1.3-.6 2.4-1.6 3.1 2.9-.7 5.1-3.3 5.1-6.5 0-3.1-1.9-5.5-3.4-7.4-.9-1.2-1.8-2.4-2.1-4.1zM12 21.5c-3.9 0-7-3-7-6.9 0-2.8 1.5-5.1 3.2-7 .4-.5 1.1-.1 1 .5-.3 1.5.2 2.7 1.1 3.6-.1-2.2 1.1-3.8 2.4-5.2 1.1-1.2 2-2.3 1.8-4.1 0-.4.4-.6.8-.4 2.4 1.6 4.7 4.7 4.7 9.6 0 5.5-3.6 9.9-8 9.9z"/></svg>`,
  trophy: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  volume: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
};

function buildModeWpmBadgesHtml(wpmStats) {
  if (!wpmStats) return '';
  const parts = [];
  if (wpmStats.silentWpm !== null) {
    parts.push(`<span class="wpm-pill">黙読 ${formatWordCount(wpmStats.silentWpm)} WPM</span>`);
  }
  if (wpmStats.ttsWpm !== null) {
    parts.push(`<span class="wpm-pill is-tts">TTS ${formatWordCount(wpmStats.ttsWpm)} WPM</span>`);
  }
  if (parts.length === 0) return '';
  return `<div class="wpm-pill-row">${parts.join('')}</div>`;
}

/* =========================================================
 * 1. Library View (Dashboard + Work List)
 * ========================================================= */
function buildMetricsBlockHtml(readingSessions, works, filterWorkId, filterRange) {
  const metrics = computeSessionMetrics(readingSessions, {
    workId: filterWorkId,
    range: filterRange,
  });

  const workOptionsHtml = [
    `<option value="all" ${filterWorkId === 'all' ? 'selected' : ''}>全作品</option>`,
    ...works.map(
      (w) =>
        `<option value="${escapeHtml(w.workId)}" ${filterWorkId === w.workId ? 'selected' : ''}>${escapeHtml(w.title)}</option>`
    ),
  ].join('');

  const fallbackHintHtml =
    filterRange === '7d' && metrics.sessionCount === 0 && metrics.allTimeSessionCount > 0
      ? `
        <button type="button" class="metrics-fallback-link" id="switch-to-all-range-btn">
          直近7日間の記録はありません（全期間に ${metrics.allTimeSessionCount} 話の記録あり → 表示）
        </button>
      `
      : '';

  return `
    <div class="metrics-panel" id="dashboard-metrics-panel">
      <div class="metrics-toolbar">
        <select id="dashboard-work-filter" class="metrics-work-select" aria-label="指標の対象作品">
          ${workOptionsHtml}
        </select>
        <div class="metrics-range-tabs" role="tablist" aria-label="集計期間">
          <button
            type="button"
            class="range-tab-btn ${filterRange === '7d' ? 'is-active' : ''}"
            data-metrics-range="7d"
            role="tab"
            aria-selected="${filterRange === '7d' ? 'true' : 'false'}"
          >直近7日</button>
          <button
            type="button"
            class="range-tab-btn ${filterRange === 'all' ? 'is-active' : ''}"
            data-metrics-range="all"
            role="tab"
            aria-selected="${filterRange === 'all' ? 'true' : 'false'}"
          >全期間</button>
        </div>
      </div>

      <div class="dashboard-metrics-grid-3">
        <div class="metric-mini-card">
          <span class="metric-mini-label">黙読 WPM</span>
          <strong class="metric-mini-value">
            ${metrics.silentWpm !== null ? `${formatWordCount(metrics.silentWpm)} <span class="metric-mini-unit">WPM</span>` : `-- <span class="metric-mini-unit">WPM</span>`}
          </strong>
        </div>
        <div class="metric-mini-card">
          <span class="metric-mini-label">TTS WPM</span>
          <strong class="metric-mini-value">
            ${metrics.ttsWpm !== null ? `${formatWordCount(metrics.ttsWpm)} <span class="metric-mini-unit">WPM</span>` : `-- <span class="metric-mini-unit">WPM</span>`}
          </strong>
        </div>
        <div class="metric-mini-card">
          <span class="metric-mini-label">訳チラ見</span>
          <strong class="metric-mini-value">
            ${metrics.avgJaPeeksPerChapter !== null ? `${metrics.avgJaPeeksPerChapter} <span class="metric-mini-unit">回/話</span>` : `-- <span class="metric-mini-unit">回/話</span>`}
          </strong>
        </div>
      </div>
      ${fallbackHintHtml}
    </div>
  `;
}

function buildDashboardHtml(dailyLogs, dailyGoalWords, readingSessions, works, filterWorkId, filterRange) {
  const stats = computeDashboardStats(dailyLogs, dailyGoalWords);
  const goalLineBottom = Math.min(96, Math.max(4, (stats.dailyGoalWords / stats.chartMax) * 100));
  const goalPercentLabel = `${Math.round(stats.goalPercent)}%`;
  const todayDay = stats.days[stats.days.length - 1];

  const barsHtml = stats.days
    .map((day, idx) => {
      const heightPct = day.words > 0
        ? Math.max(4, Math.min(100, (day.words / stats.chartMax) * 100))
        : 0;
      const reachedGoal = day.words >= stats.dailyGoalWords;
      return `
        <button
          type="button"
          class="chart-col ${day.isToday ? 'is-today is-selected' : ''} ${reachedGoal ? 'is-goal-hit' : ''}"
          data-chart-day-idx="${idx}"
          aria-label="${escapeHtml(day.shortDate)}（${escapeHtml(day.weekday)}）: ${formatWordCount(day.words)} words"
        >
          <span class="chart-bar-value">${formatCompactWords(day.words)}</span>
          <span class="chart-bar-slot">
            <span class="chart-bar-fill ${day.words === 0 ? 'is-zero' : ''}" style="height: ${heightPct.toFixed(1)}%"></span>
          </span>
          <span class="chart-day-label">${escapeHtml(day.shortDate)}</span>
          <span class="chart-weekday-label">${escapeHtml(day.weekday)}</span>
        </button>
      `;
    })
    .join('');

  return {
    stats,
    html: `
      <section class="dashboard-section" id="dashboard-section" aria-label="英語多読ダッシュボード">
        <!-- Streak & Daily Goal -->
        <div class="dashboard-card">
          <div class="dashboard-card-top">
            <div class="dashboard-title-row">
              <span class="dashboard-card-label">今日の目標</span>
              <span class="streak-badge ${stats.streak > 0 ? 'is-active' : ''}">
                ${ICONS.flame}
                <span>連続 ${stats.streak} 日</span>
              </span>
            </div>
            ${
              stats.goalAchieved
                ? `<span class="goal-achieved-badge">${ICONS.trophy}<span>目標達成！</span></span>`
                : `<span class="goal-remaining-text">あと ${formatWordCount(stats.remainingToday)} words</span>`
            }
          </div>
          <div class="daily-goal-numbers">
            <span class="daily-goal-ratio">
              <strong>${formatWordCount(stats.todayWords)}</strong> / ${formatWordCount(stats.dailyGoalWords)} words
            </span>
            <span class="daily-goal-pct ${stats.goalAchieved ? 'is-achieved' : ''}">${goalPercentLabel}</span>
          </div>
          <div class="progress-track progress-track-lg" aria-hidden="true">
            <div class="progress-fill ${stats.goalAchieved ? 'is-achieved' : ''}" style="width: ${stats.goalPercent.toFixed(1)}%"></div>
          </div>
        </div>

        <!-- Last 7 Days Bar Chart -->
        <div class="dashboard-card">
          <div class="dashboard-card-top">
            <span class="dashboard-card-label">最近7日間の読了語数</span>
            <span class="chart-selected-readout" id="chart-selected-readout">
              ${escapeHtml(todayDay.shortDate)}(${escapeHtml(todayDay.weekday)})：${formatWordCount(todayDay.words)} words
            </span>
          </div>
          <div class="weekly-chart" role="group" aria-label="直近7日間の日別読了語数グラフ">
            <div class="chart-plot-overlay" aria-hidden="true">
              <div class="chart-goal-line" style="bottom: ${goalLineBottom.toFixed(1)}%">
                <span class="chart-goal-tag">目標 ${formatCompactWords(stats.dailyGoalWords)}</span>
              </div>
            </div>
            <div class="chart-columns">
              ${barsHtml}
            </div>
          </div>
        </div>

        <!-- Work-filtered Mode WPM & Peek Metrics -->
        <div id="metrics-panel-host">
          ${buildMetricsBlockHtml(readingSessions, works, filterWorkId, filterRange)}
        </div>
      </section>
    `,
  };
}

export async function renderLibraryView(container, ctx) {
  const [items, dailyLogs, readingSessions, aggregatedVocab] = await Promise.all([
    getAllWorksWithProgress(),
    getAllDailyLogs(),
    getAllReadingSessions(),
    getAggregatedVocabulary(),
  ]);
  const unmasteredVocabCount = aggregatedVocab.filter((v) => !v.mastered).length;

  const itemsWithWords = items.map(({ work, progress }) => ({
    work,
    progress,
    wordStats: countWorkWords(work, progress.readChapterIds),
  }));
  const worksOnly = itemsWithWords.map((i) => i.work);
  const workWpmMap = computeWorkModeWpmMap(readingSessions);

  let selectedWorkFilter = 'all';
  let selectedRange = '7d';

  const cumulativeReadWords = itemsWithWords.reduce(
    (sum, item) => sum + item.wordStats.readWords,
    0
  );
  const milestone = getMilestoneProgress(cumulativeReadWords);
  const milestonePercentLabel = milestone.completedAll
    ? '100%'
    : milestone.percent > 0 && milestone.percent < 0.1
      ? '<0.1%'
      : `${milestone.percent.toFixed(1).replace(/\.0$/, '')}%`;

  const wordSummaryHtml = `
    <section class="word-summary-card" aria-label="累計読了語数">
      <div class="word-summary-header">
        <span class="word-summary-label">累計読了語数</span>
        <span class="milestone-badge">
          ${
            milestone.completedAll
              ? `${formatWordCount(milestone.nextMilestone)}語 達成！`
              : `目標 ${formatWordCount(milestone.nextMilestone)}語`
          }
        </span>
      </div>
      <div class="word-summary-count-row">
        <strong class="word-summary-number">${formatWordCount(cumulativeReadWords)}</strong>
        <span class="word-summary-unit">words</span>
      </div>
      <div class="progress-track progress-track-lg" aria-hidden="true">
        <div class="progress-fill" style="width: ${milestone.percent.toFixed(2)}%"></div>
      </div>
      <div class="word-summary-footer">
        <span>
          ${
            milestone.completedAll
              ? `1,000,000語のマイルストーンを達成しました！`
              : `次の目標まであと ${formatWordCount(milestone.remaining)}語`
          }
        </span>
        <span class="word-summary-percent">${milestonePercentLabel}</span>
      </div>
    </section>
  `;

  let dashboardData = buildDashboardHtml(
    dailyLogs,
    ctx.getSettings().dailyGoalWords,
    readingSessions,
    worksOnly,
    selectedWorkFilter,
    selectedRange
  );

  const worksHtml =
    itemsWithWords.length === 0
      ? `
        <div class="empty-state">
          <div class="empty-icon">${ICONS.book}</div>
          <h2 class="empty-title">作品がまだ登録されていません</h2>
          <p class="empty-desc">
            作品データ（.json）をインポートすると、この端末内に保存されオフラインでも閲覧できます。
          </p>
          <button type="button" class="btn btn-primary empty-import-btn" id="empty-import-btn">
            ${ICONS.upload}
            <span>作品を読み込む</span>
          </button>
        </div>
      `
      : `
        <h2 class="section-heading">作品一覧</h2>
        <div class="work-list">
          ${itemsWithWords
            .map(({ work, progress, wordStats }) => {
              const total = work.chapters.length;
              const chapterIdSet = new Set(work.chapters.map((c) => c.chapterId));
              const readCount = progress.readChapterIds.filter((id) =>
                chapterIdSet.has(id)
              ).length;
              const percent = total > 0 ? Math.round((readCount / total) * 100) : 0;
              const modeWpmHtml = buildModeWpmBadgesHtml(workWpmMap.get(work.workId));

              return `
                <article class="work-card">
                  <button
                    type="button"
                    class="work-card-main"
                    data-open-work="${escapeHtml(work.workId)}"
                  >
                    <div class="work-card-top">
                      <h2 class="work-card-title">${escapeHtml(work.title)}</h2>
                      ${
                        work.level
                          ? `<span class="level-badge">${escapeHtml(work.level)}</span>`
                          : ''
                      }
                    </div>
                    <div class="work-meta-row">
                      <span>全 ${total} 話（既読 ${readCount} 話）</span>
                      <span class="work-word-meta">${formatWordCount(wordStats.readWords)} / ${formatWordCount(wordStats.totalWords)} words</span>
                      <span>最終閲覧: ${escapeHtml(formatDateTime(progress.lastOpenedAt))}</span>
                    </div>
                    ${modeWpmHtml}
                    <div class="progress-track" aria-hidden="true">
                      <div class="progress-fill" style="width: ${percent}%"></div>
                    </div>
                  </button>
                </article>
              `;
            })
            .join('')}
        </div>
      `;

  container.innerHTML = `
    <header class="top-header">
      <h1 class="header-title">英語多読リーダー</h1>
      <div class="header-actions">
        <button type="button" class="header-manage-btn" id="open-vocab-btn" aria-label="マイ単語帳">
          <span>単語帳</span>
          ${
            unmasteredVocabCount > 0
              ? `<span class="header-count-badge">${unmasteredVocabCount}</span>`
              : ''
          }
        </button>
        <button type="button" class="header-manage-btn" id="open-import-btn" aria-label="作品管理・インポート">
          ${ICONS.plus}
          <span>管理</span>
        </button>
        <button type="button" class="icon-btn" id="open-settings-btn" aria-label="表示設定">Aa</button>
      </div>
    </header>

    <main class="page-content">
      ${wordSummaryHtml}

      <div id="dashboard-host">${dashboardData.html}</div>

      <section aria-label="登録済み作品一覧">
        ${worksHtml}
      </section>
    </main>
  `;

  function bindChartInteractions(stats) {
    const readoutEl = container.querySelector('#chart-selected-readout');
    const cols = Array.from(container.querySelectorAll('[data-chart-day-idx]'));
    cols.forEach((col) => {
      col.addEventListener('click', () => {
        const idx = Number(col.getAttribute('data-chart-day-idx'));
        const day = stats.days[idx];
        if (!day) return;
        cols.forEach((c) => c.classList.toggle('is-selected', c === col));
        if (readoutEl) {
          readoutEl.textContent = `${day.shortDate}(${day.weekday})：${formatWordCount(day.words)} words`;
        }
      });
    });
  }

  function rerenderMetricsPanel() {
    const host = container.querySelector('#metrics-panel-host');
    if (!host) return;
    host.innerHTML = buildMetricsBlockHtml(
      readingSessions,
      worksOnly,
      selectedWorkFilter,
      selectedRange
    );
    bindMetricsInteractions();
  }

  function bindMetricsInteractions() {
    const selectEl = container.querySelector('#dashboard-work-filter');
    if (selectEl) {
      selectEl.addEventListener('change', () => {
        selectedWorkFilter = selectEl.value || 'all';
        rerenderMetricsPanel();
      });
    }

    container.querySelectorAll('[data-metrics-range]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextRange = btn.getAttribute('data-metrics-range');
        if (nextRange === selectedRange) return;
        selectedRange = nextRange;
        rerenderMetricsPanel();
      });
    });

    const fallbackBtn = container.querySelector('#switch-to-all-range-btn');
    if (fallbackBtn) {
      fallbackBtn.addEventListener('click', () => {
        selectedRange = 'all';
        rerenderMetricsPanel();
      });
    }
  }

  bindChartInteractions(dashboardData.stats);
  bindMetricsInteractions();

  let lastGoalWords = ctx.getSettings().dailyGoalWords;
  const unsubscribeSettings = ctx.onSettingsChange((nextSettings) => {
    if (nextSettings.dailyGoalWords === lastGoalWords) return;
    lastGoalWords = nextSettings.dailyGoalWords;
    const host = container.querySelector('#dashboard-host');
    if (!host) return;
    dashboardData = buildDashboardHtml(
      dailyLogs,
      nextSettings.dailyGoalWords,
      readingSessions,
      worksOnly,
      selectedWorkFilter,
      selectedRange
    );
    host.innerHTML = dashboardData.html;
    bindChartInteractions(dashboardData.stats);
    bindMetricsInteractions();
  });

  container
    .querySelector('#open-vocab-btn')
    .addEventListener('click', () => ctx.navigate('#vocab'));

  container
    .querySelector('#open-import-btn')
    .addEventListener('click', () => ctx.navigate('#import'));

  container
    .querySelector('#open-settings-btn')
    .addEventListener('click', () => ctx.openSettingsModal());

  const emptyImportBtn = container.querySelector('#empty-import-btn');
  if (emptyImportBtn) {
    emptyImportBtn.addEventListener('click', () => ctx.navigate('#import'));
  }

  container.querySelectorAll('[data-open-work]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const workId = btn.getAttribute('data-open-work');
      ctx.navigate(`#work/${encodeURIComponent(workId)}`);
    });
  });

  return () => {
    unsubscribeSettings();
  };
}

/* =========================================================
 * 1.5 Import & Work Management View (#import)
 * ========================================================= */
export async function renderImportView(container, ctx) {
  let initialLoadError = null;
  let items = [];
  try {
    items = await getAllWorksWithProgress();
  } catch (err) {
    initialLoadError = err;
  }

  function buildManageListHtml(currentItems) {
    const itemsWithWords = currentItems.map(({ work, progress }) => ({
      work,
      progress,
      wordStats: countWorkWords(work, progress.readChapterIds),
    }));

    const listBody =
      itemsWithWords.length === 0
        ? `<p class="manage-empty-note">登録済みの作品はまだありません。</p>`
        : `
          <div class="manage-work-list">
            ${itemsWithWords
              .map(({ work, wordStats }) => {
                return `
                  <div class="manage-work-row">
                    <div class="manage-work-info">
                      <div class="manage-work-title-row">
                        <span class="manage-work-title">${escapeHtml(work.title)}</span>
                        ${
                          work.level
                            ? `<span class="level-badge">${escapeHtml(work.level)}</span>`
                            : ''
                        }
                      </div>
                      <span class="manage-work-meta">
                        全 ${work.chapters.length} 話・${formatWordCount(wordStats.totalWords)} words
                      </span>
                    </div>
                    <button
                      type="button"
                      class="manage-delete-btn"
                      data-delete-work="${escapeHtml(work.workId)}"
                      data-delete-title="${escapeHtml(work.title)}"
                      aria-label="${escapeHtml(work.title)} を削除"
                    >
                      ${ICONS.trash}
                      <span>削除</span>
                    </button>
                  </div>
                `;
              })
              .join('')}
          </div>
        `;

    return `
      <h2 class="section-heading">登録済み作品の管理（${itemsWithWords.length} 作品）</h2>
      ${listBody}
    `;
  }

  container.innerHTML = `
    <header class="top-header">
      <button type="button" class="icon-btn" id="back-to-library-btn" aria-label="ライブラリへ戻る">
        ${ICONS.back}
      </button>
      <h1 class="header-title">作品管理・インポート</h1>
      <div class="header-actions">
        <button type="button" class="icon-btn" id="open-settings-btn" aria-label="表示設定">Aa</button>
      </div>
    </header>

    <main class="page-content">
      <section class="import-card">
        <h2 class="import-card-title">JSONファイルの読み込み</h2>
        <input type="file" id="json-file-input" class="visually-hidden-file-input" multiple>
        <div class="dropzone" id="json-dropzone" aria-label="JSONファイルをドロップまたは選択">
          <div class="dropzone-icon">${ICONS.upload}</div>
          <p class="dropzone-text">ここに JSON ファイルをドラッグ＆ドロップ<br>または下のボタンから選択</p>
          <label for="json-file-input" class="btn btn-primary" id="import-json-btn" role="button" tabindex="0">
            ${ICONS.upload}
            <span>JSONファイルを選択する</span>
          </label>
        </div>
        <p class="import-hint">
          同じ <code>workId</code> の JSON を再読み込みすると、既存のしおり・既読履歴・学習記録を保持したままチャプターを更新・追加します。
        </p>

        <div class="diag-panel" aria-live="polite">
          <div class="diag-panel-header">
            <span class="diag-panel-title">読み込みログ（診断用）</span>
            <button type="button" class="diag-clear-btn" id="diag-clear-btn">クリア</button>
          </div>
          <div class="diag-log-list" id="import-diag-log">
            <div class="diag-log-empty">ファイルを選択すると、各工程の進行状況とエラー詳細がここに表示されます。</div>
          </div>
        </div>

        <details class="schema-guide">
          <summary class="schema-guide-summary">対応 JSON フォーマットの例を見る</summary>
          <pre class="schema-code"><code>{
  "workId": "my-story-01",
  "title": "Sample Story",
  "level": "CEFR B1",
  "updatedAt": "2026-12-28T00:00:00Z",
  "chapters": [
    {
      "chapterId": "ch01",
      "title": "Chapter 1",
      "paragraphs": [
        { "en": "English text...", "ja": "日本語訳..." }
      ],
      "vocab": [
        { "word": "fluency", "meaning": "流暢さ" }
      ]
    }
  ]
}</code></pre>
        </details>
      </section>

      <section class="manage-section" id="manage-section-host" aria-label="登録済み作品の管理">
        ${buildManageListHtml(items)}
      </section>
    </main>
  `;

  const fileInput = container.querySelector('#json-file-input');
  const dropzone = container.querySelector('#json-dropzone');
  const importLabelBtn = container.querySelector('#import-json-btn');
  const diagLogEl = container.querySelector('#import-diag-log');
  const diagClearBtn = container.querySelector('#diag-clear-btn');
  const manageHost = container.querySelector('#manage-section-host');

  function formatErrorDetail(err) {
    if (!err) return 'Error: 不明なエラーが発生しました';
    const name = err.name || 'Error';
    const message = err.message || String(err);
    return `${name}: ${message}`;
  }

  function nowTimeLabel() {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  function appendDiagLog(message, level = 'info') {
    if (!diagLogEl) return;
    const emptyEl = diagLogEl.querySelector('.diag-log-empty');
    if (emptyEl) emptyEl.remove();

    const row = document.createElement('div');
    row.className = `diag-log-item is-${level}`;
    row.textContent = `[${nowTimeLabel()}] ${message}`;
    diagLogEl.appendChild(row);
    diagLogEl.scrollTop = diagLogEl.scrollHeight;
  }

  function clearDiagLog() {
    if (!diagLogEl) return;
    diagLogEl.innerHTML =
      '<div class="diag-log-empty">ファイルを選択すると、各工程の進行状況とエラー詳細がここに表示されます。</div>';
  }

  if (initialLoadError) {
    appendDiagLog(
      `[初期化エラー] IndexedDB 読み込み失敗 — ${formatErrorDetail(initialLoadError)}`,
      'error'
    );
  }

  function bindDeleteButtons() {
    manageHost.querySelectorAll('[data-delete-work]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const workId = btn.getAttribute('data-delete-work');
        const title = btn.getAttribute('data-delete-title');
        const confirmed = await ctx.confirmAction(
          `「${title}」と閲覧履歴をこの端末から削除しますか？この操作は取り消せません。`
        );
        if (!confirmed) return;

        try {
          await deleteWork(workId);
          ctx.showToast(`「${title}」を削除しました`);
          appendDiagLog(`作品削除完了: 「${title}」`, 'info');
          await refreshManageList();
        } catch (err) {
          appendDiagLog(`削除エラー — ${formatErrorDetail(err)}`, 'error');
          ctx.showToast(`削除に失敗しました: ${formatErrorDetail(err)}`, 'error');
        }
      });
    });
  }

  async function refreshManageList() {
    try {
      const latestItems = await getAllWorksWithProgress();
      manageHost.innerHTML = buildManageListHtml(latestItems);
      bindDeleteButtons();
    } catch (err) {
      appendDiagLog(`作品一覧の更新失敗 — ${formatErrorDetail(err)}`, 'error');
    }
  }

  bindDeleteButtons();

  diagClearBtn.addEventListener('click', clearDiagLog);

  container
    .querySelector('#back-to-library-btn')
    .addEventListener('click', () => ctx.navigate('#library'));

  container
    .querySelector('#open-settings-btn')
    .addEventListener('click', () => ctx.openSettingsModal());

  async function handleFiles(files) {
    if (!Array.isArray(files) || files.length === 0) {
      appendDiagLog('選択されたファイルがありません（0件）。', 'info');
      return;
    }

    const successMessages = [];
    for (const file of files) {
      let currentStep = '1. ファイル選択検知';
      try {
        const sizeKb = (Number(file.size || 0) / 1024).toFixed(1);
        const mimeType = file.type ? file.type : '(空)';
        appendDiagLog(
          `1/4 ファイル選択検知: ${file.name || '(名称なし)'}（${sizeKb} KB / type: ${mimeType}）`,
          'info'
        );

        currentStep = '2. テキスト読み込み';
        const text = await readJsonFile(file);
        appendDiagLog(
          `2/4 テキスト読み込み完了: ${text.length.toLocaleString('en-US')} 文字`,
          'info'
        );

        currentStep = '3. JSON解析＆スキーマ検証';
        const parsed = parseAndValidateWorkJson(text);
        appendDiagLog(
          `3/4 JSON解析＆スキーマ検証完了: workId="${parsed.workId}" / ${parsed.chapters.length} 話`,
          'info'
        );

        currentStep = '4. IndexedDB保存';
        const result = await importWork(parsed);
        if (result.mode === 'merged') {
          const msg = `「${result.work.title}」を更新（追加 ${result.addedCount} 話 / 更新 ${result.updatedCount} 話・全 ${result.totalChapters} 話）`;
          appendDiagLog(`4/4 IndexedDB保存完了: ${msg}`, 'ok');
          successMessages.push(msg);
        } else {
          const msg = `「${result.work.title}」を登録（全 ${result.totalChapters} 話）`;
          appendDiagLog(`4/4 IndexedDB保存完了: ${msg}`, 'ok');
          successMessages.push(msg);
        }
      } catch (err) {
        const detail = formatErrorDetail(err);
        appendDiagLog(`失敗 [${currentStep}]: ${detail}`, 'error');
        ctx.showToast(`${file.name || 'ファイル'}: ${detail}`, 'error');
      }
    }

    if (successMessages.length > 0) {
      ctx.showToast(successMessages.join(' / '), 'success');
      await refreshManageList();
    }
  }

  importLabelBtn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });

  dropzone.addEventListener('click', (e) => {
    if (e.target.closest('#import-json-btn')) return;
    fileInput.click();
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('is-dragover');
  });
  dropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    try {
      const droppedFiles = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      await handleFiles(droppedFiles);
    } catch (err) {
      const detail = formatErrorDetail(err);
      appendDiagLog(`未捕捉エラー [ドロップ処理]: ${detail}`, 'error');
      ctx.showToast(detail, 'error');
    }
  });

  fileInput.addEventListener('change', async (event) => {
    try {
      // Snapshot FileList into an array BEFORE resetting input.value
      const selectedFiles = Array.from(event.target.files || []);
      await handleFiles(selectedFiles);
    } catch (err) {
      const detail = formatErrorDetail(err);
      appendDiagLog(`未捕捉エラー [選択処理]: ${detail}`, 'error');
      ctx.showToast(detail, 'error');
    } finally {
      fileInput.value = '';
    }
  });

  return () => {};
}

/* =========================================================
 * 2. Episode List View
 * ========================================================= */
export async function renderEpisodeListView(container, ctx, workId) {
  const [work, progress, workSessions] = await Promise.all([
    getWork(workId),
    getProgress(workId),
    getReadingSessionsByWork(workId),
  ]);

  if (!work) {
    ctx.showToast('指定された作品が見つかりませんでした。', 'error');
    ctx.navigate('#library');
    return () => {};
  }

  const readSet = new Set(progress.readChapterIds);
  const total = work.chapters.length;
  const readCount = work.chapters.filter((ch) => readSet.has(ch.chapterId)).length;
  const percent = total > 0 ? Math.round((readCount / total) * 100) : 0;
  const workWords = countWorkWords(work, progress.readChapterIds);
  const workWpmStats = computeWorkModeWpmMap(workSessions).get(work.workId) || null;

  const lastChapter = work.chapters.find((c) => c.chapterId === progress.lastChapterId);
  const quickTarget = lastChapter || work.chapters[0] || null;
  const savedPos = quickTarget ? progress.chapterPositions[quickTarget.chapterId] : null;
  const quickLabel = lastChapter
    ? savedPos && savedPos.paragraphIndex > 0
      ? `続きを読む（段落 ${savedPos.paragraphIndex + 1} から再開）`
      : '最後に読んだ話へジャンプ'
    : '最初から読む';

  const chaptersHtml = work.chapters
    .map((ch, idx) => {
      const isRead = readSet.has(ch.chapterId);
      const isLast = progress.lastChapterId === ch.chapterId;
      const pos = progress.chapterPositions[ch.chapterId];
      const chWords = workWords.chapterWordMap.get(ch.chapterId) || 0;
      const resumeHint =
        pos && pos.paragraphIndex > 0 && !isRead
          ? `<span class="bookmark-pill">段落 ${pos.paragraphIndex + 1} まで</span>`
          : '';

      return `
        <div class="chapter-row ${isRead ? 'is-read' : ''} ${isLast ? 'is-last-read' : ''}" data-chapter-row="${escapeHtml(ch.chapterId)}">
          <button
            type="button"
            class="chapter-open-btn"
            data-open-chapter="${escapeHtml(ch.chapterId)}"
          >
            <div class="chapter-row-top">
              <span class="chapter-index-tag">第 ${idx + 1} 話</span>
              <span class="chapter-word-tag">${formatWordCount(chWords)} words</span>
              ${isLast ? '<span class="bookmark-pill">しおり</span>' : ''}
              ${resumeHint}
            </div>
            <span class="chapter-row-title">${escapeHtml(ch.title)}</span>
          </button>
          <button
            type="button"
            class="read-toggle-btn ${isRead ? 'is-read' : ''}"
            data-toggle-read="${escapeHtml(ch.chapterId)}"
            aria-pressed="${isRead ? 'true' : 'false'}"
            aria-label="${escapeHtml(ch.title)} を${isRead ? '未読にする' : '既読にする'}"
          >
            ${isRead ? ICONS.check : ICONS.circle}
            <span>${isRead ? '既読' : '未読'}</span>
          </button>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <header class="top-header">
      <button type="button" class="icon-btn" id="back-to-library-btn" aria-label="ライブラリへ戻る">
        ${ICONS.back}
      </button>
      <h1 class="header-title">${escapeHtml(work.title)}</h1>
      <div class="header-actions">
        <button type="button" class="icon-btn" id="open-settings-btn" aria-label="表示設定">Aa</button>
      </div>
    </header>

    <main class="page-content">
      <section class="work-summary-card">
        <div class="work-summary-meta">
          ${work.level ? `<span class="level-badge">${escapeHtml(work.level)}</span>` : '<span></span>'}
          <div class="summary-stats-group">
            <span class="summary-stats" id="work-progress-stats">既読 ${readCount} / ${total} 話（${percent}%）</span>
            <span class="summary-words" id="work-word-stats">読了 ${formatWordCount(workWords.readWords)} / ${formatWordCount(workWords.totalWords)} words</span>
          </div>
        </div>
        <div id="episode-wpm-host">${buildModeWpmBadgesHtml(workWpmStats)}</div>
        <div class="progress-track">
          <div class="progress-fill" id="work-progress-fill" style="width: ${percent}%"></div>
        </div>
        ${
          quickTarget
            ? `
              <button
                type="button"
                class="btn btn-primary quick-jump-btn"
                id="quick-jump-btn"
                data-chapter-id="${escapeHtml(quickTarget.chapterId)}"
              >
                <span class="quick-jump-text">
                  <span class="quick-jump-label">${escapeHtml(quickLabel)}</span>
                  <span class="quick-jump-chapter">${escapeHtml(quickTarget.title)}</span>
                </span>
                ${ICONS.chevronRight}
              </button>
            `
            : ''
        }
      </section>

      <h2 class="section-heading">チャプター一覧（右端タップで既読／未読を切替）</h2>
      <div class="chapter-list">
        ${chaptersHtml}
      </div>
    </main>
  `;

  container
    .querySelector('#back-to-library-btn')
    .addEventListener('click', () => ctx.navigate('#library'));

  container
    .querySelector('#open-settings-btn')
    .addEventListener('click', () => ctx.openSettingsModal());

  const quickJumpBtn = container.querySelector('#quick-jump-btn');
  if (quickJumpBtn) {
    quickJumpBtn.addEventListener('click', () => {
      const targetId = quickJumpBtn.getAttribute('data-chapter-id');
      ctx.navigate(
        `#reader/${encodeURIComponent(work.workId)}/${encodeURIComponent(targetId)}`
      );
    });
  }

  container.querySelectorAll('[data-open-chapter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chapterId = btn.getAttribute('data-open-chapter');
      ctx.navigate(
        `#reader/${encodeURIComponent(work.workId)}/${encodeURIComponent(chapterId)}`
      );
    });
  });

  container.querySelectorAll('[data-toggle-read]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const chapterId = btn.getAttribute('data-toggle-read');
      const currentlyRead = btn.getAttribute('aria-pressed') === 'true';
      const nextRead = !currentlyRead;

      const updatedProgress = await setChapterRead(work.workId, chapterId, nextRead);
      const updatedReadSet = new Set(updatedProgress.readChapterIds);
      const toggledWords = workWords.chapterWordMap.get(chapterId) || 0;
      const todayKey = getLocalDateKey();

      if (nextRead) {
        await recordChapterReadLog({
          date: todayKey,
          words: toggledWords,
          readingSeconds: 0,
          jaPeekCount: 0,
        });
      } else {
        await revertChapterReadLog({
          date: todayKey,
          words: toggledWords,
        });
        const removed = await removeLatestReadingSessionForToday({
          date: todayKey,
          workId: work.workId,
          chapterId,
        });
        if (removed) {
          const freshSessions = await getReadingSessionsByWork(work.workId);
          const wpmHost = container.querySelector('#episode-wpm-host');
          if (wpmHost) {
            wpmHost.innerHTML = buildModeWpmBadgesHtml(
              computeWorkModeWpmMap(freshSessions).get(work.workId) || null
            );
          }
        }
      }

      btn.setAttribute('aria-pressed', nextRead ? 'true' : 'false');
      btn.classList.toggle('is-read', nextRead);
      btn.innerHTML = `${nextRead ? ICONS.check : ICONS.circle}<span>${nextRead ? '既読' : '未読'}</span>`;

      const row = btn.closest('.chapter-row');
      if (row) row.classList.toggle('is-read', nextRead);

      const newReadCount = work.chapters.filter((c) => updatedReadSet.has(c.chapterId)).length;
      const newPercent = total > 0 ? Math.round((newReadCount / total) * 100) : 0;
      const newReadWords = work.chapters.reduce(
        (sum, c) =>
          updatedReadSet.has(c.chapterId)
            ? sum + (workWords.chapterWordMap.get(c.chapterId) || 0)
            : sum,
        0
      );

      const statsEl = container.querySelector('#work-progress-stats');
      const wordStatsEl = container.querySelector('#work-word-stats');
      const fillEl = container.querySelector('#work-progress-fill');
      if (statsEl) statsEl.textContent = `既読 ${newReadCount} / ${total} 話（${newPercent}%）`;
      if (wordStatsEl) {
        wordStatsEl.textContent = `読了 ${formatWordCount(newReadWords)} / ${formatWordCount(workWords.totalWords)} words`;
      }
      if (fillEl) fillEl.style.width = `${newPercent}%`;

      ctx.showToast(
        nextRead
          ? `既読にしました（+${formatWordCount(toggledWords)} words）`
          : '未読に戻しました'
      );
    });
  });

  return () => {};
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

function buildWordStockSectionHtml(stocks, resolveStockMeaning = () => null) {
  const unconfirmedCount = stocks.filter((s) => s.status !== 'checked').length;
  const totalCount = stocks.length;

  const listBodyHtml =
    totalCount === 0
      ? `<p class="word-stock-empty">英文中の気になる単語をタップすると、ここに自動でまとまります</p>`
      : `
        <ul class="word-stock-list">
          ${stocks
            .map((stock) => {
              const isChecked = stock.status === 'checked';
              const encoded = encodeURIComponent(stock.word);
              const weblioUrl = `https://ejje.weblio.jp/content/${encoded}`;
              const eijiroUrl = `https://eow.alc.co.jp/search?q=${encoded}`;
              const gtransUrl = `https://translate.google.com/?sl=en&tl=ja&text=${encoded}`;
              const resolved = resolveStockMeaning(stock.word);
              const sourceTagHtml =
                resolved && resolved.source === 'vocab'
                  ? '<span class="meaning-source-badge">話末</span>'
                  : resolved && resolved.source === 'dict'
                    ? '<span class="meaning-source-badge is-dict">辞書</span>'
                    : '';

              return `
                <li class="word-stock-item ${isChecked ? 'is-checked' : ''}" data-stock-id="${escapeHtml(stock.id)}">
                  <div class="word-stock-row-top">
                    <button
                      type="button"
                      class="stock-word-btn"
                      data-speak-word="${escapeHtml(stock.word)}"
                      aria-label="${escapeHtml(stock.word)} を発音する"
                    >
                      <span class="stock-word-text">${escapeHtml(stock.word)}</span>
                      <span class="stock-word-speaker" aria-hidden="true">${ICONS.volume}</span>
                    </button>
                    <div class="stock-item-actions">
                      <button
                        type="button"
                        class="stock-action-btn stock-check-btn ${isChecked ? 'is-checked' : ''}"
                        data-toggle-stock-status="${escapeHtml(stock.id)}"
                        data-next-status="${isChecked ? 'stocked' : 'checked'}"
                        aria-pressed="${isChecked ? 'true' : 'false'}"
                        aria-label="${escapeHtml(stock.word)} を${isChecked ? '未確認に戻す' : '確認済みにする'}"
                        title="${isChecked ? '未確認に戻す' : '確認済みにする'}"
                      >✓</button>
                      <button
                        type="button"
                        class="stock-action-btn stock-delete-btn"
                        data-delete-stock="${escapeHtml(stock.id)}"
                        data-delete-word="${escapeHtml(stock.word)}"
                        aria-label="${escapeHtml(stock.word)} を削除"
                        title="削除"
                      >×</button>
                    </div>
                  </div>
                  ${
                    resolved && resolved.meaning
                      ? `<p class="stock-inline-meaning">${sourceTagHtml}<span>${escapeHtml(resolved.meaning)}</span></p>`
                      : ''
                  }
                  ${
                    stock.contextSentence
                      ? `<p class="stock-context">${highlightWordInSentenceHtml(stock.contextSentence, stock.word)}</p>`
                      : ''
                  }
                  <div class="stock-dict-links">
                    <a href="${weblioUrl}" target="_blank" rel="noopener noreferrer" class="dict-link-chip">Weblio</a>
                    <a href="${eijiroUrl}" target="_blank" rel="noopener noreferrer" class="dict-link-chip">英辞郎</a>
                    <a href="${gtransUrl}" target="_blank" rel="noopener noreferrer" class="dict-link-chip">Google翻訳</a>
                  </div>
                </li>
              `;
            })
            .join('')}
        </ul>
      `;

  return `
    <div class="word-stock-header">
      <h3 class="word-stock-title">📌 気になった単語（${totalCount} 語）</h3>
      <div class="word-stock-header-actions">
        <a href="#vocab" class="word-stock-vocab-link" id="open-vocab-from-reader-link">単語帳で復習する</a>
        <button
          type="button"
          class="word-stock-copy-btn"
          id="copy-stocked-words-btn"
          ${unconfirmedCount === 0 ? 'disabled' : ''}
        >
          ${ICONS.copy}
          <span>未確認単語をコピー</span>
        </button>
      </div>
    </div>
    ${listBodyHtml}
  `;
}

/* =========================================================
 * 3. Reader View
 * ========================================================= */
export async function renderReaderView(container, ctx, workId, chapterId) {
  const [work, initialProgress, initialChapterStocks, allWordNotes, basicDict] =
    await Promise.all([
      getWork(workId),
      getProgress(workId),
      getChapterWordStocks(workId, chapterId),
      getAllWordNotes(),
      loadBasicDict(),
    ]);

  if (!work) {
    ctx.showToast('作品が見つかりませんでした。', 'error');
    ctx.navigate('#library');
    return () => {};
  }

  const chapterIndex = work.chapters.findIndex((c) => c.chapterId === chapterId);
  if (chapterIndex === -1) {
    ctx.showToast('指定されたチャプターが見つかりませんでした。', 'error');
    ctx.navigate(`#work/${encodeURIComponent(workId)}`);
    return () => {};
  }

  const chapter = work.chapters[chapterIndex];
  const chapterWordCount = countChapterWords(chapter);
  const prevChapter = chapterIndex > 0 ? work.chapters[chapterIndex - 1] : null;
  const nextChapter =
    chapterIndex + 1 < work.chapters.length ? work.chapters[chapterIndex + 1] : null;

  // Build 3-tier meaning resolver for this chapter (user note > chapter/work vocab > offline basic dict)
  const noteMeaningMap = new Map(
    (allWordNotes || [])
      .filter((n) => n && n.meaning)
      .map((n) => [n.word, n.meaning])
  );
  const chapterVocabMap = new Map();
  for (const ch of [chapter, ...work.chapters]) {
    if (!ch || !Array.isArray(ch.vocab)) continue;
    for (const v of ch.vocab) {
      if (!v || typeof v.word !== 'string' || typeof v.meaning !== 'string') continue;
      const key = normalizeStockWord(v.word);
      const val = v.meaning.trim();
      if (key && val && !chapterVocabMap.has(key)) {
        chapterVocabMap.set(key, val);
      }
    }
  }

  function resolveStockMeaning(rawWord) {
    const key = normalizeStockWord(rawWord);
    if (!key) return null;
    if (noteMeaningMap.has(key)) {
      return { meaning: noteMeaningMap.get(key), source: 'user', lemma: key };
    }
    if (chapterVocabMap.has(key)) {
      return { meaning: chapterVocabMap.get(key), source: 'vocab', lemma: key };
    }
    const dictRes = lookupWordSync(key, basicDict);
    if (dictRes.found) {
      return { meaning: dictRes.meaning, source: 'dict', lemma: dictRes.lemma };
    }
    return null;
  }

  const savedPosition = initialProgress.chapterPositions[chapter.chapterId] || null;
  let isRead = initialProgress.readChapterIds.includes(chapter.chapterId);
  let manualUnreadOverride = false;
  let allJaShown = false;

  const currentSettings = ctx.getSettings();
  let wordMarkEnabled = currentSettings.wordMarkEnabled !== false;
  let chapterStocks = initialChapterStocks;
  const activeStockedSet = new Set(
    chapterStocks.filter((s) => s.status !== 'checked').map((s) => s.word)
  );

  // Record that this chapter was opened
  await markChapterOpened(work.workId, chapter.chapterId);

  const paragraphsHtml = chapter.paragraphs
    .map(
      (p, idx) => `
      <div class="paragraph-card" data-paragraph-index="${idx}" tabindex="0" aria-expanded="false">
        <div class="paragraph-card-bar">
          <button
            type="button"
            class="para-ja-toggle-btn"
            aria-label="第${idx + 1}段落の日本語訳を表示または非表示"
            aria-expanded="false"
          >訳</button>
        </div>
        <p class="paragraph-en">${tokenizeEnglishParagraphHtml(p.en, activeStockedSet)}</p>
        <p class="paragraph-ja">${escapeHtml(p.ja)}</p>
      </div>
    `
    )
    .join('');

  const vocabHtml =
    chapter.vocab && chapter.vocab.length > 0
      ? `
        <details class="vocab-section">
          <summary class="vocab-summary">
            <span>重要単語リスト（${chapter.vocab.length} 語）</span>
            <span class="vocab-chevron">${ICONS.chevronDown}</span>
          </summary>
          <ul class="vocab-list">
            ${chapter.vocab
              .map(
                (v) => `
                <li class="vocab-item">
                  <span class="vocab-word">${escapeHtml(v.word)}</span>
                  <span class="vocab-meaning">${escapeHtml(v.meaning)}</span>
                </li>
              `
              )
              .join('')}
          </ul>
        </details>
      `
      : '';

  const speedButtonsHtml = VALID_RATES.map(
    (rate) => `
      <button
        type="button"
        class="tts-speed-btn ${currentSettings.speechRate === rate ? 'is-active' : ''}"
        data-tts-rate="${rate}"
        aria-pressed="${currentSettings.speechRate === rate ? 'true' : 'false'}"
      >${rate.toFixed(1)}x</button>
    `
  ).join('');

  container.innerHTML = `
    <header class="top-header">
      <button type="button" class="icon-btn" id="back-to-episodes-btn" aria-label="エピソード一覧へ戻る">
        ${ICONS.back}
      </button>
      <h1 class="header-title">${escapeHtml(chapter.title)}</h1>
      <div class="header-actions">
        <button
          type="button"
          class="pill-toggle-btn pill-toggle-compact"
          id="toggle-word-mark-btn"
          aria-pressed="${wordMarkEnabled ? 'true' : 'false'}"
        >${wordMarkEnabled ? '単語 ON' : '単語 OFF'}</button>
        <button
          type="button"
          class="pill-toggle-btn pill-toggle-compact"
          id="toggle-all-ja-btn"
          aria-pressed="false"
        >全訳 OFF</button>
        <button type="button" class="icon-btn" id="open-settings-btn" aria-label="表示設定">Aa</button>
      </div>
    </header>

    <main class="page-content reader-page-content">
      <article>
        <div class="chapter-hero">
          <div class="chapter-hero-top">
            <span class="chapter-counter">第 ${chapterIndex + 1} 話 / 全 ${work.chapters.length} 話・${formatWordCount(chapterWordCount)} words</span>
            <button type="button" class="reader-read-pill ${isRead ? 'is-read' : ''}" id="header-read-toggle-btn" aria-pressed="${isRead ? 'true' : 'false'}">
              ${isRead ? ICONS.check : ICONS.circle}
              <span>${isRead ? '既読' : '未読'}</span>
            </button>
          </div>
          <h2 class="chapter-heading">${escapeHtml(chapter.title)}</h2>
          <p class="reader-tap-guide" id="reader-tap-guide">
            ${
              wordMarkEnabled
                ? '単語タップで仮ストック / 右上の「訳」または余白タップで和訳表示'
                : '英文をタップすると直下に日本語訳を表示します'
            }
          </p>
        </div>

        <div class="paragraph-list ${wordMarkEnabled ? 'is-word-mark-on' : ''}" id="paragraph-list">
          ${paragraphsHtml}
        </div>

        <section class="word-stock-section" id="word-stock-section" aria-label="気になった単語リスト">
          ${buildWordStockSectionHtml(chapterStocks, resolveStockMeaning)}
        </section>

        ${vocabHtml}

        <div id="read-end-sentinel" class="read-end-sentinel" aria-hidden="true"></div>

        <footer class="chapter-footer">
          <div class="chapter-footer-status">
            <span class="chapter-footer-label" id="footer-read-status-label">
              ${isRead ? 'この話は既読です' : '最後まで読むと自動で既読になります'}
            </span>
            <button type="button" class="reader-read-pill ${isRead ? 'is-read' : ''}" id="footer-read-toggle-btn" aria-pressed="${isRead ? 'true' : 'false'}">
              ${isRead ? ICONS.check : ICONS.circle}
              <span>${isRead ? '既読済み' : '既読にする'}</span>
            </button>
          </div>

          ${
            !nextChapter
              ? '<div class="finished-banner">最終話まで到達しました！お疲れさまでした。</div>'
              : ''
          }

          <div class="chapter-nav-grid">
            ${
              nextChapter
                ? `
                  <button type="button" class="btn btn-primary btn-block" id="next-chapter-btn">
                    <span>次の話へ：${escapeHtml(nextChapter.title)}</span>
                    ${ICONS.chevronRight}
                  </button>
                `
                : ''
            }
            <div class="chapter-nav-subrow">
              ${
                prevChapter
                  ? `<button type="button" class="btn btn-secondary" id="prev-chapter-btn">前の話</button>`
                  : ''
              }
              <button type="button" class="btn btn-secondary" id="footer-list-btn">一覧へ戻る</button>
            </div>
          </div>
        </footer>
      </article>
    </main>

    <div class="dict-bar" id="reader-dict-bar" hidden role="status" aria-live="polite">
      <div class="dict-bar-inner">
        <div class="dict-bar-text">
          <span class="dict-bar-headword" id="dict-bar-headword"></span>
          <span class="dict-bar-meaning" id="dict-bar-meaning"></span>
        </div>
        <div class="dict-bar-actions">
          <button type="button" class="dict-bar-btn" id="dict-bar-speak-btn" aria-label="単語を発音">🔊</button>
          <button type="button" class="dict-bar-btn dict-bar-stock-btn" id="dict-bar-stock-btn">解除</button>
          <a href="#" target="_blank" rel="noopener noreferrer" class="dict-bar-btn dict-bar-link" id="dict-bar-weblio-link">辞書</a>
          <button type="button" class="dict-bar-btn dict-bar-close-btn" id="dict-bar-close-btn" aria-label="辞書バーを閉じる">×</button>
        </div>
      </div>
    </div>

    <aside class="tts-bar" aria-label="英語音声読み上げコントロール">
      <div class="tts-bar-inner" id="tts-bar-inner">
        <div class="tts-controls-left">
          <button type="button" class="tts-play-btn" id="tts-play-btn" aria-label="読み上げを再生">
            ${ICONS.play}
          </button>
          <button type="button" class="tts-step-btn" id="tts-prev-btn" aria-label="前の段落へ">
            ${ICONS.prev}
          </button>
          <button type="button" class="tts-step-btn" id="tts-next-btn" aria-label="次の段落へ">
            ${ICONS.next}
          </button>
          <button type="button" class="tts-step-btn" id="tts-stop-btn" aria-label="停止して先頭に戻す">
            ${ICONS.stop}
          </button>
          <span class="tts-progress-label" id="tts-progress-label">1/${Math.max(1, chapter.paragraphs.length)}</span>
        </div>
        <div class="tts-speed-group" role="group" aria-label="読み上げ速度">
          ${speedButtonsHtml}
        </div>
      </div>
    </aside>
  `;

  // Sync read state UI across header & footer controls
  const headerReadBtn = container.querySelector('#header-read-toggle-btn');
  const footerReadBtn = container.querySelector('#footer-read-toggle-btn');
  const footerStatusLabel = container.querySelector('#footer-read-status-label');

  function syncReadUi() {
    headerReadBtn.classList.toggle('is-read', isRead);
    headerReadBtn.setAttribute('aria-pressed', isRead ? 'true' : 'false');
    headerReadBtn.innerHTML = `${isRead ? ICONS.check : ICONS.circle}<span>${isRead ? '既読' : '未読'}</span>`;

    footerReadBtn.classList.toggle('is-read', isRead);
    footerReadBtn.setAttribute('aria-pressed', isRead ? 'true' : 'false');
    footerReadBtn.innerHTML = `${isRead ? ICONS.check : ICONS.circle}<span>${isRead ? '既読済み' : '既読にする'}</span>`;

    footerStatusLabel.textContent = isRead
      ? 'この話は既読です'
      : '最後まで読むと自動で既読になります';
  }

  // Active Reading Timer (pauses when hidden/backgrounded) & JA Peek Counter
  let accumulatedReadingMs = 0;
  let timerStartedAt =
    document.visibilityState === 'visible' ? Date.now() : null;
  let jaPeekCount = 0;
  let sessionLoggedRead = null;
  let tts = null;

  function pauseReadingTimer() {
    if (timerStartedAt !== null) {
      accumulatedReadingMs += Math.max(0, Date.now() - timerStartedAt);
      timerStartedAt = null;
    }
  }

  function resumeReadingTimer() {
    if (timerStartedAt === null && !isDisposed && document.visibilityState === 'visible') {
      timerStartedAt = Date.now();
    }
  }

  function getElapsedReadingSeconds() {
    const activeMs =
      timerStartedAt !== null ? Math.max(0, Date.now() - timerStartedAt) : 0;
    return Math.round((accumulatedReadingMs + activeMs) / 1000);
  }

  function resetReadingMetrics() {
    accumulatedReadingMs = 0;
    timerStartedAt =
      !isDisposed && document.visibilityState === 'visible' ? Date.now() : null;
    jaPeekCount = 0;
    if (tts) tts.resetPlayedTime();
  }

  async function applyReadState(nextRead, { manual = false, silent = false } = {}) {
    if (isRead === nextRead) return;
    isRead = nextRead;
    if (manual) {
      manualUnreadOverride = !nextRead;
    }
    syncReadUi();
    await setChapterRead(work.workId, chapter.chapterId, nextRead);

    const todayKey = getLocalDateKey();
    if (nextRead) {
      const elapsedSeconds = getElapsedReadingSeconds();
      const rawTtsSeconds = tts ? tts.getPlayedSeconds() : 0;
      const recordedTtsSeconds = Math.min(elapsedSeconds, rawTtsSeconds);
      const recordedPeeks = jaPeekCount;
      const [logResult] = await Promise.all([
        recordChapterReadLog({
          date: todayKey,
          words: chapterWordCount,
          readingSeconds: elapsedSeconds,
          jaPeekCount: recordedPeeks,
        }),
        addReadingSession({
          date: todayKey,
          workId: work.workId,
          chapterId: chapter.chapterId,
          words: chapterWordCount,
          readingSeconds: elapsedSeconds,
          ttsSeconds: recordedTtsSeconds,
          jaPeekCount: recordedPeeks,
        }),
      ]);
      sessionLoggedRead = {
        date: todayKey,
        words: chapterWordCount,
        readingSeconds: elapsedSeconds,
        jaPeekCount: recordedPeeks,
        wasValidWpm: logResult.isValidWpm,
      };
      resetReadingMetrics();
    } else {
      const revertTasks = [
        removeLatestReadingSessionForToday({
          date: todayKey,
          workId: work.workId,
          chapterId: chapter.chapterId,
        }),
      ];
      if (sessionLoggedRead && sessionLoggedRead.date === todayKey) {
        revertTasks.push(revertChapterReadLog(sessionLoggedRead));
      } else {
        revertTasks.push(
          revertChapterReadLog({
            date: todayKey,
            words: chapterWordCount,
          })
        );
      }
      await Promise.all(revertTasks);
      sessionLoggedRead = null;
    }

    if (!silent) {
      const wordsSuffix = `（+${formatWordCount(chapterWordCount)} words）`;
      ctx.showToast(
        manual
          ? nextRead
            ? `既読にしました${wordsSuffix}`
            : '未読に戻しました'
          : `読了として既読マークを付けました${wordsSuffix}`
      );
    }
  }

  headerReadBtn.addEventListener('click', () =>
    applyReadState(!isRead, { manual: true })
  );
  footerReadBtn.addEventListener('click', () =>
    applyReadState(!isRead, { manual: true })
  );

  // Paragraph tap toggle, Word Mark toggle, & End-of-Chapter Stock List
  const paragraphListEl = container.querySelector('#paragraph-list');
  const paragraphCards = Array.from(container.querySelectorAll('.paragraph-card'));
  const toggleAllJaBtn = container.querySelector('#toggle-all-ja-btn');
  const toggleWordMarkBtn = container.querySelector('#toggle-word-mark-btn');
  const readerTapGuideEl = container.querySelector('#reader-tap-guide');
  const wordStockSectionEl = container.querySelector('#word-stock-section');

  function syncParagraphJaButton(card, isOpen) {
    const btn = card.querySelector('.para-ja-toggle-btn');
    if (btn) {
      btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      btn.classList.toggle('is-open', isOpen);
    }
  }

  function syncAllJaButton() {
    const translatedCount = paragraphCards.filter((el) =>
      el.classList.contains('is-translated')
    ).length;
    allJaShown = paragraphCards.length > 0 && translatedCount === paragraphCards.length;
    toggleAllJaBtn.setAttribute('aria-pressed', allJaShown ? 'true' : 'false');
    toggleAllJaBtn.textContent = allJaShown ? '全訳 ON' : '全訳 OFF';
  }

  function toggleParagraph(card) {
    const nextOpen = !card.classList.contains('is-translated');
    card.classList.toggle('is-translated', nextOpen);
    card.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    syncParagraphJaButton(card, nextOpen);
    if (nextOpen) {
      jaPeekCount += 1;
    }
    syncAllJaButton();
  }

  function syncWordTokenHighlightInChapter(normalizedWord, isHighlighted) {
    if (!paragraphListEl || !normalizedWord) return;
    paragraphListEl.querySelectorAll('.word-token').forEach((tokenEl) => {
      if (tokenEl.dataset.word === normalizedWord) {
        tokenEl.classList.toggle('is-stocked', isHighlighted);
      }
    });
  }

  function syncWordMarkUi() {
    if (toggleWordMarkBtn) {
      toggleWordMarkBtn.setAttribute('aria-pressed', wordMarkEnabled ? 'true' : 'false');
      toggleWordMarkBtn.textContent = wordMarkEnabled ? '単語 ON' : '単語 OFF';
    }
    if (paragraphListEl) {
      paragraphListEl.classList.toggle('is-word-mark-on', wordMarkEnabled);
    }
    if (readerTapGuideEl) {
      readerTapGuideEl.textContent = wordMarkEnabled
        ? '単語タップで仮ストック / 右上の「訳」または余白タップで和訳表示'
        : '英文をタップすると直下に日本語訳を表示します';
    }
  }

  function bindWordStockEvents() {
    if (!wordStockSectionEl) return;

    const copyBtn = wordStockSectionEl.querySelector('#copy-stocked-words-btn');
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const unconfirmed = chapterStocks.filter((s) => s.status !== 'checked');
        if (unconfirmed.length === 0) return;

        const textLines = unconfirmed.map((s) =>
          s.contextSentence ? `${s.word}\n  ${s.contextSentence}` : s.word
        );
        const copied = await copyTextToClipboard(textLines.join('\n'));
        if (copied) {
          ctx.showToast(`未確認単語（${unconfirmed.length} 語）をコピーしました`, 'success');
        } else {
          ctx.showToast('クリップボードへのコピーに失敗しました', 'error');
        }
      });
    }

    wordStockSectionEl.querySelectorAll('[data-speak-word]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const word = btn.getAttribute('data-speak-word');
        const settingsNow = ctx.getSettings();
        const res = speakSingleWord(word, {
          voiceURI: settingsNow.voiceURI,
          rate: settingsNow.speechRate,
          activeTts: tts,
        });
        if (!res.spoken && res.reason === 'busy') {
          ctx.showToast('本文の読み上げ中は単語発音をスキップしました（一時停止後に試してください）');
        } else if (!res.spoken && res.reason === 'unsupported') {
          ctx.showToast('このブラウザは音声読み上げに対応していません', 'error');
        }
      });
    });

    wordStockSectionEl.querySelectorAll('[data-toggle-stock-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const stockId = btn.getAttribute('data-toggle-stock-status');
        const nextStatus = btn.getAttribute('data-next-status');
        const updated = await updateWordStockStatus(stockId, nextStatus);
        if (!updated) return;

        chapterStocks = await getChapterWordStocks(work.workId, chapter.chapterId);
        syncWordTokenHighlightInChapter(updated.word, updated.status !== 'checked');
        rerenderWordStockSection();
      });
    });

    wordStockSectionEl.querySelectorAll('[data-delete-stock]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const stockId = btn.getAttribute('data-delete-stock');
        const word = btn.getAttribute('data-delete-word');
        await deleteWordStock(stockId);
        chapterStocks = await getChapterWordStocks(work.workId, chapter.chapterId);
        syncWordTokenHighlightInChapter(word, false);
        rerenderWordStockSection();
        ctx.showToast(`- ${word}`, 'micro');
      });
    });
  }

  function rerenderWordStockSection() {
    if (!wordStockSectionEl) return;
    wordStockSectionEl.innerHTML = buildWordStockSectionHtml(
      chapterStocks,
      resolveStockMeaning
    );
    bindWordStockEvents();
  }

  bindWordStockEvents();

  // Bottom 1-line Offline Dictionary Bar (above TTS bar)
  const dictBarEl = container.querySelector('#reader-dict-bar');
  const dictBarHeadwordEl = container.querySelector('#dict-bar-headword');
  const dictBarMeaningEl = container.querySelector('#dict-bar-meaning');
  const dictBarSpeakBtn = container.querySelector('#dict-bar-speak-btn');
  const dictBarStockBtn = container.querySelector('#dict-bar-stock-btn');
  const dictBarWeblioLink = container.querySelector('#dict-bar-weblio-link');
  const dictBarCloseBtn = container.querySelector('#dict-bar-close-btn');

  let dictBarHideTimer = null;
  let dictBarFadeTimer = null;
  let dictBarState = null; // { surface, word, contextSentence, paragraphIndex, isStocked, lookup }

  function clearDictBarTimers() {
    if (dictBarHideTimer) {
      clearTimeout(dictBarHideTimer);
      dictBarHideTimer = null;
    }
    if (dictBarFadeTimer) {
      clearTimeout(dictBarFadeTimer);
      dictBarFadeTimer = null;
    }
  }

  function hideDictBar() {
    clearDictBarTimers();
    if (!dictBarEl) return;
    dictBarEl.classList.remove('is-visible');
    dictBarFadeTimer = setTimeout(() => {
      dictBarFadeTimer = null;
      if (dictBarEl && !dictBarEl.classList.contains('is-visible')) {
        dictBarEl.hidden = true;
      }
    }, 220);
  }

  function scheduleDictBarAutoHide() {
    clearDictBarTimers();
    dictBarHideTimer = setTimeout(() => {
      dictBarHideTimer = null;
      hideDictBar();
    }, 4500);
  }

  function showDictBar(state) {
    if (!dictBarEl) return;
    dictBarState = state;
    const { lookup, word, isStocked } = state;

    const headword =
      lookup && lookup.found && lookup.lemma && lookup.lemma !== lookup.query
        ? `${lookup.query} → ${lookup.lemma}`
        : (lookup && lookup.query) || word;

    dictBarHeadwordEl.textContent = headword;

    if (lookup && lookup.found && lookup.meaning) {
      dictBarMeaningEl.textContent = lookup.meaning;
      dictBarMeaningEl.classList.remove('is-missing');
    } else {
      const fallback = resolveStockMeaning(word);
      if (fallback && fallback.meaning) {
        dictBarMeaningEl.textContent = fallback.meaning;
        dictBarMeaningEl.classList.remove('is-missing');
      } else {
        dictBarMeaningEl.textContent = '基礎辞書に未収録';
        dictBarMeaningEl.classList.add('is-missing');
      }
    }

    const searchTarget = (lookup && lookup.lemma) || word;
    dictBarWeblioLink.href = `https://ejje.weblio.jp/content/${encodeURIComponent(searchTarget)}`;

    dictBarStockBtn.textContent = isStocked ? '解除' : '📌追加';
    dictBarStockBtn.classList.toggle('is-stocked', isStocked);
    dictBarStockBtn.setAttribute(
      'aria-label',
      isStocked ? `${word} のストックを解除` : `${word} をストックに追加`
    );

    clearDictBarTimers();
    dictBarEl.hidden = false;
    requestAnimationFrame(() => {
      if (dictBarEl) dictBarEl.classList.add('is-visible');
    });
    scheduleDictBarAutoHide();
  }

  dictBarCloseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    hideDictBar();
  });

  dictBarSpeakBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!dictBarState) return;
    scheduleDictBarAutoHide();
    const targetWord =
      (dictBarState.lookup && dictBarState.lookup.found && dictBarState.lookup.lemma) ||
      dictBarState.word;
    const settingsNow = ctx.getSettings();
    const res = speakSingleWord(targetWord, {
      voiceURI: settingsNow.voiceURI,
      rate: 1.0,
      activeTts: tts,
    });
    if (!res.spoken && res.reason === 'busy') {
      ctx.showToast('本文の読み上げ中は単語発音をスキップしました（一時停止後に試してください）');
    }
  });

  dictBarStockBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!dictBarState) return;
    try {
      const outcome = await toggleWordStock({
        workId: work.workId,
        chapterId: chapter.chapterId,
        surface: dictBarState.surface,
        contextSentence: dictBarState.contextSentence,
        paragraphIndex: dictBarState.paragraphIndex,
      });
      const nowStocked = outcome.action === 'added';
      syncWordTokenHighlightInChapter(dictBarState.word, nowStocked);
      chapterStocks = await getChapterWordStocks(work.workId, chapter.chapterId);
      rerenderWordStockSection();
      showDictBar({
        ...dictBarState,
        isStocked: nowStocked,
      });
    } catch {
      ctx.showToast('単語ストックの更新に失敗しました', 'error');
    }
  });

  dictBarWeblioLink.addEventListener('click', (e) => {
    e.stopPropagation();
    scheduleDictBarAutoHide();
  });

  if (toggleWordMarkBtn) {
    toggleWordMarkBtn.addEventListener('click', () => {
      wordMarkEnabled = !wordMarkEnabled;
      ctx.updateSettings({ wordMarkEnabled });
      syncWordMarkUi();
    });
  }

  paragraphCards.forEach((card) => {
    const jaBtn = card.querySelector('.para-ja-toggle-btn');
    if (jaBtn) {
      jaBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleParagraph(card);
      });
    }

    card.addEventListener('click', async (e) => {
      // Do not toggle if the user is dragging to select text
      const selection = window.getSelection();
      if (selection && selection.toString().trim().length > 0) return;

      const tokenEl = e.target.closest('.word-token');
      if (tokenEl && wordMarkEnabled) {
        // Stop propagation so Japanese translation (jaPeekCount) and TTS are untouched
        e.stopPropagation();
        const surface = tokenEl.textContent || '';
        const word = tokenEl.dataset.word || '';
        const charOffset = Number(tokenEl.dataset.charOffset);
        const paragraphIdx = Number(card.getAttribute('data-paragraph-index')) || 0;
        const rawParagraph =
          (chapter.paragraphs[paragraphIdx] && chapter.paragraphs[paragraphIdx].en) || '';
        const contextSentence = extractContextSentence(
          rawParagraph,
          word,
          Number.isFinite(charOffset) ? charOffset : -1
        );

        try {
          const [outcome, lookup] = await Promise.all([
            toggleWordStock({
              workId: work.workId,
              chapterId: chapter.chapterId,
              surface,
              contextSentence,
              paragraphIndex: paragraphIdx,
            }),
            lookupWord(surface),
          ]);
          const isNowStocked = outcome.action === 'added';
          if (outcome.stock) {
            syncWordTokenHighlightInChapter(outcome.stock.word, isNowStocked);
          }
          showDictBar({
            surface,
            word: (outcome.stock && outcome.stock.word) || word,
            contextSentence,
            paragraphIndex: paragraphIdx,
            isStocked: isNowStocked,
            lookup,
          });
          chapterStocks = await getChapterWordStocks(work.workId, chapter.chapterId);
          rerenderWordStockSection();
        } catch {
          ctx.showToast('単語ストックの保存に失敗しました', 'error');
        }
        return;
      }

      toggleParagraph(card);
    });

    card.addEventListener('keydown', (e) => {
      if (e.target !== card) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleParagraph(card);
      }
    });
  });

  toggleAllJaBtn.addEventListener('click', () => {
    const nextState = !allJaShown;
    if (nextState) {
      jaPeekCount += 1;
    }
    paragraphCards.forEach((card) => {
      card.classList.toggle('is-translated', nextState);
      card.setAttribute('aria-expanded', nextState ? 'true' : 'false');
      syncParagraphJaButton(card, nextState);
    });
    syncAllJaButton();
  });

  // Reading Position Tracking & Restoration
  function getHeaderOffset() {
    const header = container.querySelector('.top-header');
    return (header ? header.getBoundingClientRect().height : 56) + 12;
  }

  function detectCurrentParagraphIndex() {
    if (paragraphCards.length === 0) return 0;
    const threshold = getHeaderOffset() + 8;
    let bestIndex = 0;
    for (let i = 0; i < paragraphCards.length; i += 1) {
      const rect = paragraphCards[i].getBoundingClientRect();
      if (rect.bottom > threshold) {
        bestIndex = i;
        break;
      }
      bestIndex = i;
    }
    return bestIndex;
  }

  let savePosTimer = null;
  let lastSavedKey = '';
  let isDisposed = false;

  function flushReadingPosition() {
    if (isDisposed) return;
    const pIdx = detectCurrentParagraphIndex();
    const y = window.scrollY || window.pageYOffset || 0;
    const key = `${pIdx}:${Math.round(y / 20)}`;
    if (key === lastSavedKey) return;
    lastSavedKey = key;
    saveReadingPosition(work.workId, chapter.chapterId, pIdx, y).catch(() => {});
  }

  function onScroll() {
    if (savePosTimer) clearTimeout(savePosTimer);
    savePosTimer = setTimeout(() => {
      flushReadingPosition();
    }, 350);
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      pauseReadingTimer();
      if (tts) tts.setBackgrounded(true);
      flushReadingPosition();
    } else if (document.visibilityState === 'visible') {
      resumeReadingTimer();
      if (tts) tts.setBackgrounded(false);
    }
  }

  function onPageHide() {
    pauseReadingTimer();
    if (tts) tts.setBackgrounded(true);
    flushReadingPosition();
  }

  function onPageShow() {
    resumeReadingTimer();
    if (tts) tts.setBackgrounded(false);
  }

  // TTS Controller
  const playBtn = container.querySelector('#tts-play-btn');
  const prevTtsBtn = container.querySelector('#tts-prev-btn');
  const nextTtsBtn = container.querySelector('#tts-next-btn');
  const stopTtsBtn = container.querySelector('#tts-stop-btn');
  const progressLabel = container.querySelector('#tts-progress-label');
  const speedBtns = Array.from(container.querySelectorAll('[data-tts-rate]'));

  const initialParagraphIdx =
    savedPosition && savedPosition.paragraphIndex < chapter.paragraphs.length
      ? savedPosition.paragraphIndex
      : 0;

  let lastHighlightedIndex = -1;

  tts = new TtsController({
    rate: currentSettings.speechRate,
    voiceURI: currentSettings.voiceURI,
    onStateChange: (state) => {
      if (!state.supported) {
        const inner = container.querySelector('#tts-bar-inner');
        if (inner) {
          inner.innerHTML =
            '<div class="tts-unsupported">このブラウザは音声読み上げ（Web Speech API）に対応していません</div>';
        }
        return;
      }

      const isPlaying = state.status === 'playing';
      playBtn.innerHTML = isPlaying ? ICONS.pause : ICONS.play;
      playBtn.setAttribute(
        'aria-label',
        isPlaying ? '読み上げを一時停止' : '読み上げを再生'
      );

      const displayNum = state.total > 0 ? state.currentIndex + 1 : 0;
      progressLabel.textContent = `${displayNum}/${state.total}`;

      paragraphCards.forEach((el, idx) => {
        const active =
          (state.status === 'playing' || state.status === 'paused') &&
          idx === state.currentIndex;
        el.classList.toggle('is-speaking', active);
      });

      if (
        state.status === 'playing' &&
        state.currentIndex !== lastHighlightedIndex &&
        paragraphCards[state.currentIndex]
      ) {
        lastHighlightedIndex = state.currentIndex;
        const target = paragraphCards[state.currentIndex];
        const rect = target.getBoundingClientRect();
        const topSafe = getHeaderOffset() + 8;
        const bottomSafe = window.innerHeight - 96;
        if (rect.top < topSafe || rect.bottom > bottomSafe) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } else if (state.status === 'idle') {
        lastHighlightedIndex = -1;
      }
    },
  });

  tts.setParagraphs(
    chapter.paragraphs.map((p) => p.en),
    initialParagraphIdx
  );

  const unsubscribeSettings = ctx.onSettingsChange((nextSettings) => {
    if (nextSettings.voiceURI !== tts.voiceURI) {
      tts.setVoiceURI(nextSettings.voiceURI);
    }
  });

  const unsubscribePreview = ctx.onBeforePreview(() => {
    if (tts.status === 'playing') {
      tts.pause();
    }
  });

  if (tts.supported) {
    let userSteppedTts = false;
    playBtn.addEventListener('click', () => {
      if (tts.status === 'idle') {
        const startIdx = userSteppedTts
          ? tts.currentIndex
          : detectCurrentParagraphIndex();
        userSteppedTts = false;
        tts.play(startIdx);
      } else {
        tts.togglePlayPause();
      }
    });
    prevTtsBtn.addEventListener('click', () => {
      userSteppedTts = true;
      tts.step(-1);
    });
    nextTtsBtn.addEventListener('click', () => {
      userSteppedTts = true;
      tts.step(1);
    });
    stopTtsBtn.addEventListener('click', () => {
      userSteppedTts = false;
      tts.stop();
    });

    speedBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const rate = Number(btn.getAttribute('data-tts-rate'));
        ctx.updateSettings({ speechRate: rate });
        tts.setRate(rate);
        speedBtns.forEach((b) => {
          const active = Number(b.getAttribute('data-tts-rate')) === rate;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      });
    });
  }

  // Navigation Handlers
  const navigateBackToEpisodes = () => {
    flushReadingPosition();
    ctx.navigate(`#work/${encodeURIComponent(work.workId)}`);
  };

  container
    .querySelector('#back-to-episodes-btn')
    .addEventListener('click', navigateBackToEpisodes);
  container
    .querySelector('#footer-list-btn')
    .addEventListener('click', navigateBackToEpisodes);
  container
    .querySelector('#open-settings-btn')
    .addEventListener('click', () => ctx.openSettingsModal());

  const prevBtn = container.querySelector('#prev-chapter-btn');
  if (prevBtn && prevChapter) {
    prevBtn.addEventListener('click', () => {
      flushReadingPosition();
      ctx.navigate(
        `#reader/${encodeURIComponent(work.workId)}/${encodeURIComponent(prevChapter.chapterId)}`
      );
    });
  }

  const nextBtn = container.querySelector('#next-chapter-btn');
  if (nextBtn && nextChapter) {
    nextBtn.addEventListener('click', async () => {
      if (!isRead && !manualUnreadOverride) {
        await applyReadState(true, { silent: true });
      }
      flushReadingPosition();
      ctx.navigate(
        `#reader/${encodeURIComponent(work.workId)}/${encodeURIComponent(nextChapter.chapterId)}`
      );
    });
  }

  // Restore scroll / paragraph position before enabling auto-read observer
  let observer = null;
  let observerTimer = null;

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (isDisposed) return;

      if (savedPosition && savedPosition.paragraphIndex > 0 && paragraphCards[savedPosition.paragraphIndex]) {
        const target = paragraphCards[savedPosition.paragraphIndex];
        const y = target.getBoundingClientRect().top + window.scrollY - getHeaderOffset();
        window.scrollTo({ top: Math.max(0, y), behavior: 'auto' });
        ctx.showToast(`前回の位置（段落 ${savedPosition.paragraphIndex + 1}）から再開しました`);
      } else if (savedPosition && savedPosition.scrollY > 40) {
        window.scrollTo({ top: savedPosition.scrollY, behavior: 'auto' });
      } else {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }

      window.addEventListener('scroll', onScroll, { passive: true });
      document.addEventListener('visibilitychange', onVisibilityChange);
      window.addEventListener('pagehide', onPageHide);
      window.addEventListener('pageshow', onPageShow);

      // Attach IntersectionObserver after layout & initial jump settle
      observerTimer = setTimeout(() => {
        if (isDisposed) return;
        const sentinel = container.querySelector('#read-end-sentinel');
        if (!sentinel || typeof IntersectionObserver !== 'function') return;

        observer = new IntersectionObserver(
          (entries) => {
            if (isDisposed || isRead || manualUnreadOverride) return;
            for (const entry of entries) {
              if (entry.isIntersecting) {
                applyReadState(true, { manual: false });
                break;
              }
            }
          },
          { rootMargin: '0px 0px -60px 0px', threshold: 0.1 }
        );
        observer.observe(sentinel);
      }, 350);
    });
  });

  // Cleanup when leaving Reader View
  return () => {
    pauseReadingTimer();
    flushReadingPosition();
    isDisposed = true;
    clearDictBarTimers();
    if (savePosTimer) clearTimeout(savePosTimer);
    if (observerTimer) clearTimeout(observerTimer);
    if (observer) observer.disconnect();
    window.removeEventListener('scroll', onScroll);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
    unsubscribeSettings();
    unsubscribePreview();
    tts.destroy();
  };
}
