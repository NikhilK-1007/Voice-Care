/**
 * VoiceCare In-App Chatbot Routes
 *
 * - POST   /api/chat/stream             SSE streaming chat + tool-gated bug reporting
 * - GET    /api/chat/faq                Public editable FAQ list from content/faq.json
 * - GET    /api/chat/conversations      Owner's saved conversations
 * - DELETE /api/chat/conversations/:id  Delete owner's conversation
 * - GET    /api/chat/tickets            Owner's bug report tickets
 * - GET    /api/chat/tickets/:ticketId  Single ticket status (owner only)
 * - POST   /api/chat/tickets            Confirmed bug report save (idempotent)
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { socketAddress } = require('../services/clientAddress');
const { loadFaq } = require('../services/chat/faqLoader');
const { handleChatStream, MAX_MESSAGE_CHARS } = require('../services/chat/chatService');
const {
  createBugReport,
  getTicketStatus,
  listUserTickets,
  saveLocalConversationTurn,
  listLocalConversations,
  deleteLocalConversation
} = require('../services/chat/tools');

const router = express.Router();

const chatLimiter = rateLimit({
  windowMs: Number(process.env.CHAT_RATE_WINDOW_MS) || 60 * 1000,
  max: () => Number(process.env.CHAT_RATE_LIMIT) || 25,
  keyGenerator: (req) => {
    const cid = String(req.get('x-client-id') || '').trim();
    if (/^[A-Za-z0-9_-]{8,64}$/.test(cid)) return `chat:cid:${cid}`;
    return `chat:ip:${socketAddress(req) || 'unknown'}`;
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.set('Retry-After', '60');
    res.status(429).json({
      success: false,
      error: 'Too many chat messages. Please wait a moment and try again.',
      retryable: true
    });
  }
});

/**
 * Resolves caller identity:
 * - If a valid Bearer token is present and Supabase is configured, verifies it with Supabase Auth.
 * - Otherwise requires a valid anonymous `X-Client-Id` scoped locally (guest mode).
 */
async function resolveChatUser(req) {
  const authHeader = String(req.get('authorization') || '');
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  const token = match ? match[1].trim() : '';
  const supabaseUrl = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const supabaseKey = String(process.env.SUPABASE_ANON_KEY || '').trim();

  if (token && supabaseUrl && supabaseKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: supabaseKey
        },
        signal: controller.signal
      });
      if (res.ok) {
        const user = await res.json();
        if (user && user.id) {
          return {
            userId: user.id,
            accessToken: token,
            isSupabaseUser: true
          };
        }
      }
    } catch {
      // Fall through to strict rejection for invalid tokens
    } finally {
      clearTimeout(timer);
    }
    return null;
  }

  const clientId = String(req.get('x-client-id') || '').trim();
  if (/^[A-Za-z0-9_-]{8,64}$/.test(clientId)) {
    return {
      userId: `guest:${clientId}`,
      accessToken: null,
      isSupabaseUser: false
    };
  }

  // Fallback anonymous local scope if the header is omitted in same-origin
  // dev. Use the socket address, never req.ip, so nobody can pretend to be
  // another guest by sending an X-Forwarded-For header.
  return {
    userId: `guest:${String(socketAddress(req) || 'local').replace(/[^A-Za-z0-9_.-]/g, '_')}`,
    accessToken: null,
    isSupabaseUser: false
  };
}

function sendSse(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

router.get('/chat/faq', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ success: true, items: loadFaq() });
});

router.post('/chat/stream', chatLimiter, async (req, res) => {
  const ctx = await resolveChatUser(req);
  if (!ctx) {
    return res.status(401).json({ success: false, error: 'Invalid or expired session token.' });
  }

  const {
    message,
    history,
    conversationId,
    bugDraft,
    confirmedBugReport,
    regenerate
  } = req.body || {};

  if (!confirmedBugReport) {
    const trimmed = String(message || '').trim();
    if (!trimmed) {
      return res.status(400).json({ success: false, error: 'Message cannot be empty.' });
    }
    if (trimmed.length > MAX_MESSAGE_CHARS) {
      return res.status(413).json({
        success: false,
        error: `Message is too long. Please keep it under ${MAX_MESSAGE_CHARS} characters.`
      });
    }
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abortController.abort();
  });

  let assistantBuffer = '';
  const emit = (event, data) => {
    if (event === 'delta' && data?.text) assistantBuffer += data.text;
    sendSse(res, event, data);
  };

  sendSse(res, 'meta', { conversationId: conversationId || null });

  try {
    await handleChatStream({
      message,
      history,
      bugDraft,
      confirmedBugReport,
      regenerate: Boolean(regenerate),
      ctx,
      emit,
      signal: abortController.signal
    });

    if (!ctx.isSupabaseUser && !abortController.signal.aborted && assistantBuffer) {
      saveLocalConversationTurn(
        ctx,
        conversationId,
        confirmedBugReport ? '[Confirmed bug report]' : String(message || '').trim(),
        assistantBuffer
      );
    }
  } catch {
    sendSse(res, 'error', { message: 'Something went wrong. Please retry.', retryable: true });
    sendSse(res, 'done', { ok: false });
  } finally {
    if (!res.writableEnded) res.end();
  }
});

router.get('/chat/conversations', async (req, res) => {
  const ctx = await resolveChatUser(req);
  if (!ctx) return res.status(401).json({ success: false, error: 'Unauthorized' });
  res.json({ success: true, conversations: listLocalConversations(ctx) });
});

router.delete('/chat/conversations/:id', async (req, res) => {
  const ctx = await resolveChatUser(req);
  if (!ctx) return res.status(401).json({ success: false, error: 'Unauthorized' });
  const deleted = deleteLocalConversation(ctx, String(req.params.id || ''));
  if (!deleted) {
    return res.status(404).json({ success: false, error: 'Conversation not found.' });
  }
  res.json({ success: true });
});

router.get('/chat/tickets', async (req, res) => {
  const ctx = await resolveChatUser(req);
  if (!ctx) return res.status(401).json({ success: false, error: 'Unauthorized' });
  const tickets = await listUserTickets(ctx);
  res.json({ success: true, tickets });
});

router.get('/chat/tickets/:ticketId', async (req, res) => {
  const ctx = await resolveChatUser(req);
  if (!ctx) return res.status(401).json({ success: false, error: 'Unauthorized' });
  const result = await getTicketStatus(req.params.ticketId, ctx);
  if (!result.ok) {
    return res.status(result.notFound ? 404 : 400).json({ success: false, error: result.error });
  }
  res.json({ success: true, ticket: result.ticket });
});

router.post('/chat/tickets', chatLimiter, async (req, res) => {
  const ctx = await resolveChatUser(req);
  if (!ctx) return res.status(401).json({ success: false, error: 'Unauthorized' });
  const result = await createBugReport(req.body || {}, ctx);
  if (!result.ok) {
    return res.status(400).json({ success: false, error: result.error });
  }
  res.status(result.duplicate ? 200 : 201).json({
    success: true,
    duplicate: Boolean(result.duplicate),
    ticket: result.ticket
  });
});

module.exports = router;
