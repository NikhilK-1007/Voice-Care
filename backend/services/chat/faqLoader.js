/**
 * Loads editable FAQ help content from content/faq.json and finds matching entries.
 * Returned content is treated as untrusted reference data inside the model prompt.
 */

const fs = require('fs');
const path = require('path');

const FAQ_PATH = path.join(__dirname, '..', '..', '..', 'content', 'faq.json');

let cachedFaq = null;
let cachedMtime = 0;

function loadFaq() {
  try {
    const stat = fs.statSync(FAQ_PATH);
    if (!cachedFaq || stat.mtimeMs !== cachedMtime) {
      const raw = fs.readFileSync(FAQ_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      cachedFaq = Array.isArray(parsed.items) ? parsed.items : [];
      cachedMtime = stat.mtimeMs;
    }
    return cachedFaq;
  } catch {
    return [];
  }
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

const STOP_WORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'what', 'how', 'can', 'does', 'do', 'you',
  'your', 'for', 'and', 'with', 'this', 'that', 'from', 'have', 'has', 'will',
  'would', 'could', 'about', 'app', 'voicecare', 'voice', 'care', 'please',
  'help', 'mera', 'meri', 'kya', 'hai', 'kaise', 'mein', 'ko', 'se', 'ka', 'ki'
]);

function searchFaq(query, maxResults = 3) {
  const items = loadFaq();
  const tokens = tokenize(query).filter((t) => !STOP_WORDS.has(t));
  if (!tokens.length) return [];

  const scored = items
    .map((item) => {
      const hayQuestion = tokenize(item.question);
      const hayKeywords = (Array.isArray(item.keywords) ? item.keywords : []).map((k) =>
        String(k).toLowerCase()
      );
      const hayAnswer = tokenize(`${item.answer} ${item.troubleshooting || ''}`);

      let score = 0;
      for (const token of tokens) {
        if (hayKeywords.some((k) => k === token || (token.length >= 4 && k.includes(token)))) {
          score += 5;
        } else if (hayQuestion.includes(token)) {
          score += 3;
        } else if (hayAnswer.includes(token)) {
          score += 1;
        }
      }
      return { item, score };
    })
    .filter((entry) => entry.score >= 3)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, maxResults).map((entry) => entry.item);
}

function formatFaqContext(items = loadFaq()) {
  if (!items.length) return 'No help content available.';
  return items
    .map(
      (item, idx) =>
        `[${idx + 1}] Q: ${item.question}\nA: ${item.answer}` +
        (item.troubleshooting ? `\nTroubleshooting: ${item.troubleshooting}` : '')
    )
    .join('\n\n');
}

module.exports = {
  FAQ_PATH,
  loadFaq,
  searchFaq,
  formatFaqContext
};
