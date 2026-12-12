/**
 * VoiceCare Privacy Engine
 *
 * 1. Tamper-evident SHA-256 hash-chained audit log (zero PHI stored)
 * 2. DPDP Act 2023 consent hash generator
 * 3. Privacy-preserving outbreak cluster signals (k-anonymity + Laplace DP noise)
 */

const crypto = require('crypto');

const GENESIS_HASH = '0'.repeat(64);

function sha256Hex(input) {
  return crypto.createHash('sha256').update(String(input || ''), 'utf8').digest('hex');
}

/**
 * Computes a deterministic DPDP consent hash for printing in the PDF footer.
 * @param {{ visitRef?: string, method?: string, timestamp?: string, scope?: string }} input
 */
function createConsentRecord(input = {}) {
  const timestamp = input.timestamp || new Date().toISOString();
  const method = input.method || 'tap';
  const scope = input.scope || 'clinical_intake_translation';
  const visitRef = String(input.visitRef || 'local-session').slice(0, 64);
  const hash = sha256Hex(`DPDP|${visitRef}|${method}|${scope}|${timestamp}`).slice(0, 16);
  return { timestamp, method, scope, visitRef, hash };
}

/**
 * Appends a PHI-free event to a SHA-256 hash-chained audit log.
 * @param {Array<object>} chain
 * @param {{ eventType: string, visitRef?: string, role?: string, timestamp?: string, meta?: object }} event
 */
function appendAuditEvent(chain, event) {
  const list = Array.isArray(chain) ? chain : [];
  const prevHash = list.length ? list[list.length - 1].entryHash : GENESIS_HASH;
  const index = list.length;
  const timestamp = event.timestamp || new Date().toISOString();
  const entry = {
    index,
    timestamp,
    eventType: String(event.eventType || 'unknown').slice(0, 48),
    visitRef: String(event.visitRef || 'none').slice(0, 64),
    role: event.role === 'assistant' ? 'assistant' : 'doctor',
    prevHash
  };
  const payload = `${entry.index}|${entry.timestamp}|${entry.eventType}|${entry.visitRef}|${entry.role}|${entry.prevHash}`;
  entry.entryHash = sha256Hex(payload);
  return [...list, entry];
}

/**
 * Verifies the entire audit chain. Detects any modification, deletion, or reorder.
 * @param {Array<object>} chain
 * @returns {{ valid: boolean, checked: number, brokenAt: number | null, reason: string | null }}
 */
function verifyAuditChain(chain) {
  if (!Array.isArray(chain)) {
    return { valid: false, checked: 0, brokenAt: 0, reason: 'Audit log is not an array.' };
  }
  let expectedPrev = GENESIS_HASH;
  for (let i = 0; i < chain.length; i += 1) {
    const entry = chain[i];
    if (!entry || entry.index !== i) {
      return { valid: false, checked: i, brokenAt: i, reason: `Sequence mismatch at index ${i}.` };
    }
    if (entry.prevHash !== expectedPrev) {
      return { valid: false, checked: i, brokenAt: i, reason: `Broken hash link at index ${i}.` };
    }
    const payload = `${entry.index}|${entry.timestamp}|${entry.eventType}|${entry.visitRef}|${entry.role}|${entry.prevHash}`;
    const recomputed = sha256Hex(payload);
    if (entry.entryHash !== recomputed) {
      return { valid: false, checked: i, brokenAt: i, reason: `Tampered payload detected at index ${i}.` };
    }
    expectedPrev = entry.entryHash;
  }
  return { valid: true, checked: chain.length, brokenAt: null, reason: null };
}

/**
 * Samples Laplace noise with scale b = sensitivity / epsilon.
 * Accepts optional deterministic `rng` returning [0, 1) for tests.
 */
function sampleLaplace(scale, rng = Math.random) {
  const u = Math.max(1e-9, Math.min(1 - 1e-9, rng())) - 0.5;
  return -scale * Math.sign(u) * Math.log(1 - 2 * Math.abs(u));
}

/**
 * Aggregates fixed symptom tags into privacy-preserving district-level clusters.
 * Enforces k-anonymity (suppresses counts < k) and adds Laplace DP noise.
 * Never returns any patient name, ID, or individual record.
 *
 * @param {Array<{ symptomTags?: string[], district?: string }>} visits
 * @param {{ k?: number, epsilon?: number, district?: string, noNoise?: boolean }} [options]
 */
function computeOutbreakClusters(visits, options = {}) {
  const k = Math.max(2, Number(options.k) || 3);
  const epsilon = Math.max(0.1, Number(options.epsilon) || 1.0);
  const scale = 1 / epsilon;
  const rows = Array.isArray(visits) ? visits : [];

  const tagCounts = new Map();
  const pairCounts = new Map();

  for (const visit of rows) {
    const tags = Array.isArray(visit?.symptomTags)
      ? [...new Set(visit.symptomTags.map((t) => String(t).trim()).filter(Boolean))].sort()
      : [];
    for (const tag of tags) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }
    for (let i = 0; i < tags.length; i += 1) {
      for (let j = i + 1; j < tags.length; j += 1) {
        const pair = `${tags[i]} + ${tags[j]}`;
        pairCounts.set(pair, (pairCounts.get(pair) || 0) + 1);
      }
    }
  }

  const noisyCount = (trueCount) => {
    if (options.noNoise) return trueCount;
    return Math.max(0, Math.round(trueCount + sampleLaplace(scale, options.rng)));
  };

  const symptoms = [];
  let suppressedCount = 0;
  for (const [symptom, count] of tagCounts.entries()) {
    if (count < k) {
      suppressedCount += 1;
      continue;
    }
    symptoms.push({ symptom, count: noisyCount(count) });
  }
  symptoms.sort((a, b) => b.count - a.count);

  const clusters = [];
  for (const [cluster, count] of pairCounts.entries()) {
    if (count < k) continue;
    clusters.push({
      cluster,
      count: noisyCount(count),
      signal: count >= k * 2 ? 'elevated' : 'watch'
    });
  }
  clusters.sort((a, b) => b.count - a.count);

  return {
    district: options.district || 'Local Clinic District',
    privacyGuarantee: {
      kAnonymity: k,
      differentialPrivacy: !options.noNoise,
      epsilon,
      suppressedSmallGroups: suppressedCount
    },
    totalVisitsAnalyzed: rows.length >= k ? noisyCount(rows.length) : 0,
    symptoms,
    clusters
  };
}

module.exports = {
  GENESIS_HASH,
  sha256Hex,
  createConsentRecord,
  appendAuditEvent,
  verifyAuditChain,
  computeOutbreakClusters
};
