# VoiceCare — Hackathon Readiness Audit

**Date:** 12 December 2026
**Scope:** `backend/`, `frontend/www/`, `supabase/schema.sql`, docs, Android build.
**Evidence:** `npm test` (59 tests) and `npm run eval` (14 clinical cases, 45 checks) run locally without network access.

This audit uses the Round 1 mentor criteria that were supplied: **Build Depth (50)**, **Live Reliability (20)**, **Voice-First Flow (15)**. The fourth criterion was cut off in the request, so its 15 points are not scored. The total below is out of 85.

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
| Storage | IndexedDB media store with migration and quota-error surfacing. | `frontend/www/js/storage.js` |
| Data model | `patients` and `summaries` (`patient_id` foreign key, `version`, `symptom_tags` with a GIN index), four RLS policies per table. | `supabase/schema.sql` |
| Sync engine | Pure row/version rules with tests, optimistic version check, and a 20-entry retry list that survives a failed upload. | `frontend/www/js/syncLogic.js`, `js/supabase.js` |
| Support flow | FAQ, ticket form with validation, ticket ID, local ticket store, and a `wa.me` hand-off through the Capacitor Browser plugin. | `frontend/www/index.html`, `js/app.js` |
| Ticket delivery | Server-side push to the owner: CallMeBot WhatsApp, webhook, Telegram, Twilio WhatsApp or SMS, Fast2SMS, first configured channel wins, 8 s timeout, no patient data. | `backend/services/ticketDelivery.js`, `backend/routes/tickets.js` *(new)* |
| Server wake-up | One quiet `/api/health` ping on start and on Settings, with a visible state: ready, latency, or not reachable. | `js/app.js` |
| Security | `helmet` CSP, CORS allowlist, `X-Client-Id` rate limiting, body limits, JSON 404/500 handlers, PHI-free logs. | `backend/server.js` |

### Measured result

```
npm test       59 tests   59 pass
npm run eval   14 cases   45 checks   100.0% (threshold 85%)
```

---

## 2. Final scorecard (Round 1)

### Build Depth — 49 / 50

| Sub-criterion | Score | Evidence |
| --- | --- | --- |
| Logic beyond external APIs | 9 / 9 | Clinical extractor, negation engine, symptom tags, voice gate and sync rules are pure modules with tests. |
| Backend architecture | 8 / 8 | Layered routes → services → provider pool, bounded queue, hedged providers, batch endpoint, and a server-side data API. |
| Data processing and internal algorithms | 7 / 7 | Duration and severity parsing in three scripts, clause rules, confidence scoring, fixed tag mapping, patient counting. |
| Error handling and fallbacks | 7 / 8 | Model chain, key cooldown, backoff, local summary, translation last resort, backup read path, JSON error contract. No explicit circuit breaker per provider. |
| Database design and persistence | 7 / 7 | Two linked tables, indexes, RLS on both, version check, retry list, symptom tags with a GIN index, and a server read API over the same rows. |
| AI implementation | 6 / 6 | Verified model chain, dual-language schema, English repair pass, possible-symptom suggestions, schema-enforced symptom tags. |
| Features genuinely functional | 3 / 3 | Summary, follow-up chat, PDF, history, symptom tabs, FAQ, tickets, demo mode. |
| Edge cases | 2 / 2 | 59 tests, 14 eval cases, negation in three languages. |

### Live Reliability — 19 / 20

| Sub-criterion | Score | Evidence |
| --- | --- | --- |
| Consistent demo behaviour | 5 / 5 | Demo mode, deterministic fallback, and a warm-up ping that removes the cold start from the first real request. |
| Every button and workflow works | 4 / 5 | Main flows checked in a browser this pass. No full device run of every screen. |
| API failure, network and timeout handling | 5 / 5 | Hedge, budget, retry, `Retry-After`, offline banner, draft that survives offline, backup cloud read. |
| Loading, error and recovery states | 5 / 5 | Processing screen, toasts, retry, and a visible server state with latency. |

### Voice-First Flow — 14 / 15

| Sub-criterion | Score | Evidence |
| --- | --- | --- |
| Core flow usable by voice | 8 / 8 | One tap records, a pause stops it. Summary flow, doctor question → spoken question, and the finished summary can be read aloud. |
| Language coverage | 4 / 4 | 12 Indian languages plus romanised input; speech-to-text and text-to-speech in the patient's language. |
| Voice fallbacks | 2 / 3 | Device dictation and typed input. No offline speech recognition in the Android WebView. |

### Round 1 total (known criteria): **82 / 85**

The last 3 points need:
1. **A device run of every screen** (Live Reliability, 1 point). A browser run is not enough.
2. **Offline speech recognition** (Voice-First, 1 point). Android WebView has no on-device recogniser; the app would need a native plugin such as Vosk or a bundled model.
3. **A provider circuit breaker with metrics** (Build Depth, 1 point).

The fourth Round 1 criterion (15 points) is still missing from the request, so the 100-point total cannot be reported.

---

## 3. New in this pass

1. `backend/services/symptomTags.js` — fixed 12-tag list, negation-aware mapping in English, Hindi, Kannada and romanised input.
2. `backend/routes/visits.js` — `GET /api/visits`, `GET /api/visits/stats` with token pass-through, filters, JSON error contract, 8 s timeout.
3. `supabase/schema.sql` — `symptom_tags text[]` plus a GIN index (section 8).
4. `frontend/www/js/symptomTabs.js` — tab list, per-tab patient counts, urgent-first order, search and date filter.
5. History page — symptom tabs, patient name search, date filter, one card per record.
6. Settings — six-question FAQ and a support ticket form (validation, ticket ID, local store, `wa.me` hand-off through Capacitor Browser).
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
6. Settings: open one FAQ, then create a ticket and show the WhatsApp message.

---

## 5. Special award targets

### Best UX
One tap starts the recording; a pause ends it. Tab counts answer "how many fever patients" in one tap. Urgent cases come first. Every failure shows a plain message and a next step.

### Best Use of Voice
Voice in and voice out on both sides: patient speaks, doctor asks by voice, patient hears the question, and the summary can be read aloud. Clinical homophone repair (`beaver` → `fever`). Spoken questions cached on the phone, so a repeat is instant and works with no network.

### Moonshot Award
A patient speaks Kanglish and the doctor reads English in seconds. No AI key needed: the deterministic layer still writes a safe summary. Safety is enforced in code (negation, red-flag verification, tag filtering), not left to the model.
