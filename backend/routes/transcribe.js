const express = require('express');
const geminiProvider = require('../services/providers/gemini');
const wisprProvider = require('../services/providers/wisprflow');

function selectSpeechProvider() {
  const requested = String(process.env.SPEECH_PROVIDER || 'gemini').trim().toLowerCase();
  if (requested === 'wisprflow' && wisprProvider.isConfigured()) {
    return wisprProvider;
  }
  return geminiProvider;
}

const router = express.Router();

// ~6.7 MB of audio once decoded. A 60 s voice note is ~400 KB, so this is generous.
const MAX_BASE64_CHARS = 9 * 1024 * 1024;
const MIN_BASE64_CHARS = 800;

const ALLOWED_MIME = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
  'audio/amr',
  'audio/3gpp'
]);

/** Browsers send `audio/webm;codecs=opus`; Gemini wants the container only. */
function normaliseMime(raw) {
  if (typeof raw !== 'string') return '';
  return raw.split(';')[0].trim().toLowerCase();
}

router.post('/transcribe', async (req, res) => {
  try {
    const { audioBase64, mimeType, language } = req.body || {};
    const safeLanguage = typeof language === 'string' && language.trim() ? language.trim().slice(0, 20) : 'auto';

    if (typeof audioBase64 !== 'string' || audioBase64.length < MIN_BASE64_CHARS) {
      return res.status(400).json({
        success: false,
        error: 'The recording was too short. Please tap the mic and speak for a few seconds.'
      });
    }

    if (audioBase64.length > MAX_BASE64_CHARS) {
      return res.status(413).json({
        success: false,
        error: 'That recording is too long. Please speak for less than a minute.'
      });
    }

    if (!/^[A-Za-z0-9+/=\r\n]+$/.test(audioBase64)) {
      return res.status(400).json({
        success: false,
        error: 'The recording could not be read. Please try again.'
      });
    }

    const safeMime = normaliseMime(mimeType);
    if (!ALLOWED_MIME.has(safeMime)) {
      return res.status(415).json({
        success: false,
        error: 'This audio format is not supported. Please use the in-app microphone.'
      });
    }

    const provider = selectSpeechProvider();
    const result = await provider.transcribe({
      audioBase64: audioBase64.replace(/\s+/g, ''),
      mimeType: safeMime,
      language: safeLanguage
    });

    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    return res.json({ success: true, data: result });
  } catch (error) {
    console.error('[VoiceCare API] Transcription error:', error.message);
    const status = error.statusCode || 500;
    if (error.retryable) {
      const retryAfter = Math.max(1, Number(error.retryAfter) || 5);
      res.set('Retry-After', String(retryAfter));
    }
    return res.status(status).json({
      success: false,
      error:
        status >= 500 && status !== 503 && status !== 504
          ? 'Could not turn the recording into text right now. Please try again, or type it instead.'
          : error.message,
      ...(error.retryable ? { retryable: true, retryAfter: Math.max(1, Number(error.retryAfter) || 5) } : {})
    });
  } finally {
    if (req.body && typeof req.body === 'object') {
      req.body.audioBase64 = null;
    }
  }
});

module.exports = router;
