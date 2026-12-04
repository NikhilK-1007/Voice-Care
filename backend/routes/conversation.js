/**
 * VoiceCare conversation route
 *
 * The doctor asks a follow-up question in the app. This endpoint rewrites it in
 * plain English and translates it into the patient's language so the app can
 * show it and read it aloud at the bedside. It never answers for the patient.
 */

const express = require('express');
const { translateQuestionToPatientLanguage } = require('../services/geminiService');

const router = express.Router();

router.post('/ask-question', async (req, res) => {
  try {
    const { question, language = 'auto', patientText = '' } = req.body || {};

    if (typeof question !== 'string' || !question.trim()) {
      return res.status(400).json({ success: false, error: 'Type the question you want to ask.' });
    }
    const cleanQuestion = question.trim();
    if (cleanQuestion.length > 400) {
      return res.status(400).json({
        success: false,
        error: 'Please keep the question under 400 characters.'
      });
    }

    const safeLanguage =
      typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : 'auto';

    const result = await translateQuestionToPatientLanguage({
      question: cleanQuestion,
      language: safeLanguage,
      patientText: typeof patientText === 'string' ? patientText : ''
    });

    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    return res.json({ success: true, data: { question: cleanQuestion, ...result } });
  } catch (error) {
    console.error('[VoiceCare API] Ask-question error:', error.message);
    return res.status(500).json({
      success: false,
      error: 'Could not translate that question right now. You can still ask it aloud.'
    });
  }
});

module.exports = router;
