/**
 * VoiceCare Contextual Coach-Mark Tips (New Users Only)
 *
 * Replaces the boxed modal tutorial with small, non-blocking floating tip
 * bubbles that appear just-in-time as a brand-new user visits each feature.
 *
 * STRICT old-user guard:
 *   If the user already has existing app data (history/patients in localStorage)
 *   OR already completed the previous tutorial OR tapped "Don't show tips",
 *   coach marks stay permanently silent.
 *
 * Replayable anytime from Settings -> Replay app tutorial.
 */
(function () {
  var TIPS_SEEN_KEY = 'voicecare_tips_seen_v1';
  var DISABLED_KEY = 'voicecare_tips_disabled_v1';
  var OLD_TUTORIAL_KEY = 'voicecare_tutorial_seen_v1';

  var TIPS = {
    home: {
      screenId: 'screen-home',
      target: '#btn-home-describe',
      kicker: 'Quick tip 1/8 · Home',
      title: 'Start a consultation in 1 tap',
      text: 'Tap New consultation to record a patient complaint in any language (Kannada, Hindi, Kanglish, Hinglish, English) and get a clean English summary.'
    },
    profile: {
      screenId: 'screen-profile',
      target: '#screen-profile .btn-primary, #screen-profile .panel',
      kicker: 'Quick tip 2/8 · Patients',
      title: 'Add details & prescriptions privately',
      text: 'Save name, age, allergies & up to 6 prescription photos/PDFs. Everything here stays privately on your phone — never uploaded.'
    },
    input: {
      screenId: 'screen-input',
      target: '#btn-voice',
      kicker: 'Quick tip 3/8 · Record',
      title: 'Tap once — stops when you pause',
      text: 'Tap the green mic and let the patient speak naturally. Recording stops automatically on pause. Want to test safely? Tap Sample below.'
    },
    history: {
      screenId: 'screen-history',
      target: '#history-date-pills',
      kicker: 'Quick tip 4/8 · History',
      title: 'Filter visits by symptom or date',
      text: 'Use the 12 symptom tabs, patient name search, or these date pills (All, Today, 7 days, 30 days). Urgent red-flag visits always appear first.'
    },
    doctor: {
      screenId: 'screen-doctor',
      target: '#screen-doctor .panel, #screen-doctor',
      kicker: 'Quick tip 5/8 · Doctor view',
      title: 'Grouped visits & one-tap cleanup',
      text: 'Returning patients merge onto one card with their visit count. Tap Mark reviewed when done.'
    },
    summary: {
      screenId: 'screen-summary',
      target: '#screen-summary .summary-section, #screen-summary',
      kicker: 'Quick tip 6/8 · Summary',
      title: 'Tap any section to check exact words',
      text: 'Patient facts live in the 8 English sections. Amber suggestions are AI ideas kept strictly separate. Denied symptoms (like “no chest pain”) never trigger false 108/112 alerts.'
    },
    conversation: {
      screenId: 'screen-conversation',
      target: '#btn-conversation-show',
      kicker: 'Quick tip 7/8 · Follow-up',
      title: 'Ask in English, patient hears in their language',
      text: 'Speak or type your question in English. The patient sees and hears it aloud with Tap to hear. Ending the chat updates the same visit report.'
    },
    edit: {
      screenId: 'screen-edit',
      target: '#screen-edit .panel, #screen-edit',
      kicker: 'Quick tip 8/8 · Edit & PDF',
      title: 'Review once, then share offline PDF',
      text: 'Edit any section and confirm accuracy before exporting. Unmentioned fields stay “Not mentioned by patient.”'
    }
  };

  // Click-through tour order across navigable tabs (summary/follow-up/edit also
  // trigger automatically once the user generates a real summary).
  var TOUR_STEPS = [
    { key: 'home', tab: 'home' },
    { key: 'profile', tab: 'profile' },
    { key: 'input', tab: 'input' },
    { key: 'history', tab: 'history' },
    { key: 'doctor', tile: '#tile-doctor' }
  ];

  var bubble = null;
  var activeAnchor = null;
  var currentTipKey = null;
  var showTimer = null;
  var existingUserOnBoot = false;

  function safeGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function safeSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_) {
      /* ignore storage errors */
    }
  }

  function getSeenMap() {
    try {
      var raw = safeGet(TIPS_SEEN_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function markTipSeen(key) {
    var map = getSeenMap();
    map[key] = true;
    safeSet(TIPS_SEEN_KEY, JSON.stringify(map));
  }

  function disableAllTips() {
    safeSet(DISABLED_KEY, '1');
    safeSet(OLD_TUTORIAL_KEY, '1');
    hideBubble();
  }

  /**
   * STRICT guard: returns true if this looks like an existing/old user.
   * Old users automatically opt out so tips never interrupt them.
   */
  function isReturningUser() {
    if (existingUserOnBoot) return true;
    if (safeGet(DISABLED_KEY) === '1') return true;
    if (safeGet(OLD_TUTORIAL_KEY) === '1') return true;
    return false;
  }

  function detectExistingUserOnBoot() {
    if (safeGet(DISABLED_KEY) === '1') return true;
    if (safeGet(OLD_TUTORIAL_KEY) === '1') return true;

    try {
      var historyKeys = ['voicecare_history', 'voicecare_summaries', 'voicecare_patients'];
      for (var i = 0; i < historyKeys.length; i += 1) {
        var raw = safeGet(historyKeys[i]);
        if (raw && raw !== '[]' && raw !== '{}' && raw !== 'null') {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            safeSet(DISABLED_KEY, '1');
            return true;
          }
        }
      }
    } catch (_) {
      /* ignore parse issues */
    }
    return false;
  }

  function clearAnchorHighlight() {
    if (activeAnchor) {
      activeAnchor.classList.remove('vc-tip-anchor');
      activeAnchor = null;
    }
  }

  function hideBubble() {
    if (showTimer) {
      clearTimeout(showTimer);
      showTimer = null;
    }
    clearAnchorHighlight();
    currentTipKey = null;
    if (bubble) {
      bubble.classList.remove('is-open');
      bubble.classList.add('hidden');
    }
  }

  function ensureBubble() {
    if (bubble) return bubble;
    bubble = document.createElement('aside');
    bubble.id = 'vc-coach-bubble';
    bubble.className = 'vc-coach hidden';
    bubble.setAttribute('role', 'status');
    bubble.setAttribute('aria-live', 'polite');

    bubble.innerHTML =
      '<div class="vc-coach-head">' +
        '<span id="vc-coach-kicker" class="vc-coach-kicker"></span>' +
        '<button id="vc-coach-close" type="button" class="vc-coach-close" aria-label="Dismiss tip">&times;</button>' +
      '</div>' +
      '<p id="vc-coach-title" class="vc-coach-title"></p>' +
      '<p id="vc-coach-text" class="vc-coach-text"></p>' +
      '<div class="vc-coach-actions">' +
        '<button id="vc-coach-off" type="button" class="vc-coach-off">Don\u2019t show tips</button>' +
        '<button id="vc-coach-ok" type="button" class="vc-coach-ok">Got it</button>' +
      '</div>';

    document.body.appendChild(bubble);

    bubble.querySelector('#vc-coach-close').addEventListener('click', dismissOnly);
    bubble.querySelector('#vc-coach-ok').addEventListener('click', advanceToNextTip);
    bubble.querySelector('#vc-coach-off').addEventListener('click', disableAllTips);

    window.addEventListener('resize', repositionActive);
    window.addEventListener('scroll', repositionActive, true);
    return bubble;
  }

  function dismissOnly() {
    if (currentTipKey) markTipSeen(currentTipKey);
    hideBubble();
  }

  function getTourIndex(key) {
    for (var i = 0; i < TOUR_STEPS.length; i += 1) {
      if (TOUR_STEPS[i].key === key) return i;
    }
    return -1;
  }

  function navigateToStep(step) {
    if (!step) return;
    if (step.tab) {
      var tabBtn = document.querySelector('#bottom-nav .tab[data-screen="' + step.tab + '"]');
      if (tabBtn) {
        tabBtn.click();
        return;
      }
    }
    if (step.tile) {
      var tileBtn = document.querySelector(step.tile);
      if (tileBtn) {
        tileBtn.click();
        return;
      }
      // If tile isn't currently mounted (not on Home), jump Home first then click it
      var homeTab = document.querySelector('#bottom-nav .tab[data-screen="home"]');
      if (homeTab) homeTab.click();
      setTimeout(function () {
        var delayedTile = document.querySelector(step.tile);
        if (delayedTile) delayedTile.click();
      }, 120);
    }
  }

  function advanceToNextTip() {
    var prevKey = currentTipKey;
    if (prevKey) markTipSeen(prevKey);
    hideBubble();

    var idx = getTourIndex(prevKey);
    if (idx === -1 || idx >= TOUR_STEPS.length - 1) return;

    var nextStep = TOUR_STEPS[idx + 1];
    navigateToStep(nextStep);
    setTimeout(function () {
      var tip = TIPS[nextStep.key];
      var targetScreen = document.getElementById(tip.screenId);
      if (targetScreen && targetScreen.classList.contains('active')) {
        showTipForKey(nextStep.key, true);
      }
    }, 320);
  }

  function findTarget(selector) {
    if (!selector) return null;
    var parts = selector.split(',');
    for (var i = 0; i < parts.length; i += 1) {
      var el = document.querySelector(parts[i].trim());
      if (el && el.offsetParent !== null) return el;
    }
    return null;
  }

  function positionBubble(target) {
    if (!bubble || !target) return;
    var rect = target.getBoundingClientRect();
    var vw = window.innerWidth || 390;
    var vh = window.innerHeight || 844;
    var bw = Math.min(vw - 28, 336);
    bubble.style.width = bw + 'px';

    // Measure after making layout visible
    var bh = bubble.offsetHeight || 150;
    var dockClearance = 96; // leave clear space above floating glass bottom dock
    var margin = 12;

    // Prefer placing below target if enough space, else above, else safe bottom
    var top;
    if (rect.bottom + margin + bh < vh - dockClearance) {
      top = rect.bottom + margin;
    } else if (rect.top - margin - bh > 14) {
      top = rect.top - margin - bh;
    } else {
      top = Math.max(16, vh - dockClearance - bh - 12);
    }

    var idealLeft = rect.left + rect.width / 2 - bw / 2;
    var left = Math.max(14, Math.min(idealLeft, vw - bw - 14));

    bubble.style.top = Math.round(top) + 'px';
    bubble.style.left = Math.round(left) + 'px';
  }

  function repositionActive() {
    if (!bubble || bubble.classList.contains('hidden') || !activeAnchor) return;
    if (activeAnchor.offsetParent === null) {
      hideBubble();
      return;
    }
    positionBubble(activeAnchor);
  }

  function showTipForKey(key, force) {
    var tip = TIPS[key];
    if (!tip) return;
    if (!force) {
      if (isReturningUser()) return;
      if (getSeenMap()[key]) return;
    }

    var target = findTarget(tip.target);
    if (!target) return;

    ensureBubble();
    clearAnchorHighlight();

    currentTipKey = key;
    activeAnchor = target;
    activeAnchor.classList.add('vc-tip-anchor');

    bubble.querySelector('#vc-coach-kicker').textContent = tip.kicker;
    bubble.querySelector('#vc-coach-title').textContent = tip.title;
    bubble.querySelector('#vc-coach-text').textContent = tip.text;
    var okBtn = bubble.querySelector('#vc-coach-ok');
    var tIdx = getTourIndex(key);
    okBtn.textContent = tIdx !== -1 && tIdx < TOUR_STEPS.length - 1 ? 'Got it · Next' : 'Got it · Done';

    bubble.classList.remove('hidden');
    positionBubble(target);
    requestAnimationFrame(function () {
      bubble.classList.add('is-open');
    });
  }

  function getActiveScreenId() {
    var el = document.querySelector('.screen.active');
    return el ? el.id : null;
  }

  function checkActiveScreen() {
    if (showTimer) {
      clearTimeout(showTimer);
      showTimer = null;
    }
    var activeId = getActiveScreenId();
    var matchedKey = null;
    var keys = Object.keys(TIPS);
    for (var i = 0; i < keys.length; i += 1) {
      if (TIPS[keys[i]].screenId === activeId) {
        matchedKey = keys[i];
        break;
      }
    }

    if (!matchedKey) {
      hideBubble();
      return;
    }
    if (currentTipKey && currentTipKey !== matchedKey) {
      hideBubble();
    }
    if (isReturningUser() || getSeenMap()[matchedKey]) return;

    showTimer = setTimeout(function () {
      showTipForKey(matchedKey, false);
    }, 380);
  }

  function replayTips() {
    existingUserOnBoot = false;
    try {
      window.localStorage.removeItem(TIPS_SEEN_KEY);
      window.localStorage.removeItem(DISABLED_KEY);
      window.localStorage.removeItem(OLD_TUTORIAL_KEY);
    } catch (_) {
      /* ignore */
    }
    // Navigate to Home if possible, then show the first contextual tip
    var homeTab = document.querySelector('#bottom-nav .tab[data-screen="home"]');
    if (homeTab) homeTab.click();
    setTimeout(function () {
      showTipForKey('home', true);
    }, 260);
  }

  function init() {
    existingUserOnBoot = detectExistingUserOnBoot();
    var replayBtn = document.getElementById('btn-replay-tutorial');
    if (replayBtn) {
      replayBtn.addEventListener('click', replayTips);
    }

    var main = document.getElementById('main-content');
    if (main && typeof MutationObserver === 'function') {
      var observer = new MutationObserver(checkActiveScreen);
      observer.observe(main, {
        attributes: true,
        attributeFilter: ['class'],
        subtree: true
      });
    }
    checkActiveScreen();
  }

  window.VOICECARE_TUTORIAL = {
    open: replayTips,
    close: hideBubble,
    showTip: function (key) {
      showTipForKey(key, true);
    },
    reset: replayTips
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
