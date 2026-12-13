/**
 * VoiceCare Chat Feature — Streaming API Service & Screenshot Validator
 */

window.VOICECARE_CHAT_SERVICE = (() => {
  const MODELS = () => window.VOICECARE_CHAT_MODELS;
  let activeAbort = null;

  function getClientId() {
    const key = 'voicecare_client_id';
    let cid = localStorage.getItem(key);
    if (!cid || !/^[A-Za-z0-9_-]{8,64}$/.test(cid)) {
      cid = `vc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      try {
        localStorage.setItem(key, cid);
      } catch {
        // Ignore storage errors
      }
    }
    return cid;
  }

  async function buildHeaders() {
    const headers = {
      'Content-Type': 'application/json',
      'X-Client-Id': getClientId()
    };
    try {
      const sb = window.VOICECARE_SUPABASE;
      if (sb && typeof sb.getClient === 'function') {
        const client = await sb.getClient();
        const sessionRes = client ? await client.auth.getSession() : null;
        const token = sessionRes?.data?.session?.access_token;
        if (token) headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Guest mode proceeds with X-Client-Id only
    }
    return headers;
  }

  function getApiUrl(path) {
    const base =
      window.VOICECARE_CONFIG && typeof window.VOICECARE_CONFIG.getApiBaseUrl === 'function'
        ? window.VOICECARE_CONFIG.getApiBaseUrl()
        : '';
    return `${String(base || '').replace(/\/+$/, '')}${path}`;
  }

  function stopStream() {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
  }

  async function streamChat(payload, callbacks = {}) {
    stopStream();
    if (navigator.onLine === false) {
      const err = new Error('You appear to be offline. Please check your connection and retry.');
      err.offline = true;
      throw err;
    }

    const controller = new AbortController();
    activeAbort = controller;
    const timeoutId = setTimeout(() => controller.abort(), 35000);

    try {
      const headers = await buildHeaders();
      const res = await fetch(getApiUrl('/api/chat/stream'), {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      if (!res.ok) {
        let msg = `Request failed (${res.status})`;
        if (res.status === 404) {
          msg = 'The chat server endpoint (/api/chat/stream) is not deployed on the live backend yet. Please redeploy the backend from branch feat/in-app-chatbot.';
        } else {
          try {
            const data = await res.json();
            if (data?.error) msg = data.error;
          } catch {
            // Keep generic message
          }
        }
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }

      if (!res.body) {
        throw new Error('Streaming is not supported on this device.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() || '';

        for (const block of blocks) {
          const lines = block.split('\n');
          let eventName = 'message';
          let dataRaw = '';
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
          }
          if (!dataRaw) continue;
          try {
            const data = JSON.parse(dataRaw);
            if (eventName === 'delta' && callbacks.onDelta) callbacks.onDelta(data.text || '');
            if (eventName === 'action' && callbacks.onAction) callbacks.onAction(data);
            if (eventName === 'ticket' && callbacks.onTicket) callbacks.onTicket(data);
            if (eventName === 'error' && callbacks.onError) callbacks.onError(data);
            if (eventName === 'done' && callbacks.onDone) callbacks.onDone(data);
          } catch {
            // Skip malformed SSE fragment
          }
        }
      }
    } finally {
      clearTimeout(timeoutId);
      if (activeAbort === controller) activeAbort = null;
    }
  }

  async function submitConfirmedBugReport(report) {
    if (navigator.onLine === false) {
      const err = new Error('Offline — your report draft is saved and can be retried when back online.');
      err.offline = true;
      throw err;
    }
    const headers = await buildHeaders();
    const res = await fetch(getApiUrl('/api/chat/tickets'), {
      method: 'POST',
      headers,
      body: JSON.stringify(report)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Could not save report (${res.status}).`);
    }
    return data;
  }

  function validateAndReadScreenshot(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('No file selected.'));
      const { ALLOWED_IMAGE_TYPES, MAX_SCREENSHOT_BYTES } = MODELS();
      if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
        return reject(new Error('Please choose a PNG, JPEG, or WebP screenshot.'));
      }
      if (file.size > MAX_SCREENSHOT_BYTES) {
        return reject(new Error('Screenshot is too large (max 5 MB).'));
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        resolve({
          name: file.name || 'screenshot.png',
          mimeType: file.type,
          sizeBytes: file.size,
          data: base64
        });
      };
      reader.onerror = () => reject(new Error('Could not read the selected image.'));
      reader.readAsDataURL(file);
    });
  }

  return {
    streamChat,
    stopStream,
    submitConfirmedBugReport,
    validateAndReadScreenshot
  };
})();
