const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const app = require('../server');

const ROWS = [
  {
    id: 'vc_1',
    patient_id: 'pat_1',
    patient_name: 'Asha',
    patient_text: 'I have fever and cough, no chest pain',
    language: 'en',
    language_label: 'English',
    summary: {},
    english_summary: { mainHealthConcern: 'Fever and cough', symptoms: ['fever', 'cough'] },
    urgent_flags: [],
    missing_info: [],
    quick_info: { age: '34' },
    metadata: {},
    confirmed: false,
    created_at: '2026-12-12T09:00:00.000Z',
    updated_at: '2026-12-12T09:00:00.000Z',
    reviewed_at: null,
    doctor_note: '',
    prescribed_medicines: '',
    next_visit_at: null,
    version: 1,
    symptom_tags: ['Fever', 'Cough']
  },
  {
    id: 'vc_2',
    patient_id: 'pat_2',
    patient_name: 'Ravi',
    patient_text: 'severe chest pain since morning',
    language: 'en',
    language_label: 'English',
    summary: {},
    english_summary: { mainHealthConcern: 'Chest pain', symptoms: ['chest pain'] },
    urgent_flags: ['chest pain'],
    missing_info: [],
    quick_info: { age: '61' },
    metadata: {},
    confirmed: false,
    created_at: '2026-12-11T09:00:00.000Z',
    updated_at: '2026-12-11T09:00:00.000Z',
    reviewed_at: null,
    doctor_note: '',
    prescribed_medicines: '',
    next_visit_at: null,
    version: 2,
    symptom_tags: null
  }
];

async function withServer(fn) {
  const server = http.createServer(app);
  server.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function stubCloud({ ok = true, rows = ROWS, status = 200 } = {}) {
  const original = global.fetch;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.includes('/rest/v1/summaries')) {
      if (!ok) {
        return { ok: false, status, text: async () => 'upstream failure' };
      }
      assert.match(String(options.headers?.Authorization || ''), /^Bearer /);
      return { ok: true, status: 200, json: async () => rows };
    }
    return original(url, options);
  };
  return () => {
    global.fetch = original;
  };
}

test('the visits API refuses a caller without a token', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'anon_test_key';

  await withServer(async (base) => {
    const res = await fetch(`${base}/api/visits`, { headers: { 'X-Client-Id': 'visits_test_1' } });
    assert.equal(res.status, 401);
    const json = await res.json();
    assert.equal(json.success, false);
  });
});

test('the visits API returns mapped rows with symptom tags', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'anon_test_key';
  const restore = stubCloud();

  try {
    await withServer(async (base) => {
      const res = await fetch(`${base}/api/visits?limit=10`, {
        headers: { Authorization: 'Bearer test_token', 'X-Client-Id': 'visits_test_2' }
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.success, true);
      assert.equal(json.data.count, 2);

      const asha = json.data.visits.find((v) => v.id === 'vc_1');
      assert.deepEqual(asha.symptomTags, ['Fever', 'Cough']);

      // A row without stored tags is rebuilt from the patient's words, and the
      // denied symptom never appears.
      const ravi = json.data.visits.find((v) => v.id === 'vc_2');
      assert.deepEqual(ravi.symptomTags, ['Chest Pain']);
    });
  } finally {
    restore();
  }
});

test('the visits API filters by symptom and by search text', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'anon_test_key';
  const restore = stubCloud();

  try {
    await withServer(async (base) => {
      const headers = { Authorization: 'Bearer test_token', 'X-Client-Id': 'visits_test_3' };

      const fever = await (await fetch(`${base}/api/visits?symptom=Fever`, { headers })).json();
      assert.deepEqual(fever.data.visits.map((v) => v.id), ['vc_1']);

      const search = await (await fetch(`${base}/api/visits?q=Ravi`, { headers })).json();
      assert.deepEqual(search.data.visits.map((v) => v.id), ['vc_2']);
    });
  } finally {
    restore();
  }
});

test('the stats endpoint counts patients per symptom', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'anon_test_key';
  const restore = stubCloud();

  try {
    await withServer(async (base) => {
      const res = await fetch(`${base}/api/visits/stats`, {
        headers: { Authorization: 'Bearer test_token', 'X-Client-Id': 'visits_test_4' }
      });
      const json = await res.json();
      assert.equal(json.success, true);
      assert.equal(json.data.counts.All, 2);
      assert.equal(json.data.counts.Fever, 1);
      assert.equal(json.data.counts['Chest Pain'], 1);
      assert.equal(json.data.visits, 2);
    });
  } finally {
    restore();
  }
});

test('the visits API reports a missing configuration and an upstream failure', async () => {
  process.env.SUPABASE_URL = '';
  process.env.SUPABASE_ANON_KEY = '';
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/visits`, {
      headers: { Authorization: 'Bearer test_token', 'X-Client-Id': 'visits_test_5' }
    });
    assert.equal(res.status, 503);
  });

  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'anon_test_key';
  const restore = stubCloud({ ok: false, status: 500 });
  try {
    await withServer(async (base) => {
      const res = await fetch(`${base}/api/visits`, {
        headers: { Authorization: 'Bearer test_token', 'X-Client-Id': 'visits_test_6' }
      });
      assert.equal(res.status, 502);
      const json = await res.json();
      assert.equal(json.retryable, true);
    });
  } finally {
    restore();
  }
});

test('the visits API still reads rows when the project has no symptom_tags column', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'anon_test_key';
  const original = global.fetch;
  const asked = [];

  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (!target.includes('/rest/v1/summaries')) return original(url, options);
    asked.push(target);
    if (target.includes('symptom_tags')) {
      // What PostgREST says before section 8 of schema.sql has been run.
      return {
        ok: false,
        status: 400,
        text: async () =>
          '{"code":"PGRST204","message":"Could not find the \'symptom_tags\' column of \'summaries\' in the schema cache"}'
      };
    }
    const rows = ROWS.map(({ symptom_tags, ...rest }) => rest);
    return { ok: true, status: 200, json: async () => rows };
  };

  try {
    await withServer(async (base) => {
      const res = await fetch(`${base}/api/visits?limit=10`, {
        headers: { Authorization: 'Bearer test_token', 'X-Client-Id': 'visits_test_7' }
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.success, true);
      assert.equal(json.data.count, 2);
      // Tags are rebuilt from the patient's own words, and the denial is kept out.
      const ravi = json.data.visits.find((v) => v.id === 'vc_2');
      assert.deepEqual(ravi.symptomTags, ['Chest Pain']);
      assert.equal(asked.length, 2);
      assert.ok(asked[0].includes('symptom_tags'));
      assert.ok(!asked[1].includes('symptom_tags'));
    });
  } finally {
    global.fetch = original;
  }
});
