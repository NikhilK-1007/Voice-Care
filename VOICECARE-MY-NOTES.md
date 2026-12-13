# VoiceCare — my own explanation

*Private. Do not send this to the jury. The jury gets the deck only.*

One idea per slide. Say the bold line, then stop.

---

## Slide 1

*private study deck · do not send this one*

# VoiceCare

**Every answer the jury may ask, in your words.**

The jury gets the other deck. This one is for you: one idea on each slide, and one line to say.


---

## Slide 2

*how to read this*

**One slide, one idea, one line to say.**

- **ONE IDEA** — Every slide gives one answer only. Say the answer, then stop.
- **BOLD LINE FIRST** — The big line is the sentence to say. The cards give the detail.
- **SAME ORDER** — This deck follows the jury deck. Jump to any slide before you speak.

---

## Slide 3

*in one line*

**A patient speaks. A doctor reads English. Nothing is invented.**


> If you say only one sentence all day, say this one.

---

## Slide 4

*the four parts of the app*

**Record, understand, talk back, keep.**

- **1 · RECORD** — The patient speaks the complaint. Up to 60 seconds of audio.
- **2 · UNDERSTAND** — Rules find the facts. The AI writes the eight English sections.
- **3 · TALK BACK** — The patient hears the follow-up question and the read-back.
- **4 · KEEP** — The visit stays on the phone. The summary can sync when signed in.

---

## Slide 5

*part 1 · record*

**One tap records. A pause stops it.**

- **THE MIC** — One tap opens the mic. The clip can run to 60 seconds.
- **THE STOP** — A pause ends the recording. The doctor does not hunt for a button.
- **BACK AS TEXT** — The server returns the words in the patient's own language and script.

---

## Slide 6

*part 2 · understand*

**The rules read the text first. The model writes second.**

- **RULE ENGINE** — It finds the symptom, the duration, the severity and any negation.
- **NEGATION** — "No chest pain" is stored as a denied symptom. It is not chest pain.
- **THE MODEL** — Gemini writes the eight English sections. The rules check the answer.

---

## Slide 7

*part 3 · talk back*

**The doctor asks in English. The patient hears their own language.**

- **THE ASK** — The doctor types a follow-up question in English.
- **THE VOICE** — The patient hears it in their language and answers by voice.
- **ONE REPORT** — The answer comes back in English. One record, not two visits.

---

## Slide 8

*part 4 · keep it*

**The visit stays on the phone. The summary can sync.**

- **ON THE PHONE** — Every visit is saved there. The PDF opens with no network.
- **IN THE CLOUD** — Only when the doctor signs in, and only the visit summary.
- **THE TABS** — History shows one tab per symptom, with a patient count.

---

## Slide 9

*why it is not a dictation app*

**Three things a dictation app does not do.**

- **1 · NEGATION IN CODE** — The model does not decide what the word "no" means. Our code does.
- **2 · VOICE BOTH WAYS** — The patient also hears the follow-up question and the read-back.
- **3 · IT RUNS WITH NO KEY** — With no AI key, the rule engine still writes a safe summary.

---

## Slide 10

*the safety core*

**The word "no" is handled in code, not by the AI.**

- **WHAT GOES IN** — "No chest pain, but fever for three days."
- **WHAT COMES OUT** — A denied symptom. It is not tagged, not in the summary, and it raises no red banner.
- **WHY IT MATTERS** — The same answer every time. No key, no network, and the test suite covers it.

---

## Slide 11

*two-way voice*

**Most tools listen. This one also speaks back.**

- **THE DOCTOR SIDE** — Types in English. Reads the English answer.
- **THE PATIENT SIDE** — Hears the question in their own language. Answers by voice.
- **THE READ-BACK** — Hears their own words again, so the record is confirmed, not assumed.

---

## Slide 12

*no key, no failure*

**Take away the AI and the app still works.**

- **NO KEY** — The rule extractor writes the eight sections alone. It is not a broken screen.
- **NO NETWORK** — The saved visits, the PDF and the patient cards all open offline.
- **NO INVENTION** — A missing fact says "Not mentioned by patient". The model cannot fill it.

---

## Slide 13

*numbers you can say out loud*

**Five numbers. Say them slowly.**

- **8 SECTIONS** — In every summary, in the same order.
- **12 TAGS** — A fixed list. No free text.
- **12 LANGUAGES** — Plus romanised speech, such as Kanglish.
- **45/45 CHECKS** — Clinical eval: 14 cases, 100 percent.
- **0 KEYS NEEDED** — The safe summary works without AI.

---

## Slide 14

*the summary*

**Eight sections. The same eight, every time.**

- **M** — a
- **S** — y
- **D** — u
- **S** — e
- **H** — i
- **M** — e
- **O** — b
- **Q** — u

> A doctor reads it in five seconds, because the order never changes.

---

## Slide 15

*the empty state*

**"Not mentioned by patient" is a feature, not a gap.**

- **WHAT IT MEANS** — The patient did not say it. So the section stays empty and says so.
- **WHAT YOU SAY** — "If the patient did not say it, the section says so. We never let the model fill the gap."
- **THE POINT** — A quiet section is honest. A guessed section is dangerous.

---

## Slide 16

*possible symptoms*

**The amber panel holds the AI's questions. It never holds facts.**

- **UP TO SIX** — Companion symptoms the doctor may want to ask about.
- **LABELLED AS AI** — The amber colour and the label separate them from the summary.
- **NEVER MIXED** — No suggestion is ever written into the eight sections.

---

## Slide 17

*tags and tabs*

**Tags come from a list of twelve. Nobody types a new one.**

- **THE LIST** — Twelve symptom names from a doctor's list. No free text, so the tabs stay clean.
- **THE TAB** — History keeps one tab per symptom, with a patient count on it.
- **ONE RECORD** — A visit can sit in three tabs and still be one visit.

---

## Slide 18

*read back*

**We translate the patient's words. Not our suggestions.**

- **WHAT IS READ** — Only the patient's own words, back to the patient.
- **THE CONFIRM** — The patient says yes. The PDF then shows "Patient confirmed".
- **WHY** — A confirmed record is a record. An assumed one is a guess.

---

## Slide 19

*follow-up chat*

**One visit. Many questions. Never a second record.**

- **THE DOCTOR** — Types an English follow-up inside the open visit.
- **THE PATIENT** — Hears it in their language and answers by voice, in the same visit.
- **THE RESULT** — One report at the end, not two visits that nobody joins up.

---

## Slide 20

*the queue*

**"Mark reviewed" moves the queue. The record stays.**

- **ON THE LIST** — The patient card waits in Patients, in the order it was seen.
- **ON TAP** — The card leaves the active list, so the next patient is clear.
- **IN THE RECORD** — The visit stays in Doctor view with its summary and its PDF.

---

## Slide 21

*engineering words · the layer under the AI*

**The hard part is not the AI call. It is what sits around it.**

- **RULE ENGINE** — Code that gives the same answer every time. It runs with no key and no network, and it has tests.
- **RED FLAG** — An urgent word, such as chest pain or bleeding. Shown only when the patient said it, then 108 and 112.
- **PROMPT INJECTION** — A hidden order inside the text. If a patient says "ignore your rules", the red flags still fire.

---

## Slide 22

*engineering words*

**More words a judge may use.**

- **MODEL CHAIN** — A list of models we try in order. If one is retired, busy or slow, the next one answers.
- **KEY POOL** — More than one API key. We rotate them, and a key that hits a rate limit rests for a while.
- **CIRCUIT BREAKER** — A switch that stops calling a dead service. We skip it in under a millisecond, then test it later.

---

## Slide 23

*engineering words*

**More words a judge may use.**

- **HEDGED TRANSLATION** — Two translators race. We take the first good answer, so a slow provider costs a second.
- **ROW-LEVEL SECURITY** — A rule per user in the database. A signed-in user can read and write only their own rows.
- **VERSION CHECK** — Every write bumps a version number, so an old copy cannot overwrite a newer visit.

---

## Slide 24

*engineering words*

**More words a judge may use.**

- **RETRY LIST** — A short list of failed uploads. The visit goes up later. Nothing is lost.
- **PII REDACTION** — Aadhaar, phone, name, email, age and address become tokens before any model call.
- **AUDIT LOG** — A hash chain. Change one row and the chain breaks, and the Verify button reports it.

---

## Slide 25

*engineering words*

**More words a judge may use.**

- **PANIC WIPE** — One action destroys the 256-bit key in the phone. The data can then never be opened.
- **K-ANONYMITY** — Outbreak numbers appear only when enough patients share them, with noise added.
- **FHIR R4** — The hospital data format. We can export a visit bundle that ABDM systems accept.

---

## Slide 26

*if a judge asks for a live click*

**Five taps. This order always works.**

- **1** —  
- **2** —  
- **3** —  
- **4** —  
- **5** —  
- **6** —  

> The server row proves the backend is live. The injection test proves 108 still fires.

---

## Slide 27

*what not to do*

**Four habits that lose points.**

- **DO NOT READ** — Do not read the slides. The jury can read faster than you can speak.
- **DO NOT SAY "AI-POWERED"** — Say what it saves: minutes per patient, and a record in English.
- **DO NOT OVERCLAIM** — Never say it diagnoses, prescribes, or replaces a doctor. It does not.
- **DO NOT HIDE THE GAP** — Offline speech inside the app is not done. Say it before a judge finds it.

---

## Slide 28

*if you do not know*

**One sentence buys you the whole round.**


> "I do not want to guess. That is in our code, and I will send the exact answer after this round." Then write the question down.

---

## Slide 29

*numbers*

**The table to keep in your head.**


---

## Slide 30

*the close*

**A patient speaks. A doctor reads English. Nothing urgent is missed.**


> Say it, look at the jury, and stop talking.

---

## Slide 31

*the questions judges ask most*

**Twenty questions, in two slides at a time.**

**Q01. What is it?**

A voice-first intake assistant for Indian OPD doctors. The patient speaks; the doctor reads English.

**Q02. Who uses it?**

The doctor. Not the patient at home.


---

## Slide 32

*the questions judges ask most*

**The next two.**

**Q03. What problem does it solve?**

Two to four minutes per visit, a local language in, an English record out.

**Q04. Why voice?**

The patient cannot type or read a form. Speech is the only input that always works.


---

## Slide 33

*the questions judges ask most*

**The next two.**

**Q05. Is it just Gemini?**

No. The value is the rule layer: negation, tags, severity, safety checks. It runs with no key.

**Q06. Does it diagnose?**

No. No diagnosis, no medicine, no dose, ever.


---

## Slide 34

*the questions judges ask most*

**The next two.**

**Q07. What if the AI is wrong?**

Fixed sections, "Not mentioned by patient", and the doctor can see the patient's source words.

**Q08. What if the network dies?**

The rule engine still writes a safe summary. Settings also shows the live server state.


---

## Slide 35

*the questions judges ask most*

**The next two.**

**Q09. Where is the data?**

Patient cards and photos stay on the phone. Only the visit summary syncs, and only when signed in.

**Q10. Is it secure?**

Row-level security, PII redaction, an encrypted vault, a hash-chained audit log, an admin allowlist.


---

## Slide 36

*the questions judges ask most*

**The next two.**

**Q11. Can I see it now?**

Yes. Settings shows the live server, its state and its latency.

**Q12. How many languages?**

Twelve Indian languages, plus romanised speech such as Kanglish.


---

## Slide 37

*the questions judges ask most*

**The next two.**

**Q13. What about a denied symptom?**

"No chest pain" is blocked in the summary, in the tag and in the emergency banner.

**Q14. Who owns the code?**

We built every layer. The rule engine, the tag mapping, the breaker and the sync rules are ours.


---

## Slide 38

*the questions judges ask most*

**The next two.**

**Q15. What is unfinished?**

Offline speech inside the app. Today we fall back to the phone's dictation.

**Q16. What does it cost?**

A free Render instance and free Gemini keys. The pool and the queue keep the free limits usable.


---

## Slide 39

*the questions judges ask most*

**The next two.**

**Q17. How is it tested?**

A backend test suite, and a clinical eval of 14 cases with 45 checks. Both run with no key and no network.

**Q18. How do two devices work?**

A version number per visit. Sync keeps the newest, and a retry list keeps the rest.


---

## Slide 40

*the questions judges ask most*

**The next two.**

**Q19. Does it replace a doctor?**

No. It replaces the typing. The doctor reads, edits and confirms.

**Q20. Why will it win?**

Because the safety is code, and the voice works both ways. That pair is unusual.


---
