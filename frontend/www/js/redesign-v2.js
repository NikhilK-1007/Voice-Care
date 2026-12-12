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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncDatePills);
  } else {
    syncDatePills();
  }
})();
