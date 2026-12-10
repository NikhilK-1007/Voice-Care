/**
 * Wispr Flow Speech-to-Text Provider Stub (Not Yet Verified)
 *
 * Disabled by default. Only selected when SPEECH_PROVIDER=wisprflow AND
 * WISPR_API_KEY is configured. Does not call any unverified external endpoint.
 */
module.exports = {
  name: 'wisprflow',
  isConfigured() {
    const key = String(process.env.WISPR_API_KEY || '').trim();
    return Boolean(key) && !key.startsWith('REPLACE_');
  },
  async transcribe() {
    const err = new Error(
      'Wispr Flow server adapter is a stub and is not yet verified. Use the default Gemini speech provider.'
    );
    err.statusCode = 501;
    err.retryable = false;
    throw err;
  }
};
