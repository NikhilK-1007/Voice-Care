/**
 * VoiceCare Clinical Speech-to-Text Autocorrect
 *
 * Fixes common speech-to-text homophones and misspellings in clinical intake
 * (e.g. "beaver" -> "fever", "chest pane" -> "chest pain", "have coffee" -> "have cough")
 * without inventing symptoms, diagnosing, or altering non-Latin scripts.
 */
(function (root) {
  const RULES = [
    // Unambiguous STT homophones & misspellings
    { pattern: /\bbeaver\b/gi, replace: 'fever', label: 'beaver → fever' },
    { pattern: /\b(feaver|fevar|fiver)\b/gi, replace: 'fever', label: 'fever' },
    { pattern: /\b(hedache|headick|head ache)\b/gi, replace: 'headache', label: 'headache' },
    { pattern: /\b(dizzyness|dizines|dizzines)\b/gi, replace: 'dizziness', label: 'dizziness' },
    { pattern: /\b(diarhea|dyaria|diarrhoea)\b/gi, replace: 'diarrhea', label: 'diarrhea' },
    { pattern: /\b(noshia|nausia|naushea)\b/gi, replace: 'nausea', label: 'nausea' },
    { pattern: /\b(vomitting|vometing|bomiting)\b/gi, replace: 'vomiting', label: 'vomiting' },
    { pattern: /\b(brething|breething)\b/gi, replace: 'breathing', label: 'breathing' },
    { pattern: /\b(breathlesness|breathlesnes)\b/gi, replace: 'breathlessness', label: 'breathlessness' },
    { pattern: /\b(stomac|stomack)\b/gi, replace: 'stomach', label: 'stomach' },
    { pattern: /\bstomachache\b/gi, replace: 'stomach ache', label: 'stomach ache' },
    { pattern: /\b(diabetis|diabities|diabete)\b/gi, replace: 'diabetes', label: 'diabetes' },
    { pattern: /\b(suger)\b/gi, replace: 'sugar', label: 'sugar' },
    { pattern: /\b(paracetmol|paracitamol|peracetamol)\b/gi, replace: 'paracetamol', label: 'paracetamol' },
    { pattern: /\b(metformine|metphormin)\b/gi, replace: 'metformin', label: 'metformin' },
    { pattern: /\b(sweling)\b/gi, replace: 'swelling', label: 'swelling' },
    { pattern: /\b(throt)\b/gi, replace: 'throat', label: 'throat' },
    { pattern: /\b(weekness|weaknes)\b/gi, replace: 'weakness', label: 'weakness' },
    { pattern: /\b(medicin|medicene|medisin)\b/gi, replace: 'medicine', label: 'medicine' },
    { pattern: /\b(teblet)\b/gi, replace: 'tablet', label: 'tablet' },
    { pattern: /\b(allargy|alergy)\b/gi, replace: 'allergy', label: 'allergy' },
    { pattern: /\bbeepy\b/gi, replace: 'BP', label: 'beepy → BP' },

    // Context-aware homophones (only replaced in clear symptom phrasing)
    {
      pattern: /\b(have|had|with|since|dry|wet|bad|mild|severe|chronic)\s+coffee\b/gi,
      replace: '$1 cough',
      label: 'coffee → cough'
    },
    {
      pattern: /\b(chest|head|back|stomach|knee|body|joint|throat|ear|neck|leg|arm|severe|mild|sharp|dull)\s+pane\b/gi,
      replace: '$1 pain',
      label: 'pane → pain'
    },
    {
      pattern: /\b(feel|feeling|very|quite|too)\s+week\b/gi,
      replace: '$1 weak',
      label: 'week → weak'
    }
  ];

  function preserveCase(match, replacement) {
    if (replacement.includes('$1')) return replacement;
    if (match === match.toUpperCase() && match.length > 1) return replacement.toUpperCase();
    if (match[0] && match[0] === match[0].toUpperCase()) {
      return replacement.charAt(0).toUpperCase() + replacement.slice(1);
    }
    return replacement;
  }

  /**
   * Applies safe clinical STT corrections to `text`.
   * Returns `{ text, changed, changes }`.
   */
  function correctTranscript(rawText) {
    const original = String(rawText || '');
    if (!original.trim()) {
      return { text: original, changed: false, changes: [] };
    }

    let current = original;
    const changes = [];

    for (const rule of RULES) {
      const re = new RegExp(rule.pattern.source, rule.pattern.flags);
      current = current.replace(re, (...args) => {
        const match = args[0];
        const p1 = args[1];
        const out = rule.replace.includes('$1')
          ? rule.replace.replace('$1', p1)
          : preserveCase(match, rule.replace);
        if (out !== match) {
          changes.push(`${match} → ${out}`);
        }
        return out;
      });
    }

    return {
      text: current,
      changed: current !== original,
      changes: [...new Set(changes)]
    };
  }

  const api = { correctTranscript };
  if (typeof window !== 'undefined') {
    window.VOICECARE_AUTOCORRECT = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
