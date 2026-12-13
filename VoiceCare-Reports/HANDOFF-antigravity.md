# HANDOFF — Replace the English narration in the VoiceCare feature tour

You are finishing a nearly-done task for the project owner. Read this whole file first, then do
the work. Everything you need is here; do not redesign the video, the script or the pictures.

## 1. Goal (exactly this, nothing more)

The video `C:\Users\TECRA X40\Desktop\VoiceCare-Reports\VoiceCare-feature-tour.mp4`
(2 min 10.99 s, 1280x720, 30 fps) already has the right pictures, captions and chapter order.
Its only weakness is the robotic text-to-speech narration. Produce **nine English narration
audio files** with ElevenLabs, drop them into the `vo` folder, and run the existing mux script.
The output is a new file; the original must never be overwritten.

Two things must not change:
- The on-screen video, captions and timings (the mux copies the video stream untouched).
- Feature 10's patient sentence, which is Tamil and already generated. It stays Tamil.

## 2. Inputs and paths

| Thing | Path |
|---|---|
| Source video | `C:\Users\TECRA X40\Desktop\VoiceCare-Reports\VoiceCare-feature-tour.mp4` |
| Narration files go here | `C:\Users\TECRA X40\Desktop\VoiceCare-Reports\vo\01.mp3` … `09.mp3` |
| Mux script | `C:\Users\TECRA X40\AppData\Local\Temp\vcv\build7-vo.sh` |
| Existing Tamil patient line | `C:\Users\TECRA X40\AppData\Local\Temp\vcv\tamil-f.mp3` |
| ffmpeg binary | `C:\Users\TECRA X40\AppData\Local\Temp\ffm\node_modules\ffmpeg-static\ffmpeg.exe` |
| Output of the mux | `C:\Users\TECRA X40\Desktop\VoiceCare-Reports\VoiceCare-feature-tour-new-vo.mp4` |
| Reference: already-finished variant with Tamil swap | `VoiceCare-feature-tour-tamil-voice.mp4` |

The shell is Git Bash on Windows. Use POSIX syntax. The mux script is already tested end to end
with placeholder files, so treat it as working code, not a draft.

## 3. What the owner has already done

Steps 1–5 of the ElevenLabs web flow are complete:
signed up (free plan), opened Text to Speech, chose model **Eleven Multilingual v2**, picked a
voice, and set Stability 50 / Similarity 75 / Style 0 / Speed 0.95.

So the remaining work is only: produce nine audio files, then run the mux.

## 4. Preferred method — ElevenLabs API (fastest, fully scriptable)

1. The owner must create an API key at https://elevenlabs.io → click the profile icon →
   **API Keys** → Create key. Free tier works and includes ~10,000 credits a month, far more
   than nine short lines need.
2. Store it in an environment variable for the session, never in a file inside the project:
   `export ELEVENLABS_API_KEY=...`
   Never print the key, never write it into a script, never commit it.
3. List the voices and pick the one the owner chose, matching by name:
   `curl -s -H "xi-api-key: $ELEVENLABS_API_KEY" https://api.elevenlabs.io/v1/voices`
   Use the chosen voice's `voice_id` (do not invent an id).
4. Generate each line with this shape, one call per file:

```
curl -s -X POST \
  "https://api.elevenlabs.io/v1/text-to-speech/<VOICE_ID>?output_format=mp3_44100_128" \
  -H "xi-api-key: $ELEVENLABS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
        "text": "<the line for this file>",
        "model_id": "eleven_multilingual_v2",
        "voice_settings": {"stability": 0.5, "similarity_boost": 0.75, "style": 0.0, "use_speaker_boost": true}
      }' \
  --output "C:/Users/TECRA X40/Desktop/VoiceCare-Reports/vo/01.mp3"
```

5. Write the nine downloads as `01.mp3` … `09.mp3` in the `vo` folder.
6. If a request returns 401 the key is wrong; 422 usually means the voice cannot speak the
   model you asked for — pick another voice. Do not loop on retries with a failing key.

## 5. Fallback method — manual web downloads

If no API key is available, the owner downloads each file by hand in the ElevenLabs web UI:
paste line → Generate → listen → download **MP3 128 kbps** → rename to `NN.mp3` → move into the
`vo` folder. Your job then is only verification and the mux.

## 6. The nine lines, verbatim

Speak exactly this text. Do not add words, do not split a line across two files, do not read the
bracketed limits. Each file has a time slot it must fit inside. If a generated line runs past its
slot, cut it per section 6b (do not rewrite the words).

| File | Feature on screen | Must fit in | Text |
|---|---|---|---|
| 01.mp3 | Features 1–2 (welcome, guest mode, sign-in) | 28.5 s | VoiceCare turns a patient's own words into one clear English summary. It organises the complaint, and it informs the doctor. It never diagnoses. Guest mode keeps everything on this phone. Signing in adds saved visits and a cloud copy. |
| 02.mp3 | Sign in with Google | 7.6 s | Prefer Google? One tap, and you are in, with the same patient records. |
| 03.mp3 | Home and Patients | 20.4 s | Everything the doctor needs starts from one screen: a new consultation, the last summaries, and the patient list. Each patient is added once, with age, blood group and allergies, so every later visit is already linked. |
| 04.mp3 | Attach a prescription | 8.9 s | Prescriptions live with the patient. Photograph the slip, attach it to the visit, and save. |
| 05.mp3 | Consultation | 14.6 s | The doctor can type, or let the patient speak. Tamil, Sinhala, English, or a mix. The summary is always written in English. |
| 06.mp3 | One English summary | 5.7 s | One English summary, plus possible symptoms to ask about. |
| 07.mp3 | Confirm is only a check | 6.1 s | Confirming marks the visit reviewed and unlocks the PDF. It is not a diagnosis. |
| 08.mp3 | History and doctor view | 7.2 s | Every visit is in the history, grouped by patient, with the summary and the review status. |
| 09.mp3 | Speak once (English line, after the Tamil sentence) | 7.3 s | Tamil speech in. English summary out. The doctor reads one page. |

Say "VoiceCare" as two words: Voice Care. Keep the full stops; they are the pauses.

## 6b. Cutting a line that runs past its slot

Some lines land slightly over (06 and 07 are the usual ones). That is a timing problem, not a
wording problem: keep the words, cut the tail. Do not rewrite the text and do not change the slot.

1. Read the real length: `ffmpeg -hide_banner -i ".../vo/07.mp3" 2>&1 | grep Duration`
2. Set SLOT to that file's limit from the table in section 6 (06 = 5.7, 07 = 6.1, 08 = 7.2, 09 = 7.3).
3. Trim with a short fade so the cut never clicks:

```
FF="C:/Users/TECRA X40/AppData/Local/Temp/ffm/node_modules/ffmpeg-static/ffmpeg.exe"
cd "/c/Users/TECRA X40/Desktop/VoiceCare-Reports/vo"
SLOT=6.1
FADE=$(awk -v s=$SLOT 'BEGIN{printf "%.2f", s-0.18}')
"$FF" -hide_banner -loglevel error -y -i 07.mp3 \
  -af "atrim=0:${SLOT},asetpts=N/SR/TB,afade=t=out:st=${FADE}:d=0.18" \
  -c:a libmp3lame -b:a 128k -ar 44100 -ac 1 07-cut.mp3
mv -f 07-cut.mp3 07.mp3
```

4. Prefer a cut on a pause: if the natural pause is earlier than the limit, use `atrim=0:5.4`
   (a shorter file always fits). If the cut lands mid-word, first try regenerating at Speed 0.90;
   otherwise trim on the earlier comma.
5. Rerun the mux after trimming; its table must show no `TOO LONG`.

## 6c. Tamil patient line for Feature 10 (do this before the mux)

The patient speaks Tamil; the app answers in English. The English narration never speaks this line.

Exact text the patient says (do not paraphrase, do not translate):
- Tamil script: "எனக்கு மூன்று நாட்களாக தலைவலி, வயிற்று வலி இருக்கிறது, இன்னும் எந்த மருந்தும் சாப்பிடவில்லை."
- English gloss: "I have had headache and stomach ache for three days, and I have not taken any medicine yet."
- Target length: 6.5 to 7.5 seconds. The slot in the video is 7.5 seconds, so anything inside fits.

Option A — free, no key, recommended for a first pass (edge-tts, already installed):

```
cd "/c/Users/TECRA X40/AppData/Local/Temp/vcv"
printf '%s' 'எனக்கு மூன்று நாட்களாக தலைவலி, வயிற்று வலி இருக்கிறது, இன்னும் எந்த மருந்தும் சாப்பிடவில்லை.' > tamil-line.txt
python -m edge_tts --file tamil-line.txt --voice ta-IN-PallaviNeural --rate=-4% --write-media tamil-f.mp3
python -m edge_tts --file tamil-line.txt --voice ta-IN-ValluvarNeural --rate=-4% --write-media tamil-m.mp3
```

Pick one of the two outputs and rename it `tamil-f.mp3` (the mux reads that exact name). The
female voice is `ta-IN-PallaviNeural`, the male is `ta-IN-ValluvarNeural`.

Option B — ElevenLabs (better quality, needs an API key or the web UI):
1. Model: Eleven Multilingual v2.
2. Any voice works for Tamil; pick a calm one.
3. Sliders: Stability 50, Similarity 75, Style 0, Speed 0.9.
4. Paste the Tamil script above, Generate, download MP3 128 kbps.
5. Save it as `tamil-f.mp3` in `C:\Users\TECRA X40\AppData\Local\Temp\vcv\`.

Add it to the video (the mux already does this; do not edit the video stream):
- The Tamil file is mixed in at 1:47.31 (107310 ms) over the original video, with the old
  recorded patient voice removed.
- `build7-vo.sh` adds it automatically together with the nine English lines.
- If you only want the Tamil swap and not the English re-narration, run `build-vo.sh`
  instead: it rebuilds only chapter 10 and keeps every other chapter's audio untouched.

Verify the Tamil line: it must occupy roughly 1:47 to 1:55 and nothing else may be spoken over it.

## 7. Run the mux

```
cd "/c/Users/TECRA X40/AppData/Local/Temp/vcv" && bash build7-vo.sh
```

The script checks that all nine files exist, prints each file's length against its slot (flagging
`<-- TOO LONG`), mixes them over the video at the right second boundaries, keeps the Tamil patient
line at 1:47.31, and writes the output file. Read its table before trusting the result.

Adjust in the script only if a slot is genuinely wrong: `OFFS` holds the start of each line in
milliseconds, `SLOTS` the maximum length in seconds.

## 8. Verify (all of this, report the numbers)

1. Output duration must still read `00:02:10.99`.
2. Video stream must still be 1280x720 H.264; the script copies it, so any change means something broke.
3. Audio must be mono AAC 44.1 kHz.
4. After section 6b, no line may be flagged TOO LONG. If one is, trim it and rerun.
5. Spot-check that speech exists in each chapter window:
   `ffmpeg -ss <start> -t 4 -i <output> -af volumedetect -f null -` should show a mean well above silence.
6. Confirm the Tamil line still sits at ~1:47 and is not replaced by English.

## 9. Hard rules

- Never overwrite `VoiceCare-feature-tour.mp4`, `VoiceCare-feature-tour-tamil-voice.mp4`, or the
  owner's phone recording `WhatsApp Video 2026-11-29 at 10.30.26 AM.mp4`.
- Do not edit the picture, captions, chapter order or durations.
- Do not translate any narration into Tamil; only Feature 10's patient sentence is Tamil.
- Do not put the API key, or any generated audio, inside a git repository.
- Do not re-encode the video stream; `-c:v copy` is deliberate.
- Report honestly: if you could not listen to the audio, say the tone is unverified.

## 10. Done when

`VoiceCare-feature-tour-new-vo.mp4` exists at 2:10.99 with the nine new narration lines in place,
the Tamil patient sentence intact at ~1:47, and the verification numbers in section 8 reported
back to the owner.
