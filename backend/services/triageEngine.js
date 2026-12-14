/**
 * VoiceCare Deterministic Triage Engine & Allergy Conflict Checker
 *
 * Assigns an explainable severity tier (`urgent` | `soon` | `routine`) from
 * deterministic, negation-aware clinical rules — never diagnoses or prescribes.
 *
 * Also cross-checks patient-recorded allergies against medicines mentioned in
 * the transcript or medication field and returns non-prescriptive doctor flags.
 */

const { isPhraseNegated } = require('./clinicalExtractor');

const URGENT_RULES = [
  {
    id: 'chest-pain',
    label: 'Chest pain / tightness',
    patterns: [/\bchest\s+pain\b/i, /\bchest\s+tightness\b/i, /\bchest\s+pressure\b/i, /सीने में दर्द/, /ಎದೆ ನೋವು/]
  },
  {
    id: 'stroke-signs',
    label: 'Possible stroke signs',
    patterns: [
      /\bslurred\s+speech\b/i,
      /\bface\s+droop(?:ing)?\b/i,
      /\bweakness\s+(?:on|in)\s+one\s+side\b/i,
      /\bone[- ]sided\s+(?:weakness|numbness)\b/i,
      /\bparalysis\b/i
    ]
  },
  {
    id: 'breathlessness',
    label: 'Difficulty breathing',
    patterns: [
      /\bshortness\s+of\s+breath\b/i,
      /\bdifficulty\s+breathing\b/i,
      /\bbreathless(?:ness)?\b/i,
      /\bcannot\s+breathe\b/i,
      /सांस लेने में तकलीफ/,
      /ಉಸಿರಾಟದ ತೊಂದರೆ/
    ]
  },
  {
    id: 'pregnancy-danger',
    label: 'Pregnancy danger sign',
    patterns: [
      /\bpregnant\b.{0,40}\b(bleeding|severe\s+pain|blurred\s+vision|spotting)\b/i,
      /\b(bleeding|severe\s+pain|blurred\s+vision)\b.{0,40}\bpregnant\b/i
    ]
  },
  {
    id: 'unconscious-seizure',
    label: 'Unconsciousness or seizure',
    patterns: [/\bunconscious\b/i, /\bfainted\b/i, /\bseizure\b/i, /\bconvulsion\b/i, /\bfits\b/i]
  },
  {
    id: 'severe-bleeding',
    label: 'Heavy / severe bleeding',
    patterns: [/\bheavy\s+bleeding\b/i, /\bsevere\s+bleeding\b/i, /\bvomiting\s+blood\b/i, /\bcoughing\s+blood\b/i]
  }
];

const SOON_RULES = [
  {
    id: 'high-fever',
    label: 'High / persistent fever',
    patterns: [/\bhigh\s+fever\b/i, /\b10[3-6]\s*°?\s*f\b/i, /\bfever\b.{0,25}\b([4-9]|[1-9]\d)\s*days?\b/i]
  },
  {
    id: 'dehydration',
    label: 'Vomiting / dehydration risk',
    patterns: [/\bpersistent\s+vomiting\b/i, /\bmultiple\s+episodes\s+of\s+vomiting\b/i, /\bnot\s+passing\s+urine\b/i, /\blow\s+urine\b/i]
  },
  {
    id: 'dizziness-syncope',
    label: 'Persistent dizziness',
    patterns: [/\bsevere\s+dizziness\b/i, /\bspinning\s+head\b/i]
  },
  {
    id: 'severe-pain',
    label: 'Severe pain reported',
    patterns: [/\bsevere\s+(?:headache|stomach\s+pain|abdominal\s+pain|back\s+pain|pain)\b/i]
  }
];

// Drug class cross-check map for non-prescriptive allergy conflict flags
const ALLERGY_CLASSES = [
  {
    allergy: 'penicillin',
    allergyPatterns: [/\bpenicillin\b/i, /\bamox\w*/i, /\bampicillin\b/i, /\bbeta[- ]?lactam\b/i],
    drugPatterns: [/\bamoxicillin\b/i, /\bampicillin\b/i, /\baugmentin\b/i, /\bmoxikind\b/i, /\bpenicillin\b/i, /\bamoxyclav\b/i]
  },
  {
    allergy: 'sulfa',
    allergyPatterns: [/\bsulfa\b/i, /\bsulfonamide\b/i, /\bseptran\b/i],
    drugPatterns: [/\bseptran\b/i, /\bbactrim\b/i, /\bcotrimoxazole\b/i, /\bsulfamethoxazole\b/i, /\bsulfa\b/i]
  },
  {
    allergy: 'nsaid / aspirin',
    allergyPatterns: [/\bnsaid\b/i, /\baspirin\b/i, /\bibuprofen\b/i, /\bdiclofenac\b/i],
    drugPatterns: [/\bibuprofen\b/i, /\bcombiflam\b/i, /\bdiclofenac\b/i, /\bvoveran\b/i, /\baspirin\b/i, /\bdisprin\b/i, /\bnaproxen\b/i, /\bbrufen\b/i]
  },
  {
    allergy: 'paracetamol',
    allergyPatterns: [/\bparacetamol\b/i, /\bacetaminophen\b/i, /\bdolo\b/i],
    drugPatterns: [/\bparacetamol\b/i, /\bdolo\b/i, /\bcrocin\b/i, /\bcalpol\b/i, /\bacetaminophen\b/i]
  }
];

function findAffirmativeMatch(text, patterns) {
  for (const re of patterns) {
    const match = text.match(re);
    if (match && match[0] && !isPhraseNegated(text, match[0])) {
      return match[0];
    }
  }
  return null;
}

/**
 * Computes deterministic triage tier (`urgent` | `soon` | `routine`).
 * @param {string} text
 * @param {{ age?: number | string | null, emergencyWarning?: boolean }} [options]
 * @returns {{ tier: 'urgent' | 'soon' | 'routine', priority: number, reasons: string[], explainable: true }}
 */
function classifyTriage(text, options = {}) {
  const source = String(text || '');
  const reasons = [];
  const hasAge = options.age !== null && options.age !== undefined && String(options.age).trim() !== '';
  const ageNum = hasAge ? Number(options.age) : NaN;

  // Infant high-fever rule (age < 2 + fever)
  if (Number.isFinite(ageNum) && ageNum >= 0 && ageNum < 2) {
    const feverHit = findAffirmativeMatch(source, [/\bfever\b/i, /बुखार/, /ಜ್ವರ/, /\bjwara\b/i]);
    if (feverHit) {
      reasons.push('Fever in infant (under 2 years)');
    }
  }

  for (const rule of URGENT_RULES) {
    if (findAffirmativeMatch(source, rule.patterns)) {
      reasons.push(rule.label);
    }
  }

  if (options.emergencyWarning && !reasons.length) {
    reasons.push('Red-flag phrase stated affirmatively');
  }

  if (reasons.length > 0) {
    return { tier: 'urgent', priority: 3, reasons, explainable: true };
  }

  for (const rule of SOON_RULES) {
    if (findAffirmativeMatch(source, rule.patterns)) {
      reasons.push(rule.label);
    }
  }

  if (reasons.length > 0) {
    return { tier: 'soon', priority: 2, reasons, explainable: true };
  }

  return { tier: 'routine', priority: 1, reasons: ['No urgent or priority triggers stated'], explainable: true };
}

/**
 * Cross-checks patient-recorded allergies against drugs mentioned in transcript.
 * Strictly returns informational flags for the doctor — never medical advice.
 * @param {string} allergies
 * @param {string} text
 * @returns {Array<{ allergyClass: string, matchedDrug: string, message: string }>}
 */
function checkAllergyConflicts(allergies, text) {
  const allergyText = String(allergies || '').trim();
  const medText = String(text || '').trim();
  if (!allergyText || !medText) return [];
  if (/^(none|no|nil|n\/a|na|no known)/i.test(allergyText)) return [];

  const flags = [];
  for (const group of ALLERGY_CLASSES) {
    const hasAllergy = group.allergyPatterns.some((re) => re.test(allergyText));
    if (!hasAllergy) continue;
    const drugHit = findAffirmativeMatch(medText, group.drugPatterns);
    if (drugHit) {
      flags.push({
        allergyClass: group.allergy,
        matchedDrug: drugHit,
        message: `Possible allergy conflict to verify: patient record lists "${group.allergy}" allergy and "${drugHit}" was mentioned.`
      });
    }
  }
  return flags;
}

/**
 * Sorts queue items so the sickest patients (`urgent` > `soon` > `routine`) appear first.
 * @param {Array<{ triage?: { priority?: number }, createdAt?: string }>} items
 */
function sortTriageQueue(items) {
  return [...items].sort((a, b) => {
    const pa = a?.triage?.priority || 1;
    const pb = b?.triage?.priority || 1;
    if (pb !== pa) return pb - pa;
    return String(b?.createdAt || '').localeCompare(String(a?.createdAt || ''));
  });
}

module.exports = {
  classifyTriage,
  checkAllergyConflicts,
  sortTriageQueue
};
