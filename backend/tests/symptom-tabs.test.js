const test = require('node:test');
const assert = require('node:assert/strict');

const tabs = require('../../frontend/www/js/symptomTabs.js');

const now = Date.UTC(2026, 11, 12, 10, 0, 0);
const day = 24 * 60 * 60 * 1000;

function visit(overrides = {}) {
  return {
    id: 'vc_1',
    patientId: 'pat_1',
    patientName: 'Asha',
    quickInfo: { name: 'Asha', age: '34', gender: 'Female' },
    symptoms: ['Fever'],
    urgentFlags: [],
    englishSummary: { mainHealthConcern: 'Fever for two days', symptoms: ['fever'] },
    patientText: 'I have fever',
    createdAt: new Date(now - day).toISOString(),
    updatedAt: new Date(now - day).toISOString(),
    ...overrides
  };
}

test('the tab list has 12 fixed symptoms', () => {
  assert.equal(tabs.SYMPTOM_TAGS.length, 12);
  assert.equal(tabs.SYMPTOM_TAGS[0], 'Fever');
  assert.equal(tabs.SYMPTOM_TAGS[11], 'Other');
});

test('one visit with two symptoms appears once under each tab', () => {
  const entry = visit({ symptoms: ['Fever', 'Headache'] });
  assert.deepEqual(tabs.tagsForEntry(entry), ['Fever', 'Headache']);
  assert.equal(tabs.filterVisits([entry], { tag: 'Fever' }).length, 1);
  assert.equal(tabs.filterVisits([entry], { tag: 'Headache' }).length, 1);
  assert.equal(tabs.filterVisits([entry], { tag: 'Fever' })[0].id, entry.id);
});

test('older visits without saved tags still get tabs', () => {
  const entry = visit({ symptoms: undefined, patientText: '', englishSummary: { symptoms: ['cough', 'body ache'] } });
  assert.deepEqual(tabs.tagsForEntry(entry), ['Cough', 'Body Pain']);
});

test('patient counts do not double-count visits', () => {
  const list = [
    visit({ id: 'a', patientId: 'pat_1', symptoms: ['Fever', 'Cough'] }),
    visit({ id: 'b', patientId: 'pat_1', symptoms: ['Fever'] }),
    visit({ id: 'c', patientId: 'pat_2', patientName: 'Ravi', symptoms: ['Headache'] })
  ];
  const counts = tabs.countPatientsByTag(list);
  assert.equal(counts.All, 2);
  assert.equal(counts.Fever, 1);
  assert.equal(counts.Cough, 1);
  assert.equal(counts.Headache, 1);
  assert.equal(counts.Vomiting, 0);
});

test('urgent cases come first, then the newest', () => {
  const list = [
    visit({ id: 'old', createdAt: new Date(now - 3 * day).toISOString() }),
    visit({ id: 'urgent', createdAt: new Date(now - 4 * day).toISOString(), urgentFlags: ['chest pain'] }),
    visit({ id: 'new', createdAt: new Date(now - day).toISOString() })
  ];
  assert.deepEqual(
    tabs.filterVisits(list, { now }).map((item) => item.id),
    ['urgent', 'new', 'old']
  );
});

test('search matches the patient name', () => {
  const list = [visit(), visit({ id: 'x', patientId: 'pat_2', patientName: 'Ravi', quickInfo: { name: 'Ravi' } })];
  assert.deepEqual(
    tabs.filterVisits(list, { query: 'ravi', now }).map((item) => item.id),
    ['x']
  );
});

test('the date filter hides older visits', () => {
  const list = [visit({ id: 'today', createdAt: new Date(now).toISOString() }), visit({ id: 'old' })];
  assert.deepEqual(tabs.filterVisits(list, { date: 'today', now }).map((item) => item.id), ['today']);
  assert.equal(tabs.filterVisits(list, { date: 'all', now }).length, 2);
});
