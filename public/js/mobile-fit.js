// Keeps the page usable on phones with a big system font or the keyboard open.
//  - tells the CSS how tall the fixed top bar really is (--mh-h), so content never starts underneath it
//  - tells the CSS how tall the keyboard is (--kb) on phones that do not resize the page for it
//  - when you tap a field, scrolls it clear of the top bar and the keyboard
// Same file in both portals. Loaded in <head>.
(function () {
  var root = document.documentElement;
  var css = 'html{scroll-padding-top:calc(var(--mh-h,0px) + 12px);scroll-padding-bottom:calc(var(--kb,0px) + 16px)}' +
    'html.kb-open .content-area{padding-bottom:calc(var(--kb,0px) + 24px)!important}';
  var st = document.createElement('style'); st.id = 'ccpc-mobile-fit-css'; st.textContent = css; (document.head || root).appendChild(st);

  var header = null;
  function topBarHeight() {
    header = header && header.isConnected ? header : document.getElementById('mobile-header');
    if (!header) return 0;
    var cs = getComputedStyle(header);
    return cs.display === 'none' || cs.position !== 'fixed' ? 0 : Math.ceil(header.getBoundingClientRect().height);
  }
  function measure() { root.style.setProperty('--mh-h', topBarHeight() + 'px'); }

  var vv = window.visualViewport;
  function keyboard() {
    if (!vv) return;
    var k = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    root.style.setProperty('--kb', k + 'px');
    root.classList.toggle('kb-open', k > 120);
  }

  var FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]):not([type=file]),textarea,select,[contenteditable="true"]';
  function reveal(el) {
    var v = window.visualViewport;
    var top = topBarHeight() + 8, bottom = (v ? v.height + v.offsetTop : window.innerHeight) - 8;
    var r = el.getBoundingClientRect();
    if (r.top < top || r.bottom > bottom) { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); } }
  }

  function start() {
    measure(); keyboard();
    var h = document.getElementById('mobile-header');
    if (h && window.ResizeObserver) new ResizeObserver(measure).observe(h);
    window.addEventListener('resize', function () { measure(); keyboard(); });
    window.addEventListener('orientationchange', function () { setTimeout(measure, 300); });
    if (vv) { vv.addEventListener('resize', keyboard); vv.addEventListener('scroll', keyboard); }
    // the bar is shown after sign-in, so look again when the page changes around it
    if (window.MutationObserver && h) new MutationObserver(measure).observe(h, { attributes: true, attributeFilter: ['class', 'style'] });
    document.addEventListener('focusin', function (e) {
      var t = e.target;
      if (!t || !t.matches || !t.matches(FIELD)) return;
      setTimeout(function () { if (document.activeElement === t) reveal(t); }, 350); // wait for the keyboard to finish opening
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
