const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const sync = require('../../frontend/www/js/syncLogic.js');

const SCHEMA = fs.readFileSync(path.join(__dirname, '..', '..', 'supabase', 'schema.sql'), 'utf8');

test('a visit carries its patient id and a version number', () => {
  const row = sync.buildVisitPayload(
    {
      id: 'vc_1',
      patientId: 'pat_1',
      patientName: 'Asha',
      patientText: 'fever',
      summary: { mainHealthConcern: 'Fever' },
      urgentFlags: ['chest pain']
    },
    'uid-1'
  );

  assert.equal(row.id, 'vc_1');
  assert.equal(row.user_id, 'uid-1');
  assert.equal(row.patient_id, 'pat_1');
  assert.equal(row.version, 1);
  assert.deepEqual(row.urgent_flags, ['chest pain']);
  assert.equal(row.reviewed_at, null);
  assert.ok(row.updated_at);
});

test('a demo visit with no patient saves with a null link instead of failing', () => {
  const row = sync.buildVisitPayload({ id: 'vc_demo', patientName: 'Demo sample' }, 'uid-1');
  assert.equal(row.patient_id, null);
});

test('versions only move forward, and a stale write is detected', () => {
  assert.equal(sync.nextVersion(0), 1);
  assert.equal(sync.nextVersion(undefined), 1);
  assert.equal(sync.nextVersion(4), 5);
  assert.equal(sync.isStaleWrite(3, 4), true);
  assert.equal(sync.isStaleWrite(4, 4), false);
  assert.equal(sync.isStaleWrite(0, 1), true);
  assert.equal(sync.isStaleWrite(1, 0), false);
});

test('patient rows are trimmed and skipped when there is no account', () => {
  const row = sync.buildPatientRow({ patientId: 'pat_1', uid: 'uid-1', name: '  Asha   Devi ' });
  assert.deepEqual(row, { id: 'pat_1', user_id: 'uid-1', name: 'Asha Devi' });
  assert.equal(sync.buildPatientRow({ patientId: 'pat_1', uid: '', name: 'Asha' }), null);
  assert.equal(sync.buildPatientRow({ patientId: '', uid: 'uid-1', name: 'Asha' }), null);
});

test('the retry list dedupes, caps and drops old failures', () => {
  const now = Date.now();
  let list = [];
  list = sync.addPending(list, { id: 'a', patientText: 'old' }, now);
  list = sync.addPending(list, { id: 'a', patientText: 'new' }, now);
  assert.equal(list.length, 1);
  assert.equal(list[0].patientText, 'new');

  for (let i = 0; i < 30; i += 1) {
    list = sync.addPending(list, { id: `b${i}`, patientText: 'x' }, now);
  }
  assert.equal(list.length, sync.MAX_PENDING);

  const stale = sync.addPending([{ id: 'old', failedAt: now - 8 * 24 * 60 * 60 * 1000 }], { id: 'fresh' }, now);
  assert.deepEqual(stale.map((item) => item.id), ['fresh']);

  assert.deepEqual(sync.pendingToRetry(list, 3).length, 3);
  assert.deepEqual(sync.removePending([{ id: 'a' }, { id: 'b' }], ['a']).map((x) => x.id), ['b']);
});

test('the schema defines patients, the foreign key and the version column', () => {
  assert.match(SCHEMA, /create table if not exists public\.patients/i);
  assert.match(SCHEMA, /foreign key \(patient_id\) references public\.patients/i);
  assert.match(SCHEMA, /add column if not exists version integer not null default 1/i);
  assert.match(SCHEMA, /summaries_user_patient_idx/);

  // Four commands, both tables, all tied to auth.uid().
  for (const table of ['summaries', 'patients']) {
    for (const command of ['select', 'insert', 'update', 'delete']) {
      const policy = new RegExp(
        `create policy "${table}_${command}_own"[\\s\\S]{0,220}auth\\.uid\\(\\) = user_id`,
        'i'
      );
      assert.match(SCHEMA, policy, `${table} ${command} policy is scoped to the owner`);
    }
  }
});
