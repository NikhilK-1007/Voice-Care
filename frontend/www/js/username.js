/**
 * VoiceCare Custom Display Username
 *
 * Lets signed-in or guest users choose a friendly display username instead of
 * showing their email address in the Home greeting and avatar initials.
 * Saved locally in localStorage (`voicecare_username_v1`).
 */
(function () {
  var USERNAME_KEY = 'voicecare_username_v1';

  function getSavedUsername() {
    try {
      return String(window.localStorage.getItem(USERNAME_KEY) || '').trim();
    } catch (_) {
      return '';
    }
  }

  function saveUsername(name) {
    var clean = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    try {
      if (clean) window.localStorage.setItem(USERNAME_KEY, clean);
      else window.localStorage.removeItem(USERNAME_KEY);
    } catch (_) {
      /* ignore storage errors */
    }
    return clean;
  }

  function initialsFor(name) {
    var parts = String(name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return 'VC';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function applyUsername() {
    var name = getSavedUsername();
    if (!name) return;

    var greeting = document.getElementById('home-greeting');
    if (greeting) {
      var raw = String(greeting.textContent || '').trim();
      var prefix = raw.includes(',') ? raw.split(',')[0].trim() : 'Namaste';
      var next = prefix + ', ' + name;
      if (raw !== next) greeting.textContent = next;
    }

    var avatar = document.getElementById('home-avatar-btn');
    if (avatar) {
      var init = initialsFor(name);
      if (avatar.textContent !== init) avatar.textContent = init;
    }
  }

  function init() {
    var input = document.getElementById('settings-username-input');
    var saveBtn = document.getElementById('btn-save-username');
    var clearBtn = document.getElementById('btn-clear-username');
    var status = document.getElementById('settings-username-status');

    if (input) input.value = getSavedUsername();

    function showStatus(msg) {
      if (!status) return;
      status.textContent = msg;
      status.classList.remove('hidden');
      clearTimeout(showStatus._t);
      showStatus._t = setTimeout(function () {
        status.classList.add('hidden');
      }, 2800);
    }

    if (saveBtn && input) {
      saveBtn.addEventListener('click', function () {
        var saved = saveUsername(input.value);
        input.value = saved;
        if (!saved) {
          showStatus('Please enter a username (or tap Clear).');
          return;
        }
        applyUsername();
        showStatus('Saved! Greeting will show “' + saved + '”.');
      });

      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          saveBtn.click();
        }
      });
    }

    if (clearBtn && input) {
      clearBtn.addEventListener('click', function () {
        saveUsername('');
        input.value = '';
        showStatus('Username cleared. Default name will be used.');
      });
    }

    // Re-apply whenever the Home screen activates or greeting re-renders
    var home = document.getElementById('screen-home');
    if (home && typeof MutationObserver === 'function') {
      var obs = new MutationObserver(applyUsername);
      obs.observe(home, { attributes: true, attributeFilter: ['class'] });
    }
    var greeting = document.getElementById('home-greeting');
    if (greeting && typeof MutationObserver === 'function') {
      var gObs = new MutationObserver(applyUsername);
      gObs.observe(greeting, { childList: true, characterData: true, subtree: true });
    }

    applyUsername();
  }

  window.VOICECARE_USERNAME = {
    get: getSavedUsername,
    set: function (name) {
      var saved = saveUsername(name);
      applyUsername();
      return saved;
    },
    apply: applyUsername
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
