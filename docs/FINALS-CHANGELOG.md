# VoiceCare Finals Changelog (`docs/FINALS-CHANGELOG.md`)

Every file created or modified during the Finals upgrade:

## Documentation & Config
- `docs/FINALS-AUDIT.md` *(new)* — Phase 1 full-repo audit across demo-day risks, UX friction, consistency, IndexedDB storage, security/privacy, and third-party model/integration facts.
- `docs/FINALS-CHANGELOG.md` *(new)* — This file-by-file changelog.
- `.env.example` & `backend/.env.example` — Added `TRUST_PROXY`, `GEMINI_API_KEYS`, `GEMINI_MODELS`, `GEMINI_MAX_CONCURRENCY`, `GEMINI_QUEUE_MAX`, `GEMINI_JOB_TIMEOUT_MS`, `GEMINI_TOTAL_BUDGET_MS`, `RATE_LIMIT_WINDOW_MS`, `API_RATE_LIMIT`, `VOICE_RATE_LIMIT`, `GLOBAL_RATE_LIMIT`, `BATCH_MAX_ITEMS`, `BATCH_MAX_TOTAL_CHARS`, `SPEECH_PROVIDER`, `WISPR_API_KEY`, and `DEMO_MODE`.
- `README.md` — Updated feature table, folder structure, test count (20 tests), concurrency/rate-limit hardening notes, and honest speech-provider adapter documentation.

## Backend
- `backend/package.json` — Removed misleading `"wispr-flow"` keyword.
- `backend/server.js` — Env-configurable `TRUST_PROXY`; `X-Client-Id` + IP rate-limit keying with global ceiling (`globalLimiter`, `apiLimiter`, `transcribeLimiter`); `429` JSON body with `Retry-After` and `retryable: true`; `X-Client-Id` added to CORS `allowedHeaders`; lightweight queue/key metrics exposed on `GET /api/health` and `GET /api/status`.
- `backend/services/geminiPool.js` *(new)* — `GeminiPool` implementing `GEMINI_API_KEYS` round-robin rotation, 429/401/403 per-key cooldown, bounded FIFO concurrency queue (`GEMINI_MAX_CONCURRENCY`, `GEMINI_QUEUE_MAX`), retryable 503 on queue full, and per-job timeouts (504).
- `backend/services/geminiService.js` — Integrated `geminiPool`, `GEMINI_MODELS` env chain, ~50 s total request budget, exponential backoff + jitter respecting `Retry-After`, `DEMO_MODE` support, and immediate audio buffer release.
- `backend/routes/summary.js` — Extracted shared `summarizeValidatedItem` helper and added `POST /api/summarize/batch` with `BATCH_MAX_ITEMS`, `BATCH_MAX_TOTAL_CHARS`, `Promise.allSettled` partial-failure isolation, and full safety validation per item.
- `backend/routes/transcribe.js` — Routed transcription through speech provider adapter (`gemini` default; `wisprflow` stub only when configured), returned `Retry-After` / `retryable` on 429/503/504, and cleared `req.body.audioBase64` in `finally`.
- `backend/services/providers/gemini.js` *(new)* — Default Gemini speech-to-text provider wrapper.
- `backend/services/providers/wisprflow.js` *(new)* — Unverified Wispr Flow adapter stub returning 501; disabled by default.

## Frontend
- `frontend/www/index.html` — Re-enabled pinch-zoom in viewport meta; added `#demo-mode-banner`, `#home-queue-strip`, `#input-queue-strip`, `#btn-queue-summary`, `#summary-readback-panel`, `#acc-demo-mode` toggle, and `<script src="js/queue.js"></script>`.
- `frontend/www/css/styles.css` — Bumped `.btn-sm` tap targets to `min-height: 42px`; added styles for `.queue-panel`, `.queue-chip`, `.demo-banner`, `.readback-panel`, `.record-card.is-traceable`, `.trace-drawer`, and `.trace-mark`.
- `frontend/www/js/i18n.js` — Added English, Hindi, and Kannada strings for the background consultation queue and status chips.
- `frontend/www/js/storage.js` — Migrated prescription attachments and visit photos to IndexedDB (`voicecare_media`) with automatic one-time `localStorage` migration and quota-error eventing.
- `frontend/www/js/supabase.js` — Removed dead Medicine Reminder cloud sync functions (`compactReminder`, `expandReminder`, `syncRemindersToCloud`, `loadCloudReminders`).
- `frontend/www/js/voice.js` — Fixed `ReferenceError` (`activeTargetId` -> `targetId`) in `startDeviceDictation()`.
- `frontend/www/js/api.js` — Generated & sent persistent `X-Client-Id` header; parsed `Retry-After` and exposed `status`, `retryable`, `retryAfterMs` on API errors; added `demoMode` and `followUpAnswers` forwarding in `generateSummary`.
- `frontend/www/js/queue.js` *(new)* — Persistent background consultation queue (IndexedDB `voicecare_queue`), bounded concurrency (2), exponential backoff + `Retry-After`, offline auto-flush on `online`, idempotent job deduplication, and pure state helpers exported for testing.
- `frontend/www/js/pdf.js` — Added `Patient confirmed` indicator in plain-text and jsPDF reports when `entry.patientConfirmed` is true.
- `frontend/www/js/app.js` — Wired IndexedDB media hydration, background queue strips & Edit-and-Confirm handoff, double-tap submit guard, `safeMediaDataUrl` XSS defense, Patient Read-Back Verification (Concern/Symptoms/Duration only), Source Traceability tap-to-highlight, Demo Mode toggle/banner + multilingual sample cycling, and dead reminder/firebase cleanup.

## Tests
- `backend/tests/concurrency-and-queue.test.js` *(new)* — Unit & integration tests for `GeminiPool`, key rotation & secret non-leakage, `X-Client-Id` + global rate limiting, `POST /api/summarize/batch`, safety invariants under concurrency, speech provider stub, and client queue pure helpers.
