/**
 * VoiceCare Backend API Client
 *
 * Sends patient text securely to the Node.js + Express backend.
 * Never calls Gemini directly from the browser.
 *
 * Every call tries the backend the app was served from first, then the local
 * backend (when the page runs on this computer), then the configured remote.
 * A dead or failing backend therefore no longer leaves "Generate Summary"
 * silently broken: the next reachable address is used instead.
 */

window.VOICECARE_API = {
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
      return await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
      if (timedOut) {
        throw new Error('The server took too long to respond. Please check your internet connection and try again.');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  },

  /** Backend addresses to try, best first. */
  getApiBaseUrls() {
    const configured = String(window.VOICECARE_CONFIG?.API_BASE_URL || '')
      .trim()
      .replace(/\/+$/, '');
    const remote = configured || 'https://voice-care-t4gz.onrender.com';
    const primary = window.VOICECARE_CONFIG.getApiBaseUrl();
    const urls = [primary];

    const onLoopbackPage = /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname || '');
    if (onLoopbackPage && primary !== 'http://localhost:3000') {
      urls.push('http://localhost:3000');
    }
    if (remote && !urls.includes(remote)) urls.push(remote);
    return urls.filter(Boolean);
  },

  /**
   * POSTs JSON and retries the next backend address when this one is down or
   * answers with a server error. A real answer (even a 4xx) is returned as-is.
   */
  async postJson(path, payload, { timeoutMs = 65000, signal } = {}) {
    const bases = this.getApiBaseUrls();
    let lastError = null;

    for (let i = 0; i < bases.length; i += 1) {
      const baseUrl = bases[i];
      const isLast = i === bases.length - 1;
      try {
        const res = await this.fetchWithTimeout(
          `${baseUrl}${path}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json'
            },
            body: JSON.stringify(payload),
            signal
          },
          timeoutMs
        );

        if (res.status >= 500 && !isLast) {
          lastError = new Error('The server could not answer that request.');
          continue;
        }
        return res;
      } catch (err) {
        // A user/caller cancel must stop immediately; a timeout is not worth a
        // second 60-second wait.
        if (err?.name === 'AbortError' || /took too long/i.test(String(err?.message || ''))) {
          throw err;
        }
        lastError = err;
        if (isLast) throw err;
      }
    }

    throw lastError || new Error('Could not reach the VoiceCare backend.');
  },

  async checkHealth() {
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
    return res.json();
  },

  async generateSummary({
    patientText,
    language,
    extraNotes = '',
    followUpAnswers = [],
    endpoint = 'summarize',
    signal
  }) {
    const res = await this.postJson(
      `/api/${endpoint}`,
      {
        patientText,
        language,
        extraNotes,
        followUpAnswers: Array.isArray(followUpAnswers) ? followUpAnswers : []
      },
      { timeoutMs: 65000, signal }
    );

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Could not reach VoiceCare AI backend. Please check that the server is running.');
    }

    return json.data;
  },

  /**
   * Asks the backend which details are missing, so the app can ask up to three
   * short follow-up questions before writing the summary.
   * Resolves to { missingInfo: string[], followUpQuestions: string[], source }.
   */
  async getFollowUpQuestions({ patientText, language, signal }) {
    const res = await this.postJson(
      '/api/follow-up',
      { patientText, language },
      { timeoutMs: 25000, signal }
    );

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Could not prepare follow-up questions.');
    }
    return json.data;
  },

  /**
   * The doctor's follow-up question, written in plain English and translated
   * into the patient's language so it can be shown and read aloud.
   * Resolves to { question, english, translation, source }.
   */
  async askQuestion({ question, language, patientText = '', signal }) {
    const res = await this.postJson(
      '/api/ask-question',
      { question, language, patientText },
      { timeoutMs: 25000, signal }
    );

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Could not translate that question.');
    }
    return json.data;
  },

  /**
   * Sends a recorded voice clip to the backend for speech-to-text.
   * Resolves to { text, model }; `text` is empty when nothing was said.
   */
  async transcribe({ audioBase64, mimeType, language = 'auto', signal }) {
    const res = await this.postJson(
      '/api/transcribe',
      { audioBase64, mimeType, language },
      { timeoutMs: 45000, signal }
    );

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Could not reach VoiceCare to write down the recording.');
    }

    return json.data;
  }
};
