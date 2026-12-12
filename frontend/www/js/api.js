/**
 * VoiceCare Backend API Client
 *
 * Sends patient text securely to the Node.js + Express backend.
 * Never calls Gemini directly from the browser.
 */

const CLIENT_ID_STORAGE_KEY = 'voicecare_client_id';

function getOrCreateClientId() {
  try {
    const existing = localStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `vc_${crypto.randomUUID().replace(/-/g, '')}`
        : `vc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(CLIENT_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `vc_mem_${Math.random().toString(36).slice(2, 12)}`;
  }
}

function parseRetryAfterMs(res, json) {
  const header = res?.headers?.get?.('Retry-After');
  if (header) {
    const sec = Number(header);
    if (Number.isFinite(sec) && sec > 0) return sec * 1000;
  }
  const bodySec = Number(json?.retryAfter);
  if (Number.isFinite(bodySec) && bodySec > 0) return bodySec * 1000;
  return 0;
}

function createApiError(res, json, fallbackMessage) {
  const err = new Error(json?.error || fallbackMessage);
  err.status = res?.status || 0;
  err.retryAfterMs = parseRetryAfterMs(res, json);
  err.retryable = Boolean(
    json?.retryable || res?.status === 429 || res?.status === 503 || res?.status === 504
  );
  return err;
}

window.VOICECARE_API = {
  getClientId: getOrCreateClientId,

  buildHeaders(extra = {}) {
    return {
      'X-Client-Id': getOrCreateClientId(),
      ...extra
    };
  },

  async fetchWithTimeout(url, options = {}, timeoutMs = 45000) {
    const externalSignal = options.signal;
    const controller = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const mergedHeaders = this.buildHeaders(options.headers || {});
      return await fetch(url, { ...options, headers: mergedHeaders, signal: controller.signal });
    } catch (err) {
      if (timedOut) {
        const timeoutErr = new Error('The server took too long to respond. Please check your internet connection and try again.');
        timeoutErr.retryable = true;
        throw timeoutErr;
      }
      if (err && err.name !== 'AbortError') {
        err.retryable = true;
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  },

  _healthCache: null,
  _healthCacheAt: 0,

  async checkHealth({ force = false } = {}) {
    if (!force && this._healthCache && Date.now() - this._healthCacheAt < 60_000) {
      return this._healthCache;
    }
    const baseUrl = window.VOICECARE_CONFIG.getApiBaseUrl();
    const res = await this.fetchWithTimeout(
      `${baseUrl}/api/health`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' }
      },
      12000
    );
    if (!res.ok) {
      throw new Error(`Backend responded with status ${res.status}`);
    }
    const data = await res.json();
    this._healthCache = data;
    this._healthCacheAt = Date.now();
    return data;
  },

  /**
   * Creates a support ticket on the server. The server pushes it to the owner
   * by itself, so the doctor never opens WhatsApp.
   * Resolves to { ticketId, channel, createdAt }.
   */
  async sendSupportTicket({ name, category, description }) {
    const baseUrl = window.VOICECARE_CONFIG.getApiBaseUrl();
    const res = await this.fetchWithTimeout(
      `${baseUrl}/api/tickets`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ name, category, description })
      },
      20000
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      const err = new Error(json.error || 'Could not send the ticket.');
      err.code = json.code || '';
      err.ticketId = json.ticketId || '';
      err.retryable = Boolean(json.retryable);
      throw err;
    }
    return json.data;
  },

  async generateSummary({ patientText, language, extraNotes = '', followUpAnswers, demoMode = false, endpoint = 'summarize', signal }) {
    const baseUrl = window.VOICECARE_CONFIG.getApiBaseUrl();
    const res = await this.fetchWithTimeout(
      `${baseUrl}/api/${endpoint}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          patientText,
          language,
          extraNotes,
          ...(Array.isArray(followUpAnswers) && followUpAnswers.length ? { followUpAnswers } : {}),
          ...(demoMode ? { demoMode: true } : {})
        }),
        signal
      },
      65000
    );

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw createApiError(res, json, 'Could not reach VoiceCare AI backend. Please check that the server is running.');
    }

    return json.data;
  },

  /**
   * Asks the backend which details are missing, so the app can ask up to three
   * short follow-up questions before writing the summary.
   * Resolves to { missingInfo: string[], followUpQuestions: string[], source }.
   */
  async getFollowUpQuestions({ patientText, language, signal }) {
    const baseUrl = window.VOICECARE_CONFIG.getApiBaseUrl();
    const res = await this.fetchWithTimeout(
      `${baseUrl}/api/follow-up`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ patientText, language }),
        signal
      },
      25000
    );

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Could not prepare follow-up questions.');
    }
    return json.data;
  },

  /**
   * Asks the backend what the doctor should ask next, given the complaint and
   * the questions/answers already recorded in this consultation.
   * Resolves to { missingInfo: string[], followUpQuestions: string[], source }.
   */
  async getConsultationQuestions({ patientText, conversation = [], language, signal }) {
    const baseUrl = window.VOICECARE_CONFIG.getApiBaseUrl();
    const res = await this.fetchWithTimeout(
      `${baseUrl}/api/consultation/questions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ patientText, conversation, language }),
        signal
      },
      30000
    );

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Could not prepare the next follow-up questions.');
    }
    return json.data;
  },

  /**
   * Translates text between English and the patient's language.
   * `target` 'en' turns the patient's words into English for the doctor; any
   * other code turns the doctor's English question into the patient's language.
   * Resolves to { text, translated, source, target }; `translated: false` means
   * the app should show the original words.
   */
  async translate({ text, target = 'en', allowRomanized = false, sourceHint, signal }) {
    const baseUrl = window.VOICECARE_CONFIG.getApiBaseUrl();
    const payload = { text, target };
    if (allowRomanized) payload.allowRomanized = true;
    if (sourceHint) payload.sourceHint = sourceHint;
    const res = await this.fetchWithTimeout(
      `${baseUrl}/api/translate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(payload),
        signal
      },
      25000
    );

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Could not translate the text.');
    }
    return json.data;
  },

  /**
   * Sends a recorded voice clip to the backend for speech-to-text.
   * Resolves to { text, model }; `text` is empty when nothing was said.
   */
  async transcribe({ audioBase64, mimeType, language = 'auto', signal }) {
    const baseUrl = window.VOICECARE_CONFIG.getApiBaseUrl();
    const res = await this.fetchWithTimeout(
      `${baseUrl}/api/transcribe`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ audioBase64, mimeType, language }),
        signal
      },
      45000
    );

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw createApiError(res, json, 'Could not reach VoiceCare to write down the recording.');
    }

    return json.data;
  }
};
