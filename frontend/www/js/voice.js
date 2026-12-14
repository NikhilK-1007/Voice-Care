/**
 * VoiceCare built-in voice input.
 *
 * Records with the WebView's MediaRecorder, sends the clip to the VoiceCare
 * backend, and inserts the transcript the AI returns. This replaces the old
 * "install a dictation keyboard" instructions: no third-party app is needed,
 * and any Indian language works because transcription happens on our server.
 */
window.VOICECARE_VOICE = (() => {
  const MAX_RECORD_MS = 60000;
  const MIN_RECORD_MS = 400;
  const MIME_CANDIDATES = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg'
  ];

  let recorder = null;
  let stream = null;
  let chunks = [];
  let startedAt = 0;
  let tickId = null;
  let guardId = null;
  let busy = false;
  let bound = false;
  // Which text field the transcript goes into. The main description box by
  // default; the follow-up conversation switches it to the patient's answer.
  let targetId = 'patient-input-box';
  // Set once the server's speech-to-text fails: for the next minute, use the
  // phone's own dictation instead of repeatedly hitting a slow/failing endpoint.
  let serverSpeechCooldownUntil = 0;
  const SERVER_SPEECH_COOLDOWN_MS = 60_000;
  let recognition = null;
  const MIN_BLOB_BYTES = 600;
  // Automatic stop: the patient speaks, pauses, and the recording ends without
  // a second tap. Falls back to tap-to-stop when audio levels are unavailable.
  let audioCtx = null;
  let analyser = null;
  let monitorId = null;
  const GATE = window.VOICECARE_VOICE_GATE || {
    SPEECH_RMS: 0.02,
    MIN_SPEECH_FRAMES: 6,
    SILENCE_AFTER_MS: 4000,
    isSpeechFrame: () => false,
    shouldAutoStop: () => false
  };

  /**
   * Each dictatable field brings its own button, timer, title and status line,
   * so the recorder can be started from whichever screen the doctor is on.
   */
  const CONTROLS = {
    'patient-input-box': {
      buttonId: 'btn-voice',
      statusId: 'voice-status',
      timerId: 'voice-timer',
      titleId: 'voice-title'
    },
    'conversation-answer': {
      buttonId: 'btn-conversation-mic',
      statusId: 'conversation-status',
      timerId: 'conversation-timer',
      titleId: 'conversation-mic-label',
      doneText: 'Answer written down. Check it, then tap Add answer.'
    },
    'conversation-question': {
      buttonId: 'btn-conversation-question-mic',
      statusId: 'conversation-status',
      timerId: 'conversation-question-timer',
      titleId: 'conversation-question-mic-label',
      doneText: 'Question written down. Check it, then add the answer.'
    }
  };

  function controlFor(target) {
    return CONTROLS[target] || CONTROLS['patient-input-box'];
  }

  function $(id) {
    return document.getElementById(id);
  }

  function strings() {
    const language = window.VOICECARE_STORAGE?.getLanguage?.() || 'en';
    const active = window.VOICECARE_I18N?.[language] || {};
    const english = window.VOICECARE_I18N?.en || {};
    const pick = (key, fallback) => active[key] || english[key] || fallback;
    return {
      start: pick('voiceStart', 'Tap to speak'),
      stop: pick('voiceStop', 'Tap to stop'),
      listening: pick('voiceListening', 'Listening…'),
      writing: pick('voiceWriting', 'Writing down what you said…'),
      done: pick('voiceDone', 'Added to your description. Check the words, then create the summary.'),
      empty: pick('voiceEmpty', 'We could not hear any words. Please try again.'),
      tooShort: pick('voiceTooShort', 'That was too short. Please speak for a few seconds.'),
      denied: pick(
        'voiceDenied',
        'Microphone permission is off. Allow the microphone for VoiceCare in your phone settings.'
      ),
      unsupported: pick('voiceUnsupported', 'This device cannot record audio here. Please type instead.'),
      failed: pick('voiceUploadFailed', 'Could not write down the recording. Please try again.'),
      deviceReady: pick(
        'voiceDeviceReady',
        'The AI service cannot be reached right now. Tap the mic again and your phone will write down what you say.'
      ),
      deviceTimeout: pick(
        'voiceDeviceTimeout',
        'Voice transcription took too long. Tap the mic again and your phone will write down what you say.'
      ),
      deviceListening: pick('voiceDeviceListening', 'Listening on your phone…'),
      deviceFailed: pick('voiceDeviceFailed', 'Your phone could not write that down. Please type it instead.'),
      autoStop: pick('voiceAutoStop', 'Got it. Writing down your words…'),
      replaceConfirm: pick(
        'voiceReplaceConfirm',
        'Text already exists. Do you want to continue and replace it?'
      )
    };
  }

  let lastFailedBlob = null;

  function clearFailedBlob() {
    lastFailedBlob = null;
    const oldBtn = document.getElementById('vc-voice-retry-btn');
    if (oldBtn) oldBtn.remove();
  }

  function showRetryButton() {
    const status = $(controlFor(targetId).statusId);
    if (!status || !lastFailedBlob) return;
    const existing = document.getElementById('vc-voice-retry-btn');
    if (existing) existing.remove();
    const btn = document.createElement('button');
    btn.id = 'vc-voice-retry-btn';
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm';
    btn.style.marginLeft = '8px';
    btn.textContent = 'Retry';
    btn.addEventListener('click', () => {
      if (!busy && lastFailedBlob) {
        const blobToRetry = lastFailedBlob;
        upload(blobToRetry);
      }
    });
    status.appendChild(btn);
  }

  function setStatus(text, isError = false) {
    const status = $(controlFor(targetId).statusId);
    if (!status) return;
    status.textContent = text || '';
    status.classList.toggle('is-error', Boolean(isError));
  }

  /**
   * Points the recorder at a different text field (the patient's answer in the
   * follow-up conversation).
   * @param {string} [inputId]
   */
  function setTarget(inputId) {
    targetId = inputId || 'patient-input-box';
  }

  function clearAllControls() {
    Object.values(CONTROLS).forEach((control) => {
      const button = $(control.buttonId);
      const timer = $(control.timerId);
      const title = $(control.titleId);
      if (button) {
        button.disabled = false;
        button.classList.remove('is-recording');
        button.setAttribute('aria-pressed', 'false');
      }
      if (timer) timer.hidden = true;
      if (title) title.textContent = strings().start;
    });
  }

  function setBusy(value) {
    busy = value;
    const button = $(controlFor(targetId).buttonId);
    if (button) button.disabled = value;
  }

  function setRecording(value) {
    const control = controlFor(targetId);
    const button = $(control.buttonId);
    const timer = $(control.timerId);
    if (!button) return;
    button.classList.toggle('is-recording', value);
    button.setAttribute('aria-pressed', value ? 'true' : 'false');
    const title = $(control.titleId);
    if (title) title.textContent = value ? strings().listening : strings().start;
    if (timer) timer.hidden = !value;
  }

  function updateTimer() {
    const timer = $(controlFor(targetId).timerId);
    if (!timer) return;
    const totalSeconds = Math.floor((Date.now() - startedAt) / 1000);
    const mins = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
    const secs = String(totalSeconds % 60).padStart(2, '0');
    timer.textContent = `${mins}:${secs}`;
  }

  /** Stops the level meter and closes its audio context. */
  function stopSilenceMonitor() {
    if (monitorId) {
      clearInterval(monitorId);
      monitorId = null;
    }
    analyser = null;
    if (audioCtx) {
      try {
        const maybePromise = audioCtx.close();
        if (maybePromise && typeof maybePromise.catch === 'function') {
          maybePromise.catch(() => {});
        }
      } catch {
        /* already closed */
      }
      audioCtx = null;
    }
  }

  /**
   * Watches the microphone level while recording. When the patient has spoken
   * and then stays quiet, the clip is sent by itself. If the phone cannot
   * measure audio, the tap-to-stop button still works.
   */
  function startSilenceMonitor() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx || !stream) return;
    try {
      audioCtx = new Ctx();
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        audioCtx.resume().catch(() => {});
      }
      const source = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const frame = new Uint8Array(analyser.fftSize);
      let speechFrames = 0;
      let lastLoudAt = Date.now();

      monitorId = setInterval(() => {
        if (!analyser || !recorder) return;
        analyser.getByteTimeDomainData(frame);
        let sum = 0;
        for (let i = 0; i < frame.length; i += 1) {
          const value = (frame[i] - 128) / 128;
          sum += value * value;
        }
        const rms = Math.sqrt(sum / frame.length);
        if (GATE.isSpeechFrame(rms)) {
          speechFrames += 1;
          lastLoudAt = Date.now();
          return;
        }
        if (GATE.shouldAutoStop({ rms, speechFrames, quietForMs: Date.now() - lastLoudAt })) {
          stopSilenceMonitor();
          setStatus(strings().autoStop);
          stop();
        }
      }, 100);
    } catch {
      stopSilenceMonitor();
    }
  }

  function releaseStream() {
    stopSilenceMonitor();
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    if (tickId) {
      clearInterval(tickId);
      tickId = null;
    }
    if (guardId) {
      clearTimeout(guardId);
      guardId = null;
    }
  }

  function pickMimeType() {
    if (typeof MediaRecorder === 'undefined') return '';
    return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) || '';
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        resolve(result.slice(result.indexOf(',') + 1));
      };
      reader.onerror = () => reject(new Error('The recording could not be read.'));
      reader.readAsDataURL(blob);
    });
  }

  function appendTranscript(text) {
    const box = $(targetId);
    if (!box) return;
    let finalChunk = String(text || '');
    const ac = window.VOICECARE_AUTOCORRECT?.correctTranscript?.(finalChunk);
    if (ac?.changed) {
      finalChunk = ac.text;
      if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        window.dispatchEvent(
          new CustomEvent('voicecare:autocorrect', {
            detail: { targetId, original: text, corrected: finalChunk, changes: ac.changes }
          })
        );
      }
    }
    const existing = String(box.value || '').trim();
    box.value = existing && finalChunk.trim() ? `${existing} ${finalChunk.trim()}` : finalChunk;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** The browser's built-in dictation, available on Chrome for Android. */
  function deviceSpeechCtor() {
    if (!window.isSecureContext) return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function targetTranscribeLanguage(targetId) {
    if (targetId === 'conversation-question') return 'en';
    if (targetId === 'conversation-answer') {
      const convLang = String(window.VOICECARE_CONVERSATION_LANG || '').trim().toLowerCase();
      if (convLang && convLang !== 'auto') return convLang;
      const appLang = String(window.VOICECARE_STORAGE?.getLanguage?.() || '').trim().toLowerCase();
      return appLang && appLang !== 'en' ? appLang : 'auto';
    }
    return window.VOICECARE_STORAGE?.getLanguage?.() || 'auto';
  }

  function deviceSpeechLang(targetId) {
    const language = targetTranscribeLanguage(targetId);
    const map = {
      en: 'en-IN',
      hi: 'hi-IN',
      kn: 'kn-IN',
      ta: 'ta-IN',
      te: 'te-IN',
      bn: 'bn-IN',
      gu: 'gu-IN',
      pa: 'pa-IN',
      ml: 'ml-IN',
      mr: 'mr-IN',
      or: 'or-IN',
      ur: 'ur-IN'
    };
    if (map[language]) return map[language];
    // When app mode is Multilingual ('auto'), prefer the phone's own Indian locale
    // so device dictation outputs native regional script instead of Hinglish/Kanglish.
    const deviceLocale = String(navigator.language || '').trim();
    const deviceBase = deviceLocale.split('-')[0].toLowerCase();
    if (map[deviceBase] && deviceBase !== 'en') return map[deviceBase];
    return 'en-IN';
  }

  /**
   * Dictates with the phone itself. This is the fallback for when the backend's
   * AI cannot turn a recording into text, so the mic is never a dead end.
   */
  function startDeviceDictation() {
    const Ctor = deviceSpeechCtor();
    if (!Ctor) {
      setStatus(strings().failed, true);
      return;
    }

    const copy = strings();
    let finalText = '';
    let failed = false;

    try {
      recognition = new Ctor();
    } catch {
      recognition = null;
      setStatus(copy.failed, true);
      return;
    }

    recognition.lang = deviceSpeechLang(targetId);
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finalText += `${result[0]?.transcript || ''} `;
      }
    };

    recognition.onerror = (event) => {
      failed = true;
      const reason = String(event?.error || '');
      setStatus(
        reason === 'not-allowed' || reason === 'service-not-allowed' ? copy.denied : copy.deviceFailed,
        true
      );
    };

    recognition.onend = () => {
      recognition = null;
      if (tickId) {
        clearInterval(tickId);
        tickId = null;
      }
      setRecording(false);
      setBusy(false);
      const text = finalText.trim();
      if (failed) return;
      if (!text) {
        setStatus(copy.empty, true);
        return;
      }
      appendTranscript(text);
      setStatus(copy.done);
    };

    try {
      // Do NOT set busy=true here: busy disables the mic button and would
      // prevent the user from tapping to stop device dictation.
      if (tickId) clearInterval(tickId);
      startedAt = Date.now();
      setRecording(true);
      updateTimer();
      tickId = setInterval(updateTimer, 500);
      setStatus(copy.deviceListening);
      recognition.start();
    } catch {
      recognition = null;
      if (tickId) {
        clearInterval(tickId);
        tickId = null;
      }
      setRecording(false);
      setBusy(false);
      setStatus(copy.deviceFailed, true);
    }
  }

  async function upload(blob) {
    setBusy(true);
    setStatus(strings().writing);
    let audioBase64 = '';
    try {
      const baseUrl = window.VOICECARE_CONFIG?.getApiBaseUrl?.() || '';
      if (
        /^http:\/\//i.test(baseUrl) &&
        !/^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.)/i.test(baseUrl)
      ) {
        throw new Error('Insecure connection blocked. Voice data requires HTTPS.');
      }

      audioBase64 = await blobToBase64(blob);
      const language = targetTranscribeLanguage(targetId);
      const data = await window.VOICECARE_API.transcribe({
        audioBase64,
        mimeType: blob.type || 'audio/webm',
        language
      });
      const text = String(data?.text || '').trim();
      if (!text) {
        setStatus(strings().empty, true);
        return;
      }
      appendTranscript(text);
      clearFailedBlob();
      setStatus(controlFor(targetId).doneText || strings().done);
    } catch (error) {
      const message = String(error?.message || '');
      const status = Number(error?.status || 0);
      // Only treat real server/network failures (not 400 too-short or 415 format
      // errors) as reasons to fall back to the phone's own dictation.
      const isClientError = status >= 400 && status < 500 && status !== 429;
      const serverFailure = !isClientError && !/insecure connection/i.test(message);
      if (serverFailure) {
        // Keep the clip in memory (never on disk) so the doctor can retry on weak Wi-Fi.
        lastFailedBlob = blob;
      } else {
        clearFailedBlob();
      }
      if (serverFailure && deviceSpeechCtor()) {
        serverSpeechCooldownUntil = Date.now() + SERVER_SPEECH_COOLDOWN_MS;
        const isTimeout = status === 504 || /timed? ?out|too long/i.test(message);
        setStatus(isTimeout ? strings().deviceTimeout : strings().deviceReady, true);
        showRetryButton();
      } else {
        setStatus(message || strings().failed, true);
        if (serverFailure) showRetryButton();
      }
    } finally {
      // Immediately clear base64 payload from memory after transcription attempt
      audioBase64 = '';
      chunks = [];
      setBusy(false);
    }
  }

  async function start() {
    if (busy || recorder || recognition) return;
    clearFailedBlob();

    // After a server-side failure, use the phone's own dictation for a short
    // cooldown so the user doesn't ping-pong back into a failing endpoint.
    if (Date.now() < serverSpeechCooldownUntil && deviceSpeechCtor()) {
      startDeviceDictation();
      return;
    }

    const copy = strings();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStatus(copy.unsupported, true);
      return;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
      });
    } catch (error) {
      const denied = error && (error.name === 'NotAllowedError' || error.name === 'SecurityError');
      setStatus(denied ? copy.denied : copy.unsupported, true);
      releaseStream();
      return;
    }

    const mimeType = pickMimeType();
    chunks = [];

    // 32 kbps mono opus is plenty for speech, and a smaller clip uploads a lot
    // faster on a phone's mobile data than the browser's default bitrate.
    const optionCandidates = [];
    if (mimeType) {
      optionCandidates.push({ audioBitsPerSecond: 32000, mimeType });
      optionCandidates.push({ mimeType });
    } else {
      optionCandidates.push({ audioBitsPerSecond: 32000 });
    }
    optionCandidates.push({});

    recorder = null;
    for (const opts of optionCandidates) {
      try {
        recorder = new MediaRecorder(stream, opts);
        break;
      } catch {
        recorder = null;
      }
    }

    if (!recorder) {
      setStatus(copy.unsupported, true);
      releaseStream();
      return;
    }

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunks.push(event.data);
    };

    recorder.onerror = () => {
      recorder = null;
      chunks = [];
      releaseStream();
      setRecording(false);
      setStatus(strings().failed, true);
    };

    recorder.onstop = () => {
      const durationMs = Date.now() - startedAt;
      const type = recorder?.mimeType || mimeType || 'audio/webm';
      recorder = null;
      releaseStream();
      setRecording(false);

      const blob = new Blob(chunks, { type });
      chunks = [];

      if (durationMs < MIN_RECORD_MS || blob.size < MIN_BLOB_BYTES) {
        setStatus(strings().tooShort, true);
        return;
      }

      upload(blob);
    };

    try {
      startedAt = Date.now();
      recorder.start(250);
    } catch {
      recorder = null;
      chunks = [];
      releaseStream();
      setStatus(copy.unsupported, true);
      return;
    }
    setRecording(true);
    setStatus('');
    updateTimer();
    tickId = setInterval(updateTimer, 500);
    guardId = setTimeout(stop, MAX_RECORD_MS);
    startSilenceMonitor();
  }

  function stop() {
    if (!recorder) return;
    stopSilenceMonitor();
    const activeRecorder = recorder;
    if (activeRecorder.state === 'inactive') {
      recorder = null;
      chunks = [];
      releaseStream();
      setRecording(false);
      return;
    }
    try {
      activeRecorder.stop();
    } catch {
      recorder = null;
      chunks = [];
      releaseStream();
      setRecording(false);
    }
  }

  /** Drops the current recording without transcribing (used when leaving the screen). */
  function abort() {
    clearFailedBlob();
    if (recognition) {
      recognition.onresult = null;
      recognition.onend = null;
      recognition.onerror = null;
      try {
        recognition.stop();
      } catch {
        /* already stopped */
      }
      recognition = null;
      busy = false;
      clearAllControls();
      setStatus('');
      return;
    }
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        /* already stopped */
      }
      recorder = null;
    }
    chunks = [];
    releaseStream();
    busy = false;
    clearAllControls();
    setStatus('');
  }

  function toggle() {
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        /* already stopped */
      }
      return;
    }
    if (recorder) stop();
    else start();
  }

  function refreshLabels() {
    if (recorder) return;
    Object.values(CONTROLS).forEach((control) => {
      const title = $(control.titleId);
      if (title) title.textContent = strings().start;
    });
  }

  /** Starts the same recorder from a screen's own microphone button. */
  function bindButton(button, target, label) {
    if (!button || button.dataset.voiceBound === '1') return false;
    button.dataset.voiceBound = '1';
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => {
      if (busy) return;
      if (recorder || recognition) {
        if (targetId === target) {
          toggle();
        } else {
          abort();
          setTarget(target);
          start();
        }
        return;
      }
      const existingBox = $(target);
      if (existingBox && existingBox.value && existingBox.value.trim()) {
        const proceed = window.confirm(strings().replaceConfirm);
        if (!proceed) return;
      }
      setTarget(target);
      toggle();
    });
    return true;
  }

  function bind() {
    if (bound) return;
    const main = bindButton($('btn-voice'), 'patient-input-box', 'Tap to speak');
    const conversation = bindButton(
      $('btn-conversation-mic'),
      'conversation-answer',
      "Tap to speak the patient's answer"
    );
    const question = bindButton(
      $('btn-conversation-question-mic'),
      'conversation-question',
      "Tap to speak the doctor's question"
    );
    if (!main && !conversation && !question) return;
    bound = true;
    refreshLabels();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }

  return {
    toggle,
    start,
    stop,
    abort,
    setTarget,
    refreshLabels,
    isRecording: () => Boolean(recorder || recognition),
    isBusy: () => busy
  };
})();
