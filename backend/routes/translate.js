/**
 * VoiceCare complaint translation route
 *
 * POST /api/translate
 *   The doctor reads the follow-up screen while the patient may have spoken a
 *   regional language. This returns the complaint in English so the doctor can
 *   read it, while the app keeps the patient's exact words beside it.
 *
 * This route never fails a consultation: when the AI cannot translate, it
 * returns the original text with `translated: false` so the app shows the
 * patient's own words instead of an error.
 */

const express = require('express');
const { validatePatientInput, detectScriptLanguage } = require('../services/safetyValidator');
const { translateTextToEnglish } = require('../services/geminiService');

const router = express.Router();

router.post('/translate', async (req, res) => {
  const { text } = req.body || {};

  const validation = validatePatientInput(text);
  if (!validation.valid) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  const original = validation.text;
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');

  // Already Latin-script English: nothing to translate, no API call.
  if (detectScriptLanguage(original) === 'en') {
    return res.json({
      success: true,
      data: { text: original, translated: false, source: 'already-english' }
    });
  }

  try {
    const translated = await translateTextToEnglish(original);
    if (!translated) {
      return res.json({
        success: true,
        data: { text: original, translated: false, source: 'unavailable' }
      });
    }

    return res.json({
      success: true,
      data: { text: translated, translated: true, source: 'gemini' }
    });
  } catch (error) {
    console.error('[VoiceCare API] Translation error:', error.message);
    return res.json({
      success: true,
      data: { text: original, translated: false, source: 'unavailable' }
    });
  }
});

module.exports = router;
