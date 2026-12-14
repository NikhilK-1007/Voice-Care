const express = require('express');
const { validatePatientInput } = require('../services/safetyValidator');
const { generateHealthSummary } = require('../services/geminiService');
const { redactPII, reinsertTokens } = require('../services/piiRedactor');
const { classifyTriage, checkAllergyConflicts } = require('../services/triageEngine');

const router = express.Router();

/**
 * VoiceCare accepts a description in any language (the AI detects the script),
 * so we only normalise the code instead of rejecting unknown languages.
 * @param {unknown} raw
 * @returns {string}
 */
function sanitizeLanguage(raw) {
  if (typeof raw !== 'string') return 'en';
  const trimmed = raw.trim();
  if (!trimmed) return 'en';
  // "auto" used to be passed straight through and made the model ramble for a
  // minute before timing out. Detection happens on the text anyway, so auto is
  // treated as English for the instruction only.
  if (trimmed.toLowerCase() === 'auto') return 'en';
  if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(trimmed)) return 'en';
  return trimmed.toLowerCase();
}

/**
 * Turns the patient's answers to the follow-up questions into one clarification
 * block for the model. Only answers the patient actually typed or dictated are
 * included; a skipped question contributes nothing.
 * @param {unknown} raw
 * @returns {string}
 */
function buildAnswersNote(raw) {
  if (!Array.isArray(raw)) return '';
  const lines = [];
  for (const item of raw.slice(0, 3)) {
    if (!item || typeof item !== 'object') continue;
    const question = typeof item.question === 'string' ? item.question.trim().slice(0, 160) : '';
    const answer = typeof item.answer === 'string' ? item.answer.trim().slice(0, 300) : '';
    if (!answer) continue;
    lines.push(question ? `Q: ${question}\nA: ${answer}` : answer);
  }
  return lines.join('\n');
}

/**
 * Shared validation + summarization pipeline for single and batch requests.
 */
async function summarizeValidatedItem({
  patientText,
  language = 'en',
  extraNotes = '',
  followUpAnswers,
  demoMode = false,
  patientAge = null,
  patientAllergies = '',
  knownName = ''
}) {
  const validation = validatePatientInput(patientText);
  if (!validation.valid) {
    const err = new Error(validation.error);
    err.statusCode = 400;
    err.retryable = false;
    throw err;
  }

  const redaction = redactPII(validation.text, { knownName });
  const safeLanguage = sanitizeLanguage(language);
  const answersNote = buildAnswersNote(followUpAnswers);
  const safeExtraNotes = [
    typeof extraNotes === 'string' ? extraNotes.trim().slice(0, 1000) : '',
    answersNote
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1400);

  const summary = await generateHealthSummary({
    patientText: redaction.redactedText,
    language: safeLanguage,
    extraNotes: safeExtraNotes,
    demoMode: Boolean(demoMode)
  });

  const restored = redaction.totalRedacted > 0 ? reinsertTokens(summary, redaction.tokenMap) : summary;
  const triage = classifyTriage(validation.text, {
    age: patientAge,
    emergencyWarning: Boolean(
      restored?.metadata?.emergencyWarning?.detected ||
      restored?.emergencyWarning?.detected ||
      restored?.emergencyWarning?.triggered
    )
  });
  const allergyFlags = checkAllergyConflicts(patientAllergies, validation.text);

  return {
    ...restored,
    triage,
    allergyFlags,
    piiRedaction: {
      totalRedacted: redaction.totalRedacted,
      counts: redaction.counts,
      tokensUsed: Object.keys(redaction.tokenMap)
    }
  };
}

function sendErrorResponse(res, error, fallbackMessage) {
  const status = error.statusCode || 500;
  if (error.retryable) {
    const retryAfter = Math.max(1, Number(error.retryAfter) || 5);
    res.set('Retry-After', String(retryAfter));
  }
  return res.status(status).json({
    success: false,
    error: status >= 500 && status !== 503 && status !== 504 ? fallbackMessage : error.message,
    ...(error.retryable ? { retryable: true, retryAfter: Math.max(1, Number(error.retryAfter) || 5) } : {})
  });
}

/**
 * Shared handler for generating or regenerating a structured health summary.
 */
async function handleSummarize(req, res) {
  try {
    const {
      patientText,
      language = 'en',
      extraNotes = '',
      followUpAnswers,
      demoMode,
      patientAge = null,
      patientAllergies = '',
      knownName = ''
    } = req.body || {};

    const result = await summarizeValidatedItem({
      patientText,
      language,
      extraNotes,
      followUpAnswers,
      demoMode,
      patientAge,
      patientAllergies,
      knownName
    });

    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    return res.json({
      success: true,
      data: result
    });
  } catch (error) {
    console.error('[VoiceCare API] Error generating summary:', error.message);
    return sendErrorResponse(
      res,
      error,
      'Unable to generate your health summary right now. Please try again in a moment.'
    );
  }
}

router.post('/summarize', handleSummarize);
router.post('/regenerate', handleSummarize);

router.post('/summarize/batch', async (req, res) => {
  const maxItems = Math.max(1, Number(process.env.BATCH_MAX_ITEMS) || 5);
  const maxTotalChars = Math.max(5000, Number(process.env.BATCH_MAX_TOTAL_CHARS) || 25000);
  const items = req.body?.items;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'Batch request must include a non-empty items array.'
    });
  }

  if (items.length > maxItems) {
    return res.status(400).json({
      success: false,
      error: `Batch request exceeds the maximum of ${maxItems} items.`
    });
  }

  let totalChars = 0;
  for (const item of items) {
    const rawText = typeof item?.text === 'string' ? item.text : typeof item?.patientText === 'string' ? item.patientText : '';
    totalChars += rawText.length;
  }
  if (totalChars > maxTotalChars) {
    return res.status(413).json({
      success: false,
      error: `Batch total text exceeds ${maxTotalChars} characters.`
    });
  }

  const settled = await Promise.allSettled(
    items.map((item) =>
      summarizeValidatedItem({
        patientText: item?.text ?? item?.patientText,
        language: item?.language || 'en',
        extraNotes: item?.extraNotes || '',
        followUpAnswers: item?.followUpAnswers,
        demoMode: item?.demoMode ?? req.body?.demoMode
      })
    )
  );

  const results = settled.map((outcome, index) => {
    const id = items[index]?.id ?? String(index);
    if (outcome.status === 'fulfilled') {
      return { id, status: 'ok', summary: outcome.value };
    }
    const err = outcome.reason || {};
    return {
      id,
      status: 'error',
      error: err.message || 'Unable to generate summary.',
      retryable: Boolean(err.retryable || err.statusCode === 429 || err.statusCode === 503 || err.statusCode === 504)
    };
  });

  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  return res.json({ success: true, results });
});

module.exports = router;
