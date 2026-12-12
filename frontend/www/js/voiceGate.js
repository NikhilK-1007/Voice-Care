/**
 * VoiceCare voice gate (pure)
 *
 * Decides when a recording should stop by itself. The patient taps the mic
 * once, speaks, then pauses, and the app stops recording without a second tap.
 *
 * The rules are separated from the microphone code so they can be tested with
 * plain numbers in Node. `js/voice.js` does the audio work.
 */

// A pause this long ends the recording. 1.8 s is longer than a normal breath
// between sentences, so a slow speaker is not cut off.
const SILENCE_AFTER_MS = 1800;

// Root-mean-square amplitude above which a frame counts as speech. Quiet rooms
// sit near 0.005-0.01; normal speech is 0.03-0.15.
const SPEECH_RMS = 0.02;

// Do not stop before the patient has actually spoken for a moment.
const MIN_SPEECH_FRAMES = 6;

/** True when this audio frame carries speech rather than room noise. */
function isSpeechFrame(rms) {
  const value = Number(rms);
  return Number.isFinite(value) && value > SPEECH_RMS;
}

/**
 * @param {{ rms?: number, speechFrames?: number, quietForMs?: number }} state
 * @returns {boolean} true when the recording should stop
 */
function shouldAutoStop({ rms = 0, speechFrames = 0, quietForMs = 0 } = {}) {
  if (isSpeechFrame(rms)) return false;
  const frames = Number(speechFrames) || 0;
  const quiet = Number(quietForMs) || 0;
  return frames >= MIN_SPEECH_FRAMES && quiet >= SILENCE_AFTER_MS;
}

const gateApi = {
  SILENCE_AFTER_MS,
  SPEECH_RMS,
  MIN_SPEECH_FRAMES,
  isSpeechFrame,
  shouldAutoStop
};

if (typeof window !== 'undefined') {
  window.VOICECARE_VOICE_GATE = gateApi;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = gateApi;
}
