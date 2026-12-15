// The crown, XP and rank in the top corner, with a green +N or red −N when XP
// changes, a panel of badges / ranks / ways to earn / history, and a celebration
// when a new star is won. Keep this file identical in ccpc-teachers and ccpc-students.
//
// CCPCXpCounter.start({ who, load, status, details, history, busy, slot, className })
//   who()      the signed-in id, or '' when nobody is signed in
//   load(visit) promise of that person's XP total (send its request with xpQuiet: true).
//              `visit` is true when the portal was just opened or returned to.
//   status()   promise of { tracks: [{ key, title, unit, value, goals:[3..5], names:[3..5] }],
//                           rank: { place, of, among } | null,
//                           top: [{ place, name, about, class, section, xp, me }] }
//   details()  promise of { rows: [{ label, hint, xp, cap, earned }], note,
//                           actions: [{ label, run }] }
//   history()  promise of [{ day: 'YYYY-MM-DD', kind, label, title, xp, times }]
//   busy()     true while a celebration would be in the way (a quiz is on screen)
//   slot       CSS selector to sit inside, or a function returning one (so phones and
//              computers can differ). Without one the badge is fixed on the screen.
(function () {
  'use strict';
  if (window.CCPCXpCounter) return;

  const EVERY = 60000, STATUS_EVERY = 300000, SOON = 1200, GAP = 4000;
  let cfg = null, el = null, owner = '', total = null, busy = false, again = false, lastAsk = 0, soonTimer = 0, frame = 0;
  let info = null, infoAt = 0, infoBusy = false, infoAgain = false, waiting = null;
  let visit = true;   // the next look counts as a visit

  // The crown grows with the number of stars won. The school sets its crowns in
  // Study Zone Settings; these are used until the server has sent them.
  const NO_CROWN = { from: 0, name: 'No crown yet', color: '#94a3b8' };
  const CROWNS = [
    { from: 1, name: 'Bronze Crown', color: '#d97b34' },
    { from: 4, name: 'Silver Crown', color: '#cbd5e1' },
    { from: 7, name: 'Gold Crown', color: '#facc15' },
    { from: 10, name: 'Crystal Crown', color: '#22d3ee' },
    { from: 13, name: 'Champion Crown', color: '#fb3b64' },
    { from: 16, name: 'Legend Crown', color: '#c084fc' },
  ];
  const ICONS = { xp: '⚡', content: '📚', quizzes: '🎯', questions: '❓', students: '👥', minutes: '⏱️' };

  const iconOf = t => (t.icon ? esc(t.icon) : ICONS[t.key] || '🏅');
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const signed = n => `${n < 0 ? '−' : '+'}${fmt(Math.abs(n))}`;
  const starsOf = t => t.goals.filter(g => t.value >= g).length;
  const starCount = tracks => tracks.reduce((s, t) => s + starsOf(t), 0);
  const crownList = () => (info && info.crowns && info.crowns.length ? info.crowns : CROWNS);
  const crownFor = n => crownList().reduce((best, c) => (n >= c.from ? c : best), NO_CROWN);
  const colour = c => (/^#[0-9a-f]{6}$/i.test(c) ? c : NO_CROWN.color);
  const stars = (n, max = 3) => `<span class="xpb-stars" role="img" aria-label="${n} of ${max} stars">${Array.from({ length: max }, (_, i) => i + 1).map(i => `<i class="${i <= n ? 'on' : ''}">★</i>`).join('')}</span>`;
  const starTotal = tracks => tracks.reduce((s, t) => s + t.goals.length, 0);
  const crownSvg = (color, size) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false" style="flex:none">
    <path d="M2.6 7.2 7.4 11 12 3.6 16.6 11l4.8-3.8-1.9 11.4h-15z" fill="${colour(color)}" stroke="rgba(15,23,42,.55)" stroke-width="1.1" stroke-linejoin="round"/>
    <rect x="4.5" y="19.6" width="15" height="2.4" rx="1" fill="${colour(color)}" stroke="rgba(15,23,42,.55)" stroke-width=".9"/></svg>`;

  const read = key => { try { return localStorage.getItem(key); } catch (_) { return null; } };
  const keep = (key, v) => { try { localStorage.setItem(key, v); } catch (_) { /* private mode */ } };

  const CSS = `
    .xpc{display:inline-flex;align-items:stretch;min-height:26px;flex:none;border-radius:99px;white-space:nowrap;font-family:inherit;color:#fff;
      font-variant-numeric:tabular-nums;background:linear-gradient(110deg,#f59e0b,#ec4899 45%,#7c3aed 75%,#f59e0b);background-size:260% 100%;
      box-shadow:0 2px 8px rgba(124,58,237,.34);animation:xpc-flow 7s linear infinite}
    .xpc[hidden]{display:none}
    .xpc button{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:2px;margin:0;border:0;background:transparent;color:#fff;cursor:pointer;
      font-size:11px;font-weight:800;line-height:1;font-family:inherit;text-shadow:0 1px 2px rgba(0,0,0,.3);padding:0 6px;
      width:auto!important;min-width:26px!important;min-height:26px!important;height:26px;border-radius:0}
    /* a taller area to tap than the pill looks */
    .xpc button::after{content:'';position:absolute;left:0;right:0;top:-8px;bottom:-8px}
    .xpc button:first-child{border-radius:99px 0 0 99px;padding-left:8px}
    .xpc button:last-child{border-radius:0 99px 99px 0;padding-right:8px}
    .xpc button+button{border-left:1px solid rgba(255,255,255,.35)}
    .xpc button:hover{background:rgba(255,255,255,.14)}
    .xpc button:focus-visible{outline:3px solid #2563eb;outline-offset:1px}
    .xpc small{font-size:8px;font-weight:800;opacity:.9}
    .xpc b{font-weight:900}
    .xpc i{font-style:normal}
    .xpc svg{filter:drop-shadow(0 1px 2px rgba(0,0,0,.45))}
    .xpc.up{animation:xpc-flow 7s linear infinite,xpc-pop .6s ease;box-shadow:0 0 0 2px rgba(34,197,94,.6),0 2px 10px rgba(34,197,94,.5)}
    .xpc.down{animation:xpc-flow 7s linear infinite,xpc-shake .6s ease;box-shadow:0 0 0 2px rgba(239,68,68,.6),0 2px 10px rgba(239,68,68,.5)}
    .xpc-fixed{position:fixed;z-index:1045;top:14px;right:16px}
    .xpc-float{position:fixed;z-index:100000;pointer-events:none;padding:6px 12px;border-radius:99px;color:#fff;
      font:900 12px/1 system-ui,sans-serif;white-space:nowrap;box-shadow:0 6px 18px rgba(0,0,0,.25);animation:xpc-float 2.6s ease-out forwards}
    .xpc-float.up{background:#15803d}
    .xpc-float.down{background:#dc2626}
    .xpc-back{position:fixed;inset:0;z-index:99990;background:rgba(15,23,42,.55);display:flex;justify-content:flex-end;align-items:flex-start;padding:12px}
    .xpc-sheet{width:100%;max-width:440px;height:min(700px,calc(100dvh - 24px));display:flex;flex-direction:column;
      background:#fff;color:#1e293b;border-radius:22px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.35);font-family:inherit;text-align:left;animation:xpc-in .22s ease-out}
    .xpc-head{position:relative;padding:14px 56px 12px 14px;color:#fff;background:linear-gradient(135deg,#24124a,#6a3fd8)}
    .xpc-head [data-head]{display:flex;gap:12px;align-items:center;min-width:0}
    .xpc-head h2{margin:0;font-size:17px;font-weight:900;line-height:1.25;font-family:inherit;color:#fff;letter-spacing:0}
    .xpc-head p{margin:2px 0 0;font-size:12px;font-weight:700;opacity:.92}
    .xpc-sheet .xpc-close{position:absolute;top:10px;right:10px;width:40px;height:40px;min-width:40px;border:0;border-radius:12px;background:rgba(255,255,255,.18);color:#fff;font-size:22px;cursor:pointer}
    .xpc-tabs{display:flex;gap:6px;padding:8px 10px 0}
    .xpc-tabs button{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-height:46px;min-width:0;padding:4px 2px;border:0;border-radius:12px;background:#f1f5f9;color:#475569;font-size:11.5px;font-weight:800;line-height:1.2;font-family:inherit;cursor:pointer}
    .xpc-tabs button[aria-selected="true"]{background:#4338ca;color:#fff}
    .xpc-body{flex:1;min-height:0;overflow-y:auto;padding:8px 12px 12px;overscroll-behavior:contain}
    .xpc-body ul{list-style:none;margin:0;padding:0}
    .xpc-rules li{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid #eef2f7}
    .xpc-what{flex:1;min-width:0}
    .xpc-past .xpc-what b,.xpc-past .xpc-what small{overflow-wrap:anywhere}
    .xpc-more summary{cursor:pointer;padding:8px 0 4px;font-size:12px;font-weight:800;color:#4338ca}
    .xpc-more ol{list-style:none;margin:4px 0 0;padding:0}
    .xpc-more ol li{display:flex;gap:8px;align-items:flex-start;justify-content:space-between;padding:6px 0;border:0;border-top:1px dashed #e2e8f0;border-radius:0;margin:0;background:none;font-size:12px;font-weight:600;color:#334155}
    .xpc-more ol li span{min-width:0;overflow-wrap:anywhere}
    .xpc-more ol li small{display:block;color:#94a3b8;font-size:10px}
    .xpc-more ol li b{flex:none;font-size:12px}
    .xpc-av{position:relative;flex:none;width:34px;height:34px;overflow:hidden;border-radius:50%;background:#e0e7ff;color:#4338ca;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:900}
    .xpc-av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
    .xpc-what b{display:block;font-size:13px;font-weight:800;line-height:1.35;overflow-wrap:anywhere}
    .xpc-what small{display:block;font-size:11.5px;font-weight:600;color:#64748b;line-height:1.4}
    .xpc-what em{display:block;font-style:normal;font-size:11px;font-weight:800;color:#4338ca}
    .xpc-worth{flex:none;min-width:52px;text-align:center;padding:5px 8px;border-radius:10px;font-size:13px;font-weight:900;background:#dcfce7;color:#166534}
    .xpc-worth.minus{background:#fee2e2;color:#b91c1c}
    .xpc-past li{align-items:center}
    .xpc-day{margin:12px 0 0;font-size:10.5px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#64748b}
    .xpc-note{margin:6px 0 8px;font-size:12px;font-weight:700;color:#64748b}
    .xpc-ranks li{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:12px;border:2px solid transparent;border-bottom-color:#eef2f7}
    .xpc-ranks li.me{background:#eef2ff;border-color:#6366f1}
    .xpc-place{flex:none;width:30px;text-align:center;font-size:14px;font-weight:900;color:#475569}
    .xpc-foot{display:flex;gap:8px;padding:10px 12px 14px;border-top:1px solid #eef2f7}
    .xpc-foot:empty{display:none}
    .xpc-foot button{flex:1;min-height:44px;border:0;border-radius:14px;background:#4338ca;color:#fff;font-size:13px;font-weight:800;font-family:inherit;cursor:pointer}
    .xpc-guide{margin:12px 0 4px;border:1px solid #e2e8f0;border-radius:16px;background:#f8fafc;overflow:hidden}
    .xpc-guide summary{cursor:pointer;padding:12px 14px;font-size:13px;font-weight:900;color:#4338ca;list-style:none}
    .xpc-guide summary::-webkit-details-marker{display:none}
    .xpc-guide[open] summary{border-bottom:1px solid #e2e8f0}
    .xpc-guide p{margin:0;padding:8px 14px 0;font-size:12px;font-weight:700;color:#64748b}
    .xpc-shots{display:flex;gap:10px;overflow-x:auto;padding:10px 14px 14px;scroll-snap-type:x mandatory;overscroll-behavior-x:contain}
    .xpc-shots figure{flex:none;width:150px;margin:0;scroll-snap-align:start}
    .xpc-shots img{display:block;width:150px;height:325px;object-fit:cover;object-position:top;border-radius:14px;border:1px solid #cbd5e1;background:#24124a}
    .xpc-shots figcaption{margin-top:6px;font-size:11.5px;font-weight:700;line-height:1.35;color:#334155}
    .xpc-shots figcaption b{display:block;font-size:12px;font-weight:900;color:#1e293b}
    .xpc-prize .xpc-gxwon{margin:2px 0 8px;font-weight:900;color:#a5f3fc}
    .xpc-gx{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0 2px;padding:10px 12px;border-radius:14px;background:#ecfeff;border:1px solid #a5f3fc}
    .xpc-gx span{font-size:13px;font-weight:800;color:#0e7490}
    .xpc-gx span b{font-size:20px;font-variant-numeric:tabular-nums}
    .xpc-gx small{font-size:11px;font-weight:700;color:#155e75;text-align:right}
    .xpc-wait{padding:30px 0;text-align:center;font-size:13px;font-weight:700;color:#64748b}

    .xpb-grid{display:flex;flex-direction:column;gap:8px}
    [data-awards]{margin-bottom:10px}
    .xpb{display:flex;gap:10px;align-items:center;padding:10px;border-radius:16px;border:2px solid #e2e8f0;background:#fff;color:#1e293b;text-align:left}
    .xpb-medal{flex:none;width:52px;height:52px;border-radius:16px;display:flex;align-items:center;justify-content:center;font-size:24px;
      background:linear-gradient(160deg,#e2e8f0,#cbd5e1);box-shadow:inset 0 -4px 0 rgba(15,23,42,.14);filter:grayscale(1)}
    .xpb.s1{border-color:#fdba74}.xpb.s2{border-color:#94a3b8}.xpb.s3{border-color:#f59e0b;background:#fffbeb}
    .xpb.s4{border-color:#38bdf8;background:#f0f9ff}.xpb.s5{border-color:#a855f7;background:#faf5ff}
    .xpb.s1 .xpb-medal{background:linear-gradient(160deg,#fdba74,#c2662a);filter:none}
    .xpb.s2 .xpb-medal{background:linear-gradient(160deg,#f8fafc,#94a3b8);filter:none}
    .xpb.s3 .xpb-medal{background:linear-gradient(160deg,#fde68a,#f59e0b);filter:none}
    .xpb.s4 .xpb-medal{background:linear-gradient(160deg,#bae6fd,#0ea5e9);filter:none}
    .xpb.s5 .xpb-medal{background:linear-gradient(160deg,#e9d5ff,#9333ea);filter:none}
    .xpb-main{display:block;flex:1;min-width:0}
    .xpb-top{display:flex;justify-content:space-between;gap:6px;align-items:center}
    .xpb-top b{font-size:13px;font-weight:900;overflow-wrap:anywhere}
    .xpb-name{display:block;font-size:11.5px;font-weight:800;color:#4338ca;overflow-wrap:anywhere}
    .xpb-bar{display:block;height:8px;margin:5px 0 3px;border-radius:99px;background:#e2e8f0;overflow:hidden}
    .xpb-bar span{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#22c55e,#a3e635)}
    .xpb-main small{display:block;font-size:11px;font-weight:700;color:#64748b;overflow-wrap:anywhere}
    .xpb-stars{white-space:nowrap;flex:none}
    .xpb-stars i{font-style:normal;font-size:16px;color:#cbd5e1}
    .xpb-stars i.on{color:#f59e0b;text-shadow:0 1px 0 #b45309}

    .xpc-party{position:fixed;inset:0;z-index:100001;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,10,40,.78)}
    .xpc-prize{width:100%;max-width:360px;max-height:100%;overflow-y:auto;text-align:center;color:#fff;border-radius:26px;padding:22px 18px 18px;
      background:radial-gradient(circle at 50% 0,#7c3aed,#24124a 70%);box-shadow:0 0 0 3px #facc15,0 24px 70px rgba(0,0,0,.5);font-family:inherit;animation:xpc-prize .45s cubic-bezier(.2,1.5,.4,1)}
    .xpc-prize h2{margin:6px 0 2px;font-size:22px;font-weight:900;line-height:1.2;font-family:inherit;color:#fde68a;letter-spacing:0}
    .xpc-prize p{margin:0 0 10px;font-size:13px;font-weight:700}
    .xpc-shine{display:inline-block;animation:xpc-bob 1.8s ease-in-out infinite}
    .xpc-prize ul{list-style:none;margin:0 0 12px;padding:0;display:flex;flex-direction:column;gap:6px}
    .xpc-prize li{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-radius:14px;background:rgba(255,255,255,.14);text-align:left}
    .xpc-prize li b{display:block;font-size:13px;font-weight:900}
    .xpc-prize li small{display:block;font-size:11px;font-weight:700;opacity:.85}
    .xpc-prize li .xpb-stars i{color:rgba(255,255,255,.3)}
    .xpc-prize li .xpb-stars i.on{color:#facc15}
    .xpc-prize button{width:100%;min-height:46px;border:0;border-radius:15px;background:#facc15;color:#422006;font-size:14px;font-weight:900;font-family:inherit;cursor:pointer}

    @media (max-width:991px){.xpc-fixed{top:20px;right:10px}}
    @media (max-width:640px){.xpc-back{align-items:flex-end;padding:0}.xpc-sheet{max-width:none;height:88vh;height:88dvh;border-radius:22px 22px 0 0}}
    @media (max-width:419px){.xpc button{padding:0 4px;min-width:24px!important}.xpc button:first-child{padding-left:6px}.xpc button:last-child{padding-right:7px}.xpc small,.xpc [data-rank] i,.xpc [data-open="earn"] i{display:none}.xpc [data-open="earn"] small{display:inline}}
    @keyframes xpc-flow{to{background-position:-260% 0}}
    @keyframes xpc-pop{35%{transform:scale(1.18)}}
    @keyframes xpc-shake{20%,60%{transform:translateX(-4px)}40%,80%{transform:translateX(4px)}}
    @keyframes xpc-float{0%{opacity:0;transform:translateY(-8px) scale(.7)}14%{opacity:1;transform:translateY(4px) scale(1.12)}
      26%{transform:translateY(6px) scale(1)}78%{opacity:1}100%{opacity:0;transform:translateY(38px)}}
    @keyframes xpc-in{from{opacity:0;transform:translateY(14px)}}
    @keyframes xpc-prize{from{opacity:0;transform:scale(.6)}}
    @keyframes xpc-bob{50%{transform:translateY(-6px) rotate(-4deg) scale(1.08)}}
    @keyframes xpc-fade{0%,80%{opacity:1}100%{opacity:0}}
    @media (prefers-reduced-motion:reduce){.xpc-sheet,.xpc-prize,.xpc-shine,.xpc,.xpc.up,.xpc.down{animation:none}.xpc-float{animation:xpc-fade 2.6s linear forwards}}`;

  function injectStyle() {
    if (document.getElementById('xpc-style')) return;
    const style = document.createElement('style');
    style.id = 'xpc-style';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  // ── The pill ─────────────────────────────────────────────────────────────

  function node() {
    const selector = typeof cfg.slot === 'function' ? cfg.slot() : cfg.slot;
    const slot = selector ? document.querySelector(selector) : document.body;
    if (!slot) return null;
    if (el && el.isConnected && el.parentNode === slot) return el;
    if (el) el.remove();
    el = document.createElement('div');
    el.className = `xpc${selector ? '' : ' xpc-fixed'}${cfg.className ? ` ${cfg.className}` : ''}`;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Your crown, XP and rank');
    el.hidden = true;
    el.innerHTML = `
      <button type="button" data-crown data-open="badges" aria-haspopup="dialog"></button>
      <button type="button" data-open="earn" aria-haspopup="dialog"><i aria-hidden="true">⚡</i><span data-n></span><small>XP</small></button>
      <button type="button" data-rank data-open="ranks" aria-haspopup="dialog"></button>`;
    el.addEventListener('click', e => { const b = e.target.closest('[data-open]'); if (b) openList(b.dataset.open); });
    slot.insertBefore(el, slot.firstChild);
    return el;
  }

  function paint(n) {
    const box = node();
    if (!box) return;
    box.hidden = false;
    box.querySelector('[data-n]').textContent = n >= 10000 ? `${(Math.floor(n / 100) / 10).toLocaleString('en-US')}k` : fmt(n);
    const xp = box.querySelector('[data-open="earn"]');
    xp.setAttribute('aria-label', `${fmt(n)} XP. See how to earn more`);
    xp.title = 'How to earn XP';

    const won = info ? starCount(info.tracks) : 0;
    const first = box.querySelector('[data-crown]');
    if (first.dataset.drawn !== String(won)) {
      const crown = crownFor(won);
      first.dataset.drawn = String(won);
      first.innerHTML = `${crownSvg(crown.color, 15)}${won ? `<b>${won}</b>` : ''}`;
      first.setAttribute('aria-label', `${crown.name}, ${won} stars. See your badges`);
      first.title = crown.name;
    }
    const rank = box.querySelector('[data-rank]');
    const place = info && info.rank ? `#${fmt(info.rank.place)}` : '';
    if (rank.dataset.drawn !== place) {
      rank.dataset.drawn = place;
      rank.innerHTML = place ? `<i aria-hidden="true">🏆</i><b>${place}</b>` : '<span aria-hidden="true">🏆</span>';
      rank.setAttribute('aria-label', place ? `Rank ${place}. See the leaderboard` : 'See the leaderboard');
      rank.title = 'Leaderboard';
    }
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

  function floatUp(delta) {
    const box = node();
    if (!box) return;
    const way = delta > 0 ? 'up' : 'down';
    box.classList.remove('up', 'down');
    void box.offsetWidth;   // restart the animation
    box.classList.add(way);
    setTimeout(() => box.classList.remove(way), 1600);

    const chip = document.createElement('div');
    chip.className = `xpc-float ${way}`;
    chip.setAttribute('role', 'status');
    chip.textContent = `${delta > 0 ? '+' : '−'}${fmt(Math.abs(delta))} XP`;
    const at = box.getBoundingClientRect();
    const seen = at.width && at.bottom > 0;
    const stacked = document.querySelectorAll('.xpc-float').length;
    chip.style.top = `${(seen ? at.bottom + 4 : 56) + stacked * 34}px`;
    chip.style.right = `${Math.max(8, seen ? window.innerWidth - at.right : 12)}px`;
    document.body.appendChild(chip);
    setTimeout(() => chip.remove(), 2700);
  }

  function apply(next) {
    // First look since the page opened: compare with what this person saw last time.
    const key = `ccpcXpSeen:${owner}`;
    const saved = read(key);
    const first = total === null;
    const before = first ? (saved === null ? null : Number(saved)) : total;
    total = next;
    keep(key, String(next));
    if (before === null || Math.round(before) === Math.round(next)) { paint(next); return; }
    paint(before);
    count(before, next);
    floatUp(Math.round(next) - Math.round(before));
    if (!first) loadStatus(true);   // new XP can mean a new star or a new rank
    window.dispatchEvent(new CustomEvent('ccpc:xp', { detail: { total: next, delta: next - before } }));
  }

  // ── Stars, crown and rank ────────────────────────────────────────────────

  async function loadStatus(now) {
    if (!cfg || !cfg.status || !owner) return;
    if (infoBusy) { infoAgain = infoAgain || !!now; return; }
    if (!now && Date.now() - infoAt < STATUS_EVERY) return;
    infoBusy = true;
    const id = owner;
    try {
      const data = await cfg.status();
      if (owner !== id || !data || !Array.isArray(data.tracks)) return;
      info = data;
      infoAt = Date.now();
      if (total !== null) paint(total);
      newStars(id);
      window.dispatchEvent(new CustomEvent('ccpc:badges', { detail: data }));
    } catch (_) {
      // Keep what is shown; the next look will try again.
    } finally {
      infoBusy = false;
      if (infoAgain) { infoAgain = false; setTimeout(() => loadStatus(true), GAP); }
    }
  }

  // Which stars are new since this person was last told on this device.
  function newStars(id) {
    const key = `ccpcStars:${id}`;
    let seen = null;
    try { seen = JSON.parse(read(key)); } catch (_) { /* damaged: start again */ }
    const won = info.tracks.map(t => ({ t, n: starsOf(t) }));
    const fresh = won.filter(w => w.n > ((seen && seen[w.t.key]) || 0)).map(w => ({ ...w, from: (seen && seen[w.t.key]) || 0 }));
    const awards = info.awards || [];
    const awardKey = `ccpcAwards:${id}`;
    let told = [];
    try { told = JSON.parse(read(awardKey)) || []; } catch (_) { /* start again */ }
    const gifts = awards.filter(a => !told.includes(a.id));
    const now = JSON.stringify(Object.fromEntries(won.map(w => [w.t.key, w.n])));
    const giftsNow = JSON.stringify(awards.map(a => a.id));
    if (!fresh.length && !gifts.length) { waiting = null; keep(key, now); keep(awardKey, giftsNow); return; }
    const before = seen ? won.reduce((s, w) => s + (seen[w.t.key] || 0), 0) : 0;
    const queued = !!waiting;
    waiting = { id, key, now, awardKey, giftsNow, gifts, fresh, welcome: !seen, before, after: starCount(info.tracks) };
    if (!queued) celebrate();
  }

  function celebrate() {
    if (!waiting) return;
    if (waiting.id !== owner) { waiting = null; return; }
    if (document.querySelector('.xpc-party') || document.visibilityState !== 'visible' || (cfg.busy && cfg.busy())) { setTimeout(celebrate, 3000); return; }
    const { key, now, awardKey, giftsNow, gifts, fresh, welcome, before, after } = waiting;
    waiting = null;
    keep(key, now);   // told once, even if the page is closed straight away
    keep(awardKey, giftsNow);
    const crown = crownFor(after);
    const upgraded = crown.name !== crownFor(before).name;
    const onlyGift = !welcome && !fresh.length;
    // Gyanix paid for the stars just won (not for those already held when the badges first appeared)
    const pays = Array.isArray(info.gyanix_stars) ? info.gyanix_stars : [];
    const gx = welcome ? 0 : fresh.reduce((s, f) => s + pays.slice(f.from, f.n).reduce((a, b) => a + (Number(b) || 0), 0), 0);
    const party = document.createElement('div');
    party.className = 'xpc-party';
    party.innerHTML = `
      <div class="xpc-prize" role="dialog" aria-modal="true" aria-labelledby="xpc-prize-title">
        <span class="xpc-shine">${crownSvg(crown.color, 84)}</span>
        <h2 id="xpc-prize-title">${onlyGift ? 'You received an award!' : welcome ? 'Your badges are here!' : upgraded ? `${esc(crown.name)}!` : 'New badge!'}</h2>
        <p>${onlyGift ? 'Well done.' : welcome ? `You already hold ${after} star${after === 1 ? '' : 's'} · ${esc(crown.name)}`
    : upgraded ? 'Your crown has been upgraded.' : `${after} of ${starTotal(info.tracks)} stars · ${esc(crown.name)}`}</p>
        ${gx ? `<p class="xpc-gxwon">💠 +${fmt(gx)} Gyanix</p>` : ''}
        <ul>${gifts.map(a => `<li><span><b>${esc(a.icon)} ${esc(a.title)}</b><small>${esc(a.reason || 'Award')}</small></span></li>`).join('')}${fresh.map(({ t, n }) => `<li><span><b>${iconOf(t)} ${esc(t.names[n - 1])}</b><small>${esc(t.title)}</small></span>${stars(n, t.goals.length)}</li>`).join('')}</ul>
        <button type="button">Great!</button>
      </div>`;
    const onEsc = e => { if (e.key === 'Escape') close(); };
    function close() { party.remove(); document.removeEventListener('keydown', onEsc); }
    party.querySelector('button').addEventListener('click', close);
    document.addEventListener('keydown', onEsc);
    document.body.appendChild(party);
    party.querySelector('button').focus();
  }

  // Badges given by hand. `awards`: [{ title, icon, reason, by, at }]
  const awardsHtml = awards => (!awards || !awards.length ? '' : `<div class="xpb-grid" data-awards>${awards.map(a => `
    <div class="xpb s3" data-award="${esc(a.id)}">
      <span class="xpb-medal" aria-hidden="true">${esc(a.icon)}</span>
      <span class="xpb-main">
        <span class="xpb-top"><b>${esc(a.title)}</b></span>
        <span class="xpb-name">Award</span>
        ${a.reason ? `<small>${esc(a.reason)}</small>` : ''}
        <small>${esc(new Date(a.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))}${a.by ? ` · given by ${esc(a.by)}` : ''}</small>
      </span>
    </div>`).join('')}</div>`);

  function badgesHtml(tracks, awards) {
    injectStyle();
    return awardsHtml(awards) + `<div class="xpb-grid">${tracks.map(t => {
      const n = starsOf(t);
      const next = n < t.goals.length ? t.goals[n] : null;
      const part = next === null ? 100 : Math.max(0, Math.min(100, (t.value / next) * 100));
      return `<div class="xpb s${n}" data-track="${esc(t.key)}">
        <span class="xpb-medal" aria-hidden="true">${iconOf(t)}</span>
        <span class="xpb-main">
          <span class="xpb-top"><b>${esc(t.title)}</b>${stars(n, t.goals.length)}</span>
          <span class="xpb-name">${n ? esc(t.names[n - 1]) : 'No badge yet'}</span>
          <span class="xpb-bar"><span style="width:${part.toFixed(1)}%"></span></span>
          <small>${next === null ? `All ${t.goals.length} stars won · ${fmt(t.value)} ${esc(t.unit)}`
    : `${fmt(t.value)} / ${fmt(next)} ${esc(t.unit)} → ${'★'.repeat(n + 1)} ${esc(t.names[n])}`}</small>
        </span>
      </div>`;
    }).join('')}</div>`;
  }

  // ── The panel ────────────────────────────────────────────────────────────

  let back = null, tab = 'badges', more = null, moreError = '', past = null, pastError = '';

  function closeList() {
    if (!back) return;
    back.remove();
    back = null;
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('popstate', closeList);
    window.removeEventListener('ccpc:badges', drawPanel);
  }
  function onKey(e) { if (e.key === 'Escape') closeList(); }

  function ranksHtml() {
    if (!info) return '<div class="xpc-wait">Loading…</div>';
    const medals = ['🥇', '🥈', '🥉'];
    const top = info.top || [];
    return `
      ${info.rank ? `<p class="xpc-note">You are <b>#${fmt(info.rank.place)}</b> of ${fmt(info.rank.of)} ${esc(info.rank.among)} · all time</p>` : ''}
      ${top.length ? `<ul class="xpc-ranks">${top.map(r => `
        <li class="${r.me ? 'me' : ''}"><span class="xpc-place">${medals[r.place - 1] || fmt(r.place)}</span>
          <span class="xpc-av" aria-hidden="true">${esc(String(r.name || '?').charAt(0))}${/^(https?:|data:image\/)/i.test(r.photo || '') ? `<img src="${esc(r.photo)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>
          <span class="xpc-what"><b>${esc(r.name)}${r.me ? ' (you)' : ''}</b><small>${esc(r.about !== undefined ? r.about : [r.class, r.section, r.roll].filter(v => v && v !== '--').join('-'))}</small></span>
          <span class="xpc-worth">${fmt(r.xp)}</span></li>`).join('')}</ul>` : '<div class="xpc-wait">Nobody has earned XP yet.</div>'}`;
  }

  // Pictures of a feature that earns XP, shown under the list of ways to earn it.
  function guideHtml(g) {
    if (!g || !(g.steps || []).length) return '';
    return `
      <details class="xpc-guide">
        <summary>${esc(g.title)}</summary>
        ${g.intro ? `<p>${esc(g.intro)}</p>` : ''}
        <div class="xpc-shots">${g.steps.map(s => `
          <figure><img src="${esc(s.img)}" alt="${esc(s.title)}" loading="lazy" decoding="async">
            <figcaption><b>${esc(s.title)}</b>${esc(s.text || '')}</figcaption></figure>`).join('')}</div>
      </details>`;
  }

  function earnHtml() {
    if (!more) return `<div class="xpc-wait">${esc(moreError || 'Loading…')}</div>`;
    return `
      ${more.gyanix ? `<div class="xpc-gx"><span>${esc(more.gyanix.mark || '💠')} <b>${fmt(more.gyanix.balance)}</b> ${esc(more.gyanix.name)}</span><small>${esc(more.gyanix.hint || '')}</small></div>` : ''}
      <ul class="xpc-rules">${more.rows.map(r => `
        <li>
          <span class="xpc-what"><b>${esc(r.label)}</b>${r.hint ? `<small>${esc(r.hint)}</small>` : ''}
            <em>${r.earned ? `You have ${fmt(r.earned)} from this` : 'Not earned yet'}${r.cap === null || r.cap === undefined ? '' : ` · up to ${fmt(r.cap)} a day`}</em></span>
          <span class="xpc-worth ${r.xp < 0 ? 'minus' : ''}">${signed(r.xp)}</span>
        </li>`).join('')}</ul>
      ${more.note ? `<p class="xpc-note">${esc(more.note)}</p>` : ''}
      ${guideHtml(more.guide)}`;
  }

  const dayName = d => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  // One line of the history, with what each of its XP was for.
  function pastRow(r) {
    const items = r.items || [];
    const what = r.kind === 'exam' && items[0] && items[0].what && r.times === 1 ? `Quiz: ${items[0].what}` : r.label || r.kind;
    const one = r.times === 1 && items[0];
    const under = one ? [r.kind === 'exam' ? '' : one.what, one.at].filter(Boolean).join(' · ') : '';
    const many = r.times > 1 && items.length ? `<details class="xpc-more"><summary>See all ${fmt(r.times)}</summary>
        <ol>${items.map(i => `<li><span>${esc(i.what || i.at)}${i.what ? `<small>${esc(i.at)}</small>` : ''}</span><b>${signed(Number(i.xp))}</b></li>`).join('')}</ol>
        ${r.times > items.length ? `<small>and ${fmt(r.times - items.length)} earlier ones</small>` : ''}</details>` : '';
    return `<li><span class="xpc-what"><b>${esc(what)}${r.times > 1 ? ` ×${fmt(r.times)}` : ''}</b>${under ? `<small>${esc(under)}</small>` : ''}${r.xp < 0 ? '<small>XP lost</small>' : ''}${many}</span>
          <span class="xpc-worth ${r.xp < 0 ? 'minus' : ''}">${signed(Number(r.xp))}</span></li>`;
  }

  // Every gain and loss, newest day first.
  function historyHtml() {
    if (!past) return `<div class="xpc-wait">${esc(pastError || 'Loading…')}</div>`;
    if (!past.length) return '<div class="xpc-wait">No XP yet. Everything you earn or lose is listed here.</div>';
    const days = [];
    past.forEach(r => {
      if (!days.length || days[days.length - 1].day !== r.day) days.push({ day: r.day, rows: [] });
      days[days.length - 1].rows.push(r);
    });
    return days.map(d => `
      <h3 class="xpc-day">${esc(dayName(d.day))}</h3>
      <ul class="xpc-rules xpc-past">${d.rows.map(pastRow).join('')}</ul>`).join('');
  }

  async function loadHistory() {
    const mine = back;
    pastError = '';
    try {
      const rows = await cfg.history();
      if (back !== mine) return;
      past = rows || [];
    } catch (err) {
      pastError = (err && err.message) || 'Could not load. Please try again.';
    }
    if (back === mine && tab === 'history') drawPanel();
  }

  function drawPanel() {
    if (!back) return;
    const won = info ? starCount(info.tracks) : 0;
    const crown = crownFor(won);
    const next = crownList().find(c => c.from > won);
    back.querySelector('[data-head]').innerHTML = `
      ${crownSvg(crown.color, 52)}
      <div>
        <h2 id="xpc-title">${esc(info ? crown.name : 'Your badges')}</h2>
        <p><span data-sum>${fmt(total || 0)} XP</span>${info ? ` · ${won} of ${starTotal(info.tracks)} ★` : ''}${info && info.rank ? ` · rank #${fmt(info.rank.place)}` : ''}</p>
        ${next && info ? `<p>${next.from - won} more ★ for the ${esc(next.name)}</p>` : ''}
      </div>`;
    back.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    back.querySelector('.xpc-body').innerHTML = tab === 'badges' ? (info ? badgesHtml(info.tracks, info.awards) : '<div class="xpc-wait">Loading…</div>')
      : tab === 'ranks' ? ranksHtml() : tab === 'history' ? historyHtml() : earnHtml();
  }

  async function openList(which) {
    if (back || !cfg || !owner) return;
    tab = typeof which === 'string' ? which : 'badges';
    more = null;
    moreError = '';
    past = null;
    pastError = '';
    back = document.createElement('div');
    back.className = 'xpc-back';
    back.innerHTML = `
      <div class="xpc-sheet" role="dialog" aria-modal="true" aria-labelledby="xpc-title">
        <div class="xpc-head"><div data-head></div><button type="button" class="xpc-close" aria-label="Close">×</button></div>
        <div class="xpc-tabs" role="tablist">
          <button type="button" role="tab" data-tab="badges"><span aria-hidden="true">🏅</span> Badges</button>
          <button type="button" role="tab" data-tab="ranks"><span aria-hidden="true">🏆</span> Ranks</button>
          <button type="button" role="tab" data-tab="earn"><span aria-hidden="true">⚡</span> Earn XP</button>
          ${cfg.history ? '<button type="button" role="tab" data-tab="history"><span aria-hidden="true">🕘</span> History</button>' : ''}
        </div>
        <div class="xpc-body"></div>
        <div class="xpc-foot"></div>
      </div>`;
    const mine = back;
    mine.addEventListener('click', e => {
      if (e.target === mine || e.target.closest('.xpc-close')) { closeList(); return; }
      const t = e.target.closest('[data-tab]');
      if (t) {
        tab = t.dataset.tab;
        drawPanel();
        mine.querySelector('.xpc-body').scrollTop = 0;
        if (tab === 'history') loadHistory();
      }
    });
    document.addEventListener('keydown', onKey);
    window.addEventListener('popstate', closeList);
    window.addEventListener('ccpc:badges', drawPanel);
    document.body.appendChild(mine);
    drawPanel();
    mine.querySelector('.xpc-close').focus();
    loadStatus(true);
    if (tab === 'history') loadHistory();
    if (!cfg.details) return;
    try {
      const data = await cfg.details();
      if (back !== mine) return;
      more = data;
      const foot = mine.querySelector('.xpc-foot');
      (data.actions || []).forEach(a => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = a.label;
        button.addEventListener('click', () => { closeList(); a.run(); });
        foot.appendChild(button);
      });
    } catch (err) {
      moreError = (err && err.message) || 'Could not load. Please try again.';
    }
    if (back === mine && tab === 'earn') drawPanel();
  }

  // ── Keeping it up to date ────────────────────────────────────────────────

  function forget() {
    owner = '';
    visit = true;
    total = null;
    info = null;
    infoAt = 0;
    waiting = null;
    closeList();
    document.querySelector('.xpc-party')?.remove();
    if (el) {
      el.hidden = true;
      el.querySelectorAll('[data-drawn]').forEach(b => { delete b.dataset.drawn; });
    }
  }

  async function refresh() {
    if (!cfg) return;
    const id = cfg.who() || '';
    if (!id) { forget(); return; }
    if (id !== owner) { forget(); owner = id; }
    if (busy) { again = true; return; }
    busy = true;
    lastAsk = Date.now();
    const arriving = visit;
    visit = false;
    try {
      const value = Number(await cfg.load(arriving));
      if (Number.isFinite(value) && owner === id && (cfg.who() || '') === id) {
        apply(value);
        loadStatus(false);
      }
    } catch (_) {
      if (arriving) visit = true;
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
      injectStyle();
      // Signing in or out is noticed within two seconds.
      setInterval(() => { const id = cfg.who() || ''; if (id !== owner) refresh(); }, 2000);
      setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, EVERY);
      // Turning the phone or resizing can change which slot applies.
      if (typeof cfg.slot === 'function') window.addEventListener('resize', () => { if (total !== null) paint(total); });
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { visit = true; soon(); } });
      refresh();
    },
    refresh,
    soon,
    openList,
    badgesHtml,
    status: () => info,
  };
})();
