/**
 * VoiceCare UI Redesign v2 (BACKUP PREVIEW ONLY)
 * Upgrades native <select id="history-date-filter"> presentation to modern
 * pill buttons without changing any real app.js logic or adding fake controls.
 */
(function () {
  function syncDatePills() {
    var select = document.getElementById('history-date-filter');
    var group = document.getElementById('history-date-pills');
    if (!select || !group) return;

    var pills = group.querySelectorAll('.date-pill');
    function updateActive() {
      var val = select.value || 'all';
      pills.forEach(function (btn) {
        var active = btn.getAttribute('data-date') === val;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }

    pills.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var next = btn.getAttribute('data-date') || 'all';
        if (select.value !== next) {
          select.value = next;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        updateActive();
      });
    });

    select.addEventListener('change', updateActive);
    updateActive();
  }

  function attachProcessingPreview() {
    var screen = document.getElementById('screen-processing');
    var container = screen ? screen.querySelector('.processing') : null;
    if (!screen || !container) return;

    function updatePreview() {
      var input = document.getElementById('patient-input-box');
      var raw = input ? String(input.value || '').trim() : '';
      var card = document.getElementById('vc-proc-preview-card');
      if (!card) {
        card = document.createElement('div');
        card.id = 'vc-proc-preview-card';
        var cancelBtn = document.getElementById('btn-cancel-processing');
        if (cancelBtn) container.insertBefore(card, cancelBtn);
        else container.appendChild(card);
      }
      if (!raw) {
        card.style.display = 'none';
        return;
      }
      card.style.display = 'block';
      var snippet = raw.length > 140 ? raw.slice(0, 140) + '…' : raw;
      card.textContent = '';
      var quote = document.createElement('span');
      quote.textContent = '“' + snippet + '”';
      var arrow = document.createElement('span');
      arrow.className = 'vc-proc-arrow';
      arrow.textContent = '→ Structuring in English & checking negation safety';
      card.appendChild(quote);
      card.appendChild(arrow);
    }

    var obs = new MutationObserver(function () {
      if (screen.classList.contains('active')) updatePreview();
    });
    obs.observe(screen, { attributes: true, attributeFilter: ['class'] });
    updatePreview();
  }

  function boot() {
    syncDatePills();
    attachProcessingPreview();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
