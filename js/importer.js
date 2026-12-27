function stripUtf8Bom(text) {
  return String(text ?? '').replace(/^\uFEFF/, '');
}

function readViaFileReader(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(stripUtf8Bom(reader.result));
    reader.onerror = () => {
      const err = reader.error;
      const detail = err ? `${err.name}: ${err.message}` : 'FileReader read error';
      reject(new Error(`ファイルの読み込みに失敗しました（${detail}）`));
    };
    reader.onabort = () => {
      reject(new Error('ファイルの読み込みが中断されました。'));
    };
    reader.readAsText(file, 'utf-8');
  });
}

export async function readJsonFile(file) {
  if (!file) {
    throw new Error('ファイルが選択されていません。');
  }

  // Do not check file.type or filename extension (Android Chrome often leaves them empty or generic)
  if (typeof file.text === 'function') {
    try {
      const raw = await file.text();
      return stripUtf8Bom(raw);
    } catch {
      // Fallback to FileReader if file.text() fails on Android content:// URIs
      return readViaFileReader(file);
    }
  }

  return readViaFileReader(file);
}

export function parseAndValidateWorkJson(rawText) {
  const cleanedText = stripUtf8Bom(rawText);

  let data;
  try {
    data = JSON.parse(cleanedText);
  } catch (err) {
    const detail = err && err.message ? ` (${err.message})` : '';
    throw new Error(`JSONの書式が正しくありません。ファイル内容を確認してください${detail}`);
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('JSONのルートはオブジェクト形式である必要があります。');
  }

  if (typeof data.workId !== 'string' || !data.workId.trim()) {
    throw new Error('必須項目 "workId"（文字列）が見つかりません。');
  }

  if (typeof data.title !== 'string' || !data.title.trim()) {
    throw new Error('必須項目 "title"（文字列）が見つかりません。');
  }

  if (!Array.isArray(data.chapters) || data.chapters.length === 0) {
    throw new Error('必須項目 "chapters" に1件以上のチャプターが必要です。');
  }

  const level = typeof data.level === 'string' ? data.level.trim() : '';
  const updatedAt =
    typeof data.updatedAt === 'string' && data.updatedAt.trim()
      ? data.updatedAt.trim()
      : new Date().toISOString();

  const seenChapterIds = new Map();

  data.chapters.forEach((chapter, chIdx) => {
    const label = `chapters[${chIdx}]`;
    if (!chapter || typeof chapter !== 'object' || Array.isArray(chapter)) {
      throw new Error(`${label} の形式が不正です。`);
    }
    if (typeof chapter.chapterId !== 'string' || !chapter.chapterId.trim()) {
      throw new Error(`${label}.chapterId（文字列）が不足しています。`);
    }
    if (typeof chapter.title !== 'string' || !chapter.title.trim()) {
      throw new Error(`${label}.title（文字列）が不足しています。`);
    }
    if (!Array.isArray(chapter.paragraphs)) {
      throw new Error(`${label}.paragraphs（配列）が不足しています。`);
    }

    const paragraphs = chapter.paragraphs.map((p, pIdx) => {
      if (!p || typeof p !== 'object') {
        throw new Error(`${label}.paragraphs[${pIdx}] の形式が不正です。`);
      }
      if (typeof p.en !== 'string') {
        throw new Error(`${label}.paragraphs[${pIdx}].en（文字列）が不足しています。`);
      }
      if (typeof p.ja !== 'string') {
        throw new Error(`${label}.paragraphs[${pIdx}].ja（文字列）が不足しています。`);
      }
      return {
        en: p.en,
        ja: p.ja,
      };
    });

    const rawVocab = Array.isArray(chapter.vocab) ? chapter.vocab : [];
    const vocab = rawVocab.map((v, vIdx) => {
      if (!v || typeof v !== 'object') {
        throw new Error(`${label}.vocab[${vIdx}] の形式が不正です。`);
      }
      if (typeof v.word !== 'string' || typeof v.meaning !== 'string') {
        throw new Error(`${label}.vocab[${vIdx}] に word / meaning が必要です。`);
      }
      return {
        word: v.word,
        meaning: v.meaning,
      };
    });

    const normalizedChapter = {
      chapterId: chapter.chapterId.trim(),
      title: chapter.title.trim(),
      paragraphs,
      vocab,
    };

    seenChapterIds.set(normalizedChapter.chapterId, normalizedChapter);
  });

  return {
    workId: data.workId.trim(),
    title: data.title.trim(),
    level,
    updatedAt,
    chapters: [...seenChapterIds.values()],
  };
}
