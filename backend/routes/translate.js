/**
 * VoiceCare translation route
 *
 * POST /api/translate
 *   Body: { text, target? }
 *   target 'en' (default) translates the patient's words into English for the
 *   doctor. Any other target code shows the doctor's English question to the
 *   patient in their own language, on the follow-up chat screen.
 *
 * This route never fails a consultation: when no provider can translate, it
 * returns the original text with `translated: false` so the app shows the
 * patient's own words instead of an error.
 */

const express = require('express');
const { validatePatientInput, detectScriptLanguage } = require('../services/safetyValidator');
const { translateText, translateSummaryToLanguage } = require('../services/geminiService');
const { translateBlocksToEnglish } = require('../services/multilingual');

const router = express.Router();

// Languages the patient-facing chat can be shown in.
const TARGET_LANGUAGES = new Set([
  'en',
  'hi',
  'kn',
  'ta',
  'te',
  'bn',
  'gu',
  'pa',
  'ml',
  'mr',
  'or',
  'ur'
]);

function sanitizeTarget(raw) {
  const value = String(raw || 'en').trim().toLowerCase();
  return TARGET_LANGUAGES.has(value) ? value : 'en';
}

router.post('/translate', async (req, res) => {
  const { text, target, allowRomanized, sourceHint } = req.body || {};

  const validation = validatePatientInput(text);
  if (!validation.valid) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  const original = validation.text;
  const safeTarget = sanitizeTarget(target);
  const safeSourceHint = sanitizeTarget(sourceHint);
  const detectedLang = detectScriptLanguage(original);
  const shouldAllowRomanized = Boolean(allowRomanized) && safeTarget === 'en' && detectedLang === 'en';
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');

  // Nothing to translate: the text is already in the requested language.
  // Latin-script input maps to 'en', so plain English text is skipped unless
  // romanized Indian language (e.g., Kanglish/Hinglish) translation is requested.
  if (detectedLang === safeTarget && !shouldAllowRomanized) {
    return res.json({
      success: true,
      data: {
        text: original,
        translated: false,
        source: safeTarget === 'en' ? 'already-english' : 'already-in-language',
        target: safeTarget
      }
    });
  }

  try {
    const translated = await translateText(original, safeTarget, {
      allowRomanized: shouldAllowRomanized,
      sourceHint: safeSourceHint
    });
    if (!translated) {
      return res.json({
        success: true,
        data: { text: original, translated: false, source: 'unavailable', target: safeTarget }
      });
    }

    if (translated.alreadyEnglish || translated.text.toLowerCase() === original.toLowerCase()) {
      return res.json({
        success: true,
        data: {
          text: original,
          translated: false,
          source: 'already-english',
          target: safeTarget
        }
      });
    }

    return res.json({
      success: true,
      data: {
        text: translated.text,
        translated: true,
        source: translated.source,
        target: safeTarget
      }
    });
  } catch (error) {
    console.error('[VoiceCare API] Translation error:', error.message);
    return res.json({
      success: true,
      data: { text: original, translated: false, source: 'unavailable', target: safeTarget }
    });
  }
});

const SUMMARY_FIELDS = [
  'mainHealthConcern',
  'symptoms',
  'duration',
  'severity',
  'relevantMedicalHistory',
  'currentMedications',
  'additionalObservations',
  'questionsToAskDoctor'
];

/** Keeps only the eight known sections, with bounded strings. */
function sanitizeSections(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const clean = {};
  for (const key of SUMMARY_FIELDS) {
    const value = source[key];
    if (Array.isArray(value)) {
      clean[key] = value
        .slice(0, 10)
        .map((item) => String(item ?? '').trim().slice(0, 300))
        .filter(Boolean);
    } else if (typeof value === 'string') {
      clean[key] = value.trim().slice(0, 600);
    } else {
      clean[key] = '';
    }
  }
  return clean;
}

/**
 * POST /api/translate/blocks
 *   Body: { text }
 *   Splits a mixed-language complaint into blocks, translates each block, and
 *   returns the English blocks in the original order. Used before the summary
 *   so a Tamil sentence followed by a Kannada sentence both reach the model in
 *   English.
 */
router.post('/translate/blocks', async (req, res) => {
  const validation = validatePatientInput(req.body?.text);
  if (!validation.valid) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  try {
    const data = await translateBlocksToEnglish(validation.text);
    return res.json({ success: true, data });
  } catch (error) {
    console.error('[VoiceCare API] Block translation error:', error.message);
    return res.json({
      success: true,
      data: {
        sourceText: validation.text,
        englishText: validation.text,
        blocks: [],
        languages: [],
        mixed: false,
        translatedBlocks: 0
      }
    });
  }
});

/**
 * POST /api/translate/summary
 *   Body: { summary, target }
 *   Shows the finished English summary to the patient in their own language.
 *   On failure the English sections come back unchanged, flagged translated:false.
 */
router.post('/translate/summary', async (req, res) => {
  const sections = sanitizeSections(req.body?.summary);
  const target = sanitizeTarget(req.body?.target);
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');

  if (target === 'en') {
    return res.json({ success: true, data: { summary: sections, translated: false, target } });
  }

  try {
    const translated = await translateSummaryToLanguage(sections, target);
    if (!translated) {
      return res.json({ success: true, data: { summary: sections, translated: false, target } });
    }
    return res.json({ success: true, data: { summary: translated, translated: true, target } });
  } catch (error) {
    console.error('[VoiceCare API] Summary localisation error:', error.message);
    return res.json({ success: true, data: { summary: sections, translated: false, target } });
  }
});

const ttsCache = new Map();
const TTS_CACHE_MAX = 50;
const TTS_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * GET /api/tts?text=...&lang=...
 * Streams spoken audio (MP3) for the translated question so Android WebView
 * can read regional languages aloud even when device speechSynthesis lacks voices.
 */
router.get('/tts', async (req, res) => {
  const rawText = String(req.query.text || '').trim().slice(0, 200);
  if (!rawText) {
    return res.status(400).json({ success: false, error: 'Missing text parameter.' });
  }
  const lang = sanitizeTarget(req.query.lang);
  const cacheKey = `${lang}:${rawText}`;
  const cached = ttsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.set('Content-Type', 'audio/mpeg');
    res.set('Cache-Control', 'no-store');
    return res.send(cached.buffer);
  }
  if (cached) ttsCache.delete(cacheKey);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(
      rawText
    )}&tl=${encodeURIComponent(lang)}&client=tw-ob`;
    const response = await fetch(ttsUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: controller.signal
    });
    if (!response.ok) {
      return res.status(502).json({ success: false, error: 'TTS provider unavailable.' });
    }
    const audioBuffer = Buffer.from(await response.arrayBuffer());
    if (audioBuffer.length > 0 && audioBuffer.length <= 128 * 1024) {
      if (ttsCache.size >= TTS_CACHE_MAX) {
        const oldestKey = ttsCache.keys().next().value;
        if (oldestKey) ttsCache.delete(oldestKey);
      }
      ttsCache.set(cacheKey, { buffer: audioBuffer, expiresAt: Date.now() + TTS_CACHE_TTL_MS });
    }
    res.set('Content-Type', 'audio/mpeg');
    res.set('Cache-Control', 'no-store');
    return res.send(audioBuffer);
  } catch {
    return res.status(502).json({ success: false, error: 'TTS request failed.' });
  } finally {
    clearTimeout(timeoutId);
  }
});

module.exports = router;
