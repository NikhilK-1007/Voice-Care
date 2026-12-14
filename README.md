<div align="center">
  <img src="frontend/www/assets/logo.png" alt="BharatCare Logo" width="96" height="96" />
  <h1>🩺 BharatCare (VoiceCare)</h1>
  <p><strong>Voice-First Clinical Intake &amp; Multilingual Triage Assistant for Indian Clinics</strong></p>
  <p><em>"Record the complaint in any language. Get a doctor-ready English summary, red-flag checks, and a traceable record."</em></p>

  ![Platform](https://img.shields.io/badge/Platform-Android%20(Capacitor)%20%7C%20Web-0F766E)
  ![Backend](https://img.shields.io/badge/Backend-Node.js%20%2B%20Express-14B8A6)
  ![AI](https://img.shields.io/badge/AI-Google%20Gemini-0D9488)
  ![Auth & DB](https://img.shields.io/badge/Auth%20%26%20DB-Supabase%20PostgreSQL-0F766E)
  ![Security](https://img.shields.io/badge/Security-DPDP--Ready%20%7C%20RLS%20%7C%20Helmet-0D5C50)

  <br /><br />
  <a href="https://github.com/NikhilK-1007/Voice-Care/releases">
    <img src="https://img.shields.io/badge/Download-Android%20APK%20(Releases)-0D5C50?style=for-the-badge&logo=android&logoColor=white" alt="Download Android APK" />
  </a>
</div>

---

## ✨ Executive Summary & Why Voice Wins

In busy Indian OPDs, consultations begin in Kannada, Hindi, Tamil, Telugu, or code-mixed speech (Hinglish/Kanglish/Tanglish) while doctors document in English under heavy time pressure.

**BharatCare (repo: `Voice-Care`) is a voice-first clinical intake assistant built for clinicians—not a consumer diagnosis bot.** The doctor records the patient's complaint once; BharatCare returns a structured **English 8-section summary**, a deterministic **triage tier** (`urgent` / `soon` / `routine`), **allergy-conflict flags**, and **AI-suggested symptoms to confirm** in a strictly separated panel.

| Metric / Pillar | Commitment |
| --- | --- |
| **Target User** | Solo clinicians, rural/PHC doctors, OPD assistants, and multilingual hospitals in India |
| **Why Voice Wins** | Patients speak faster and more naturally in their mother tongue than anyone can type; doctors stay eyes-on-patient instead of translating and transcribing manually |
| **Clinical Boundary** | Never diagnoses, never prescribes, never mixes AI suggestions into patient words, surfaces **108 / 112** for urgent red flags |
| **Zero-Key Resilience** | Runs without API keys via deterministic `clinicalExtractor.js`, offline FAQ chatbot, and device-side TTS/PDF export |

---

## 🧭 Architecture Overview

```mermaid
flowchart LR
    A["📱 Android App (Capacitor) / Web<br/>HTML · CSS · JS · MediaRecorder"] -->|"HTTPS Audio / Text"| B["⚙️ Express Backend (Render)<br/>Helmet · Rate Limit · Circuit Breaker · PII Redactor"]
    B -->|"REST API (Server Key Pool)"| C["🧠 Google Gemini AI<br/>Transcribe · 8-Section JSON · Follow-up"]
    B -->|"Fallback (No AI Key)"| G["🧩 Deterministic Clinical Extractor<br/>Negation · Duration · Severity · Triage"]
    A -->|"Email / Google OAuth + RLS"| D["🗄️ Supabase PostgreSQL<br/>Summaries · Chatbot · Audit"]
    A -->|"Offline"| E["📄 jsPDF + Native Share<br/>Doctor-Ready PDF"]
    A -->|"On device"| F["🗂️ IndexedDB + localStorage +<br/>AES-GCM 256-bit Vault"]
```

---

## 🚀 Key Features

| Category | What VoiceCare Delivers |
| --- | --- |
| 👩‍⚕️ **Built for doctors** | Intake, summary, patient records and PDFs are all written and laid out for the clinician, not the patient. |
| 🎙️ **In-App Voice Input & Speech Adapter** | Built-in `MediaRecorder` (`32 kbps` mono Opus, up to 60s) posts to `/api/transcribe` over HTTPS behind a clean speech provider interface (`providers/gemini.js` default; `providers/wisprflow.js` stub disabled unless `SPEECH_PROVIDER=wisprflow` + `WISPR_API_KEY` are set), preserving regional scripts and clearing audio buffers immediately. |
| 🗣️ **Patient Read-Back Verification** | Translates only the patient's stated Concern, Symptoms, and Duration (never AI suggestions) into their language with TTS playback and a **Patient confirmed** indicator in the UI and PDF. |
| 🔍 **Source Traceability** | Tap any summary section card to highlight the exact patient words it came from. |
| 🧪 **Demo Mode & Offline Resilience** | Explicit **Demo Mode** toggle (Settings + `DEMO_MODE=true` env flag + visible top banner) with Hindi, Kannada, Hinglish, and English sample cases. |
| 🌐 **Any Language → English Summary** | UI in **English, हिन्दी, ಕನ್ನಡ** + automatic detection of any Indian language or transliteration. Exactly one English summary is shown, stored for display and printed — never a second-language version. |
| 📋 **8-Section Clinical Summary** | *Main Concern, Symptoms, Duration, Severity, Medical History, Current Medications, Observations, Questions to Ask*. |
| 🔎 **Possible Symptoms (AI)** | Up to 6 common companion symptoms for the complaint (e.g. fever → chills, body ache, tiredness) shown in a separate amber panel, labelled as AI suggestions to confirm with the patient — also printed as their own PDF block. |
| 🛡️ **Strict Healthcare Safety** | Never diagnoses or prescribes. Unmentioned fields stay `"Not mentioned by patient"`. Red-flag words the patient actually said surface clickable **108 / 112** helplines. |
| 🧬 **Symptom Tabs in History** | One tab per symptom from a fixed 12-name list, each with a patient count. A patient with several symptoms appears in each tab but stays one record. Urgent cases come first, then the newest. Name search and a date filter sit above the list. |
| 📰 **Settings: FAQ** | Six expandable answers about recording, languages, editing, sharing, privacy and offline use. |
| 🗄️ **Server Visits API** | `GET /api/visits` and `/api/visits/stats` read the cloud rows with the caller’s own token (RLS still applies). The app uses it as a backup when the direct read fails; a doctor dashboard can use it too. |
| 🔊 **Read Aloud Summary** | The doctor-ready sections can be spoken by the phone, and spoken questions are cached so a repeat is instant and works offline with no network. |
| 🗂️ **Patient Records & Symptoms History** | Add patients one at a time; shows a tappable **`History & symptoms`** summary directly on each patient card. Switch the **active patient**, edit or cleanly delete records (without cloud revival), and attach the active patient to real summaries and PDFs. |
| 🧪 **Isolated Demo Sample Mode** | Tapping **Sample** loads a demo complaint without tying it to any patient record, saving to History/Doctor view, or triggering cloud sync. |
| 📎 **Prescription Intake** | Attach prescriptions from **Photos**, **Camera** or **Document** (PDF/image), WhatsApp-style. Images are shrunk to 900 px; up to 6 files per patient, stored on the phone only. |
| ✏️ **Edit & Confirm Gate** | The doctor reviews and edits every English section and confirms accuracy before sharing. |
| 📄 **Offline PDF & Sharing** | Client-side `jsPDF` (`v4.2+`) report, Android native Share sheet (`@capacitor/share`), and one-tap clipboard copy. |
| 🕒 **Doctor View, Count & Review Queue** | Groups visits by patient with a cumulative **patient count**, per-patient **visit count** (`N visits`) listing each visit's problem, and one-tap **Mark reviewed** that keeps the consultation card while auto-removing finished patient data from **Patients**. |
| 🔐 **Guest Mode + Cloud Auth** | Zero-setup Guest Mode, or Supabase Email/Password + Google OAuth with password recovery and cross-device sync of summaries and the active patient card. Patient records and prescriptions stay device-local. |
| ♿ **Accessibility & UX** | Warm cream & forest-teal editorial design, 3-way *Text Size*, *High Contrast*, *Calm Display*, and native Android back-button exit from Home. |
| 📴 **Offline-safe** | Offline banner, draft protection for the recorded complaint, and local records usable without a connection. |

> **Removed by design:** the QR code and read-only doctor web page (`/api/share`, `/s/:token`), the medicine reminder feature, and dual-language summaries.

---

## 📲 Doctor Workflow

1. **Welcome & Mode** — Start in **Guest Mode** or sign in with **Email / Google**.
2. **Patients (Step 1)** — Tap **New consultation** or **Record**; if no active patient exists yet, VoiceCare guides you straight to **New patient** first (name, age, gender, blood group, allergies, emergency contact, and prescription photos/PDF) and then routes automatically to recording once saved.
3. **Record / Demo Sample (Step 2)** — Dictate or type the patient's complaint in their regional language (or tap **Sample** for an isolated demo preview that does not modify any patient record).
4. **AI Summary (Step 3)** — VoiceCare generates one doctor-ready English 8-section summary plus possible symptoms to ask about. The complaint can be dictated or typed in any regional language; the summary the doctor reads is always English.
5. **Follow-up chat (optional, from the summary screen)** — Tap **Ask follow-up questions** on the summary. Type your own question in English and tap **Show question to patient**; the patient sees it in their own language in a chat bubble with **Tap to hear**, which reads it aloud on the phone. Add the patient's answer in their language and VoiceCare shows you the English meaning. **End conversation** rewrites the same visit as the final report from the complaint plus every answer, so nothing is duplicated in History.
6. **Edit, Confirm & Share** — Correct any section, confirm, and export via PDF or Share sheet.
7. **Doctor View Queue** — Track cumulative patient count and consultations in one place; tap **Mark reviewed** when finished to keep the summary on record in Doctor view while auto-removing the patient's record from **Patients**.

---

## 🆕 Recent Updates

- **Final Release `v1.0.8` (Help & FAQs Offline Chatbot):** Full real VoiceCare app (`frontend/www/` + `redesign-v2.css`) with Auth/Sign-in/Sign-out, Admin Privacy & Security Center, real Gemini AI summaries, mother-tongue recording/translation, Supabase cloud sync, PDF export, and Emergent's full-screen offline **Help & FAQs** chatbot (`faqChat.js`, `faqChat.css`) integrated into Settings — 8 clickable first-time-user questions, Hinglish/typo keyword matching, medical refusal & **Call 108 / 112** emergency buttons, Copy, New Chat, `localStorage` persistence, and Android back-button support (zero API keys required).
- **Final v1.0.8 build (app name: BharatCare):** Dark mode for every screen, patient age and phone checks, a confirmation before deleting a saved summary, plain wording when the server cannot be reached, real `404` answers for missing files, a local-only opening for the Admin Privacy Center, and `npm run check:bundle` so the Android bundle cannot ship old code.
- **Privacy & Security Center (Live Demoable):** New **Settings → Privacy & Security Center** with 5 live tabs: **PII Redaction** (Verhoeff-checked Aadhaar, phone, name, email, age, address tokenized before reaching Gemini), **Prompt-Injection Attack Test** (proves `108 / 112` red flags still fire), **AES-GCM 256-bit Encrypted Vault + Panic Wipe** (Web Crypto key destruction), **DPDP Consent & SHA-256 Hash-Chained Audit Log** (with **Verify Chain**, **Right to Erasure**, and Doctor/Assistant **RBAC** toggle), and **Outbreak Signals / FHIR R4** (`k`-anonymous + Laplace DP noise clusters and ABDM-ready DocumentBundle export).
- **Server-Side Admin Role Gate:** `backend/middleware/requireAdmin.js` protects `/api/admin/me`, `/api/privacy/audit/verify`, and `/api/privacy/outbreak` using an immutable Supabase User UID allowlist (`ADMIN_USER_IDS`) verified against Supabase Auth.
- **Deterministic Triage & Allergy Conflict Flags:** `backend/services/triageEngine.js` assigns negation-aware `urgent / soon / routine` tiers and cross-checks recorded allergies against mentioned medicines as non-prescriptive doctor flags.
- **Per-Provider Circuit Breaker:** `backend/services/circuitBreaker.js` guards `gemini`, `google_translate`, and `mymemory` with a `CLOSED → OPEN → HALF_OPEN` state machine, `<1 ms` skip-fast fallback, and live metrics surfaced on `/api/health`.
- **UI Redesign v2 & Contextual New-User Tips:** Warm goldish-white & forest green theme (`frontend/www/css/redesign-v2.css`), `Manrope` typography, centered liquid-glass floating bottom dock, pulsing `118px` voice button, segmented History date pill bar (`All · Today · 7 days · 30 days`), and non-blocking contextual coach-mark tips (`frontend/www/js/tutorial.js`) strictly guarded so existing users never see them.
- **Security Hardening & CI:** Set `android:allowBackup="false"`, disabled keyless MyMemory in production by default, added `.github/workflows/security.yml` (gitleaks, `npm audit`, tests, clinical eval).
- **Faster AI Responses:** Translation providers now hedge instead of waiting out one another's timeouts, so a slow or blocked provider costs about a second instead of its full limit. A Latin-script complaint no longer comes back in Hindi and no longer triggers a second English repair call, and the app stopped re-sending a translation the server had already exhausted: a local summary dropped from ~11 s to ~2–6 s and chat translations answer in under a second once a provider is warm.
- **Romanized Answers Reach the Doctor in English:** An answer typed in Kanglish, Hinglish, Tanglish or similar ("nange mooru dinagalinda jwara ide") is translated for the doctor, not echoed back. Native-script answers keep their existing path.
- **Dock Navigation:** The bottom bar is a rounded, translucent dock that floats above the page, with the active destination in a teal pill.
- **Summary → Follow-up → Final Report:** The doctor can generate the summary first and then tap **Ask follow-up questions** on it. Each answer is added to that same visit, and **End conversation** rewrites the report from the complaint plus every answer instead of saving a second entry.
- **Chat-style Follow-up with Read-Aloud:** The follow-up screen is now a chat. The doctor types in English; the patient sees the same question in their own language with **Tap to hear** (device text-to-speech), and answers in their language while the doctor reads the English meaning. The prebuilt suggestion list is gone.
- **English Complaint on the Doctor Screen:** `/api/translate` translates the patient's complaint into English with the patient's original words kept beneath it. It also translates in the other direction (doctor question → patient language). Gemini and Google's keyless endpoint are tried as a hedged pair (Gemini first for romanized text, Google first for native script), with MyMemory as the last resort, so the chat keeps working when one provider is unreachable.
- **Better Summaries Without the AI:** When Gemini is unavailable, the complaint is translated to English first and the local extractor runs on that, so **End conversation** no longer returns "described in native language". Spelled-out durations ("three days") are read correctly too.
- **Guided Intake Order & Button Reliability:** Fixed **New consultation**, **Record**, and **Continue** navigation when an active patient already exists, while still enforcing **Patient Details → Voice Input → Summary** when no active patient is selected.
- **Regional Script Preservation:** `/api/transcribe` keeps spoken input in the selected regional language script rather than converting non-Hindi regional audio into Hindi, while still producing English summaries downstream.
- **Doctor View Count & Auto-Cleanup on Review:** Added a live cumulative patient/visits/reviewed banner in **Doctor view**; grouped returning-patient consultations onto one card showing an incrementing **number of visits** badge and each visit's problem (`Visit 1`, `Visit 2`, …). Re-entering a returning patient merges old details/allergies/prescriptions instead of creating a duplicate patient or inflating patient count, while **Mark reviewed** preserves consultations in Doctor view and removes active records from **Patients**.
- **Isolated Demo Sample Mode:** Clicking **Sample** runs in Demo mode (`patientId: null`) so sample runs never pollute real patient cards, History, Doctor view, or cloud sync.
- **Patient Cards & Clean Deletes:** Added **`History & symptoms`** summaries onto patient cards and ensured deleted patient records never come back via History clicks or cloud sync.
- **Unified Branding & APK Naming:** Standardized the heart-and-soundwaves VoiceCare icon across the splash screen, favicon, and Android launcher icons, removed the Gemini model footer text, and configured Gradle to output `VoiceCare.apk`.

---

## 🛡️ Error Handling & Fallback Matrix

Designed to hold up during live, off-script consultations, poor clinic networks, and API outages:

| Failure Scenario | What Happens Automatically | User Experience |
| --- | --- | --- |
| **Gemini key missing / revoked / quota 429** | `geminiPool.js` rotates keys with cooldown; `circuitBreaker.js` opens and skips failing provider in `<1 ms` | Falls back to `clinicalExtractor.js` (translated English or local rules) so the doctor still gets a structured summary |
| **Gemini geo-blocked (HTTP 403) / 503 high demand** | Model chain retries fallbacks; `/api/health` exposes `lastGeminiFailure` diagnostics | Plain-language status message; app never crashes or hangs indefinitely |
| **Slow or dropped translation provider** | Hedged pair (Gemini + Google Translate endpoint; MyMemory disabled in prod unless enabled) | Returns original patient words with `translated: false` instead of inventing a translation |
| **No internet / clinic Wi-Fi drops** | Offline banner, draft complaint preservation, local records in IndexedDB/`localStorage`, offline `jsPDF`, offline `faqChat.js` | Core patient review, PDF export, and FAQ help continue without network |
| **Audio recording failure / mic denied** | Error caught cleanly; falls back to device dictation / manual text entry | Clear prompt to switch to typing or grant microphone permission |
| **Malformed / oversized payload** | Strict JSON body-size limits, age/phone checks, `safetyValidator.js` schema enforcement | Predictable `4xx` response with no stack-trace leakage |
| **Cloud read fails on `/api/visits`** | Caller-token-scoped fallback endpoint with RLS intact | Seamless read recovery or explicit error state |
| **AI prompt injection / adversarial input** | PII tokenized pre-LLM via `piiRedactor.js`; deterministic `108 / 112` red-flag check runs independent of LLM | Red flags still trigger; AI output cannot inject diagnoses or override safety guardrails |

---

## 📁 Project Folder Structure

```text
Voice-Care/
├── backend/
│   ├── package.json                    # Express, CORS, Helmet, dotenv, express-rate-limit
│   ├── .env.example                    # Environment variable template (copy to .env)
│   ├── server.js                       # Express server, middleware & static frontend hosting
│   ├── middleware/
│   │   └── requireAdmin.js             # Supabase Auth + ADMIN_USER_IDS allowlist gate
│   ├── routes/
│   │   ├── summary.js                  # POST /api/summarize, /api/regenerate & /api/summarize/batch
│   │   ├── followup.js                 # POST /api/follow-up & /api/consultation/questions
│   │   ├── translate.js                # POST /api/translate (complaint / Q&A)
│   │   ├── transcribe.js               # POST /api/transcribe (audio -> text via provider adapter)
│   │   ├── visits.js                   # GET /api/visits & /api/visits/stats (caller token + RLS)
│   │   ├── chat.js                     # Assistant / chatbot API route
│   │   └── privacy.js                  # Privacy & Security Center endpoints (audit, outbreak, FHIR)
│   ├── services/
│   │   ├── geminiPool.js               # Key rotation, 429 cooldown & bounded FIFO concurrency queue
│   │   ├── geminiService.js            # Gemini model chain, English pass, suggestions, fallback
│   │   ├── circuitBreaker.js           # CLOSED -> OPEN -> HALF_OPEN per-provider state machine
│   │   ├── clientAddress.js            # Client IP resolution helper
│   │   ├── clinicalExtractor.js        # Rule-based symptom, negation, duration & severity extractor
│   │   ├── triageEngine.js             # Deterministic negation-aware urgent/soon/routine & allergy flags
│   │   ├── symptomTags.js              # Fixed 12-symptom list, negation-aware tag mapping (EN/HI/KN)
│   │   ├── safetyValidator.js          # Schema enforcement, script detection, 108/112 checks
│   │   ├── piiRedactor.js              # Verhoeff Aadhaar, phone, name, email, age, address tokenization
│   │   ├── privacyEngine.js            # DPDP consent, SHA-256 hash-chained audit log, k-anon/DP noise
│   │   ├── fhirExporter.js             # ABDM-ready FHIR R4 DocumentBundle exporter
│   │   └── providers/
│   │       ├── gemini.js               # Default Gemini speech-to-text provider
│   │       └── wisprflow.js            # Unverified Wispr Flow adapter stub (disabled by default)
│   └── tests/                          # Unit, safety, concurrency, red-team & admin auth tests
│       ├── admin-auth.test.js
│       ├── api.test.js
│       ├── chat.test.js / chat-http.test.js
│       ├── circuit-breaker.test.js
│       ├── clinical-extractor.test.js
│       ├── concurrency-and-queue.test.js
│       ├── json-body-limit.test.js
│       ├── privacy-security-redteam.test.js
│       ├── symptom-tabs.test.js / symptom-tags.test.js
│       ├── sync-logic.test.js
│       ├── visits-api.test.js
│       └── voice-gate.test.js
├── frontend/
│   ├── package.json                    # Capacitor 6 Android + plugins + jsPDF
│   ├── capacitor.config.json           # Capacitor config (appId: in.voicecare.app)
│   ├── scripts/
│   │   ├── build-app-www.js            # Copies full real www/ app into www-app/ (excludes www/new/)
│   │   ├── check-bundle.js             # Prevents shipping stale bundle into APK
│   │   └── copy-vendor.js              # Copies jsPDF to www/vendor/ for offline PDFs
│   ├── android/                        # Native Capacitor Android project (allowBackup="false")
│   └── www/
│       ├── index.html                  # Mobile screens: home, intake, patients, history, doctor view…
│       ├── assets/                     # App launcher logo & splash mark
│       ├── css/                        # styles.css, redesign-v2.css, faqChat.css
│       └── js/                         # api, app, autocorrect, config, faqChat, i18n, pdf,
│                                       # privacyVault, redesign-v2, storage, supabase, symptomTabs,
│                                       # syncLogic, tutorial, username, voice, voiceGate
├── mobile-site/                        # Companion web/edge site (worker.js + public/)
├── supabase/
│   ├── schema.sql                      # summaries table + RLS policies
│   └── migrations/20261213_chatbot.sql # Chatbot migration
├── .github/workflows/                  # backend-tests.yml & security.yml (gitleaks, audit, tests)
├── .gitleaks.toml                      # Secret-scanning config
├── Dockerfile                          # Node 20 Alpine container image
├── docker-compose.yml                  # One-command startup (no secret keys required)
├── .dockerignore
├── .env.example                        # Root environment variable template (no keys required)
└── README.md
```

---

## 🛠️ Local Setup & Running

### Prerequisites
- **Option A (Docker):** [Docker Desktop](https://www.docker.com/products/docker-desktop/) — starts in one command with zero secret keys.
- **Option B (Local Node):** **Node.js v18+** ([nodejs.org](https://nodejs.org/))
- *(Optional)* **Google Gemini API Key** ([aistudio.google.com/apikey](https://aistudio.google.com/apikey)) — **not required to run**: the app starts without any secret keys using the built-in demo fallback (which still produces English summaries and possible-symptom suggestions).

### 1️⃣ Quick Start with Docker Compose (No Keys Required)
```bash
docker compose up --build
```
Open **`http://localhost:3000`** once started (or pass an optional key: `GEMINI_API_KEY=your_key docker compose up --build`).

### 2️⃣ Or Start Backend Directly with Node.js (Zero-Config)
```bash
cd backend
npm install
npm start     # Starts immediately at http://localhost:3000 (no .env required)
npm test      # Runs automated validation, safety, concurrency, circuit-breaker, red-team & admin tests (96 tests)
npm run eval  # Clinical extractor accuracy on 14 labelled cases (no AI key needed)
```
*(On Windows PowerShell, use `npm.cmd` if `npm.ps1` is blocked by execution policy.)*

*(Optional)* To run your own local Gemini key instead of demo fallback, copy `.env.example` (or `backend/.env.example`) to `backend/.env`:
```env
PORT=3000
GEMINI_API_KEY=your_actual_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_MODEL_FALLBACKS=gemini-3.1-flash-lite,gemini-3.5-flash
ALLOW_DEMO_FALLBACK=true
ALLOWED_ORIGINS=*
```
Model names are verified against the live Gemini API. `gemini-2.5-flash` is retired (HTTP 404 for new keys), `gemini-3.8-flash` answers HTTP 503 "high demand" most of the time, and `gemini-flash-latest` can hang until the request times out — do not put those at the front of the chain.

### 3️⃣ Prepare Frontend Assets & Preview in Browser
```bash
cd frontend
npm install
npm run prepare:vendor
```
The backend serves `frontend/www` at **`http://localhost:3000`**. Press `F12` → `Ctrl + Shift + M` to preview in mobile viewport mode.

---

## 🤖 Android APK Download & Build

- **Download Pre-Built APK:** Get `VoiceCare.apk` directly from [GitHub Releases](https://github.com/NikhilK-1007/Voice-Care/releases).

### Build from Source

| Component | Version |
| --- | --- |
| **JDK** | Temurin 21 (`$LOCALAPPDATA/VoiceCareTools/jdk21`) |
| **Gradle / AGP** | Gradle `8.7` · Android Gradle Plugin `8.2.1` |
| **Android SDK** | `compileSdk` / `targetSdk 34` |

```bash
cd frontend
npm run cap:sync
cd android
export JAVA_HOME="$LOCALAPPDATA/VoiceCareTools/jdk21"
./gradlew.bat assembleDebug
```
`npm run cap:sync` runs `frontend/scripts/build-app-www.js`, which copies the full live app from `frontend/www/` into `frontend/www-app/` (explicitly excluding `frontend/www/new/`), verifies freshness via `npm run check:bundle`, and syncs it into the Android project. The APK includes real Auth, Gemini AI summaries, Supabase sync, voice recording/translation, PDF export, Privacy & Security Center, and the offline Help & FAQs chatbot.

The built APK is generated at `frontend/android/app/build/outputs/apk/debug/VoiceCare.apk`.
It is a debug build signed with the local debug key, so Android asks you to allow
install from unknown apps.

To install on a USB-connected phone:
```bash
adb install -r path/to/VoiceCare.apk
```

---

## ☁️ Backend Deployment (Render), Security & Cloud Auth (Supabase)

- **Backend Hosting:** Deployed on **Render** (`Root Directory: backend`, Region: `Singapore`, Build: `npm install`, Start: `npm start`, Env Var: `GEMINI_API_KEY`). Render redeploys from `main`. `API_BASE_URL` in `frontend/www/js/config.js` points to the live HTTPS backend.
- **Database & Auth:** Uses **Supabase** (`public.summaries` table with `text` primary key and Row-Level Security `select`/`insert`/`update`/`delete` policies for `authenticated` users matching `auth.uid() = user_id`), supporting Email/Password sign-in & sign-up, password reset recovery, Google OAuth via `in.voicecare.app://auth-callback`, and live status/manual sync under **Settings → Cloud backup & sync**. Patient identity/records and prescriptions are not uploaded; only the active patient card is kept alongside the account.
- **When the phone says "Unable to generate your health summary right now" or "Could not turn the recording into text":** the backend is reachable but Gemini is rejecting the call. Open `https://voice-care-v2-backend.onrender.com/api/health` and read `lastGeminiFailure.message`:
  - `API key not valid` → the host's `GEMINI_API_KEY` is stale or revoked. Replace it in **Render → your service → Environment**.
  - `User location is not supported for the API use` → the key is fine; Google does not serve the Gemini API to that host's outbound IP. This is why the retired `voice-care-t4gz` service stopped working. Create the service in a region Google serves, or point `API_BASE_URL` at a working host — the current `voice-care-v2-backend.onrender.com` answers Gemini normally.
  The app stays usable meanwhile: a rejected call falls back to the basic local summary, and the mic switches to the phone's own dictation after the first server failure.
- **Why VoiceCare is not a general Google-Translate-style app:** `/api/translate` translates exactly three strings — the complaint into English, the doctor's question into the patient's language, and the patient's answer back into English. There is no free-text or document translation box. The live backend (`voice-care-v2-backend.onrender.com`) translates normally — verified: English summary from Gemini in 2.4–2.9 s, question → Kannada in 2.7 s, romanized answer → English in 2.2 s. The older `voice-care-t4gz` service is refused by Google's location rules (`User location is not supported`), and the keyless fallbacks are refused or rate-limited from that IP range, which is why that host returned `translated:false`. If no provider can answer, `/api/translate` returns the patient's own words instead of inventing a translation.
- **Security & Reliability Hardening:** Server-side `GEMINI_API_KEY` / `GEMINI_API_KEYS` rotation with cooldown, bounded FIFO concurrency queue (`GEMINI_MAX_CONCURRENCY`, `GEMINI_QUEUE_MAX`), Helmet CSP & security headers, CORS allow-list, `X-Client-Id` + IP rate limiting with global ceiling (`API_RATE_LIMIT`, `VOICE_RATE_LIMIT`, `GLOBAL_RATE_LIMIT`), `Cache-Control: no-store` on patient audio/summary responses, abortable client fetch timeouts, IndexedDB storage for prescriptions and photos, and `0` production npm vulnerabilities.
- **Speech Provider Adapter & Wispr Flow Note:** `/api/transcribe` routes through `backend/services/providers/gemini.js` by default. A minimal `backend/services/providers/wisprflow.js` stub exists for future evaluation (enabled only when `SPEECH_PROVIDER=wisprflow` and `WISPR_API_KEY` are set) and is explicitly unverified/unimplemented — VoiceCare does **not** claim a live Wispr Flow API integration. During development, Wispr Flow desktop dictation was used only as a developer workflow tool, not as a runtime app dependency.

---

## 🩺 Healthcare Safety Commitments

- ❌ **Never** diagnoses diseases or medical conditions.
- ❌ **Never** prescribes medicines or recommends dosages.
- ❌ **Never** invents symptoms, timelines, or medical history (`"Not mentioned by patient"` is enforced when absent).
- ✅ **Possible symptoms** are the single, clearly-labelled exception: they are shown apart from the patient's words, described as AI suggestions to confirm, and never folded into the summary or treated as findings.
- ✅ **Always** labels summaries as communication aids—not verified medical records.
- 🚨 **Always** surfaces India emergency numbers (**108 / 112**) when urgent red-flag words appear in what the patient said.

---

## 🔒 CyberOps, Risks & Known Limitations

For security reviewers, enterprise evaluators, and hackathon judges inspecting this repository:

| Risk / Attack Surface | Current Control | What Reviewers Should Verify / Watch |
| --- | --- | --- |
| **Auth & Admin Endpoints** | `backend/middleware/requireAdmin.js` verifies Supabase token against `ADMIN_USER_IDS` | Confirm no unauthenticated admin/privacy routes, test `ADMIN_USER_IDS` misconfig (empty env must fail closed) |
| **Rate Limiting & DoS** | `express-rate-limit` (per `X-Client-Id` + IP + global ceiling), bounded FIFO queue, JSON body limits | Check `trust proxy` configuration and spoofed `X-Forwarded-For` / `X-Client-Id` bypasses |
| **CORS & Security Headers** | Helmet headers, `Cache-Control: no-store` on patient responses, `ALLOWED_ORIGINS` env var | Replace `ALLOWED_ORIGINS=*` in production with explicit origins |
| **PHI Storage & Client Security** | IndexedDB/`localStorage`, optional AES-GCM encrypted vault, `android:allowBackup="false"`, `piiRedactor.js` | Verify XSS resistance (`innerHTML` / PDF export), vault key handling, and no PHI logged server-side |
| **Database & RLS** | Supabase RLS (`auth.uid() = user_id`) on `public.summaries`; `visits.js` forwards caller token | Audit `supabase/migrations/20261213_chatbot.sql` and all RPC/table policies |
| **AI / LLM Safety** | Server-side API key pool, deterministic `triageEngine.js` & `108/112` red flags, `safetyValidator.js` | Test indirect/direct prompt injection, hallucinated fields, and unbounded token/audio abuse |
| **Edge Worker & Containers** | `mobile-site/worker.js`, `Dockerfile`, `docker-compose.yml`, `.github/workflows/security.yml`, `.gitleaks.toml` | Verify non-root container user, pinned actions, `worker.js` origin/SSRF checks, and clean secret hygiene |
| **Clinical & Adoption Risks** | Demo fallback, offline mode, doctor confirm gate, source traceability | Noisy clinic acoustics, rare regional dialects, medical-liability disclaimers, and ABDM certification roadmap |
