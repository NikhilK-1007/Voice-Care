/**
 * Gemini Speech-to-Text Provider (Default)
 */
const { transcribeAudio } = require('../geminiService');

module.exports = {
  name: 'gemini',
  isConfigured() {
    return true; // Availability is checked inside geminiService/geminiPool
  },
  async transcribe({ audioBase64, mimeType, language }) {
    return transcribeAudio({ audioBase64, mimeType, language });
  }
};
