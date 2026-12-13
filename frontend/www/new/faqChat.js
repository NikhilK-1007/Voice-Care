/* VoiceCare Help & FAQs chatbot: offline, client-side FAQ matching with safety guards. */
(function () {
  var STORE_KEY = 'voicecare_faq_chat_v1';
  var TYPING_MS = 750;

  var FAQS = [
    {
      id: 'use',
      q: 'How do I use VoiceCare?',
      a: '- **1. Start:** Continue in **Guest Mode** or sign in with Email / Google.\n- **2. Add a patient:** Open **Patients** and add the patient\'s details (name, age, gender, allergies).\n- **3. Record or type:** Go to **Record**, tap the mic, and capture the patient\'s complaint in their own language.\n- **4. Review & share:** Tap **Generate Summary**, check or edit the English 8-section summary, and tap **Share PDF**.',
      kw: { 'use': 1, 'using': 1, 'start': 1, 'begin': 1, 'guide': 1.5, 'tutorial': 2, 'walkthrough': 2, 'first time': 2, 'kaise use': 1.5, 'chalaye': 2, 'chalau': 2, 'chalana': 2, 'how to use': 1.5, 'get started': 2, 'getting started': 2, 'steps': 1, 'help': 0.5, 'add patient': 2, 'add a patient': 2, 'guest': 1.5, 'sign in': 1, 'login': 1 }
    },
    {
      id: 'features',
      q: 'What features does VoiceCare have?',
      a: '- **In-app voice recording** in any Indian language (including Hinglish & Kanglish)\n- **English 8-section summary** plus separate AI suggestions of symptoms to ask about\n- **Follow-up chat** to ask extra questions in the patient\'s language with read-aloud\n- **Edit & Confirm** gate before sharing\n- **Offline PDF export** and native Android Share sheet\n- **Patient records, History & Doctor View** with symptom tabs and review queue\n- **Privacy & Security**: audio is not saved on the server, and patient cards stay on your phone',
      kw: { 'features': 2.5, 'feature': 2.5, 'what does it do': 2.5, 'what can it do': 2.5, 'capabilities': 2.5, 'capability': 2.5, 'overview': 2.5, 'about': 1.5, 'functions': 2, 'kya karta': 2, 'kya kar sakta': 2, 'follow up': 1.5, 'doctor view': 2, 'history': 1.5 }
    },
    {
      id: 'record',
      q: 'How do I record a patient?',
      a: 'Open **Record** and tap the big microphone. Speak normally in the patient\'s own words. The recording stops by itself after a short pause, or you can tap the mic again. You can also type the complaint. Then tap **Generate Summary**.',
      kw: { 'record': 2.5, 'recording': 2.5, 'mic': 2.5, 'microphone': 2.5, 'speak': 2, 'voice': 2, 'audio recording': 2.5, 'stop': 1.5, 'awaz': 2.5, 'awaaz': 2.5, 'bolna': 2.5, 'bolu': 2, 'bole': 1.5, 'type complaint': 2, 'complaint': 1.5, 'generate summary': 1.5 }
    },
    {
      id: 'languages',
      q: 'Which languages are supported?',
      a: 'The app menu is in English, हिन्दी and ಕನ್ನಡ. A patient can speak or type in any Indian language, including mixed speech such as Hinglish or Kanglish. The doctor always gets the summary in English.',
      kw: { 'language': 3, 'languages': 3, 'hindi': 3, 'kannada': 3, 'hinglish': 3, 'kanglish': 3, 'tamil': 3, 'telugu': 3, 'marathi': 3, 'bengali': 3, 'malayalam': 3, 'gujarati': 3, 'english': 2, 'bhasha': 3, 'bhasa': 3, 'translate': 3, 'translation': 3, 'हिन्दी': 3, 'हिंदी': 3, 'ಕನ್ನಡ': 3 }
    },
    {
      id: 'edit',
      q: 'How do I edit a summary?',
      a: 'On the summary screen, tap **Edit summary**. Change any section, then tap **Save changes**. The **Original words** tab always keeps what the patient actually said. If the text is wrong, go back and tap **Regenerate**.',
      kw: { 'edit': 3, 'editing': 3, 'change': 2, 'correct': 2, 'correction': 2, 'mistake': 2, 'wrong': 1.5, 'regenerate': 3, 'original words': 3, 'save changes': 3, 'save': 1, 'update': 1.5, 'modify': 2.5, 'fix summary': 3, 'badalna': 3, 'badlu': 3, 'badle': 2.5 }
    },
    {
      id: 'share',
      q: 'How do I share a summary with a doctor?',
      a: 'Open the saved visit, then tap **Share PDF**. The app makes a clean PDF and opens the phone\'s share sheet, so you can send it on WhatsApp, email or save it to Files.',
      kw: { 'share': 3, 'sharing': 3, 'pdf': 3, 'whatsapp': 3, 'email': 2, 'mail': 1.5, 'export': 3, 'send': 2.5, 'download': 2.5, 'files': 2, 'print': 2, 'bhejna': 3, 'bheju': 3, 'bheje': 2.5 }
    },
    {
      id: 'privacy',
      q: 'Is my patient data private?',
      a: 'The recording is sent over HTTPS and the audio is not kept on the server. Visits stay on this phone. They go to the cloud only when you sign in with an account. Prescriptions and photos stay on this phone. VoiceCare never diagnoses and never prescribes.',
      kw: { 'privacy': 3, 'private': 3, 'data': 2, 'security': 3, 'secure': 3, 'cloud': 2.5, 'https': 3, 'safe': 2.5, 'safety of data': 3, 'audio saved': 3, 'audio stored': 3, 'stored': 2, 'store': 1.5, 'dpdp': 3, 'surakshit': 3, 'confidential': 3, 'encrypted': 2.5, 'encryption': 2.5, 'leak': 2.5, 'server': 1.5 }
    },
    {
      id: 'offline',
      q: 'Does it work offline?',
      a: 'You can still type or record, and your words are saved as a draft. The AI summary needs the internet. Words already spoken aloud are cached on the phone, so **Read aloud** still works with no network. A saved visit that could not reach the cloud uploads by itself when the network returns.',
      kw: { 'offline': 3, 'internet': 3, 'without internet': 3.5, 'no internet': 3.5, 'network': 3, 'wifi': 3, 'wi fi': 3, 'data pack': 3, 'draft': 2.5, 'read aloud': 3, 'sync': 2.5, 'cache': 2.5, 'cached': 2.5, 'connection': 2.5, 'net nahi': 3.5, 'signal': 2 }
    }
  ];

  var STOPWORDS = ('a an the i me my we you your it its is are am was be do does did can could should would will to of in on at for with and or but how what which who when where why this that there here please tell about hi hello hey ok okay voicecare app application kaise kya hai hain ho ka ki ke ko me mein se par pe karu karun kare karna karein mujhe main hum aap ye yeh wo woh kaun kab kahan kyun bhi toh to na nahi haan ji').split(' ');
  var STOP = {};
  STOPWORDS.forEach(function (w) { STOP[w] = true; });
  // Keywords that also double as stopwords must still be matchable.
  ['about', 'use', 'start'].forEach(function (w) { delete STOP[w]; });

  var EMERGENCY_RE = /\b(chest pain|chest me dard|seene me dard|seene mein dard|heart attack|cardiac arrest|can'?t breathe|cannot breathe|can not breathe|unable to breathe|not breathing|difficulty breathing|trouble breathing|short(ness)? of breath|saans nahi|saans nahin|sans nahi|unconscious|not responding|unresponsive|fainted|passed out|behosh|heavy bleeding|bleeding heavily|severe bleeding|lot of blood|bahut khoon|stroke|seizure|convulsion|fits aa|suicid\w*|kill myself|overdose|poison|zeher|choking|snake ?bite|severe burn|accident\b|road accident)/i;
  var MED_HARD_RE = /\b(diagnos\w*|prescribe\w*|dosage|dose|doses|which medicine|what medicine|which tablet|what tablet|kaunsi dawa\w*|kaun si dawa\w*|treatment for|cure for|how to treat|how do i treat|what should i take)\b/i;
  var MED_SOFT_RE = /\b(fever|bukhar|bukhaar|medicine|medicines|medication|dawai|dawa|tablet|tablets|syrup|injection|paracetamol|ibuprofen|antibiotic\w*|mg|cough|khansi|cold|headache|sir dard|stomach ache|pet dard|vomit\w*|ulti|diarrh\w*|loose motion|diabetes|sugar level|blood pressure|bp|infection|rash|allergy reaction|pregnan\w*|cancer|covid|dengue|malaria|typhoid|pain)\b/i;

  var MSG_WELCOME = 'Hi! I\'m the **VoiceCare Help** assistant. I can explain how to use the app.\n\nPick a question below, or type your own — English or Hinglish both work.';
  var MSG_FALLBACK = 'Sorry, I don\'t have information on that yet. I can only answer questions about how VoiceCare works.\n\nHere is what I can help with:';
  var MSG_MEDICAL = 'I can\'t diagnose conditions or suggest medicines or dosages — **VoiceCare never diagnoses and never prescribes.**\n\nPlease consult a qualified healthcare professional for medical advice. In an emergency, call **108** or **112**.';
  var MSG_EMERGENCY = '**This sounds like an emergency. Please call 108 or 112 right now.**\n\n- Call **108** for an ambulance\n- Call **112** for all emergency services\n\nDo not wait for the app — get help immediately.';

  var state = { messages: [], busy: false, lastSent: { text: '', at: 0 }, open: false };
  var els = {};

  function $(id) { return document.getElementById(id); }

  function normalize(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[’`]/g, "'")
      .replace(/[^\p{L}\p{M}\p{N}'\s]/gu, ' ')
      .replace(/'/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function editDistance(a, b) {
    var m = a.length, n = b.length;
    if (Math.abs(m - n) > 2) return 3;
    var d = [];
    for (var i = 0; i <= m; i++) { d[i] = [i]; }
    for (var j = 0; j <= n; j++) { d[0][j] = j; }
    for (i = 1; i <= m; i++) {
      for (j = 1; j <= n; j++) {
        var cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
      }
    }
    return d[m][n];
  }

  function tokenMatches(token, kw) {
    if (token === kw) return 1;
    if (token.length < 4 || kw.length < 4) return 0;
    if (token.length >= 5 && kw.indexOf(token) === 0) return 0.8;
    if (kw.length >= 4 && token.indexOf(kw) === 0 && token.length - kw.length <= 3) return 0.9;
    var dist = editDistance(token, kw);
    var allowed = kw.length >= 7 ? 2 : 1;
    return dist <= allowed ? 0.8 : 0;
  }

  function scoreFaq(faq, norm, tokens) {
    var padded = ' ' + norm + ' ';
    var used = {};
    var score = 0;
    Object.keys(faq.kw).forEach(function (kw) {
      if (kw.indexOf(' ') === -1) return;
      if (padded.indexOf(' ' + kw + ' ') !== -1) {
        score += faq.kw[kw];
        kw.split(' ').forEach(function (w) { used[w] = true; });
      }
    });
    tokens.forEach(function (tok) {
      if (used[tok]) return;
      var best = 0;
      Object.keys(faq.kw).forEach(function (kw) {
        if (kw.indexOf(' ') !== -1) return;
        var m = tokenMatches(tok, kw);
        if (m) best = Math.max(best, faq.kw[kw] * m);
      });
      score += best;
    });
    return score;
  }

  function findFaq(text) {
    var norm = normalize(text);
    var exact = FAQS.filter(function (f) { return normalize(f.q) === norm; })[0];
    if (exact) return { faq: exact, score: 99 };
    var tokens = norm.split(' ').filter(function (t) { return t && !STOP[t]; });
    var best = null, bestScore = 0;
    FAQS.forEach(function (f) {
      var s = scoreFaq(f, norm, tokens);
      if (s > bestScore) { bestScore = s; best = f; }
    });
    return bestScore >= 1 ? { faq: best, score: bestScore } : { faq: null, score: 0 };
  }

  function classify(text) {
    var norm = normalize(text);
    if (EMERGENCY_RE.test(norm) || EMERGENCY_RE.test(String(text))) return { kind: 'emergency' };
    var match = findFaq(text);
    if (MED_HARD_RE.test(norm)) return { kind: 'medical' };
    if (MED_SOFT_RE.test(norm) && match.score < 2.5) return { kind: 'medical' };
    if (match.faq) return { kind: 'answer', faq: match.faq };
    return { kind: 'fallback' };
  }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function botMessage(kind, faq) {
    var text = kind === 'welcome' ? MSG_WELCOME
      : kind === 'fallback' ? MSG_FALLBACK
      : kind === 'medical' ? MSG_MEDICAL
      : kind === 'emergency' ? MSG_EMERGENCY
      : faq.a;
    return { id: uid(), role: 'bot', kind: kind, faqId: faq ? faq.id : null, text: text, ts: Date.now() };
  }

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state.messages.slice(-200))); } catch (_) { /* ignore */ }
  }

  function load() {
    try {
      var data = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
      if (Array.isArray(data) && data.length) return data;
    } catch (_) { /* ignore */ }
    return null;
  }

  function resetThread() {
    state.messages = [botMessage('welcome')];
    state.busy = false;
    save();
    render();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function inline(s) {
    return escapeHtml(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  }

  function markdown(text) {
    var out = [], list = null;
    String(text).split('\n').forEach(function (line) {
      var m = line.match(/^\s*[-*]\s+(.*)$/);
      if (m) {
        if (!list) { list = []; }
        list.push('<li>' + inline(m[1]) + '</li>');
        return;
      }
      if (list) { out.push('<ul>' + list.join('') + '</ul>'); list = null; }
      if (line.trim()) out.push('<p>' + inline(line) + '</p>');
    });
    if (list) out.push('<ul>' + list.join('') + '</ul>');
    return out.join('');
  }

  function plainText(text) {
    return String(text).replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\s*[-*]\s+/gm, '• ');
  }

  function timeLabel(ts) {
    try { return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; }
  }

  var ICON_COPY = '<svg class="icon icon-sm" aria-hidden="true"><use href="#i-copy"></use></svg>';
  var ICON_CHECK = '<svg class="icon icon-sm" aria-hidden="true"><use href="#i-check"></use></svg>';

  function faqButtonsHtml(list, compact) {
    return '<div class="faqc-options' + (compact ? ' is-compact' : '') + '" data-testid="' + (compact ? 'faq-quick-replies' : 'faq-options-list') + '">' +
      list.map(function (f) {
        return '<button type="button" class="' + (compact ? 'faqc-chip' : 'faqc-option') + '" data-faq-id="' + f.id + '" data-testid="faq-' + (compact ? 'chip' : 'option') + '-' + f.id + '">' +
          '<span>' + escapeHtml(f.q) + '</span>' +
          (compact ? '' : '<svg class="icon icon-sm" aria-hidden="true"><use href="#i-chevron"></use></svg>') +
          '</button>';
      }).join('') + '</div>';
  }

  function extrasHtml(msg) {
    if (msg.kind === 'emergency') {
      return '<div class="faqc-call-row">' +
        '<a class="faqc-call" href="tel:108" data-testid="faq-call-108"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-phone"></use></svg>Call 108</a>' +
        '<a class="faqc-call" href="tel:112" data-testid="faq-call-112"><svg class="icon icon-sm" aria-hidden="true"><use href="#i-phone"></use></svg>Call 112</a>' +
        '</div>';
    }
    if (msg.kind === 'welcome' || msg.kind === 'fallback') return faqButtonsHtml(FAQS, false);
    return faqButtonsHtml(FAQS.filter(function (f) { return f.id !== msg.faqId; }), true);
  }

  function messageHtml(msg, isLastBot) {
    if (msg.role === 'user') {
      return '<div class="faqc-row is-user" data-testid="faq-msg-user">' +
        '<div class="faqc-bubble is-user"><p>' + escapeHtml(msg.text) + '</p></div>' +
        '<span class="faqc-time">' + timeLabel(msg.ts) + '</span></div>';
    }
    var tone = msg.kind === 'emergency' ? ' is-emergency' : msg.kind === 'medical' ? ' is-medical' : '';
    return '<div class="faqc-row is-bot" data-testid="faq-msg-bot" data-kind="' + msg.kind + '">' +
      '<div class="faqc-bubble is-bot' + tone + '">' + markdown(msg.text) + '</div>' +
      '<div class="faqc-meta"><span class="faqc-time">' + timeLabel(msg.ts) + '</span>' +
      (msg.kind === 'welcome' ? '' : '<button type="button" class="faqc-copy" data-copy-id="' + msg.id + '" data-testid="faq-copy-btn" aria-label="Copy answer">' + ICON_COPY + '<span>Copy</span></button>') +
      '</div>' +
      (isLastBot || msg.kind === 'emergency' ? extrasHtml(msg) : '') +
      '</div>';
  }

  function render() {
    if (!els.thread) return;
    var lastBotIdx = -1;
    state.messages.forEach(function (m, i) { if (m.role === 'bot') lastBotIdx = i; });
    var html = state.messages.map(function (m, i) { return messageHtml(m, i === lastBotIdx && !state.busy); }).join('');
    if (state.busy) {
      html += '<div class="faqc-row is-bot" data-testid="faq-typing-indicator"><div class="faqc-bubble is-bot faqc-typing" aria-label="Assistant is typing"><span></span><span></span><span></span></div></div>';
    }
    els.thread.innerHTML = html;
    updateSendState();
    scrollToBottom();
  }

  function scrollToBottom() {
    requestAnimationFrame(function () {
      els.scroller.scrollTop = state.messages.length <= 1 ? 0 : els.scroller.scrollHeight;
    });
  }

  function updateSendState() {
    if (!els.send) return;
    els.send.disabled = state.busy || !els.input.value.trim();
  }

  function pushUser(text) {
    state.messages.push({ id: uid(), role: 'user', text: text, ts: Date.now() });
  }

  function askFaq(id) {
    if (state.busy) return;
    var faq = FAQS.filter(function (f) { return f.id === id; })[0];
    if (!faq) return;
    pushUser(faq.q);
    state.messages.push(botMessage('answer', faq));
    save();
    render();
  }

  function sendText() {
    var raw = els.input.value.replace(/\s+$/g, '');
    var text = raw.trim();
    if (!text || state.busy) return;
    var now = Date.now();
    if (text.toLowerCase() === state.lastSent.text && now - state.lastSent.at < 2000) return;
    state.lastSent = { text: text.toLowerCase(), at: now };
    els.input.value = '';
    autoGrow();
    pushUser(text.slice(0, 500));
    var result = classify(text);
    var reply = botMessage(result.kind, result.faq);
    if (result.kind === 'emergency') {
      state.messages.push(reply);
      save();
      render();
      return;
    }
    state.busy = true;
    save();
    render();
    setTimeout(function () {
      reply.ts = Date.now();
      state.messages.push(reply);
      state.busy = false;
      save();
      render();
    }, TYPING_MS);
  }

  function copyText(text, btn) {
    var done = function () {
      btn.classList.add('is-copied');
      btn.innerHTML = ICON_CHECK + '<span>Copied</span>';
      setTimeout(function () {
        btn.classList.remove('is-copied');
        btn.innerHTML = ICON_COPY + '<span>Copy</span>';
      }, 1500);
    };
    var fallback = function () {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (_) { /* ignore */ }
      document.body.removeChild(ta);
      done();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
  }

  function autoGrow() {
    els.input.style.height = 'auto';
    els.input.style.height = Math.min(els.input.scrollHeight, 132) + 'px';
  }

  function open() {
    state.open = true;
    els.root.classList.remove('hidden');
    els.root.setAttribute('aria-hidden', 'false');
    document.body.classList.add('faqc-locked');
    render();
  }

  function close() {
    state.open = false;
    els.root.classList.add('hidden');
    els.root.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('faqc-locked');
    els.input.blur();
    var row = $('settings-faq-row');
    if (row) row.focus({ preventScroll: true });
  }

  function init() {
    els.root = $('faq-chat');
    if (!els.root) return;
    els.thread = $('faq-chat-thread');
    els.scroller = $('faq-chat-scroll');
    els.input = $('faq-chat-input');
    els.send = $('faq-chat-send');

    state.messages = load() || [botMessage('welcome')];

    $('settings-faq-row') && $('settings-faq-row').addEventListener('click', open);
    $('faq-chat-back').addEventListener('click', close);
    $('faq-chat-new').addEventListener('click', function () {
      resetThread();
      els.input.value = '';
      autoGrow();
    });

    els.thread.addEventListener('click', function (e) {
      var opt = e.target.closest('[data-faq-id]');
      if (opt) { askFaq(opt.getAttribute('data-faq-id')); return; }
      var cp = e.target.closest('[data-copy-id]');
      if (cp) {
        var msg = state.messages.filter(function (m) { return m.id === cp.getAttribute('data-copy-id'); })[0];
        if (msg) copyText(plainText(msg.text), cp);
      }
    });

    els.input.addEventListener('input', function () { autoGrow(); updateSendState(); });
    els.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendText();
      }
    });
    $('faq-chat-form').addEventListener('submit', function (e) { e.preventDefault(); sendText(); });
    document.addEventListener('keydown', function (e) {
      if (state.open && e.key === 'Escape') close();
    });
    document.addEventListener('backbutton', function (e) {
      if (state.open) { e.preventDefault(); close(); }
    });
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App && window.Capacitor.Plugins.App.addListener) {
      window.Capacitor.Plugins.App.addListener('backButton', function () {
        if (state.open) close();
      });
    }
  }

  window.VOICECARE_FAQ_CHAT = {
    open: function () { open(); },
    close: function () { close(); },
    isOpen: function () { return state.open; },
    classify: classify,
    faqs: FAQS
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
