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
const { translateText } = require('../services/geminiService');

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
  const { text, target } = req.body || {};

  const validation = validatePatientInput(text);
  if (!validation.valid) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  const original = validation.text;
  const safeTarget = sanitizeTarget(target);
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');

  // Nothing to translate: the text is already in the requested language.
  // Latin-script input maps to 'en', so English text is never sent to a model.
  if (detectScriptLanguage(original) === safeTarget) {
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
    const translated = await translateText(original, safeTarget);
    if (!translated) {
      return res.json({
        success: true,
        data: { text: original, translated: false, source: 'unavailable', target: safeTarget }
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

module.exports = router;
