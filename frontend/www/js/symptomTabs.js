/**
 * VoiceCare symptom tabs (pure)
 *
 * The History page shows one tab per symptom. This file decides the tab list,
 * which visits belong to a tab, the patient count per tab, and the list order.
 * It has no DOM code, so Node can test it with plain objects.
 */

// Fixed doctor-facing list. The backend uses the same names.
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

// Used only for visits saved before the tag was stored, where the app has to
// read the English symptom text instead.
const ALIASES = {
  Fever: ['fever', 'बुखार', 'ಜ್ವರ'],
  Cough: ['cough', 'खांसी', 'कफ', 'ಕೆಮ್ಮು'],
  Cold: ['cold', 'runny nose', 'sneezing', 'जुकाम', 'सर्दी', 'ನೆಗಡಿ'],
  Headache: ['headache', 'head pain', 'सिर दर्द', 'सिरदर्द', 'ತಲೆನೋವು'],
  'Stomach Pain': ['stomach pain', 'stomach ache', 'abdominal pain', 'पेट दर्द', 'होಟ್ಟೆ ನೋವು', 'ಹೊಟ್ಟೆ ನೋವು'],
  Vomiting: ['vomiting', 'vomit', 'उल्टी', 'ವಾಂತಿ'],
  Diarrhoea: ['diarrhoea', 'diarrhea', 'loose motion', 'दस्त', 'ಅತಿಸಾರ'],
  'Body Pain': ['body pain', 'body ache', 'muscle pain', 'बदन दर्द', 'ದೇಹ ನೋವು'],
  'Breathing Difficulty': [
    'breath',
    'wheez',
    'सांस',
    'ಉಸಿರಾಡಲು',
    'ಉಸಿರಾಟ'
  ],
  'Chest Pain': ['chest pain', 'chest tightness', 'सीने में दर्द', 'छाती में दर्द', 'ಎದೆ ನೋವು'],
  'Skin Problem': ['skin', 'rash', 'itching', 'खुजली', 'त्वचा', 'ಚರ್ಮ', 'ತುರಿ'],
  Other: []
};

function isTag(value) {
  return typeof value === 'string' && SYMPTOM_TAGS.includes(value);
}

/**
 * The fixed tags for one saved visit. New visits store `symptoms`; older visits
 * are read from the English symptom text so they also appear in the tabs.
 * @param {object} entry
 * @returns {string[]}
 */
function tagsForEntry(entry) {
  const stored = Array.isArray(entry?.symptoms) ? entry.symptoms.filter(isTag) : [];
  if (stored.length) return SYMPTOM_TAGS.filter((tag) => stored.includes(tag));

  const english = entry?.englishSummary || entry?.summary || {};
  const hay = [
    ...(Array.isArray(english.symptoms) ? english.symptoms : []),
    english.mainHealthConcern || '',
    entry?.patientText || ''
  ]
    .join(' ')
    .toLowerCase();
  if (!hay.trim()) return [];

  const found = [];
  for (const tag of SYMPTOM_TAGS) {
    if (tag === 'Other') continue;
    const words = ALIASES[tag] || [];
    if (words.some((word) => hay.includes(String(word).toLowerCase()))) found.push(tag);
  }
  return found;
}

/** One key per person, so one visit is never counted twice. */
function visitPatientKey(entry) {
  if (!entry) return '';
  if (entry.patientId) return `id:${entry.patientId}`;
  const name = String(entry.quickInfo?.name || entry.patientName || '')
    .trim()
    .toLowerCase();
  if (name && name !== 'demo sample') return `name:${name}`;
  return `visit:${entry.id || ''}`;
}

function isUrgent(entry) {
  return Array.isArray(entry?.urgentFlags) && entry.urgentFlags.length > 0;
}

function visitTime(entry) {
  const raw = entry?.createdAt || entry?.updatedAt || '';
  const time = Date.parse(raw);
  return Number.isFinite(time) ? time : 0;
}

/**
 * Patient count for every tab, plus "All".
 * @param {object[]} list
 * @returns {Record<string, number>}
 */
function countPatientsByTag(list) {
  const visits = Array.isArray(list) ? list : [];
  const perTag = {};
  const all = new Set();
  for (const tag of SYMPTOM_TAGS) perTag[tag] = new Set();

  for (const entry of visits) {
    if (!entry) continue;
    const key = visitPatientKey(entry);
    all.add(key);
    for (const tag of tagsForEntry(entry)) perTag[tag].add(key);
  }

  const counts = { All: all.size };
  for (const tag of SYMPTOM_TAGS) counts[tag] = perTag[tag].size;
  return counts;
}

/** Date filter values: 'all', 'today', '7' (days) or '30' (days). */
function dateFromFilter(value, now = Date.now()) {
  if (value === 'today') {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  if (value === '7') return now - 7 * 24 * 60 * 60 * 1000;
  if (value === '30') return now - 30 * 24 * 60 * 60 * 1000;
  return 0;
}

/**
 * Filters and orders the visits for the History page.
 * Urgent visits come first, then the newest.
 * @param {object[]} list
 * @param {{ tag?: string, query?: string, date?: string, now?: number }} options
 */
function filterVisits(list, { tag = 'All', query = '', date = 'all', now = Date.now() } = {}) {
  const needle = String(query || '').trim().toLowerCase();
  const from = dateFromFilter(date, now);

  const result = (Array.isArray(list) ? list : []).filter((entry) => {
    if (!entry) return false;
    if (tag !== 'All' && !tagsForEntry(entry).includes(tag)) return false;
    if (from && visitTime(entry) < from) return false;
    if (!needle) return true;
    const english = entry.englishSummary || {};
    const hay = [
      entry.quickInfo?.name || '',
      entry.patientName || '',
      english.mainHealthConcern || '',
      entry.patientText || ''
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(needle);
  });

  return result.sort((a, b) => {
    const urgentDiff = Number(isUrgent(b)) - Number(isUrgent(a));
    if (urgentDiff !== 0) return urgentDiff;
    return visitTime(b) - visitTime(a);
  });
}

/** Time and date for the doctor, e.g. "12 Dec 2026, 9:40 am". */
function formatVisitWhen(entry, locale = 'en-IN') {
  const time = visitTime(entry);
  if (!time) return '';
  try {
    return new Date(time).toLocaleString(locale, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  } catch {
    return new Date(time).toISOString().slice(0, 16).replace('T', ' ');
  }
}

const api = {
  SYMPTOM_TAGS,
  tagsForEntry,
  visitPatientKey,
  isUrgent,
  countPatientsByTag,
  filterVisits,
  dateFromFilter,
  formatVisitWhen
};

if (typeof window !== 'undefined') {
  window.VOICECARE_SYMPTOM_TABS = api;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}
