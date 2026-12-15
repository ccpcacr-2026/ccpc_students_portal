// Dark mode for the CCPC portals. One switch inverts the whole page; pictures, maps, video and canvas are turned
// back so they keep their real colours. The choice is remembered on this device. Printing is never inverted.
// Loaded in <head> so the saved choice applies before the first paint (no white flash). Same file in both portals.
(function () {
  var KEY = 'ccpc-dark', root = document.documentElement;
  var FLIP = 'filter:invert(1) hue-rotate(180deg)';
  var css = 'html.ccpc-dark{' + FLIP + ';background:#fff}' +
    'html.ccpc-dark :is(img,video,canvas,picture,iframe,.ccpc-keep-colors,[style*="url("]){' + FLIP + '}' +
    'html.ccpc-dark .ccpc-keep-colors :is(img,video,canvas,picture,iframe,[style*="url("]){filter:none}' +
    '@media print{html.ccpc-dark,html.ccpc-dark :is(img,video,canvas,picture,iframe,.ccpc-keep-colors,[style*="url("]){filter:none!important}html.ccpc-dark{background:none}}';
  var st = document.createElement('style'); st.id = 'ccpc-dark-css'; st.textContent = css; (document.head || root).appendChild(st);

  var SVG = function (d) { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
  var MOON = SVG('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>');
  var SUN = SVG('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>');

  function saved() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function paint() {
    var on = root.classList.contains('ccpc-dark');
    var bs = document.querySelectorAll('[data-dark-toggle]');
    for (var i = 0; i < bs.length; i++) {
      bs[i].innerHTML = on ? SUN : MOON;
      bs[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      bs[i].setAttribute('aria-label', on ? 'Switch to light mode' : 'Switch to dark mode');
      bs[i].title = on ? 'Light mode' : 'Dark mode';
    }
  }
  function set(on) {
    root.classList.toggle('ccpc-dark', on);
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* private mode: it just will not be remembered */ }
    paint();
  }
  root.classList.toggle('ccpc-dark', saved());
  window.CCPC_DARK = { toggle: function () { set(!root.classList.contains('ccpc-dark')); }, isOn: function () { return root.classList.contains('ccpc-dark'); }, paint: paint };
  document.addEventListener('DOMContentLoaded', paint);
  window.addEventListener('load', paint);
  window.addEventListener('storage', function (e) { if (e.key === KEY) { root.classList.toggle('ccpc-dark', saved()); paint(); } });
})();
