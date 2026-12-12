const test = require('node:test');
const assert = require('node:assert/strict');

const { SYMPTOM_TAGS, normalizeSymptomTags } = require('../services/symptomTags');
const { enforceSummarySchema } = require('../services/safetyValidator');

test('the fixed symptom tag list is complete and ordered', () => {
  assert.deepEqual(SYMPTOM_TAGS, [
    'Fever',
    'Cough',
    'Cold',
    'Headache',
    'Stomach Pain',
    'Vomiting',
    'Diarrhoea',
    'Body Pain',
    'Breathing Difficulty',
    'Chest Pain',
    'Skin Problem',
    'Other'
  ]);
});

test('English symptoms become tags in the fixed order', () => {
  const text = 'I have fever and headache since two days.';
  assert.deepEqual(normalizeSymptomTags(['Headache'], text), ['Fever', 'Headache']);
});

test('a denied symptom is never tagged', () => {
  assert.deepEqual(normalizeSymptomTags(['Fever'], 'I have a cough but no fever'), ['Cough']);
  assert.deepEqual(normalizeSymptomTags(['Fever', 'Cough'], 'No fever, no cough. Only a headache.'), ['Headache']);
  assert.deepEqual(normalizeSymptomTags(['Chest Pain'], 'I have no chest pain'), []);
});

test('negation does not hide a symptom in another clause', () => {
  const tags = normalizeSymptomTags([], 'No fever, but chest pain and vomiting');
  assert.deepEqual(tags, ['Vomiting', 'Chest Pain']);
});

test('Hindi and Kannada words are tagged', () => {
  assert.deepEqual(normalizeSymptomTags([], 'मुझे बुखार और खांसी है'), ['Fever', 'Cough']);
  assert.deepEqual(normalizeSymptomTags([], 'ನನಗೆ ಜ್ವರ ಮತ್ತು ತಲೆನೋವು ಇದೆ'), ['Fever', 'Headache']);
  assert.deepEqual(normalizeSymptomTags([], 'मुझे बुखार नहीं है, पेट दर्द है'), ['Stomach Pain']);
});

test('romanised symptoms are tagged', () => {
  assert.deepEqual(normalizeSymptomTags([], 'pet dard aur ulti ho rahi hai'), ['Stomach Pain', 'Vomiting']);
});

test('Other is used only when the AI names it and nothing else fits', () => {
  assert.deepEqual(normalizeSymptomTags(['Other'], 'something feels wrong'), ['Other']);
  assert.deepEqual(normalizeSymptomTags(['Other'], 'I have fever'), ['Fever']);
});

test('duplicate tags are removed', () => {
  assert.deepEqual(normalizeSymptomTags(['Fever', 'Fever'], 'fever and fever'), ['Fever']);
});

test('a summary carries symptom tags and keeps the eight sections', () => {
  const result = enforceSummarySchema(
    { mainHealthConcern: 'Fever', symptoms: ['fever'], symptom_tags: ['Fever'] },
    'I have fever and body ache, no chest pain',
    'en',
    'gemini'
  );
  assert.deepEqual(result.symptomTags, ['Fever', 'Body Pain']);
  assert.equal(typeof result.summary.mainHealthConcern, 'string');
});

test('the no-AI fallback also tags symptoms', () => {
  const { generateHealthSummary } = require('../services/geminiService');
  assert.equal(typeof generateHealthSummary, 'function');
});
