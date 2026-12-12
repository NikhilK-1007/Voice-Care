/**
 * VoiceCare On-Device PII Redaction Engine
 *
 * Detects and replaces personally identifiable information BEFORE text leaves
 * the device / reaches any cloud LLM:
 *   - Aadhaar-style 12-digit numbers validated with the REAL Verhoeff checksum
 *   - Indian mobile numbers (+91 / 10-digit starting 6-9)
 *   - Email addresses
 *   - Ages ("42 years old", "age 42", "42 yrs")
 *   - Pincodes (6-digit Indian PIN) & explicit address lines
 *   - Explicit names ("my name is ...", "I am ...", plus optional knownName)
 *
 * Returns { redactedText, tokenMap, counts } and reinsertTokens() restores
 * real values strictly locally. Zero PHI is logged.
 */

// Verhoeff dihedral multiplication table d(j, k)
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
];

// Verhoeff permutation table p(pos % 8, num)
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]
];

/**
 * Validates a 12-digit Aadhaar-style number using the Verhoeff checksum.
 * @param {string} raw
 * @returns {boolean}
 */
function isValidVerhoeff(raw) {
  const digits = String(raw || '').replace(/[\s-]/g, '');
  if (!/^\d{12}$/.test(digits)) return false;
  if (digits[0] === '0' || digits[0] === '1') return false;
  let c = 0;
  const rev = digits.split('').reverse();
  for (let i = 0; i < rev.length; i += 1) {
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][Number(rev[i])]];
  }
  return c === 0;
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Redacts PII in `text` with reversible tokens like [PATIENT_1], [AADHAAR_1].
 * @param {string} text
 * @param {{ knownName?: string, knownPhone?: string }} [options]
 * @returns {{ redactedText: string, tokenMap: Record<string, string>, counts: Record<string, number>, totalRedacted: number }}
 */
function redactPII(text, options = {}) {
  let out = String(text || '');
  const tokenMap = {};
  const valueToToken = new Map();
  const counts = {
    aadhaar: 0,
    phone: 0,
    email: 0,
    patient: 0,
    age: 0,
    address: 0
  };

  function mint(kind, prefix, rawValue) {
    const clean = String(rawValue || '').trim();
    if (!clean) return rawValue;
    const key = `${kind}:${clean.toLowerCase()}`;
    if (valueToToken.has(key)) return valueToToken.get(key);
    counts[kind] += 1;
    const token = `[${prefix}_${counts[kind]}]`;
    tokenMap[token] = clean;
    valueToToken.set(key, token);
    return token;
  }

  // 1. Known patient name (if supplied from active patient card)
  const knownName = String(options.knownName || '').trim();
  if (knownName.length >= 2) {
    const re = new RegExp(`\\b${escapeRegExp(knownName)}\\b`, 'gi');
    out = out.replace(re, (m) => mint('patient', 'PATIENT', m));
  }

  // 2. Aadhaar-style 12-digit numbers (Verhoeff checksum validated)
  out = out.replace(/\b(\d{4}[\s-]?\d{4}[\s-]?\d{4})\b/g, (match) => {
    if (isValidVerhoeff(match)) {
      return mint('aadhaar', 'AADHAAR', match);
    }
    return match;
  });

  // 3. Email addresses
  out = out.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, (match) =>
    mint('email', 'EMAIL', match)
  );

  // 4. Indian phone numbers (+91 / 0 / 10-digit starting 6-9)
  out = out.replace(/(?:\+91[\s-]?|0)?\b([6-9]\d{4}[\s-]?\d{5})\b/g, (match) =>
    mint('phone', 'PHONE', match)
  );

  // 5. Known phone exact fallback
  const knownPhone = String(options.knownPhone || '').trim();
  if (knownPhone.length >= 8) {
    const re = new RegExp(escapeRegExp(knownPhone), 'g');
    out = out.replace(re, (m) => mint('phone', 'PHONE', m));
  }

  // 6. Explicit self-introduced names ("my name is Ramesh Gowda", "I am Priya")
  out = out.replace(
    /\b(my name is|patient name is|patient is|called)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/gi,
    (match, prefix, name) => {
      // Avoid redacting clinical phrases
      if (/^(fever|pain|cough|mild|severe|having|feeling|very|not|here|today)$/i.test(name)) {
        return match;
      }
      return `${prefix} ${mint('patient', 'PATIENT', name)}`;
    }
  );

  // 7. Explicit address phrases & Indian 6-digit pincodes
  out = out.replace(
    /\b(live(?:s|ing)?\s+(?:at|in)|address\s+is|from\s+(?:no\.?|#))\s+([^.,;\n]{4,60})/gi,
    (match, prefix, addr) => `${prefix} ${mint('address', 'ADDRESS', addr)}`
  );
  out = out.replace(/\b(?:pin(?:code)?[:\s-]*)?([1-8]\d{5})\b/gi, (match, pin) => {
    if (/^(pin|pincode)/i.test(match)) {
      return `PIN ${mint('address', 'ADDRESS', pin)}`;
    }
    return match;
  });

  // 8. Ages ("42 years old", "age 42", "42 yrs")
  out = out.replace(/\b(\d{1,3})\s*(?:years?\s*old|yrs?\s*old|yrs?\.?|yo)\b/gi, (match) =>
    mint('age', 'AGE', match)
  );

  const totalRedacted = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return { redactedText: out, tokenMap, counts, totalRedacted };
}

/**
 * Recursively re-inserts real local PII values back into a summary object or string.
 * @template T
 * @param {T} input
 * @param {Record<string, string>} tokenMap
 * @returns {T}
 */
function reinsertTokens(input, tokenMap) {
  if (!tokenMap || typeof tokenMap !== 'object') return input;
  const entries = Object.entries(tokenMap);
  if (!entries.length) return input;

  const replaceStr = (str) => {
    let res = str;
    for (const [token, val] of entries) {
      res = res.split(token).join(val);
    }
    return res;
  };

  if (typeof input === 'string') return replaceStr(input);
  if (Array.isArray(input)) return input.map((item) => reinsertTokens(item, tokenMap));
  if (input && typeof input === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(input)) {
      out[k] = reinsertTokens(v, tokenMap);
    }
    return out;
  }
  return input;
}

module.exports = {
  isValidVerhoeff,
  redactPII,
  reinsertTokens
};
