import {
  getAllWorksWithProgress,
  getWork,
  getProgress,
  importWork,
  deleteWork,
  markChapterOpened,
  setChapterRead,
  saveReadingPosition,
} from './db.js';
import { readJsonFile, parseAndValidateWorkJson } from './importer.js';
import { TtsController } from './tts.js';
import { VALID_RATES } from './settings.js';
import {
  countChapterWords,
  countWorkWords,
  formatWordCount,
  getMilestoneProgress,
} from './wordCount.js';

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
};

/* =========================================================
 * 1. Library View
 * ========================================================= */
export async function renderLibraryView(container, ctx) {
  const items = await getAllWorksWithProgress();

  const itemsWithWords = items.map(({ work, progress }) => ({
    work,
    progress,
    wordStats: countWorkWords(work, progress.readChapterIds),
  }));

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

  const worksHtml =
    itemsWithWords.length === 0
      ? `
        <div class="empty-state">
          <div class="empty-icon">${ICONS.book}</div>
          <h2 class="empty-title">作品がまだ登録されていません</h2>
          <p class="empty-desc">
            上の「JSONファイルを読み込む」ボタンから、作品データ（.json）をインポートしてください。<br>
            データはこの端末のブラウザ内に保存され、オフラインでも閲覧できます。
          </p>
        </div>
      `
      : `
        <div class="work-list">
          ${itemsWithWords
            .map(({ work, progress, wordStats }) => {
              const total = work.chapters.length;
              const chapterIdSet = new Set(work.chapters.map((c) => c.chapterId));
              const readCount = progress.readChapterIds.filter((id) =>
                chapterIdSet.has(id)
              ).length;
              const percent = total > 0 ? Math.round((readCount / total) * 100) : 0;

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
                    <div class="progress-track" aria-hidden="true">
                      <div class="progress-fill" style="width: ${percent}%"></div>
                    </div>
                  </button>
                  <button
                    type="button"
                    class="work-delete-btn"
                    data-delete-work="${escapeHtml(work.workId)}"
                    data-delete-title="${escapeHtml(work.title)}"
                    aria-label="${escapeHtml(work.title)} を削除"
                  >
                    ${ICONS.trash}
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
        <button type="button" class="icon-btn" id="open-settings-btn" aria-label="表示設定">Aa</button>
      </div>
    </header>

    <main class="page-content">
      <section class="import-bar">
        <input type="file" id="json-file-input" accept=".json,application/json" multiple hidden>
        <button type="button" class="btn btn-primary btn-block" id="import-json-btn">
          ${ICONS.upload}
          <span>JSONファイルを読み込む</span>
        </button>
        <p class="import-hint">同じ workId のJSONを再読み込みすると、しおり・既読履歴を保持したままチャプターを更新します。</p>
      </section>

      ${wordSummaryHtml}

      <section aria-label="登録済み作品一覧">
        ${worksHtml}
      </section>
    </main>
  `;

  container
    .querySelector('#open-settings-btn')
    .addEventListener('click', () => ctx.openSettingsModal());

  const fileInput = container.querySelector('#json-file-input');
  container
    .querySelector('#import-json-btn')
    .addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', async (event) => {
    const files = Array.from(event.target.files || []);
    fileInput.value = '';
    if (files.length === 0) return;

    let successMessages = [];
    for (const file of files) {
      try {
        const text = await readJsonFile(file);
        const parsed = parseAndValidateWorkJson(text);
        const result = await importWork(parsed);
        if (result.mode === 'merged') {
          successMessages.push(
            `「${result.work.title}」を更新（追加 ${result.addedCount} 話 / 更新 ${result.updatedCount} 話）`
          );
        } else {
          successMessages.push(
            `「${result.work.title}」を登録（全 ${result.totalChapters} 話）`
          );
        }
      } catch (err) {
        ctx.showToast(`${file.name}: ${err.message || '読み込みに失敗しました'}`, 'error');
      }
    }

    if (successMessages.length > 0) {
      ctx.showToast(successMessages.join(' / '), 'success');
      await renderLibraryView(container, ctx);
    }
  });

  container.querySelectorAll('[data-open-work]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const workId = btn.getAttribute('data-open-work');
      ctx.navigate(`#work/${encodeURIComponent(workId)}`);
    });
  });

  container.querySelectorAll('[data-delete-work]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const workId = btn.getAttribute('data-delete-work');
      const title = btn.getAttribute('data-delete-title');
      const confirmed = await ctx.confirmAction(
        `「${title}」と閲覧履歴をこの端末から削除しますか？この操作は取り消せません。`
      );
      if (!confirmed) return;

      await deleteWork(workId);
      ctx.showToast(`「${title}」を削除しました`);
      await renderLibraryView(container, ctx);
    });
  });

  return () => {};
}

/* =========================================================
 * 2. Episode List View
 * ========================================================= */
export async function renderEpisodeListView(container, ctx, workId) {
  const [work, progress] = await Promise.all([getWork(workId), getProgress(workId)]);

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
      const toggledWords = workWords.chapterWordMap.get(chapterId) || 0;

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

/* =========================================================
 * 3. Reader View
 * ========================================================= */
export async function renderReaderView(container, ctx, workId, chapterId) {
  const [work, initialProgress] = await Promise.all([
    getWork(workId),
    getProgress(workId),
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

  const savedPosition = initialProgress.chapterPositions[chapter.chapterId] || null;
  let isRead = initialProgress.readChapterIds.includes(chapter.chapterId);
  let manualUnreadOverride = false;
  let allJaShown = false;

  // Record that this chapter was opened
  await markChapterOpened(work.workId, chapter.chapterId);

  const paragraphsHtml = chapter.paragraphs
    .map(
      (p, idx) => `
      <div class="paragraph-card" data-paragraph-index="${idx}" role="button" tabindex="0" aria-expanded="false">
        <p class="paragraph-en">${escapeHtml(p.en)}</p>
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

  const currentSettings = ctx.getSettings();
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
        <button type="button" class="pill-toggle-btn" id="toggle-all-ja-btn" aria-pressed="false">全訳 OFF</button>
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
          <p class="reader-tap-guide">英文をタップすると直下に日本語訳を表示します</p>
        </div>

        <div class="paragraph-list" id="paragraph-list">
          ${paragraphsHtml}
        </div>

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

  async function applyReadState(nextRead, { manual = false, silent = false } = {}) {
    if (isRead === nextRead) return;
    isRead = nextRead;
    if (manual) {
      manualUnreadOverride = !nextRead;
    }
    syncReadUi();
    await setChapterRead(work.workId, chapter.chapterId, nextRead);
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

  // Paragraph tap toggle & All-JA toggle
  const paragraphCards = Array.from(container.querySelectorAll('.paragraph-card'));
  const toggleAllJaBtn = container.querySelector('#toggle-all-ja-btn');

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
    syncAllJaButton();
  }

  paragraphCards.forEach((card) => {
    card.addEventListener('click', () => {
      // Do not toggle if the user is dragging to select text
      const selection = window.getSelection();
      if (selection && selection.toString().trim().length > 0) return;
      toggleParagraph(card);
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleParagraph(card);
      }
    });
  });

  toggleAllJaBtn.addEventListener('click', () => {
    const nextState = !allJaShown;
    paragraphCards.forEach((card) => {
      card.classList.toggle('is-translated', nextState);
      card.setAttribute('aria-expanded', nextState ? 'true' : 'false');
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
      flushReadingPosition();
    }
  }

  function onPageHide() {
    flushReadingPosition();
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

  const tts = new TtsController({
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
    flushReadingPosition();
    isDisposed = true;
    if (savePosTimer) clearTimeout(savePosTimer);
    if (observerTimer) clearTimeout(observerTimer);
    if (observer) observer.disconnect();
    window.removeEventListener('scroll', onScroll);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
    unsubscribeSettings();
    unsubscribePreview();
    tts.destroy();
  };
}
