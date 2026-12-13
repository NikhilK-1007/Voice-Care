# VoiceCare — Jury Deck

12 slides. Style: kicker, one headline, short cards, one callout.
Local file. Do not push it to GitHub.

---

## Slide 1

*AI-powered clinical intake · Android + Web*

# VoiceCare

Record the complaint in the patient's language. It becomes one English summary, plus the symptoms to ask about.

- 8 · **SECTION SUMMARY**
- 6 · **SYMPTOM PROMPTS**
- 3 · **UI LANGUAGES**

---

## Slide 2

*the problem*

# The consultation starts in the patient's language. The notes have to be in English.

- **Language gap** — Patients explain in Kannada, Hindi or a mix, often with no shared script.
- **Time pressure** — The doctor listens, translates and writes at the same time. Something slips.
- **Notes drift** — Duration, severity, medicines and history stay in memory, not in the record.

**THE REAL RISK** — No clinician wants an AI that guesses at a patient's history.

---

## Slide 3

*the idea*

# A doctor's tool — not a chatbot.

It sits between the spoken complaint and the doctor's notes. It transcribes, structures, translates — and stops there.

- 01 · **Capture** — Up to 60 s of audio in the patient's own language and script.
- 02 · **Translate** — One clinical English summary in eight sections, plus prompts.
- 03 · **Confirm** — The doctor edits every line and confirms before anything is shared.

**THE LIMIT** — No diagnosis. No prescription. The patient's own words are the only source of fact.

---

## Slide 4

*the workflow*

# Patient → voice → summary → PDF

Four steps, in the order a consultation actually happens.

- 1 · **Patients** — New or returning. Age, allergies, and prescription photos on the phone.
- 2 · **Record** — Dictate, or type. No patient yet? The app routes to details, then back.
- 3 · **AI summary** — Eight English sections, plus up to six symptoms to ask about.
- 4 · **Share** — Confirm, then an offline PDF, the share sheet, or clipboard.

**WORKS OFFLINE** — The rule engine still writes a safe summary with no network and no AI key.

---

## Slide 5

*multilingual by default*

# Any Indian language in. English out.

The patient speaks Kannada, Hindi, Tamil — or a mix. The doctor reads English.

- 01 · **Speak** — The patient talks in the language of the consultation.
- 02 · **Transcribe** — Audio stays in the regional script, not flattened first.
- 03 · **Translate** — One English pass writes the language of the notes.
- 04 · **Summarise** — The eight fixed sections fill, so the doctor reads English.

**THE HARD CASE** — Kannada–English and Tamil–English sentences. Romanised speech is handled, not ignored.

---

## Slide 6

*what the doctor gets*

# One summary, eight fixed sections

The same shape every visit, so there is nothing to hunt for.

- 01 · **Main Concern**
- 02 · **Symptoms**
- 03 · **Duration**
- 04 · **Severity**
- 05 · **Medical History**
- 06 · **Current Medications**
- 07 · **Observations**
- 08 · **Questions to Ask**

**THE STRICT RULE** — Anything the patient did not say stays "Not mentioned by patient". Nothing is invented.

---

## Slide 7

*safety by design*

# A note-taker, never a clinician

Four hard rules. Every product decision follows from them.

- **Never diagnoses** — No condition names. The summary reports what was said.
- **Never prescribes** — No medicines, no dosages, no advice.
- **Never invents** — A missing field says "Not mentioned by patient".
- **Always escalates** — Real red-flag words surface 108 / 112 in one tap.

**CHECKED IN CODE** — Negation, tags and red flags are rule-tested. A hostile prompt cannot switch them off.

---

## Slide 8

*architecture*

# Four parts, one server-side key

Patient records stay on the phone. Only the visit summary can sync.

- APP · **Capacitor 6** — HTML, CSS, JS. One codebase for APK and web. 32 kbps mono audio.
- API · **Node + Express** — Rule extractor, model chain, queue and breaker on Render.
- AI · **Google Gemini** — Transcript keeps the script, then one English pass.
- DATA · **Supabase** — Auth, PostgreSQL, RLS on every row. Photos stay local.

**HARDENED BY DEFAULT** — Key never reaches the browser. Audio is no-store. Rate limits on every route.

---

## Slide 9

*one app, both directions*

# A consultation, both ways

The doctor asks. The patient hears it in their own language. The loop closes inside one visit.

- 01 · **PATIENT** — Speaks the symptoms
- 02 · **TRANSLATE** — English for the doctor
- 03 · **DOCTOR** — Asks a follow-up
- 04 · **AI VOICE** — Read aloud in their language
- 05 · **PATIENT** — Answers, loop closes

**ONE RECORD** — Every answer is added to the same visit. History never gets a duplicate.

---

## Slide 10

*contribution to society*

# Built for the clinics with the least time

- 8 · **sections in every English summary**
- 3 · **UI languages: English, Hindi, Kannada**
- 0 · **rupees of per-seat licensing**

**SOCIETAL BENEFIT** — A one-doctor clinic gets the structured intake a large hospital buys. The patient keeps their language.

---

## Slide 11

*what comes next*

# Three things before the pilot

Measured, not promised.

- 01 · **Code-mixed accuracy** — A labelled set of real Tamil–English and Kannada–English consultations.
- 02 · **Clinic review queue** — A web desk so a summary is checked before the next patient sits.
- 03 · **Specialty templates** — The eight sections stay; the questions specialise.

**WHAT WE NEED** — Two clinics and ten recorded consultations each, plus a read on the eight sections.

---

## Slide 12

*in one line*

# Record the complaint.

VoiceCare hands the doctor one English summary, and the symptoms still to ask about.
