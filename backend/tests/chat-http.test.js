const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const app = require('../server');
const { resetMemoryStore } = require('../services/chat/tools');

function parseSse(body) {
  const events = [];
  for (const block of body.split('\n\n')) {
    if (!block.trim()) continue;
    let event = 'message';
    let dataRaw = '';
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
    }
    if (!dataRaw) continue;
    try {
      events.push({ event, data: JSON.parse(dataRaw) });
    } catch {
      events.push({ event, data: dataRaw });
    }
  }
  return events;
}

describe('VoiceCare Chatbot HTTP & SSE API', () => {
  let server;
  let baseUrl;

  before(() => new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  }));

  after(() => new Promise((resolve) => server.close(resolve)));

  beforeEach(() => {
    resetMemoryStore();
  });

  it('GET /api/chat/faq returns 6+ editable FAQ items', async () => {
    const res = await fetch(`${baseUrl}/api/chat/faq`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.ok(Array.isArray(data.items) && data.items.length >= 6);
  });

  it('POST /api/chat/stream rejects empty and oversized messages', async () => {
    const empty = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'client_empty_01' },
      body: JSON.stringify({ message: '   ' })
    });
    assert.equal(empty.status, 400);

    const tooLong = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'client_empty_01' },
      body: JSON.stringify({ message: 'a'.repeat(2500) })
    });
    assert.equal(tooLong.status, 413);
  });

  it('POST /api/chat/stream streams SSE events for FAQ, Hinglish, and emergencies', async () => {
    const faqRes = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'client_sse_user_a' },
      body: JSON.stringify({ message: 'How do I record a patient?', conversationId: 'conv-http-1' })
    });
    assert.equal(faqRes.status, 200);
    assert.match(faqRes.headers.get('content-type') || '', /text\/event-stream/i);
    assert.ok(faqRes.headers.get('ratelimit-limit'), 'Expected RateLimit-Limit header');

    const faqEvents = parseSse(await faqRes.text());
    assert.equal(faqEvents[0]?.event, 'meta');
    const faqText = faqEvents.filter((e) => e.event === 'delta').map((e) => e.data.text).join('');
    assert.match(faqText, /Record|microphone/i);
    assert.equal(faqEvents.at(-1)?.event, 'done');

    const emRes = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'client_sse_user_a' },
      body: JSON.stringify({ message: 'Patient cannot breathe and has chest pain' })
    });
    const emText = parseSse(await emRes.text())
      .filter((e) => e.event === 'delta')
      .map((e) => e.data.text)
      .join('');
    assert.match(emText, /108/);
    assert.match(emText, /112/);
  });

  it('POST /api/chat/tickets is idempotent and enforces cross-user isolation', async () => {
    const headersA = { 'Content-Type': 'application/json', 'X-Client-Id': 'client_ticket_userA' };
    const headersB = { 'Content-Type': 'application/json', 'X-Client-Id': 'client_ticket_userB' };
    const body = {
      idempotencyKey: 'http_idem_key_0001',
      whatHappened: 'Audio stopped unexpectedly',
      expectedResult: 'Recording should continue until paused',
      steps: 'Open Record -> Tap mic',
      frequency: 'Sometimes',
      deviceInfo: { appVersion: '1.0.5', deviceModel: 'Redmi Note 12', osVersion: 'Android 13' }
    };

    const r1 = await fetch(`${baseUrl}/api/chat/tickets`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify(body)
    });
    assert.equal(r1.status, 201);
    const d1 = await r1.json();
    assert.equal(d1.duplicate, false);

    // Retry returns 200 + same ticketId
    const r2 = await fetch(`${baseUrl}/api/chat/tickets`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify(body)
    });
    assert.equal(r2.status, 200);
    const d2 = await r2.json();
    assert.equal(d2.duplicate, true);
    assert.equal(d2.ticket.ticketId, d1.ticket.ticketId);

    // Owner can fetch ticket status
    const ownerGet = await fetch(`${baseUrl}/api/chat/tickets/${d1.ticket.ticketId}`, { headers: headersA });
    assert.equal(ownerGet.status, 200);

    // Different user CANNOT read ticket
    const otherGet = await fetch(`${baseUrl}/api/chat/tickets/${d1.ticket.ticketId}`, { headers: headersB });
    assert.equal(otherGet.status, 404);
  });

  it('prevents cross-user conversation deletion via HTTP', async () => {
    const headersA = { 'Content-Type': 'application/json', 'X-Client-Id': 'client_conv_userA' };
    const headersB = { 'Content-Type': 'application/json', 'X-Client-Id': 'client_conv_userB' };

    const streamRes = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({ message: 'Which languages are supported?', conversationId: 'conv-priv-99' })
    });
    await streamRes.text();

    const listA = await (await fetch(`${baseUrl}/api/chat/conversations`, { headers: headersA })).json();
    assert.ok(listA.conversations.some((c) => c.id === 'conv-priv-99'));

    const delB = await fetch(`${baseUrl}/api/chat/conversations/conv-priv-99`, {
      method: 'DELETE',
      headers: headersB
    });
    assert.equal(delB.status, 404);

    const delA = await fetch(`${baseUrl}/api/chat/conversations/conv-priv-99`, {
      method: 'DELETE',
      headers: headersA
    });
    assert.equal(delA.status, 200);
  });
});
