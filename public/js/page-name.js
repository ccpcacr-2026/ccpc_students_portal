// Writes the name of the part of the portal you are on into every
// [data-page-name] spot (the top bar on phones, the sidebar on computers).
(function () {
  'use strict';
  let waiting = false, last = '';

  const open = id => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden'); };

  function name() {
    if (open('mobile-home-section')) return 'Home';
    if (open('admin-section')) return 'Admin Panel';
    const pane = open('form-section') && document.querySelector('.tab-pane.active');
    if (!pane) return '';
    const id = pane.id.replace(/-content$/, '');
    const label = document.querySelector(`.nav-item-btn[data-tab-id="${CSS.escape(id)}"] > span`);
    if (label && label.textContent.trim()) return label.textContent.trim();
    return id.replace(/^student-/, '').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  }

  function write() {
    waiting = false;
    const now = name();
    if (!now || now === last) return;
    last = now;
    document.querySelectorAll('[data-page-name]').forEach(e => { e.textContent = now; });
  }

  // Screens change by showing and hiding panes, so watch for class changes.
  new MutationObserver(() => {
    if (!waiting) { waiting = true; requestAnimationFrame(write); }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  write();
})();
