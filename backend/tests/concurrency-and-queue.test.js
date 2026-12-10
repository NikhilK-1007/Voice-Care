const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');

const app = require('../server');
const { GeminiPool } = require('../services/geminiPool');
const { generateHealthSummary, geminiPool } = require('../services/geminiService');
const clientQueue = require('../../frontend/www/js/queue.js');
const autocorrect = require('../../frontend/www/js/autocorrect.js');

const ENV_KEYS = [
  'GEMINI_API_KEY',
  'GEMINI_API_KEYS',
  'ALLOW_DEMO_FALLBACK',
  'ALLOW_REMOTE_TRANSLATION',
  'API_RATE_LIMIT',
  'GLOBAL_RATE_LIMIT',
  'GEMINI_MAX_CONCURRENCY',
  'GEMINI_QUEUE_MAX',
  'GEMINI_JOB_TIMEOUT_MS',
  'BATCH_MAX_ITEMS',
  'BATCH_MAX_TOTAL_CHARS',
  'SPEECH_PROVIDER',
  'WISPR_API_KEY'
];

function snapshotEnv() {
  const snap = {};
  for (const k of ENV_KEYS) snap[k] = process.env[k];
  return snap;
}

function restoreEnv(snap) {
  for (const k of ENV_KEYS) {
    if (snap[k] === undefined) delete process.env[k];
    else process.env[k] = snap[k];
  }
}

test('GeminiPool respects max concurrency, FIFO order, queue-full 503, and timeout', async () => {
  const pool = new GeminiPool();
  process.env.GEMINI_MAX_CONCURRENCY = '2';
  process.env.GEMINI_QUEUE_MAX = '2';

  const order = [];
  let maxObserved = 0;
  let current = 0;

  const makeTask = (id, delayMs) => async () => {
    current += 1;
    if (current > maxObserved) maxObserved = current;
    order.push(`start:${id}`);
    await new Promise((r) => setTimeout(r, delayMs));
    order.push(`end:${id}`);
    current -= 1;
    return id;
  };

  // Launch 4 tasks (2 active + 2 queued = full)
  const p1 = pool.enqueue(makeTask(1, 60));
  const p2 = pool.enqueue(makeTask(2, 60));
  const p3 = pool.enqueue(makeTask(3, 20));
  const p4 = pool.enqueue(makeTask(4, 20));

  // 5th task must be rejected immediately with retryable 503
  await assert.rejects(
    () => pool.enqueue(makeTask(5, 10)),
    (err) => err.statusCode === 503 && err.retryable === true
  );

  const results = await Promise.all([p1, p2, p3, p4]);
  assert.deepEqual(results, [1, 2, 3, 4]);
  assert.equal(maxObserved, 2);
  // FIFO: task 3 starts before task 4
  assert.ok(order.indexOf('start:3') < order.indexOf('start:4'));

  // Timeout check
  await assert.rejects(
    () => pool.enqueue(() => new Promise((r) => setTimeout(r, 200)), { timeoutMs: 30 }),
    (err) => err.statusCode === 504 && err.retryable === true
  );

  delete process.env.GEMINI_MAX_CONCURRENCY;
  delete process.env.GEMINI_QUEUE_MAX;
});

test('Gemini key rotation puts 429 key in cooldown, rotates to next key, and never leaks keys', async () => {
  const envSnap = snapshotEnv();
  const originalFetch = globalThis.fetch;
  const warned = [];
  const origWarn = console.warn;
  console.warn = (...args) => warned.push(args.join(' '));

  try {
    const secretKey1 = 'AIzaSyFakeSecretKeyOne111111111111';
    const secretKey2 = 'AIzaSyFakeSecretKeyTwo222222222222';
    process.env.GEMINI_API_KEYS = `${secretKey1}, ${secretKey2}`;
    delete process.env.GEMINI_API_KEY;
    process.env.ALLOW_DEMO_FALLBACK = 'false';
    geminiPool.clearCooldowns();

    const calledUrls = [];
    globalThis.fetch = async (url) => {
      calledUrls.push(String(url));
      if (String(url).includes(secretKey1)) {
        return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), {
          status: 429,
          headers: { 'Retry-After': '10' }
        });
      }
      const validPayload = {
        mainHealthConcern: 'Fever',
        symptoms: ['Fever'],
        duration: '2 days',
        severity: 'Not mentioned by patient',
        relevantMedicalHistory: 'Not mentioned by patient',
        currentMedications: 'Not mentioned by patient',
        additionalObservations: 'Not mentioned by patient',
        questionsToAskDoctor: ['What tests are needed?'],
        englishSummary: {
          mainHealthConcern: 'Fever',
          symptoms: ['Fever'],
          duration: '2 days',
          severity: 'Not mentioned by patient',
          relevantMedicalHistory: 'Not mentioned by patient',
          currentMedications: 'Not mentioned by patient',
          additionalObservations: 'Not mentioned by patient',
          questionsToAskDoctor: ['What tests are needed?']
        },
        urgent_flags: [],
        missing_info: ['severity'],
        follow_up_questions: [],
        possible_symptoms: ['Chills']
      };
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(validPayload) }] } }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const result = await generateHealthSummary({
      patientText: 'I have fever for 2 days',
      language: 'en'
    });

    assert.equal(result.metadata.source, 'gemini');
    assert.equal(result.summary.mainHealthConcern, 'Fever');
    assert.ok(calledUrls.some((u) => u.includes(secretKey1)));
    assert.ok(calledUrls.some((u) => u.includes(secretKey2)));
    assert.equal(geminiPool.getMetrics().keysInCooldown, 1);

    // Ensure secret keys never appear in warnings or returned object
    const serialized = JSON.stringify(result) + warned.join(' ');
    assert.equal(serialized.includes(secretKey1), false);
    assert.equal(serialized.includes(secretKey2), false);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = origWarn;
    geminiPool.clearCooldowns();
    restoreEnv(envSnap);
  }
});

test('HTTP rate limiting keys by X-Client-Id, enforces global ceiling, and returns 429 + Retry-After', async () => {
  const envSnap = snapshotEnv();
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEYS;
  process.env.ALLOW_DEMO_FALLBACK = 'true';
  process.env.ALLOW_REMOTE_TRANSLATION = 'false';
  process.env.API_RATE_LIMIT = '2';
  process.env.GLOBAL_RATE_LIMIT = '5';

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const postSum = (clientId, text) =>
      fetch(`${baseUrl}/api/summarize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Id': clientId
        },
        body: JSON.stringify({ patientText: text, language: 'en' })
      });

    // Client A: 2 requests succeed, 3rd hits per-client 429
    const a1 = await postSum('client_alpha_001', 'Fever for 2 days');
    const a2 = await postSum('client_alpha_001', 'Headache for 1 day');
    assert.equal(a1.status, 200);
    assert.equal(a2.status, 200);

    const a3 = await postSum('client_alpha_001', 'Cough for 3 days');
    assert.equal(a3.status, 429);
    assert.ok(Number(a3.headers.get('retry-after')) >= 1);
    const a3Body = await a3.json();
    assert.equal(a3Body.success, false);
    assert.equal(a3Body.retryable, true);
    assert.ok(a3Body.retryAfter >= 1);

    // Client B on same IP is NOT blocked by Client A's limit
    const b1 = await postSum('client_bravo_002', 'Knee pain for 3 days');
    const b2 = await postSum('client_bravo_002', 'Back pain for 4 days');
    assert.equal(b1.status, 200);
    assert.equal(b2.status, 200);

    // Client C hits the global ceiling (5 requests total across all clients)
    const c1 = await postSum('client_charlie_003', 'Stomach pain today');
    assert.equal(c1.status, 429);
    const c1Body = await c1.json();
    assert.equal(c1Body.retryable, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    restoreEnv(envSnap);
  }
});

test('POST /api/summarize/batch isolates partial failures, enforces caps, and preserves safety invariants under concurrency', async () => {
  const envSnap = snapshotEnv();
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEYS;
  process.env.ALLOW_DEMO_FALLBACK = 'true';
  process.env.ALLOW_REMOTE_TRANSLATION = 'false';
  process.env.API_RATE_LIMIT = '100';
  process.env.GLOBAL_RATE_LIMIT = '200';
  process.env.BATCH_MAX_ITEMS = '5';

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Exceeding item cap returns 400
    const tooMany = await fetch(`${baseUrl}/api/summarize/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'batch_tester_001' },
      body: JSON.stringify({
        items: Array.from({ length: 6 }, (_, i) => ({ id: `i${i}`, text: 'I have fever for 2 days' }))
      })
    });
    assert.equal(tooMany.status, 400);

    // Partial failure isolation + safety invariants
    const batchRes = await fetch(`${baseUrl}/api/summarize/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'batch_tester_001' },
      body: JSON.stringify({
        items: [
          { id: 'ok1', text: 'I have fever since 2 days and take paracetamol', language: 'en' },
          { id: 'bad1', text: 'hi', language: 'en' },
          { id: 'urgent1', text: 'I have severe chest pain since morning', language: 'en' }
        ]
      })
    });
    assert.equal(batchRes.status, 200);
    const batchJson = await batchRes.json();
    assert.equal(batchJson.success, true);
    assert.equal(batchJson.results.length, 3);

    const ok1 = batchJson.results.find((r) => r.id === 'ok1');
    const bad1 = batchJson.results.find((r) => r.id === 'bad1');
    const urgent1 = batchJson.results.find((r) => r.id === 'urgent1');

    assert.equal(ok1.status, 'ok');
    assert.ok(ok1.summary.possibleSymptoms.length <= 6);
    assert.equal(ok1.summary.urgentFlags.length, 0);

    assert.equal(bad1.status, 'error');
    assert.equal(bad1.retryable, false);

    assert.equal(urgent1.status, 'ok');
    assert.ok(urgent1.summary.urgentFlags.length >= 1);
    assert.match(urgent1.summary.metadata.emergencyWarning.guidance, /108/);

    // Concurrent requests from multiple clients + /api/status queue metrics
    const concurrent = await Promise.all(
      ['doc_111111', 'doc_222222', 'doc_333333', 'doc_444444'].map((cid, idx) =>
        fetch(`${baseUrl}/api/summarize`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Client-Id': cid },
          body: JSON.stringify({ patientText: `Patient ${idx} has cough and fever for 3 days` })
        }).then((r) => r.json())
      )
    );
    for (const item of concurrent) {
      assert.equal(item.success, true);
      assert.ok(item.data.possibleSymptoms.length <= 6);
      assert.equal(item.data.urgentFlags.length, 0);
    }

    const statusRes = await fetch(`${baseUrl}/api/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.status, 'ok');
    assert.ok(typeof statusJson.queue.maxConcurrency === 'number');
    assert.ok(typeof statusJson.queue.queued === 'number');

    // Wispr Flow stub returns 501 when explicitly configured
    process.env.SPEECH_PROVIDER = 'wisprflow';
    process.env.WISPR_API_KEY = 'fake_wispr_key';
    const wisprRes = await fetch(`${baseUrl}/api/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'wispr_test_001' },
      body: JSON.stringify({ audioBase64: 'A'.repeat(1200), mimeType: 'audio/webm' })
    });
    assert.equal(wisprRes.status, 501);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    restoreEnv(envSnap);
  }
});

test('Client queue pure state helpers handle dedupe, transitions, and retry backoff', () => {
  const { JOB_STATES, createJob, findDuplicateJob, transitionJob, nextRetryDelayMs } = clientQueue;

  const j1 = createJob({ patientId: 'pat_1', patientName: 'Asha', patientText: '  Fever for 2 days ' });
  assert.equal(j1.state, JOB_STATES.QUEUED);

  // Dedupe matches same patient + normalized text while active
  const dup = findDuplicateJob([j1], { patientId: 'pat_1', patientText: 'fever  for 2  days' });
  assert.equal(dup?.id, j1.id);

  // Different patient does not dedupe
  const notDup = findDuplicateJob([j1], { patientId: 'pat_2', patientText: 'fever for 2 days' });
  assert.equal(notDup, null);

  // State transition
  const j1Ready = transitionJob(j1, JOB_STATES.READY, { hasUrgentFlags: false });
  assert.equal(j1Ready.state, JOB_STATES.READY);

  // Completed job does not block re-submission
  assert.equal(findDuplicateJob([j1Ready], { patientId: 'pat_1', patientText: 'fever for 2 days' }), null);

  // Retry delay respects Retry-After and exponential backoff
  assert.equal(nextRetryDelayMs(1, 7000), 7000);
  const d1 = nextRetryDelayMs(1, 0);
  const d2 = nextRetryDelayMs(2, 0);
  assert.ok(d1 >= 2000 && d1 < 3000);
  assert.ok(d2 >= 4000 && d2 < 5000);
});

test('Clinical STT autocorrect fixes homophones safely without false positives', () => {
  const res1 = autocorrect.correctTranscript('I have beaver and chest pane since 2 days');
  assert.equal(res1.changed, true);
  assert.equal(res1.text, 'I have fever and chest pain since 2 days');

  const res2 = autocorrect.correctTranscript('I have dry coffee and feel week');
  assert.equal(res2.changed, true);
  assert.equal(res2.text, 'I have dry cough and feel weak');

  // Must not corrupt normal non-symptom words ("drank coffee", "next week")
  const res3 = autocorrect.correctTranscript('I drank coffee next week');
  assert.equal(res3.changed, false);
  assert.equal(res3.text, 'I drank coffee next week');

  // Must not alter native scripts
  const res4 = autocorrect.correctTranscript('मुझे तीन दिन से बुखार है');
  assert.equal(res4.changed, false);
});
