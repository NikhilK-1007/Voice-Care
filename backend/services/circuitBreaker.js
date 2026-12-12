/**
 * VoiceCare Per-Provider Circuit Breaker
 *
 * Tracks external AI and translation providers (gemini, google_translate,
 * mymemory) independently with a CLOSED -> OPEN -> HALF_OPEN state machine.
 * When a provider fails repeatedly, requests skip it in <1 ms instead of
 * waiting out timeouts, then send a single probe after the cooldown window.
 *
 * Exposes PHI-free, secret-free metrics for /api/health.
 */

const DEFAULT_FAILURE_THRESHOLD = 3;
const DEFAULT_COOLDOWN_MS = 30_000;

class CircuitBreakerRegistry {
  constructor(options = {}) {
    this.failureThreshold =
      Number.isFinite(options.failureThreshold) && options.failureThreshold >= 1
        ? Math.floor(options.failureThreshold)
        : Number(process.env.CB_FAILURE_THRESHOLD) || DEFAULT_FAILURE_THRESHOLD;
    this.cooldownMs =
      Number.isFinite(options.cooldownMs) && options.cooldownMs >= 100
        ? Math.floor(options.cooldownMs)
        : Number(process.env.CB_COOLDOWN_MS) || DEFAULT_COOLDOWN_MS;
    this.now = typeof options.now === 'function' ? options.now : () => Date.now();
    this.breakers = new Map();
  }

  _get(name) {
    const key = String(name || 'unknown');
    if (!this.breakers.has(key)) {
      this.breakers.set(key, {
        name: key,
        state: 'CLOSED',
        consecutiveFailures: 0,
        successes: 0,
        failures: 0,
        trips: 0,
        skipped: 0,
        halfOpenInFlight: false,
        openedAt: 0,
        lastFailureAt: null,
        lastSuccessAt: null,
        lastStateChangeAt: null
      });
    }
    return this.breakers.get(key);
  }

  _setState(entry, nextState, nowMs) {
    if (entry.state === nextState) return;
    entry.state = nextState;
    entry.lastStateChangeAt = new Date(nowMs).toISOString();
    if (nextState === 'OPEN') {
      entry.openedAt = nowMs;
      entry.halfOpenInFlight = false;
      entry.trips += 1;
    } else if (nextState === 'CLOSED') {
      entry.openedAt = 0;
      entry.consecutiveFailures = 0;
      entry.halfOpenInFlight = false;
    }
  }

  /**
   * Returns true if a call to `name` should be attempted right now.
   * When OPEN and cooldown has elapsed, moves to HALF_OPEN for one probe.
   * @param {string} name
   * @returns {boolean}
   */
  canRequest(name) {
    const entry = this._get(name);
    const nowMs = this.now();

    if (entry.state === 'CLOSED') return true;

    if (entry.state === 'OPEN') {
      if (nowMs - entry.openedAt >= this.cooldownMs) {
        this._setState(entry, 'HALF_OPEN', nowMs);
        entry.halfOpenInFlight = true;
        return true;
      }
      entry.skipped += 1;
      return false;
    }

    // HALF_OPEN: allow only one concurrent probe request
    if (entry.halfOpenInFlight) {
      entry.skipped += 1;
      return false;
    }
    entry.halfOpenInFlight = true;
    return true;
  }

  /**
   * Records a successful response from `name` and closes any open breaker.
   * @param {string} name
   */
  recordSuccess(name) {
    const entry = this._get(name);
    const nowMs = this.now();
    entry.successes += 1;
    entry.consecutiveFailures = 0;
    entry.lastSuccessAt = new Date(nowMs).toISOString();
    entry.halfOpenInFlight = false;
    if (entry.state !== 'CLOSED') {
      this._setState(entry, 'CLOSED', nowMs);
    }
  }

  /**
   * Records a provider failure; trips CLOSED -> OPEN after threshold,
   * or re-opens immediately if a HALF_OPEN probe fails.
   * @param {string} name
   */
  recordFailure(name) {
    const entry = this._get(name);
    const nowMs = this.now();
    entry.failures += 1;
    entry.consecutiveFailures += 1;
    entry.lastFailureAt = new Date(nowMs).toISOString();
    entry.halfOpenInFlight = false;

    if (entry.state === 'HALF_OPEN') {
      this._setState(entry, 'OPEN', nowMs);
      return;
    }
    if (entry.state === 'CLOSED' && entry.consecutiveFailures >= this.failureThreshold) {
      this._setState(entry, 'OPEN', nowMs);
    }
  }

  /**
   * Runs `fn` guarded by the circuit breaker for `name`.
   * Resolves to `null` immediately when the circuit is OPEN.
   * @template T
   * @param {string} name
   * @param {() => Promise<T>} fn
   * @param {(result: T) => boolean} [isSuccess]
   * @returns {Promise<T | null>}
   */
  async execute(name, fn, isSuccess = (val) => val !== null && val !== undefined) {
    if (!this.canRequest(name)) return null;
    try {
      const result = await fn();
      if (isSuccess(result)) {
        this.recordSuccess(name);
      } else {
        this.recordFailure(name);
      }
      return result;
    } catch (err) {
      this.recordFailure(name);
      throw err;
    }
  }

  getSnapshot() {
    const nowMs = this.now();
    const out = {};
    for (const [key, entry] of this.breakers.entries()) {
      const remainingCooldownMs =
        entry.state === 'OPEN'
          ? Math.max(0, this.cooldownMs - (nowMs - entry.openedAt))
          : 0;
      out[key] = {
        state: entry.state,
        consecutiveFailures: entry.consecutiveFailures,
        successes: entry.successes,
        failures: entry.failures,
        trips: entry.trips,
        skipped: entry.skipped,
        remainingCooldownMs,
        lastFailureAt: entry.lastFailureAt,
        lastSuccessAt: entry.lastSuccessAt,
        lastStateChangeAt: entry.lastStateChangeAt
      };
    }
    return out;
  }

  reset(name) {
    if (name) {
      this.breakers.delete(String(name));
    } else {
      this.breakers.clear();
    }
  }
}

const providerBreakers = new CircuitBreakerRegistry();

module.exports = {
  CircuitBreakerRegistry,
  providerBreakers
};
