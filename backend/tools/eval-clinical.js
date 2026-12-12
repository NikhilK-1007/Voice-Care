#!/usr/bin/env node
/**
 * VoiceCare clinical extractor evaluation
 *
 * Runs a labelled set of patient sentences through the deterministic extractor
 * and reports field-level accuracy. No AI key and no network are needed, so the
 * result is reproducible and can be shown to judges.
 *
 * Usage: npm run eval
 * Exit code 1 when accuracy drops below the threshold (a regression guard).
 */

const { extractClinicalFacts, NOT_MENTIONED } = require('../services/clinicalExtractor');

const THRESHOLD = 0.85;

/** @type {{ text: string, symptoms?: string[], negated?: string[], duration?: string, severity?: string }[]} */
const CASES = [
  { text: 'I have fever and cough for 3 days', symptoms: ['Fever', 'Cough'], duration: 'For 3 days' },
  { text: 'I have headache since yesterday and it is severe', symptoms: ['Headache'], duration: 'Since yesterday', severity: 'Severe' },
  { text: 'I have no fever but severe chest pain', symptoms: ['Chest pain'], negated: ['Fever'], severity: 'Severe' },
  { text: 'I have mild knee pain for two weeks', symptoms: ['Joint pain'], duration: 'For 2 weeks', severity: 'Mild' },
  { text: 'I have burning while passing urine and lower stomach pain', symptoms: ['Stomach pain'] },
  { text: 'मुझे तीन दिन से बुखार और खांसी है', symptoms: ['Fever', 'Cough'], duration: 'For 3 days' },
  { text: 'मुझे बुखार नहीं है, सीने में दर्द है', symptoms: ['Chest pain'], negated: ['Fever'] },
  { text: 'ನನಗೆ ಎರಡು ದಿನಗಳಿಂದ ಜ್ವರ ಮತ್ತು ಕೆಮ್ಮು ಇದೆ', symptoms: ['Fever', 'Cough'], duration: 'For 2 days' },
  { text: 'ನನಗೆ ಜ್ವರ ಇಲ್ಲ, ತಲೆನೋವು ಇದೆ', symptoms: ['Headache'], negated: ['Fever'] },
  { text: 'I have loose motions and vomiting for 24 hours', symptoms: ['Loose motions', 'Vomiting'], duration: 'For 24 hours' },
  { text: 'I have 3 din se jwara and body pain', symptoms: ['Fever', 'Body ache'], duration: 'For 3 days' },
  { text: 'I have dizziness and weakness, no vomiting', symptoms: ['Dizziness', 'Weakness or tiredness'], negated: ['Vomiting'] },
  { text: 'I have sore throat, runny nose and cough for 5 days', symptoms: ['Cough'], duration: 'For 5 days' },
  { text: 'I have high blood pressure and take amlodipine, with back pain for a month', symptoms: ['Back pain'], duration: 'For 1 month' }
];

let checks = 0;
let passed = 0;
const failures = [];

for (const testCase of CASES) {
  const facts = extractClinicalFacts(testCase.text);
  const names = facts.symptoms.map((s) => s.name);

  const compare = (label, expected, actual) => {
    checks += 1;
    if (expected === actual) {
      passed += 1;
    } else {
      failures.push(`${label}\n    text:     ${testCase.text}\n    expected: ${expected}\n    actual:   ${actual}`);
    }
  };

  if (testCase.symptoms) {
    for (const symptom of testCase.symptoms) {
      compare(`symptom "${symptom}" present`, true, names.includes(symptom));
    }
  }
  if (testCase.negated) {
    for (const symptom of testCase.negated) {
      compare(`symptom "${symptom}" negated`, true, facts.negatedSymptoms.includes(symptom));
      compare(`symptom "${symptom}" not reported`, false, names.includes(symptom));
    }
  }
  if (testCase.duration) compare('duration', testCase.duration, facts.duration);
  if (testCase.severity) compare('severity', testCase.severity, facts.severity);

  // No case may invent a detail the patient did not give.
  if (!testCase.duration) {
    compare('duration not invented', NOT_MENTIONED, facts.duration === NOT_MENTIONED ? NOT_MENTIONED : facts.duration);
  }
}

const accuracy = checks ? passed / checks : 0;

console.log('VoiceCare clinical extractor evaluation');
console.log(`Cases: ${CASES.length}   Checks: ${checks}   Passed: ${passed}`);
console.log(`Field accuracy: ${(accuracy * 100).toFixed(1)}%\n`);

if (failures.length) {
  console.log('Failures:');
  for (const failure of failures) console.log(`  - ${failure}`);
  console.log('');
}

if (accuracy < THRESHOLD) {
  console.error(`FAIL: accuracy ${(accuracy * 100).toFixed(1)}% is below the ${(THRESHOLD * 100).toFixed(0)}% threshold.`);
  process.exitCode = 1;
} else {
  console.log(`PASS: accuracy ${(accuracy * 100).toFixed(1)}% meets the ${(THRESHOLD * 100).toFixed(0)}% threshold.`);
}
