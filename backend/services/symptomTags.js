/**
 * VoiceCare symptom tags
 *
 * A fixed, doctor-readable list of symptoms. Gemini picks names from this list,
 * and a deterministic check adds or removes tags from the patient's own words,
 * so a denied symptom ("I don't have fever") can never become a tag.
 */

const SYMPTOM_TAGS = [
  'Fever',
  'Cough',
  'Cold',
  'Headache',
  'Stomach Pain',
  'Vomiting',
  'Diarrhoea',
  'Body Pain',
  'Breathing Difficulty',
  'Chest Pain',
  'Skin Problem',
  'Other'
];

/**
 * Words that mean one tag: English, romanised, Hindi and Kannada.
 * The order inside a tag does not matter; the tag order above does.
 */
const SYNONYMS = {
  Fever: ['fever', 'high temperature', 'temperature', 'pyrexia', 'बुखार', 'ज्वर', 'ಜ್ವರ', 'bukhar', 'jwara'],
  Cough: ['cough', 'coughing', 'dry cough', 'खांसी', 'खाँसी', 'ಕೆಮ್ಮು', 'khamsi', 'kemmu'],
  Cold: [
    'cold',
    'common cold',
    'runny nose',
    'running nose',
    'sneezing',
    'sneeze',
    'जुकाम',
    'सर्दी',
    'नाक बहना',
    'ನೆಗಡಿ',
    'jukaam',
    'zukam',
    'shardi',
    'negadi'
  ],
  Headache: [
    'headache',
    'head pain',
    'सिर दर्द',
    'सिरदर्द',
    'सिर में दर्द',
    'ತಲೆನೋವು',
    'ತಲೆ ನೋವು',
    'sir dard',
    'sirdard',
    'tale novu'
  ],
  'Stomach Pain': [
    'stomach pain',
    'stomach ache',
    'stomachache',
    'abdominal pain',
    'abdomen pain',
    'belly pain',
    'पेट दर्द',
    'पेट में दर्द',
    'ಹೊಟ್ಟೆ ನೋವು',
    'ಹೊಟ್ಟೆನೋವು',
    'pet dard',
    'petdard',
    'hotte novu'
  ],
  Vomiting: ['vomiting', 'vomit', 'throwing up', 'उल्टी', 'वमन', 'ವಾಂತಿ', 'ulti', 'vaanti'],
  Diarrhoea: [
    'diarrhoea',
    'diarrhea',
    'loose motion',
    'loose motions',
    'दस्त',
    'अतिसार',
    'ಅತಿಸಾರ',
    'dast',
    'atisaara'
  ],
  'Body Pain': [
    'body pain',
    'body ache',
    'bodyache',
    'muscle pain',
    'myalgia',
    'बदन दर्द',
    'शरीर में दर्द',
    'ದೇಹ ನೋವು',
    'badan dard',
    'badan dard',
    'deha novu'
  ],
  'Breathing Difficulty': [
    'breathing difficulty',
    'difficulty breathing',
    'difficulty in breathing',
    'shortness of breath',
    'short of breath',
    'cannot breathe',
    "can't breathe",
    'breathless',
    'wheezing',
    'सांस लेने में तकलीफ',
    'सांस फूलना',
    'सांस नहीं',
    'ಉಸಿರಾಡಲು ಕಷ್ಟ',
    'ಉಸಿರಾಟದ ತೊಂದರೆ',
    'saans lene mein taklif',
    'saans nahi',
    'usiradalu kashta'
  ],
  'Chest Pain': [
    'chest pain',
    'chest tightness',
    'pain in the chest',
    'सीने में दर्द',
    'छाती में दर्द',
    'ಎದೆ ನೋವು',
    'seene mein dard',
    'ede novu'
  ],
  'Skin Problem': [
    'skin problem',
    'skin issue',
    'rash',
    'itching',
    'itchy skin',
    'खुजली',
    'त्वचा',
    'चर्म रोग',
    'खाज',
    'ಚರ್ಮ',
    'ತುರಿ',
    'khujli',
    'charma',
    'turi'
  ],
  Other: []
};

/** Lowercase, punctuation-free text with single spaces. */
function normalizeText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A word match for English, a plain substring match for Indian scripts. */
function findOccurrences(text, phrase) {
  const needle = String(phrase || '').toLowerCase();
  if (!needle) return [];
  const isLatin = /^[a-z0-9 ']+$/i.test(needle);
  if (!isLatin) {
    const out = [];
    let from = 0;
    const hay = text.toLowerCase();
    while (from <= hay.length) {
      const at = hay.indexOf(needle, from);
      if (at < 0) break;
      out.push(at);
      from = at + needle.length;
    }
    return out;
  }
  const re = new RegExp(`\\b${escapeRegExp(needle)}\\b`, 'gi');
  const out = [];
  let match;
  while ((match = re.exec(text)) !== null) {
    out.push(match.index);
    if (match.index === re.lastIndex) re.lastIndex += 1;
  }
  return out;
}

/** Maps a free-text name from the AI to a fixed tag, or '' when unknown. */
function toTag(value) {
  const text = normalizeText(value);
  if (!text) return '';
  for (const tag of SYMPTOM_TAGS) {
    if (normalizeText(tag) === text) return tag;
    const words = SYNONYMS[tag] || [];
    if (words.some((word) => normalizeText(word) === text)) return tag;
  }
  for (const tag of SYMPTOM_TAGS) {
    if (tag === 'Other') continue;
    const words = SYNONYMS[tag] || [];
    if (words.some((word) => findOccurrences(text, word).length > 0)) return tag;
  }
  return '';
}

/**
 * Turns the AI list and the patient's own words into the fixed tag list.
 *
 * Rules:
 * - a tag is kept only when the patient reports it, in any supported language;
 * - a tag is dropped when every mention of it is negated ("no fever");
 * - "Other" is kept only when the AI says so and no named symptom fits.
 *
 * @param {unknown} rawTags the AI's `symptom_tags` array
 * @param {string} patientText the patient's own words
 * @param {unknown} [summarySymptoms] the AI's free-text symptom list
 * @returns {string[]} tags in the fixed order
 */
function normalizeSymptomTags(rawTags, patientText, summarySymptoms = []) {
  const text = String(patientText || '');
  const found = new Set();

  // 1. What the patient actually said, with negation handled here.
  for (const tag of SYMPTOM_TAGS) {
    if (tag === 'Other') continue;
    let saidPositively = false;
    let mentionedAtAll = false;
    for (const word of SYNONYMS[tag] || []) {
      for (const at of findOccurrences(text, word)) {
        mentionedAtAll = true;
        if (!isNegated(text, at, word.length)) {
          saidPositively = true;
          break;
        }
      }
      if (saidPositively) break;
    }
    if (saidPositively) found.add(tag);
    else if (!mentionedAtAll) {
      // 2. The AI may know a word we do not. Trust it only when the patient
      //    never denied that symptom.
      const aiSaid = [...(Array.isArray(rawTags) ? rawTags : []), ...(Array.isArray(summarySymptoms) ? summarySymptoms : [])].some(
        (item) => typeof item === 'string' && toTag(item) === tag
      );
      if (aiSaid) found.add(tag);
    }
    // When the tag was mentioned only in a negated clause, it is never added.
  }

  // 3. "Other" only when the AI named it and nothing specific was found.
  if (found.size === 0) {
    const aiSaidOther = (Array.isArray(rawTags) ? rawTags : []).some(
      (item) => typeof item === 'string' && /^other$/i.test(item.trim())
    );
    if (aiSaidOther) found.add('Other');
  }

  // 4. Keep the fixed order.
  return SYMPTOM_TAGS.filter((tag) => found.has(tag));
}

let negationCheck = null;
function isNegated(text, index, length) {
  if (!negationCheck) {
    // Required lazily so the module also loads in a plain browser check.
    negationCheck = require('./clinicalExtractor').isNegatedAt;
  }
  return negationCheck(text, index, length);
}

module.exports = { SYMPTOM_TAGS, SYNONYMS, normalizeSymptomTags, toTag };
