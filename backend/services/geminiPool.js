/**
 * VoiceCare Gemini Key Pool & Bounded Concurrency Queue
 *
 * - Supports GEMINI_API_KEYS (comma-separated) + GEMINI_API_KEY (backwards compatible)
 * - Round-robin key rotation with per-key timed cooldown on 429/401/403
 * - Never logs or exposes raw API keys (uses 1-based key index only)
 * - Bounded FIFO concurrency queue (no external dependencies)
 */

const PLACEHOLDER_RE = /^(your_gemini_api_key_here|REPLACE_.*)$/i;

function isUsableKey(key) {
  return Boolean(key) && !PLACEHOLDER_RE.test(key);
}

class GeminiPool {
  constructor() {
    this.cooldowns = new Map(); // keyIndex (0-based) -> untilTimestampMs
    this.rrCursor = 0;
    this.active = 0;
    this.queue = [];
  }

  getKeys() {
    const rawList = String(process.env.GEMINI_API_KEYS || '')
      .split(',')
      .map((k) => k.trim())
      .filter(isUsableKey);

    const single = String(process.env.GEMINI_API_KEY || '').trim();
    if (isUsableKey(single) && !rawList.includes(single)) {
      rawList.unshift(single);
    }
    return rawList;
  }

  hasConfiguredKeys() {
    return this.getKeys().length > 0;
  }

  /**
   * Picks the next available key round-robin, skipping keys in cooldown.
   * If all keys are in cooldown, returns the one whose cooldown expires soonest.
   * @returns {{ key: string, index: number, allInCooldown: boolean } | null}
   */
  acquireKey() {
    const keys = this.getKeys();
    if (!keys.length) return null;

    const now = Date.now();
    // Clean expired cooldowns
    for (const [idx, until] of this.cooldowns.entries()) {
      if (until <= now || idx >= keys.length) {
        this.cooldowns.delete(idx);
      }
    }

    for (let offset = 0; offset < keys.length; offset += 1) {
      const idx = (this.rrCursor + offset) % keys.length;
      const until = this.cooldowns.get(idx) || 0;
      if (until <= now) {
        this.rrCursor = (idx + 1) % keys.length;
        return { key: keys[idx], index: idx, allInCooldown: false };
      }
    }

    // All keys are cooling down: pick the one with earliest expiry
    let bestIdx = 0;
    let bestUntil = Infinity;
    for (let i = 0; i < keys.length; i += 1) {
      const until = this.cooldowns.get(i) || 0;
      if (until < bestUntil) {
        bestUntil = until;
        bestIdx = i;
      }
    }
    this.rrCursor = (bestIdx + 1) % keys.length;
    return { key: keys[bestIdx], index: bestIdx, allInCooldown: true };
  }

  markKeyCooldown(index, status, retryAfterMs = 0) {
    const now = Date.now();
    let durationMs = 60_000;
    if (status === 401 || status === 403) {
      durationMs = 5 * 60_000;
    } else if (retryAfterMs > 0) {
      durationMs = Math.min(Math.max(retryAfterMs, 1000), 5 * 60_000);
    }
    this.cooldowns.set(index, now + durationMs);
  }

  clearCooldowns() {
    this.cooldowns.clear();
    this.rrCursor = 0;
  }

  getMaxConcurrency() {
    const val = Number(process.env.GEMINI_MAX_CONCURRENCY);
    return Number.isFinite(val) && val >= 1 ? Math.floor(val) : 6;
  }

  getQueueMax() {
    const val = Number(process.env.GEMINI_QUEUE_MAX);
    return Number.isFinite(val) && val >= 0 ? Math.floor(val) : 30;
  }

  getJobTimeoutMs() {
    const val = Number(process.env.GEMINI_JOB_TIMEOUT_MS);
    return Number.isFinite(val) && val >= 1000 ? Math.floor(val) : 50_000;
  }

  /**
   * Runs `fn` through the bounded FIFO concurrency queue with a per-job timeout.
   * Rejects with statusCode=503, retryable=true when the queue is full.
   * @template T
   * @param {() => Promise<T>} fn
   * @param {{ timeoutMs?: number }} [options]
   * @returns {Promise<T>}
   */
  enqueue(fn, options = {}) {
    const maxConcurrency = this.getMaxConcurrency();
    const queueMax = this.getQueueMax();
    const timeoutMs = options.timeoutMs || this.getJobTimeoutMs();

    if (this.active >= maxConcurrency && this.queue.length >= queueMax) {
      const err = new Error('AI service queue is full. Please retry in a few seconds.');
      err.statusCode = 503;
      err.retryable = true;
      err.retryAfter = 5;
      return Promise.reject(err);
    }

    return new Promise((resolve, reject) => {
      this.queue.push({ fn, resolve, reject, timeoutMs, settled: false });
      this._drain();
    });
  }

  _drain() {
    const maxConcurrency = this.getMaxConcurrency();
    while (this.active < maxConcurrency && this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job || job.settled) continue;
      this.active += 1;

      let timer = null;
      const finish = (ok, value) => {
        if (job.settled) return;
        job.settled = true;
        if (timer) clearTimeout(timer);
        this.active = Math.max(0, this.active - 1);
        if (ok) job.resolve(value);
        else job.reject(value);
        this._drain();
      };

      timer = setTimeout(() => {
        const err = new Error('AI request timed out in queue.');
        err.statusCode = 504;
        err.retryable = true;
        err.retryAfter = 3;
        finish(false, err);
      }, job.timeoutMs);

      Promise.resolve()
        .then(() => job.fn())
        .then(
          (res) => finish(true, res),
          (err) => finish(false, err)
        );
    }
  }

  getMetrics() {
    const keys = this.getKeys();
    const now = Date.now();
    let keysInCooldown = 0;
    for (let i = 0; i < keys.length; i += 1) {
      if ((this.cooldowns.get(i) || 0) > now) {
        keysInCooldown += 1;
      }
    }
    return {
      queued: this.queue.length,
      active: this.active,
      maxConcurrency: this.getMaxConcurrency(),
      queueMax: this.getQueueMax(),
      keysConfigured: keys.length,
      keysInCooldown
    };
  }
}

const geminiPool = new GeminiPool();

module.exports = {
  GeminiPool,
  geminiPool
};
