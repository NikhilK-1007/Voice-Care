/**
 * VoiceCare Main Application Controller
 *
 * Manages all 12 screens, multilingual patient input (typed or in-app voice),
 * AI summary generation & editing, PDF sharing, reminders, and accessibility.
 */

(() => {
  const SCREENS = {
    splash: { title: 'BharatCare', topbar: false, bottomNav: false },
    auth: { title: 'Sign in', topbar: false, bottomNav: false },
    home: { title: 'BharatCare Home', topbar: false, bottomNav: true, back: false },
    language: { title: 'Select Language', topbar: false, bottomNav: false },
    input: { title: 'Describe Health Concern', topbar: false, bottomNav: true },
    conversation: { title: 'Follow-up conversation', topbar: true, bottomNav: false },
    processing: { title: 'Preparing Summary', topbar: false, bottomNav: false },
    summary: { title: 'Health Summary', topbar: false, bottomNav: false },
    edit: { title: 'Edit Summary', topbar: false, bottomNav: false },
    pdf: { title: 'PDF Preview & Share', topbar: false, bottomNav: false },
    profile: { title: 'My Information', topbar: false, bottomNav: true },
    history: { title: 'Patient History', topbar: false, bottomNav: true },
    doctor: { title: 'Doctor view', topbar: true, bottomNav: true },
    notes: { title: 'Visit notes', topbar: true, bottomNav: false },
    timeline: { title: 'Visit timeline', topbar: true, bottomNav: true },
    about: { title: 'Safety & Accessibility', topbar: false, bottomNav: true }
  };

  const state = {
    currentScreen: 'splash',
    historyStack: [],
    language: window.VOICECARE_STORAGE.getLanguage(),
    user: window.VOICECARE_STORAGE.getUser(),
    accessibility: window.VOICECARE_STORAGE.getAccessibility(),
    currentEntry: null,
    activeRequestId: 0,
    activeSummaryAbortController: null,
    healthWarmed: false,
    syncing: false,
    lastSyncAt: 0,
    syncStatusText: '',
    // Doctor's answers to follow-up questions, handed to the summary.
    pendingFollowUpAnswers: [],
    // The complaint plus every doctor question / patient answer of the
    // follow-up conversation that is currently open.
    conversationPatientText: '',
    // The complaint translated into English for the doctor, shown above the
    // patient's exact words on the follow-up screen.
    conversationPatientEnglish: '',
    conversationTranslation: 'idle',
    // Language the patient's question is shown in ('ta', 'hi', 'en' …).
    conversationLanguage: 'en',
    conversation: [],
    conversationSuggestions: [],
    conversationBusy: false,
    conversationRequestId: 0,
    // Visit notes / photos are edited against one saved visit at a time.
    notesEntryId: null,
    // Patient record currently open in the form (null = adding a new patient).
    editingPatientId: null,
    // Set when doctor tried to record with no patient added yet, so saving
    // Step 1 routes straight into voice/text recording (Step 2).
    continueToInputAfterSave: false,
    // Prescription files attached while the patient form is open.
    pendingRx: [],
    // True when the Sample button filled the input box so it stays a demo preview
    // and never gets written into any real patient's record or history.
    isSampleDemo: false,
    demoMode: false,
    serverDemoMode: false,
    sampleIndex: 0,
    readbackText: '',
    readbackLang: 'en',
    lastAutocorrectOriginal: null,
    expandedDoctorPatients: new Set()
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  const IN_DATE_FMT = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
  const IN_MONTH_FMT = new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric'
  });

  function debounce(fn, delayMs) {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delayMs);
    };
  }

  let toastTimer = null;
  function showToast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeMediaDataUrl(value, allowPdf = false) {
    const raw = String(value || '').trim();
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(raw)) {
      return raw;
    }
    if (allowPdf && /^data:application\/pdf;base64,[A-Za-z0-9+/=\s]+$/i.test(raw)) {
      return raw;
    }
    return '';
  }

  function sanitizeInput(value, maxLen = 200) {
    return String(value ?? '')
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .trim()
      .slice(0, maxLen);
  }

  function applyDemoMode() {
    state.demoMode = false;
    try {
      localStorage.removeItem('voicecare_demo_mode');
    } catch {
      // ignore
    }
    $('demo-mode-banner')?.classList.add('hidden');
  }

  function applyAccessibility() {
    const acc = state.accessibility;
    const size = acc.textSize || 'large';
    document.body.classList.remove('text-standard', 'text-large', 'text-xl');
    document.body.classList.add(`text-${size}`);
    document.body.classList.toggle('high-contrast', Boolean(acc.highContrast));
    document.body.classList.toggle('reduced-motion', Boolean(acc.reducedMotion));
    const isDark = Boolean(acc.darkMode);
    document.body.classList.toggle('dark-mode', isDark);
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', isDark ? '#0f1917' : '#0D5C50');

    $('acc-text-size').value = size;
    $('acc-high-contrast').checked = Boolean(acc.highContrast);
    $('acc-reduced-motion').checked = Boolean(acc.reducedMotion);
    if ($('acc-dark-mode')) $('acc-dark-mode').checked = isDark;

    document.querySelectorAll('[data-text-size]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-text-size') === size);
    });
  }

  function getTimeGreeting() {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  function getInitials(name) {
    const cleaned = String(name || '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .trim();
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (!parts.length) return 'VC';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function applyLanguage() {
    const lang = state.language;
    const t = window.VOICECARE_I18N[lang] || window.VOICECARE_I18N.en;

    // Update topbar language pill
    $('btn-lang-pill').textContent = t.nativeName;

    // Splash & Home texts
    $('splash-tagline').textContent = t.tagline;
    const namePart = state.user?.name ? `, ${state.user.name}` : '';
    const timeLabel = $('home-time-label');
    if (timeLabel) timeLabel.textContent = getTimeGreeting();
    $('home-greeting').textContent = `${t.greeting}${namePart}`;
    const avatarBtn = $('home-avatar-btn');
    if (avatarBtn) avatarBtn.textContent = getInitials(state.user?.name);
    $('home-subtitle').textContent = t.homeSubtitle;
    const homeDescribeBtn = $('btn-home-describe');
    if (homeDescribeBtn) {
      const label = lang === 'en' || lang === 'auto' ? 'New consultation' : t.voiceStart || 'New consultation';
      homeDescribeBtn.innerHTML = `<svg class="icon icon-sm" aria-hidden="true"><use href="#i-mic"></use></svg> ${escapeHtml(label)}`;
    }
    $('home-active-lang-label').textContent = t.nativeName;
    const settingsLangVal = $('settings-lang-value');
    if (settingsLangVal) settingsLangVal.textContent = t.nativeName;

    // Voice input copy (the recorder reads the same keys)
    const voiceTitle = $('voice-title');
    if (voiceTitle) voiceTitle.textContent = t.voiceTitle || t.voiceStart || 'Tap to speak';
    const voiceSub = $('voice-sub');
    if (voiceSub && t.voiceSub) {
      voiceSub.innerHTML = `<svg class="icon icon-sm" aria-hidden="true"><use href="#i-lock"></use></svg> ${escapeHtml(t.voiceSub)}`;
    }
    const inputPageSub = $('input-page-sub');
    if (inputPageSub && t.inputPageSub) inputPageSub.textContent = t.inputPageSub;
    window.VOICECARE_VOICE?.refreshLabels?.();
    const inputBox = $('patient-input-box');
    // "auto" means the patient may use any language; keep an English UI hint.
    inputBox.setAttribute('lang', lang === 'auto' ? 'en' : lang);
    inputBox.placeholder = t.inputPlaceholder;
    const inputLangNote = $('input-lang-note');
    if (inputLangNote && t.inputLangNote) inputLangNote.textContent = t.inputLangNote;
    const langContinueBtn = $('btn-lang-continue');
    if (langContinueBtn && t.langContinueBtn) langContinueBtn.textContent = t.langContinueBtn;
    $('btn-generate-summary').innerHTML = `<svg class="icon icon-sm" aria-hidden="true"><use href="#i-sparkles"></use></svg> ${escapeHtml(t.generateBtn)}`;
    $('btn-clear-input').textContent = t.clearBtn;
    $('input-lang-indicator').textContent = t.nativeName;
    $('input-disclaimer').textContent = t.disclaimerShort;

    // Processing & Bottom Nav labels
    $('processing-title').textContent = t.processingTitle;
    $('processing-subtitle').textContent = t.processingSubtitle;
    $('nav-label-home').textContent = t.navHome;
    $('nav-label-input').textContent = t.navDescribe;
    $('nav-label-profile').textContent = t.navProfile || 'Patients';
    $('nav-label-history').textContent = t.navHistory;
    $('nav-label-about').textContent = t.navAbout;

    // Language Selection cards
    document.querySelectorAll('.lang-card').forEach((card) => {
      const cardLang = card.getAttribute('data-lang');
      const isSelected = cardLang === lang;
      card.classList.toggle('selected', isSelected);
      card.setAttribute('aria-checked', String(isSelected));
      const badge = $(`lang-check-${cardLang}`);
      if (badge) badge.textContent = isSelected ? '✓ Selected' : 'Select';
    });
  }

  function renderInputPatientBar() {
    const barText = $('input-patient-text');
    const barBtn = $('btn-input-change-patient');
    if (!barText) return;
    if (state.isSampleDemo) {
      barText.textContent = 'Demo sample · Will not be added to any patient';
      if (barBtn) barBtn.textContent = 'Change';
      return;
    }
    const patient = window.VOICECARE_STORAGE.getActivePatient();
    if (!patient) {
      barText.textContent = 'Step 1 · No patient added yet';
      if (barBtn) barBtn.textContent = 'Add patient';
      return;
    }
    barText.textContent = `Patient: ${quickInfoLine(patient) || patient.name || 'Active patient'}`;
    if (barBtn) barBtn.textContent = 'Change';
  }

  function ensurePatientBeforeInput() {
    const patient = window.VOICECARE_STORAGE.getActivePatient();
    if (patient) return true;
    state.continueToInputAfterSave = true;
    showToast('Step 1: Enter the patient details first, then record.');
    navigate('profile');
    openPatientForm(null);
    return false;
  }

  function openConfirmModal({ title = 'Confirm', body = '', confirmLabel = 'Delete' } = {}) {
    const modal = $('confirm-modal');
    const okBtn = $('confirm-modal-ok');
    const cancelBtn = $('confirm-modal-cancel');
    if (!modal || !okBtn || !cancelBtn) {
      return Promise.resolve(window.confirm(body || title));
    }
    $('confirm-modal-title').textContent = title;
    $('confirm-modal-body').textContent = body;
    okBtn.textContent = confirmLabel;
    modal.classList.remove('hidden');

    return new Promise((resolve) => {
      const cleanup = (answer) => {
        modal.classList.add('hidden');
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
        modal.removeEventListener('click', onBackdrop);
        resolve(answer);
      };
      const onOk = () => cleanup(true);
      const onCancel = () => cleanup(false);
      const onBackdrop = (e) => {
        if (e.target === modal) cleanup(false);
      };
      okBtn.addEventListener('click', onOk);
      cancelBtn.addEventListener('click', onCancel);
      modal.addEventListener('click', onBackdrop);
    });
  }

  function navigate(screenName, { pushHistory = true } = {}) {
    if (!SCREENS[screenName]) return;

    // Leaving the record screen cancels a loaded demo sample so it can never be
    // mixed into a real consultation.
    if (state.currentScreen === 'input' && screenName !== 'input' && screenName !== 'processing') {
      state.isSampleDemo = false;
    }

    // A demo sample needs no patient record; it is never saved.
    if (screenName === 'input' && !window.VOICECARE_STORAGE.getActivePatient() && !state.isSampleDemo) {
      ensurePatientBeforeInput();
      return;
    }

    if (screenName === 'input') {
      renderInputPatientBar();
    }
    if (screenName === 'home') {
      state.historyStack = [];
    } else if (pushHistory && state.currentScreen && state.currentScreen !== screenName) {
      const fromBottomTab = SCREENS[state.currentScreen]?.bottomNav && state.currentScreen !== 'home';
      const toBottomTab = SCREENS[screenName]?.bottomNav && screenName !== 'home';
      if (fromBottomTab && toBottomTab) {
        // Switching between sibling bottom-nav tabs returns cleanly to Home on Back
        state.historyStack = ['home'];
      } else if (state.currentScreen !== 'splash' && state.currentScreen !== 'processing') {
        if (state.historyStack[state.historyStack.length - 1] !== state.currentScreen) {
          state.historyStack.push(state.currentScreen);
        }
      }
    }

    state.currentScreen = screenName;
    const meta = SCREENS[screenName];

    document.querySelectorAll('.screen').forEach((sec) => sec.classList.remove('active'));
    $(`screen-${screenName}`).classList.add('active');

    $('topbar').classList.toggle('hidden', !meta.topbar);
    $('topbar').classList.toggle('no-back', meta.back === false);
    $('topbar-title').textContent = meta.title;
    $('bottom-nav').classList.toggle('hidden', !meta.bottomNav);
    $('main-content').classList.toggle('no-bottom-nav', !meta.bottomNav);
    $('main-content').classList.toggle('is-splash', screenName === 'splash');

    document.querySelectorAll('#bottom-nav .tab').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-screen') === screenName);
    });

    if (screenName === 'input') {
      renderInputPatientBar();
    }
    if (screenName === 'home') {
      renderHomeStats();
      if (!state.healthWarmed) {
        state.healthWarmed = true;
        window.VOICECARE_API?.checkHealth?.().catch(() => {});
      }
      maybeAutoSync();
    }
    if (screenName === 'profile') {
      renderPatientScreen();
      maybeAutoSync();
    }
    if (screenName === 'history') {
      renderHistory();
      maybeAutoSync();
    }
    if (screenName === 'doctor') {
      renderDoctorView();
      maybeAutoSync();
    }
    if (screenName === 'timeline') {
      renderTimeline();
      maybeAutoSync();
    }
    if (screenName === 'conversation') {
      renderConversation();
    }
    if (screenName === 'notes') {
      renderNotesScreen();
    }
    if (screenName === 'about') {
      updateSyncStatusUi();
      renderServerStatus();
      warmBackend();
    }

    // Never keep the microphone open after leaving the input screen.
    if (screenName !== 'input') window.VOICECARE_VOICE?.abort?.();

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** The three most recent visits on the home screen. */
  function renderHomeRecent(history) {
    const list = $('home-recent-list');
    if (!list) return;
    const recent = sortVisitsNewestFirst(history || []).slice(0, 3);
    list.innerHTML = recent.length
      ? recent
          .map((entry) => {
            const info = entryQuickInfo(entry) || {};
            const name = String(info.name || entry.patientName || 'Unnamed patient').trim();
            const initials = getInitials(name) || 'VC';
            const meta = [info.age ? `${info.age} yrs` : '', info.gender || '']
              .filter(Boolean)
              .join(' · ');
            const urgent = Array.isArray(entry.urgentFlags) && entry.urgentFlags.length > 0;
            const status = urgent
              ? '<span class="home-recent-flag">Red flag</span>'
              : entry.reviewedAt
                ? '<span class="home-recent-ok">Reviewed</span>'
                : '<span class="home-recent-wait">To review</span>';
            return `<li><button class="home-recent-item${urgent ? ' is-flag' : ''}" type="button" data-home-visit="${escapeHtml(entry.id)}">
              <span class="home-recent-avatar">${escapeHtml(initials)}</span>
              <span class="home-recent-main">
                <span class="home-recent-name">${escapeHtml(name)}${meta ? ` · ${escapeHtml(meta)}` : ''}</span>
                <span class="home-recent-meta">${escapeHtml(entryConcern(entry))} · ${escapeHtml(formatEntryDate(entry))}</span>
              </span>
              ${status}
            </button></li>`;
          })
          .join('')
      : '<li class="home-recent-empty">No visits yet. Start a new consultation.</li>';
  }

  function renderHomeStats() {
    const history = window.VOICECARE_STORAGE.getHistory();
    const profile = window.VOICECARE_STORAGE.getProfile();
    const hasProfile = Boolean(profile.name || profile.age || profile.bloodGroup);
    $('home-profile-summary').textContent = hasProfile
      ? quickInfoLine(profile)
      : 'Add a patient record';
    const patientCount = window.VOICECARE_STORAGE.getPatients().length;
    if (hasProfile && patientCount > 1) {
      $('home-profile-summary').textContent = `${profile.name || 'Active patient'} · ${patientCount} patients`;
    }
    $('home-history-count').textContent = `${history.length} saved visit${history.length === 1 ? '' : 's'}`;

    const todayKey = new Date().toDateString();
    const todayVisits = history.filter(
      (item) => new Date(item.updatedAt || item.createdAt || 0).toDateString() === todayKey
    ).length;
    const toReview = history.filter((item) => !item.reviewedAt).length;
    if ($('home-stat-patients')) $('home-stat-patients').textContent = String(patientCount);
    if ($('home-stat-today')) $('home-stat-today').textContent = String(todayVisits);
    if ($('home-stat-review')) $('home-stat-review').textContent = String(toReview);
    renderHomeRecent(history);

    const doctorCount = $('home-doctor-count');
    if (doctorCount) {
      const totalDoctorPatients = countDoctorViewPatients(window.VOICECARE_STORAGE.getPatients(), history);
      doctorCount.textContent = `${totalDoctorPatients} patient${totalDoctorPatients === 1 ? '' : 's'} · ${history.length} visit${history.length === 1 ? '' : 's'}`;
    }
    const timelineMeta = $('home-timeline-meta');
    if (timelineMeta) {
      const withNotes = history.filter((item) => item.doctorNote || item.prescribedMeds).length;
      timelineMeta.textContent = history.length
        ? `${withNotes} visit note${withNotes === 1 ? '' : 's'} saved`
        : 'Your health over time';
    }
  }

  /**
   * The only summary VoiceCare shows is the English one, whatever language the
   * patient spoke. Returns null when the AI could not translate this visit.
   */
  function englishSummarySections(entry) {
    if (entry?.englishSummary) {
      if (entry.metadata?.englishIsGenerated === false) return null;
      return entry.englishSummary;
    }
    // Visits saved before the English-only build only carry the original
    // summary. Show it when it is already Latin-script English instead of
    // claiming the English version is missing.
    const legacy = entry?.summary;
    if (legacy && !/[\u0600-\u06FF\u0900-\u0DFF]/.test(JSON.stringify(legacy))) {
      return legacy;
    }
    return null;
  }

  /** One-line patient identity used on the home tile, summary and PDF. */
  function quickInfoLine(profile = {}) {
    const parts = [];
    if (profile.name) parts.push(profile.name);
    if (profile.age) parts.push(`${profile.age} yrs`);
    if (profile.gender) parts.push(profile.gender);
    if (profile.bloodGroup) parts.push(`Blood group ${profile.bloodGroup}`);
    if (profile.allergies) parts.push(`Allergies: ${profile.allergies}`);
    return parts.join(' · ');
  }

  const RX_MAX_FILES = 6;
  // A PDF is stored as a base64 data URL in localStorage, which has a small
  // shared quota; images are shrunk first, documents are size-checked.
  const RX_MAX_DOCUMENT_BYTES = 1.2 * 1024 * 1024;

  function patientMetaLine(patient = {}) {
    return [
      patient.age ? `${patient.age} yrs` : '',
      patient.gender || '',
      patient.bloodGroup ? `Blood group ${patient.bloodGroup}` : '',
      patient.allergies ? `Allergies: ${patient.allergies}` : '',
      patient.emergencyContact ? `Emergency: ${patient.emergencyContact}` : ''
    ]
      .filter(Boolean)
      .join(' · ');
  }

  function patientVisitSymptomsLine(visit) {
    const sections = englishSummarySections(visit) || visit?.summary || {};
    const symptoms = (Array.isArray(sections.symptoms) ? sections.symptoms : [])
      .map((s) => String(s || '').trim())
      .filter((s) => s && !/^not mentioned/i.test(s));
    return symptoms.slice(0, 4).join(', ');
  }

  function buildPatientVisitIndex(sortedHistory) {
    const byId = new Map();
    const byName = new Map();
    for (const entry of sortedHistory || []) {
      if (!entry) continue;
      if (entry.patientId) {
        if (!byId.has(entry.patientId)) byId.set(entry.patientId, []);
        byId.get(entry.patientId).push(entry);
      } else {
        const cleanName = String(entry.quickInfo?.name || '').trim().toLowerCase();
        if (cleanName) {
          if (!byName.has(cleanName)) byName.set(cleanName, []);
          byName.get(cleanName).push(entry);
        }
      }
    }
    return { byId, byName };
  }

  function patientHistorySummaryHtml(patient, visitIndex) {
    const cleanName = String(patient?.name || '').trim().toLowerCase();
    const byIdList = visitIndex.byId.get(patient.id) || [];
    const byNameList = cleanName ? visitIndex.byName.get(cleanName) || [] : [];
    const visits = byNameList.length ? [...byIdList, ...byNameList] : byIdList;
    if (!visits.length) return '';

    const rows = visits
      .slice(0, 3)
      .map((visit) => {
        const concern = entryConcern(visit);
        const symLine = patientVisitSymptomsLine(visit);
        return `
          <button class="patient-visit-row" type="button" data-patient-open-visit="${escapeHtml(visit.id)}">
            <span class="patient-visit-head">${escapeHtml(formatEntryDate(visit))} · ${escapeHtml(concern)}</span>
            ${symLine ? `<span class="patient-visit-symptoms">Symptoms: ${escapeHtml(symLine)}</span>` : ''}
          </button>`;
      })
      .join('');

    const more =
      visits.length > 3
        ? `<p class="patient-history-more">+${visits.length - 3} earlier visit${visits.length - 3 === 1 ? '' : 's'} in History</p>`
        : '';

    return `
      <div class="patient-history-box">
        <p class="patient-history-title">History &amp; symptoms (${visits.length})</p>
        <div class="patient-history-list">${rows}</div>
        ${more}
      </div>`;
  }

  /** Saved patient records, newest last, with the active one highlighted. */
  function renderPatientScreen() {
    const container = $('patient-list');
    if (!container) return;
    const patients = window.VOICECARE_STORAGE.getPatients();
    const activeId = window.VOICECARE_STORAGE.getActivePatientId();
    const sortedHistory = sortVisitsNewestFirst(window.VOICECARE_STORAGE.getHistory());
    const visitIndex = buildPatientVisitIndex(sortedHistory);
    $('patient-empty')?.classList.toggle('hidden', patients.length > 0);

    container.innerHTML = patients
      .map((patient) => {
        const active = patient.id === activeId;
        const files = window.VOICECARE_STORAGE.getPrescriptions(patient.id);
        const thumbs = files
          .slice(0, 4)
          .map((file) => {
            if (file.kind === 'image') {
              const safeSrc = safeMediaDataUrl(file.dataUrl);
              return safeSrc
                ? `<img class="photo-thumb-sm" loading="lazy" decoding="async" src="${escapeHtml(safeSrc)}" alt="Prescription photo" />`
                : `<span class="rx-doc-chip">IMG</span>`;
            }
            return `<span class="rx-doc-chip">PDF</span>`;
          })
          .join('');
        const historyHtml = patientHistorySummaryHtml(patient, visitIndex);
        return `
          <article class="patient-card${active ? ' is-active' : ''}">
            <div class="patient-head">
              <div>
                <p class="patient-name">${escapeHtml(patient.name || 'Unnamed patient')}</p>
                <p class="patient-meta">${escapeHtml(patientMetaLine(patient) || 'No age, blood group or allergy recorded')}</p>
              </div>
              ${active ? '<span class="badge badge-ok">Active</span>' : ''}
            </div>
            ${
              files.length
                ? `<div class="photo-strip">${thumbs}${files.length > 4 ? `<span class="rx-doc-chip">+${files.length - 4}</span>` : ''}</div>`
                : '<p class="panel-sub">No prescription attached.</p>'
            }
            ${historyHtml}
            <div class="item-actions">
              <button class="btn btn-secondary btn-sm" data-patient-edit="${escapeHtml(patient.id)}" type="button">Edit</button>
              ${active ? '' : `<button class="btn btn-quiet btn-sm" data-patient-use="${escapeHtml(patient.id)}" type="button">Use</button>`}
              <button class="btn btn-danger btn-sm" data-patient-delete="${escapeHtml(patient.id)}" type="button">Delete</button>
            </div>
          </article>`;
      })
      .join('');
  }

  function openPatientForm(patient) {
    state.editingPatientId = patient?.id || null;
    state.pendingRx = patient ? window.VOICECARE_STORAGE.getPrescriptions(patient.id) : [];

    $('patient-form-title').textContent = patient ? 'Edit patient' : 'New patient';
    $('profile-name').value = patient?.name || '';
    $('profile-age').value = patient?.age || '';
    $('profile-gender').value = patient?.gender || '';
    $('profile-blood').value = patient?.bloodGroup || '';
    $('profile-allergies').value = patient?.allergies || '';
    $('profile-emergency').value = patient?.emergencyContact || '';
    renderPendingPrescriptions();

    $('profile-form-wrap').classList.remove('hidden');
    $('btn-add-patient')?.classList.add('hidden');
    $('patient-list')?.classList.add('hidden');
    $('patient-empty')?.classList.add('hidden');
    $('profile-form-wrap').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function closePatientForm() {
    $('profile-form-wrap')?.classList.add('hidden');
    $('btn-add-patient')?.classList.remove('hidden');
    $('patient-list')?.classList.remove('hidden');
    state.editingPatientId = null;
    state.pendingRx = [];
    $('profile-form')?.reset();
    renderPatientScreen();
  }

  function renderPendingPrescriptions() {
    const list = $('rx-list');
    if (!list) return;
    if (!state.pendingRx.length) {
      list.innerHTML = '<p class="panel-sub">No prescription attached yet.</p>';
      return;
    }
    list.innerHTML = state.pendingRx
      .map((file) => {
        if (file.kind === 'image') {
          const safeSrc = safeMediaDataUrl(file.dataUrl);
          return `<figure class="photo-item">
               ${safeSrc ? `<img class="photo-thumb" loading="lazy" decoding="async" src="${escapeHtml(safeSrc)}" alt="Prescription photo" />` : '<span class="rx-doc-chip">IMG</span>'}
               <button class="photo-remove" type="button" data-rx-remove="${escapeHtml(file.id)}" aria-label="Remove prescription">×</button>
             </figure>`;
        }
        return `<div class="rx-doc-row">
             <span class="rx-doc-chip">PDF</span>
             <span class="rx-doc-name">${escapeHtml(file.name || 'Prescription document')}</span>
             <button class="photo-remove photo-remove-inline" type="button" data-rx-remove="${escapeHtml(file.id)}" aria-label="Remove prescription">×</button>
           </div>`;
      })
      .join('');
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read that file.'));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
  }

  /** Adds prescription photos/documents to the patient being edited. */
  async function addPrescriptionFiles(files) {
    for (const file of Array.from(files || [])) {
      if (state.pendingRx.length >= RX_MAX_FILES) {
        showToast(`A patient can have up to ${RX_MAX_FILES} prescription files.`);
        break;
      }
      const isImage = String(file.type || '').startsWith('image/');
      try {
        if (isImage) {
          const dataUrl = await shrinkImage(file);
          state.pendingRx.push({
            id: `rx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            kind: 'image',
            name: file.name || 'Prescription photo',
            dataUrl,
            addedAt: new Date().toISOString()
          });
        } else if (file.type === 'application/pdf') {
          if (file.size > RX_MAX_DOCUMENT_BYTES) {
            showToast('That PDF is too large. Please choose one under 1.2 MB, or take a photo instead.');
            continue;
          }
          const dataUrl = await readFileAsDataUrl(file);
          state.pendingRx.push({
            id: `rx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            kind: 'document',
            name: file.name || 'Prescription document',
            dataUrl,
            addedAt: new Date().toISOString()
          });
        } else {
          showToast('Only photos or PDF documents can be attached.');
        }
      } catch (err) {
        showToast(err.message || 'Could not attach that file.');
      }
    }
    renderPendingPrescriptions();
  }

  const persistDraftDebounced = debounce((text) => {
    window.VOICECARE_STORAGE.setDraftText(text);
  }, 250);

  function updateInputMeta() {
    const text = $('patient-input-box').value || '';
    $('input-char-count').textContent = `${text.length} / 5000 characters`;
    persistDraftDebounced(text);
  }

  function buildSummarySectionHtml(s, { traceable = false } = {}) {
    const rows = [
      { key: 'mainHealthConcern', title: 'Main health concern', icon: 'i-target', type: 'text', value: s.mainHealthConcern },
      { key: 'symptoms', title: 'Symptoms', icon: 'i-file', type: 'list', value: s.symptoms },
      { key: 'duration', title: 'Duration', icon: 'i-calendar', type: 'text', value: s.duration },
      { key: 'severity', title: 'Severity', icon: 'i-alert', type: 'text', value: s.severity },
      { key: 'relevantMedicalHistory', title: 'Relevant medical history', icon: 'i-history', type: 'text', value: s.relevantMedicalHistory },
      { key: 'currentMedications', title: 'Current medications', icon: 'i-pill', type: 'text', value: s.currentMedications },
      { key: 'additionalObservations', title: 'Additional observations', icon: 'i-eye', type: 'text', value: s.additionalObservations },
      { key: 'questionsToAskDoctor', title: 'Questions to ask the doctor', icon: 'i-help', type: 'list', value: s.questionsToAskDoctor, isQuestions: true }
    ];

    return rows
      .map((row, index) => {
        let bodyHtml = '';
        if (row.type === 'list') {
          const items = Array.isArray(row.value) ? row.value.filter(Boolean) : [];
          bodyHtml = items.length
            ? `<ul class="record-list">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
            : `<p class="record-text">Not mentioned by patient</p>`;
        } else {
          bodyHtml = `<p class="record-text">${escapeHtml(row.value || 'Not mentioned by patient')}</p>`;
        }

        const canTrace = traceable && !row.isQuestions;
        return `
          <div class="record-card${row.isQuestions ? ' is-questions' : ''}${canTrace ? ' is-traceable' : ''}"${canTrace ? ` data-trace-field="${row.key}"` : ''}>
            <div class="record-head">
              <span class="record-icon"><svg class="icon icon-sm" aria-hidden="true"><use href="#${row.icon}"></use></svg></span>
              <span class="record-title"><span class="record-num">${index + 1}</span> ${escapeHtml(row.title)}</span>
              ${canTrace ? '<span class="trace-hint">Tap for source</span>' : ''}
            </div>
            ${bodyHtml}
            ${canTrace ? '<div class="trace-drawer hidden"></div>' : ''}
          </div>
        `;
      })
      .join('');
  }

  function highlightSourceText(sourceText, fieldValue) {
    const rawSource = String(sourceText || '').trim();
    if (!rawSource) return 'Original patient words unavailable.';
    const rawVal = Array.isArray(fieldValue) ? fieldValue.join(' ') : String(fieldValue || '');
    const tokens = [...new Set(
      rawVal
        .toLowerCase()
        .split(/[\s,.;:!?()]+/)
        .map((w) => w.trim())
        .filter((w) => (w.length >= 3 || /^\d+$/.test(w)) && !/^(not|mentioned|patient|the|and|for|with|from|since)$/i.test(w))
    )].slice(0, 12);

    if (!tokens.length) return escapeHtml(rawSource);
    const escapedTokens = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp(`(${escapedTokens.join('|')})`, 'gi');
    const parts = rawSource.split(re);
    return parts
      .map((part, idx) =>
        idx % 2 === 1 ? `<mark class="trace-mark">${escapeHtml(part)}</mark>` : escapeHtml(part)
      )
      .join('');
  }

  function buildReadbackEnglishText(entry, english) {
    const concern = String(english?.mainHealthConcern || '').trim();
    const syms = (Array.isArray(english?.symptoms) ? english.symptoms : [])
      .filter((s) => s && !/^not mentioned/i.test(s))
      .slice(0, 4);
    const duration = String(english?.duration || '').trim();
    const parts = [];
    if (concern && !/^not mentioned/i.test(concern)) parts.push(`Main concern: ${concern}.`);
    if (syms.length) parts.push(`Symptoms: ${syms.join(', ')}.`);
    if (duration && !/^not mentioned/i.test(duration)) parts.push(`Duration: ${duration}.`);
    return parts.join(' ');
  }

  async function renderReadbackPanel(entry) {
    const panel = $('summary-readback-panel');
    const textEl = $('readback-text');
    const badge = $('readback-confirmed-badge');
    const confirmBtn = $('btn-patient-confirm');
    const confirmLabel = $('btn-patient-confirm-label');
    if (!panel || !textEl) return;

    const english = englishSummarySections(entry);
    const baseText = buildReadbackEnglishText(entry, english);
    if (!baseText) {
      panel.classList.add('hidden');
      return;
    }

    panel.classList.remove('hidden');
    const confirmed = Boolean(entry.patientConfirmed);
    badge?.classList.toggle('hidden', !confirmed);
    if (confirmLabel) confirmLabel.textContent = confirmed ? 'Confirmed by patient ✓' : 'Patient confirmed';
    confirmBtn?.classList.toggle('btn-secondary', confirmed);
    confirmBtn?.classList.toggle('btn-primary', !confirmed);

    const detected = entry.detectedLanguage || detectPatientLanguage(entry.patientText);
    const uiLang = state.language === 'hi' || state.language === 'kn' ? state.language : 'en';
    const targetLang = detected && detected !== 'en' ? detected : uiLang;
    state.readbackLang = targetLang;
    state.readbackText = baseText;

    if (targetLang === 'en' || navigator.onLine === false) {
      textEl.textContent = baseText;
      return;
    }

    textEl.textContent = `${baseText} (Translating for read-back…)`;
    const entryId = entry.id;
    try {
      const res = await window.VOICECARE_API.translate({ text: baseText, target: targetLang });
      if (state.currentEntry?.id !== entryId) return;
      if (res?.translated && res.text) {
        state.readbackText = res.text;
        textEl.textContent = res.text;
      } else {
        textEl.textContent = baseText;
        state.readbackLang = 'en';
      }
    } catch {
      if (state.currentEntry?.id !== entryId) return;
      textEl.textContent = baseText;
      state.readbackLang = 'en';
    }
  }

  /** Language the patient spoke, from the visit or the original words. */
  function patientLanguageFor(entry) {
    const code = entry?.detectedLanguage || detectPatientLanguage(entry?.patientText);
    return code && code !== 'en' ? code : '';
  }

  /**
   * Shows the same eight-section summary in the language the patient spoke.
   * The doctor's English summary above never changes.
   */
  function renderPatientSummaryPanel(entry) {
    const panel = $('summary-patient-panel');
    if (!panel) return;
    const lang = patientLanguageFor(entry);
    if (!lang) {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');
    panel.dataset.lang = lang;
    const badge = $('summary-patient-lang');
    if (badge) badge.textContent = scriptLanguageName(lang);
    const body = $('summary-patient-body');
    if (body) {
      if (entry.patientSummary) {
        body.innerHTML = buildSummarySectionHtml(entry.patientSummary);
      } else if (entry.patientSummaryStatus === 'loading') {
        body.innerHTML =
          '<p class="panel-sub">Translating the summary into the patient language…</p>';
      } else if (entry.patientSummaryStatus === 'unavailable') {
        body.innerHTML =
          '<p class="panel-sub">The patient-language copy is not available right now. The English summary above is complete.</p>';
      } else {
        body.innerHTML =
          '<p class="panel-sub">Tap “Show in patient language” to read the same summary in the language the patient spoke.</p>';
      }
    }
    const translateBtn = $('btn-patient-summary-translate');
    if (translateBtn) {
      translateBtn.textContent = entry.patientSummary ? 'Translate again' : 'Show in patient language';
    }
  }

  /** Reads the patient-language summary aloud for a patient who cannot read. */
  function readPatientSummaryAloud(entry) {
    const s = entry?.patientSummary;
    if (!s) {
      showToast('Translate the summary first.');
      return;
    }
    const parts = [
      s.mainHealthConcern,
      Array.isArray(s.symptoms) ? s.symptoms.join(', ') : '',
      s.duration,
      s.severity,
      s.currentMedications
    ]
      .map((value) => String(value || '').trim())
      .filter((value) => value && !/^not mentioned by patient$/i.test(value));
    if (!parts.length) {
      showToast('There is nothing to read aloud yet.');
      return;
    }
    speakText(parts.join('. '), entry.patientSummaryLanguage || patientLanguageFor(entry));
  }

  async function localizePatientSummary(entry = state.currentEntry) {
    if (!entry) return;
    const lang = patientLanguageFor(entry);
    const english = englishSummarySections(entry);
    if (!lang || !english) return;
    if (entry.patientSummaryStatus === 'loading') return;
    entry.patientSummaryStatus = 'loading';
    renderPatientSummaryPanel(entry);
    try {
      const res = await window.VOICECARE_API.translateSummary({ summary: english, target: lang });
      if (res?.translated && res.summary) {
        entry.patientSummary = res.summary;
        entry.patientSummaryLanguage = lang;
        entry.patientSummaryStatus = 'done';
        if (!entry.isDemo) saveNonDemoEntry(entry);
      } else {
        entry.patientSummaryStatus = 'unavailable';
      }
    } catch {
      entry.patientSummaryStatus = 'unavailable';
    }
    if (state.currentEntry?.id === entry.id) renderPatientSummaryPanel(state.currentEntry);
  }

  function renderSummaryScreen() {
    const entry = state.currentEntry;
    if (!entry) return;

    renderUrgencyBanner(entry);

    $('summary-disclaimer-text').textContent =
      entry.metadata?.disclaimer ||
      'For doctor communication only — not a medical diagnosis or prescription.';

    $('summary-lang-badge').textContent = 'English';

    const meta = entry.metadata || {};
    const sourceBadge = $('summary-source-badge');
    if (sourceBadge) {
      if (meta.source === 'gemini') {
        sourceBadge.textContent = '';
        sourceBadge.classList.add('hidden');
      } else {
        sourceBadge.textContent =
          'Basic local extractor used — the AI model was unavailable. Tap Regenerate to try again.';
        sourceBadge.classList.remove('hidden');
      }
    }

    // English only. The patient's own words are still one tap away in the
    // "Patient's words" tab, but no second-language summary is ever shown.
    const english = englishSummarySections(entry);
    $('summary-english-container').innerHTML = english
      ? buildSummarySectionHtml(english, { traceable: true })
      : `<div class="alert alert-warning" style="display: block;">
           <p class="alert-title">English summary not ready</p>
           <p>The AI could not translate this visit yet. Tap <strong>Regenerate</strong> to try again.</p>
         </div>`;

    renderReadbackPanel(entry);
    renderPatientSummaryPanel(entry);
    if (
      patientLanguageFor(entry) &&
      !entry.patientSummary &&
      !entry.patientSummaryStatus &&
      navigator.onLine !== false
    ) {
      localizePatientSummary(entry);
    }
    const mixedNote = $('summary-mixed-note');
    if (mixedNote) {
      const langs = (Array.isArray(entry.blockLanguages) ? entry.blockLanguages : []).map(
        (code) => scriptLanguageName(code)
      );
      mixedNote.textContent =
        langs.length > 1
          ? `Patient switched languages: ${langs.join(', ')}. Each block was translated to English separately.`
          : '';
      mixedNote.classList.toggle('hidden', langs.length < 2);
    }
    renderPossibleSymptoms(entry);

    renderQuickInfoStrip(entry);
    renderOriginalWords(entry);
    setSummaryView('ai');
  }

  /**
   * Shows only the red flags the backend verified against the patient's own
   * words. Nothing here is a diagnosis or a severity judgement.
   */
  function renderUrgencyBanner(entry) {
    const banner = $('summary-emergency-banner');
    const meta = entry.metadata?.emergencyWarning || {};
    const flags = (Array.isArray(entry.urgentFlags) ? entry.urgentFlags : [])
      .concat(Array.isArray(meta.phrases) ? meta.phrases : [])
      .map((flag) => String(flag || '').trim())
      .filter(Boolean)
      .filter((flag, index, list) => list.findIndex((f) => f.toLowerCase() === flag.toLowerCase()) === index)
      .slice(0, 6);

    if (!flags.length && !meta.detected) {
      banner.style.display = 'none';
      return;
    }

    banner.style.display = 'block';
    $('summary-urgent-flags').innerHTML = flags
      .map((flag) => `<li>${escapeHtml(flag)}</li>`)
      .join('');
    $('summary-emergency-text').textContent =
      "These are the patient's own words, repeated so they are seen first. BharatCare does not decide how serious they are.";
  }

  /** AI suggestions, kept visually separate from the patient's own symptoms. */
  function renderPossibleSymptoms(entry) {
    const panel = $('summary-possible-panel');
    const list = $('summary-possible-list');
    if (!panel || !list) return;
    const items = (Array.isArray(entry.possibleSymptoms) ? entry.possibleSymptoms : [])
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .slice(0, 6);
    if (!items.length) {
      panel.classList.add('hidden');
      list.innerHTML = '';
      return;
    }
    panel.classList.remove('hidden');
    list.innerHTML = items.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
  }

  /**
   * Patient details for a visit. Newer visits store the patient id, so edits to
   * that patient's record (name, blood group, allergies) show on old summaries
   * too instead of the short details captured when the visit was created.
   */
  function entryQuickInfo(entry, patientsById = null) {
    if (entry?.patientId) {
      const live = patientsById
        ? patientsById.get(entry.patientId)
        : window.VOICECARE_STORAGE.getPatientById(entry.patientId);
      if (live) return live;
      return entry?.quickInfo || {};
    }
    if (entry && Object.prototype.hasOwnProperty.call(entry, 'quickInfo')) {
      return entry.quickInfo || {};
    }
    return window.VOICECARE_STORAGE.getProfile();
  }

  function renderQuickInfoStrip(entry) {
    const strip = $('summary-quickinfo-strip');
    if (entry?.isDemo) {
      strip.classList.remove('hidden');
      strip.innerHTML = `<svg class="icon icon-sm" aria-hidden="true"><use href="#i-sparkles"></use></svg><span>Demo sample · Not attached to any patient record</span>`;
      return;
    }
    const profile = entryQuickInfo(entry);
    const line = quickInfoLine(profile);
    if (!line) {
      strip.classList.add('hidden');
      strip.innerHTML = '';
      return;
    }
    strip.classList.remove('hidden');
    strip.innerHTML = `<svg class="icon icon-sm" aria-hidden="true"><use href="#i-user"></use></svg><span>${escapeHtml(line)}</span>`;
  }

  function renderOriginalWords(entry) {
    $('summary-original-text').textContent = entry.patientText || 'No description was saved for this visit.';

    const answers = (Array.isArray(entry.followUpAnswers) ? entry.followUpAnswers : []).filter(
      (item) => item && String(item.answer || '').trim()
    );
    const panel = $('summary-answers-panel');
    if (answers.length) {
      panel.classList.remove('hidden');
      $('summary-answers-list').innerHTML = answers
        .map(
          (item) =>
            `<li><strong>${escapeHtml(item.question || 'Question')}</strong><br />${escapeHtml(item.answer)}${
              item.answerEnglish
                ? `<br /><span style="color: var(--ink-3); font-size: 0.85rem;">In English: ${escapeHtml(
                    item.answerEnglish
                  )}</span>`
                : ''
            }</li>`
        )
        .join('');
    } else {
      panel.classList.add('hidden');
    }
  }

  function setSummaryView(view) {
    const isOriginal = view === 'original';
    $('summary-ai-pane').classList.toggle('hidden', isOriginal);
    $('summary-original-pane').classList.toggle('hidden', !isOriginal);
    document.querySelectorAll('[data-summary-view]').forEach((btn) => {
      const active = btn.getAttribute('data-summary-view') === view;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
  }

  /* ---------------------------------------------------------------- *
   * Doctor follow-up conversation
   *
   * The complaint alone often misses duration, severity and medicines, and the
   * doctor needs to ask. This screen records each question and answer, asks the
   * backend what is still worth asking, and "End conversation" closes the
   * consultation by writing the summary from everything that was said.
   * ---------------------------------------------------------------- */

  const MAX_CONVERSATION_TURNS = 15;

  /** Question/answer transcript sent to the summary as extra context. */
  function followUpTranscript(turns) {
    return (Array.isArray(turns) ? turns : [])
      .filter(
        (turn) => turn && String(turn.question || '').trim() && String(turn.answer || '').trim()
      )
      .map(
        (turn, index) =>
          `Q${index + 1}: ${turn.question}\nA${index + 1}: ${turn.answerEnglish || turn.answer}`
      )
      .join('\n');
  }

  function setConversationStatus(text, isError = false) {
    const el = $('conversation-status');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('is-error', Boolean(isError));
  }

  /** True when the complaint is not already Latin-script English. */
  function needsEnglishTranslation(text) {
    return /[\u0600-\u06FF\u0900-\u0DFF]/.test(String(text || ''));
  }

  /** Patient answers may be in native script or romanized (e.g., Kanglish, Hinglish). */
  function needsAnswerTranslation(text) {
    return /[a-zA-Z\u0600-\u06FF\u0900-\u0DFF]/.test(String(text || ''));
  }

  /** Plain-English name of the script the patient used, for the doctor's label. */
  function complaintLanguageLabel(text) {
    const value = String(text || '');
    if (/[\u0B80-\u0BFF]/.test(value)) return 'Tamil';
    if (/[\u0C80-\u0CFF]/.test(value)) return 'Kannada';
    if (/[\u0C00-\u0C7F]/.test(value)) return 'Telugu';
    if (/[\u0900-\u097F]/.test(value)) return 'Hindi';
    if (/[\u0980-\u09FF]/.test(value)) return 'Bengali';
    if (/[\u0A80-\u0AFF]/.test(value)) return 'Gujarati';
    if (/[\u0A00-\u0A7F]/.test(value)) return 'Punjabi';
    if (/[\u0D00-\u0D7F]/.test(value)) return 'Malayalam';
    if (/[\u0B00-\u0B7F]/.test(value)) return 'Odia';
    if (/[\u0600-\u06FF]/.test(value)) return 'Urdu';
    return 'Original words';
  }

  /**
   * Translates the complaint so the doctor can read it in English. The patient's
   * exact words are always kept below it; when the AI cannot translate, the
   * original is shown with a note instead of an error.
   */
  async function loadComplaintTranslation() {
    const text = state.conversationPatientText;
    state.conversationPatientEnglish = '';
    state.conversationTranslation = 'idle';

    if (!text || !needsEnglishTranslation(text)) {
      renderConversation();
      return;
    }

    state.conversationTranslation = 'loading';
    renderConversation();

    try {
      const data = await window.VOICECARE_API.translate({ text, target: 'en' });
      if (state.conversationPatientText !== text) return;
      if (data?.translated && data.text) {
        state.conversationPatientEnglish = data.text;
        state.conversationTranslation = 'done';
      } else {
        state.conversationTranslation = 'unavailable';
      }
    } catch {
      if (state.conversationPatientText !== text) return;
      state.conversationTranslation = 'unavailable';
    }

    renderConversation();
  }

  const SPEECH_LANG = {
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

  /** The patient's language from the script they spoke or typed. */
  function detectPatientLanguage(text) {
    const value = String(text || '');
    if (/[\u0B80-\u0BFF]/.test(value)) return 'ta';
    if (/[\u0C80-\u0CFF]/.test(value)) return 'kn';
    if (/[\u0C00-\u0C7F]/.test(value)) return 'te';
    if (/[\u0900-\u097F]/.test(value)) return 'hi';
    if (/[\u0980-\u09FF]/.test(value)) return 'bn';
    if (/[\u0A80-\u0AFF]/.test(value)) return 'gu';
    if (/[\u0A00-\u0A7F]/.test(value)) return 'pa';
    if (/[\u0D00-\u0D7F]/.test(value)) return 'ml';
    if (/[\u0B00-\u0B7F]/.test(value)) return 'or';
    if (/[\u0600-\u06FF]/.test(value)) return 'ur';
    return 'en';
  }

  /** True when the text has at least one Indian-language character. */
  function hasNonLatinScript(text) {
    return /[\u0600-\u06FF\u0900-\u0DFF]/.test(String(text || ''));
  }

  // Unambiguous romanized Indian words (Kanglish, Hinglish, Tanglish). Phone
  // dictation sometimes writes whole sentences in Latin letters, and those must
  // reach the block translator too.
  const ROMANIZED_HINT_RE =
    /\b(bukhar|bukhaar|dard|khansi|sardi|ulti|jwara|nanage|nange|novu|dinagalinda|enakku|enaku|irukku|kaichal|thalai|vayiru|illai|jvaram|noppi|ledu)\b/gi;

  function needsMixedTranslation(text) {
    const value = String(text || '');
    if (hasNonLatinScript(value)) return true;
    const hits = new Set((value.match(ROMANIZED_HINT_RE) || []).map((word) => word.toLowerCase()));
    return hits.size >= 2;
  }

  function scriptLanguageName(code) {
    return (
      {
        ta: 'Tamil',
        kn: 'Kannada',
        te: 'Telugu',
        hi: 'Hindi',
        bn: 'Bengali',
        gu: 'Gujarati',
        pa: 'Punjabi',
        ml: 'Malayalam',
        or: 'Odia',
        ur: 'Urdu'
      }[code] || 'English'
    );
  }

  /** Phones can read text aloud, so a patient who cannot read can still follow. */
  function speechAvailable() {
    return (
      typeof window.speechSynthesis !== 'undefined' &&
      typeof window.SpeechSynthesisUtterance !== 'undefined'
    );
  }

  let activeTtsAudio = null;

  const TTS_CACHE = 'voicecare-tts-v1';
  const TTS_CACHE_MAX = 60;
  let ttsObjectUrl = null;

  /** Keeps the on-device speech cache small. */
  async function trimTtsCache(cache) {
    try {
      const keys = await cache.keys();
      if (keys.length <= TTS_CACHE_MAX) return;
      for (const key of keys.slice(0, keys.length - TTS_CACHE_MAX)) {
        await cache.delete(key);
      }
    } catch {
      // A full cache is not a reason to fail playback.
    }
  }

  /**
   * Plays a spoken question from the phone's own cache first. The first play
   * downloads it once; after that the same question is instant, and it still
   * plays when the internet is gone.
   */
  async function playCachedTts(url, fallbackText, lang) {
    let blob = null;
    try {
      if (typeof caches !== 'undefined') {
        const cache = await caches.open(TTS_CACHE);
        let response = await cache.match(url);
        if (!response) {
          response = await fetch(url);
          if (response.ok) {
            await cache.put(url, response.clone());
            trimTtsCache(cache).catch(() => {});
          }
        }
        if (response && response.ok) blob = await response.blob();
      }
    } catch {
      // No cache available: try the network player below.
    }

    if (blob) {
      try {
        if (ttsObjectUrl) URL.revokeObjectURL(ttsObjectUrl);
        ttsObjectUrl = URL.createObjectURL(blob);
        const audio = new Audio(ttsObjectUrl);
        activeTtsAudio = audio;
        await audio.play();
        return;
      } catch {
        // The cached copy cannot play: let the phone speak it instead.
      }
    }

    if (!speakWithBrowserTts(fallbackText, lang)) {
      try {
        const audio = new Audio(url);
        activeTtsAudio = audio;
        await audio.play();
      } catch {
        // Nothing else can be done here.
      }
    }
  }

  function speakWithBrowserTts(text, langCode) {
    if (!speechAvailable() || !text) return false;
    try {
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(String(text));
      utterance.lang = SPEECH_LANG[langCode] || 'en-IN';
      utterance.rate = 0.9;
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      return false;
    }
  }

  function speakText(text, langCode) {
    const clean = String(text || '').trim();
    if (!clean) return false;

    const lang = String(langCode || 'en').trim().toLowerCase();
    const speechTag = SPEECH_LANG[lang] || 'en-IN';

    if (
      window.VoiceCareNativeTTS &&
      typeof window.VoiceCareNativeTTS.speak === 'function'
    ) {
      try {
        if (window.VoiceCareNativeTTS.speak(clean, speechTag)) {
          return true;
        }
      } catch {
        // Fall through to web audio / browser TTS
      }
    }

    const baseUrl = window.VOICECARE_CONFIG?.getApiBaseUrl?.() || '';

    if (activeTtsAudio) {
      try {
        activeTtsAudio.pause();
      } catch {
        // ignore
      }
      activeTtsAudio = null;
    }

    if (baseUrl && typeof Audio !== 'undefined') {
      try {
        const ttsUrl = `${baseUrl}/api/tts?text=${encodeURIComponent(
          clean.slice(0, 200)
        )}&lang=${encodeURIComponent(lang)}`;
        playCachedTts(ttsUrl, clean, lang).catch(() => {});
        return true;
      } catch {
        // fall through to browser speechSynthesis
      }
    }

    return speakWithBrowserTts(clean, lang);
  }

  function speakButton(turnIndex, part, langCode) {
    return `<button class="speak-btn" type="button" data-speak-turn="${turnIndex}" data-speak-part="${escapeHtml(
      part
    )}" data-speak-lang="${escapeHtml(langCode)}">
      <svg class="icon icon-sm" aria-hidden="true"><use href="#i-speaker"></use></svg>
      Read aloud
    </button>`;
  }

  function speakTurn(button) {
    const part = button.getAttribute('data-speak-part');
    const langCode = button.getAttribute('data-speak-lang') || 'en';
    const turnIndex = Number(button.getAttribute('data-speak-turn'));

    const text =
      part === 'complaint'
        ? state.conversationPatientText
        : part === 'question'
          ? state.conversation[turnIndex]?.questionLocal ||
            state.conversation[turnIndex]?.question
          : state.conversation[turnIndex]?.answer;

    if (!speakText(text, langCode)) {
      showToast('This phone cannot read text aloud. Please read it to the patient.');
    }
  }

  /**
   * The doctor writes in English; the patient sees the same question in their
   * own language, with a button that speaks it out loud.
   */
  async function translateQuestion(turn, { speak = false } = {}) {
    const lang = state.conversationLanguage || 'en';
    if (lang === 'en') {
      turn.questionStatus = 'done';
      renderConversation();
      if (speak) speakText(turn.question, 'en');
      return;
    }
    turn.questionStatus = 'loading';
    renderConversation();
    try {
      // The server already tries every provider before answering, so a second
      // identical call only makes the patient wait longer. Retry once only when
      // the request itself failed (the phone lost the connection).
      let data;
      try {
        data = await window.VOICECARE_API.translate({ text: turn.question, target: lang });
      } catch {
        data = await window.VOICECARE_API.translate({ text: turn.question, target: lang });
      }
      if (data?.translated && data.text) {
        turn.questionLocal = data.text;
        turn.questionStatus = 'done';
      } else {
        turn.questionLocal = '';
        turn.questionStatus = 'unavailable';
      }
    } catch {
      turn.questionLocal = '';
      turn.questionStatus = 'unavailable';
    }
    renderConversation();
    if (speak) {
      speakText(turn.questionLocal || turn.question, turn.questionLocal ? lang : 'en');
    }
  }

  /** The patient may answer in their language (native script or romanized); the doctor sees it in English. */
  async function translateAnswer(turn) {
    const detected = detectPatientLanguage(turn.answer);
    if (detected !== 'en' && (!state.conversationLanguage || state.conversationLanguage === 'en')) {
      state.conversationLanguage = detected;
      window.VOICECARE_CONVERSATION_LANG = detected;
    }
    if (!needsAnswerTranslation(turn.answer)) {
      turn.answerStatus = 'done';
      renderConversation();
      return;
    }
    const sourceHint = detected !== 'en' ? detected : state.conversationLanguage || 'en';
    const isNativeScript = detected !== 'en';
    turn.answerStatus = 'loading';
    renderConversation();
    try {
      const request = { text: turn.answer, target: 'en', allowRomanized: !isNativeScript, sourceHint };
      // Same reasoning as the question: a repeated call cannot succeed where the
      // server's whole provider chain just failed, so only retry a broken request.
      let data;
      try {
        data = await window.VOICECARE_API.translate(request);
      } catch {
        data = await window.VOICECARE_API.translate(request);
      }
      if (data?.translated && data.text) {
        turn.answerEnglish = data.text;
        turn.answerStatus = 'done';
      } else if (data?.source === 'already-english') {
        turn.answerEnglish = '';
        turn.answerStatus = 'done';
      } else {
        turn.answerEnglish = '';
        turn.answerStatus = 'unavailable';
      }
    } catch {
      turn.answerEnglish = '';
      turn.answerStatus = 'unavailable';
    }
    renderConversation();
  }

  function showQuestionToPatient() {
    const question = sanitizeInput($('conversation-question').value, 300);
    if (!question) {
      showToast("Type the doctor's question first.");
      $('conversation-question').focus();
      return;
    }

    const last = state.conversation[state.conversation.length - 1];
    let turn;
    if (last && !last.answer) {
      // Re-sending replaces the question the patient has not answered yet.
      turn = last;
      turn.question = question;
      turn.questionLocal = '';
    } else {
      if (state.conversation.length >= MAX_CONVERSATION_TURNS) {
        showToast('That is enough for one consultation — end the conversation to create the summary.');
        return;
      }
      turn = { question, questionLocal: '', answer: '', answerEnglish: '' };
      state.conversation.push(turn);
    }

    $('conversation-question').value = '';
    setConversationStatus('');
    renderConversation();
    translateQuestion(turn, { speak: true });
    $('conversation-answer')?.focus();
  }

  function addConversationTurn() {
    const answer = sanitizeInput($('conversation-answer').value, 1000);
    if (!answer) {
      showToast("Type or dictate the patient's answer first.");
      $('conversation-answer').focus();
      return;
    }

    const last = state.conversation[state.conversation.length - 1];
    if (!last || last.answer) {
      showToast('Show the patient a question first, then add their answer.');
      $('conversation-question').focus();
      return;
    }

    last.answer = answer;
    last.answerEnglish = '';
    last.answerStatus = needsAnswerTranslation(answer) ? 'loading' : 'done';
    $('conversation-answer').value = '';
    setConversationStatus('');
    renderConversation();
    translateAnswer(last);
  }

  function renderConversation() {
    const thread = $('conversation-thread');
    if (!thread) return;

    const complaint = state.conversationPatientText || 'No complaint recorded yet.';
    const english = state.conversationPatientEnglish;
    const lang = state.conversationLanguage || detectPatientLanguage(complaint);
    const langLabel = scriptLanguageName(lang);
    const bubbles = [];

    // What the doctor reads: the complaint in English (when translated) with the
    // patient's own words underneath.
    bubbles.push(
      `<div class="chat-row chat-row-doctor">
         <div class="chat-bubble chat-bubble-doctor">
           <span class="chat-who">Patient's complaint${english ? ' · English' : ''}</span>
           <p>${escapeHtml(english || complaint)}</p>
           ${
             english
               ? `<p class="chat-original">Original words (${escapeHtml(
                   complaintLanguageLabel(complaint)
                 )}): ${escapeHtml(complaint)}</p>`
               : state.conversationTranslation === 'loading'
                 ? '<p class="chat-original">Translating the complaint…</p>'
                 : state.conversationTranslation === 'unavailable'
                   ? '<p class="chat-original">English translation is unavailable right now — showing the patient\'s original words.</p>'
                   : ''
           }
         </div>
       </div>`
    );

    state.conversation.forEach((turn, index) => {
      if (turn.question) {
        bubbles.push(
          `<div class="chat-row chat-row-doctor">
             <div class="chat-bubble chat-bubble-doctor">
               <span class="chat-who">You asked · English</span>
               <p>${escapeHtml(turn.question)}</p>
             </div>
           </div>`,
          `<div class="chat-row chat-row-patient">
             <div class="chat-bubble chat-bubble-patient">
               <span class="chat-who">Shown to patient${
                 turn.questionLocal ? ` · ${escapeHtml(langLabel)}` : ''
               }</span>
               <p lang="${escapeHtml(lang)}">${escapeHtml(turn.questionLocal || turn.question)}</p>
               ${
                 turn.questionStatus === 'loading'
                   ? `<p class="chat-original">Translating to ${escapeHtml(langLabel)}…</p>`
                   : !turn.questionLocal && lang !== 'en' && turn.questionStatus === 'unavailable'
                     ? '<p class="chat-original">Translation unavailable — read the English question to the patient.</p>'
                     : ''
               }
               ${speakButton(index, 'question', turn.questionLocal ? lang : 'en')}
             </div>
           </div>`
        );
      }

      if (turn.answer) {
        bubbles.push(
          `<div class="chat-row chat-row-patient">
             <div class="chat-bubble chat-bubble-patient">
               <span class="chat-who">Patient answered · ${escapeHtml(
                 complaintLanguageLabel(turn.answer)
               )}</span>
               <p>${escapeHtml(turn.answer)}</p>
               ${
                 turn.answerEnglish
                   ? `<p class="chat-original"><strong>In English:</strong> ${escapeHtml(
                       turn.answerEnglish
                     )}</p>`
                   : turn.answerStatus === 'loading'
                     ? '<p class="chat-original">Translating to English…</p>'
                     : turn.answerStatus === 'unavailable'
                       ? '<p class="chat-original">English translation unavailable right now.</p>'
                       : ''
               }
             </div>
           </div>`
        );
      } else if (turn.question) {
        bubbles.push('<p class="chat-waiting">Waiting for the patient\'s answer…</p>');
      }
    });

    thread.innerHTML = bubbles.join('');

    const note = $('conversation-turn-note');
    if (note) {
      const answered = state.conversation.filter((turn) => turn.answer).length;
      note.textContent = answered
        ? `${answered} answer${answered === 1 ? '' : 's'} added to this consultation.`
        : 'No answers yet. Ask the patient, then add their answer below.';
    }

    const endLabel = $('conversation-end-label');
    if (endLabel) {
      endLabel.textContent = state.conversation.length
        ? 'End conversation & create summary'
        : 'End conversation';
    }

  }

  function startConversation({ patientText, isDemo = false, entry = null }) {
    if (entry) {
      // Opened from an existing summary: keep that visit and the questions
      // already recorded, so "End conversation" rewrites this report instead of
      // saving a second one.
      state.currentEntry = entry;
      state.conversation = (Array.isArray(entry.followUpAnswers) ? entry.followUpAnswers : [])
        .filter(
          (turn) => turn && String(turn.question || '').trim() && String(turn.answer || '').trim()
        )
        .map((turn) => ({
          question: String(turn.question),
          questionLocal: String(turn.questionLocal || ''),
          answer: String(turn.answer),
          answerEnglish: String(turn.answerEnglish || '')
        }));
    } else if (state.conversationPatientText !== patientText) {
      // Same complaint keeps the turns already recorded, so going back from the
      // summary does not throw away the doctor's questions.
      state.conversation = [];
    }
    state.conversationPatientText = patientText;
    state.isSampleDemo = Boolean(isDemo);
    // The patient's question is shown in the language they spoke.
    state.conversationLanguage = detectPatientLanguage(patientText);
    window.VOICECARE_CONVERSATION_LANG = state.conversationLanguage;
    state.conversationSuggestions = [];
    state.conversationPatientEnglish = '';
    state.conversationTranslation = 'idle';

    const demoNote = $('conversation-demo-note');
    if (demoNote) demoNote.classList.toggle('hidden', !isDemo);
    const questionBox = $('conversation-question');
    if (questionBox) questionBox.value = '';
    const answerBox = $('conversation-answer');
    if (answerBox) answerBox.value = '';
    setConversationStatus('');

    renderConversation();
    navigate('conversation');
    loadComplaintTranslation();
  }

  /** "End conversation": the summary is written from the complaint + answers. */
  function endConversation() {
    if (!state.conversationPatientText) {
      showToast("Record the patient's complaint before ending the conversation.");
      navigate('input');
      return;
    }

    // A question the patient never answered must not reach the report.
    const turns = state.conversation
      .filter((turn) => turn && String(turn.question || '').trim() && String(turn.answer || '').trim())
      .map((turn) => ({
        question: turn.question,
        answer: turn.answer,
        answerEnglish: turn.answerEnglish || ''
      }));
    const isDemo = Boolean(state.isSampleDemo);

    // Any pending suggestion request belongs to the conversation being closed.
    state.conversationRequestId += 1;
    state.conversationBusy = false;
    state.conversationSuggestions = [];
    state.isSampleDemo = false;

    runAiSummarization({
      patientText: state.conversationPatientText,
      extraNotes: followUpTranscript(turns),
      followUpAnswers: turns,
      isDemo
    });
  }

  function populateEditForm() {
    const entry = state.currentEntry;
    if (!entry) return;
    // The form edits the English summary the doctor reads, because that is the
    // only summary the app shows or shares.
    const s = entry.englishSummary || entry.summary || {};

    $('edit-main-concern').value = s.mainHealthConcern || '';
    $('edit-symptoms').value = (s.symptoms || []).join('\n');
    $('edit-duration').value = s.duration || '';
    $('edit-severity').value = s.severity || '';
    $('edit-history').value = s.relevantMedicalHistory || '';
    $('edit-meds').value = s.currentMedications || '';
    $('edit-observations').value = s.additionalObservations || '';
    $('edit-questions').value = (s.questionsToAskDoctor || []).join('\n');
    $('edit-extra-notes').value = '';
    $('edit-confirm-checkbox').checked = Boolean(entry.confirmed);
  }

  function renderPdfPreview() {
    const entry = state.currentEntry;
    if (!entry) return;

    // Confirm is only offered when there is something to confirm.
    const english = englishSummarySections(entry);
    $('pdf-unconfirmed-banner').style.display = !entry.confirmed && english ? 'block' : 'none';
    $('btn-quick-confirm')?.classList.toggle('hidden', !english);

    const dateStr = new Date(entry.updatedAt || entry.createdAt).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short'
    });
    const infoLine = window.VOICECARE_PDF?.patientLine?.(entry) || '';
    $('pdf-meta-line').textContent = `${infoLine ? `${infoLine} • ` : ''}Prepared: ${dateStr}`;

    const flags = (Array.isArray(entry.urgentFlags) ? entry.urgentFlags : []).filter(Boolean);
    const flagHtml = flags.length
      ? `<section class="alert alert-danger" style="display:block; margin-bottom: 12px;">
           <p class="alert-title">Urgent words said by the patient</p>
           <ul class="urgent-flag-list">${flags.map((flag) => `<li>${escapeHtml(flag)}</li>`).join('')}</ul>
           <p class="urgent-call-line">If this is an emergency, call 108.</p>
         </section>`
      : '';

    const possible = (Array.isArray(entry.possibleSymptoms) ? entry.possibleSymptoms : [])
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .slice(0, 6);
    const possibleHtml = possible.length
      ? `<div class="possible-panel" style="margin-top: 12px;">
           <p class="summary-lang-label">Possible symptoms to ask about</p>
           <p class="panel-sub">AI suggestions — not the patient's words. Not a diagnosis.</p>
           <ul class="record-list">${possible.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
         </div>`
      : '';

    $('pdf-preview-body').innerHTML = `
      ${flagHtml}
      <p class="summary-lang-label">Summary for the doctor · English</p>
      ${english
        ? buildSummarySectionHtml(english)
        : `<div class="alert alert-warning" style="display: block;">
             <p class="alert-title">English summary not ready</p>
             <p>The AI could not translate this visit yet. Generate it again from the recorded complaint.</p>
             <button id="btn-pdf-regenerate" class="btn btn-secondary btn-sm" type="button" style="margin-top: 10px;">
               Regenerate English summary
             </button>
           </div>`}
      ${possibleHtml}
    `;

    $('btn-pdf-regenerate')?.addEventListener('click', () => {
      if (!state.currentEntry?.patientText) {
        showToast('Original description is unavailable for regeneration.');
        return;
      }
      const answers = state.currentEntry.followUpAnswers || [];
      runAiSummarization({
        patientText: state.currentEntry.patientText,
        extraNotes: followUpTranscript(answers),
        followUpAnswers: answers,
        endpoint: 'regenerate'
      });
    });
  }

  function abortActiveSummaryRequest() {
    state.activeRequestId += 1;
    if (state.activeSummaryAbortController) {
      state.activeSummaryAbortController.abort();
      state.activeSummaryAbortController = null;
    }
  }

  function saveNonDemoEntry(entry) {
    if (!entry || entry.isDemo) return;
    window.VOICECARE_STORAGE.saveHistoryEntry(entry);
    persistEntryToCloud(entry);
  }

  async function runAiSummarization({
    patientText,
    extraNotes = '',
    followUpAnswers = state.pendingFollowUpAnswers,
    endpoint = 'summarize',
    isDemo = false
  }) {
    // The follow-up conversation travels with the visit so the summary can use
    // every answer and the patient's words tab can show the questions asked.
    const answers = (Array.isArray(followUpAnswers) ? followUpAnswers : []).filter(
      (turn) => turn && String(turn.question || '').trim() && String(turn.answer || '').trim()
    );
    state.pendingFollowUpAnswers = answers;

    abortActiveSummaryRequest();
    const requestId = state.activeRequestId;
    const controller = new AbortController();
    state.activeSummaryAbortController = controller;
    navigate('processing');

    const step1 = $('proc-step-1');
    const step2 = $('proc-step-2');
    const step3 = $('proc-step-3');
    step1.classList.add('is-active');
    step2.classList.remove('is-active');
    step3.classList.remove('is-active');

    const t1 = setTimeout(() => step2.classList.add('is-active'), 450);
    const t2 = setTimeout(() => step3.classList.add('is-active'), 950);

    try {
      // Mixed-language intake: translate every spoken block into English
      // first, then write the summary from that English text. The patient's
      // original words stay on the visit for the "Patient's words" tab.
      let blockTranslation = null;
      if (needsMixedTranslation(patientText) || needsMixedTranslation(extraNotes)) {
        const subtitle = $('processing-subtitle');
        if (subtitle) subtitle.textContent = 'Translating each language block into English…';
        try {
          blockTranslation = await window.VOICECARE_API.translateBlocks({
            text: [patientText, extraNotes].filter(Boolean).join('\n\n'),
            signal: controller.signal
          });
        } catch (error) {
          if (error?.name === 'AbortError') return;
          blockTranslation = null;
        }
        if (requestId !== state.activeRequestId) return;
        if (subtitle) {
          subtitle.textContent =
            blockTranslation?.translatedBlocks > 0
              ? `Translated ${blockTranslation.translatedBlocks} of ${blockTranslation.blocks.length} language blocks into English.`
              : 'BharatCare is structuring the complaint in English without changing its meaning.';
        }
      }
      const useEnglishSource = Boolean(
        blockTranslation &&
          blockTranslation.translatedBlocks > 0 &&
          String(blockTranslation.englishText || '').trim()
      );
      const summarySourceText = useEnglishSource ? blockTranslation.englishText : patientText;
      const summarySourceLanguage = useEnglishSource ? 'en' : state.language;
      const summaryExtraNotes = useEnglishSource ? '' : extraNotes;
      const summaryAnswers = useEnglishSource ? [] : answers;
      const detectedBlockLanguage = useEnglishSource ? blockTranslation?.languages?.[0] || '' : '';

      const result = await window.VOICECARE_API.generateSummary({
        patientText: summarySourceText,
        language: summarySourceLanguage,
        extraNotes: summaryExtraNotes,
        followUpAnswers: summaryAnswers,
        demoMode: Boolean(isDemo),
        endpoint,
        signal: controller.signal
      });

      clearTimeout(t1);
      clearTimeout(t2);
      if (requestId !== state.activeRequestId) return;

      const langObj = window.VOICECARE_I18N[state.language] || window.VOICECARE_I18N.en;
      const now = new Date().toISOString();
      const demoMode = Boolean(isDemo || state.currentEntry?.isDemo);

      const entry = {
        id: state.currentEntry?.id || `vc_${Date.now()}`,
        patientName: demoMode ? 'Demo sample' : state.user?.name || '',
        patientText,
        // Ties the visit to a patient record so later corrections show here (never for demo samples).
        // Preserve the original patient link when regenerating or adding follow-up answers.
        patientId: demoMode
          ? null
          : state.currentEntry?.patientId || window.VOICECARE_STORAGE.getActivePatientId(),
        isDemo: demoMode,
        language: state.language,
        // Follow the words the patient actually used, not the menu language: a
        // patient can type Hindi while the app itself is in English.
        detectedLanguage: detectedBlockLanguage || result.metadata?.detectedLanguage || state.language,
        languageLabel: detectedBlockLanguage
          ? scriptLanguageName(detectedBlockLanguage)
          : result.metadata?.detectedLanguageLabel || langObj.nativeName,
        summary: result.summary,
        englishSummary: result.englishSummary,
        urgentFlags: Array.isArray(result.urgentFlags) ? result.urgentFlags : [],
        // Fixed English symptom names for the History tabs (never a denied symptom).
        symptoms: Array.isArray(result.symptomTags) ? result.symptomTags : [],
        // AI suggestions shown separately from the patient's own symptoms.
        possibleSymptoms: Array.isArray(result.possibleSymptoms) ? result.possibleSymptoms : [],
        missingInfo: Array.isArray(result.missingInfo) ? result.missingInfo : [],
        followUpAnswers: answers,
        // Snapshot the quick-info card so an old summary keeps the details it
        // was created with, even if the patient edits the card later.
        quickInfo: demoMode
          ? null
          : state.currentEntry?.quickInfo || window.VOICECARE_STORAGE.getProfile(),
        metadata: result.metadata,
        // Mixed-language evidence: the English source and each block's language.
        englishText: useEnglishSource ? blockTranslation.englishText : '',
        blockLanguages: blockTranslation?.languages || [],
        translatedBlockCount: blockTranslation?.translatedBlocks || 0,
        confirmed: false,
        synced: false,
        createdAt: state.currentEntry?.createdAt || now,
        updatedAt: now
      };

      state.currentEntry = entry;
      saveNonDemoEntry(entry);
      const saveError = demoMode ? '' : window.VOICECARE_STORAGE.consumeLastWriteError?.();

      renderSummaryScreen();
      navigate('summary');
      if (saveError) showToast(saveError);
    } catch (err) {
      clearTimeout(t1);
      clearTimeout(t2);
      if (requestId !== state.activeRequestId || err?.name === 'AbortError') return;
      showToast(err.message || 'Failed to generate summary.');
      navigate('input', { pushHistory: false });
    } finally {
      if (state.activeSummaryAbortController === controller) {
        state.activeSummaryAbortController = null;
      }
    }
  }

  /* ---------------------------------------------------------------- *
   * AI server wake-up
   * The free host sleeps after a quiet period, and the first request then
   * takes many seconds. One quiet ping on app start, and one when Settings
   * opens, keeps the demo warm and tells the doctor what is happening.
   * ---------------------------------------------------------------- */

  function renderServerStatus() {
    const el = $('settings-server-status');
    if (!el) return;
    const info = state.serverStatus;
    if (!info) {
      el.textContent = 'Checking…';
      return;
    }
    if (info.ok) {
      el.textContent = `Ready · ${info.ms} ms`;
      return;
    }
    el.textContent = 'Not reachable — tap to try again';
  }

  function warmBackend() {
    const el = $('settings-server-status');
    if (el) el.textContent = 'Waking the server…';
    const started = Date.now();
    return Promise.resolve(window.VOICECARE_API?.checkHealth?.({ force: true }))
      .then(() => {
        state.serverStatus = { ok: true, ms: Date.now() - started };
      })
      .catch(() => {
        state.serverStatus = { ok: false, ms: Date.now() - started };
      })
      .finally(renderServerStatus);
  }

  /** Reads the doctor-ready sections aloud in simple English. */
  function readSummaryAloud() {
    const entry = state.currentEntry;
    if (!entry) return;
    const english = englishSummarySections(entry) || {};
    const skip = /^not mentioned by patient$/i;
    const parts = [
      english.mainHealthConcern,
      Array.isArray(english.symptoms) ? english.symptoms.join(', ') : '',
      english.duration,
      english.severity,
      english.relevantMedicalHistory,
      english.currentMedications
    ]
      .map((value) => String(value || '').trim())
      .filter((value) => value && !skip.test(value));

    if (!parts.length) {
      showToast('There is nothing to read aloud for this visit yet.');
      return;
    }
    speakText(`Consultation summary. ${parts.join('. ')}.`, 'en');
  }

  function updateSyncStatusUi() {
    const titleEl = $('settings-sync-title');
    const statusEl = $('settings-sync-status');
    if (!statusEl) return;
    if (!state.user || state.user.mode !== 'supabase') {
      if (titleEl) titleEl.textContent = 'Cloud backup & sync';
      statusEl.textContent = 'Guest mode (stored on this phone only)';
      return;
    }
    if (titleEl) {
      titleEl.textContent = state.user.email ? `Cloud sync · ${state.user.email}` : 'Cloud backup & sync';
    }
    if (state.syncing) {
      statusEl.textContent = 'Syncing summaries…';
    } else if (state.syncStatusText) {
      statusEl.textContent = state.syncStatusText;
    } else {
      const hCount = window.VOICECARE_STORAGE.getHistory(state.user.uid).length;
      statusEl.textContent = `Tap to sync now (${hCount} saved summar${hCount === 1 ? "y" : "ies"})`;
    }
  }

  function isCloudOk(res) {
    return res === true || (res && typeof res === 'object' && res.ok === true);
  }

  function normalizeSummaryLoad(res) {
    if (Array.isArray(res)) return { ok: true, items: res };
    if (res && res.ok && Array.isArray(res.items)) return res;
    if (res && res.ok === false) return res;
    return { ok: false, error: 'Could not load cloud summaries.' };
  }

  function persistEntryToCloud(entry) {
    const user = state.user;
    if (!user || user.mode !== 'supabase') return;
    window.VOICECARE_SUPABASE?.syncSummaryToCloud?.(user, entry)
      ?.then((res) => {
        if (isCloudOk(res)) {
          window.VOICECARE_STORAGE.saveHistoryEntry({ ...entry, synced: true }, user.uid);
          state.syncStatusText = 'All summaries synced';
        } else if (res?.error) {
          state.syncStatusText = res.error;
        }
        updateSyncStatusUi();
      })
      ?.catch(() => {});
  }

  function maybeAutoSync() {
    if (!state.user || state.user.mode !== 'supabase') return;
    if (state.syncing || Date.now() - state.lastSyncAt < 8000) return;
    syncAccountData(state.user, { adoptGuest: true, silent: true }).catch(() => {});
  }

  async function syncAccountData(user, { adoptGuest = true, silent = false } = {}) {
    if (!user || user.mode !== 'supabase') return;
    if (state.syncing) return;
    state.syncing = true;
    updateSyncStatusUi();

    try {
      if (adoptGuest) {
        window.VOICECARE_STORAGE.adoptGuestDataForUser(user.uid);
      }

      // The quick-info card follows the account, but only fills a blank card:
      // details already saved on this phone always win.
      const cloudProfile = await window.VOICECARE_SUPABASE.loadCloudProfile?.(user)?.catch(() => null);
      if (
        cloudProfile?.ok &&
        cloudProfile.profile &&
        !window.VOICECARE_STORAGE.isProfileCleared?.(user.uid)
      ) {
        const cp = cloudProfile.profile;
        const hasCloud = Boolean(cp.name || cp.age || cp.bloodGroup || cp.allergies);
        const localProfile = window.VOICECARE_STORAGE.getProfile();
        const hasLocal = Boolean(
          localProfile.name || localProfile.age || localProfile.bloodGroup || localProfile.allergies
        );
        if (hasCloud && !hasLocal && window.VOICECARE_STORAGE.getPatients().length === 0) {
          window.VOICECARE_STORAGE.saveProfile(cp);
        }
      }

      // Immediately reflect any locally adopted summaries/reminders before network returns
      if (state.currentScreen === 'home') renderHomeStats();
      if (state.currentScreen === 'history') renderHistory();

      const rawSumRes = await window.VOICECARE_SUPABASE.loadCloudSummaries(user).catch((e) => ({
        ok: false,
        error: e.message
      }));

      const sumRes = normalizeSummaryLoad(rawSumRes);
      const syncErrors = [];

      if (sumRes.authExpired) {
        state.syncStatusText = 'Sign-in session expired. Please sign out and sign in again to sync.';
        if (!silent) showToast(state.syncStatusText);
        return;
      }

      if (sumRes.ok) {
        // A visit deleted on this phone must not come back from the cloud.
        const deletedIds = window.VOICECARE_STORAGE.getDeletedIds();
        const deletedSet = new Set(deletedIds);
        if (deletedIds.length) {
          await window.VOICECARE_SUPABASE.deleteCloudSummariesBatch?.(user, deletedIds);
          window.VOICECARE_STORAGE.clearDeletedIds();
        }

        const cloudSummaries = sumRes.items.filter((c) => c?.id && !deletedSet.has(c.id));
        const localList = window.VOICECARE_STORAGE.getHistory(user.uid);
        const cloudMap = new Map(cloudSummaries.map((c) => [c.id, c]));
        const mergedMap = new Map();

        for (const c of cloudSummaries) {
          mergedMap.set(c.id, { ...c, synced: true });
        }

        // A visit that exists only on this phone is kept and re-uploaded. It is
        // never dropped just because the cloud copy is missing.
        const unsyncedToUpload = [];
        for (const l of localList) {
          if (!l || !l.id || deletedSet.has(l.id)) continue;
          const c = cloudMap.get(l.id);
          if (!c) {
            mergedMap.set(l.id, { ...l, synced: false });
            unsyncedToUpload.push(l);
            continue;
          }
          const lTime = String(l.updatedAt || l.createdAt || '');
          const cTime = String(c.updatedAt || c.createdAt || '');
          if (lTime > cTime) {
            mergedMap.set(l.id, { ...l, synced: false });
            unsyncedToUpload.push(l);
          }
        }

        const sortedSummaries = Array.from(mergedMap.values()).sort((a, b) =>
          String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''))
        );
        window.VOICECARE_STORAGE.replaceHistory(sortedSummaries, user.uid);

        if (unsyncedToUpload.length > 0) {
          const batchRes = await window.VOICECARE_SUPABASE.syncSummariesBatchToCloud?.(
            user,
            unsyncedToUpload
          );
          if (batchRes?.ok) {
            const uploadedIds = new Set(unsyncedToUpload.map((e) => e.id));
            const nextList = window.VOICECARE_STORAGE.getHistory(user.uid).map((item) =>
              uploadedIds.has(item.id) ? { ...item, synced: true } : item
            );
            window.VOICECARE_STORAGE.replaceHistory(nextList, user.uid);
          } else if (batchRes?.error) {
            syncErrors.push(batchRes.error);
          }
        }
      } else if (sumRes.error) {
        syncErrors.push(sumRes.error);
      }

      state.lastSyncAt = Date.now();
      if (syncErrors.length > 0) {
        state.syncStatusText = `Sync issue: ${syncErrors[0]}`;
        if (!silent) showToast(state.syncStatusText);
      } else {
        const hLen = window.VOICECARE_STORAGE.getHistory(user.uid).length;
        state.syncStatusText = `Synced (${hLen} saved summar${hLen === 1 ? 'y' : 'ies'})`;
      }

      if (state.currentScreen === 'home') renderHomeStats();
      if (state.currentScreen === 'history') renderHistory();
    } finally {
      state.syncing = false;
      updateSyncStatusUi();
    }
  }

  function refreshDraftBoxForActiveUser() {
    const box = $('patient-input-box');
    if (!box) return;
    box.value = window.VOICECARE_STORAGE.getDraftText();
    updateInputMeta();
  }

  /** English concern, used everywhere the doctor reads a visit title. */
  function entryConcern(entry) {
    return entry?.englishSummary?.mainHealthConcern || entry?.summary?.mainHealthConcern || 'Health summary';
  }

  /**
   * History page: one tab per symptom, a patient search and a date filter.
   * A visit with several symptoms is listed in each matching tab; it is still
   * one saved record, so opening or deleting it changes one visit only.
   */
  function renderHistory() {
    const TABS = window.VOICECARE_SYMPTOM_TABS;
    const all = window.VOICECARE_STORAGE.getHistory();
    const container = $('history-list');
    if (!container || !TABS) return;

    const counts = TABS.countPatientsByTag(all);
    const query = $('history-search')?.value || '';
    const date = $('history-date-filter')?.value || 'all';
    if (!state.historyTag || (!counts[state.historyTag] && state.historyTag !== 'All')) {
      state.historyTag = 'All';
    }

    const tabsEl = $('history-symptom-tabs');
    if (tabsEl) {
      tabsEl.innerHTML = ['All', ...TABS.SYMPTOM_TAGS]
        .map((tag) => {
          const active = state.historyTag === tag;
          return `
            <button class="symptom-tab${active ? ' is-active' : ''}" data-symptom-tab="${escapeHtml(tag)}" type="button" role="tab" aria-selected="${active ? 'true' : 'false'}">
              <span class="symptom-tab-name">${escapeHtml(tag)}</span>
              <span class="symptom-tab-count">${counts[tag] || 0}</span>
            </button>`;
        })
        .join('');
    }

    const list = TABS.filterVisits(all, { tag: state.historyTag, query, date });
    if (!list.length) {
      const emptyMsg = !all.length
        ? 'No saved summaries yet. Record a patient and the visit appears here.'
        : 'No visits match this tab, search or date filter.';
      container.innerHTML = `<div class="empty-state">${escapeHtml(emptyMsg)}</div>`;
      return;
    }

    container.innerHTML = list
      .map((item) => {
        const info = entryQuickInfo(item);
        const name = info.name || item.patientName || 'Patient';
        const tags = TABS.tagsForEntry(item);
        const urgent = TABS.isUrgent(item);
        const when = TABS.formatVisitWhen(item);
        const meta = [info.age ? `${info.age} yrs` : '', info.gender || '', when]
          .filter(Boolean)
          .join(' · ');
        return `
          <div class="item history-item${urgent ? ' is-urgent' : ''}" data-hist-open="${escapeHtml(item.id)}" role="button" tabindex="0">
            <div class="item-head">
              <span class="item-title">${escapeHtml(name)}</span>
              ${urgent ? '<span class="badge badge-sm is-urgent">Urgent</span>' : '<span class="badge">' + escapeHtml(item.languageLabel || 'English') + '</span>'}
            </div>
            <p class="item-meta">${escapeHtml(meta)}</p>
            <p class="item-meta">Problem: ${escapeHtml(entryConcern(item))}</p>
            <div class="symptom-chips">
              ${tags.map((tag) => `<span class="symptom-chip">${escapeHtml(tag)}</span>`).join('')}
            </div>
            <div class="item-actions">
              <button class="btn btn-secondary btn-sm" data-hist-open="${escapeHtml(item.id)}" type="button">
                Open summary
              </button>
              <button class="btn btn-danger btn-sm" data-hist-del="${escapeHtml(item.id)}" type="button">
                Delete
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function openHistoryEntry(id) {
    const found = window.VOICECARE_STORAGE.getHistory().find((x) => x.id === id);
    if (!found) return;
    state.currentEntry = found;
    renderSummaryScreen();
    navigate('summary');
  }

  function deleteHistoryEntry(id) {
    window.VOICECARE_STORAGE.deleteHistoryEntry(id);
    window.VOICECARE_SUPABASE?.deleteCloudSummary?.(state.user, id);
    if (state.currentEntry?.id === id) state.currentEntry = null;
    renderHistory();
    showToast('Saved summary deleted.');
  }

  function formatEntryDate(entry) {
    return IN_DATE_FMT.format(new Date(entry?.updatedAt || entry?.createdAt || Date.now()));
  }

  /**
   * Applies a change to one saved visit: local storage first (instant, works
   * offline), then the cloud copy in the background.
   */
  function updateEntry(id, patch) {
    const entry = window.VOICECARE_STORAGE.getHistory().find((item) => item.id === id);
    if (!entry) return null;
    const updated = { ...entry, ...patch, synced: false, updatedAt: new Date().toISOString() };
    window.VOICECARE_STORAGE.saveHistoryEntry(updated);
    if (state.currentEntry?.id === id) state.currentEntry = updated;
    persistEntryToCloud(updated);
    return updated;
  }

  /** Doctor view: one card per visit, with review state and visit notes. */
  function sortVisitsNewestFirst(list) {
    return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
      const tb = Date.parse(b?.createdAt || b?.updatedAt || 0) || 0;
      const ta = Date.parse(a?.createdAt || a?.updatedAt || 0) || 0;
      return tb - ta;
    });
  }

  function removePatientFromStorageAndCloud(id) {
    if (!id) return;
    window.VOICECARE_STORAGE.deletePatient(id);
    if (state.editingPatientId === id) closePatientForm();
    if (state.user?.mode === 'supabase') {
      const remainingActive = window.VOICECARE_STORAGE.getActivePatient();
      window.VOICECARE_SUPABASE
        ?.syncProfileToCloud?.(state.user, remainingActive ? window.VOICECARE_STORAGE.getProfile() : null)
        ?.catch?.(() => {});
    }
  }

  function findPatientForEntry(entry) {
    if (!entry) return null;
    const patients = window.VOICECARE_STORAGE.getPatients();
    if (entry.patientId) {
      const byId = patients.find((p) => p.id === entry.patientId);
      if (byId) return byId;
    }
    const targetName = String(entry.quickInfo?.name || entry.patientName || '').trim().toLowerCase();
    if (!targetName) return null;
    return patients.find((p) => String(p.name || '').trim().toLowerCase() === targetName) || null;
  }

  /** Canonical key linking active patient records and historical visits without double-counting. */
  function entryPatientKey(entry, activeByName = null) {
    if (!entry) return '';
    if (entry.patientId) return `id:${entry.patientId}`;
    const norm = String(entry.quickInfo?.name || entry.patientName || '').trim().toLowerCase();
    if (norm) {
      if (activeByName && activeByName.has(norm)) return activeByName.get(norm);
      return `name:${norm}`;
    }
    return `visit:${entry.id}`;
  }

  /** Cumulative patient count across active records and saved/reviewed consultations. */
  function countDoctorViewPatients(patients, history) {
    const keys = new Set();
    const activeByName = new Map();
    (Array.isArray(patients) ? patients : []).forEach((p) => {
      if (!p) return;
      const norm = String(p.name || '').trim().toLowerCase();
      const key = p.id ? `id:${p.id}` : norm ? `name:${norm}` : '';
      if (key) keys.add(key);
      if (norm && key && !activeByName.has(norm)) activeByName.set(norm, key);
    });
    (Array.isArray(history) ? history : []).forEach((entry) => {
      const key = entryPatientKey(entry, activeByName);
      if (key) keys.add(key);
    });
    return keys.size;
  }

  function renderDoctorView() {
    const container = $('doctor-list');
    if (!container) return;
    const list = sortVisitsNewestFirst(window.VOICECARE_STORAGE.getHistory());
    const patients = window.VOICECARE_STORAGE.getPatients();
    const totalPatients = countDoctorViewPatients(patients, list);
    const reviewedCount = list.filter((item) => item.reviewedAt).length;
    const statsBar = $('doctor-patient-count');
    if (statsBar) {
      statsBar.innerHTML = `<span class="doctor-stats-pill">${totalPatients} patient${totalPatients === 1 ? '' : 's'}</span><span class="doctor-stats-meta">${list.length} visit${list.length === 1 ? '' : 's'} · ${reviewedCount} reviewed</span>`;
    }

    if (!list.length) {
      container.innerHTML = `<div class="empty-state">No visits yet. Describe a health concern and the summary will appear here for your doctor.</div>`;
      return;
    }

    const activeByName = new Map();
    const patientsById = new Map();
    patients.forEach((p) => {
      if (p?.id) patientsById.set(p.id, p);
      const norm = String(p?.name || '').trim().toLowerCase();
      if (norm && p?.id && !activeByName.has(norm)) activeByName.set(norm, `id:${p.id}`);
    });

    // Group visits by patient (preserving newest-patient-first order) so returning
    // patients show one card with an incrementing visit count and every visit's problem.
    const groups = [];
    const groupMap = new Map();
    list.forEach((entry) => {
      const key = entryPatientKey(entry, activeByName);
      let group = groupMap.get(key);
      if (!group) {
        group = { key, visits: [] };
        groupMap.set(key, group);
        groups.push(group);
      }
      group.visits.push(entry);
    });

    container.innerHTML = groups
      .map((group) => {
        const latest = group.visits[0];
        const info = entryQuickInfo(latest, patientsById);
        const quick = [
          info.age ? `${info.age} yrs` : '',
          info.gender || '',
          info.bloodGroup ? `Blood group ${info.bloodGroup}` : '',
          info.allergies ? `Allergies: ${info.allergies}` : ''
        ]
          .filter(Boolean)
          .join(' · ');
        const allReviewed = group.visits.every((v) => Boolean(v.reviewedAt));
        const visitCount = group.visits.length;
        const expanded = state.expandedDoctorPatients.has(group.key);

        const visitsHtml = group.visits
          .map((entry, idx) => {
            const visitNumber = visitCount - idx;
            const flags = (Array.isArray(entry.urgentFlags) ? entry.urgentFlags : []).filter(Boolean).slice(0, 4);
            const photos = window.VOICECARE_STORAGE.getPhotos(entry.id);
            const symLine = patientVisitSymptomsLine(entry);
            const reviewed = Boolean(entry.reviewedAt);
            return `
              <div class="doctor-visit-item${reviewed ? ' is-reviewed' : ''}">
                <div class="doctor-visit-top">
                  <span class="doctor-visit-label">Visit ${visitNumber} · ${escapeHtml(formatEntryDate(entry))}</span>
                  <span class="badge badge-sm${reviewed ? ' badge-ok' : ''}">${reviewed ? 'Reviewed' : 'New'}</span>
                </div>
                <p class="doctor-concern">Problem: ${escapeHtml(entryConcern(entry))}</p>
                ${symLine ? `<p class="doctor-meta">Symptoms: ${escapeHtml(symLine)}</p>` : ''}
                ${flags.length ? `<ul class="urgent-flag-list">${flags.map((flag) => `<li>${escapeHtml(flag)}</li>`).join('')}</ul>` : ''}
                ${entry.doctorNote ? `<p class="doctor-note"><strong>Doctor's note:</strong> ${escapeHtml(entry.doctorNote)}</p>` : ''}
                ${entry.prescribedMeds ? `<p class="doctor-note"><strong>Medicines:</strong> ${escapeHtml(entry.prescribedMeds)}</p>` : ''}
                ${entry.nextVisitAt ? `<p class="doctor-meta">Next visit: ${escapeHtml(entry.nextVisitAt)}</p>` : ''}
                ${photos.length ? `<div class="photo-strip">${photos.map((photo) => {
                  const safeSrc = safeMediaDataUrl(photo.dataUrl);
                  return safeSrc ? `<img class="photo-thumb-sm" loading="lazy" decoding="async" src="${escapeHtml(safeSrc)}" alt="Attached report photo" />` : '';
                }).join('')}</div>` : ''}
                <div class="item-actions">
                  <button class="btn btn-secondary btn-sm" data-doctor-open="${escapeHtml(entry.id)}" type="button">Open summary</button>
                  <button class="btn btn-quiet btn-sm" data-doctor-notes="${escapeHtml(entry.id)}" type="button">Visit notes</button>
                  <button class="btn ${reviewed ? 'btn-quiet' : 'btn-primary'} btn-sm" data-doctor-review="${escapeHtml(entry.id)}" type="button">${reviewed ? 'Reviewed ✓' : 'Mark reviewed'}</button>
                </div>
              </div>`;
          })
          .join('');

        return `
          <article class="doctor-card${allReviewed ? ' is-reviewed' : ''}${expanded ? ' is-expanded' : ''}">
            <button
              class="doctor-card-toggle"
              data-doctor-toggle="${escapeHtml(group.key)}"
              type="button"
              aria-expanded="${expanded ? 'true' : 'false'}"
            >
              <div class="doctor-card-main">
                <p class="doctor-name">${escapeHtml((info.name || latest.quickInfo?.name || latest.patientName) || 'Patient')}</p>
                <p class="doctor-meta">${escapeHtml(quick || 'Quick-Info Card not filled')}</p>
              </div>
              <div class="doctor-badges">
                <span class="badge doctor-visit-count">${visitCount} visit${visitCount === 1 ? '' : 's'}</span>
                <span class="badge${allReviewed ? ' badge-ok' : ''}">${allReviewed ? 'Reviewed' : 'New'}</span>
                <span class="doctor-chevron" aria-hidden="true">
                  <svg class="icon icon-sm"><use href="#i-chevron"></use></svg>
                </span>
              </div>
            </button>
            <div class="doctor-visits-list${expanded ? '' : ' hidden'}">${visitsHtml}</div>
          </article>`;
      })
      .join('');
  }

  function toggleReviewed(id) {
    const entry = window.VOICECARE_STORAGE.getHistory().find((item) => item.id === id);
    if (!entry) return;
    const reviewed = !entry.reviewedAt;

    if (reviewed) {
      const patient = findPatientForEntry(entry);
      // Keep the patient's quick-info snapshot on the consultation so Doctor View
      // stays intact while deleting the patient record from the Patients page.
      const quickInfoSnapshot =
        entry.quickInfo ||
        (patient
          ? {
              id: patient.id,
              name: patient.name || '',
              age: patient.age || '',
              gender: patient.gender || '',
              bloodGroup: patient.bloodGroup || '',
              allergies: patient.allergies || '',
              emergencyContact: patient.emergencyContact || ''
            }
          : null);
      updateEntry(id, {
        reviewedAt: new Date().toISOString(),
        ...(patient?.id && !entry.patientId ? { patientId: patient.id } : {}),
        ...(quickInfoSnapshot ? { quickInfo: quickInfoSnapshot } : {})
      });
      if (patient) removePatientFromStorageAndCloud(patient.id);
      renderDoctorView();
      renderPatientScreen();
      renderHomeStats();
      renderInputPatientBar();
      showToast(
        patient
          ? `Marked as reviewed. ${patient.name || 'Patient'} removed from Patients.`
          : 'Marked as reviewed.'
      );
      return;
    }

    updateEntry(id, { reviewedAt: null });
    renderDoctorView();
    renderHomeStats();
    showToast('Marked as not reviewed.');
  }

  function openNotesScreen(entryId) {
    const entry = window.VOICECARE_STORAGE.getHistory().find((item) => item.id === entryId);
    if (!entry) {
      showToast('That visit could not be found.');
      return;
    }
    state.notesEntryId = entryId;
    renderNotesScreen();
    navigate('notes');
  }

  function renderNotesScreen() {
    const entry = window.VOICECARE_STORAGE.getHistory().find((item) => item.id === state.notesEntryId);
    if (!entry) return;
    $('notes-subtitle').textContent = `${entryConcern(entry)} · ${formatEntryDate(entry)}`;
    $('note-doctor-said').value = entry.doctorNote || '';
    $('note-medicines').value = entry.prescribedMeds || '';
    $('note-next-visit').value = String(entry.nextVisitAt || '').slice(0, 10);
    renderPhotos();
  }

  function renderPhotos() {
    const grid = $('note-photos');
    if (!grid) return;
    const photos = window.VOICECARE_STORAGE.getPhotos(state.notesEntryId);
    if (!photos.length) {
      grid.innerHTML = '<p class="panel-sub" style="grid-column: 1 / -1;">No photos added yet.</p>';
      return;
    }
    grid.innerHTML = photos
      .map((photo) => {
        const safeSrc = safeMediaDataUrl(photo.dataUrl);
        if (!safeSrc) return '';
        return `
        <figure class="photo-item">
          <img class="photo-thumb" loading="lazy" decoding="async" src="${escapeHtml(safeSrc)}" alt="Attached report photo" />
          <button class="photo-remove" type="button" data-photo-remove="${escapeHtml(photo.id)}" aria-label="Remove photo">×</button>
        </figure>`;
      })
      .join('');
  }

  /**
   * Shrinks a camera photo to a small JPEG before it is stored on the phone.
   * Full-size 4 MB photos would fill the app's storage after two pictures.
   */
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read that photo.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('That photo format is not supported on this phone.'));
        img.onload = () => {
          try {
            const maxSide = 900;
            const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.7));
          } catch {
            reject(new Error('Could not prepare that photo.'));
          }
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  async function addPhotos(files) {
    const entryId = state.notesEntryId;
    if (!entryId) return;
    const existing = window.VOICECARE_STORAGE.getPhotos(entryId);
    const room = 4 - existing.length;
    if (room <= 0) {
      showToast('You can keep up to 4 photos per visit.');
      return;
    }
    const picked = Array.from(files || []).slice(0, room);
    if (!picked.length) return;

    const added = [];
    for (const [index, file] of picked.entries()) {
      if (!String(file.type || '').startsWith('image/')) continue;
      try {
        const dataUrl = await shrinkImage(file);
        added.push({ id: `ph_${Date.now()}_${index}`, dataUrl, addedAt: new Date().toISOString() });
      } catch (err) {
        showToast(err.message || 'Could not add that photo.');
      }
    }

    if (added.length) {
      window.VOICECARE_STORAGE.savePhotos(entryId, [...existing, ...added]);
      updateEntry(entryId, { photosCount: window.VOICECARE_STORAGE.countPhotos(entryId) });
      renderPhotos();
      const saveError = window.VOICECARE_STORAGE.consumeLastWriteError?.();
      showToast(saveError || `${added.length} photo${added.length === 1 ? '' : 's'} attached.`);
    }
  }

  /** Timeline: every visit grouped by month, oldest month last. */
  function renderTimeline() {
    const container = $('timeline-list');
    if (!container) return;
    const list = sortVisitsNewestFirst(window.VOICECARE_STORAGE.getHistory());

    if (!list.length) {
      container.innerHTML = `<div class="empty-state">No visits yet. Describe your first health concern to start your timeline.</div>`;
      return;
    }

    const groups = [];
    const byMonth = new Map();
    for (const entry of list) {
      const date = new Date(entry.createdAt || entry.updatedAt || Date.now());
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      if (!byMonth.has(key)) {
        const group = {
          key,
          label: IN_MONTH_FMT.format(date),
          items: []
        };
        byMonth.set(key, group);
        groups.push(group);
      }
      byMonth.get(key).items.push(entry);
    }

    container.innerHTML = groups
      .map(
        (group) => `
        <section class="timeline-group">
          <p class="timeline-month">${escapeHtml(group.label)}</p>
          <ul class="timeline-items">
            ${group.items
              .map(
                (entry) => `
              <li class="timeline-item">
                <span class="timeline-dot${entry.reviewedAt ? ' is-reviewed' : ''}" aria-hidden="true"></span>
                <button class="timeline-card" type="button" data-timeline-open="${escapeHtml(entry.id)}">
                  <span class="timeline-date">${escapeHtml(formatEntryDate(entry))}</span>
                  <span class="timeline-title">${escapeHtml(entryConcern(entry))}</span>
                  <span class="timeline-meta">${escapeHtml(entry.languageLabel || 'English')}${entry.reviewedAt ? ' · Reviewed' : ''}${(entry.urgentFlags || []).length ? ' · Urgent words' : ''}</span>
                </button>
              </li>`
              )
              .join('')}
          </ul>
        </section>`
      )
      .join('');
  }

  function updateOfflineBanner() {
    const banner = $('offline-banner');
    if (!banner) return;
    banner.classList.toggle('hidden', navigator.onLine !== false);
  }

  function wireEvents() {
    // 1. Splash (Get started shows only on first install)
    $('btn-splash-start').addEventListener('click', () => {
      window.VOICECARE_STORAGE.setOnboarded(true);
      $('btn-splash-start')?.classList.add('hidden');
      if (state.user) {
        navigate('home', { pushHistory: false });
      } else {
        navigate('auth', { pushHistory: false });
      }
    });

    // 2. Auth / Guest Demo
    $('btn-guest-demo').addEventListener('click', () => {
      const enteredName = sanitizeInput($('guest-name-input').value, 80);
      state.user = {
        uid: 'guest-demo',
        name: enteredName || 'Guest Patient',
        mode: 'guest'
      };
      window.VOICECARE_STORAGE.setUser(state.user);
      refreshDraftBoxForActiveUser();
      applyLanguage();
      navigate('home', { pushHistory: false });
      showToast(`Welcome, ${state.user.name}!`);
    });

    // Guest mode / Sign in (side-by-side) + Sign up / Forgot / Reset views
    const authTabs = document.querySelectorAll('[data-auth-tab]');
    const guestPanel = $('auth-panel-guest');
    const loginPanel = $('auth-panel-login');
    const signupPanel = $('auth-panel-signup');
    const forgotPanel = $('auth-panel-forgot');
    const resetPanel = $('auth-panel-reset');

    function setAuthFeedback(boxId, message, isSuccess = false) {
      const box = $(boxId);
      if (!box) return;
      if (!message) {
        box.textContent = '';
        box.classList.add('hidden');
        box.classList.remove('is-success');
        return;
      }
      box.textContent = message;
      box.classList.remove('hidden');
      box.classList.toggle('is-success', isSuccess);
    }

    function switchAuthTab(target) {
      const activeTopTab = target === 'guest' ? 'guest' : 'login';
      authTabs.forEach((tab) => {
        const isActive = tab.getAttribute('data-auth-tab') === activeTopTab;
        tab.classList.toggle('is-active', isActive);
        tab.setAttribute('aria-selected', String(isActive));
      });

      setAuthFeedback('login-error-box', '');
      setAuthFeedback('signup-error-box', '');
      setAuthFeedback('forgot-error-box', '');
      setAuthFeedback('reset-error-box', '');

      guestPanel.classList.toggle('hidden', target !== 'guest');
      loginPanel.classList.toggle('hidden', target !== 'login');
      signupPanel.classList.toggle('hidden', target !== 'signup');
      forgotPanel?.classList.toggle('hidden', target !== 'forgot');
      resetPanel?.classList.toggle('hidden', target !== 'reset');

      if (target === 'login') {
        setTimeout(() => $('login-email')?.focus(), 120);
      } else if (target === 'signup') {
        setTimeout(() => $('signup-email')?.focus(), 120);
      } else if (target === 'forgot') {
        setTimeout(() => $('forgot-email')?.focus(), 120);
      } else if (target === 'reset') {
        setTimeout(() => $('reset-password')?.focus(), 120);
      }
    }

    authTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        switchAuthTab(tab.getAttribute('data-auth-tab'));
      });
    });

    $('link-to-signup')?.addEventListener('click', (e) => {
      e.preventDefault();
      switchAuthTab('signup');
    });

    $('link-to-login')?.addEventListener('click', (e) => {
      e.preventDefault();
      switchAuthTab('login');
    });

    $('link-forgot-to-login')?.addEventListener('click', (e) => {
      e.preventDefault();
      switchAuthTab('login');
    });

    $('link-reset-to-login')?.addEventListener('click', (e) => {
      e.preventDefault();
      switchAuthTab('login');
    });

    $('btn-forgot-password')?.addEventListener('click', () => {
      const typedEmail = sanitizeInput($('login-email')?.value || '', 120);
      switchAuthTab('forgot');
      if (typedEmail && $('forgot-email')) {
        $('forgot-email').value = typedEmail;
      }
    });

    $('forgot-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthFeedback('forgot-error-box', '');
      const email = sanitizeInput($('forgot-email').value, 120);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setAuthFeedback('forgot-error-box', 'Please enter a valid email address.');
        $('forgot-email')?.focus();
        return;
      }
      const btn = $('btn-send-reset');
      if (btn) btn.disabled = true;
      try {
        await window.VOICECARE_SUPABASE.resetPassword(email);
        setAuthFeedback(
          'forgot-error-box',
          `Reset link sent to ${email}. Open the link in your email to choose a new password.`,
          true
        );
        showToast('Password reset email sent!');
      } catch (err) {
        setAuthFeedback('forgot-error-box', err.message || 'Could not send reset email.');
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $('reset-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthFeedback('reset-error-box', '');
      const newPassword = $('reset-password').value;
      const confirmPassword = $('reset-password-confirm').value;

      if (!newPassword || newPassword.length < 6) {
        setAuthFeedback('reset-error-box', 'Password must be at least 6 characters.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setAuthFeedback('reset-error-box', 'Passwords do not match.');
        return;
      }

      const btn = $('btn-update-password');
      if (btn) btn.disabled = true;
      try {
        const user = await window.VOICECARE_SUPABASE.updatePassword(newPassword);
        if (user) {
          state.user = user;
          window.VOICECARE_STORAGE.setUser(user, { rememberDays: 30 });
          refreshDraftBoxForActiveUser();
          applyLanguage();
          await syncAccountData(user, { adoptGuest: true });
          navigate('home', { pushHistory: false });
          showToast('Password updated! You are signed in.');
        } else {
          switchAuthTab('login');
          setAuthFeedback('login-error-box', 'Password updated! Please sign in.', true);
        }
      } catch (err) {
        setAuthFeedback('reset-error-box', err.message || 'Could not update password.');
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    window.VOICECARE_SUPABASE?.onPasswordRecovery?.(() => {
      state.isPasswordRecovery = true;
      navigate('auth', { pushHistory: false });
      switchAuthTab('reset');
    });

    $('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthFeedback('login-error-box', '');
      const email = sanitizeInput($('login-email').value, 120);
      const password = $('login-password').value;
      const rememberDays = $('login-remember')?.checked ? 30 : 1;

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setAuthFeedback('login-error-box', 'Please enter a valid email address.');
        return;
      }
      if (!password) {
        setAuthFeedback('login-error-box', 'Please enter your password.');
        return;
      }
      const submitBtn = $('login-form').querySelector('[type="submit"]');
      const originalText = submitBtn?.textContent || 'Sign in';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Signing in…';
      }
      try {
        const user = await window.VOICECARE_SUPABASE.signInWithEmail(email, password);
        state.user = user;
        window.VOICECARE_STORAGE.setUser(user, { rememberDays });
        $('login-password').value = '';
        refreshDraftBoxForActiveUser();
        applyLanguage();

        await syncAccountData(user, { adoptGuest: true });

        navigate('home', { pushHistory: false });
        showToast(`Welcome back, ${user.name}!`);
      } catch (err) {
        const msg = err.message || 'Wrong email or password. Please try again.';
        setAuthFeedback('login-error-box', msg);
        showToast(msg);
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalText;
        }
      }
    });

    $('signup-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthFeedback('signup-error-box', '');
      const name = sanitizeInput($('signup-name').value, 80);
      const email = sanitizeInput($('signup-email').value, 120);
      const password = $('signup-password').value;

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setAuthFeedback('signup-error-box', 'Please enter a valid email address.');
        return;
      }
      if (!password || password.length < 6) {
        setAuthFeedback('signup-error-box', 'Password must be at least 6 characters.');
        return;
      }
      const submitBtn = $('signup-form').querySelector('[type="submit"]');
      const originalText = submitBtn?.textContent || 'Sign up';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Creating account…';
      }
      try {
        const user = await window.VOICECARE_SUPABASE.signUpWithEmail(email, password, name);
        $('signup-password').value = '';
        if (user.needsConfirmation) {
          switchAuthTab('login');
          if ($('login-email')) $('login-email').value = email;
          setAuthFeedback(
            'login-error-box',
            'Account created! Please check your email to confirm, then sign in.',
            true
          );
          showToast('Confirmation email sent!');
          return;
        }
        state.user = user;
        window.VOICECARE_STORAGE.setUser(user, { rememberDays: 30 });
        refreshDraftBoxForActiveUser();
        applyLanguage();

        await syncAccountData(user, { adoptGuest: true });

        navigate('home', { pushHistory: false });
        showToast(`Account created! Welcome, ${user.name}!`);
      } catch (err) {
        const msg = err.message || 'Could not create account.';
        setAuthFeedback('signup-error-box', msg);
        showToast(msg);
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalText;
        }
      }
    });

    // Google sign-in / sign-up (Supabase OAuth).
    ['btn-google-signin', 'btn-google-signup'].forEach((id) => {
      const googleButton = $(id);
      if (!googleButton) return;
      googleButton.addEventListener('click', async () => {
        googleButton.disabled = true;
        const originalLabel = googleButton.innerHTML;
        googleButton.textContent = 'Opening Google…';
        try {
          const user = await window.VOICECARE_SUPABASE.signInWithGoogle();
          if (!user) return; // page is navigating to Google

          state.user = user;
          window.VOICECARE_STORAGE.setUser(user);
          refreshDraftBoxForActiveUser();
          applyLanguage();

          await syncAccountData(user, { adoptGuest: true });

          navigate('home', { pushHistory: false });
          showToast(`Signed in as ${user.name}.`);
        } catch (err) {
          showToast(err.message || 'Google sign-in failed. Please try again.');
        } finally {
          googleButton.disabled = false;
          googleButton.innerHTML = originalLabel;
        }
      });
    });

    // Topbar Back & Language Pill
    function goBack() {
      if (window.VOICECARE_FAQ_CHAT?.isOpen?.()) {
        window.VOICECARE_FAQ_CHAT.close();
        return true;
      }
      // On root screens (Home, Auth, Splash), do not navigate elsewhere — exit app
      if (
        state.currentScreen === 'home' ||
        state.currentScreen === 'auth' ||
        state.currentScreen === 'splash'
      ) {
        return false;
      }

      // If on processing screen, cancel and return to input
      if (state.currentScreen === 'processing') {
        abortActiveSummaryRequest();
        navigate('input', { pushHistory: false });
        return true;
      }

      const prev = state.historyStack.pop();
      if (prev && prev !== state.currentScreen) {
        navigate(prev, { pushHistory: false });
        return true;
      }

      // If on any sub-screen without history, return to home
      navigate('home', { pushHistory: false });
      return true;
    }

    $('btn-back')?.addEventListener('click', goBack);

    // Native Android Hardware / Gesture Back Button handling
    function handleHardwareBack() {
      const handled = goBack();
      if (handled) return;

      // Exit app immediately when pressing back on Home / root screen
      if (window.Capacitor?.Plugins?.App) {
        window.Capacitor.Plugins.App.exitApp();
      }
    }

    if (window.Capacitor?.Plugins?.App) {
      window.Capacitor.Plugins.App.addListener('backButton', () => {
        handleHardwareBack();
      });
    }

    // Also support standard browser popstate
    window.addEventListener('popstate', (e) => {
      e.preventDefault();
      goBack();
    });

    $('btn-lang-pill').addEventListener('click', () => navigate('language'));

    // Bottom Navigation
    document.querySelectorAll('#bottom-nav .tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-screen');
        if (target === 'profile') state.continueToInputAfterSave = false;
        navigate(target);
      });
    });

    // 3. Home Dashboard tiles
    $('btn-home-describe').addEventListener('click', () => {
      state.currentEntry = null;
      state.pendingFollowUpAnswers = [];
      navigate('input');
    });
    $('btn-home-see-all')?.addEventListener('click', () => navigate('history'));
    $('btn-home-doctor')?.addEventListener('click', () => navigate('doctor'));
    $('btn-home-demo')?.addEventListener('click', () => {
      state.currentEntry = null;
      state.pendingFollowUpAnswers = [];
      state.isSampleDemo = true;
      navigate('input');
      window.setTimeout(() => $('btn-fill-sample')?.click(), 80);
    });
    $('home-recent-list')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-home-visit]');
      if (button) openHistoryEntry(button.getAttribute('data-home-visit'));
    });
    $('tile-language').addEventListener('click', () => navigate('language'));
    $('tile-profile').addEventListener('click', () => {
      state.continueToInputAfterSave = false;
      navigate('profile');
    });
    $('tile-history').addEventListener('click', () => navigate('history'));
    $('tile-doctor').addEventListener('click', () => navigate('doctor'));
    $('tile-timeline').addEventListener('click', () => navigate('timeline'));
    $('tile-about').addEventListener('click', () => navigate('about'));

    // 4. Language Selection
    document.querySelectorAll('.lang-card').forEach((card) => {
      card.addEventListener('click', () => {
        state.language = card.getAttribute('data-lang');
        window.VOICECARE_STORAGE.setLanguage(state.language);
        applyLanguage();
      });
    });

    $('btn-lang-continue').addEventListener('click', () => navigate('input'));

    $('btn-input-change-patient')?.addEventListener('click', () => {
      state.continueToInputAfterSave = true;
      navigate('profile');
    });

    // Enforce Step 1 (patient data) before Step 2 (voice recording).
    $('btn-voice')?.addEventListener(
      'click',
      (event) => {
        if (!window.VOICECARE_STORAGE.getActivePatient()) {
          event.stopImmediatePropagation();
          event.preventDefault();
          ensurePatientBeforeInput();
          return;
        }
        if (state.isSampleDemo) {
          state.isSampleDemo = false;
          renderInputPatientBar();
        }
      },
      true
    );

    // 5. Patient Health Input (typed, or spoken with the in-app recorder)
    const inputBox = $('patient-input-box');
    inputBox.value = window.VOICECARE_STORAGE.getDraftText();
    updateInputMeta();

    let autocorrectTimer = null;
    let isImeComposing = false;
    let revertedAutocorrectText = null;

    function runAutoCorrect({ onlyCompletedWords = true } = {}) {
      if (isImeComposing) return false;
      const autocorrect = window.VOICECARE_AUTOCORRECT;
      if (!autocorrect?.correctTranscript) return false;

      const current = inputBox.value || '';
      if (!current.trim() || current === revertedAutocorrectText) return false;

      let targetText = current;
      let tail = '';
      if (onlyCompletedWords) {
        const lastSpace = Math.max(
          current.lastIndexOf(' '),
          current.lastIndexOf('\n'),
          current.lastIndexOf('\t'),
          current.lastIndexOf('.'),
          current.lastIndexOf(','),
          current.lastIndexOf('?'),
          current.lastIndexOf('!')
        );
        if (lastSpace < 0) return false;
        targetText = current.slice(0, lastSpace + 1);
        tail = current.slice(lastSpace + 1);
      }

      const res = autocorrect.correctTranscript(targetText);
      if (!res?.changed) return false;

      const nextValue = res.text + tail;
      if (nextValue === current) return false;

      const selStart = inputBox.selectionStart;
      const selEnd = inputBox.selectionEnd;
      const hadFocus = document.activeElement === inputBox;
      let nextStart = selStart;
      let nextEnd = selEnd;
      if (hadFocus && typeof selStart === 'number' && selStart <= targetText.length) {
        const correctedBeforeCursor = autocorrect.correctTranscript(current.slice(0, selStart));
        const delta = correctedBeforeCursor.text.length - selStart;
        nextStart = Math.max(0, Math.min(nextValue.length, selStart + delta));
        nextEnd = Math.max(0, Math.min(nextValue.length, (selEnd ?? selStart) + delta));
      }

      inputBox.value = nextValue;
      if (hadFocus && typeof nextStart === 'number') {
        try {
          inputBox.setSelectionRange(nextStart, nextEnd);
        } catch {}
      }
      updateInputMeta();
      showAutocorrectNotice(res.changes, current);
      return true;
    }

    function scheduleAutoCorrect() {
      if (autocorrectTimer) clearTimeout(autocorrectTimer);
      autocorrectTimer = setTimeout(() => {
        autocorrectTimer = null;
        runAutoCorrect({ onlyCompletedWords: true });
      }, 650);
    }

    inputBox.addEventListener('compositionstart', () => {
      isImeComposing = true;
      if (autocorrectTimer) clearTimeout(autocorrectTimer);
    });

    inputBox.addEventListener('input', (event) => {
      if (state.isSampleDemo && !inputBox.value.trim()) {
        state.isSampleDemo = false;
        renderInputPatientBar();
      }
      if (revertedAutocorrectText !== null && inputBox.value !== revertedAutocorrectText) {
        revertedAutocorrectText = null;
      }
      updateInputMeta();
      if (!isImeComposing) {
        if (event?.data && /[\s.,?!;:]/.test(event.data)) {
          if (autocorrectTimer) clearTimeout(autocorrectTimer);
          runAutoCorrect({ onlyCompletedWords: true });
        } else {
          scheduleAutoCorrect();
        }
      }
    });
    inputBox.addEventListener('compositionend', () => {
      isImeComposing = false;
      updateInputMeta();
    });
    inputBox.addEventListener('blur', () => {
      if (autocorrectTimer) {
        clearTimeout(autocorrectTimer);
        autocorrectTimer = null;
      }
      runAutoCorrect({ onlyCompletedWords: false });
    });

    // The on-screen keyboard opens over the page on phones. Keep the box (and the
    // Generate button) visible after it appears.
    inputBox.addEventListener('focus', () => {
      setTimeout(() => {
        inputBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 320);
    });

    $('btn-clear-input').addEventListener('click', () => {
      state.isSampleDemo = false;
      state.lastAutocorrectOriginal = null;
      revertedAutocorrectText = null;
      if (autocorrectTimer) {
        clearTimeout(autocorrectTimer);
        autocorrectTimer = null;
      }
      $('autocorrect-notice')?.classList.add('hidden');
      inputBox.value = '';
      renderInputPatientBar();
      updateInputMeta();
      inputBox.focus();
    });

    function showAutocorrectNotice(changes, previousValue) {
      const notice = $('autocorrect-notice');
      const textEl = $('autocorrect-text');
      if (!notice || !textEl || !changes?.length) return;
      state.lastAutocorrectOriginal = previousValue;
      textEl.textContent = `Auto-corrected: ${changes.slice(0, 3).join(', ')}`;
      notice.classList.remove('hidden');
    }

    $('btn-autocorrect-undo')?.addEventListener('click', () => {
      if (state.lastAutocorrectOriginal === null) return;
      const reverted = state.lastAutocorrectOriginal;
      inputBox.value = reverted;
      revertedAutocorrectText = reverted;
      state.lastAutocorrectOriginal = null;
      $('autocorrect-notice')?.classList.add('hidden');
      updateInputMeta();
      showToast('Reverted auto-correction.');
    });

    window.addEventListener('voicecare:autocorrect', (event) => {
      const detail = event?.detail;
      if (!detail || detail.targetId !== 'patient-input-box') return;
      const before = inputBox.value || '';
      const idx = before.lastIndexOf(detail.corrected);
      const previousFull =
        idx >= 0
          ? before.slice(0, idx) + detail.original + before.slice(idx + detail.corrected.length)
          : before;
      showAutocorrectNotice(detail.changes, previousFull);
    });

    const DEMO_SAMPLES = [
      { label: 'English', text: window.VOICECARE_I18N.en.sampleText },
      { label: 'Hindi', text: window.VOICECARE_I18N.hi.sampleText },
      { label: 'Kannada', text: window.VOICECARE_I18N.kn.sampleText },
      {
        label: 'Hinglish',
        text: 'Mujhe 3 din se bukhar aur sar dard hai. Sugar ke liye Metformin 500mg le raha hoon. Chalne par bahut kamzori lagti hai.'
      }
    ];

    $('btn-fill-sample').addEventListener('click', () => {
      const t = window.VOICECARE_I18N[state.language] || window.VOICECARE_I18N.en;
      const sample =
        state.sampleIndex === 0 && t.sampleText
          ? { label: t.nativeName || 'Sample', text: t.sampleText }
          : DEMO_SAMPLES[state.sampleIndex % DEMO_SAMPLES.length];
      state.sampleIndex = (state.sampleIndex + 1) % DEMO_SAMPLES.length;
      state.isSampleDemo = true;
      inputBox.value = sample.text;
      renderInputPatientBar();
      updateInputMeta();
      showToast(`Demo sample (${sample.label}) loaded — tap again to cycle languages.`);
    });

    $('btn-generate-summary').addEventListener('click', () => {
      if (state.activeSummaryAbortController) return;
      const isDemo = Boolean(state.isSampleDemo);
      if (!isDemo && !ensurePatientBeforeInput()) return;
      if (window.VOICECARE_VOICE?.isRecording?.()) {
        showToast('Tap the microphone to finish your recording first.');
        return;
      }
      if (window.VOICECARE_VOICE?.isBusy?.()) {
        showToast('Please wait while your recording is written down.');
        return;
      }
      if (autocorrectTimer) {
        clearTimeout(autocorrectTimer);
        autocorrectTimer = null;
      }
      runAutoCorrect({ onlyCompletedWords: false });
      const text = inputBox.value.trim();
      if (text.length < 3) {
        showToast('Please tap the mic to speak, or type your health concern first.');
        inputBox.focus();
        return;
      }
      if (text.length > 5000) {
        showToast('Please keep your description under 5,000 characters.');
        inputBox.focus();
        return;
      }
      // Offline: keep the words safe and explain instead of failing silently.
      if (navigator.onLine === false) {
        window.VOICECARE_STORAGE.setDraftText(text);
        updateOfflineBanner();
        showToast('You are offline. Your description is saved as a draft — tap Generate again when the internet returns.');
        return;
      }

      state.currentEntry = null;
      state.pendingFollowUpAnswers = [];
      state.isSampleDemo = false;
      renderInputPatientBar();
      runAiSummarization({ patientText: text, endpoint: 'summarize', isDemo });
    });

    $('btn-conversation-show').addEventListener('click', showQuestionToPatient);
    $('btn-conversation-add').addEventListener('click', addConversationTurn);
    $('btn-conversation-end').addEventListener('click', endConversation);

    // Read a question or the complaint aloud on the phone.
    $('conversation-thread').addEventListener('click', (event) => {
      const btn = event.target.closest('.speak-btn');
      if (btn) speakTurn(btn);
    });

    // Ctrl/Cmd + Enter sends the step that is filled in.
    $('conversation-question')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        showQuestionToPatient();
      }
    });
    $('conversation-answer')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        addConversationTurn();
      }
    });

    // 5b. Patient records — add or edit one patient, with their prescription.
    $('profile-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = String($('profile-name').value || '').trim();
      if (!name) {
        showToast("Please enter the patient's name.");
        $('profile-name').focus();
        return;
      }

      // Age must be a whole number that a human can have. "200" or "abc"
      // would otherwise reach the summary and the PDF as a real age.
      const rawAge = String($('profile-age').value || '').trim();
      if (rawAge && (!/^\d{1,3}$/.test(rawAge) || Number(rawAge) > 120)) {
        showToast('Please enter an age between 0 and 120, or leave it empty.');
        $('profile-age').focus();
        return;
      }

      // An emergency contact is a phone number. Reject letters and very short
      // values so the printed summary cannot carry an unusable number.
      const rawPhone = String($('profile-emergency').value || '').trim();
      const phoneDigits = rawPhone.replace(/\D/g, '');
      if (rawPhone && (phoneDigits.length < 6 || phoneDigits.length > 15)) {
        showToast('Please enter a valid emergency phone number, or leave it empty.');
        $('profile-emergency').focus();
        return;
      }

      const mergeAllergies = (oldVal, newVal) => {
        const items = [...String(oldVal || '').split(','), ...String(newVal || '').split(',')]
          .map((s) => s.trim())
          .filter(Boolean);
        const seen = new Set();
        return items.filter((s) => {
          const key = s.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).join(', ');
      };

      const isCompatiblePatient = (candidate, incoming) => {
        if (!candidate) return false;
        const cName = String(candidate.name || '').trim().toLowerCase();
        const iName = String(incoming.name || '').trim().toLowerCase();
        if (!cName || cName !== iName) return false;
        const cGender = String(candidate.gender || '').trim().toLowerCase();
        const iGender = String(incoming.gender || '').trim().toLowerCase();
        if (cGender && iGender && cGender !== iGender) return false;
        const cPhone = String(candidate.emergencyContact || '').replace(/\D/g, '');
        const iPhone = String(incoming.emergencyContact || '').replace(/\D/g, '');
        if (cPhone && iPhone && cPhone !== iPhone) return false;
        return true;
      };

      const incomingFields = {
        name,
        age: rawAge,
        gender: String($('profile-gender').value || '').trim(),
        bloodGroup: String($('profile-blood').value || '').trim(),
        allergies: String($('profile-allergies').value || '').trim(),
        emergencyContact: rawPhone
      };

      let editingId = state.editingPatientId;
      let previous = editingId ? window.VOICECARE_STORAGE.getPatientById(editingId) : null;
      let returningMatch = null;
      let returningSourceInfo = null;

      if (!editingId) {
        const activeMatch = window.VOICECARE_STORAGE.getPatients().find((p) =>
          isCompatiblePatient(p, incomingFields)
        );
        if (activeMatch) {
          editingId = activeMatch.id;
          previous = activeMatch;
          returningMatch = activeMatch;
          returningSourceInfo = activeMatch;
        } else {
          const priorVisit = sortVisitsNewestFirst(window.VOICECARE_STORAGE.getHistory()).find((item) =>
            isCompatiblePatient(
              {
                name: item?.quickInfo?.name || item?.patientName || '',
                gender: item?.quickInfo?.gender || '',
                emergencyContact: item?.quickInfo?.emergencyContact || ''
              },
              incomingFields
            )
          );
          if (priorVisit) {
            returningMatch = priorVisit;
            returningSourceInfo = priorVisit.quickInfo || { name: priorVisit.patientName || '' };
            editingId = priorVisit.patientId || null;
          }
        }
      }

      const mergedPayload = returningSourceInfo
        ? {
            id: editingId,
            name: incomingFields.name || returningSourceInfo.name || '',
            age: incomingFields.age || returningSourceInfo.age || '',
            gender: incomingFields.gender || returningSourceInfo.gender || '',
            bloodGroup: incomingFields.bloodGroup || returningSourceInfo.bloodGroup || '',
            allergies: mergeAllergies(returningSourceInfo.allergies, incomingFields.allergies),
            emergencyContact: incomingFields.emergencyContact || returningSourceInfo.emergencyContact || ''
          }
        : {
            id: editingId,
            ...incomingFields
          };

      const patient = window.VOICECARE_STORAGE.savePatient(mergedPayload);
      const existingRx = returningMatch ? window.VOICECARE_STORAGE.getPrescriptions(patient.id) : [];
      const combinedRx = [...existingRx];
      const rxIds = new Set(existingRx.map((r) => r.id));
      state.pendingRx.forEach((r) => {
        if (r && !rxIds.has(r.id)) {
          rxIds.add(r.id);
          combinedRx.push(r);
        }
      });
      window.VOICECARE_STORAGE.savePrescriptions(patient.id, combinedRx);
      window.VOICECARE_STORAGE.setActivePatient(patient.id);
      const profile = window.VOICECARE_STORAGE.getProfile();

      // Keep every visit of this patient in step with the corrected/merged details in one batch.
      const matchName = String(previous?.name || returningSourceInfo?.name || patient.name || '').trim().toLowerCase();
      const historyList = window.VOICECARE_STORAGE.getHistory();
      const changedEntries = [];
      const nextHistory = historyList.map((item) => {
        const linked = item.patientId === patient.id;
        const itemName = String(item.quickInfo?.name || item.patientName || '').trim().toLowerCase();
        const byOldName = !item.patientId && matchName && itemName === matchName;
        if (!linked && !byOldName) return item;
        const updated = {
          ...item,
          patientId: patient.id,
          quickInfo: profile,
          synced: false,
          updatedAt: new Date().toISOString()
        };
        if (state.currentEntry?.id === item.id) state.currentEntry = updated;
        changedEntries.push(updated);
        return updated;
      });
      if (changedEntries.length) {
        window.VOICECARE_STORAGE.replaceHistory(nextHistory);
        window.VOICECARE_SUPABASE?.syncSummariesBatchToCloud?.(state.user, changedEntries)?.catch?.(() => {});
      }

      closePatientForm();
      renderHomeStats();
      renderInputPatientBar();
      if (state.currentEntry && state.currentScreen === 'summary') renderSummaryScreen();

      // The active patient is account data, so keep a copy in Supabase too (never
      // inside a summary); a new phone fills its blank record from there.
      if (state.user?.mode === 'supabase') {
        window.VOICECARE_SUPABASE?.syncProfileToCloud?.(state.user, profile)?.catch?.(() => {});
      }
      const rxCount = window.VOICECARE_STORAGE.getPrescriptions(patient.id).length;
      const saveError = window.VOICECARE_STORAGE.consumeLastWriteError?.();
      if (state.continueToInputAfterSave && !saveError) {
        state.continueToInputAfterSave = false;
        showToast(
          returningMatch
            ? `Welcome back, ${patient.name} — existing data merged. Step 2: Record the new complaint.`
            : `${patient.name} saved. Step 2: Record or type the complaint.`
        );
        navigate('input', { pushHistory: false });
        return;
      }
      showToast(
        saveError ||
          (returningMatch
            ? `${patient.name} merged with existing record (${rxCount ? `${rxCount} Rx` : 'history linked'}).`
            : `${patient.name} saved as the active patient${rxCount ? ` · ${rxCount} prescription file${rxCount === 1 ? '' : 's'}` : ''}.`)
      );
    });

    $('btn-add-patient')?.addEventListener('click', () => openPatientForm(null));
    $('btn-cancel-patient')?.addEventListener('click', () => {
      state.continueToInputAfterSave = false;
      closePatientForm();
    });

    $('patient-list')?.addEventListener('click', async (event) => {
      const visitBtn = event.target.closest('[data-patient-open-visit]');
      if (visitBtn) {
        const visitId = visitBtn.getAttribute('data-patient-open-visit');
        const found = window.VOICECARE_STORAGE.getHistory().find((item) => item.id === visitId);
        if (found) {
          state.currentEntry = found;
          renderSummaryScreen();
          navigate('summary');
        }
        return;
      }
      const editBtn = event.target.closest('[data-patient-edit]');
      if (editBtn) {
        const patient = window.VOICECARE_STORAGE.getPatients().find(
          (item) => item.id === editBtn.getAttribute('data-patient-edit')
        );
        if (patient) openPatientForm(patient);
        return;
      }
      const useBtn = event.target.closest('[data-patient-use]');
      if (useBtn) {
        const id = useBtn.getAttribute('data-patient-use');
        window.VOICECARE_STORAGE.setActivePatient(id);
        const patient = window.VOICECARE_STORAGE.getPatients().find((item) => item.id === id);
        renderPatientScreen();
        renderHomeStats();
        renderInputPatientBar();
        showToast(`${patient?.name || 'Patient'} is now the active patient.`);
        return;
      }
      const deleteBtn = event.target.closest('[data-patient-delete]');
      if (deleteBtn) {
        const id = deleteBtn.getAttribute('data-patient-delete');
        const patient = window.VOICECARE_STORAGE.getPatients().find((item) => item.id === id);
        if (!patient) return;
        const confirmed = await openConfirmModal({
          title: `Delete ${patient.name || 'this patient'}?`,
          body: 'This removes the patient record and their attached prescriptions from this phone.',
          confirmLabel: 'Delete'
        });
        if (!confirmed) return;

        removePatientFromStorageAndCloud(id);

        // Remove deleted patient's identity from existing visits in one batch.
        const historyList = window.VOICECARE_STORAGE.getHistory();
        const cleanedEntries = [];
        const nextHistory = historyList.map((item) => {
          const matchesId = item.patientId === id;
          const matchesName =
            !item.patientId && patient.name && item.quickInfo?.name === patient.name;
          if (!matchesId && !matchesName) return item;
          const cleaned = {
            ...item,
            patientId: null,
            quickInfo: null,
            synced: false,
            updatedAt: new Date().toISOString()
          };
          if (state.currentEntry?.id === item.id) state.currentEntry = cleaned;
          cleanedEntries.push(cleaned);
          return cleaned;
        });
        if (cleanedEntries.length) {
          window.VOICECARE_STORAGE.replaceHistory(nextHistory);
          window.VOICECARE_SUPABASE?.syncSummariesBatchToCloud?.(state.user, cleanedEntries)?.catch?.(() => {});
        }

        renderPatientScreen();
        renderHomeStats();
        renderInputPatientBar();
        showToast('Patient record deleted.');
      }
    });

    $('btn-rx-photos')?.addEventListener('click', () => $('rx-photos-input')?.click());
    $('btn-rx-camera')?.addEventListener('click', () => $('rx-camera-input')?.click());
    $('btn-rx-document')?.addEventListener('click', () => $('rx-document-input')?.click());
    ['rx-photos-input', 'rx-camera-input', 'rx-document-input'].forEach((id) => {
      $(id)?.addEventListener('change', async (event) => {
        const input = event.target;
        await addPrescriptionFiles(input.files);
        input.value = '';
      });
    });
    $('rx-list')?.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-rx-remove]');
      if (!btn) return;
      state.pendingRx = state.pendingRx.filter(
        (file) => file.id !== btn.getAttribute('data-rx-remove')
      );
      renderPendingPrescriptions();
    });

    // 5d. Original words vs AI summary + source traceability + patient read-back
    document.querySelectorAll('[data-summary-view]').forEach((btn) => {
      btn.addEventListener('click', () => setSummaryView(btn.getAttribute('data-summary-view')));
    });

    $('summary-english-container')?.addEventListener('click', (event) => {
      const card = event.target.closest('.record-card[data-trace-field]');
      if (!card || !state.currentEntry) return;
      const drawer = card.querySelector('.trace-drawer');
      if (!drawer) return;
      const wasOpen = !drawer.classList.contains('hidden');
      $('summary-english-container')
        ?.querySelectorAll('.trace-drawer')
        .forEach((d) => d.classList.add('hidden'));
      if (wasOpen) return;

      const field = card.getAttribute('data-trace-field');
      const english = englishSummarySections(state.currentEntry) || {};
      const answerLines = (state.currentEntry.followUpAnswers || [])
        .map((a) => a?.answerEnglish || a?.answer || '')
        .filter(Boolean);
      const sourceText = [state.currentEntry.patientText || '', ...answerLines]
        .filter(Boolean)
        .join('\n');
      drawer.innerHTML = `<p class="trace-drawer-label">Source in patient's words</p><div>${highlightSourceText(
        sourceText,
        english[field]
      )}</div>`;
      drawer.classList.remove('hidden');
    });

    $('btn-patient-summary-translate')?.addEventListener('click', () => {
      localizePatientSummary();
    });

    $('btn-patient-summary-play')?.addEventListener('click', () => {
      readPatientSummaryAloud(state.currentEntry);
    });

    $('btn-readback-play')?.addEventListener('click', () => {
      if (!state.readbackText) return;
      if (!speakText(state.readbackText, state.readbackLang || 'en')) {
        showToast('Audio read-back unavailable on this device.');
      }
    });

    $('btn-patient-confirm')?.addEventListener('click', () => {
      if (!state.currentEntry) return;
      state.currentEntry.patientConfirmed = !state.currentEntry.patientConfirmed;
      state.currentEntry.updatedAt = new Date().toISOString();
      saveNonDemoEntry(state.currentEntry);
      renderReadbackPanel(state.currentEntry);
      showToast(
        state.currentEntry.patientConfirmed
          ? 'Marked as confirmed by patient.'
          : 'Patient confirmation cleared.'
      );
    });

    // 6. AI Processing cancel
    $('btn-cancel-processing').addEventListener('click', () => {
      abortActiveSummaryRequest();
      navigate('input', { pushHistory: false });
    });

    // 7. Summary Screen actions
    $('btn-edit-summary').addEventListener('click', () => {
      populateEditForm();
      navigate('edit');
    });

    $('btn-regenerate-summary').addEventListener('click', () => {
      if (!state.currentEntry?.patientText) {
        showToast('Original description is unavailable for regeneration.');
        return;
      }
      const answers = state.currentEntry.followUpAnswers || [];
      runAiSummarization({
        patientText: state.currentEntry.patientText,
        extraNotes: followUpTranscript(answers),
        followUpAnswers: answers,
        endpoint: 'regenerate'
      });
    });

    // The doctor can read the summary first, then ask what it left out. Ending
    // that conversation rewrites the same visit as the final report.
    $('btn-summary-exit')?.addEventListener('click', () => navigate('home'));

    $('btn-summary-followup')?.addEventListener('click', () => {
      const entry = state.currentEntry;
      if (!entry?.patientText) {
        showToast('Original description is unavailable. Record the complaint again.');
        return;
      }
      if (navigator.onLine === false) {
        showToast('You are offline. Follow-up questions need the AI backend.');
        return;
      }
      startConversation({ patientText: entry.patientText, isDemo: Boolean(entry.isDemo), entry });
    });

    $('btn-go-pdf').addEventListener('click', () => {
      renderPdfPreview();
      navigate('pdf');
    });

    // 8. Edit Summary Screen
    $('btn-edit-regenerate').addEventListener('click', () => {
      if (!state.currentEntry?.patientText) {
        showToast('Original description is unavailable for regeneration.');
        return;
      }
      const answers = state.currentEntry.followUpAnswers || [];
      const extraNotes = [$('edit-extra-notes').value.trim(), followUpTranscript(answers)]
        .filter(Boolean)
        .join('\n\n');
      runAiSummarization({
        patientText: state.currentEntry.patientText,
        extraNotes,
        followUpAnswers: answers,
        endpoint: 'regenerate'
      });
    });

    $('edit-summary-form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (!state.currentEntry) return;

      const parseLines = (raw) =>
        raw
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);

      const updatedSummary = {
        mainHealthConcern: $('edit-main-concern').value.trim() || 'Not mentioned by patient',
        symptoms: parseLines($('edit-symptoms').value),
        duration: $('edit-duration').value.trim() || 'Not mentioned by patient',
        severity: $('edit-severity').value.trim() || 'Not mentioned by patient',
        relevantMedicalHistory: $('edit-history').value.trim() || 'Not mentioned by patient',
        currentMedications: $('edit-meds').value.trim() || 'Not mentioned by patient',
        additionalObservations: $('edit-observations').value.trim() || 'Not mentioned by patient',
        questionsToAskDoctor: parseLines($('edit-questions').value)
      };

      state.currentEntry = {
        ...state.currentEntry,
        summary: updatedSummary,
        englishSummary: updatedSummary,
        confirmed: $('edit-confirm-checkbox').checked,
        synced: false,
        updatedAt: new Date().toISOString()
      };

      saveNonDemoEntry(state.currentEntry);

      renderSummaryScreen();
      renderPdfPreview();
      navigate('pdf');
      showToast(
        state.currentEntry.isDemo
          ? 'Demo summary updated (not saved to patient data).'
          : window.VOICECARE_STORAGE.consumeLastWriteError?.() || 'Summary updated!'
      );
    });

    // 9. PDF Preview & Share
    $('btn-quick-confirm').addEventListener('click', () => {
      if (!state.currentEntry) return;
      state.currentEntry.confirmed = true;
      state.currentEntry.synced = false;
      state.currentEntry.updatedAt = new Date().toISOString();
      saveNonDemoEntry(state.currentEntry);
      renderPdfPreview();
      showToast(
        state.currentEntry.isDemo
          ? 'Demo summary ready to preview (not saved to patient data).'
          : 'Summary confirmed for sharing.'
      );
    });

    $('btn-download-pdf').addEventListener('click', async () => {
      if (!state.currentEntry) return;
      try {
        const res = await window.VOICECARE_PDF.downloadPdf(state.currentEntry);
        showToast(
          res.method === 'print'
            ? 'Opened print dialog to save as PDF.'
            : `Saved ${res.fileName}`
        );
      } catch (err) {
        showToast(`Could not download PDF: ${err.message}`);
      }
    });

    $('btn-share-doctor').addEventListener('click', async () => {
      if (!state.currentEntry) return;
      if (!state.currentEntry.confirmed) {
        showToast('Please tap "I Confirm This Summary" before sharing with your doctor.');
        return;
      }
      try {
        const res = await window.VOICECARE_PDF.shareWithDoctor(state.currentEntry);
        if (res.method === 'clipboard-fallback') {
          showToast('Summary copied to clipboard — ready to paste in WhatsApp or SMS!');
        } else {
          showToast('Share dialog opened.');
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          showToast('Could not open share sheet. Try Copy Text Summary.');
        }
      }
    });

    $('btn-copy-summary').addEventListener('click', async () => {
      if (!state.currentEntry) return;
      const text = window.VOICECARE_PDF.formatPlainTextSummary(state.currentEntry);
      try {
        await window.VOICECARE_PDF.copyTextSafe(text);
        showToast('Doctor-friendly summary copied!');
      } catch {
        showToast('Clipboard permission unavailable in this browser.');
      }
    });

    // 11. History search (debounced to keep typing smooth on mobile)
    $('history-search').addEventListener('input', debounce(renderHistory, 120));

    $('settings-server-row')?.addEventListener('click', warmBackend);
    $('history-date-filter')?.addEventListener('change', renderHistory);

    // Symptom tabs: the selected tab is kept while the page stays open.
    $('history-symptom-tabs')?.addEventListener('click', (event) => {
      const tab = event.target.closest('[data-symptom-tab]');
      if (!tab) return;
      state.historyTag = tab.getAttribute('data-symptom-tab') || 'All';
      renderHistory();
    });

    // One click opens the visit; the Delete button keeps its own action.
    $('history-list')?.addEventListener('click', async (event) => {
      const del = event.target.closest('[data-hist-del]');
      if (del) {
        const id = del.getAttribute('data-hist-del');
        const entry = window.VOICECARE_STORAGE.getHistory().find((item) => item.id === id);
        const name = entryQuickInfo(entry).name || 'this visit';
        const confirmed = await openConfirmModal({
          title: 'Delete this saved summary?',
          body: `The ${name} summary and its PDF preview will be removed from this phone and the cloud. This cannot be undone.`,
          confirmLabel: 'Delete'
        });
        if (confirmed) deleteHistoryEntry(id);
        return;
      }
      const open = event.target.closest('[data-hist-open]');
      if (open) openHistoryEntry(open.getAttribute('data-hist-open'));
    });
    $('history-list')?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const item = event.target.closest('.history-item');
      if (!item) return;
      event.preventDefault();
      openHistoryEntry(item.getAttribute('data-hist-open'));
    });

    // 11b. Doctor view, visit notes, photos and timeline
    $('btn-doctor-timeline')?.addEventListener('click', () => navigate('timeline'));
    $('btn-doctor-new')?.addEventListener('click', () => {
      state.currentEntry = null;
      state.pendingFollowUpAnswers = [];
      navigate('input');
    });

    $('doctor-list')?.addEventListener('click', (event) => {
      const toggleBtn = event.target.closest('[data-doctor-toggle]');
      if (toggleBtn) {
        const key = toggleBtn.getAttribute('data-doctor-toggle');
        if (state.expandedDoctorPatients.has(key)) {
          state.expandedDoctorPatients.delete(key);
        } else {
          state.expandedDoctorPatients.add(key);
        }
        const card = toggleBtn.closest('.doctor-card');
        const listEl = card?.querySelector('.doctor-visits-list');
        const expanded = state.expandedDoctorPatients.has(key);
        toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        card?.classList.toggle('is-expanded', expanded);
        listEl?.classList.toggle('hidden', !expanded);
        return;
      }
      const openBtn = event.target.closest('[data-doctor-open]');
      if (openBtn) {
        const id = openBtn.getAttribute('data-doctor-open');
        const found = window.VOICECARE_STORAGE.getHistory().find((x) => x.id === id);
        if (!found) return;
        state.currentEntry = found;
        renderSummaryScreen();
        navigate('summary');
        return;
      }
      const notesBtn = event.target.closest('[data-doctor-notes]');
      if (notesBtn) {
        openNotesScreen(notesBtn.getAttribute('data-doctor-notes'));
        return;
      }
      const reviewBtn = event.target.closest('[data-doctor-review]');
      if (reviewBtn) toggleReviewed(reviewBtn.getAttribute('data-doctor-review'));
    });

    $('timeline-list')?.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-timeline-open]');
      if (!btn) return;
      const found = window.VOICECARE_STORAGE.getHistory().find(
        (x) => x.id === btn.getAttribute('data-timeline-open')
      );
      if (!found) return;
      state.currentEntry = found;
      renderSummaryScreen();
      navigate('summary');
    });

    $('notes-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const id = state.notesEntryId;
      if (!id) return;
      const noteText = (value, max) => String(value || '').trim().slice(0, max);
      updateEntry(id, {
        doctorNote: noteText($('note-doctor-said').value, 600),
        prescribedMeds: noteText($('note-medicines').value, 400),
        nextVisitAt: $('note-next-visit').value || null
      });
      renderHomeStats();
      showToast(window.VOICECARE_STORAGE.consumeLastWriteError?.() || 'Visit notes saved.');
    });

    $('btn-add-photo')?.addEventListener('click', () => $('note-photo-input')?.click());

    $('note-photo-input')?.addEventListener('change', async (event) => {
      const input = event.target;
      await addPhotos(input.files);
      input.value = '';
    });

    $('note-photos')?.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-photo-remove]');
      if (!btn || !state.notesEntryId) return;
      const remaining = window.VOICECARE_STORAGE
        .getPhotos(state.notesEntryId)
        .filter((photo) => photo.id !== btn.getAttribute('data-photo-remove'));
      window.VOICECARE_STORAGE.savePhotos(state.notesEntryId, remaining);
      updateEntry(state.notesEntryId, { photosCount: remaining.length });
      renderPhotos();
    });

    // 12. Accessibility & Settings
    const saveAcc = () => {
      state.accessibility = {
        textSize: $('acc-text-size').value,
        highContrast: $('acc-high-contrast').checked,
        reducedMotion: $('acc-reduced-motion').checked,
        darkMode: Boolean($('acc-dark-mode')?.checked)
      };
      window.VOICECARE_STORAGE.setAccessibility(state.accessibility);
      applyAccessibility();
    };

    $('acc-text-size').addEventListener('change', saveAcc);
    $('acc-high-contrast').addEventListener('change', saveAcc);
    $('acc-reduced-motion').addEventListener('change', saveAcc);
    $('acc-dark-mode')?.addEventListener('change', saveAcc);

    document.querySelectorAll('[data-text-size]').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('acc-text-size').value = btn.getAttribute('data-text-size');
        saveAcc();
      });
    });

    $('settings-sync-row')?.addEventListener('click', async () => {
      if (!state.user || state.user.mode !== 'supabase') {
        showToast('Sign in on the login screen to sync your data across devices.');
        return;
      }
      await syncAccountData(state.user, { adoptGuest: true, silent: false });
      if (!state.syncStatusText.startsWith('Sync issue') && !state.syncStatusText.includes('expired')) {
        showToast(state.syncStatusText || 'Cloud sync complete!');
      }
    });

    $('settings-lang-row')?.addEventListener('click', () => navigate('language'));
    $('settings-privacy-row')?.addEventListener('click', () => {
      $('privacy-details-card')?.classList.toggle('hidden');
    });
    $('home-avatar-btn')?.addEventListener('click', () => navigate('about'));

    document.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = $(btn.getAttribute('data-toggle-pw'));
        if (!input) return;
        const isPw = input.type === 'password';
        input.type = isPw ? 'text' : 'password';
        btn.setAttribute('aria-label', isPw ? 'Hide password' : 'Show password');
      });
    });

    $('btn-logout').addEventListener('click', async () => {
      abortActiveSummaryRequest();
      await window.VOICECARE_SUPABASE?.signOut?.();
      window.VOICECARE_STORAGE.clearUser();
      state.user = null;
      state.currentEntry = null;
      state.historyStack = [];
      state.syncStatusText = '';
      state.lastSyncAt = 0;
      refreshDraftBoxForActiveUser();
      updateSyncStatusUi();
      ['login-password', 'signup-password', 'reset-password', 'reset-password-confirm'].forEach((id) => {
        const el = $(id);
        if (el) el.value = '';
      });
      switchAuthTab('guest');
      navigate('auth', { pushHistory: false });
      showToast('Signed out.');
    });
  }

  function init() {
    applyAccessibility();
    applyDemoMode();
    applyLanguage();
    wireEvents();
    updateOfflineBanner();
    window.addEventListener('online', () => {
      updateOfflineBanner();
      showToast('Back online. You can generate summaries again.');
      maybeAutoSync();
    });
    window.addEventListener('offline', updateOfflineBanner);
    window.addEventListener('voicecare:storage-error', (event) => {
      showToast(
        event?.detail?.message ||
          'Phone storage is full. Delete old prescriptions, photos or visits so new data can save.'
      );
    });

    const isFirstInstall = !window.VOICECARE_STORAGE.hasOnboarded() && !state.user;
    const splashStartBtn = $('btn-splash-start');
    if (splashStartBtn) {
      splashStartBtn.classList.toggle('hidden', !isFirstInstall);
    }

    window.VOICECARE_STORAGE.initMediaStore?.().then(() => {
      if (state.currentScreen === 'profile') renderPatientScreen();
      if (state.currentScreen === 'doctor') renderDoctorView();
      if (state.currentScreen === 'notes') renderPhotos();
    }).catch(() => {});

    if (window.Capacitor?.Plugins?.App) {
      window.Capacitor.Plugins.App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) maybeAutoSync();
      });
    }
    window.addEventListener('online', () => maybeAutoSync());

    if (state.user?.mode === 'supabase' && window.VOICECARE_SUPABASE.isConfigured()) {
      syncAccountData(state.user, { adoptGuest: true, silent: true }).catch(() => {});
    }
    updateSyncStatusUi();
    // Quiet wake-up call: the free host sleeps when unused, and this removes the
    // long cold start from the first real request.
    warmBackend();

    // Returning from a Google sign-in redirect (web build): restore the session
    // Supabase already stored, so the patient lands signed in with cloud data.
    if (!state.user && !state.isPasswordRecovery && window.VOICECARE_SUPABASE.isConfigured()) {
      window.VOICECARE_SUPABASE.restoreSession()
        .then(async (user) => {
          if (!user || state.isPasswordRecovery) return;
          state.user = user;
          window.VOICECARE_STORAGE.setUser(user);
          splashStartBtn?.classList.add('hidden');
          refreshDraftBoxForActiveUser();
          applyLanguage();
          await syncAccountData(user, { adoptGuest: true });
          if (state.currentScreen === 'auth' || state.currentScreen === 'splash') {
            navigate('home', { pushHistory: false });
          }
        })
        .catch(() => {});
    }

    // First install waits at Splash until user taps "Get started";
    // returning launches show Splash briefly then continue automatically.
    if (!isFirstInstall) {
      setTimeout(() => {
        if (state.currentScreen === 'splash') {
          if (state.isPasswordRecovery) {
            navigate('auth', { pushHistory: false });
          } else if (state.user) {
            navigate('home', { pushHistory: false });
          } else {
            navigate('auth', { pushHistory: false });
          }
        }
      }, 1300);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    init();
    window.VOICECARE_API?.checkHealth?.()
      ?.then((health) => {
        if (health?.demoMode) {
          state.serverDemoMode = true;
          applyDemoMode();
        }
      })
      ?.catch(() => {});
  });
})();
