// The XP number in the top corner, with a green +N or red −N when it changes.
// Keep this file identical in ccpc-teachers and ccpc-students.
//
// CCPCXpCounter.start({ who, load, details, slot, className })
//   who()      the signed-in id, or '' when nobody is signed in
//   load()     promise of that person's XP total (send its request with xpQuiet: true)
//   details()  promise of the list shown when the badge is tapped:
//              { total, line, progress, rows: [{ label, hint, xp, cap, earned }], note,
//                actions: [{ label, run }] }
//   slot       CSS selector to sit inside (or a function returning one, so phones and
//              computers can differ); without it the badge is fixed on the screen
(function () {
  'use strict';
  if (window.CCPCXpCounter) return;

  const EVERY = 60000, SOON = 1200, GAP = 4000;
  let cfg = null, el = null, owner = '', total = null, busy = false, again = false, lastAsk = 0, soonTimer = 0, frame = 0;

  const fmt = n => Math.round(n).toLocaleString('en-US');
  const store = id => `ccpcXpSeen:${id}`;
  const read = id => { try { const v = localStorage.getItem(store(id)); return v === null ? null : Number(v); } catch (_) { return null; } };
  const keep = (id, n) => { try { localStorage.setItem(store(id), String(n)); } catch (_) { /* private mode */ } };

  const CSS = `
    .xpc{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 10px 0 7px;border:0;border-radius:99px;cursor:pointer;
      font:800 12px/1 inherit;font-family:inherit;color:#fff;white-space:nowrap;font-variant-numeric:tabular-nums;
      background:linear-gradient(110deg,#f59e0b,#ec4899 45%,#7c3aed 75%,#f59e0b);background-size:260% 100%;
      box-shadow:0 3px 12px rgba(124,58,237,.38);text-shadow:0 1px 2px rgba(0,0,0,.28);animation:xpc-flow 7s linear infinite}
    .xpc[hidden]{display:none}
    .xpc:focus-visible{outline:3px solid #2563eb;outline-offset:2px}
    .xpc i{font-style:normal;font-size:13px}
    .xpc small{font-size:9px;font-weight:800;opacity:.9}
    .xpc.up{animation:xpc-flow 7s linear infinite,xpc-pop .6s ease;box-shadow:0 0 0 3px rgba(34,197,94,.55),0 3px 14px rgba(34,197,94,.5)}
    .xpc.down{animation:xpc-flow 7s linear infinite,xpc-shake .6s ease;box-shadow:0 0 0 3px rgba(239,68,68,.55),0 3px 14px rgba(239,68,68,.5)}
    .xpc-fixed{position:fixed;z-index:1045;top:20px;right:150px}
    @media (max-width:991px){.xpc-fixed{top:78px;right:12px}}
    .xpc-float{position:fixed;z-index:100000;pointer-events:none;padding:6px 12px;border-radius:99px;color:#fff;
      font:900 14px/1 system-ui,sans-serif;white-space:nowrap;box-shadow:0 6px 18px rgba(0,0,0,.25);animation:xpc-float 2.6s ease-out forwards}
    .xpc-float.up{background:#15803d}
    .xpc-float.down{background:#dc2626}
    @keyframes xpc-flow{to{background-position:-260% 0}}
    @keyframes xpc-pop{35%{transform:scale(1.22)}}
    @keyframes xpc-shake{20%,60%{transform:translateX(-4px)}40%,80%{transform:translateX(4px)}}
    @keyframes xpc-float{0%{opacity:0;transform:translateY(-8px) scale(.7)}14%{opacity:1;transform:translateY(4px) scale(1.12)}
      26%{transform:translateY(6px) scale(1)}78%{opacity:1}100%{opacity:0;transform:translateY(38px)}}
    .xpc-back{position:fixed;inset:0;z-index:99990;background:rgba(15,23,42,.55);display:flex;justify-content:flex-end;align-items:flex-start;padding:12px}
    .xpc-sheet{width:100%;max-width:430px;max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);display:flex;flex-direction:column;
      background:#fff;color:#1e293b;border-radius:22px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.35);font-family:inherit;text-align:left;animation:xpc-in .22s ease-out}
    .xpc-head{position:relative;padding:16px 56px 14px 16px;color:#fff;background:linear-gradient(135deg,#24124a,#6a3fd8)}
    .xpc-head h2{margin:0;font:900 16px/1.3 inherit;font-family:inherit;color:#fff;letter-spacing:0}
    .xpc-head b{display:block;font-size:28px;font-weight:900;font-variant-numeric:tabular-nums}
    .xpc-head p{margin:2px 0 0;font-size:12px;font-weight:700;opacity:.9}
    .xpc-bar{height:8px;margin-top:8px;border-radius:99px;background:rgba(255,255,255,.22);overflow:hidden}
    .xpc-bar span{display:block;height:100%;background:linear-gradient(90deg,#facc15,#4ade80)}
    .xpc-close{position:absolute;top:10px;right:10px;width:40px;height:40px;border:0;border-radius:12px;background:rgba(255,255,255,.18);color:#fff;font-size:22px;cursor:pointer}
    .xpc-body{overflow-y:auto;padding:4px 14px 10px;overscroll-behavior:contain}
    .xpc-body ul{list-style:none;margin:0;padding:0}
    .xpc-body li{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid #eef2f7}
    .xpc-what{flex:1;min-width:0}
    .xpc-what b{display:block;font-size:13px;font-weight:800;line-height:1.35}
    .xpc-what small{display:block;font-size:11.5px;font-weight:600;color:#64748b;line-height:1.4}
    .xpc-what em{display:block;font-style:normal;font-size:11px;font-weight:800;color:#4338ca}
    .xpc-worth{flex:none;min-width:52px;text-align:center;padding:5px 8px;border-radius:10px;font-size:13px;font-weight:900;background:#dcfce7;color:#166534}
    .xpc-worth.minus{background:#fee2e2;color:#b91c1c}
    .xpc-note{margin:10px 0 0;font-size:11.5px;font-weight:700;color:#64748b}
    .xpc-foot{display:flex;gap:8px;padding:10px 14px 14px;border-top:1px solid #eef2f7}
    .xpc-foot button{flex:1;min-height:44px;border:0;border-radius:14px;background:#4338ca;color:#fff;font:800 13px inherit;font-family:inherit;cursor:pointer}
    .xpc-wait{padding:30px 0;text-align:center;font-size:13px;font-weight:700;color:#64748b}
    @media (max-width:640px){.xpc-back{align-items:flex-end;padding:0}.xpc-sheet{max-width:none;max-height:88vh;max-height:88dvh;border-radius:22px 22px 0 0}}
    @keyframes xpc-in{from{opacity:0;transform:translateY(14px)}}
    @media (prefers-reduced-motion:reduce){.xpc-sheet{animation:none}.xpc,.xpc.up,.xpc.down{animation:none}.xpc-float{animation:xpc-fade 2.6s linear forwards}
      @keyframes xpc-fade{0%,80%{opacity:1}100%{opacity:0}}}`;

  function node() {
    const slot = cfg.slot ? document.querySelector(typeof cfg.slot === 'function' ? cfg.slot() : cfg.slot) : document.body;
    if (!slot) return null;
    if (el && el.isConnected && el.parentNode === slot) return el;
    if (el) el.remove();
    el = document.createElement('button');
    el.type = 'button';
    el.className = `xpc${cfg.slot ? '' : ' xpc-fixed'}${cfg.className ? ` ${cfg.className}` : ''}`;
    el.hidden = true;
    el.innerHTML = '<i aria-hidden="true">⚡</i><span data-n></span><small>XP</small>';
    el.setAttribute('aria-haspopup', 'dialog');
    el.addEventListener('click', openList);
    slot.insertBefore(el, slot.firstChild);
    return el;
  }

  function paint(n) {
    const button = node();
    if (!button) return;
    button.hidden = false;
    button.querySelector('[data-n]').textContent = fmt(n);
    button.setAttribute('aria-label', `${fmt(n)} XP. See how to earn more`);
    button.title = 'How to earn XP';
  }

  function count(from, to) {
    cancelAnimationFrame(frame);
    const started = performance.now();
    const step = now => {
      const part = Math.min(1, (now - started) / 800);
      paint(from + (to - from) * part);
      if (part < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // A hidden tab runs no frames: still end on the right number.
    setTimeout(() => { if (total === to) paint(to); }, 900);
  }

  function celebrate(delta) {
    const button = node();
    if (!button) return;
    const way = delta > 0 ? 'up' : 'down';
    button.classList.remove('up', 'down');
    void button.offsetWidth;   // restart the animation
    button.classList.add(way);
    setTimeout(() => button.classList.remove(way), 1600);

    const chip = document.createElement('div');
    chip.className = `xpc-float ${way}`;
    chip.setAttribute('role', 'status');
    chip.textContent = `${delta > 0 ? '+' : '−'}${fmt(Math.abs(delta))} XP`;
    const box = button.getBoundingClientRect();
    const seen = box.width && box.bottom > 0;
    const stacked = document.querySelectorAll('.xpc-float').length;
    chip.style.top = `${(seen ? box.bottom + 4 : 56) + stacked * 34}px`;
    chip.style.right = `${Math.max(8, seen ? window.innerWidth - box.right : 12)}px`;
    document.body.appendChild(chip);
    setTimeout(() => chip.remove(), 2700);
  }

  function apply(next) {
    // First look since the page opened: compare with what this person saw last time.
    const before = total === null ? read(owner) : total;
    total = next;
    keep(owner, next);
    if (before === null || Math.round(before) === Math.round(next)) { paint(next); return; }
    paint(before);
    count(before, next);
    celebrate(Math.round(next) - Math.round(before));
    window.dispatchEvent(new CustomEvent('ccpc:xp', { detail: { total: next, delta: next - before } }));
  }

  // ── How to build XP ──────────────────────────────────────────────────────

  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const signed = n => `${n < 0 ? '−' : '+'}${fmt(Math.abs(n))}`;
  let back = null;

  function closeList() {
    if (!back) return;
    back.remove();
    back = null;
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('popstate', closeList);
    if (el && !el.hidden) el.focus();
  }
  function onKey(e) { if (e.key === 'Escape') closeList(); }

  function listHtml(data) {
    return `
      <ul>${data.rows.map(r => `
        <li>
          <span class="xpc-what"><b>${esc(r.label)}</b>${r.hint ? `<small>${esc(r.hint)}</small>` : ''}
            <em>${r.earned ? `You have ${fmt(r.earned)} from this` : 'Not earned yet'}${r.cap === null || r.cap === undefined ? '' : ` · up to ${fmt(r.cap)} a day`}</em></span>
          <span class="xpc-worth ${r.xp < 0 ? 'minus' : ''}">${signed(r.xp)}</span>
        </li>`).join('')}</ul>
      ${data.note ? `<p class="xpc-note">${esc(data.note)}</p>` : ''}`;
  }

  async function openList() {
    if (back || !cfg.details) return;
    back = document.createElement('div');
    back.className = 'xpc-back';
    back.innerHTML = `
      <div class="xpc-sheet" role="dialog" aria-modal="true" aria-labelledby="xpc-title">
        <div class="xpc-head"><h2 id="xpc-title">How to build your XP</h2><b data-sum>${fmt(total || 0)} XP</b><div data-sub></div>
          <button type="button" class="xpc-close" aria-label="Close">×</button></div>
        <div class="xpc-body"><div class="xpc-wait">Loading…</div></div>
      </div>`;
    const mine = back;
    mine.addEventListener('click', e => { if (e.target === mine || e.target.closest('.xpc-close')) closeList(); });
    document.addEventListener('keydown', onKey);
    window.addEventListener('popstate', closeList);
    document.body.appendChild(mine);
    mine.querySelector('.xpc-close').focus();
    try {
      const data = await cfg.details();
      if (back !== mine) return;
      mine.querySelector('[data-sum]').textContent = `${fmt(data.total)} XP`;
      mine.querySelector('[data-sub]').innerHTML = `${data.line ? `<p>${esc(data.line)}</p>` : ''}${data.progress === undefined ? '' : `<div class="xpc-bar"><span style="width:${Number(data.progress) || 0}%"></span></div>`}`;
      mine.querySelector('.xpc-body').innerHTML = listHtml(data);
      if ((data.actions || []).length) {
        const foot = document.createElement('div');
        foot.className = 'xpc-foot';
        data.actions.forEach(a => {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = a.label;
          button.addEventListener('click', () => { closeList(); a.run(); });
          foot.appendChild(button);
        });
        mine.querySelector('.xpc-sheet').appendChild(foot);
      }
    } catch (err) {
      if (back === mine) mine.querySelector('.xpc-body').innerHTML = `<div class="xpc-wait">${esc((err && err.message) || 'Could not load. Please try again.')}</div>`;
    }
  }

  function forget() {
    owner = '';
    total = null;
    closeList();
    if (el) el.hidden = true;
  }

  async function refresh() {
    if (!cfg) return;
    const id = cfg.who() || '';
    if (!id) { forget(); return; }
    if (id !== owner) { forget(); owner = id; }
    if (busy) { again = true; return; }
    busy = true;
    lastAsk = Date.now();
    try {
      const value = Number(await cfg.load());
      if (Number.isFinite(value) && owner === id && (cfg.who() || '') === id) apply(value);
    } catch (_) {
      // Keep the last number; the next look will try again.
    } finally {
      busy = false;
      if (again) { again = false; soon(); }
    }
  }

  // Something was just saved: look again shortly, at most once every few seconds.
  function soon() {
    if (soonTimer) return;
    soonTimer = setTimeout(() => { soonTimer = 0; refresh(); }, Math.max(SOON, lastAsk + GAP - Date.now()));
  }

  const send = window.fetch;
  window.fetch = function (input, init) {
    const out = send.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : String((input && input.url) || input);
      const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      if (method === 'POST' && /^(\/api\/|https?:\/\/[^/]+\/api\/)/.test(url) && !(init && init.xpQuiet)) out.then(soon, () => {});
    } catch (_) { /* never get in the way of the request */ }
    return out;
  };

  window.CCPCXpCounter = {
    start(options) {
      cfg = options;
      if (!document.getElementById('xpc-style')) {
        const style = document.createElement('style');
        style.id = 'xpc-style';
        style.textContent = CSS;
        document.head.appendChild(style);
      }
      // Signing in or out is noticed within two seconds.
      setInterval(() => { const id = cfg.who() || ''; if (id !== owner) refresh(); }, 2000);
      setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, EVERY);
      // Turning the phone or resizing can change which slot applies.
      if (typeof cfg.slot === 'function') window.addEventListener('resize', () => { if (total !== null) paint(total); });
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(); });
      refresh();
    },
    refresh,
    soon,
    openList,
  };
})();
