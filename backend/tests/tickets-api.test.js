const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const app = require('../server');

const DELIVERY_ENV = [
  'SUPPORT_PHONE',
  'CALLMEBOT_API_KEY',
  'TICKET_WEBHOOK_URL',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_WHATSAPP_FROM',
  'TWILIO_SMS_FROM',
  'FAST2SMS_API_KEY'
];

function clearDeliveryEnv() {
  for (const key of DELIVERY_ENV) delete process.env[key];
}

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

function postTicket(base, body, clientId = 'ticket_test') {
  return fetch(`${base}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': clientId },
    body: JSON.stringify(body)
  });
}

test('an empty ticket is rejected with the field names', async () => {
  clearDeliveryEnv();
  await withServer(async (base) => {
    const res = await postTicket(base, { name: '', category: '', description: '' });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.deepEqual(json.fields, ['name', 'category', 'description']);
    assert.equal(json.retryable, false);
  });
});

test('an unknown category is rejected', async () => {
  clearDeliveryEnv();
  await withServer(async (base) => {
    const res = await postTicket(base, { name: 'Asha', category: 'Complaint', description: 'Something is wrong' });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.deepEqual(json.fields, ['category']);
  });
});

test('a valid ticket with no delivery channel says so and keeps the id', async () => {
  clearDeliveryEnv();
  await withServer(async (base) => {
    const res = await postTicket(base, {
      name: 'Dr Rao',
      category: 'Bug',
      description: 'Read aloud stops after one line.'
    });
    assert.equal(res.status, 503);
    const json = await res.json();
    assert.equal(json.code, 'TICKET_DELIVERY_NOT_CONFIGURED');
    assert.match(json.ticketId, /^VC-\d{8}-\d{4}$/);
    assert.equal(json.retryable, false);
  });
});

test('a webhook channel receives the ticket for the support number', async () => {
  clearDeliveryEnv();
  process.env.TICKET_WEBHOOK_URL = 'https://hooks.example.com/voicecare';
  process.env.SUPPORT_PHONE = '918431324704';

  const calls = [];
  const original = global.fetch;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (!target.startsWith('https://hooks.example.com')) return original(url, options);
    calls.push({ url: target, body: options.body });
    return { ok: true, status: 200, text: async () => '' };
  };

  try {
    await withServer(async (base) => {
      const res = await postTicket(base, {
        name: 'Dr Rao',
        category: 'Suggestion',
        description: '  Add a   Kannada PDF template.  '
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.success, true);
      assert.equal(json.data.channel, 'webhook');
      assert.match(json.data.ticketId, /^VC-\d{8}-\d{4}$/);

      assert.equal(calls.length, 1);
      const sent = JSON.parse(calls[0].body);
      assert.equal(sent.to, '918431324704');
      assert.match(sent.text, /Category: Suggestion/);
      assert.match(sent.text, /Add a Kannada PDF template\./);
      // No patient data can reach the message.
      assert.doesNotMatch(sent.text, /patient|visit|summary/i);
    });
  } finally {
    global.fetch = original;
    clearDeliveryEnv();
  }
});

test('Telegram is used when it is the configured channel', async () => {
  clearDeliveryEnv();
  process.env.TELEGRAM_BOT_TOKEN = 'bot_token';
  process.env.TELEGRAM_CHAT_ID = '12345';

  const calls = [];
  const original = global.fetch;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (!target.startsWith('https://api.telegram.org')) return original(url, options);
    calls.push({ url: target, body: options.body });
    return { ok: true, status: 200, text: async () => '' };
  };

  try {
    await withServer(async (base) => {
      const res = await postTicket(base, {
        name: 'Asha',
        category: 'Question',
        description: 'Does the app work without internet?'
      });
      const json = await res.json();
      assert.equal(json.success, true);
      assert.equal(json.data.channel, 'telegram');
      assert.match(calls[0].url, /api\.telegram\.org\/botbot_token\/sendMessage/);
      assert.equal(JSON.parse(calls[0].body).chat_id, '12345');
    });
  } finally {
    global.fetch = original;
    clearDeliveryEnv();
  }
});

test('a failing channel returns a retryable error', async () => {
  clearDeliveryEnv();
  process.env.TICKET_WEBHOOK_URL = 'https://hooks.example.com/voicecare';

  const original = global.fetch;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (!target.startsWith('https://hooks.example.com')) return original(url, options);
    return { ok: false, status: 500, text: async () => 'boom' };
  };

  try {
    await withServer(async (base) => {
      const res = await postTicket(base, {
        name: 'Asha',
        category: 'Bug',
        description: 'The mic button does not start.'
      });
      assert.equal(res.status, 502);
      const json = await res.json();
      assert.equal(json.code, 'TICKET_DELIVERY_FAILED');
      assert.equal(json.retryable, true);
    });
  } finally {
    global.fetch = original;
    clearDeliveryEnv();
  }
});

test('CallMeBot sends the ticket as a WhatsApp message to the support number', async () => {
  clearDeliveryEnv();
  process.env.CALLMEBOT_API_KEY = 'cmb_key';
  process.env.SUPPORT_PHONE = '918431324704';

  const calls = [];
  const original = global.fetch;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (!target.startsWith('https://api.callmebot.com')) return original(url, options);
    calls.push({ url: target, method: options.method });
    return { ok: true, status: 200, text: async () => 'Message queued.' };
  };

  try {
    await withServer(async (base) => {
      const res = await postTicket(base, {
        name: 'Dr Rao',
        category: 'Bug',
        description: 'The mic button is slow.'
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.data.channel, 'whatsapp');
      assert.equal(calls.length, 1);
      assert.equal(calls[0].method, 'GET');
      const url = new URL(calls[0].url);
      assert.equal(url.searchParams.get('phone'), '+918431324704');
      assert.equal(url.searchParams.get('apikey'), 'cmb_key');
      assert.match(url.searchParams.get('text'), /The mic button is slow./);
    });
  } finally {
    global.fetch = original;
    clearDeliveryEnv();
  }
});

test('CallMeBot refusal is reported as a delivery failure', async () => {
  clearDeliveryEnv();
  process.env.CALLMEBOT_API_KEY = 'wrong_key';

  const original = global.fetch;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (!target.startsWith('https://api.callmebot.com')) return original(url, options);
    return { ok: true, status: 200, text: async () => 'APIKey is invalid' };
  };

  try {
    await withServer(async (base) => {
      const res = await postTicket(base, {
        name: 'Asha',
        category: 'Question',
        description: 'How do I share a summary?'
      });
      assert.equal(res.status, 502);
      const json = await res.json();
      assert.equal(json.code, 'TICKET_DELIVERY_FAILED');
    });
  } finally {
    global.fetch = original;
    clearDeliveryEnv();
  }
});
