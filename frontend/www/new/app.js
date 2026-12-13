const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const SCREENS = [
  ['welcome','Welcome'],['home','Home'],['patients','Patients'],['record','Record'],['processing','Processing'],
  ['summary','Summary'],['followup','Follow-up'],['edit','Edit & PDF'],['history','History'],['doctor','Doctor view'],
  ['settings','Settings'],['states','Empty & offline']
];
const DOCK = ['home','patients','history','settings','doctor','states'];
let current = 'welcome';

$('#index').innerHTML = SCREENS.map(([k,l]) => `<button data-go="${k}" class="h-9 px-3.5 rounded-full text-xs font-bold border border-line bg-white/70 transition">${l}</button>`).join('');
$$('#index button').forEach(b => b.onclick = () => { if (b.dataset.go === 'processing') runProcessing(); else go(b.dataset.go); });

function go(name) {
  if (current === 'record' && name !== 'record' && name !== 'processing') stopRec(true);
  current = name;
  $$('.screen').forEach(s => s.classList.toggle('on', s.dataset.screen === name));
  $$('#index button').forEach(b => {
    const on = b.dataset.go === name;
    b.className = `h-9 px-3.5 rounded-full text-xs font-bold border transition ${on ? 'bg-forest text-cream border-forest' : 'border-line bg-white/70'}`;
  });
  const dock = $('#dock'); const show = DOCK.includes(name);
  dock.style.opacity = show ? 1 : 0; dock.style.transform = show ? 'none' : 'translateY(24px)'; dock.style.pointerEvents = show ? 'auto' : 'none';
  $$('.dk').forEach(b => {
    const on = b.dataset.tab === name || (name === 'doctor' && b.dataset.tab === 'home') || (name === 'states' && b.dataset.tab === 'settings');
    b.classList.toggle('bg-forest', on); b.classList.toggle('text-cream', on); b.classList.toggle('text-muted', !on);
    b.classList.toggle('flex-[1.4]', on); b.querySelector('.lbl').classList.toggle('hidden', !on);
    b.setAttribute('aria-current', on ? 'page' : 'false');
  });
  const sc = $(`.screen[data-screen="${name}"] .scroller`); if (sc) sc.scrollTop = 0;
}
$$('.dk').forEach(b => b.onclick = () => go(b.dataset.tab));

/* Scale phone to fit */
function fit() {
  const w = $('#stage').clientWidth; const s = Math.min(1, w / 414);
  $('#phone').style.transform = `scale(${s})`;
  $('#scaleWrap').style.width = 414 * s + 'px'; $('#scaleWrap').style.height = 868 * s + 'px';
}
addEventListener('resize', fit);

/* Bottom sheet */
function openSheet(open) {
  $('#sheet').style.transform = open ? 'translateY(0)' : 'translateY(100%)';
  $('#sheetScrim').style.opacity = open ? 1 : 0; $('#sheetScrim').style.pointerEvents = open ? 'auto' : 'none';
}

/* Recording */
const wave = $('#wave'); const BARS = 30;
wave.innerHTML = Array.from({length: BARS}, () => '<span class="bar" style="height:6px"></span>').join('');
const bars = $$('.bar', wave);
let recording = false, t0 = 0, raf = 0, silenceTimer = 0;
let patientLang = 'auto';
let patientLangLabel = 'Auto';
let lastPatientTranscript = '';
let activeRecognition = null;

function effectiveLangCode() {
  return patientLang === 'auto' ? (navigator.language || 'en-IN') : patientLang;
}

function updateLangLabels() {
  const rb = $('#readBackLangLabel');
  if (rb) rb.textContent = patientLangLabel;
  const fu = $('#followupLangSub');
  if (fu) fu.textContent = `Doctor · English ⇄ Patient · ${patientLangLabel}`;
}

function applyTranscriptToSummary(text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  lastPatientTranscript = clean;
  const qEl = $('#summaryQuote');
  if (qEl) qEl.textContent = `“${clean}”`;
  const mainEl = $('#summaryMainConcern');
  if (mainEl) mainEl.textContent = clean.slice(0, 90);
}

function useTypedComplaint() {
  const ta = $('#typedComplaint');
  const val = ta ? ta.value.trim() : '';
  if (!val) { toast('Please type the patient complaint first'); return; }
  applyTranscriptToSummary(val);
  runProcessing();
}

function setMic(rec) {
  $('#micWrap').classList.toggle('live', rec);
  $('#micBtn').setAttribute('aria-label', rec ? 'Stop recording' : 'Start recording');
  $('#micBtn').classList.toggle('bg-mint', rec); $('#micBtn').classList.toggle('bg-forest', !rec);
  $('#micIco').innerHTML = rec ? '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>' : '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><path d="M12 18v4"/>';
}
function toggleRec() { recording ? autoStop() : startRec(); }
function startDemo() { setTimeout(() => { if (!recording) startRec(); }, 300); }
function startRec() {
  recording = true; t0 = performance.now(); setMic(true);
  lastPatientTranscript = '';
  const langLabel = patientLang === 'auto' ? 'speaking' : patientLangLabel;
  $('#recState').textContent = `Listening (${langLabel})…`; $('#recState').className = 'text-sm font-bold text-teal h-5';
  $('#liveText').textContent = '';

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    try {
      const rec = new SR();
      rec.lang = effectiveLangCode();
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        let full = '';
        for (let i = 0; i < ev.results.length; i++) {
          full += ev.results[i][0].transcript + ' ';
        }
        full = full.trim();
        if (full) {
          lastPatientTranscript = full;
          $('#liveText').textContent = `“${full}”`;
        }
      };
      rec.onerror = (ev) => {
        if (ev && ev.error === 'not-allowed') {
          toast('Allow microphone permission to record speech');
        }
      };
      rec.start();
      activeRecognition = rec;
    } catch (_) { /* continue timer + wave animation */ }
  }

  const loop = (now) => {
    const el = (now - t0) / 1000;
    const s = Math.floor(el); $('#timer').textContent = `00:${String(Math.min(s,59)).padStart(2,'0')}`;
    bars.forEach((b, i) => { const h = 8 + Math.abs(Math.sin(now / 160 + i * .55) * Math.cos(now / 410 + i * .2)) * 54; b.style.height = h + 'px'; });
    if (recording) raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
}
function beginSilence() {
  $('#recState').textContent = 'Auto-stopping on silence…'; $('#recState').className = 'text-sm font-bold text-amber h-5';
  $('#micWrap').classList.remove('live');
  const ring = $('#silenceRing'), arc = $('#silenceArc'); ring.style.opacity = 1;
  arc.style.transition = 'none'; arc.style.strokeDashoffset = 440; arc.getBoundingClientRect();
  arc.style.transition = 'stroke-dashoffset 1.8s linear'; arc.style.strokeDashoffset = 0;
  silenceTimer = setTimeout(autoStop, 1900);
}
function autoStop() {
  stopRec(false);
  if (lastPatientTranscript) {
    applyTranscriptToSummary(lastPatientTranscript);
  }
  runProcessing();
}
function stopRec(reset) {
  recording = false; cancelAnimationFrame(raf); clearTimeout(silenceTimer); silenceTimer = 0; setMic(false);
  if (activeRecognition) {
    try { activeRecognition.stop(); } catch (_) {}
    activeRecognition = null;
  }
  $('#silenceRing').style.opacity = 0; bars.forEach(b => b.style.height = '6px');
  if (reset !== false) { $('#recState').textContent = 'Tap the mic and hand the phone over'; $('#recState').className = 'text-sm font-bold text-muted h-5'; }
  if (reset === true) { $('#timer').textContent = '00:00'; $('#liveText').textContent = ''; }
}

/* Processing */
let procTimers = [];
const CHECK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FAF6F0" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
const SPIN = '<span class="w-4 h-4 rounded-full border-2 border-mint border-t-transparent spin"></span>';
function runProcessing() {
  procTimers.forEach(clearTimeout); procTimers = [];
  go('processing');
  const steps = $$('#steps .step');
  steps.forEach(s => { const d = $('.dot', s); d.innerHTML = ''; d.className = 'dot w-10 h-10 rounded-full bg-white border-2 border-line grid place-items-center z-10 transition-all'; s.style.opacity = .45; });
  steps.forEach((s, i) => {
    procTimers.push(setTimeout(() => { s.style.opacity = 1; const d = $('.dot', s); d.innerHTML = SPIN; d.classList.replace('border-line', 'border-mint'); }, 300 + i * 1100));
    procTimers.push(setTimeout(() => { const d = $('.dot', s); d.innerHTML = CHECK; d.className = 'dot w-10 h-10 rounded-full bg-forest border-2 border-forest grid place-items-center z-10 transition-all scale-110'; setTimeout(() => d.classList.remove('scale-110'), 180); }, 1200 + i * 1100));
  });
  procTimers.push(setTimeout(() => { if (current === 'processing') go('summary'); }, 3900));
}

/* Traceability */
$$('#cards .card').forEach(c => c.onclick = () => { const on = c.classList.contains('trace-on'); $$('#cards .card').forEach(x => x.classList.remove('trace-on')); if (!on && c.querySelector('.src')) c.classList.add('trace-on'); });

/* Patient confirmed */
let confirmed = false;
function toggleConfirm() {
  confirmed = !confirmed; const b = $('#confirmBtn'), d = $('#confirmDot');
  b.setAttribute('aria-pressed', confirmed);
  b.className = `h-12 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-all ${confirmed ? 'bg-forest text-cream border-2 border-forest' : 'border-2 border-dashed border-line'}`;
  d.className = `w-6 h-6 rounded-full grid place-items-center transition-all ${confirmed ? 'bg-mint scale-110' : 'border-2 border-line'}`;
  d.innerHTML = confirmed ? CHECK.replace('#FAF6F0', '#0D5C50').replace('18','14').replace('18','14') : '';
  $('#confirmLbl').textContent = confirmed ? 'Patient confirmed · 10:21' : 'Patient confirmed?';
  setTimeout(() => d.classList.remove('scale-110'), 200);
}

/* AI chips — tap to ask */
$$('#aiChips button').forEach(b => b.onclick = () => { $('#docQ').value = `Do you have ${b.textContent.toLowerCase()}?`; go('followup'); });

/* Switches */
function bindSwitch(el, fn) { el.onclick = () => { const v = el.getAttribute('aria-checked') !== 'true'; el.setAttribute('aria-checked', v); fn(v); }; }
bindSwitch($('#rfToggle'), v => { $('#redflag').classList.toggle('hidden', !v); $('#safeNote').classList.toggle('hidden', v); go('summary'); });
bindSwitch($('#demoToggle'), v => $('#demoBanner').classList.toggle('hidden', !v));
bindSwitch($('#offToggle'), v => { $('#offBanner').classList.toggle('hidden', !v); toast(v ? 'Offline — recording still works' : 'Back online · 2 drafts synced'); });
bindSwitch($('#accToggle'), v => { $('#sharePdf').disabled = !v; });
$$('[data-mode]').forEach(s => bindSwitch(s, v => $('#phone').classList.toggle(s.dataset.mode, v)));
$$('.seg').forEach(seg => $$('button', seg).forEach(b => b.addEventListener('click', () => {
  $$('button', seg).forEach(x => x.classList.remove('bg-forest', 'text-cream')); b.classList.add('bg-forest', 'text-cream');
  if (b.dataset.ts) { $('#phone').classList.remove('ts-s','ts-m','ts-l'); $('#phone').classList.add(b.dataset.ts); }
})));
$$('#langPills button').forEach(b => b.onclick = () => {
  $$('#langPills button').forEach(x => { x.classList.remove('bg-forest','text-cream'); x.setAttribute('aria-selected','false'); });
  b.classList.add('bg-forest','text-cream'); b.setAttribute('aria-selected','true');
  patientLang = b.dataset.lang || 'auto';
  patientLangLabel = b.textContent.trim();
  updateLangLabels();
});

/* Toast + small actions */
function toast(m) { const t = $('#toast'); t.textContent = m; t.style.opacity = 1; clearTimeout(t._h); t._h = setTimeout(() => t.style.opacity = 0, 1800); }
function flash(b, m) { const s = b.querySelector('span'); const o = s.textContent; s.textContent = m; toast('Summary copied in English'); setTimeout(() => s.textContent = o, 1400); }
function getSummaryShareText() {
  const concern = ($('#summaryMainConcern')?.textContent || '').trim();
  const quote = ($('#summaryQuote')?.textContent || '').trim();
  return `VoiceCare Summary\n\nMain concern: ${concern}\nPatient's exact words: ${quote}`;
}
function copySummary(btn) {
  const txt = getSummaryShareText();
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(txt).then(() => flash(btn, 'Copied')).catch(() => flash(btn, 'Copied'));
  } else {
    flash(btn, 'Copied');
  }
}
function shareSummary() {
  const txt = getSummaryShareText();
  const capShare = window.Capacitor?.Plugins?.Share;
  if (capShare?.share) {
    capShare.share({ title: 'VoiceCare Summary', text: txt, dialogTitle: 'Share summary' }).catch(() => toast('Share cancelled'));
    return;
  }
  if (navigator.share) {
    navigator.share({ title: 'VoiceCare Summary', text: txt }).catch(() => {});
    return;
  }
  window.print();
}
let rev = 9;
function markReviewed(b, queue) {
  if (b.dataset.done) return; b.dataset.done = 1;
  b.querySelector('span').textContent = 'Reviewed';
  b.className = 'h-12 rounded-full bg-mint/20 text-forest text-sm font-bold flex items-center justify-center gap-2' + (queue ? '' : ' h-14');
  if (queue) { const li = b.closest('.q'); li.classList.add('reviewed-out'); rev++; $('#revCount').textContent = rev; }
  toast('Marked reviewed');
}

/* Real TTS & Follow-up chat */
function speakText(text, langCode, btn, idleLabel) {
  const clean = String(text || '').replace(/[“”"]/g, '').trim();
  if (!clean) { toast('Nothing to read aloud yet'); return; }
  if (!('speechSynthesis' in window)) { toast('Read aloud is not supported on this device'); return; }
  if (window.speechSynthesis.speaking) {
    window.speechSynthesis.cancel();
    if (btn && btn.querySelector('span')) btn.querySelector('span').textContent = idleLabel;
    return;
  }
  const utter = new SpeechSynthesisUtterance(clean);
  utter.lang = langCode || 'en-IN';
  const span = btn ? btn.querySelector('span') : null;
  if (span) span.textContent = 'Playing…';
  utter.onend = () => { if (span) span.textContent = idleLabel; };
  utter.onerror = () => { if (span) span.textContent = idleLabel; toast('Could not play voice on this device'); };
  window.speechSynthesis.speak(utter);
}

function readBackPatient(btn) {
  const txt = lastPatientTranscript || ($('#summaryQuote') ? $('#summaryQuote').textContent : '');
  speakText(txt, effectiveLangCode(), btn, 'Tap to hear');
}

function readSummaryAloud(btn) {
  const txt = ($('#summaryMainConcern') ? $('#summaryMainConcern').textContent : '') || lastPatientTranscript;
  speakText(txt, 'en-IN', btn, 'Read aloud');
}

function playTTS(btn) {
  const p = btn ? btn.closest('div')?.querySelector('p') : null;
  const txt = p ? p.textContent : '';
  speakText(txt, effectiveLangCode(), btn, 'Tap to hear');
}

function escHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function appendDoctorMsg(q) {
  const clean = String(q || '').trim();
  if (!clean) return;
  $('#chat').insertAdjacentHTML('beforeend', `
    <div class="self-end max-w-[85%] flex flex-col items-end gap-1 rise">
      <span class="text-[11px] font-bold text-muted">Doctor · English</span>
      <div class="rounded-3xl rounded-br-lg bg-forest text-cream px-4 py-3 text-[15px] leading-relaxed flex flex-col gap-2">
        <p>${escHtml(clean)}</p>
        <button data-act="playTTS(this)" class="self-end h-9 px-3 rounded-full bg-cream/20 text-cream font-bold text-xs flex items-center gap-1.5"><i data-lucide="volume-2" class="i-sm"></i><span>Tap to hear</span></button>
      </div>
    </div>`);
  lucide.createIcons(); scrollChat();
}

function appendPatientMsg(text, langLabel) {
  const clean = String(text || '').trim();
  if (!clean) return;
  $('#chat').insertAdjacentHTML('beforeend', `
    <div class="max-w-[90%] flex flex-col gap-1 rise">
      <span class="text-[11px] font-bold text-muted">Patient · ${escHtml(langLabel || patientLangLabel)}</span>
      <div class="rounded-3xl rounded-bl-lg bg-mist px-4 py-3 flex flex-col gap-2">
        <p class="font-kn text-base text-ink font-semibold leading-relaxed">${escHtml(clean)}</p>
        <button data-act="playTTS(this)" class="self-start h-9 px-3 rounded-full bg-paper text-forest font-bold text-xs flex items-center gap-1.5"><i data-lucide="volume-2" class="i-sm"></i><span>Tap to hear</span></button>
      </div>
    </div>`);
  lucide.createIcons(); scrollChat();
}

function sendQ() {
  const q = $('#docQ').value.trim();
  if (!q) { toast('Type or speak a question first'); return; }
  appendDoctorMsg(q);
  $('#docQ').value = '';
}

function sendPatientTyped() {
  const txt = $('#docQ').value.trim();
  if (!txt) { toast('Type the patient reply first'); return; }
  appendPatientMsg(txt, patientLangLabel);
  $('#docQ').value = '';
}

function listenOnce(langCode, btnId, idleLabel, onText) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Voice input not supported — please type instead'); return; }
  const btn = document.getElementById(btnId);
  const span = btn ? btn.querySelector('span') : null;
  if (span) span.textContent = 'Listening…';
  try {
    const rec = new SR();
    rec.lang = langCode;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript || '';
      if (text) onText(text);
    };
    rec.onerror = () => toast('Could not hear speech — try again or type');
    rec.onend = () => { if (span) span.textContent = idleLabel; };
    rec.start();
  } catch (_) {
    if (span) span.textContent = idleLabel;
    toast('Could not start microphone');
  }
}

function doctorSpeak() {
  listenOnce('en-IN', 'docSpeakBtn', 'Doctor speaks', (text) => appendDoctorMsg(text));
}

function patientSpeak() {
  listenOnce(effectiveLangCode(), 'patSpeakBtn', 'Patient answers', (text) => appendPatientMsg(text, patientLangLabel));
}

function patientAnswer() { patientSpeak(); }
function scrollChat() { const s = $('#chatScroll'); s.scrollTo({ top: s.scrollHeight, behavior: 'smooth' }); }

/* History */
const SYM = [['All',12],['Fever',5],['Headache',3],['Cough',4],['Cold',3],['Body ache',2],['Stomach pain',2],['Vomiting',1],['Chest pain',1],['Dizziness',2],['Breathlessness',1],['Joint pain',1]];
const VISITS = [
  { n:'Lakshmi Devi', m:'67F', i:'LD', t:'Today 10:31', s:['Chest pain','Dizziness'], red:true },
  { n:'Ramesh Gowda', m:'42M', i:'RG', t:'Today 10:18', s:['Fever','Cough','Headache'] },
  { n:'Priya Sharma', m:'29F', i:'PS', t:'Today 09:52', s:['Headache','Dizziness'] },
  { n:'Mohammed Irfan', m:'35M', i:'MI', t:'Yesterday', s:['Fever','Body ache','Cold'] },
  { n:'Arjun Kumar', m:'8M', i:'AK', t:'Yesterday', s:['Fever','Cough','Cold'] },
  { n:'Selvi Murugan', m:'51F', i:'SM', t:'9 Dec', s:['Joint pain','Body ache'] },
  { n:'Venkatesh Reddy', m:'60M', i:'VR', t:'8 Dec', s:['Breathlessness','Cough'] },
  { n:'Fatima Begum', m:'33F', i:'FB', t:'7 Dec', s:['Stomach pain','Vomiting'] },
];
let sym = 'All';
function renderHist() {
  $('#symTabs').innerHTML = SYM.map(([k,c]) => `<button role="tab" aria-selected="${k===sym}" data-s="${k}" class="h-10 px-3.5 rounded-full whitespace-nowrap text-sm font-bold flex items-center gap-1.5 border ${k===sym ? 'bg-forest text-cream border-forest' : 'bg-white border-line'}">${k}<span class="tnum text-xs ${k===sym ? 'text-mint' : 'text-muted'}">${c}</span></button>`).join('');
  $$('#symTabs button').forEach(b => b.onclick = () => { sym = b.dataset.s; renderHist(); });
  const list = VISITS.filter(v => sym === 'All' || v.s.includes(sym)).sort((a,b) => (b.red?1:0) - (a.red?1:0));
  $('#histList').innerHTML = list.length ? list.map(v => `
    <li><button data-act="go('summary')" class="w-full text-left rounded-2xl bg-white border border-line ${v.red ? 'border-l-4 border-l-coral' : ''} p-3.5 flex items-center gap-3 rise">
      <span class="w-10 h-10 rounded-full ${v.red ? 'bg-coralbg text-coral' : 'bg-mist text-forest'} grid place-items-center text-xs font-extrabold">${v.i}</span>
      <span class="flex-1 min-w-0"><span class="flex items-center gap-2"><span class="text-sm font-bold">${v.n} · ${v.m}</span>${v.red ? '<span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-coralbg text-coral">RED FLAG</span>' : ''}</span>
      <span class="mt-1 flex flex-wrap gap-1">${v.s.map(x => `<span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${x===sym ? 'bg-forest text-cream' : 'bg-cream text-muted'}">${x}</span>`).join('')}</span></span>
      <span class="text-[11px] text-muted font-semibold tnum whitespace-nowrap">${v.t}</span>
    </button></li>`).join('') : '';
}
renderHist();

/* FAQ */
const FAQ = [
  ['Does VoiceCare diagnose or prescribe?','Never. It only organises what the patient said into English. Clinical decisions stay with you.'],
  ['Which languages are supported?','Kannada, Hindi, Tamil, Telugu, English — and mixed speech like Kanglish or Hinglish.'],
  ['Where does the audio go?','Audio is cleared right after transcription. Drafts stay encrypted on this device.'],
  ['What are the amber suggestions?','AI ideas of what to ask next. They are never added to the patient’s words unless the patient confirms.'],
  ['When does the red-flag strip appear?','Only when an emergency sign is affirmatively stated. “chest pain illa” is read as denied.'],
  ['Does it work offline?','Yes. Record anytime; drafts process automatically once you’re back online.'],
];
$('#faq').innerHTML = FAQ.map(([q,a]) => `<details class="group px-4"><summary class="py-3.5 flex items-center justify-between gap-3 text-sm font-bold">${q}<i data-lucide="chevron-down" class="chev i-sm text-muted transition"></i></summary><p class="pb-4 -mt-1 text-sm text-muted leading-relaxed">${a}</p></details>`).join('');

/* Live ping */
setInterval(() => { const p = 160 + Math.round(Math.random() * 45); $('#ping').textContent = p + 'ms'; }, 2500);

lucide.createIcons();
fit();
go('welcome');

/* CSP-safe dispatcher for data-act attributes */
function parseArgs(raw, el) {
  if (!raw || !raw.trim()) return [];
  return raw.split(',').map((a) => {
    a = a.trim();
    if (a === 'this') return el;
    if (a === 'true') return true;
    if (a === 'false') return false;
    if ((a.startsWith("'") && a.endsWith("'")) || (a.startsWith('"') && a.endsWith('"'))) {
      return a.slice(1, -1);
    }
    return a;
  });
}

function runAct(act, el) {
  String(act).split(';').forEach((part) => {
    part = part.trim();
    if (!part) return;
    const m = part.match(/^([A-Za-z_$][\w$]*)\((.*)\)$/);
    if (!m) return;
    const fn = window[m[1]];
    if (typeof fn === 'function') fn.apply(null, parseArgs(m[2], el));
  });
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  e.preventDefault();
  runAct(el.dataset.act, el);
});
