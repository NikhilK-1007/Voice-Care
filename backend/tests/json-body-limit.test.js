const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');

const app = require('../server');

const TEXT_LIMIT = 100 * 1024;
const TRANSCRIBE_LIMIT = 12 * 1024 * 1024;
const TOO_LARGE = { success: false, error: 'Request body is too large.' };

const server = http.createServer(app);
let baseUrl;

test.before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server.listening) {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

function padToBytes(json, bytes) {
  return json + ' '.repeat(bytes - Buffer.byteLength(json));
}

async function assertJsonResponse(path, body, status, expected) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(10_000)
  });
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type'), /^application\/json\b/);
  assert.deepEqual(await response.json(), expected);
}

for (const path of ['/api/summarize', '/api/regenerate']) {
  test(`${path} accepts JSON at 100 KiB and rejects one extra UTF-8 byte`, async () => {
    // Omit patientText so an accepted request reaches validation without calling Gemini.
    const atLimit = padToBytes(JSON.stringify({ extraNotes: 'मुझे बुखार है' }), TEXT_LIMIT);
    await assertJsonResponse(path, atLimit, 400, {
      success: false,
      error: 'Patient description must be text.'
    });
    await assertJsonResponse(path, atLimit + ' ', 413, TOO_LARGE);
  });
}

test('/api/transcribe distinguishes its audio limit from the 12 MiB JSON limit', async () => {
  // This audio exceeds the route's 9 MiB base64 limit but fits its JSON parser.
  const json = JSON.stringify({ audioBase64: 'A'.repeat(9 * 1024 * 1024 + 4), mimeType: 'audio/webm' });
  const atLimit = padToBytes(json, TRANSCRIBE_LIMIT);
  await assertJsonResponse('/api/transcribe', atLimit, 413, {
    success: false,
    error: 'That recording is too long. Please speak for less than a minute.'
  });
  await assertJsonResponse('/api/transcribe', atLimit + ' ', 413, TOO_LARGE);
});

test('malformed JSON at the size limit still returns the JSON parse error', async () => {
  await assertJsonResponse('/api/summarize', padToBytes('{"patientText":', TEXT_LIMIT), 400, {
    success: false,
    error: 'Invalid JSON request body.'
  });
});

test('/api/health still responds after an oversized request', async () => {
  await assertJsonResponse('/api/summarize', padToBytes('{}', TEXT_LIMIT + 1), 413, TOO_LARGE);
  const response = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(10_000) });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'ok');
});
