/**
 * VoiceCare visits API
 *
 * A server-side read API over the `summaries` table, so a doctor dashboard or a
 * second client can ask for visits without the phone. The caller's Supabase
 * access token is passed through, so row-level security still decides what the
 * caller may read. The server never holds a service key.
 */

const express = require('express');
const { normalizeSymptomTags } = require('../services/symptomTags');

const router = express.Router();

const FETCH_TIMEOUT_MS = 8000;
const MAX_LIMIT = 100;
const SELECT_COLUMNS = [
  'id',
  'patient_id',
  'patient_name',
  'patient_text',
  'language',
  'language_label',
  'summary',
  'english_summary',
  'urgent_flags',
  'missing_info',
  'quick_info',
  'metadata',
  'confirmed',
  'created_at',
  'updated_at',
  'reviewed_at',
  'doctor_note',
  'prescribed_medicines',
  'next_visit_at',
  'version',
  'symptom_tags'
].join(',');

// Same list without symptom_tags, for a project that has not run section 8.
const LEGACY_COLUMNS = SELECT_COLUMNS.split(',')
  .filter((name) => name !== 'symptom_tags')
  .join(',');

function supabaseConfig() {
  return {
    url: String(process.env.SUPABASE_URL || '').replace(/\/+$/, ''),
    key: String(process.env.SUPABASE_ANON_KEY || '')
  };
}

function accessToken(req) {
  const header = String(req.headers.authorization || '');
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : '';
}

/** One database row in the shape the phone already uses. */
function mapRow(row) {
  const englishSummary = row.english_summary || null;
  return {
    id: row.id,
    patientId: row.patient_id || null,
    patientName: row.patient_name || '',
    patientText: row.patient_text || '',
    language: row.language || 'en',
    languageLabel: row.language_label || 'English',
    summary: row.summary || {},
    englishSummary,
    symptomTags: normalizeSymptomTags(row.symptom_tags, row.patient_text, englishSummary?.symptoms),
    urgentFlags: Array.isArray(row.urgent_flags) ? row.urgent_flags : [],
    missingInfo: Array.isArray(row.missing_info) ? row.missing_info : [],
    quickInfo: row.quick_info || {},
    metadata: row.metadata || {},
    confirmed: Boolean(row.confirmed),
    reviewedAt: row.reviewed_at || null,
    doctorNote: row.doctor_note || '',
    prescribedMeds: row.prescribed_medicines || '',
    nextVisitAt: row.next_visit_at || null,
    version: Number(row.version) || 1,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null
  };
}

async function fetchVisits(token, limit, columns = SELECT_COLUMNS) {
  const { url, key } = supabaseConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(
      `${url}/rest/v1/summaries?select=${columns}&order=created_at.desc&limit=${limit}`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${token}`,
          Accept: 'application/json'
        },
        signal: controller.signal
      }
    );
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      // A project that has not run section 8 of schema.sql has no symptom_tags.
      // Read the other columns instead of failing the whole list.
      if (columns === SELECT_COLUMNS && /symptom_tags/i.test(body)) {
        clearTimeout(timer);
        return fetchVisits(token, limit, LEGACY_COLUMNS);
      }
      // Keep the upstream body in the server log only. It can name tables and
      // columns, and the client does not need it.
      console.error('[VoiceCare API] Visits read failed:', res.status, body.slice(0, 160));
      throw new Error(`Cloud store answered ${res.status}`);
    }
    const rows = await res.json();
    return Array.isArray(rows) ? rows : [];
  } finally {
    clearTimeout(timer);
  }
}

function parseLimit(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 50;
  return Math.min(Math.floor(number), MAX_LIMIT);
}

function matchesQuery(visit, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  const hay = [
    visit.patientName,
    visit.englishSummary?.mainHealthConcern || '',
    visit.patientText,
    visit.symptomTags.join(' ')
  ]
    .join(' ')
    .toLowerCase();
  return hay.includes(needle);
}

async function loadForRequest(req, res) {
  const { url, key } = supabaseConfig();
  if (!url || !key) {
    res.status(503).json({
      success: false,
      error: 'Cloud store is not configured on this server.',
      retryable: false
    });
    return null;
  }
  const token = accessToken(req);
  if (!token) {
    res.status(401).json({
      success: false,
      error: 'Sign in to read visits from the cloud.',
      retryable: false
    });
    return null;
  }
  try {
    const rows = await fetchVisits(token, parseLimit(req.query.limit));
    return rows.map(mapRow);
  } catch (err) {
    res.status(502).json({
      success: false,
      error:
        err?.name === 'AbortError'
          ? 'The cloud store took too long to answer.'
          : 'The cloud store could not answer. Please try again.',
      retryable: true
    });
    return null;
  }
}

/** GET /api/visits?symptom=Fever&q=asha&limit=50 */
router.get('/visits', async (req, res) => {
  const visits = await loadForRequest(req, res);
  if (!visits) return;

  const symptom = String(req.query.symptom || '').trim();
  const query = String(req.query.q || '').trim();
  const list = visits.filter(
    (visit) =>
      (symptom === '' || symptom.toLowerCase() === 'all' || visit.symptomTags.includes(symptom)) &&
      matchesQuery(visit, query)
  );

  return res.json({ success: true, data: { visits: list, count: list.length } });
});

/** GET /api/visits/stats — one patient count per fixed symptom. */
router.get('/visits/stats', async (req, res) => {
  const visits = await loadForRequest(req, res);
  if (!visits) return;

  const perTag = new Map();
  const all = new Set();
  for (const visit of visits) {
    const key = visit.patientId || `name:${String(visit.patientName || '').toLowerCase()}`;
    all.add(key);
    for (const tag of visit.symptomTags) {
      if (!perTag.has(tag)) perTag.set(tag, new Set());
      perTag.get(tag).add(key);
    }
  }

  const counts = { All: all.size };
  for (const [tag, set] of perTag) counts[tag] = set.size;
  return res.json({ success: true, data: { counts, visits: visits.length } });
});

module.exports = router;
module.exports.mapRow = mapRow;
module.exports.SELECT_COLUMNS = SELECT_COLUMNS;
