// Study Zone fonts: each person picks a Bangla font and an English font, kept on
// this device. Plain script, the same file in ccpc-teachers and ccpc-students.
// It sets --sz-font on the page; the Study Zone styles use it (and keep their
// own default while nothing is chosen).
(function () {
  'use strict';
  if (window.SZFont) return;
  const KEY = 'szFont';

  // [name, label, Google Fonts family, note]
  const BN = [
    ['Baloo Da 2', 'Baloo Da 2', 'Baloo+Da+2:wght@500;600;700;800', 'Rounded, friendly (usual look)'],
    ['Hind Siliguri', 'Hind Siliguri', 'Hind+Siliguri:wght@400;500;600;700', 'Clean and plain'],
    ['Noto Sans Bengali', 'Noto Sans Bengali', 'Noto+Sans+Bengali:wght@400;500;600;700', 'Neat, easy on small screens'],
    ['Anek Bangla', 'Anek Bangla', 'Anek+Bangla:wght@400;500;600;700', 'Modern, a little wide'],
    ['Mina', 'Mina', 'Mina:wght@400;700', 'Light and open'],
    ['Atma', 'Atma', 'Atma:wght@400;500;600;700', 'Playful'],
    ['Noto Serif Bengali', 'Noto Serif Bengali', 'Noto+Serif+Bengali:wght@400;500;600;700', 'Book style (serif)'],
    ['Tiro Bangla', 'Tiro Bangla', 'Tiro+Bangla', 'Printed-book style (serif)'],
    ['', 'This device’s own font', '', 'Whatever the phone or computer uses'],
  ];
  const EN = [
    ['', 'Same as the Bangla font', '', 'One look for both languages (usual)'],
    ['Nunito', 'Nunito', 'Nunito:wght@500;600;700;800', 'Rounded, friendly'],
    ['Poppins', 'Poppins', 'Poppins:wght@500;600;700', 'Round and modern'],
    ['Lexend', 'Lexend', 'Lexend:wght@400;500;600;700', 'Made for easy reading'],
    ['Atkinson Hyperlegible', 'Atkinson Hyperlegible', 'Atkinson+Hyperlegible:wght@400;700', 'Every letter clearly different'],
    ['Inter', 'Inter', 'Inter:wght@400;500;600;700', 'Plain and sharp'],
    ['Quicksand', 'Quicksand', 'Quicksand:wght@500;600;700', 'Soft and light'],
    ['Merriweather', 'Merriweather', 'Merriweather:wght@400;700', 'Book style (serif)'],
    ['Roboto Slab', 'Roboto Slab', 'Roboto+Slab:wght@400;600;700', 'Strong, slab serif'],
    ['Patrick Hand', 'Patrick Hand', 'Patrick+Hand', 'Handwriting'],
    ['__device', 'This device’s own font', '', 'Arial / Segoe / Roboto'],
  ];

  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } };
  const find = (list, name) => list.find(f => f[0] === name) || null;
  const family = f => `'${f[0]}'`;

  // English first, then Bangla: a letter the English font lacks (all of Bangla)
  // falls through to the Bangla font, so the two choices stay separate.
  function stackOf(pref) {
    const bn = pref.bn === undefined ? BN[0] : find(BN, pref.bn) || BN[0];
    const bnStack = bn[0] ? `${family(bn)}, ` : '';
    const en = pref.en === undefined ? EN[0] : find(EN, pref.en) || EN[0];
    const enStack = en[0] === '__device' ? 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, ' : en[0] ? `${family(en)}, ` : '';
    return `${enStack}${bnStack}system-ui, sans-serif`;
  }
  const isDefault = pref => (pref.bn === undefined || pref.bn === 'Baloo Da 2') && (pref.en === undefined || pref.en === '');
  const fontsUrl = names => `https://fonts.googleapis.com/css2?${names.map(n => `family=${n}`).join('&')}&display=swap`;

  function loadCss(id, names) {
    names = names.filter(Boolean);
    let link = document.getElementById(id);
    if (!names.length) { if (link) link.remove(); return; }
    const href = fontsUrl(names);
    if (link && link.href === href) return;
    if (!link) { link = document.createElement('link'); link.id = id; link.rel = 'stylesheet'; document.head.appendChild(link); }
    link.href = href;
  }

  function apply() {
    const pref = read();
    let style = document.getElementById('szf-style');
    if (isDefault(pref)) {
      if (style) style.remove();
      loadCss('szf-link', []);
      return;
    }
    if (!style) { style = document.createElement('style'); style.id = 'szf-style'; document.head.appendChild(style); }
    // the pages named here are the Study Zone of either portal
    style.textContent = `:root{--sz-font:${stackOf(pref)}}html .qz-page,html .qz-font{font-family:var(--sz-font)}`;
    const bn = pref.bn === undefined ? BN[0] : find(BN, pref.bn), en = pref.en === undefined ? EN[0] : find(EN, pref.en);
    loadCss('szf-link', [bn && bn[2], en && en[2]]);
  }

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function ui() {
    if (document.getElementById('szf-ui')) return;
    const style = document.createElement('style');
    style.id = 'szf-ui';
    style.textContent = `
.szf-btn{display:inline-flex;align-items:center;justify-content:center;min-width:36px;min-height:36px;padding:0 10px;border-radius:12px;border:1.5px solid rgba(255,255,255,.55);background:rgba(255,255,255,.18);color:#fff;font:800 14px/1 system-ui,sans-serif;cursor:pointer}
.szf-back{position:fixed;inset:0;z-index:100000;display:flex;align-items:flex-end;justify-content:center;background:rgba(15,23,42,.6);font-family:system-ui,sans-serif}
@media(min-width:640px){.szf-back{align-items:center}}
.szf-box{background:#fff;color:#0f172a;width:100%;max-width:520px;max-height:92dvh;border-radius:24px 24px 0 0;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 30px 60px -20px rgba(0,0,0,.5)}
@media(min-width:640px){.szf-box{border-radius:24px}}
.szf-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid #e2e8f0}
.szf-head h3{margin:0;font-size:15px;font-weight:800}
.szf-x{width:38px;height:38px;border:0;border-radius:12px;background:transparent;font-size:18px;color:#64748b;cursor:pointer}
.szf-sample{margin:12px 16px 4px;padding:12px 14px;border-radius:16px;background:#f1f5f9;font-size:17px;line-height:1.5;font-weight:600}
.szf-body{overflow-y:auto;padding:4px 16px 12px;flex:1}
.szf-h{margin:14px 0 6px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#64748b}
.szf-opt{display:flex;align-items:center;gap:10px;width:100%;min-height:52px;margin:0 0 6px;padding:8px 12px;border-radius:14px;border:2px solid #e2e8f0;background:#fff;text-align:left;cursor:pointer;color:#0f172a}
.szf-opt[aria-pressed="true"]{border-color:#4f46e5;background:#eef2ff}
.szf-opt b{display:block;font-size:16px;font-weight:700}
.szf-opt small{display:block;font-size:11px;color:#64748b;font-family:system-ui,sans-serif;font-weight:600}
.szf-tick{margin-left:auto;color:#4f46e5;font-weight:900;font-size:18px;visibility:hidden}
.szf-opt[aria-pressed="true"] .szf-tick{visibility:visible}
.szf-foot{display:flex;gap:8px;justify-content:space-between;padding:12px 16px calc(12px + env(safe-area-inset-bottom));border-top:1px solid #e2e8f0}
.szf-foot button{min-height:44px;padding:0 18px;border-radius:14px;border:0;font:800 14px system-ui,sans-serif;cursor:pointer}
.szf-reset{background:#f1f5f9;color:#475569}
.szf-done{background:#4f46e5;color:#fff}`;
    document.head.appendChild(style);
  }

  function open() {
    ui();
    document.getElementById('szf-back')?.remove();
    const pref = read();
    const cur = { bn: pref.bn === undefined ? 'Baloo Da 2' : pref.bn, en: pref.en === undefined ? '' : pref.en };
    // show every choice in its own look (the browser fetches a font only when it is drawn)
    loadCss('szf-all', [...BN, ...EN].map(f => f[2]));
    const back = document.createElement('div');
    back.id = 'szf-back';
    back.className = 'szf-back';
    const sample = () => `<div class="szf-sample" style="font-family:${stackOf(cur)}">The quick brown fox jumps over 12 lazy dogs.<br>দ্রুত বাদামি শিয়াল ১২টি অলস কুকুরের উপর দিয়ে লাফ দেয়।</div>`;
    // the option's own sample text, in its own font
    const row = (kind, f) => {
      const stack = kind === 'bn'
        ? (f[0] ? `${family(f)}, system-ui, sans-serif` : 'system-ui, sans-serif')
        : (f[0] === '__device' ? 'system-ui, Arial, sans-serif' : f[0] ? `${family(f)}, system-ui, sans-serif` : 'system-ui, sans-serif');
      const text = kind === 'bn' ? 'আমার সোনার বাংলা ১২৩' : 'Quick brown fox 123';
      return `<button type="button" class="szf-opt" data-kind="${kind}" data-name="${esc(f[0])}" aria-pressed="${cur[kind] === f[0]}">
        <span><b style="font-family:${stack}">${text}</b><small>${esc(f[1])} · ${esc(f[3])}</small></span><span class="szf-tick" aria-hidden="true">✓</span></button>`;
    };
    back.innerHTML = `
      <div class="szf-box" role="dialog" aria-modal="true" aria-label="Choose fonts">
        <div class="szf-head"><h3>Fonts for the Study Zone</h3><button type="button" class="szf-x" data-close aria-label="Close">✕</button></div>
        <div data-sample></div>
        <div class="szf-body">
          <p class="szf-h">Bangla font</p>${BN.map(f => row('bn', f)).join('')}
          <p class="szf-h">English font</p>${EN.map(f => row('en', f)).join('')}
        </div>
        <div class="szf-foot"><button type="button" class="szf-reset" data-reset>Back to usual</button><button type="button" class="szf-done" data-close>Done</button></div>
      </div>`;
    const paint = () => {
      back.querySelector('[data-sample]').innerHTML = sample();
      back.querySelectorAll('.szf-opt').forEach(b => b.setAttribute('aria-pressed', String(cur[b.dataset.kind] === b.dataset.name)));
    };
    const save = () => {
      try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch (_) { /* private mode: lasts until the page closes */ }
      apply();
      paint();
    };
    back.addEventListener('click', e => {
      if (e.target === back || e.target.closest('[data-close]')) { back.remove(); loadCss('szf-all', []); return; }
      const b = e.target.closest('.szf-opt');
      if (b) { cur[b.dataset.kind] = b.dataset.name; save(); return; }
      if (e.target.closest('[data-reset]')) {
        try { localStorage.removeItem(KEY); } catch (_) { /* ignore */ }
        cur.bn = 'Baloo Da 2'; cur.en = '';
        apply(); paint();
      }
    });
    document.body.appendChild(back);
    paint();
    back.querySelector('.szf-opt[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  document.addEventListener('click', e => {
    if (e.target.closest && e.target.closest('[data-szfont]')) { e.preventDefault(); open(); }
  });
  window.SZFont = { open, apply, button: (cls) => { ui(); return `<button type="button" class="szf-btn ${cls || ''}" data-szfont aria-label="Choose fonts" title="Fonts">Aa</button>`; } };
  apply();
})();
