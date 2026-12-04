/**
 * VoiceCare follow-up question routes
 *
 * POST /api/follow-up
 *   Called before the summary so the app can ask up to three short questions
 *   about details the patient forgot (duration, severity, medicines).
 *
 * POST /api/consultation/questions
 *   The doctor is asking follow-up questions one at a time. Given the complaint
 *   and the conversation so far, it suggests the next questions that are still
 *   worth asking and never repeats one the doctor already asked.
 *
 * Neither route ever produces answers — the patient supplies those.
 */

const express = require('express');
const { validatePatientInput, normalizeConversation } = require('../services/safetyValidator');
const {
  generateFollowUpQuestions,
  generateConsultationQuestions
} = require('../services/geminiService');

const router = express.Router();

router.post('/follow-up', async (req, res) => {
  try {
    const { patientText, language = 'en' } = req.body || {};

    const validation = validatePatientInput(patientText);
    if (!validation.valid) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    const safeLanguage =
      typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : 'en';

    const result = await generateFollowUpQuestions({
      patientText: validation.text,
      language: safeLanguage
    });

    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    return res.json({ success: true, data: result });
  } catch (error) {
    console.error('[VoiceCare API] Follow-up error:', error.message);
    return res.status(500).json({
      success: false,
      error: 'Could not prepare follow-up questions right now.'
    });
  }
});

router.post('/consultation/questions', async (req, res) => {
  try {
    const { patientText, conversation, language = 'en' } = req.body || {};

    const validation = validatePatientInput(patientText);
    if (!validation.valid) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    const safeLanguage =
      typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : 'en';

    const turns = normalizeConversation(conversation);

    const result = await generateConsultationQuestions({
      patientText: validation.text,
      conversation: turns,
      language: safeLanguage
    });

    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    return res.json({ success: true, data: { ...result, turns } });
  } catch (error) {
    console.error('[VoiceCare API] Consultation questions error:', error.message);
    return res.status(500).json({
      success: false,
      error: 'Could not prepare the next questions right now.'
    });
  }
});

module.exports = router;
