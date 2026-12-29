import {
  getAllWorksWithProgress,
  getAggregatedVocabulary,
  saveWordNote,
  deleteWordStocksByWord,
} from './db.js';
import { speakSingleWord } from './tts.js';
import {
  highlightWordInSentenceHtml,
  maskWordInSentenceHtml,
} from './wordCount.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ICONS = {
  back: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`,
  close: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`,
  volume: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
  cards: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="14" height="14" rx="2"/><path d="M7 6V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2"/></svg>`,
  shuffle: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>`,
};

export function filterAndSortVocabulary(items, {
  sortBy = 'count',
  status = 'unmastered',
  workId = 'all',
  onlyMulti = false,
  query = '',
} = {}) {
  const q = String(query || '').trim().toLowerCase();

  const filtered = (items || []).filter((item) => {
    if (status === 'unmastered' && item.mastered) return false;
    if (status === 'mastered' && !item.mastered) return false;
    if (workId !== 'all' && !(item.workIds || []).includes(workId)) return false;
    if (onlyMulti && item.count < 2) return false;
    if (q) {
      const hay = `${item.word} ${item.displayWord} ${item.meaning} ${item.vocabMeaning || ''} ${item.dictMeaning || ''} ${item.autoMeaning || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  if (sortBy === 'latest') {
    sorted.sort((a, b) => {
      const t = String(b.latestAt || '').localeCompare(String(a.latestAt || ''));
      if (t !== 0) return t;
      return a.word.localeCompare(b.word);
    });
  } else if (sortBy === 'alpha') {
    sorted.sort((a, b) => a.word.localeCompare(b.word));
  } else {
    // Default: count desc, then latestAt desc, then word asc
    sorted.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      const t = String(b.latestAt || '').localeCompare(String(a.latestAt || ''));
      if (t !== 0) return t;
      return a.word.localeCompare(b.word);
    });
  }

  return sorted;
}

export function reinsertFlashcard(deck, currentIndex, item, offset = 4) {
  const nextDeck = [...deck];
  const insertAt = Math.min(nextDeck.length, currentIndex + 1 + offset);
  nextDeck.splice(insertAt, 0, item);
  return nextDeck;
}

function shuffleArray(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildDictLinksHtml(word) {
  const encoded = encodeURIComponent(word);
  return `
    <div class="stock-dict-links">
      <a href="https://ejje.weblio.jp/content/${encoded}" target="_blank" rel="noopener noreferrer" class="dict-link-chip">Weblio</a>
      <a href="https://eow.alc.co.jp/search?q=${encoded}" target="_blank" rel="noopener noreferrer" class="dict-link-chip">英辞郎</a>
      <a href="https://translate.google.com/?sl=en&tl=ja&text=${encoded}" target="_blank" rel="noopener noreferrer" class="dict-link-chip">Google翻訳</a>
    </div>
  `;
}

function formatOccurrenceSource(occ) {
  const chLabel = occ.chapterNumber
    ? `第${occ.chapterNumber}話 ${occ.chapterTitle}`
    : occ.chapterTitle;
  return `${occ.workTitle} / ${chLabel}`;
}

export async function renderVocabView(container, ctx) {
  const [worksWithProgress, initialVocab] = await Promise.all([
    getAllWorksWithProgress(),
    getAggregatedVocabulary(),
  ]);

  const workOptions = worksWithProgress.map(({ work }) => ({
    workId: work.workId,
    title: work.title,
  }));

  let allVocab = initialVocab;

  const filters = {
    sortBy: 'count',
    status: 'unmastered',
    workId: 'all',
    onlyMulti: false,
    query: '',
  };
  let deckLimit = 50; // 50 or Infinity ('all')

  // Flashcard session state
  let fcActive = false;
  let fcShuffled = false;
  let fcBaseItems = [];
  let fcDeck = [];
  let fcIndex = 0;
  let fcShowAnswer = false;
  let fcShowHint = false;
  let fcReviewedUnique = new Set();
  let fcNewlyMastered = new Set();

  function speakWordStandard(word) {
    const settingsNow = ctx.getSettings();
    const res = speakSingleWord(word, {
      voiceURI: settingsNow.voiceURI,
      rate: 1.0,
    });
    if (!res.spoken && res.reason === 'unsupported') {
      ctx.showToast('このブラウザは音声読み上げに対応していません', 'error');
    }
  }

  function updateItemInMemory(word, patch) {
    const item = allVocab.find((v) => v.word === word);
    if (item) {
      Object.assign(item, patch);
    }
    return item;
  }

  function buildSummaryHtml(filteredList) {
    const totalUnique = allVocab.length;
    const unmasteredCount = allVocab.filter((v) => !v.mastered).length;
    const multiCount = allVocab.filter((v) => v.count >= 2).length;
    const deckCount =
      deckLimit === Infinity ? filteredList.length : Math.min(filteredList.length, deckLimit);

    const limitToggleHtml =
      filteredList.length > 50
        ? `
          <div class="vocab-limit-row">
            <span class="vocab-limit-label">出題上限：</span>
            <button type="button" class="vocab-limit-chip ${deckLimit === 50 ? 'is-active' : ''}" data-deck-limit="50">最大50語</button>
            <button type="button" class="vocab-limit-chip ${deckLimit === Infinity ? 'is-active' : ''}" data-deck-limit="all">全${filteredList.length}語</button>
          </div>
        `
        : '';

    return `
      <section class="vocab-summary-card" aria-label="単語帳サマリー">
        <div class="vocab-summary-stats">
          <div class="vocab-stat-box">
            <span class="vocab-stat-num">${totalUnique}</span>
            <span class="vocab-stat-label">登録語数</span>
          </div>
          <div class="vocab-stat-box">
            <span class="vocab-stat-num is-accent">${unmasteredCount}</span>
            <span class="vocab-stat-label">未習得</span>
          </div>
          <div class="vocab-stat-box">
            <span class="vocab-stat-num is-multi">${multiCount}</span>
            <span class="vocab-stat-label">2回以上</span>
          </div>
        </div>
        <button
          type="button"
          class="btn btn-primary btn-block vocab-fc-launch-btn"
          id="launch-flashcards-btn"
          ${deckCount === 0 ? 'disabled' : ''}
        >
          ${ICONS.cards}
          <span>フラッシュカードで復習（${deckCount} 語）</span>
        </button>
        ${limitToggleHtml}
      </section>
    `;
  }

  function buildVocabCardHtml(item) {
    const latestOcc = item.occurrences[0] || null;
    const extraOccs = item.occurrences.slice(1);
    const hasAutoMeaning = !item.meaning && Boolean(item.autoMeaning);
    const autoSourceLabel =
      item.autoSource === 'vocab'
        ? '話末'
        : item.autoSource === 'dict'
          ? '辞書'
          : '候補';
    const placeholder = hasAutoMeaning
      ? '手動メモで上書き入力...'
      : '訳メモを入力...';

    const extraExamplesHtml =
      extraOccs.length > 0
        ? `
          <details class="vocab-more-examples">
            <summary class="vocab-more-summary">他 ${extraOccs.length} 件の例文を見る</summary>
            <ul class="vocab-occ-list">
              ${extraOccs
                .map(
                  (occ) => `
                  <li class="vocab-occ-item">
                    <span class="vocab-occ-source">${escapeHtml(formatOccurrenceSource(occ))}</span>
                    ${
                      occ.contextSentence
                        ? `<p class="stock-context">${highlightWordInSentenceHtml(occ.contextSentence, item.word)}</p>`
                        : ''
                    }
                  </li>
                `
                )
                .join('')}
            </ul>
          </details>
        `
        : '';

    return `
      <article class="vocab-card ${item.mastered ? 'is-mastered' : ''}" data-vocab-word="${escapeHtml(item.word)}">
        <div class="vocab-card-top">
          <div class="vocab-card-word-group">
            <button
              type="button"
              class="stock-word-btn vocab-word-btn"
              data-speak-vocab="${escapeHtml(item.word)}"
              aria-label="${escapeHtml(item.word)} を発音する"
            >
              <span class="stock-word-text">${escapeHtml(item.word)}</span>
              <span class="stock-word-speaker" aria-hidden="true">${ICONS.volume}</span>
            </button>
            <span class="vocab-count-badge ${item.count >= 2 ? 'is-multi' : ''}">×${item.count}</span>
          </div>
          <button
            type="button"
            class="vocab-master-btn ${item.mastered ? 'is-mastered' : ''}"
            data-toggle-master="${escapeHtml(item.word)}"
            aria-pressed="${item.mastered ? 'true' : 'false'}"
          >
            ${ICONS.check}
            <span>${item.mastered ? '覚えた' : '未習得'}</span>
          </button>
        </div>

        <div class="vocab-memo-wrap">
          ${
            hasAutoMeaning
              ? `
                <div class="vocab-auto-meaning-row">
                  <span class="meaning-source-badge ${item.autoSource === 'dict' ? 'is-dict' : ''}">${autoSourceLabel}</span>
                  <span class="vocab-auto-meaning-text">${escapeHtml(item.autoMeaning)}</span>
                </div>
              `
              : ''
          }
          <input
            type="text"
            class="vocab-memo-input"
            data-memo-word="${escapeHtml(item.word)}"
            value="${escapeHtml(item.meaning)}"
            placeholder="${escapeHtml(placeholder)}"
            aria-label="${escapeHtml(item.word)} の訳メモ"
          >
        </div>

        ${
          latestOcc
            ? `
              <div class="vocab-latest-occ">
                <span class="vocab-occ-source">${escapeHtml(formatOccurrenceSource(latestOcc))}</span>
                ${
                  latestOcc.contextSentence
                    ? `<p class="stock-context">${highlightWordInSentenceHtml(latestOcc.contextSentence, item.word)}</p>`
                    : ''
                }
              </div>
            `
            : ''
        }

        ${extraExamplesHtml}

        <div class="vocab-card-footer">
          ${buildDictLinksHtml(item.word)}
          <button
            type="button"
            class="vocab-delete-all-btn"
            data-delete-all-word="${escapeHtml(item.word)}"
            aria-label="${escapeHtml(item.word)} の全ストックを削除"
            title="この単語の全ストックを削除"
          >
            ${ICONS.trash}
            <span>削除</span>
          </button>
        </div>
      </article>
    `;
  }

  function buildListBodyHtml(filteredList) {
    if (allVocab.length === 0) {
      return `
        <div class="empty-state">
          <h2 class="empty-title">まだ単語がストックされていません</h2>
          <p class="empty-desc">
            リーダー画面で英文中の気になる単語をタップすると、ここに自動で集約されます。
          </p>
        </div>
      `;
    }

    if (filteredList.length === 0) {
      return `
        <div class="empty-state">
          <h2 class="empty-title">条件に一致する単語がありません</h2>
          <p class="empty-desc">フィルタや検索条件を変更してみてください。</p>
        </div>
      `;
    }

    return `
      <div class="vocab-card-list">
        ${filteredList.map(buildVocabCardHtml).join('')}
      </div>
    `;
  }

  function renderListShell() {
    const filteredList = filterAndSortVocabulary(allVocab, filters);

    const workOptionsHtml = [
      `<option value="all" ${filters.workId === 'all' ? 'selected' : ''}>全作品</option>`,
      ...workOptions.map(
        (w) =>
          `<option value="${escapeHtml(w.workId)}" ${filters.workId === w.workId ? 'selected' : ''}>${escapeHtml(w.title)}</option>`
      ),
    ].join('');

    container.innerHTML = `
      <header class="top-header">
        <button type="button" class="icon-btn" id="back-to-library-btn" aria-label="ライブラリへ戻る">
          ${ICONS.back}
        </button>
        <h1 class="header-title">マイ単語帳</h1>
        <div class="header-actions">
          <button type="button" class="icon-btn" id="open-settings-btn" aria-label="表示設定">Aa</button>
        </div>
      </header>

      <main class="page-content">
        <div id="vocab-summary-host">
          ${buildSummaryHtml(filteredList)}
        </div>

        <section class="vocab-controls" aria-label="フィルタと並び替え">
          <div class="vocab-controls-row">
            <select id="vocab-sort-select" class="vocab-select" aria-label="並び替え">
              <option value="count" ${filters.sortBy === 'count' ? 'selected' : ''}>出現回数が多い順</option>
              <option value="latest" ${filters.sortBy === 'latest' ? 'selected' : ''}>新着順</option>
              <option value="alpha" ${filters.sortBy === 'alpha' ? 'selected' : ''}>A–Z順</option>
            </select>
            <select id="vocab-status-select" class="vocab-select" aria-label="習得状態フィルタ">
              <option value="unmastered" ${filters.status === 'unmastered' ? 'selected' : ''}>未習得のみ</option>
              <option value="all" ${filters.status === 'all' ? 'selected' : ''}>すべて</option>
              <option value="mastered" ${filters.status === 'mastered' ? 'selected' : ''}>覚えたのみ</option>
            </select>
          </div>
          <div class="vocab-controls-row">
            <select id="vocab-work-select" class="vocab-select" aria-label="作品フィルタ">
              ${workOptionsHtml}
            </select>
            <button
              type="button"
              id="vocab-multi-toggle"
              class="vocab-chip-toggle ${filters.onlyMulti ? 'is-active' : ''}"
              aria-pressed="${filters.onlyMulti ? 'true' : 'false'}"
            >2回以上のみ</button>
          </div>
          <input
            type="search"
            id="vocab-search-input"
            class="vocab-search-input"
            value="${escapeHtml(filters.query)}"
            placeholder="単語・訳メモを検索..."
            aria-label="単語や訳メモを検索"
          >
        </section>

        <section id="vocab-list-host" aria-label="単語一覧">
          ${buildListBodyHtml(filteredList)}
        </section>
      </main>
    `;

    container
      .querySelector('#back-to-library-btn')
      .addEventListener('click', () => ctx.navigate('#library'));

    container
      .querySelector('#open-settings-btn')
      .addEventListener('click', () => ctx.openSettingsModal());

    container
      .querySelector('#vocab-sort-select')
      .addEventListener('change', (e) => {
        filters.sortBy = e.target.value;
        refreshListSections();
      });

    container
      .querySelector('#vocab-status-select')
      .addEventListener('change', (e) => {
        filters.status = e.target.value;
        refreshListSections();
      });

    container
      .querySelector('#vocab-work-select')
      .addEventListener('change', (e) => {
        filters.workId = e.target.value;
        refreshListSections();
      });

    const multiBtn = container.querySelector('#vocab-multi-toggle');
    multiBtn.addEventListener('click', () => {
      filters.onlyMulti = !filters.onlyMulti;
      multiBtn.classList.toggle('is-active', filters.onlyMulti);
      multiBtn.setAttribute('aria-pressed', filters.onlyMulti ? 'true' : 'false');
      refreshListSections();
    });

    container
      .querySelector('#vocab-search-input')
      .addEventListener('input', (e) => {
        filters.query = e.target.value;
        refreshListSections();
      });

    bindSummaryEvents();
    bindListCardEvents();
  }

  function refreshListSections() {
    const filteredList = filterAndSortVocabulary(allVocab, filters);
    const summaryHost = container.querySelector('#vocab-summary-host');
    const listHost = container.querySelector('#vocab-list-host');
    if (summaryHost) summaryHost.innerHTML = buildSummaryHtml(filteredList);
    if (listHost) listHost.innerHTML = buildListBodyHtml(filteredList);
    bindSummaryEvents();
    bindListCardEvents();
  }

  function bindSummaryEvents() {
    const launchBtn = container.querySelector('#launch-flashcards-btn');
    if (launchBtn) {
      launchBtn.addEventListener('click', () => {
        const filteredList = filterAndSortVocabulary(allVocab, filters);
        const sliced =
          deckLimit === Infinity ? filteredList : filteredList.slice(0, deckLimit);
        if (sliced.length === 0) return;
        startFlashcards(sliced);
      });
    }

    container.querySelectorAll('[data-deck-limit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-deck-limit');
        deckLimit = val === 'all' ? Infinity : 50;
        refreshListSections();
      });
    });
  }

  function bindListCardEvents() {
    const listHost = container.querySelector('#vocab-list-host');
    if (!listHost) return;

    listHost.querySelectorAll('[data-speak-vocab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        speakWordStandard(btn.getAttribute('data-speak-vocab'));
      });
    });

    listHost.querySelectorAll('[data-toggle-master]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const word = btn.getAttribute('data-toggle-master');
        const current = allVocab.find((v) => v.word === word);
        if (!current) return;
        const nextMastered = !current.mastered;
        const saved = await saveWordNote({ word, mastered: nextMastered });
        updateItemInMemory(word, { mastered: saved.mastered });
        ctx.showToast(nextMastered ? `「${word}」を覚えたにしました` : `「${word}」を未習得に戻しました`, 'micro');
        refreshListSections();
      });
    });

    listHost.querySelectorAll('[data-memo-word]').forEach((input) => {
      const saveMemo = async () => {
        const word = input.getAttribute('data-memo-word');
        const current = allVocab.find((v) => v.word === word);
        const nextValue = input.value.trim();
        if (current && current.meaning === nextValue) return;

        const saved = await saveWordNote({ word, meaning: nextValue });
        updateItemInMemory(word, { meaning: saved.meaning });
        ctx.showToast('メモを保存しました', 'micro');

        const card = input.closest('.vocab-card');
        const autoRow = card ? card.querySelector('.vocab-auto-meaning-row') : null;
        if (autoRow && saved.meaning) {
          autoRow.remove();
        }
      };

      input.addEventListener('blur', saveMemo);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          input.blur();
        }
      });
    });

    listHost.querySelectorAll('[data-apply-auto-word]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const word = btn.getAttribute('data-apply-auto-word');
        const autoText = btn.getAttribute('data-apply-auto-text') || '';
        const saved = await saveWordNote({ word, meaning: autoText });
        updateItemInMemory(word, { meaning: saved.meaning });
        ctx.showToast('候補をメモに保存しました', 'micro');
        refreshListSections();
      });
    });

    listHost.querySelectorAll('[data-delete-all-word]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const word = btn.getAttribute('data-delete-all-word');
        const confirmed = await ctx.confirmAction(
          `「${word}」のストック履歴を全作品から削除しますか？`
        );
        if (!confirmed) return;

        await deleteWordStocksByWord(word);
        allVocab = allVocab.filter((v) => v.word !== word);
        ctx.showToast(`「${word}」のストックを削除しました`);
        refreshListSections();
      });
    });
  }

  /* ---------- Flashcard Mode ---------- */
  function startFlashcards(items) {
    fcBaseItems = [...items];
    fcDeck = fcShuffled ? shuffleArray(fcBaseItems) : [...fcBaseItems];
    fcIndex = 0;
    fcShowAnswer = false;
    fcShowHint = false;
    fcReviewedUnique = new Set();
    fcNewlyMastered = new Set();
    fcActive = true;
    renderFlashcardScreen();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  async function closeFlashcards() {
    fcActive = false;
    allVocab = await getAggregatedVocabulary();
    renderListShell();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function renderFlashcardScreen() {
    const isFinished = fcIndex >= fcDeck.length;

    if (isFinished) {
      container.innerHTML = `
        <header class="top-header">
          <h1 class="header-title">フラッシュカード完了</h1>
          <div class="header-actions">
            <button type="button" class="icon-btn" id="fc-close-btn" aria-label="閉じる">
              ${ICONS.close}
            </button>
          </div>
        </header>

        <main class="page-content fc-page-content">
          <section class="fc-result-card">
            <div class="fc-result-badge">復習完了！</div>
            <h2 class="fc-result-title">お疲れさまでした</h2>
            <div class="fc-result-stats">
              <div class="fc-result-stat">
                <strong class="fc-result-num">${fcReviewedUnique.size}</strong>
                <span class="fc-result-label">確認した語数</span>
              </div>
              <div class="fc-result-stat">
                <strong class="fc-result-num is-success">${fcNewlyMastered.size}</strong>
                <span class="fc-result-label">新しく覚えた語</span>
              </div>
            </div>
            <div class="fc-result-actions">
              <button type="button" class="btn btn-primary btn-block" id="fc-restart-btn">もう一度回す</button>
              <button type="button" class="btn btn-secondary btn-block" id="fc-back-list-btn">一覧に戻る</button>
            </div>
          </section>
        </main>
      `;

      container.querySelector('#fc-close-btn').addEventListener('click', closeFlashcards);
      container.querySelector('#fc-back-list-btn').addEventListener('click', closeFlashcards);
      container.querySelector('#fc-restart-btn').addEventListener('click', () => {
        startFlashcards(fcBaseItems);
      });
      return;
    }

    const currentItem = fcDeck[fcIndex];
    const latestOcc = currentItem.occurrences[0] || null;
    const progressText = `${fcIndex + 1} / ${fcDeck.length}`;

    const hintBlockHtml =
      fcShowHint && latestOcc && latestOcc.contextSentence
        ? `
          <div class="fc-hint-box">
            <span class="fc-hint-label">ヒント例文</span>
            <p class="fc-hint-sentence">${maskWordInSentenceHtml(latestOcc.contextSentence, currentItem.word)}</p>
          </div>
        `
        : '';

    const fcAutoLabel =
      currentItem.autoSource === 'vocab'
        ? '話末'
        : currentItem.autoSource === 'dict'
          ? '辞書'
          : '自動候補';
    const meaningDisplayHtml = currentItem.meaning
      ? `<p class="fc-meaning-text">${escapeHtml(currentItem.meaning)}</p>`
      : currentItem.autoMeaning
        ? `
          <p class="fc-meaning-text">
            <span class="meaning-source-badge ${currentItem.autoSource === 'dict' ? 'is-dict' : ''}">${fcAutoLabel}</span>
            <span>${escapeHtml(currentItem.autoMeaning)}</span>
          </p>
        `
        : `<p class="fc-meaning-empty">基礎辞書に未収録（下の欄から訳メモを追記できます）</p>`;

    const examplesListHtml =
      currentItem.occurrences.length > 0
        ? `
          <div class="fc-examples-block">
            <span class="fc-section-label">遭遇した例文（${currentItem.occurrences.length} 件）</span>
            <ul class="vocab-occ-list">
              ${currentItem.occurrences
                .map(
                  (occ) => `
                  <li class="vocab-occ-item">
                    <span class="vocab-occ-source">${escapeHtml(formatOccurrenceSource(occ))}</span>
                    ${
                      occ.contextSentence
                        ? `<p class="stock-context">${highlightWordInSentenceHtml(occ.contextSentence, currentItem.word)}</p>`
                        : ''
                    }
                  </li>
                `
                )
                .join('')}
            </ul>
          </div>
        `
        : '';

    container.innerHTML = `
      <header class="top-header">
        <span class="fc-progress-pill">${progressText}</span>
        <div class="header-actions">
          <button
            type="button"
            class="pill-toggle-btn pill-toggle-compact"
            id="fc-order-toggle-btn"
            aria-pressed="${fcShuffled ? 'true' : 'false'}"
          >
            ${ICONS.shuffle}
            <span>${fcShuffled ? 'シャッフル' : '一覧順'}</span>
          </button>
          <button type="button" class="icon-btn" id="fc-close-btn" aria-label="閉じる">
            ${ICONS.close}
          </button>
        </div>
      </header>

      <main class="page-content fc-page-content">
        <div class="fc-card ${fcShowAnswer ? 'is-revealed' : ''}" id="fc-card">
          <div class="fc-front">
            <div class="fc-front-meta">
              <span class="vocab-count-badge ${currentItem.count >= 2 ? 'is-multi' : ''}">遭遇 ×${currentItem.count}</span>
            </div>
            <h2 class="fc-word-heading">${escapeHtml(currentItem.word)}</h2>
            <div class="fc-front-controls">
              <button type="button" class="btn btn-secondary fc-speak-btn" id="fc-speak-btn">
                ${ICONS.volume}
                <span>発音</span>
              </button>
              ${
                latestOcc && latestOcc.contextSentence && !fcShowAnswer
                  ? `
                    <button
                      type="button"
                      class="btn btn-secondary fc-hint-btn ${fcShowHint ? 'is-active' : ''}"
                      id="fc-hint-btn"
                      aria-pressed="${fcShowHint ? 'true' : 'false'}"
                    >ヒント（例文）</button>
                  `
                  : ''
              }
            </div>
            ${!fcShowAnswer ? hintBlockHtml : ''}
            ${
              !fcShowAnswer
                ? `
                  <button type="button" class="btn btn-primary btn-block fc-reveal-btn" id="fc-reveal-btn">
                    答えを見る
                  </button>
                  <p class="fc-tap-caption">カードをタップしても答えを表示できます</p>
                `
                : ''
            }
          </div>

          ${
            fcShowAnswer
              ? `
                <div class="fc-back">
                  <div class="fc-meaning-box">
                    <span class="fc-section-label">訳メモ</span>
                    ${meaningDisplayHtml}
                    <input
                      type="text"
                      id="fc-memo-input"
                      class="vocab-memo-input fc-memo-input"
                      value="${escapeHtml(currentItem.meaning)}"
                      placeholder="${escapeHtml(currentItem.autoMeaning ? `メモを入力（候補: ${currentItem.autoMeaning}）` : '訳メモを1行で入力して保存...')}"
                      aria-label="訳メモを入力"
                    >
                  </div>
                  ${examplesListHtml}
                  <div class="fc-dict-wrap">
                    ${buildDictLinksHtml(currentItem.word)}
                  </div>
                </div>
              `
              : ''
          }
        </div>
      </main>

      ${
        fcShowAnswer
          ? `
            <div class="fc-judge-bar" role="group" aria-label="習熟度判定">
              <div class="fc-judge-bar-inner">
                <button type="button" class="fc-judge-btn is-again" id="fc-again-btn">
                  <span class="fc-judge-main">もう一度</span>
                  <span class="fc-judge-sub">数枚後に再出題</span>
                </button>
                <button type="button" class="fc-judge-btn is-hard" id="fc-still-btn">
                  <span class="fc-judge-main">まだ</span>
                  <span class="fc-judge-sub">未習得で次へ</span>
                </button>
                <button type="button" class="fc-judge-btn is-good" id="fc-mastered-btn">
                  <span class="fc-judge-main">覚えた</span>
                  <span class="fc-judge-sub">習得済みにする</span>
                </button>
              </div>
            </div>
          `
          : ''
      }
    `;

    container.querySelector('#fc-close-btn').addEventListener('click', closeFlashcards);

    container.querySelector('#fc-order-toggle-btn').addEventListener('click', () => {
      fcShuffled = !fcShuffled;
      // Re-order remaining cards from current index onward
      const seen = fcDeck.slice(0, fcIndex);
      const remaining = fcDeck.slice(fcIndex);
      if (fcShuffled) {
        fcDeck = [...seen, ...shuffleArray(remaining)];
      } else {
        const orderIndex = new Map(fcBaseItems.map((it, i) => [it.word, i]));
        remaining.sort(
          (a, b) => (orderIndex.get(a.word) ?? 0) - (orderIndex.get(b.word) ?? 0)
        );
        fcDeck = [...seen, ...remaining];
      }
      fcShowAnswer = false;
      fcShowHint = false;
      renderFlashcardScreen();
    });

    container.querySelector('#fc-speak-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      speakWordStandard(currentItem.word);
    });

    const hintBtn = container.querySelector('#fc-hint-btn');
    if (hintBtn) {
      hintBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        fcShowHint = !fcShowHint;
        renderFlashcardScreen();
      });
    }

    const revealBtn = container.querySelector('#fc-reveal-btn');
    if (revealBtn) {
      revealBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        fcShowAnswer = true;
        renderFlashcardScreen();
      });
    }

    const fcCardEl = container.querySelector('#fc-card');
    if (fcCardEl && !fcShowAnswer) {
      fcCardEl.addEventListener('click', (e) => {
        if (e.target.closest('button, a, input')) return;
        fcShowAnswer = true;
        renderFlashcardScreen();
      });
    }

    const fcMemoInput = container.querySelector('#fc-memo-input');
    if (fcMemoInput) {
      const saveFcMemo = async () => {
        const nextVal = fcMemoInput.value.trim();
        if (currentItem.meaning === nextVal) return;
        const saved = await saveWordNote({ word: currentItem.word, meaning: nextVal });
        currentItem.meaning = saved.meaning;
        updateItemInMemory(currentItem.word, { meaning: saved.meaning });
        ctx.showToast('メモを保存しました', 'micro');
      };
      fcMemoInput.addEventListener('blur', saveFcMemo);
      fcMemoInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          fcMemoInput.blur();
        }
      });
    }

    const againBtn = container.querySelector('#fc-again-btn');
    if (againBtn) {
      againBtn.addEventListener('click', () => {
        fcReviewedUnique.add(currentItem.word);
        fcDeck = reinsertFlashcard(fcDeck, fcIndex, currentItem, 4);
        fcIndex += 1;
        fcShowAnswer = false;
        fcShowHint = false;
        renderFlashcardScreen();
        window.scrollTo({ top: 0, behavior: 'auto' });
      });
    }

    const stillBtn = container.querySelector('#fc-still-btn');
    if (stillBtn) {
      stillBtn.addEventListener('click', async () => {
        fcReviewedUnique.add(currentItem.word);
        const now = new Date().toISOString();
        const saved = await saveWordNote({
          word: currentItem.word,
          mastered: false,
          reviewCount: (currentItem.reviewCount || 0) + 1,
          lastReviewedAt: now,
        });
        currentItem.mastered = saved.mastered;
        currentItem.reviewCount = saved.reviewCount;
        currentItem.lastReviewedAt = saved.lastReviewedAt;
        updateItemInMemory(currentItem.word, {
          mastered: saved.mastered,
          reviewCount: saved.reviewCount,
          lastReviewedAt: saved.lastReviewedAt,
        });
        fcIndex += 1;
        fcShowAnswer = false;
        fcShowHint = false;
        renderFlashcardScreen();
        window.scrollTo({ top: 0, behavior: 'auto' });
      });
    }

    const masteredBtn = container.querySelector('#fc-mastered-btn');
    if (masteredBtn) {
      masteredBtn.addEventListener('click', async () => {
        const wasAlreadyMastered = currentItem.mastered;
        fcReviewedUnique.add(currentItem.word);
        if (!wasAlreadyMastered) {
          fcNewlyMastered.add(currentItem.word);
        }
        const now = new Date().toISOString();
        const saved = await saveWordNote({
          word: currentItem.word,
          mastered: true,
          reviewCount: (currentItem.reviewCount || 0) + 1,
          lastReviewedAt: now,
        });
        currentItem.mastered = saved.mastered;
        currentItem.reviewCount = saved.reviewCount;
        currentItem.lastReviewedAt = saved.lastReviewedAt;
        updateItemInMemory(currentItem.word, {
          mastered: saved.mastered,
          reviewCount: saved.reviewCount,
          lastReviewedAt: saved.lastReviewedAt,
        });
        fcIndex += 1;
        fcShowAnswer = false;
        fcShowHint = false;
        renderFlashcardScreen();
        window.scrollTo({ top: 0, behavior: 'auto' });
      });
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && fcActive) {
      closeFlashcards();
    }
  }
  document.addEventListener('keydown', onKeyDown);

  renderListShell();

  return () => {
    document.removeEventListener('keydown', onKeyDown);
  };
}
