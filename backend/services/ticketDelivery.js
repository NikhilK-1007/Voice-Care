/**
 * VoiceCare support-ticket delivery
 *
 * The app sends a ticket to the server. The server then pushes it to the owner
 * on its own, so the doctor never has to open WhatsApp and press Send.
 *
 * One channel is enough. The server uses the first channel that is configured:
 *   1. TICKET_WEBHOOK_URL  — POST JSON anywhere (n8n, Zapier, Make, a bot)
 *   2. TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID — free, instant, no app needed
 *   3. TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_WHATSAPP_FROM — WhatsApp
 *   4. FAST2SMS_API_KEY — SMS in India
 *
 * With no channel configured, delivery is reported as "not set up" and the app
 * says so. The ticket is still saved on the phone, so nothing is lost.
 */

const SUPPORT_PHONE = String(process.env.SUPPORT_PHONE || '918431324704').replace(/\D/g, '');
const TIMEOUT_MS = 8000;

function env(name) {
  return String(process.env[name] || '').trim();
}

function isConfigured() {
  return Boolean(
    env('CALLMEBOT_API_KEY') ||
      env('TICKET_WEBHOOK_URL') ||
      (env('TELEGRAM_BOT_TOKEN') && env('TELEGRAM_CHAT_ID')) ||
      (env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN') && (env('TWILIO_WHATSAPP_FROM') || env('TWILIO_SMS_FROM'))) ||
      env('FAST2SMS_API_KEY')
  );
}

/** Plain text for a channel. No patient data is ever included. */
function buildTicketText(ticket) {
  return [
    'VoiceCare support ticket',
    `Ticket ID: ${ticket.id}`,
    `Name: ${ticket.name}`,
    `Category: ${ticket.category}`,
    `Description: ${ticket.description}`,
    `Created: ${ticket.createdAt}`
  ].join('\n');
}

async function postJson(url, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Channel answered ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`);
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * CallMeBot sends a WhatsApp message from the owner's own number to itself.
 * It needs no business account: the owner activates the key once in WhatsApp.
 */
async function sendCallMeBot(ticket) {
  const params = new URLSearchParams({
    phone: `+${SUPPORT_PHONE}`,
    text: buildTicketText(ticket),
    apikey: env('CALLMEBOT_API_KEY')
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`https://api.callmebot.com/whatsapp.php?${params}`, {
      method: 'GET',
      signal: controller.signal
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`CallMeBot answered ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`);
    }
    const answer = await res.text().catch(() => '');
    // CallMeBot answers 200 even when the key or number is wrong.
    if (/error|not\s+activated|invalid/i.test(answer)) {
      throw new Error(`CallMeBot refused the message: ${answer.slice(0, 120)}`);
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}

async function sendWebhook(ticket) {
  return postJson(env('TICKET_WEBHOOK_URL'), {
    source: 'voicecare-ticket',
    to: SUPPORT_PHONE,
    text: buildTicketText(ticket),
    ticket
  });
}

async function sendTelegram(ticket) {
  const url = `https://api.telegram.org/bot${env('TELEGRAM_BOT_TOKEN')}/sendMessage`;
  return postJson(url, {
    chat_id: env('TELEGRAM_CHAT_ID'),
    text: buildTicketText(ticket),
    disable_web_page_preview: true
  });
}

async function sendTwilio(ticket) {
  const sid = env('TWILIO_ACCOUNT_SID');
  const token = env('TWILIO_AUTH_TOKEN');
  const fromWhatsApp = env('TWILIO_WHATSAPP_FROM');
  const fromSms = env('TWILIO_SMS_FROM');
  const from = fromWhatsApp || fromSms;
  const to = fromWhatsApp ? `whatsapp:+${SUPPORT_PHONE}` : `+${SUPPORT_PHONE}`;

  const body = new URLSearchParams({
    To: to,
    From: fromWhatsApp ? `whatsapp:${fromWhatsApp}` : fromSms,
    Body: buildTicketText(ticket)
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body,
      signal: controller.signal
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Twilio answered ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`);
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}

async function sendFast2Sms(ticket) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: env('FAST2SMS_API_KEY'),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        route: 'q',
        message: buildTicketText(ticket).slice(0, 900),
        numbers: SUPPORT_PHONE.replace(/^91/, '')
      }),
      signal: controller.signal
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Fast2SMS answered ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`);
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends one ticket to the owner. Never throws.
 * @param {{id: string, name: string, category: string, description: string, createdAt: string}} ticket
 * @returns {Promise<{delivered: boolean, channel: string|null, reason: string}>}
 */
async function deliverTicket(ticket) {
  const channels = [
    ['whatsapp', env('CALLMEBOT_API_KEY'), sendCallMeBot],
    ['webhook', env('TICKET_WEBHOOK_URL'), sendWebhook],
    ['telegram', env('TELEGRAM_BOT_TOKEN') && env('TELEGRAM_CHAT_ID'), sendTelegram],
    [
      'whatsapp',
      env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN') && (env('TWILIO_WHATSAPP_FROM') || env('TWILIO_SMS_FROM')),
      sendTwilio
    ],
    ['sms', env('FAST2SMS_API_KEY'), sendFast2Sms]
  ];

  const ready = channels.filter(([, configured]) => configured);
  if (!ready.length) {
    return { delivered: false, channel: null, reason: 'not-configured' };
  }

  let lastError = '';
  for (const [name, , send] of ready) {
    try {
      await send(ticket);
      return { delivered: true, channel: name, reason: '' };
    } catch (err) {
      lastError = err?.name === 'AbortError' ? `${name} timed out` : String(err?.message || err);
      console.warn(`[VoiceCare Tickets] ${name} delivery failed: ${lastError}`);
    }
  }
  return { delivered: false, channel: null, reason: lastError || 'delivery-failed' };
}

module.exports = {
  SUPPORT_PHONE,
  isConfigured,
  buildTicketText,
  deliverTicket
};
