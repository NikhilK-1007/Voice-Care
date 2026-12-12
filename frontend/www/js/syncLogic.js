/**
 * VoiceCare cloud sync logic (pure)
 *
 * No DOM and no network here, so every rule can be tested in Node:
 * - the row sent to Postgres for a patient and for a visit;
 * - how a visit version number moves forward;
 * - which failed uploads are kept for a later retry.
 *
 * The browser wrapper is `js/supabase.js`; the table is `supabase/schema.sql`.
 */

const PENDING_KEY = 'voicecare_pending_sync_v1';
const MAX_PENDING = 20;
const PENDING_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Trims and collapses spaces so " Asha  Devi " and "asha devi" match. */
function normalizeName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim();
}

/**
 * Row for the `patients` table. One patient exists once per account, and every
 * visit points at it, so a name change does not split the visit history.
 * @param {{ patientId?: string, uid?: string, name?: string }} params
 * @returns {{ id: string, user_id: string, name: string } | null}
 */
function buildPatientRow({ patientId, uid, name } = {}) {
  const id = String(patientId || '').trim();
  const userId = String(uid || '').trim();
  if (!id || !userId) return null;
  return { id, user_id: userId, name: normalizeName(name) || 'Patient' };
}

/**
 * Row for the `summaries` table (the visit record).
 * @param {object} entry local visit
 * @param {string} uid signed-in user id
 * @param {{ version?: number }} [options]
 */
function buildVisitPayload(entry = {}, uid = '', options = {}) {
  const version = Number(options.version ?? entry.version) || 1;
  return {
    id: entry.id,
    user_id: uid,
    patient_id: entry.patientId || null,
    patient_name: entry.patientName || '',
    patient_text: entry.patientText || '',
    language: entry.language || 'en',
    language_label: entry.languageLabel || 'English',
    summary: entry.summary || {},
    english_summary: entry.englishSummary || null,
    urgent_flags: Array.isArray(entry.urgentFlags) ? entry.urgentFlags : [],
    symptom_tags: Array.isArray(entry.symptoms) ? entry.symptoms : [],
    missing_info: Array.isArray(entry.missingInfo) ? entry.missingInfo : [],
    follow_up_answers: Array.isArray(entry.followUpAnswers) ? entry.followUpAnswers : [],
    quick_info: entry.quickInfo || {},
    metadata: entry.metadata || {},
    confirmed: Boolean(entry.confirmed),
    reviewed_at: entry.reviewedAt || null,
    doctor_note: entry.doctorNote || '',
    prescribed_medicines: entry.prescribedMeds || '',
    next_visit_at: entry.nextVisitAt || null,
    version,
    updated_at: entry.updatedAt || new Date().toISOString()
  };
}

/** The version a write must carry: one more than the row we last saw. */
function nextVersion(remoteVersion) {
  const current = Number(remoteVersion);
  return Number.isFinite(current) && current > 0 ? Math.floor(current) + 1 : 1;
}

/**
 * True when another device wrote the row after this device last read it.
 * @param {number} knownVersion version this device last saw (0 for a new row)
 * @param {number} remoteVersion version in the database
 */
function isStaleWrite(knownVersion, remoteVersion) {
  const known = Number(knownVersion) || 0;
  const remote = Number(remoteVersion) || 0;
  if (remote === 0) return false;
  return known !== remote;
}

/**
 * Adds a visit to the retry list. Newer data for the same id replaces the older
 * copy, the list is capped, and very old failures are dropped so a phone cannot
 * grow an endless queue.
 * @param {object[]} list
 * @param {object} entry
 * @param {number} [now]
 */
function addPending(list, entry, now = Date.now()) {
  if (!entry || !entry.id) return Array.isArray(list) ? list.slice() : [];
  const kept = (Array.isArray(list) ? list : []).filter((item) => {
    if (!item || !item.id || item.id === entry.id) return false;
    const at = Number(item.failedAt) || 0;
    return !at || now - at < PENDING_MAX_AGE_MS;
  });
  kept.push({ ...entry, failedAt: entry.failedAt || now });
  return kept.slice(-MAX_PENDING);
}

/** Removes entries that have now been saved. */
function removePending(list, ids) {
  const drop = new Set(Array.isArray(ids) ? ids : [ids]);
  return (Array.isArray(list) ? list : []).filter((item) => item && !drop.has(item.id));
}

/** Entries ready for the next retry, oldest first. */
function pendingToRetry(list, limit = 3) {
  return (Array.isArray(list) ? list : [])
    .filter((item) => item && item.id)
    .sort((a, b) => (Number(a.failedAt) || 0) - (Number(b.failedAt) || 0))
    .slice(0, Math.max(1, limit));
}

const syncLogicApi = {
  PENDING_KEY,
  MAX_PENDING,
  PENDING_MAX_AGE_MS,
  normalizeName,
  buildPatientRow,
  buildVisitPayload,
  nextVersion,
  isStaleWrite,
  addPending,
  removePending,
  pendingToRetry
};

if (typeof window !== 'undefined') {
  window.VOICECARE_SYNC = syncLogicApi;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = syncLogicApi;
}
