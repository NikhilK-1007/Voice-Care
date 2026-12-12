const test = require('node:test');
const assert = require('node:assert/strict');

const gate = require('../../frontend/www/js/voiceGate.js');

test('quiet room noise is not treated as speech', () => {
  assert.equal(gate.isSpeechFrame(0.004), false);
  assert.equal(gate.isSpeechFrame(0.019), false);
  assert.equal(gate.isSpeechFrame(0.05), true);
  assert.equal(gate.isSpeechFrame('nonsense'), false);
});

test('a pause only stops the recording after real speech', () => {
  // Nothing said yet: never stop, or the clip is empty.
  assert.equal(gate.shouldAutoStop({ rms: 0.001, speechFrames: 0, quietForMs: 5000 }), false);
  // A short cough is not enough.
  assert.equal(gate.shouldAutoStop({ rms: 0.001, speechFrames: 3, quietForMs: 5000 }), false);
  // Speech, then a long pause: stop.
  assert.equal(gate.shouldAutoStop({ rms: 0.001, speechFrames: 10, quietForMs: 1900 }), true);
  // Still talking: keep recording even if the timer is long.
  assert.equal(gate.shouldAutoStop({ rms: 0.08, speechFrames: 30, quietForMs: 4000 }), false);
  // Speech, then a short breath: keep recording.
  assert.equal(gate.shouldAutoStop({ rms: 0.001, speechFrames: 10, quietForMs: 600 }), false);
});

test('the pause window is long enough for a slow speaker', () => {
  assert.ok(gate.SILENCE_AFTER_MS >= 1500);
  assert.ok(gate.MIN_SPEECH_FRAMES >= 5);
});
