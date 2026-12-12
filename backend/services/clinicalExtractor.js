/**
 * VoiceCare deterministic clinical extractor
 *
 * A rule-based clinical NLP layer that runs WITHOUT any AI provider. It is used
 * in three places:
 *   1. the no-AI summary fallback, so a demo never shows an empty summary;
 *   2. the safety layer, so a negated phrase ("no chest pain") does not raise an
 *      emergency warning;
 *   3. unit tests and `npm run eval`, which measure extraction accuracy.
 *
 * Design rules:
 * - It never diagnoses and never adds a detail the patient did not say.
 * - Negation is handled before anything else, in English, Hindi/Kanglish and
 *   Kannada/Kanglish, because "no fever" and "fever" are opposite facts.
 * - Every returned fact carries the text that produced it, so the result can be
 *   audited instead of trusted.
 */

const NOT_MENTIONED = 'Not mentioned by patient';

/* ------------------------------------------------------------------ *
 * Negation
 * ------------------------------------------------------------------ */

// A cue that negates what comes AFTER it ("no chest pain", "denies fever").
const NEGATION_BEFORE = [
  /\b(?:no|not|never|without|denies|deny|denied|none|nil|negative\s+for|free\s+of|absence\s+of|ruled\s+out)\b[^.!?;,\n]{0,18}$/i,
  /(?:नहीं|नही|बिना|रहित|नहीं\s+है)\s*$/,
  /(?:ಇಲ್ಲ|ಇಲ್ಲದೆ|ರಹಿತ|ಇಲ್ಲಾ)\s*$/
];

// A cue that negates what comes BEFORE it ("सीने में दर्द नहीं है").
const NEGATION_AFTER = [
  /^\s*(?:नहीं|नही|नहीं\s+है|रहित|बिल्कुल\s+नहीं)/,
  /^\s*(?:ಇಲ್ಲ|ಇಲ್ಲಾ|ಇಲ್ಲದೆ)/,
  /^\s*no\s+longer\b/i
];

// Clause boundaries. A negation never reaches across a full stop, a comma or a
// contrast word, so "no fever but chest pain" keeps the chest pain.
const CLAUSE_SPLIT = /[.!?;,\n]|\b(?:but|however|although|though|except|yet)\b/i;

/**
 * Finds the start of the clause that contains `index`.
 * @param {string} text
 * @param {number} index
 */
function clauseStart(text, index) {
  let start = 0;
  const slice = text.slice(0, index);
  const re = new RegExp(CLAUSE_SPLIT.source, 'gi');
  let match;
  while ((match = re.exec(slice)) !== null) {
    start = match.index + match[0].length;
    if (match.index === re.lastIndex) re.lastIndex += 1;
  }
  return start;
}

/**
 * Finds the end of the clause that starts at `index`.
 * @param {string} text
 * @param {number} index
 */
function clauseEnd(text, index) {
  const re = new RegExp(CLAUSE_SPLIT.source, 'gi');
  re.lastIndex = index;
  const match = re.exec(text);
  return match ? match.index : text.length;
}

/**
 * True when the phrase at [index, index + length) is negated by a cue in its
 * own clause.
 * @param {string} text
 * @param {number} index
 * @param {number} length
 */
function isNegatedAt(text, index, length) {
  const before = text.slice(clauseStart(text, index), index);
  const after = text.slice(index + length, clauseEnd(text, index + length));
  return NEGATION_BEFORE.some((re) => re.test(before)) || NEGATION_AFTER.some((re) => re.test(after));
}

/**
 * True when every literal occurrence of `phrase` in `text` is negated.
 * Used for AI-supplied urgency flags, which may paraphrase the patient.
 * @param {string} text
 * @param {string} phrase
 */
function isPhraseNegated(text, phrase) {
  const haystack = String(text || '');
  const needle = String(phrase || '').trim();
  if (!haystack || needle.length < 3) return false;

  const lowerHay = haystack.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  let from = 0;
  let seen = false;
  while (from <= lowerHay.length) {
    const at = lowerHay.indexOf(lowerNeedle, from);
    if (at === -1) break;
    seen = true;
    if (!isNegatedAt(haystack, at, needle.length)) return false;
    from = at + Math.max(1, lowerNeedle.length);
  }
  // A token-level match (e.g. "pain in my chest") has no literal occurrence, so
  // negation cannot be proven and the flag is left to the caller.
  return seen;
}

/**
 * Removes negated clauses so they are never mistaken for symptoms.
 * @param {string} text
 * @returns {string}
 */
const NEGATION_ANYWHERE = /(?:^|\s)(?:no|not|never|without|denies|deny|denied|none|nil)\s|(नहीं|नही|बिना|रहित)|(ಇಲ್ಲ|ಇಲ್ಲಾ|ಇಲ್ಲದೆ)/i;

function stripNegatedClauses(text) {
  const parts = String(text || '').split(/([.!?;,\n])/);
  const kept = [];
  for (let i = 0; i < parts.length; i += 2) {
    const segment = parts[i] || '';
    const delimiter = parts[i + 1] || ' ';
    if (!NEGATION_ANYWHERE.test(segment)) kept.push(segment + delimiter);
  }
  return kept.join('').replace(/\s+/g, ' ').trim();
}

/* ------------------------------------------------------------------ *
 * Symptom lexicon
 * ------------------------------------------------------------------ */

/**
 * Canonical English symptom names with the English, Hindi/Kanglish and
 * Kannada/Kanglish words patients actually use. Order does not matter: results
 * are ordered by where they appear in the text.
 */
const SYMPTOM_LEXICON = [
  { name: 'Fever', re: /(fever|high temperature|high temp|temperature|बुखार|ज्वर|ಜ್ವರ|jwara|jvara)/i },
  { name: 'Cough', re: /(cough|खांसी|कफ|ಕೆಮ್ಮು|kemmu)/i },
  { name: 'Cold', re: /(common cold|\bcold\b|जुकाम|नाक बहना|ನೆಗಡಿ|negadi)/i },
  { name: 'Sore throat', re: /(sore throat|throat pain|गले में दर्द|गला खराब|ಗಂಟಲು ನೋವು)/i },
  { name: 'Runny or blocked nose', re: /(runny nose|blocked nose|stuffy nose|नाक बंद|ಮೂಗು ಕಟ್ಟು)/i },
  { name: 'Headache', re: /(headache|head pain|migraine|सिर ?दर्द|सिरदर्द|ತಲೆನೋವು|tale novu)/i },
  { name: 'Body ache', re: /(body ache|body pain|body aches|muscle pain|बदन दर्द|शरीर दर्द|ಮೈ ಕೈ ನೋವು)/i },
  { name: 'Chest pain', re: /(chest pain|chest tightness|pain in (?:my |the )?chest|सीने में दर्द|छाती में दर्द|ಎದೆ ನೋವು|ede novu)/i },
  { name: 'Breathlessness', re: /(shortness of breath|cannot breathe|can't breathe|difficulty breathing|breathless|सांस (?:लेने में|फूलना)|सांस नहीं|ಉಸಿರಾಡಲು ಕಷ್ಟ|usiradalu kashta)/i },
  { name: 'Stomach pain', re: /(stomach (?:pain|ache)|abdominal pain|belly pain|पेट दर्द|पेट में दर्द|ಹೊಟ್ಟೆ ನೋವು|hotte novu)/i },
  { name: 'Vomiting', re: /(vomiting|vomit|throwing up|उल्टी|ವಾಂತಿ|vanti)/i },
  { name: 'Loose motions', re: /(loose motion|loose stool|diarrh|दस्त|अतिसार|ಭೇದಿ|bhedi)/i },
  { name: 'Back pain', re: /(back pain|backache|कमर दर्द|पीठ दर्द|ಬೆನ್ನು ನೋವು)/i },
  { name: 'Joint pain', re: /(joint pain|knee pain|knee ache|घुटने में दर्द|जोड़ों में दर्द|ಮಂಡಿ ನೋವು|ಕೀಲು ನೋವು)/i },
  { name: 'Swelling', re: /(swelling|swollen|सूजन|ಊತ|oota)/i },
  { name: 'Skin rash', re: /(rash|itching|itchy|खुजली|दाने|ತುರಿಕೆ|ಚರ್ಮದ ದದ್ದು)/i },
  { name: 'Dizziness', re: /(dizzy|dizziness|giddiness|चक्कर|ತಲೆ ಸುತ್ತು|tale suttu)/i },
  { name: 'Weakness or tiredness', re: /(weakness|weak|tired|fatigue|कमजोरी|थकान|ದೌರ್ಬಲ್ಯ|ಆಯಾಸ)/i },
  { name: 'Loss of appetite', re: /(loss of appetite|no appetite|not eating|भूख नहीं|भूख में कमी|ಹಸಿವಿಲ್ಲ)/i },
  { name: 'Sleeplessness', re: /(cannot sleep|can't sleep|insomnia|नींद नहीं|ನಿದ್ರೆ ಬರುತ್ತಿಲ್ಲ)/i },
  { name: 'Burning urination', re: /(burning (?:while|when) (?:passing )?urine|painful urination|पेशाब में जलन|ಮೂತ್ರದಲ್ಲಿ ಉರಿ)/i },
  { name: 'Palpitations', re: /(palpitation|heart racing|धड़कन|ಹೃದಯ ಬಡಿತ)/i },
  { name: 'Numbness or tingling', re: /(numbness|tingling|झनझनाहट|ಮರಗಟ್ಟುವಿಕೆ)/i },
  { name: 'Weight loss', re: /(weight loss|losing weight|वजन कम|ತೂಕ ಇಳಿಕೆ)/i },
  { name: 'Toothache', re: /(toothache|tooth pain|दांत दर्द|ಹಲ್ಲು ನೋವು)/i },
  { name: 'Ear pain', re: /(ear pain|earache|कान दर्द|ಕಿವಿ ನೋವು)/i },
  { name: 'Eye redness or pain', re: /(red eye|eye pain|आंख में दर्द|आंख लाल|ಕಣ್ಣು ನೋವು)/i }
];

/* ------------------------------------------------------------------ *
 * Duration
 * ------------------------------------------------------------------ */

const NUMBER_WORDS = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30
};

const UNIT_ENGLISH = {
  hour: 'hour',
  hours: 'hours',
  day: 'day',
  days: 'days',
  week: 'week',
  weeks: 'weeks',
  month: 'month',
  months: 'months',
  year: 'year',
  years: 'years'
};

const HINDI_UNITS = {
  'घंटे': { value: 1, unit: 'hour' },
  'घंटा': { value: 1, unit: 'hour' },
  'दिन': { value: 1, unit: 'day' },
  'हफ्ते': { value: 1, unit: 'week' },
  'हफ़्ते': { value: 1, unit: 'week' },
  'सप्ताह': { value: 1, unit: 'week' },
  'महीने': { value: 1, unit: 'month' },
  'महिने': { value: 1, unit: 'month' },
  'साल': { value: 1, unit: 'year' }
};

const KANNADA_UNITS = {
  'ಗಂಟೆ': { value: 1, unit: 'hour' },
  'ದಿನ': { value: 1, unit: 'day' },
  'ವಾರ': { value: 1, unit: 'week' },
  'ತಿಂಗಳು': { value: 1, unit: 'month' },
  'ವರ್ಷ': { value: 1, unit: 'year' }
};

/**
 * Turns "two days" into "2 days" so every duration parser sees one form.
 * @param {string} text
 */
function normalizeNumberWords(text) {
  return String(text || '').replace(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)\s+(day|days|week|weeks|month|months|year|years|hour|hours)\b/gi,
    (_match, word, unit) => `${NUMBER_WORDS[word.toLowerCase()]} ${unit}`
  );
}

/**
 * Reads how long the problem has lasted and returns it in plain English.
 * @param {string} text
 * @returns {string} duration in English, or NOT_MENTIONED
 */
function parseDuration(text) {
  const source = normalizeNumberWords(text);

  const english = source.match(
    /(\d{1,3})\s*(hour|hours|day|days|week|weeks|month|months|year|years)\b/i
  );
  if (english) {
    const value = Number(english[1]);
    const unit = UNIT_ENGLISH[english[2].toLowerCase()];
    return `For ${value} ${unit}`;
  }

  // "for a month" and "for an hour" are common in speech.
  const article = source.match(/\b(?:for\s+)?(?:a|an)\s+(hour|day|week|month|year)\b/i);
  if (article) {
    return `For 1 ${article[1].toLowerCase()}`;
  }

  const relative = source.match(
    /\bsince\s+(yesterday|day before yesterday|last night|last week|last month|this morning|today|morning|childhood)\b/i
  );
  if (relative) {
    const phrase = relative[1].toLowerCase();
    return phrase === 'today' || phrase === 'morning' || phrase === 'this morning'
      ? 'Since this morning'
      : `Since ${phrase}`;
  }

  const lastWeek = source.match(/\b(?:last|past)\s+(week|month|year)\b/i);
  if (lastWeek) return `For the last ${lastWeek[1].toLowerCase()}`;

  const hindi = source.match(/(\d{1,3}|एक|दो|तीन|चार|पांच|छह|सात|आठ|नौ|दस)?\s*(घंटे|घंटा|दिन|हफ्ते|हफ़्ते|सप्ताह|महीने|महिने|साल)\s*(?:से|पहले)/);
  if (hindi) {
    const unit = HINDI_UNITS[hindi[2]];
    const count = parseCount(hindi[1]);
    if (unit) return `For ${count ? `${count} ` : ''}${unit.unit}${count === 1 ? '' : 's'}`;
  }

  const kannada = source.match(
    /(\d{1,3}|ಒಂದು|ಎರಡು|ಮೂರು|ನಾಲ್ಕು|ಐದು|ಆರು|ಏಳು|ಎಂಟು|ಒಂಬತ್ತು|ಹತ್ತು)?\s*(ಗಂಟೆ|ದಿನ|ವಾರ|ತಿಂಗಳು|ವರ್ಷ)\s*(?:ಗಳಿಂದ|ದಿಂದ|ಹಿಂದೆ)/
  );
  if (kannada) {
    const unit = KANNADA_UNITS[kannada[2]];
    const count = parseCount(kannada[1]);
    if (unit) return `For ${count ? `${count} ` : ''}${unit.unit}${count === 1 ? '' : 's'}`;
  }

  // Romanised Indian language: "3 din se", "2 divasaginda".
  const romanized = source.match(
    /(\d{1,3})\s*(din|dina|divasa|vaara|vara|tingalu|hafte|mahine|saal)\s*(?:se|ginda|inda)/i
  );
  if (romanized) {
    const unitText = romanized[2].toLowerCase();
    const unit = /din|dina|divasa/.test(unitText)
      ? 'day'
      : /vaara|vara|hafte/.test(unitText)
        ? 'week'
        : /mahine/.test(unitText)
          ? 'month'
          : /saal/.test(unitText)
            ? 'year'
            : 'month';
    const count = Number(romanized[1]);
    return `For ${count} ${unit}${count === 1 ? '' : 's'}`;
  }

  return NOT_MENTIONED;
}

/**
 * @param {string | undefined} raw
 * @returns {number | null}
 */
function parseCount(raw) {
  if (!raw) return null;
  const text = String(raw).trim();
  if (/^\d+$/.test(text)) return Number(text);
  const words = {
    एक: 1, दो: 2, तीन: 3, चार: 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
    'ಒಂದು': 1, 'ಎರಡು': 2, 'ಮೂರು': 3, 'ನಾಲ್ಕು': 4, 'ಐದು': 5, 'ಆರು': 6, 'ಏಳು': 7, 'ಎಂಟು': 8, 'ಒಂಬತ್ತು': 9, 'ಹತ್ತು': 10
  };
  return words[text] || null;
}

/* ------------------------------------------------------------------ *
 * Severity
 * ------------------------------------------------------------------ */

const SEVERITY_MAP = [
  { re: /\b(?:unbearable|worst|extreme(?:ly)?|very severe|very bad)\b|बहुत ज्यादा|असहनीय|ತೀವ್ರವಾಗಿ|ತುಂಬಾ/i, text: 'Very severe' },
  { re: /\b(?:severe|high grade|intense|bad)\b|तेज|गंभीर|ತೀವ್ರ/i, text: 'Severe' },
  { re: /\b(?:moderate|medium)\b|मध्यम|ಮಧ್ಯಮ/i, text: 'Moderate' },
  { re: /\b(?:mild|slight|low grade|minor)\b|हल्का|स्वल्प|ಸ್ವಲ್ಪ/i, text: 'Mild' }
];

/**
 * @param {string} text
 * @returns {string} severity in English, or NOT_MENTIONED
 */
function parseSeverity(text) {
  const source = String(text || '');
  for (const entry of SEVERITY_MAP) {
    if (entry.re.test(source)) return entry.text;
  }
  return NOT_MENTIONED;
}

/* ------------------------------------------------------------------ *
 * Medicines and history
 * ------------------------------------------------------------------ */

const MEDICATION_WORDS = [
  'paracetamol', 'dolo', 'crocin', 'metformin', 'amlodipine', 'atorvastatin',
  'omeprazole', 'pantoprazole', 'aspirin', 'insulin', 'antibiotic', 'tablet',
  'medicine', 'medicines', 'syrup', 'injection', 'सिरप', 'दवा', 'गोली', 'औषधि',
  'ಔಷಧಿ', 'ಮಾತ್ರೆ'
];

const HISTORY_WORDS = [
  'diabetes', 'sugar', 'blood pressure', 'hypertension', 'asthma', 'thyroid',
  'heart problem', 'kidney', 'allergy', 'operation', 'surgery', 'pregnan',
  'tb', 'tuberculosis', 'शुगर', 'बीपी', 'दमा', 'अस्थमा', 'ಸಕ್ಕರೆ', 'ಬಿಪಿ', 'ಆಸ್ತಮಾ'
];

/**
 * @param {string} text
 * @param {string[]} words
 * @returns {string[]} sentences that mention one of the words
 */
function sentencesMentioning(text, words) {
  return String(text || '')
    .split(/[.!?\n]+|(?<=\w)\s*;\s*/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => {
      const lower = sentence.toLowerCase();
      return words.some((word) => lower.includes(word));
    });
}

/* ------------------------------------------------------------------ *
 * Main entry point
 * ------------------------------------------------------------------ */

/**
 * Extracts clinical facts from free text with no AI provider.
 *
 * @param {string} text patient's own words, in any supported language
 * @returns {{
 *   symptoms: { name: string, evidence: string }[],
 *   negatedSymptoms: string[],
 *   duration: string,
 *   severity: string,
 *   medications: string[],
 *   history: string[],
 *   missing: string[],
 *   confidence: number
 * }}
 */
function extractClinicalFacts(text) {
  const source = String(text || '');

  const symptoms = [];
  const negatedSymptoms = [];

  for (const entry of SYMPTOM_LEXICON) {
    const re = new RegExp(entry.re.source, entry.re.flags.includes('g') ? entry.re.flags : `${entry.re.flags}g`);
    let match;
    let firstIndex = -1;
    let positive = false;
    let negative = false;

    while ((match = re.exec(source)) !== null) {
      if (firstIndex === -1) firstIndex = match.index;
      if (isNegatedAt(source, match.index, match[0].length)) negative = true;
      else positive = true;
      if (match.index === re.lastIndex) re.lastIndex += 1;
    }

    if (!positive && firstIndex === -1) continue;
    if (positive) {
      symptoms.push({ name: entry.name, evidence: source.slice(Math.max(0, firstIndex), Math.min(source.length, firstIndex + 60)).trim() });
    } else if (negative) {
      negatedSymptoms.push(entry.name);
    }
  }

  symptoms.sort((a, b) => source.indexOf(a.evidence) - source.indexOf(b.evidence));

  const duration = parseDuration(source);
  const severity = parseSeverity(source);
  const medications = sentencesMentioning(source, MEDICATION_WORDS).slice(0, 3);
  const history = sentencesMentioning(source, HISTORY_WORDS).slice(0, 3);

  const missing = [];
  if (duration === NOT_MENTIONED) missing.push('duration');
  if (severity === NOT_MENTIONED) missing.push('severity');
  if (!medications.length) missing.push('current medicines');

  const filled = [symptoms.length > 0, duration !== NOT_MENTIONED, severity !== NOT_MENTIONED, medications.length > 0];
  const confidence = Math.round((filled.filter(Boolean).length / filled.length) * 100) / 100;

  return {
    symptoms,
    negatedSymptoms,
    duration,
    severity,
    medications,
    history,
    missing,
    confidence
  };
}

module.exports = {
  NOT_MENTIONED,
  SYMPTOM_LEXICON,
  MEDICATION_WORDS,
  HISTORY_WORDS,
  isNegatedAt,
  isPhraseNegated,
  stripNegatedClauses,
  normalizeNumberWords,
  parseDuration,
  parseSeverity,
  extractClinicalFacts
};
