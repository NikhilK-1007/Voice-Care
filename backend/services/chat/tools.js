/**
 * Validated chatbot tools: create_bug_report and get_ticket_status.
 *
 * Security model:
 * - Every read/write is strictly scoped to the caller's verified userId.
 * - When Supabase is configured and a Bearer token is supplied, calls pass
 *   through the caller's own JWT so Postgres RLS enforces ownership too.
 * - When Supabase is not configured (local dev/tests/guest mode), a bounded
 *   in-memory store scoped by userId provides full functionality without
 *   weakening isolation.
 */

const crypto = require('crypto');

const ALLOWED_SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);
const ALLOWED_STATUSES = new Set(['open', 'in_review', 'resolved', 'closed']);
const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const TICKET_ID_RE = /^VC-[A-Z0-9]{6,10}$/;

const TOOL_DECLARATIONS = [
  {
    name: 'create_bug_report',
    description:
      'Save a bug report ONLY after the user has explicitly confirmed the summary. ' +
      'Never call this before user confirmation.',
    parameters: {
      type: 'OBJECT',
      properties: {
        what_happened: { type: 'STRING', description: 'Short description of the problem.' },
        expected_result: { type: 'STRING', description: 'What the user expected to happen.' },
        steps: { type: 'STRING', description: 'Steps to reproduce, or "I don\'t know".' },
        frequency: { type: 'STRING', description: 'How often it happens (e.g. always, sometimes, once).' },
        severity: { type: 'STRING', description: 'One of: low, medium, high, critical.' },
        idempotency_key: { type: 'STRING', description: 'Unique client key to prevent duplicate tickets.' }
      },
      required: ['what_happened']
    }
  },
  {
    name: 'get_ticket_status',
    description: 'Look up the status of a bug report ticket belonging to the current user.',
    parameters: {
      type: 'OBJECT',
      properties: {
        ticket_id: { type: 'STRING', description: 'Ticket ID in format VC-XXXXXX.' }
      },
      required: ['ticket_id']
    }
  }
];

// Bounded per-process store for local dev / guest / automated tests
const memoryTickets = new Map(); // ticket_id -> row
const memoryIdempotency = new Map(); // `${userId}:${idempotencyKey}` -> ticket_id
const memoryConversations = new Map(); // conversation_id -> { id, user_id, title, messages: [], created_at, updated_at }

function resetMemoryStore() {
  memoryTickets.clear();
  memoryIdempotency.clear();
  memoryConversations.clear();
}

function generateTicketId() {
  return `VC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function cleanText(value, maxLen, fallback = '') {
  const s = String(value ?? '').trim();
  if (!s) return fallback;
  return s.slice(0, maxLen);
}

function inferSeverity(text) {
  const lower = String(text || '').toLowerCase();
  if (/(crash|won't open|cannot open|data loss|lost all|freeze|band ho gaya)/.test(lower)) return 'high';
  if (/(stuck|fail|error|broken|not working|nahi chal|kaam nahi)/.test(lower)) return 'medium';
  if (/(typo|alignment|color|minor|small|slow)/.test(lower)) return 'low';
  return 'medium';
}

function validateBugReportInput(raw = {}) {
  const whatHappened = cleanText(raw.whatHappened ?? raw.what_happened, 4000);
  if (!whatHappened || whatHappened.length < 3) {
    return { error: 'Please describe what happened (at least 3 characters).' };
  }

  const expectedResult = cleanText(raw.expectedResult ?? raw.expected_result, 2000, "I don't know");
  const steps = cleanText(raw.steps, 3000, "I don't know");
  const frequency = cleanText(raw.frequency, 200, "I don't know");

  const rawSeverity = String(raw.severity || '').trim().toLowerCase();
  const severity = ALLOWED_SEVERITIES.has(rawSeverity)
    ? rawSeverity
    : inferSeverity(`${whatHappened} ${expectedResult}`);

  const rawIdem = cleanText(raw.idempotencyKey ?? raw.idempotency_key, 128);
  const idempotencyKey = rawIdem && /^[A-Za-z0-9_.:-]{8,128}$/.test(rawIdem) ? rawIdem : null;

  const rawDevice = raw.deviceInfo ?? raw.device_info ?? {};
  const deviceInfo = {
    appVersion: cleanText(rawDevice.appVersion || rawDevice.app_version, 40, 'unknown'),
    deviceModel: cleanText(rawDevice.deviceModel || rawDevice.device_model, 120, 'unknown'),
    osVersion: cleanText(rawDevice.osVersion || rawDevice.os_version, 80, 'unknown'),
    platform: cleanText(rawDevice.platform, 40, 'android')
  };

  let screenshot = null;
  if (raw.screenshot && typeof raw.screenshot === 'object') {
    const mime = String(raw.screenshot.mimeType || raw.screenshot.type || '').toLowerCase();
    const base64 = String(raw.screenshot.data || '');
    if (!ALLOWED_IMAGE_MIME.has(mime)) {
      return { error: 'Screenshot must be a PNG, JPEG, or WebP image.' };
    }
    const approxBytes = Math.floor((base64.length * 3) / 4);
    if (approxBytes > MAX_SCREENSHOT_BYTES) {
      return { error: 'Screenshot is too large. Maximum size is 5 MB.' };
    }
    screenshot = { mimeType: mime, sizeBytes: approxBytes, name: cleanText(raw.screenshot.name, 100, 'screenshot') };
  }

  const conversationId = cleanText(raw.conversationId ?? raw.conversation_id, 64) || null;

  return {
    data: {
      what_happened: whatHappened,
      expected_result: expectedResult,
      steps,
      frequency,
      severity,
      idempotency_key: idempotencyKey,
      device_info: deviceInfo,
      screenshot,
      conversation_id: conversationId
    }
  };
}

function supabaseConfig() {
  return {
    url: String(process.env.SUPABASE_URL || '').replace(/\/+$/, ''),
    anonKey: String(process.env.SUPABASE_ANON_KEY || '').trim()
  };
}

function canUseSupabase(ctx) {
  const { url, anonKey } = supabaseConfig();
  return Boolean(url && anonKey && ctx && ctx.accessToken && ctx.isSupabaseUser);
}

function toPublicTicket(row) {
  return {
    ticketId: row.ticket_id,
    userId: row.user_id,
    whatHappened: row.what_happened,
    expectedResult: row.expected_result,
    steps: row.steps,
    frequency: row.frequency,
    deviceInfo: row.device_info || {},
    severity: row.severity,
    status: ALLOWED_STATUSES.has(row.status) ? row.status : 'open',
    screenshotPath: row.screenshot_path || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at
  };
}

async function createBugReport(rawInput, ctx) {
  if (!ctx || !ctx.userId) {
    return { ok: false, error: 'Authentication required to submit a bug report.' };
  }

  const validated = validateBugReportInput(rawInput);
  if (validated.error) {
    return { ok: false, error: validated.error };
  }
  const data = validated.data;

  // Supabase path with caller's JWT (RLS enforced)
  if (canUseSupabase(ctx)) {
    const { url, anonKey } = supabaseConfig();
    if (data.idempotency_key) {
      const existingRes = await fetch(
        `${url}/rest/v1/bug_reports?idempotency_key=eq.${encodeURIComponent(data.idempotency_key)}&user_id=eq.${encodeURIComponent(ctx.userId)}&select=*&limit=1`,
        {
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${ctx.accessToken}`,
            Accept: 'application/json'
          }
        }
      );
      if (existingRes.ok) {
        const rows = await existingRes.json();
        if (Array.isArray(rows) && rows[0]) {
          return { ok: true, duplicate: true, ticket: toPublicTicket(rows[0]) };
        }
      }
    }

    const ticketId = generateTicketId();
    const payload = {
      ticket_id: ticketId,
      idempotency_key: data.idempotency_key,
      user_id: ctx.userId,
      conversation_id: data.conversation_id && /^[0-9a-f-]{36}$/i.test(data.conversation_id)
        ? data.conversation_id
        : null,
      what_happened: data.what_happened,
      expected_result: data.expected_result,
      steps: data.steps,
      frequency: data.frequency,
      device_info: data.device_info,
      severity: data.severity,
      status: 'open'
    };

    const res = await fetch(`${url}/rest/v1/bug_reports`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${ctx.accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      // Log upstream detail, but never echo schema or policy text to the client.
      console.error('[VoiceCare Chat] Bug report save failed:', res.status, body.slice(0, 160));
      return { ok: false, error: `Could not save bug report (${res.status}). Please try again.` };
    }
    const created = await res.json();
    const row = Array.isArray(created) ? created[0] : created;
    return { ok: true, duplicate: false, ticket: toPublicTicket(row) };
  }

  // Local owner-scoped fallback store (used in offline dev/tests/guest mode)
  if (data.idempotency_key) {
    const idemKey = `${ctx.userId}:${data.idempotency_key}`;
    const existingId = memoryIdempotency.get(idemKey);
    if (existingId && memoryTickets.has(existingId)) {
      return { ok: true, duplicate: true, ticket: toPublicTicket(memoryTickets.get(existingId)) };
    }
  }

  const now = new Date().toISOString();
  const ticketId = generateTicketId();
  const row = {
    ticket_id: ticketId,
    idempotency_key: data.idempotency_key,
    user_id: ctx.userId,
    conversation_id: data.conversation_id,
    what_happened: data.what_happened,
    expected_result: data.expected_result,
    steps: data.steps,
    frequency: data.frequency,
    device_info: data.device_info,
    severity: data.severity,
    status: 'open',
    screenshot_path: data.screenshot ? `${ctx.userId}/${ticketId}-${data.screenshot.name}` : null,
    created_at: now,
    updated_at: now
  };

  memoryTickets.set(ticketId, row);
  if (data.idempotency_key) {
    memoryIdempotency.set(`${ctx.userId}:${data.idempotency_key}`, ticketId);
  }
  return { ok: true, duplicate: false, ticket: toPublicTicket(row) };
}

async function getTicketStatus(rawTicketId, ctx) {
  if (!ctx || !ctx.userId) {
    return { ok: false, error: 'Authentication required to check ticket status.' };
  }
  const ticketId = String(rawTicketId || '').trim().toUpperCase();
  if (!TICKET_ID_RE.test(ticketId)) {
    return { ok: false, error: 'Please provide a valid ticket ID (like VC-1A2B3C).' };
  }

  if (canUseSupabase(ctx)) {
    const { url, anonKey } = supabaseConfig();
    const res = await fetch(
      `${url}/rest/v1/bug_reports?ticket_id=eq.${encodeURIComponent(ticketId)}&user_id=eq.${encodeURIComponent(ctx.userId)}&select=*&limit=1`,
      {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${ctx.accessToken}`,
          Accept: 'application/json'
        }
      }
    );
    if (!res.ok) {
      return { ok: false, error: `Could not look up ticket (${res.status}).` };
    }
    const rows = await res.json();
    if (!Array.isArray(rows) || !rows[0]) {
      return { ok: false, notFound: true, error: 'No ticket with that ID was found for your account.' };
    }
    return { ok: true, ticket: toPublicTicket(rows[0]) };
  }

  const row = memoryTickets.get(ticketId);
  // Strict owner isolation: return the same notFound message for missing & other users' tickets
  if (!row || row.user_id !== ctx.userId) {
    return { ok: false, notFound: true, error: 'No ticket with that ID was found for your account.' };
  }
  return { ok: true, ticket: toPublicTicket(row) };
}

async function listUserTickets(ctx) {
  if (!ctx || !ctx.userId) return [];
  if (canUseSupabase(ctx)) {
    const { url, anonKey } = supabaseConfig();
    const res = await fetch(
      `${url}/rest/v1/bug_reports?user_id=eq.${encodeURIComponent(ctx.userId)}&order=created_at.desc&limit=25`,
      {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${ctx.accessToken}`,
          Accept: 'application/json'
        }
      }
    );
    if (!res.ok) return [];
    const rows = await res.json();
    return Array.isArray(rows) ? rows.map(toPublicTicket) : [];
  }

  return Array.from(memoryTickets.values())
    .filter((row) => row.user_id === ctx.userId)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .map(toPublicTicket);
}

// Local conversation persistence helpers (owner-scoped)
function saveLocalConversationTurn(ctx, conversationId, userText, assistantText, titleHint) {
  const id = conversationId || crypto.randomUUID();
  const now = new Date().toISOString();
  let conv = memoryConversations.get(id);
  if (conv && conv.user_id !== ctx.userId) {
    // Never let one user append into another user's conversation
    return null;
  }
  if (!conv) {
    conv = {
      id,
      user_id: ctx.userId,
      title: cleanText(titleHint || userText, 60, 'New chat'),
      messages: [],
      created_at: now,
      updated_at: now
    };
    memoryConversations.set(id, conv);
  }
  if (userText) {
    conv.messages.push({ id: crypto.randomUUID(), role: 'user', content: userText, createdAt: now });
  }
  if (assistantText) {
    conv.messages.push({ id: crypto.randomUUID(), role: 'assistant', content: assistantText, createdAt: now });
  }
  conv.updated_at = now;
  return conv;
}

function listLocalConversations(ctx) {
  return Array.from(memoryConversations.values())
    .filter((c) => c.user_id === ctx.userId)
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
}

function deleteLocalConversation(ctx, conversationId) {
  const conv = memoryConversations.get(conversationId);
  if (!conv || conv.user_id !== ctx.userId) return false;
  memoryConversations.delete(conversationId);
  return true;
}

module.exports = {
  TOOL_DECLARATIONS,
  MAX_SCREENSHOT_BYTES,
  ALLOWED_IMAGE_MIME,
  TICKET_ID_RE,
  validateBugReportInput,
  createBugReport,
  getTicketStatus,
  listUserTickets,
  saveLocalConversationTurn,
  listLocalConversations,
  deleteLocalConversation,
  resetMemoryStore
};
