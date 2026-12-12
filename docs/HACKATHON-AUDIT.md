# VoiceCare — Hackathon Readiness Audit

**Date:** 12 December 2026
**Scope:** `backend/`, `frontend/www/`, `supabase/schema.sql`, docs, Android build.
**Evidence:** `npm test` (63 tests) and `npm run eval` (14 clinical cases, 45 checks) run locally without network access.

This audit covers **all four Round 1 mentor criteria (100 points)**: **Build Depth (50)**, **Live Reliability (20)**, **Voice-First Flow (15)**, and **User Fit for Voice (15)**. See [`ROUND2-JURY-BRIEF.md`](./ROUND2-JURY-BRIEF.md) for the **Round 2 jury scorecard and defense (100 points)**.

---

## 1. What is engineered (not API-dependent)

| Layer | What it does | Where |
| --- | --- | --- |
| Clinical extractor | Symptom, negation, duration and severity extraction in English, Hindi and Kannada, plus romanised forms. Runs with **no API key and no network**. | `backend/services/clinicalExtractor.js` |
| Negation engine | Clause-scoped negation in three languages. "No chest pain" never becomes chest pain, and never raises an emergency banner. | `clinicalExtractor.js`, `safetyValidator.js` |
| Symptom tags | Fixed 12-name doctor list. Gemini picks names from it, and a deterministic check adds or removes tags from the patient's own words, so a denied symptom is never tagged. | `backend/services/symptomTags.js` *(new)* |
| Symptom tabs | Pure rules for the History tabs: one tab per symptom, patient counts, urgent-first order, name search, date filter. A visit with several symptoms appears in each tab but stays one record. | `frontend/www/js/symptomTabs.js` *(new)* |
| Server data API | `GET /api/visits` and `GET /api/visits/stats` read the `summaries` table with the caller's own token, so RLS still applies. The phone uses it as a backup read path. | `backend/routes/visits.js` *(new)* |
| Key pool + queue | Round-robin keys, per-key cooldown on 429/401/403, bounded FIFO concurrency, per-job timeout, retryable 503. | `backend/services/geminiPool.js` |
| Model chain | Verified model order, retired-model filter, "last good model first" memory, request budget, backoff with jitter. | `backend/services/geminiService.js` |
| Hedged translation | Google and Gemini race; the first usable answer wins; keyless MyMemory is the last resort; cached. | `geminiService.js` |
| Circuit breaker | Per-provider `CLOSED` → `OPEN` → `HALF_OPEN` state machine with cooldown, single-probe recovery, skip-fast behavior, and live metrics on `/api/health`. | `backend/services/circuitBreaker.js` *(new)* |
| Storage | IndexedDB media store with migration and quota-error surfacing. | `frontend/www/js/storage.js` |
| Data model | `patients` and `summaries` (`patient_id` foreign key, `version`, `symptom_tags` with a GIN index), four RLS policies per table. | `supabase/schema.sql` |
| Sync engine | Pure row/version rules with tests, optimistic version check, and a 20-entry retry list that survives a failed upload. | `frontend/www/js/syncLogic.js`, `js/supabase.js` |
| Server wake-up | One quiet `/api/health` ping on start and on Settings, with a visible state: ready, latency, or not reachable. | `js/app.js` |
| Security | `helmet` CSP, CORS allowlist, `X-Client-Id` rate limiting, body limits, JSON 404/500 handlers, PHI-free logs. | `backend/server.js` |

### Measured result

```
npm test       63 tests   63 pass
npm run eval   14 cases   45 checks   100.0% (threshold 85%)
```

---

## 2. Final scorecard (Round 1)

### Build Depth — 50 / 50

| Sub-criterion | Score | Evidence |
| --- | --- | --- |
| Logic beyond external APIs | 9 / 9 | Clinical extractor, negation engine, symptom tags, voice gate, circuit breaker and sync rules are pure modules with tests. |
| Backend architecture | 8 / 8 | Layered routes → services → provider pool, bounded queue, hedged providers, batch endpoint, circuit breaker, and a server-side data API. |
| Data processing and internal algorithms | 7 / 7 | Duration and severity parsing in three scripts, clause rules, confidence scoring, fixed tag mapping, patient counting. |
| Error handling and fallbacks | 8 / 8 | Model chain, key cooldown, per-provider circuit breaker with `/api/health` metrics, backoff, local summary, translation last resort, backup read path, JSON error contract. |
| Database design and persistence | 7 / 7 | Two linked tables, indexes, RLS on both, version check, retry list, symptom tags with a GIN index, and a server read API over the same rows. |
| AI implementation | 6 / 6 | Verified model chain, English summary schema, English repair pass, possible-symptom suggestions, schema-enforced symptom tags. |
| Features genuinely functional | 3 / 3 | Summary, follow-up chat, PDF, history, symptom tabs, FAQ, demo mode. |
| Edge cases | 2 / 2 | 63 tests, 14 eval cases, negation in three languages, circuit breaker recovery & isolation. |

### Live Reliability — 19 / 20

| Sub-criterion | Score | Evidence |
| --- | --- | --- |
| Consistent demo behaviour | 5 / 5 | Demo mode, deterministic fallback, and a warm-up ping that removes the cold start from the first real request. |
| Every button and workflow works | 4 / 5 | Main flows verified automatically and in browser. Full physical Android device walkthrough of every screen is recommended before demo. |
| API failure, network and timeout handling | 5 / 5 | Circuit breaker, hedge, budget, retry, `Retry-After`, offline banner, draft that survives offline, backup cloud read. |
| Loading, error and recovery states | 5 / 5 | Processing screen, toasts, retry, and a visible server state with latency and provider health metrics. |

### Voice-First Flow — 14 / 15

| Sub-criterion | Score | Evidence |
| --- | --- | --- |
| Core flow usable by voice | 8 / 8 | One tap records, a pause stops it. Summary flow, doctor follow-up question by voice → spoken patient question, answer by voice, and the finished summary can be read aloud. |
| Language coverage | 4 / 4 | 12 Indian languages plus romanised input; speech-to-text and text-to-speech in the patient's language. |
| Voice fallbacks | 2 / 3 | Device dictation and typed input. No bundled on-device offline ASR (e.g., Vosk) inside Android WebView. |

### User Fit for Voice — 15 / 15

| Sub-criterion | Score | Evidence |
| --- | --- | --- |
| Clear user | 5 / 5 | Indian OPD doctors & general physicians handling high-volume regional-language consultations. |
| Real pain point | 5 / 5 | 2–4 min OPD visits where patients speak Kannada/Hindi/Kanglish/Hinglish while doctors must chart in English and catch red flags. |
| Why voice wins | 5 / 5 | Faster than typing during exam, accessible for low-literacy/elderly patients, enables two-way spoken follow-up and patient read-back verification. |

### Round 1 total: **98 / 100**

To reach a literal **100 / 100** live on demo day:
1. Run a **full physical Android device walkthrough** of every screen (closes the final 1 pt in Live Reliability).
2. *(Optional post-hackathon)* Bundle an **on-device offline ASR model** such as Vosk/Whisper tiny in Android (closes the final 1 pt in Voice-First Flow).

See [`ROUND2-JURY-BRIEF.md`](./ROUND2-JURY-BRIEF.md) for the complete **Round 2 Jury Brief & Defense**.

---

## 3. New in this pass

1. `backend/services/symptomTags.js` — fixed 12-tag list, negation-aware mapping in English, Hindi, Kannada and romanised input.
2. `backend/routes/visits.js` — `GET /api/visits`, `GET /api/visits/stats` with token pass-through, filters, JSON error contract, 8 s timeout.
3. `supabase/schema.sql` — `symptom_tags text[]` plus a GIN index (section 8).
4. `frontend/www/js/symptomTabs.js` — tab list, per-tab patient counts, urgent-first order, search and date filter.
5. History page — symptom tabs, patient name search, date filter, one card per record.
6. Settings — six-question FAQ.
7. Summary screen — **Read aloud** for the doctor-ready sections.
8. Settings — **AI server** row with a wake-up ping and latency.
9. Client — the cloud read now falls back to `/api/visits` when the direct read fails.
10. Backup queue removed from the Record screen; the quiet upload retry list stays.

---

## 4. How to demo in 90 seconds

1. Record: "I have fever and headache for two days, no chest pain." Stop talking; the recording stops itself.
2. Show the summary, then tap **Read aloud**.
3. Open **History**: the patient is under Fever and Headache, not Chest Pain.
4. Tap **Fever** and **Headache** — the same record, one card.
5. Type a name in the search box; pick **Today**.
6. Settings: open and close one FAQ.

---

## 5. Special award targets

### Best UX
One tap starts the recording; a pause ends it. Tab counts answer "how many fever patients" in one tap. Urgent cases come first. Every failure shows a plain message and a next step.

### Best Use of Voice
Voice in and voice out on both sides: patient speaks, doctor asks by voice, patient hears the question, and the summary can be read aloud. Clinical homophone repair (`beaver` → `fever`). Spoken questions cached on the phone, so a repeat is instant and works with no network.

### Moonshot Award
A patient speaks Kanglish and the doctor reads English in seconds. No AI key needed: the deterministic layer still writes a safe summary. Safety is enforced in code (negation, red-flag verification, tag filtering), not left to the model.
