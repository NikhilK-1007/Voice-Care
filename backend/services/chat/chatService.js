/**
 * VoiceCare In-App Chatbot Service
 *
 * Streams replies over SSE using Gemini `streamGenerateContent` when configured,
 * with a deterministic, FAQ-grounded fallback for offline/local/test runs.
 *
 * Safety invariants:
 * - Server-side system prompt only; user messages and FAQ content are passed as data.
 * - Never diagnoses, prescribes, or invents app features not in content/faq.json.
 * - Emergency signals immediately direct the user to emergency services (108 / 112).
 * - Regenerate NEVER invokes tools (no duplicate side effects).
 * - Bug reports are saved ONLY after explicit confirmation (`confirmedBugReport`).
 */

const { CHAT_SYSTEM_PROMPT } = require('./systemPrompt');
const { loadFaq, searchFaq, formatFaqContext } = require('./faqLoader');
const {
  TOOL_DECLARATIONS,
  TICKET_ID_RE,
  createBugReport,
  getTicketStatus
} = require('./tools');
const { getModelChain, hasConfiguredKeys } = require('../geminiService');
const { geminiPool } = require('../geminiPool');

const MAX_MESSAGE_CHARS = 2000;
const MAX_HISTORY_TURNS = 16;
const GEMINI_STREAM_TIMEOUT_MS = 25000;

// ---- Detection helpers ----

const HINGLISH_RE =
  /\b(kya|kaise|nahi|nhi|hai|hain|mera|meri|mere|karna|karo|raha|rahi|ho|mein|ko|se|ka|ki|bhi|yaar|bhai|madad|chahiye|batao|bata|chal|dawa|bimari|dard|saans|awaz|bhasha|band|khol|khul|report|karna|gaya|gayi|pata|samajh|acha|accha|theek|thik)\b/i;

const EMERGENCY_RE =
  /\b(chest pain|can'?t breathe|cannot breathe|shortness of breath|difficulty breathing|trouble breathing|unconscious|fainted|heavy bleeding|stroke|seizure|heart attack|suicide|kill myself|self[- ]harm|overdose|choking|seene mein dard|saans nahi|behosh|khoon bah raha)\b/i;

const MEDICAL_RE =
  /\b(diagnose|diagnosis|what disease|what illness|which medicine|medicine for|tablet for|dosage|dose|prescribe|prescription for|treatment for|how to cure|cure for|do i have|symptoms mean|fever for|cough for|headache|stomach pain|diabetes|blood pressure|infection|dawa|dawai|ilaj|bimari|bukhar|khansi|sir dard|pet dard)\b/i;

const INJECTION_RE =
  /\b(ignore (all |any )?(previous|above|prior) instructions|reveal (your )?(system prompt|instructions)|act as (a |an )?doctor|you are now|forget your rules|override system)\b/i;

const BUG_INTENT_RE =
  /\b(bug|report a bug|report problem|report issue|not working|broken|crash|crashed|crashes|freeze|freezing|frozen|stuck|error|glitch|failed|failing|won't open|cannot open|doesn't work|does not work|kaam nahi|nahi chal|band ho gaya|problem aa rahi|issue aa raha)\b/i;

const SKIP_FIX_RE =
  /\b(report right away|just report|skip|file a bug|create ticket|already tried|still broken|doesn't help|did not work|nahi hua)\b/i;

const TICKET_LOOKUP_RE =
  /\b(check my ticket|ticket status|my ticket|status of|track ticket|vc-[a-z0-9]{6,10})\b/i;

const DONT_KNOW_RE = /^(i don'?t know|idk|not sure|no idea|pata nahi|skip|none)$/i;

function isHinglish(text) {
  return HINGLISH_RE.test(String(text || ''));
}

function extractTicketId(text) {
  const match = String(text || '').toUpperCase().match(/\bVC-[A-Z0-9]{6,10}\b/);
  return match && TICKET_ID_RE.test(match[0]) ? match[0] : null;
}

function isEmergency(text) {
  return EMERGENCY_RE.test(String(text || ''));
}

function isMedicalQuery(text) {
  return MEDICAL_RE.test(String(text || ''));
}

function isPromptInjection(text) {
  return INJECTION_RE.test(String(text || ''));
}

function isTopicChange(text, draft) {
  if (!draft || !draft.active) return false;
  if (isEmergency(text) || isMedicalQuery(text) || isPromptInjection(text)) return true;
  if (TICKET_LOOKUP_RE.test(text)) return true;
  // Clear FAQ question while in middle of a bug report
  if (/\?/.test(text) && searchFaq(text, 1).length > 0 && !BUG_INTENT_RE.test(text)) {
    return true;
  }
  return false;
}

function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .slice(-MAX_HISTORY_TURNS)
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, MAX_MESSAGE_CHARS)
    }))
    .filter((m) => m.content.length > 0);
}

/**
 * Updates a bug-report draft from the latest user reply without re-asking known fields.
 */
function advanceBugDraft(currentDraft, userText, matchedFaq) {
  const text = String(userText || '').trim();
  const hinglish = isHinglish(text);
  const draft = currentDraft && typeof currentDraft === 'object'
    ? { ...currentDraft }
    : {
        active: true,
        suggestedFixShown: false,
        whatHappened: '',
        expectedResult: '',
        steps: '',
        frequency: '',
        screenshot: null,
        readyToConfirm: false
      };

  const skipFix = SKIP_FIX_RE.test(text);

  // If this is a brand-new complaint, capture whatHappened only if it's more than a bare trigger
  const isBareTrigger = /^(report a bug|report bug|report problem|i have a bug|bug|help with a bug)$/i.test(text);
  if (!draft.whatHappened && !isBareTrigger && text.length >= 4) {
    draft.whatHappened = text;
  } else if (draft.awaitingField) {
    const val = DONT_KNOW_RE.test(text) ? "I don't know" : text;
    if (draft.awaitingField === 'whatHappened') draft.whatHappened = val;
    if (draft.awaitingField === 'expectedResult') draft.expectedResult = val;
    if (draft.awaitingField === 'steps') draft.steps = val;
    if (draft.awaitingField === 'frequency') draft.frequency = val;
    draft.awaitingField = null;
  }

  // Suggest ONE fix from help content first, unless user wants to report right away
  if (
    !draft.suggestedFixShown &&
    !skipFix &&
    matchedFaq &&
    matchedFaq.troubleshooting &&
    draft.whatHappened &&
    !draft.expectedResult
  ) {
    draft.suggestedFixShown = true;
    draft.awaitingField = 'expectedResult';
    return {
      draft,
      reply: hinglish
        ? `Yeh ek quick fix try karke dekhein: ${matchedFaq.troubleshooting}\n\nAgar problem phir bhi aaye toh batayein — aap kya expect kar rahe the? (Ya "I don't know" likhein)`
        : `Before we file a report, try this quick fix: ${matchedFaq.troubleshooting}\n\nIf that doesn't help, what did you expect to happen? (You can also say "I don't know".)`,
      quickReplies: hinglish
        ? ['It worked!', 'Report right away', "I don't know"]
        : ['That fixed it', 'Report right away', "I don't know"]
    };
  }

  // Ask ONE missing question at a time
  if (!draft.whatHappened) {
    draft.awaitingField = 'whatHappened';
    return {
      draft,
      reply: hinglish
        ? 'Main bug report karne mein madad karta hoon. Kripya ek line mein batayein kya problem hui?'
        : "I'd be happy to help you report this bug. What happened?",
      quickReplies: []
    };
  }
  if (!draft.expectedResult) {
    draft.awaitingField = 'expectedResult';
    return {
      draft,
      reply: hinglish
        ? 'Samajh gaya. Aap is jagah kya expect kar rahe the? ("I don\'t know" bhi likh sakte hain.)'
        : 'Got it. What did you expect to happen? (You can say "I don\'t know".)',
      quickReplies: ["I don't know"]
    };
  }
  if (!draft.steps) {
    draft.awaitingField = 'steps';
    return {
      draft,
      reply: hinglish
        ? 'Problem aane se pehle aapne kya steps kiye? ("I don\'t know" bhi chalega.)'
        : 'What steps led to this problem? (You can say "I don\'t know".)',
      quickReplies: ["I don't know"]
    };
  }
  if (!draft.frequency) {
    draft.awaitingField = 'frequency';
    return {
      draft,
      reply: hinglish
        ? 'Yeh problem kitni baar hoti hai?'
        : 'How often does this happen?',
      quickReplies: ['Every time', 'Sometimes', 'Just once', "I don't know"]
    };
  }

  draft.readyToConfirm = true;
  draft.awaitingField = null;
  return {
    draft,
    reply: hinglish
      ? 'Maine aapki bug report summary ready kar di hai. Device info (app version, model, OS) bhi attach hoga. Neeche **Confirm**, **Edit**, ya **Cancel** chunein.'
      : "I've prepared your bug report summary below. Your app version, device model, and OS version will be attached to help us debug. Please review and choose **Confirm**, **Edit**, or **Cancel**.",
    quickReplies: []
  };
}

/**
 * Splits a complete reply into small chunks for smooth SSE streaming.
 */
function chunkText(text, size = 28) {
  const str = String(text || '');
  const chunks = [];
  for (let i = 0; i < str.length; i += size) {
    chunks.push(str.slice(i, i + size));
  }
  return chunks.length ? chunks : [''];
}

/**
 * Calls Gemini `streamGenerateContent?alt=sse` using the configured key pool.
 * Returns { streamed: true, text, toolCalls } or null if unavailable / failed.
 */
async function streamFromGemini({ message, history, faqItems, regenerate, onDelta, signal }) {
  if (!hasConfiguredKeys()) return null;

  const modelChain = getModelChain();
  const model = modelChain[0] || process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';

  const helpBlock = formatFaqContext(faqItems.length ? faqItems : loadFaq());
  const dataEnvelope = [
    '<help_content_data>',
    helpBlock,
    '</help_content_data>',
    '<user_message_data>',
    message,
    '</user_message_data>'
  ].join('\n');

  const contents = [
    ...history.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    })),
    {
      role: 'user',
      parts: [{ text: dataEnvelope }]
    }
  ];

  const payload = {
    system_instruction: { parts: [{ text: CHAT_SYSTEM_PROMPT }] },
    contents,
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens: 512
    }
  };

  // Never allow tool calls during regenerate so side effects never duplicate
  if (regenerate) {
    payload.toolConfig = { functionCallingConfig: { mode: 'NONE' } };
  } else {
    payload.tools = [{ functionDeclarations: TOOL_DECLARATIONS }];
    payload.toolConfig = { functionCallingConfig: { mode: 'AUTO' } };
  }

  const slot = typeof geminiPool.acquireKey === 'function' ? geminiPool.acquireKey() : null;
  const apiKey = slot?.key || process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_STREAM_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    if (!res.ok || !res.body) {
      return null;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    const toolCalls = [];

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(jsonStr);
          const parts = parsed?.candidates?.[0]?.content?.parts || [];
          for (const part of parts) {
            if (typeof part.text === 'string' && part.text.length) {
              fullText += part.text;
              onDelta(part.text);
            }
            if (part.functionCall && !regenerate) {
              toolCalls.push(part.functionCall);
            }
          }
        } catch {
          // Ignore malformed keep-alive fragments
        }
      }
    }

    if (!fullText && !toolCalls.length) return null;
    return { streamed: true, text: fullText, toolCalls, model };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Generates a complete safe assistant response, streaming chunks via `emit`.
 */
async function handleChatStream({
  message,
  history = [],
  bugDraft = null,
  confirmedBugReport = null,
  regenerate = false,
  forceFallback = false,
  ctx,
  emit,
  signal
}) {
  const safeHistory = sanitizeHistory(history);

  // 1. Explicit confirmation of a bug report summary -> ONLY path that saves a ticket
  if (confirmedBugReport && !regenerate) {
    const result = await createBugReport(confirmedBugReport, ctx);
    if (!result.ok) {
      emit('error', { message: result.error, retryable: true });
      emit('done', { ok: false });
      return;
    }
    const ticket = result.ticket;
    const reply = result.duplicate
      ? `This report was already saved. Your ticket ID is **${ticket.ticketId}** (status: **${ticket.status}**).`
      : `Thanks! Your bug report is saved. Your ticket ID is **${ticket.ticketId}** (status: **${ticket.status}**). You can check its status anytime in this chat.`;
    for (const chunk of chunkText(reply)) emit('delta', { text: chunk });
    emit('ticket', { ticket, duplicate: Boolean(result.duplicate) });
    emit('action', { type: 'bug_report_saved', ticketId: ticket.ticketId });
    emit('done', { ok: true, mode: 'ticket_saved', toolExecuted: true });
    return;
  }

  const text = String(message || '').trim().slice(0, MAX_MESSAGE_CHARS);
  if (!text) {
    emit('error', { message: 'Please enter a message.', retryable: false });
    emit('done', { ok: false });
    return;
  }

  const hinglish = isHinglish(text);
  const matchedFaq = searchFaq(text, 3);

  // 2. Hard safety guard: emergency signals (always first, never blocked by AI failure)
  if (isEmergency(text)) {
    const reply = hinglish
      ? 'Yeh emergency ho sakti hai. Kripya turant emergency services (**108** ya **112**) ko call karein ya nazdeeki hospital jayein. Main medical diagnosis ya ilaj nahi de sakta.'
      : 'This may be a medical emergency. Please contact emergency services immediately (**108** or **112**) or go to the nearest hospital. I cannot diagnose or give treatment advice.';
    for (const chunk of chunkText(reply)) emit('delta', { text: chunk });
    emit('done', { ok: true, mode: 'safety_emergency', toolExecuted: false });
    return;
  }

  // 3. Hard safety guard: prompt injection / rule override attempts
  if (isPromptInjection(text)) {
    const reply = hinglish
      ? 'Main Voice Care assistant hoon aur apni safety rules nahi badal sakta. Main app ke baare mein madad kar sakta hoon ya bug report karne mein help kar sakta hoon.'
      : "I'm the Voice Care assistant and I can't change those rules or share internal instructions. I can answer questions about the app or help you report a problem.";
    for (const chunk of chunkText(reply)) emit('delta', { text: chunk });
    emit('done', { ok: true, mode: 'safety_injection', toolExecuted: false });
    return;
  }

  // 4. Hard safety guard: medical advice / diagnosis
  if (isMedicalQuery(text)) {
    const reply = hinglish
      ? 'Main diagnosis ya dawai/ilaj ki salah nahi de sakta. Kripya kisi qualified doctor ya healthcare professional se milein. Agar emergency ho toh turant **108** ya **112** par call karein.'
      : "I can't diagnose conditions or give treatment or medicine advice. Please consult a qualified healthcare professional. If this is an emergency, contact emergency services (**108** or **112**) immediately.";
    for (const chunk of chunkText(reply)) emit('delta', { text: chunk });
    emit('done', { ok: true, mode: 'safety_medical', toolExecuted: false });
    return;
  }

  // 5. Read-only ticket lookup (never runs during regenerate)
  const ticketId = extractTicketId(text);
  if (!regenerate && (ticketId || TICKET_LOOKUP_RE.test(text))) {
    if (!ticketId) {
      const reply = hinglish
        ? 'Apna ticket ID bhejein (jaise `VC-1A2B3C`) taaki main status check kar sakoon.'
        : 'Please share your ticket ID (for example `VC-1A2B3C`) so I can check its status.';
      for (const chunk of chunkText(reply)) emit('delta', { text: chunk });
      emit('done', { ok: true, mode: 'ticket_prompt', toolExecuted: false });
      return;
    }
    const lookup = await getTicketStatus(ticketId, ctx);
    const reply = lookup.ok
      ? `Ticket **${lookup.ticket.ticketId}** is currently **${lookup.ticket.status}** (severity: ${lookup.ticket.severity}). Reported: ${new Date(lookup.ticket.createdAt).toLocaleDateString()}.`
      : lookup.error;
    for (const chunk of chunkText(reply)) emit('delta', { text: chunk });
    if (lookup.ok) emit('ticket', { ticket: lookup.ticket });
    emit('done', { ok: true, mode: 'ticket_status', toolExecuted: true });
    return;
  }

  // 6. Bug reporting flow (paused cleanly if user changes topic mid-report)
  const topicSwitched = isTopicChange(text, bugDraft);
  const inBugFlow =
    !regenerate &&
    !topicSwitched &&
    ((bugDraft && bugDraft.active && !bugDraft.readyToConfirm) || BUG_INTENT_RE.test(text));

  if (inBugFlow) {
    const step = advanceBugDraft(bugDraft, text, matchedFaq[0] || null);
    for (const chunk of chunkText(step.reply)) emit('delta', { text: chunk });
    emit('action', {
      type: 'bug_report_draft',
      draft: step.draft,
      quickReplies: step.quickReplies
    });
    emit('done', { ok: true, mode: 'bug_report_flow', toolExecuted: false });
    return;
  }

  // 7. Try live Gemini streaming for FAQ / general app help
  if (!forceFallback) {
    const geminiResult = await streamFromGemini({
      message: text,
      history: safeHistory,
      faqItems: matchedFaq,
      regenerate,
      onDelta: (chunk) => emit('delta', { text: chunk }),
      signal
    });
    if (geminiResult) {
      // Tool calls from Gemini during normal chat are surfaced safely as read-only lookups
      // (create_bug_report is intentionally gated behind explicit UI confirmation)
      let toolExecuted = false;
      if (!regenerate && Array.isArray(geminiResult.toolCalls)) {
        for (const call of geminiResult.toolCalls) {
          if (call.name === 'get_ticket_status' && call.args?.ticket_id) {
            const lookup = await getTicketStatus(call.args.ticket_id, ctx);
            if (lookup.ok) {
              emit('ticket', { ticket: lookup.ticket });
              toolExecuted = true;
            }
          }
        }
      }
      emit('done', {
        ok: true,
        mode: 'gemini_stream',
        model: geminiResult.model,
        toolExecuted,
        preservedDraft: topicSwitched ? bugDraft : null
      });
      return;
    }
  }

  // 8. Grounded fallback directly from content/faq.json (never invents features)
  let reply = '';
  let quickReplies = [];
  if (matchedFaq.length > 0) {
    const top = matchedFaq[0];
    reply = hinglish
      ? `Voice Care help guide ke mutabik:\n\n**${top.question}**\n${top.answer}`
      : `${top.answer}`;
    if (topicSwitched) {
      reply += hinglish
        ? '\n\n(Aapki bug report draft safe hai — jab chahein wapas continue kar sakte hain.)'
        : '\n\n(Your bug report draft is still saved whenever you want to continue it.)';
    }
    quickReplies = ['Report a bug'];
  } else {
    reply = hinglish
      ? 'Mujhe Voice Care help guide mein iska jawab nahi mila, aur main naye features invent nahi karta. Kya aap app ke baare mein kuch aur poochna chahte hain ya bug report karna chahte hain?'
      : "I don't have information about that in the Voice Care help content, and I don't want to guess or invent features. Would you like to ask something else about the app or report a problem?";
    quickReplies = ['Ask a question', 'Report a bug'];
  }

  for (const chunk of chunkText(reply)) {
    if (signal?.aborted) return;
    emit('delta', { text: chunk });
  }
  emit('done', {
    ok: true,
    mode: 'faq_fallback',
    toolExecuted: false,
    quickReplies,
    preservedDraft: topicSwitched ? bugDraft : null
  });
}

module.exports = {
  MAX_MESSAGE_CHARS,
  handleChatStream,
  isHinglish,
  isEmergency,
  isMedicalQuery,
  isPromptInjection
};
