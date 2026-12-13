<div align="center">
  <img src="frontend/www/assets/logo.png" alt="BharatCare Logo" width="96" height="96" />
  <h1>🩺 BharatCare</h1>
  <p><strong>AI-Powered Clinical Intake Assistant for Indian Doctors</strong></p>
  <p><em>"Record the complaint. Get an English summary and symptoms to ask about."</em></p>

  ![Platform](https://img.shields.io/badge/Platform-Android%20(Capacitor)%20%7C%20Web-0F766E)
  ![Backend](https://img.shields.io/badge/Backend-Node.js%20%2B%20Express-14B8A6)
  ![AI](https://img.shields.io/badge/AI-Google%20Gemini-0D9488)
  ![Auth & DB](https://img.shields.io/badge/Auth%20%26%20DB-Supabase%20PostgreSQL-0F766E)

  <br /><br />
  <a href="https://github.com/NikhilK-1007/Voice-Care/releases">
    <img src="https://img.shields.io/badge/Download-Android%20APK%20(Releases)-0D5C50?style=for-the-badge&logo=android&logoColor=white" alt="Download Android APK" />
  </a>
</div>

---

## ✨ Why VoiceCare?

In busy Indian clinics, a consultation starts with the patient explaining their complaint — often in Kannada, Hindi, or a mix of languages — while the doctor writes notes in English.

**VoiceCare is a doctor's tool.** The clinician records what the patient says in any language, and VoiceCare turns it into a clean **English 8-section summary**, plus a short list of **possible symptoms to ask about**. It never diagnoses, never prescribes, and never mixes its suggestions into the patient's own words.

---

## 🧭 Architecture Overview

```mermaid
flowchart LR
    A["📱 Doctor's Android App - Capacitor<br/>HTML · CSS · JS · MediaRecorder"] -->|"HTTPS Audio / Text"| B["⚙️ Express Backend - Render<br/>Safety Validator · Model Chain"]
    B -->|"REST API - Key on Server"| C["🧠 Google Gemini AI<br/>Transcribe + 8-Section JSON + Suggestions"]
    A -->|"Email / Google OAuth + RLS"| D["🗄️ Supabase<br/>Auth & PostgreSQL Sync"]
    A -->|"Offline"| E["📄 jsPDF + Native Share<br/>Doctor-Ready PDF"]
    A -->|"On device"| F["🗂️ Patient records & prescriptions<br/>localStorage only"]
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

## 📁 Project Folder Structure

```text
Voice-Care/
├── backend/
│   ├── package.json              # Express, CORS, Helmet, dotenv, rate-limit
│   ├── .env.example              # Environment variable template (copy to .env)
│   ├── server.js                 # Express server, middleware & static frontend hosting
│   ├── routes/
│   │   ├── summary.js            # POST /api/summarize, /api/regenerate & /api/summarize/batch
│   │   ├── followup.js           # POST /api/follow-up & /api/consultation/questions
│   │   ├── translate.js          # POST /api/translate (complaint -> English for the doctor)
│   │   ├── transcribe.js         # POST /api/transcribe (base64 audio -> text via provider adapter)
│   │   └── visits.js             # GET /api/visits & /api/visits/stats (cloud read with the caller's token)
│   ├── services/
│   │   ├── geminiPool.js         # Key rotation, 429 cooldown & bounded FIFO concurrency queue
│   │   ├── geminiService.js      # Gemini model chain, English pass, suggestions, demo fallback
│   │   ├── clinicalExtractor.js  # Rule-based symptom, negation, duration & severity extractor (no AI key needed)
│   │   ├── symptomTags.js        # Fixed 12-symptom list, negation-aware tag mapping (EN/HI/KN)
│   │   ├── safetyValidator.js    # Schema enforcement, script detection, 108/112 checks
│   │   └── providers/
│   │       ├── gemini.js         # Default Gemini speech-to-text provider
│   │       └── wisprflow.js      # Unverified Wispr Flow adapter stub (disabled by default)
│   └── tests/
│       ├── api.test.js           # Core safety & API tests
│       ├── json-body-limit.test.js # Body size & parser boundary tests
│       ├── concurrency-and-queue.test.js # Key rotation, bounded queue, rate-limit & batch tests
│       ├── clinical-extractor.test.js    # Negation, duration, severity & demo-fallback safety tests
│       ├── symptom-tags.test.js          # Fixed tag list, denied symptoms, three scripts
│       ├── symptom-tabs.test.js          # Tab counts, urgent order, search, date filter
│       └── visits-api.test.js            # Server visits API: auth, mapping, filters, errors
├── frontend/
│   ├── package.json              # Capacitor 6 Android + plugins + jsPDF
│   ├── capacitor.config.json     # Capacitor config (appId: in.voicecare.app)
│   ├── scripts/
│   │   └── copy-vendor.js        # Copies jsPDF to www/vendor/ for offline PDFs
│   ├── android/                  # Native Capacitor Android project
│   └── www/
│       ├── index.html            # Mobile screens: home, intake, patients, history, doctor view…
│       ├── assets/               # App launcher logo (logo.svg, logo.png) & splash-mark.svg
│       ├── css/styles.css        # Warm cream, forest-teal & saffron accessible UI system
│       └── js/
│           ├── config.js         # Backend API_BASE_URL & Supabase client config
│           ├── i18n.js           # English, Hindi & Kannada UI translations
│           ├── voice.js          # In-app MediaRecorder voice capture
│           ├── api.js            # Fetch wrappers (X-Client-Id, Retry-After, /summarize, /transcribe)
│           ├── symptomTabs.js    # History tabs: patient counts, urgent-first order, filters
│           ├── syncLogic.js      # Pure row/version rules & upload retry list
│           ├── voiceGate.js      # Pure hands-free stop rules
│           ├── supabase.js       # Email + Google OAuth + PostgreSQL cloud sync
│           ├── storage.js        # Patients, IndexedDB media (prescriptions/photos) & history
│           ├── pdf.js            # Offline jsPDF generation & Capacitor Share
│           └── app.js            # Navigation & screen controllers
├── supabase/schema.sql           # summaries table + RLS policies
├── docs/SUPABASE-SETUP.md        # Step-by-step database setup
├── PHASE1.md / PHASE2-3.md       # Build notes and demo script
├── Dockerfile                    # Lightweight Node 20 Alpine container image
├── docker-compose.yml            # One-command startup (no secret keys required)
├── .dockerignore
├── .env.example                  # Root environment variable template (no keys required)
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
npm test      # Runs automated validation, safety, concurrency, circuit-breaker, red-team & admin tests (75 tests)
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
`npm run cap:sync` builds the app web bundle into `frontend/www-app` from
`frontend/www/new` (see `scripts/build-app-www.js`), then copies it into the
Android project. The app shows the new UI, so the APK screens use sample data
only and do not call the backend. The old UI is still served by the backend at
`/index.html`.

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
