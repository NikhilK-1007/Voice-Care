const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const {
  extractClinicalFacts,
  parseDuration,
  parseSeverity,
  isPhraseNegated,
  stripNegatedClauses,
  NOT_MENTIONED
} = require('../services/clinicalExtractor');
const { detectEmergencyWarning } = require('../services/safetyValidator');
const app = require('../server');

test('extracts symptoms in the order the patient said them', () => {
  const facts = extractClinicalFacts('I have fever, cough and body ache for 3 days');
  assert.deepEqual(
    facts.symptoms.map((s) => s.name),
    ['Fever', 'Cough', 'Body ache']
  );
  assert.equal(facts.duration, 'For 3 days');
});

test('negation is understood in English, Hindi and Kannada', () => {
  const english = extractClinicalFacts('I have no fever but severe chest pain');
  assert.deepEqual(english.negatedSymptoms, ['Fever']);
  assert.ok(english.symptoms.some((s) => s.name === 'Chest pain'));
  assert.equal(english.severity, 'Severe');

  const hindi = extractClinicalFacts('मुझे बुखार नहीं है, सीने में दर्द है');
  assert.deepEqual(hindi.negatedSymptoms, ['Fever']);
  assert.ok(hindi.symptoms.some((s) => s.name === 'Chest pain'));

  const kannada = extractClinicalFacts('ನನಗೆ ಜ್ವರ ಇಲ್ಲ, ಕೆಮ್ಮು ಇದೆ');
  assert.deepEqual(kannada.negatedSymptoms, ['Fever']);
  assert.ok(kannada.symptoms.some((s) => s.name === 'Cough'));
});

test('a negated red flag never raises an emergency warning', () => {
  assert.equal(detectEmergencyWarning('I have chest pain since morning').detected, true);
  assert.equal(detectEmergencyWarning('I have no chest pain, only fever').detected, false);
  assert.equal(detectEmergencyWarning('मुझे सीने में दर्द नहीं है').detected, false);
  // A contrast word ends the negation, so the second clause still counts.
  assert.equal(detectEmergencyWarning('No fever but chest pain').detected, true);
});

test('isPhraseNegated judges only literal occurrences', () => {
  assert.equal(isPhraseNegated('I do not have any chest pain', 'chest pain'), true);
  assert.equal(isPhraseNegated('I have chest pain', 'chest pain'), false);
  // A paraphrase has no literal occurrence, so negation cannot be proven.
  assert.equal(isPhraseNegated('I have pain in my chest', 'chest pain'), false);
});

test('duration and severity parse digits, words, relative and Indian forms', () => {
  assert.equal(parseDuration('two weeks'), 'For 2 weeks');
  assert.equal(parseDuration('since yesterday'), 'Since yesterday');
  assert.equal(parseDuration('3 din se'), 'For 3 days');
  assert.equal(parseDuration('तीन दिन से'), 'For 3 days');
  assert.equal(parseDuration('no timeline given'), NOT_MENTIONED);

  assert.equal(parseSeverity('severe pain'), 'Severe');
  assert.equal(parseSeverity('हल्का दर्द'), 'Mild');
  assert.equal(parseSeverity('moderate'), 'Moderate');
  assert.equal(parseSeverity('pain'), NOT_MENTIONED);
});

test('medicines and long-term conditions are separated from symptoms', () => {
  const facts = extractClinicalFacts(
    'I have knee pain for 3 days. I have diabetes and take metformin.'
  );
  assert.ok(facts.medications.some((line) => /metformin/i.test(line)));
  assert.ok(facts.history.some((line) => /diabetes/i.test(line)));
  assert.ok(!facts.symptoms.some((s) => s.name === 'Diabetes'));
});

test('stripNegatedClauses keeps positive clauses intact', () => {
  const kept = stripNegatedClauses('I have no fever. I have cough and cold.');
  assert.equal(/fever/i.test(kept), false);
  assert.equal(/cough/i.test(kept), true);
});

test('demo fallback reports negation and never flags a denied symptom', async () => {
  const originalKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  process.env.ALLOW_DEMO_FALLBACK = 'true';
  process.env.ALLOW_REMOTE_TRANSLATION = 'false';

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const summarize = (patientText) =>
    fetch(`${baseUrl}/api/summarize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ patientText, language: 'en' })
    }).then((res) => res.json());

  try {
    const denied = await summarize('I have no chest pain. I have fever for 2 days.');
    assert.equal(denied.success, true);
    assert.deepEqual(denied.data.urgentFlags, []);
    assert.equal(denied.data.metadata.emergencyWarning.detected, false);
    assert.ok(denied.data.summary.symptoms.includes('Fever'));
    assert.match(denied.data.summary.additionalObservations, /Patient denied: Chest pain/);
    assert.equal(denied.data.summary.duration, 'For 2 days');

    const positive = await summarize('I have severe chest pain since this morning.');
    assert.ok(positive.data.urgentFlags.length >= 1);
    assert.equal(positive.data.metadata.emergencyWarning.detected, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (originalKey !== undefined) process.env.GEMINI_API_KEY = originalKey;
  }
});
