/**
 * VoiceCare Background Consultation Queue
 *
 * Allows a doctor to submit a patient's complaint (text or recorded audio)
 * into a persistent background queue and immediately start the next patient.
 *
 * Pure state helpers are also exported for Node unit tests.
 */
(function (root) {
  const JOB_STATES = {
    QUEUED: 'queued',
    TRANSCRIBING: 'transcribing',
    SUMMARIZING: 'summarizing',
    READY: 'ready',
    NEEDS_REVIEW: 'needs-review',
    FAILED: 'failed'
  };

  const MAX_CONCURRENCY = 2;
  const MAX_AUTO_RETRIES = 3;
  const DB_NAME = 'voicecare_queue';
  const DB_VERSION = 1;
  const STORE_JOBS = 'jobs';

  function normalizeTextForDedupe(text) {
    return String(text || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  function createJob(input = {}) {
    const now = new Date().toISOString();
    const id =
      String(input.id || '').trim() ||
      `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    return {
      id,
      patientId: input.patientId || null,
      patientName: String(input.patientName || '').trim() || 'Patient',
      quickInfo: input.quickInfo || null,
      patientText: String(input.patientText || '').trim(),
      audioBase64: input.audioBase64 || '',
      audioMimeType: input.audioMimeType || '',
      language: String(input.language || 'en'),
      extraNotes: String(input.extraNotes || ''),
      followUpAnswers: Array.isArray(input.followUpAnswers) ? input.followUpAnswers : [],
      demoMode: Boolean(input.demoMode),
      state: JOB_STATES.QUEUED,
      attempts: 0,
      nextRetryAt: 0,
      error: '',
      retryable: false,
      resultEntry: null,
      hasUrgentFlags: false,
      urgentFlags: [],
      createdAt: input.createdAt || now,
      updatedAt: now
    };
  }

  function findDuplicateJob(jobs, candidate) {
    const list = Array.isArray(jobs) ? jobs : [];
    if (candidate?.id) {
      const byId = list.find((j) => j.id === candidate.id);
      if (byId) return byId;
    }
    const norm = normalizeTextForDedupe(candidate?.patientText);
    if (!norm) return null;
    return (
      list.find(
        (j) =>
          (j.state === JOB_STATES.QUEUED ||
            j.state === JOB_STATES.TRANSCRIBING ||
            j.state === JOB_STATES.SUMMARIZING) &&
          (j.patientId || null) === (candidate?.patientId || null) &&
          normalizeTextForDedupe(j.patientText) === norm
      ) || null
    );
  }

  function nextRetryDelayMs(attempts, retryAfterMs = 0) {
    if (retryAfterMs > 0) return Math.min(Math.max(retryAfterMs, 1000), 60_000);
    const exp = Math.min(2000 * Math.pow(2, Math.max(0, attempts - 1)), 20_000);
    return exp + Math.floor(Math.random() * 400);
  }

  function transitionJob(job, nextState, patch = {}) {
    return {
      ...job,
      ...patch,
      state: nextState,
      updatedAt: new Date().toISOString()
    };
  }

  /* ---------------------- IndexedDB Persistence ---------------------- */

  let dbPromise = null;
  function openDb() {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_JOBS)) {
            db.createObjectStore(STORE_JOBS, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function dbPutJob(job) {
    const db = await openDb();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_JOBS, 'readwrite');
        tx.objectStore(STORE_JOBS).put(job);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async function dbDeleteJob(id) {
    const db = await openDb();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_JOBS, 'readwrite');
        tx.objectStore(STORE_JOBS).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async function dbLoadAllJobs() {
    const db = await openDb();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_JOBS, 'readonly');
        const req = tx.objectStore(STORE_JOBS).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  /* ---------------------- Runtime Queue Manager ---------------------- */

  let jobs = [];
  let activeCount = 0;
  const abortControllers = new Map();
  const retryTimers = new Map();
  const listeners = new Set();
  let initialized = false;

  function emit() {
    const snapshot = getJobs();
    listeners.forEach((fn) => {
      try {
        fn(snapshot);
      } catch {
        // ignore subscriber errors
      }
    });
  }

  function getJobs() {
    return [...jobs].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function updateJob(id, nextState, patch = {}) {
    const idx = jobs.findIndex((j) => j.id === id);
    if (idx < 0) return null;
    const updated = transitionJob(jobs[idx], nextState, patch);
    jobs[idx] = updated;
    dbPutJob(updated);
    emit();
    return updated;
  }

  async function init() {
    if (initialized) return getJobs();
    initialized = true;
    const loaded = await dbLoadAllJobs();
    // Any job interrupted mid-flight by app restart goes back to queued
    jobs = loaded.map((j) => {
      if (j.state === JOB_STATES.TRANSCRIBING || j.state === JOB_STATES.SUMMARIZING) {
        const reset = transitionJob(j, JOB_STATES.QUEUED, { error: '' });
        dbPutJob(reset);
        return reset;
      }
      return j;
    });
    emit();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => processQueue());
    }
    processQueue();
    return getJobs();
  }

  function isOnline() {
    if (typeof navigator === 'undefined') return true;
    return navigator.onLine !== false;
  }

  async function runJob(job) {
    const controller = new AbortController();
    abortControllers.set(job.id, controller);

    try {
      let text = job.patientText;

      // Step 1: Transcribe audio if job was submitted with an un-transcribed clip
      if (!text && job.audioBase64) {
        updateJob(job.id, JOB_STATES.TRANSCRIBING, { error: '' });
        const tr = await root.VOICECARE_API.transcribe({
          audioBase64: job.audioBase64,
          mimeType: job.audioMimeType || 'audio/webm',
          language: job.language || 'auto',
          signal: controller.signal
        });
        text = String(tr?.text || '').trim();
        if (!text) {
          throw Object.assign(new Error('No speech was detected in the recording.'), {
            retryable: false
          });
        }
        // Only clear audio buffer after transcription succeeds
        updateJob(job.id, JOB_STATES.SUMMARIZING, {
          patientText: text,
          audioBase64: '',
          audioMimeType: ''
        });
      } else {
        updateJob(job.id, JOB_STATES.SUMMARIZING, { error: '' });
      }

      // Step 2: Summarize
      const result = await root.VOICECARE_API.generateSummary({
        patientText: text,
        language: job.language || 'en',
        extraNotes: job.extraNotes || '',
        followUpAnswers: job.followUpAnswers,
        demoMode: job.demoMode,
        signal: controller.signal
      });

      const now = new Date().toISOString();
      const entry = {
        id: `vc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        patientName: job.demoMode ? 'Demo sample' : job.patientName || '',
        patientText: text,
        patientId: job.demoMode ? null : job.patientId || null,
        isDemo: Boolean(job.demoMode),
        language: job.language || 'en',
        detectedLanguage: result.metadata?.detectedLanguage || job.language || 'en',
        languageLabel: result.metadata?.detectedLanguageLabel || 'English',
        summary: result.summary,
        englishSummary: result.englishSummary,
        urgentFlags: Array.isArray(result.urgentFlags) ? result.urgentFlags : [],
        possibleSymptoms: Array.isArray(result.possibleSymptoms) ? result.possibleSymptoms : [],
        missingInfo: Array.isArray(result.missingInfo) ? result.missingInfo : [],
        followUpAnswers: Array.isArray(job.followUpAnswers) ? job.followUpAnswers : [],
        quickInfo: job.demoMode ? null : job.quickInfo || {},
        metadata: result.metadata,
        // Safety gate: never auto-confirm or auto-share background jobs
        confirmed: false,
        synced: false,
        createdAt: now,
        updatedAt: now
      };

      const needsReview = entry.metadata?.englishIsGenerated === false;
      const finalState = needsReview ? JOB_STATES.NEEDS_REVIEW : JOB_STATES.READY;
      const urgentFlags = Array.isArray(entry.urgentFlags) ? entry.urgentFlags : [];

      updateJob(job.id, finalState, {
        resultEntry: entry,
        urgentFlags,
        hasUrgentFlags: urgentFlags.length > 0,
        error: '',
        retryable: false
      });

      if (!entry.isDemo && root.VOICECARE_STORAGE?.saveHistoryEntry) {
        root.VOICECARE_STORAGE.saveHistoryEntry(entry);
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      const current = jobs.find((j) => j.id === job.id);
      if (!current) return;

      const attempts = (current.attempts || 0) + 1;
      const retryable = Boolean(err?.retryable || !isOnline());
      if (retryable && attempts <= MAX_AUTO_RETRIES) {
        const delayMs = nextRetryDelayMs(attempts, err?.retryAfterMs || 0);
        updateJob(job.id, JOB_STATES.QUEUED, {
          attempts,
          nextRetryAt: Date.now() + delayMs,
          error: err?.message || 'Retrying…',
          retryable: true
        });
        const timer = setTimeout(() => {
          retryTimers.delete(job.id);
          processQueue();
        }, delayMs);
        retryTimers.set(job.id, timer);
      } else {
        updateJob(job.id, JOB_STATES.FAILED, {
          attempts,
          error: err?.message || 'Could not process consultation.',
          retryable
        });
      }
    } finally {
      abortControllers.delete(job.id);
      activeCount = Math.max(0, activeCount - 1);
      processQueue();
    }
  }

  function processQueue() {
    if (!isOnline()) return;
    const now = Date.now();
    while (activeCount < MAX_CONCURRENCY) {
      const next = jobs.find(
        (j) => j.state === JOB_STATES.QUEUED && (!j.nextRetryAt || j.nextRetryAt <= now)
      );
      if (!next) break;
      activeCount += 1;
      runJob(next);
    }
  }

  function enqueue(input) {
    const dup = findDuplicateJob(jobs, input);
    if (dup) return dup;
    const job = createJob(input);
    jobs.unshift(job);
    dbPutJob(job);
    emit();
    processQueue();
    return job;
  }

  function retry(jobId) {
    const job = jobs.find((j) => j.id === jobId);
    if (!job) return null;
    if (retryTimers.has(jobId)) {
      clearTimeout(retryTimers.get(jobId));
      retryTimers.delete(jobId);
    }
    const updated = updateJob(jobId, JOB_STATES.QUEUED, {
      attempts: 0,
      nextRetryAt: 0,
      error: ''
    });
    processQueue();
    return updated;
  }

  function cancel(jobId) {
    if (retryTimers.has(jobId)) {
      clearTimeout(retryTimers.get(jobId));
      retryTimers.delete(jobId);
    }
    const controller = abortControllers.get(jobId);
    if (controller) {
      controller.abort();
      abortControllers.delete(jobId);
    }
    jobs = jobs.filter((j) => j.id !== jobId);
    dbDeleteJob(jobId);
    emit();
  }

  const api = {
    JOB_STATES,
    MAX_CONCURRENCY,
    createJob,
    findDuplicateJob,
    nextRetryDelayMs,
    transitionJob,
    init,
    enqueue,
    retry,
    cancel,
    dismiss: cancel,
    getJobs,
    subscribe,
    processQueue
  };

  if (typeof window !== 'undefined') {
    window.VOICECARE_QUEUE = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
