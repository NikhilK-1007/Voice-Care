/**
 * BharatCare mixed-language intake
 *
 * A patient can switch language in the middle of a sentence: Tamil for one
 * clause, Kannada for the next, plus an English medicine name. One translation
 * call for the whole complaint loses those switches, so this module
 *   1. splits the transcript into short blocks (sentences, then clauses);
 *   2. reads the script of every block to find its language;
 *   3. translates each non-English block on its own;
 *   4. joins the English blocks back in the original order.
 *
 * The result feeds the English summary. Nothing is invented: a block that
 * cannot be translated stays exactly as the patient said it.
 */

const { translateText } = require('./geminiService');

// A block bigger than this is split again at a comma. Small blocks keep the
// per-block translation honest and cheap.
const MAX_BLOCK_CHARS = 240;
const MIN_BLOCK_CHARS = 4;
const MAX_BLOCKS = 14;

// Ordered by script. Latin-only text is treated as English.
const SCRIPT_TESTS = [
  ['hi', /[\u0900-\u097F]/],
  ['mr', /[\u0900-\u097F]/],
  ['kn', /[\u0C80-\u0CFF]/],
  ['ta', /[\u0B80-\u0BFF]/],
  ['te', /[\u0C00-\u0C7F]/],
  ['bn', /[\u0980-\u09FF]/],
  ['gu', /[\u0A80-\u0AFF]/],
  ['pa', /[\u0A00-\u0A7F]/],
  ['ml', /[\u0D00-\u0D7F]/],
  ['or', /[\u0B00-\u0B7F]/],
  ['ur', /[\u0600-\u06FF]/]
];

const NON_LATIN = /[\u0600-\u06FF\u0900-\u0DFF]/;

/**
 * Romanized Indian words (Kanglish, Hinglish, Tanglish, Tenglish). Device
 * dictation sometimes writes these in Latin letters, so the script check alone
 * would call them English and the Hindi/Tamil/Kannada words would be lost.
 * Two different hint words in one block are needed before a block is treated
 * as romanized, because one short word is weak evidence.
 */
const ROMANIZED_HINTS = {
  hi: ['bukhar', 'bukhaar', 'dard', 'khansi', 'khasi', 'sardi', 'ulti', 'dast', 'pet', 'saans', 'thakan', 'kamzori', 'mujhe', 'mera', 'meri', 'hai', 'nahi', 'nahin', 'din', 'aur', 'bahut', 'thoda', 'jwara', 'sar'],
  kn: ['nange', 'nanage', 'jwara', 'jvara', 'tale', 'thale', 'novu', 'ide', 'illa', 'dinagalinda', 'kai', 'kalu', 'hotte', 'kannu', 'beda'],
  ta: ['enakku', 'enaku', 'irukku', 'illai', 'kaichal', 'kaigal', 'thalai', 'vali', 'vayiru', 'naal', 'romba', 'moonu'],
  te: ['naaku', 'naku', 'undi', 'ledu', 'jvaram', 'tala', 'noppi', 'kallu', 'vayasu', 'moodu']
};

/** Language of a romanized block, or '' when the evidence is weak. */
function detectRomanizedLanguage(block) {
  const words = String(block || '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  if (!words.length) return '';
  let best = '';
  let bestCount = 0;
  for (const [code, hints] of Object.entries(ROMANIZED_HINTS)) {
    const hits = new Set(words.filter((word) => hints.includes(word))).size;
    if (hits > bestCount) {
      best = code;
      bestCount = hits;
    }
  }
  return bestCount >= 2 ? best : '';
}

/** True when the text has at least one Indian-language character. */
function hasNonLatinScript(text) {
  return NON_LATIN.test(String(text || ''));
}

/**
 * Every language whose script appears in the block.
 * @param {string} block
 * @returns {string[]} language codes, empty for Latin-only text
 */
function detectBlockLanguages(block) {
  const value = String(block || '');
  const found = [];
  for (const [code, test] of SCRIPT_TESTS) {
    if (!test.test(value)) continue;
    // Devanagari is shared by Hindi and Marathi; report it once as Hindi.
    if (found.includes('hi') && code === 'mr') continue;
    if (!found.includes(code)) found.push(code);
  }
  return found;
}

/** Splits text into sentence blocks and keeps the sentence punctuation. */
function sentenceBlocks(text) {
  const value = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!value) return [];

  const blocks = [];
  let buffer = '';
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (char === '\n') {
      if (buffer.trim()) blocks.push(buffer.trim());
      buffer = '';
      continue;
    }
    buffer += char;
    if (char === '.' || char === '!' || char === '?' || char === '।' || char === '॥') {
      // Do not split a decimal such as 3.5 in the middle of a number.
      if (char === '.' && /\d/.test(value[i - 1] || '') && /\d/.test(value[i + 1] || '')) {
        continue;
      }
      if (buffer.trim()) blocks.push(buffer.trim());
      buffer = '';
    }
  }
  if (buffer.trim()) blocks.push(buffer.trim());
  return blocks;
}

/** Splits a very long block at commas, then at word boundaries. */
function splitLongBlock(block) {
  const value = String(block || '').trim();
  if (value.length <= MAX_BLOCK_CHARS) return [value];

  const pieces = value.split(/(?<=[,;:])\s+/);
  const out = [];
  let current = '';
  for (const piece of pieces) {
    if (!piece) continue;
    if ((current + ' ' + piece).trim().length <= MAX_BLOCK_CHARS) {
      current = (current + ' ' + piece).trim();
      continue;
    }
    if (current) out.push(current);
    if (piece.length <= MAX_BLOCK_CHARS) {
      current = piece;
      continue;
    }
    // Last resort: cut at word boundaries.
    let rest = piece;
    while (rest.length > MAX_BLOCK_CHARS) {
      const cut = rest.lastIndexOf(' ', MAX_BLOCK_CHARS);
      const at = cut > 40 ? cut : MAX_BLOCK_CHARS;
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    current = rest;
  }
  if (current) out.push(current);
  return out.filter(Boolean);
}

/**
 * Public splitter. Keeps the patient's word order and never drops text.
 * @param {string} text
 * @returns {string[]}
 */
function splitIntoBlocks(text) {
  const sentences = sentenceBlocks(text).flatMap(splitLongBlock);
  const merged = [];
  for (const block of sentences) {
    const clean = String(block || '').trim();
    if (!clean) continue;
    const last = merged[merged.length - 1];
    if (last && (clean.length < MIN_BLOCK_CHARS || last.length < MIN_BLOCK_CHARS)) {
      merged[merged.length - 1] = `${last} ${clean}`.trim();
      continue;
    }
    merged.push(clean);
  }

  // Keep the list short so one complaint cannot trigger dozens of calls.
  if (merged.length <= MAX_BLOCKS) return merged;
  const step = Math.ceil(merged.length / MAX_BLOCKS);
  const grouped = [];
  for (let i = 0; i < merged.length; i += step) {
    grouped.push(merged.slice(i, i + step).join(' '));
  }
  return grouped;
}

/**
 * Translates the patient's mixed-language text block by block.
 *
 * @param {string} text
 * @returns {Promise<{
 *   sourceText: string,
 *   englishText: string,
 *   blocks: Array<{ original: string, english: string, language: string, languages: string[], translated: boolean }>,
 *   languages: string[],
 *   mixed: boolean,
 *   translatedBlocks: number
 * }>}
 */
async function translateBlocksToEnglish(text) {
  const sourceText = String(text || '').trim();
  const blocks = splitIntoBlocks(sourceText);
  const items = blocks.map((original) => {
    const languages = detectBlockLanguages(original);
    const romanized = languages.length ? '' : detectRomanizedLanguage(original);
    const codes = languages.length ? languages : romanized ? [romanized] : [];
    return {
      original,
      english: original,
      language: codes[0] || 'en',
      languages: codes,
      romanized: Boolean(romanized),
      translated: false
    };
  });

  const queue = items.filter((item) => item.languages.length > 0);
  let next = 0;
  const startedAt = Date.now();
  const BUDGET_MS = 20000;

  async function worker() {
    while (next < queue.length) {
      const item = queue[next];
      next += 1;
      if (Date.now() - startedAt > BUDGET_MS) return;
      try {
        const result = item.romanized
          ? await translateText(item.original, 'en', {
              allowRomanized: true,
              sourceHint: item.language
            })
          : await translateText(item.original, 'en');
        const english = String(result?.text || '').trim();
        if (english && !hasNonLatinScript(english)) {
          item.english = english;
          item.translated = true;
        }
      } catch {
        // Keep the patient's own words for this block.
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));

  const languages = [];
  for (const item of items) {
    for (const code of item.languages) {
      if (!languages.includes(code)) languages.push(code);
    }
  }

  const englishText = items
    .map((item) => item.english)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    sourceText,
    englishText: englishText || sourceText,
    blocks: items,
    languages,
    mixed: languages.length > 1,
    romanized: items.some((item) => item.romanized),
    translatedBlocks: items.filter((item) => item.translated).length
  };
}

module.exports = {
  hasNonLatinScript,
  detectBlockLanguages,
  detectRomanizedLanguage,
  splitIntoBlocks,
  translateBlocksToEnglish
};
