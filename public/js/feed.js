// Newsfeed + profile screens. This file is identical in ccpc-teachers and ccpc-students.
// Use: CCPCFeed.mount(element, { call: (action, payload) => Promise<json> })
// The server side is lib/feed-core.mjs.
(function () {
  'use strict';
  if (window.CCPCFeed) return;

  const REACT = { like: ['👍', 'Like'], love: ['❤️', 'Love'], haha: ['😂', 'Haha'], wow: ['😮', 'Wow'], sad: ['😢', 'Sad'], clap: ['👏', 'Bravo'] };
  // Any other reaction is the emoji itself, typed or pasted from the keyboard (kept as the kind).
  const rx = k => REACT[k] || [k, 'Reacted'];
  const RX_EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
  const RX_SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  // The first emoji in what was typed, or ''.
  function firstEmoji(text) {
    const t = String(text || '').trim();
    if (!t) return '';
    const parts = RX_SEG ? [...RX_SEG.segment(t)].map(x => x.segment) : Array.from(t);
    return parts.find(g => RX_EMOJI.test(g) && g.length <= 16 && !/[\p{L}]/u.test(g)) || '';
  }
  const RX_KEY = 'cfRxRecent';
  const recentRx = () => { try { const a = JSON.parse(localStorage.getItem(RX_KEY) || '[]'); return Array.isArray(a) ? a.filter(k => typeof k === 'string' && !REACT[k]).slice(0, 5) : []; } catch (_) { return []; } };
  const rememberRx = k => { if (REACT[k]) return; try { localStorage.setItem(RX_KEY, JSON.stringify([k, ...recentRx().filter(x => x !== k)].slice(0, 5))); } catch (_) { /* fine */ } };
  const ICON = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    tick: '<path d="m5 12.5 4.5 4.5L19 7"/>',
    poll: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
    at: '<circle cx="12" cy="12" r="3.5"/><path d="M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.4 6.8"/>',
    gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    photo: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m4 19 6-6 4 4 3-3 3 3"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>',
    comment: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.8A8 8 0 1 1 21 12z"/>',
    share: '<path d="M14 4l7 7-7 7v-4C8 14 5 16 3 20c0-7 4-11 11-12z"/>',
    move: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.500-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    cap: '<path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12.5V17c3 2.5 9 2.5 12 0v-4.500"/>',
    users: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20a6.500 6.500 0 0 1 13 0M16 5a3.500 3.500 0 0 1 0 6.500M18 14a6 6 0 0 1 3.500 6"/>',
    flag: '<path d="M5 21V4"/><path d="M5 4h12l-2.500 4L17 12H5"/>',
    pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    thumb: '<path d="M7 10v11H4V10zM7 11l4-8a2 2 0 0 1 2 2v4h6a2 2 0 0 1 2 2.3l-1.3 8a2 2 0 0 1-2 1.7H7"/>',
    more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    pin: '<path d="M9 3h6l-1 7 4 3v2H6v-2l4-3zM12 15v6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.500-3.500"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.6-1.6 1.6-2.3 3-2.3s2.4.7 3 2.3M15 10h3M15 14h3"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
  };
  const icon = (n, s) => `<svg width="${s || 20}" height="${s || 20}" viewBox="0 0 24 24" fill="${n === 'more' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const avatar = (p, size) => `<span class="cf-av" style="--s:${size || 40}px">${p && p.photo ? `<img src="${esc(p.photo)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i>${esc(initials(p && p.name))}</i></span>`;
  function ago(iso) {
    const d = new Date(iso), s = (Date.now() - d) / 1000;
    if (s < 60) return 'Just now';
    if (s < 3600) return Math.floor(s / 60) + ' min';
    if (s < 86400) return Math.floor(s / 3600) + ' h';
    if (s < 7 * 86400) return Math.floor(s / 86400) + ' d';
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }
  // Text with links, and with tagged people (@Name) as buttons that open their profile.
  const linkify = (t, mentions) => {
    let h = esc(t);
    const slots = [];
    for (const m of (mentions || []).slice().sort((a, b) => b.name.length - a.name.length)) {
      const tag = '@' + esc(m.name);
      if (!h.includes(tag)) continue;
      h = h.split(tag).join('\u0001' + slots.length + '\u0002');
      slots.push(`<button type="button" class="cf-mn" data-person="${esc(m.id)}">${tag}</button>`);
    }
    h = h.replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer nofollow">${u}</a>`);
    return h.replace(/\u0001(\d+)\u0002/g, (_, i) => slots[+i]);
  };
  const youtubeId = t => { const m = /(?:youtube\.com\/(?:watch\?(?:[^\s]*&)?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(t || ''); return m ? m[1] : null; };

  const CSS = `
.cf{--bg:#f0f2f5;--card:#fff;--ink:#1c1e21;--dim:#65676b;--line:#e4e6eb;--soft:#f0f2f5;--acc:#1b5fc1;--acc-ink:#fff;--bad:#c62828;
  color:var(--ink);font-size:15px;line-height:1.45;text-align:left;background:var(--bg);min-height:70vh;border-radius:16px}
.cf *{box-sizing:border-box}
.cf button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;padding:0;margin:0}
.cf button:focus-visible,.cf a:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.cf a{color:var(--acc);word-break:break-word}
.cf .cf-av{width:var(--s);height:var(--s);flex:none;border-radius:50%;position:relative;overflow:hidden;background:var(--soft);display:inline-flex;align-items:center;justify-content:center}
.cf .cf-av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1}
.cf .cf-av i{font-style:normal;font-weight:700;font-size:calc(var(--s)*.36);color:var(--dim)}
.cf-card{background:var(--card);border-radius:12px;box-shadow:0 1px 2px rgba(0,0,0,.1)}
.cf-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 16px !important;border-radius:9px !important;font-weight:600 !important;background:var(--soft) !important}
.cf-btn.pri{background:var(--acc) !important;color:var(--acc-ink) !important}
.cf-btn.bad{background:var(--bad) !important;color:#fff !important}
.cf-btn[disabled]{opacity:.5;cursor:default}
.cf-pc{display:grid;grid-template-columns:230px minmax(0,590px) 280px;gap:20px;justify-content:center;padding:18px}
.cf-pc .cf-left,.cf-pc .cf-right{position:sticky;top:12px;align-self:start;display:flex;flex-direction:column;gap:12px}
.cf-pc.two{grid-template-columns:220px minmax(0,620px)}
.cf-pc.two .cf-right{display:none}
.cf-nav{display:flex;align-items:center;gap:12px;width:100%;min-height:44px;padding:6px 10px !important;border-radius:10px !important;text-align:left;font-weight:600 !important}
.cf-nav:hover{background:var(--soft) !important}
.cf-nav.on{background:var(--card) !important;color:var(--acc) !important;box-shadow:0 1px 2px rgba(0,0,0,.1)}
.cf-badge{margin-left:auto;min-width:22px;height:22px;padding:0 6px;border-radius:99px;background:#e41e3f;color:#fff;font-size:12px;font-weight:700;display:inline-flex;align-items:center;justify-content:center}
.cf-ph{display:flex;flex-direction:column}
.cf-tabs{display:flex;background:var(--card);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5;border-radius:12px 12px 0 0}
.cf-tab{flex:1;min-height:48px;display:flex !important;flex-direction:column;align-items:center;justify-content:center;gap:2px;font-size:11px !important;font-weight:600 !important;color:var(--dim) !important;position:relative;border-bottom:3px solid transparent !important}
.cf-tab.on{color:var(--acc) !important;border-bottom-color:var(--acc) !important}
.cf-badge[hidden]{display:none}
.cf-tab .cf-badge{position:absolute;top:3px;left:calc(50% + 5px);min-width:19px;height:19px;font-size:10px}
.cf-main{display:flex;flex-direction:column;gap:12px;min-width:0}
.cf-ph .cf-main{gap:8px;padding:8px 0 90px}
.cf-ph .cf-card{border-radius:0}
.cf-ph .cf-pad{margin:0 10px}
.cf-compose{display:flex;align-items:center;gap:10px;padding:12px}
.cf-compose .t{flex:1;min-height:42px;border-radius:99px !important;background:var(--soft) !important;text-align:left;padding:0 16px !important;color:var(--dim) !important}
.cf-compose .p{width:42px;height:42px;border-radius:50% !important;display:flex !important;align-items:center;justify-content:center;color:#2e9e4f !important}
.cf-find{background:var(--card) !important;border-radius:99px !important}
.cf-ph .cf-find{width:calc(100% - 20px) !important;margin:0 10px}
.cf-note{padding:10px 14px;font-size:14px;color:var(--dim)}
.cf-post{padding-top:12px}
.cf-head{display:flex;gap:10px;align-items:center;padding:0 12px}
.cf-who{min-width:0;flex:1}
.cf-who b{display:block;font-weight:600;text-align:left}
.cf-who b:hover{text-decoration:underline}
.cf-who small{display:flex;gap:5px;align-items:center;color:var(--dim);font-size:12.5px;flex-wrap:wrap}
.cf-dots{width:40px;height:40px;border-radius:50% !important;display:flex !important;align-items:center;justify-content:center;color:var(--dim) !important}
.cf-dots:hover{background:var(--soft) !important}
.cf-body{padding:8px 12px 10px;white-space:pre-wrap;overflow-wrap:anywhere}
.cf-body.big{font-size:19px}
.cf-grid{display:grid;gap:3px;background:var(--line)}
.cf-grid.n2,.cf-grid.n3,.cf-grid.n4{grid-template-columns:1fr 1fr}
.cf-grid.n3>:first-child{grid-column:span 2}
.cf-grid button{position:relative;display:block;width:100%;overflow:hidden;background:var(--soft) !important}
.cf-grid img{display:block;width:100%;height:100%;object-fit:cover;aspect-ratio:1}
.cf-grid.n1 img{aspect-ratio:auto;max-height:560px;object-fit:contain}
.cf-grid .more{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);color:#fff;font-size:28px;font-weight:600}
.cf-video{display:block;width:100%;max-height:560px;background:#000}
.cf-yt{position:relative;display:block;width:100%;aspect-ratio:16/9;background:#000;border:0}
.cf-yt img{width:100%;height:100%;object-fit:cover;display:block}
.cf-yt span{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
.cf-yt span::after{content:"▶";width:64px;height:44px;border-radius:12px;background:rgba(204,0,0,.92);color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px}
.cf-shared{margin:0 12px 10px;border:1px solid var(--line);border-radius:10px;overflow:hidden;padding-top:10px}
.cf-status{margin:0 12px 10px;padding:10px 12px;border-radius:10px;font-size:13.5px;background:#fff4d6;color:#6b5200}
.cf-status.no{background:#fde8e8;color:#8a1c1c}
.cf-review{display:flex;gap:8px;padding:0 12px 12px}
.cf-review .cf-btn{flex:1}
.cf-eye{display:inline-flex;align-items:center;gap:4px;border:0;background:none;padding:4px 6px;border-radius:8px;color:var(--dim);font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;margin-left:auto;flex:none}
.cf-counts:empty{display:none}
.cf-aud{display:flex;flex-direction:column;gap:10px}
.cf-audcard{display:flex;align-items:center;gap:12px;width:100%;text-align:left;padding:12px 14px !important;border-radius:12px !important;border:1.5px solid var(--line) !important;background:var(--card) !important;color:var(--ink);cursor:pointer;min-height:64px}
.cf-audcard i{flex:none;width:40px;height:40px;border-radius:50%;background:var(--soft);display:flex;align-items:center;justify-content:center;color:var(--dim);font-style:normal}
.cf-audcard span{flex:1;min-width:0}
.cf-audcard b{display:block;font-weight:700;font-size:15px}
.cf-audcard small{display:block;color:var(--dim);font-size:12.5px;margin-top:1px}
.cf-audcard em{flex:none;width:20px;height:20px;border-radius:50%;border:2px solid var(--line);position:relative}
.cf-audcard.on{border-color:var(--acc) !important;background:rgba(27,95,193,.06) !important}
.cf-audcard.on i{background:var(--acc);color:#fff}
.cf-audcard.on em{border-color:var(--acc)}
.cf-audcard.on em::after{content:"";position:absolute;inset:3px;border-radius:50%;background:var(--acc)}
.cf-audopts{display:flex;flex-direction:column;gap:16px;padding:4px 2px 2px}
.cf-audgrp h5{margin:0 0 8px;font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--dim);display:flex;align-items:center;gap:6px}
.cf-audgrp h5 u{text-decoration:none;font-weight:600;letter-spacing:0;text-transform:none;color:var(--acc)}
.cf-chips{display:flex;flex-wrap:wrap;gap:7px}
.cf-chips button,.cf-chips .cf-pill{min-height:36px;padding:0 13px !important;border-radius:99px !important;border:1.5px solid var(--line) !important;background:var(--card) !important;color:var(--ink);font:inherit;font-size:13.5px;font-weight:600;display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.cf-chips button.on,.cf-chips .cf-pill{border-color:var(--acc) !important;background:rgba(27,95,193,.09) !important;color:var(--acc)}
.cf-rf{display:flex;flex-direction:column;gap:8px;margin:0 0 12px}
.cf-rf .cf-chips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding-bottom:2px;-webkit-overflow-scrolling:touch}
.cf-rf .cf-chips::-webkit-scrollbar{display:none}
.cf-rf .cf-chips>*{flex:none;white-space:nowrap}
.cf-rf .cf-chips .cf-pill{padding-right:6px !important}
.cf-cgrid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.cf-cgrid button{min-height:48px;border-radius:12px !important;border:1.5px solid var(--line) !important;background:var(--card) !important;color:var(--ink);font:inherit;font-size:15px;font-weight:700}
.cf-cgrid button.on{border-color:var(--acc) !important;background:rgba(27,95,193,.1) !important;color:var(--acc)}
.cf-csec{margin-top:14px;padding:12px;border-radius:12px;background:var(--soft)}
.cf-csec small{display:block;margin-bottom:8px;font-weight:700;color:var(--dim)}
.cf-csec .cf-chips button{min-height:42px;padding:0 16px !important;font-size:14.5px}
.cf-chips .cf-pill button{all:unset;cursor:pointer;display:flex;padding:2px;margin-right:-4px}
.cf-secs{margin:8px 0 0 10px;padding-left:12px;border-left:2px solid var(--line);display:flex;flex-direction:column;gap:6px}
.cf-secs small{color:var(--dim);font-size:12px}
.cf-audfind{position:relative}
.cf-audfind input{padding-left:38px !important}
.cf-audfind svg{position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--dim)}
.cf-audres[hidden]{display:none}
.cf-audres{display:flex;flex-direction:column;margin-top:6px;border:1px solid var(--line);border-radius:12px;overflow:hidden}
.cf-audres button{display:flex;align-items:center;gap:10px;text-align:left;min-height:52px;padding:6px 12px !important;border:0 !important;border-bottom:1px solid var(--line) !important;border-radius:0 !important;background:var(--card) !important;color:var(--ink);cursor:pointer}
.cf-audres button:last-child{border-bottom:0 !important}
.cf-audres button small{display:block;color:var(--dim);font-size:12px}
.cf-audbtn{display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:0 12px !important;border-radius:99px !important;border:1px solid var(--line) !important;background:var(--soft) !important;color:var(--ink);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}
.cf-audline{margin:-2px 0 8px}.cf-audbtn{max-width:100%}.cf-audbtn span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.cf-audbtn.sel{border-color:var(--acc) !important;color:var(--acc)}
.cf-audchip{display:inline-flex;align-items:center;gap:4px;border:0;background:none;padding:0;margin:0;color:var(--dim);font:inherit;font-size:12.5px;cursor:default}
button.cf-audchip{cursor:pointer}
button.cf-audchip:hover{text-decoration:underline}

.cf-eye:hover{background:rgba(120,130,150,.12)}
span.cf-eye{cursor:default}
span.cf-eye:hover{background:none}
.cf-vchips{display:flex;gap:6px;margin-bottom:10px}
.cf-vchips button{flex:1;min-height:38px;border-radius:99px;border:1px solid rgba(120,130,150,.25);background:none;color:inherit;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.cf-vchips button.on{background:#1d4ed8;border-color:#1d4ed8;color:#fff}
.cf-vlist{display:flex;flex-direction:column;max-height:46vh;overflow-y:auto;margin-top:6px}
.cf-vrow{display:flex;align-items:center;gap:10px;padding:8px 4px;min-height:52px}
.cf-vrow .t{flex:1;min-width:0}
.cf-rx{background:none;border:0;padding:0;margin:0;font:inherit;color:inherit;cursor:pointer}.cf-rx:hover{text-decoration:underline}
.cf.cf-pop{position:fixed;z-index:2147483100;width:320px;max-width:calc(100vw - 16px);min-height:0 !important;height:auto !important;max-height:min(380px,70vh);display:flex;flex-direction:column;overflow:hidden;background:var(--card) !important;border:1px solid var(--line);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.22);padding:0}
.cf-pop .cf-rxtabs{display:flex;gap:2px;padding:6px 6px 0;border-bottom:1px solid var(--line);overflow-x:auto;flex:none}
.cf-pop .cf-rxtabs button,.cf-rxtabs button{background:none;border:0;border-bottom:3px solid transparent;padding:8px 10px;font:inherit;font-size:13px;font-weight:700;color:var(--dim);cursor:pointer;white-space:nowrap}
.cf-rxtabs button.on{color:var(--acc);border-bottom-color:var(--acc)}
.cf-rxtabs{display:flex;gap:2px;border-bottom:1px solid var(--line);overflow-x:auto;margin-bottom:6px}
.cf-rxlist{overflow-y:auto;padding:4px 10px 8px;flex:1}
.cf-rxlist .cf-vrow{min-height:48px}.cf-rxlist .e{font-size:20px;line-height:1;flex:none}
.cf-vrow .t b{display:block;font-size:14.5px;overflow-wrap:anywhere}
.cf-vrow .t small,.cf-vrow time{color:var(--dim);font-size:12.5px}
.cf.cf-spaces{display:flex;flex-direction:column;flex:none;min-height:0;height:auto;padding:0;gap:6px;width:100%;max-width:620px;margin:0 auto 12px;background:none !important}
.cf-sp{display:flex;gap:4px;padding:5px;border-radius:14px;background:var(--card,#fff);box-shadow:0 1px 2px rgba(15,23,42,.08);overflow-x:auto;scrollbar-width:none}
.cf-sp::-webkit-scrollbar{display:none}
.cf-sp button{position:relative;flex:1 1 auto;min-height:44px;display:flex;align-items:center;justify-content:center;gap:7px;padding:0 12px;border:0;border-radius:10px;background:none;color:var(--dim,#65676b);font:inherit;font-size:14px;font-weight:600;white-space:nowrap;cursor:pointer;transition:background .15s,color .15s}
.cf-sp button:hover{background:rgba(120,130,150,.1)}
.cf-sp button.on{background:#e8f0fe;color:#1d4ed8}
.cf-sp i{min-width:19px;height:19px;padding:0 5px;border-radius:99px;background:#e41e3f;color:#fff;font-style:normal;font-size:11px;font-weight:700;line-height:19px;text-align:center}
.cf-sp i[hidden]{display:none}
.cf-spaces small{display:block;text-align:center;font-size:12px;color:var(--dim,#65676b)}
.cf-coveracts{position:absolute;right:10px;top:10px;z-index:2;display:flex;gap:6px}
.cf-coverbtn{display:flex;align-items:center;gap:7px;min-height:38px;padding:0 12px;border:0;border-radius:8px;background:rgba(255,255,255,.94);color:#17191c;font:600 13px system-ui,sans-serif;cursor:pointer;margin:0}
.cf-coverbtn.pri{background:#1f3f8f;color:#fff}
.cf-coverbtn:disabled{opacity:.6}
.cf-coveracts[hidden],.cf-coverbtn[hidden]{display:none}
.cf-coverdrag{position:absolute;inset:0;z-index:3;border-radius:inherit;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;box-shadow:inset 0 0 0 2px rgba(255,255,255,.9);display:flex;align-items:center;justify-content:center}
.cf-coverdrag:active{cursor:grabbing}
.cf-coverdrag span{margin-top:30px;padding:7px 13px;border-radius:999px;background:rgba(15,23,42,.72);color:#fff;font:600 12.5px system-ui,sans-serif;pointer-events:none}
.cf.cf-bare{background:none;min-height:0;border-radius:0}
.cf-emb .cf-main{max-width:640px;margin:0 auto;padding:4px 0 90px}
.cf-emb .cf-card{margin:0}
.cf-counts{display:flex;align-items:center;justify-content:space-between;padding:8px 14px;color:var(--dim);font-size:13.5px;min-height:36px}
.cf-acts{display:flex;border-top:1px solid var(--line);margin:0 12px;padding:4px 0}
.cf-act{flex:1;min-height:40px;display:flex !important;align-items:center;justify-content:center;gap:7px;border-radius:8px !important;font-weight:600 !important;color:var(--dim) !important;position:relative}
.cf-act:hover{background:var(--soft) !important}
.cf-act.on{color:var(--acc) !important}
.cf-likewrap{flex:1;display:flex;position:relative}
.cf-picker{position:absolute;bottom:calc(100% + 4px);left:0;display:none;gap:2px;padding:6px;background:var(--card);border-radius:99px;box-shadow:0 4px 16px rgba(0,0,0,.22);z-index:6}
.cf-likewrap.open .cf-picker{display:flex}
.cf-picker button{width:42px;height:42px;font-size:26px !important;border-radius:50% !important;transition:transform .12s}
.cf-picker button:hover{transform:scale(1.25)}
.cf-picker{flex-wrap:wrap;max-width:min(calc(100vw - 24px),400px);border-radius:26px}
.cf-picker .cf-more{font-size:24px !important;font-weight:800;color:var(--dim);background:var(--soft)}
.cf-picker .cf-more[hidden]{display:none}
.cf-rxin{display:flex;gap:6px;width:100%;padding:4px 4px 2px}.cf-rxin[hidden]{display:none}
.cf-rxin input{flex:1;min-width:0;font-size:20px;padding:6px 10px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:inherit}
.cf-picker .cf-rxin button{width:auto !important;height:auto !important;font-size:14px !important;font-weight:700;padding:6px 14px;border-radius:12px !important;border:0;background:var(--acc);color:#fff}
.cf-picker .cf-rxin button:hover{transform:none}
.cf-act[data-do=like]{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;touch-action:manipulation}
.cf-comments{border-top:1px solid var(--line);padding:10px 12px 12px;display:flex;flex-direction:column;gap:10px}
.cf-c{display:flex;gap:8px}
.cf-c.re{margin-left:42px}
.cf-c .b{background:var(--soft);border-radius:16px;padding:7px 12px;min-width:0;overflow-wrap:anywhere;white-space:pre-wrap;font-size:14px}
.cf-c .b b{display:block;font-size:13px;font-weight:600}
.cf-c .cf-cp{flex:none;align-self:flex-start;border-radius:50%}.cf-c .cf-cn{display:block;text-align:left;max-width:100%}.cf-c .cf-cn:hover b,.cf-vrow .t button:hover b{text-decoration:underline}
.cf-c .m{display:flex;gap:14px;padding:3px 12px 0;font-size:12px;color:var(--dim)}
.cf-c .m button{font-weight:600 !important;min-height:26px}
.cf-cin{display:flex;gap:8px;align-items:flex-end}
.cf textarea,.cf input[type=text],.cf input[type=search],.cf input[type=number]{font:inherit;color:var(--ink);background:var(--soft);border:1px solid transparent;border-radius:12px;padding:10px 12px;width:100%;outline:none;font-size:16px}
.cf textarea:focus,.cf input:focus{border-color:var(--acc)}
.cf-cin textarea{min-height:42px;max-height:140px;resize:none;border-radius:20px !important}
.cf .cf-mn{display:inline;min-height:0;padding:0 !important;color:var(--acc) !important;font-weight:600 !important;text-align:inherit;white-space:normal}
.cf-mw{position:relative}
.cf-mpop{position:absolute;left:0;right:0;z-index:40;background:var(--card);border:1px solid var(--line);border-radius:12px;box-shadow:0 6px 22px rgba(0,0,0,.2);max-height:236px;overflow:auto;padding:4px}
.cf-mpop.up{bottom:calc(100% + 4px)}.cf-mpop.dn{top:calc(100% + 4px)}
.cf .cf-mpop button{width:100%;text-align:left;border-radius:8px !important;padding:2px 8px !important}
.cf .cf-mpop button:hover,.cf .cf-mpop button.on{background:var(--soft) !important}
.cf-mpop .cf-note{padding:10px}
.cf .cf-tagbtn{min-width:42px;padding:0 10px !important}
.cf-poll{margin:4px 12px 12px;display:flex;flex-direction:column;gap:8px}
.cf-poll.busy{opacity:.6;pointer-events:none}
.cf .cf-po{position:relative;display:flex;align-items:center;gap:10px;width:100%;min-height:46px;padding:8px 12px !important;border:1.5px solid var(--line) !important;border-radius:12px !important;overflow:hidden;text-align:left;background:var(--card) !important}
.cf .cf-po .bar{position:absolute;inset:0 auto 0 0;background:color-mix(in srgb,var(--acc) 16%,transparent);transition:width .3s}
.cf .cf-po>span{position:relative}
.cf .cf-po .ck{width:22px;height:22px;border-radius:50%;border:2px solid var(--dim);flex:none;display:flex;align-items:center;justify-content:center;color:#fff}
.cf .cf-poll.multi .cf-po .ck{border-radius:6px}
.cf .cf-po.on{border-color:var(--acc) !important}
.cf .cf-po.on .ck{background:var(--acc);border-color:var(--acc)}
.cf .cf-po .tx{flex:1;min-width:0;overflow-wrap:anywhere;font-weight:500}
.cf .cf-po .nn{font-size:13px;color:var(--dim);font-variant-numeric:tabular-nums;white-space:nowrap}
.cf .cf-po[disabled]{cursor:default}
.cf-poll .foot{display:flex;flex-wrap:wrap;gap:2px 14px;align-items:center;font-size:12.5px;color:var(--dim)}
.cf .cf-poll .foot button{color:var(--acc) !important;font-weight:600 !important;min-height:30px}
.cf-pb{border:1px solid var(--line);border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:8px;margin-top:8px}
.cf-pb[hidden]{display:none}
.cf-pb .r{display:flex;gap:6px;align-items:center}
.cf .cf-pb .r button{flex:none;width:40px;min-height:40px;border-radius:50% !important}
.cf-pb label{display:flex;gap:8px;align-items:center;font-size:14px}
.cf-pb select{font:inherit;color:var(--ink);background:var(--soft);border:1px solid transparent;border-radius:9px;padding:8px 10px;font-size:15px}
.cf-empty{text-align:center;padding:40px 20px;color:var(--dim)}
.cf-more{align-self:center}
.cf-over{position:fixed;inset:0;z-index:2147483100;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px}
.cf-over .cf{min-height:0;background:var(--card);width:100%;max-width:520px;max-height:calc(100dvh - 32px);display:flex;flex-direction:column;border-radius:14px}
.cf-over.ph{align-items:flex-end;padding:0}
.cf-over.ph .cf{max-width:none;max-height:92dvh;border-radius:16px 16px 0 0;padding-bottom:env(safe-area-inset-bottom)}
.cf-mh{display:flex;align-items:center;justify-content:space-between;padding:10px 10px 10px 16px;border-bottom:1px solid var(--line);font-weight:700}
.cf-mh button{width:40px;height:40px;border-radius:50% !important;display:flex !important;align-items:center;justify-content:center;background:var(--soft) !important}
.cf-mb{padding:14px 16px;overflow-y:auto;display:flex;flex-direction:column;gap:12px}
.cf-mf{padding:10px 16px 16px;display:flex;gap:8px}
.cf-mf .cf-btn{flex:1}
.cf-err{color:var(--bad);font-size:13.5px}
.cf-inl{padding:0;overflow:visible}
.cf-inl .cf-mb{overflow:visible}
.cf-audin{display:block}
.cf-audinl .cf-audhead{display:flex;flex-direction:column;gap:2px}
.cf-audinl .cf-audhead small{color:var(--dim);font-size:12.5px}
.cf-prev{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.cf-prev>div{position:relative;border-radius:10px;overflow:hidden;background:var(--soft);aspect-ratio:1}
.cf-prev img,.cf-prev video{width:100%;height:100%;object-fit:cover;display:block}
.cf-prev button{position:absolute;top:4px;right:4px;width:30px;height:30px;border-radius:50% !important;background:rgba(0,0,0,.6) !important;color:#fff !important;display:flex !important;align-items:center;justify-content:center}
.cf-menu{display:flex;flex-direction:column;padding:6px}
.cf-menu button{text-align:left;min-height:48px;padding:0 14px !important;border-radius:10px !important;font-weight:600 !important}
.cf-menu button:hover{background:var(--soft) !important}
.cf-menu button.bad{color:var(--bad) !important}
.cf-light{position:fixed;inset:0;z-index:2147483150;background:rgba(0,0,0,.94);overflow:hidden;touch-action:pan-y;user-select:none;-webkit-user-select:none}
.cf-light .tr{position:absolute;inset:0;display:flex;transition:transform .25s ease;will-change:transform}
.cf-light .tr.drag{transition:none}
.cf-light .sl{flex:0 0 100%;height:100%;display:flex;align-items:center;justify-content:center;padding:56px 0 64px}
.cf-light img{max-width:100%;max-height:100%;object-fit:contain;-webkit-user-drag:none}
.cf-light button{position:absolute;border:0;border-radius:50%;width:46px;height:46px;background:rgba(255,255,255,.16);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:2}
.cf-light .nv{top:50%;margin-top:-23px}.cf-light .nv.l{left:12px}.cf-light .nv.r{right:12px}
.cf-light .ct{position:absolute;top:22px;left:0;right:0;text-align:center;color:#fff;font-size:14px;font-weight:700;pointer-events:none;z-index:1}
.cf-light .bt{position:absolute;left:0;right:0;bottom:calc(14px + env(safe-area-inset-bottom));display:flex;justify-content:center;gap:10px;z-index:2}
.cf-light .bt button{position:static;width:auto;border-radius:99px;padding:0 18px;height:44px;gap:8px;font:600 14px/1 system-ui,sans-serif}
@media(max-width:700px){.cf-light .nv{display:none}}
.cf-toast{position:fixed;left:50%;bottom:calc(86px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483200;background:#1c1e21;color:#fff;border-radius:99px;padding:10px 18px;font-size:14px;max-width:calc(100vw - 32px);text-align:center}
.cf-cover{height:200px;background:linear-gradient(120deg,#1b5fc1,#2e9e8f);background-size:cover;background-position:center;border-radius:12px 12px 0 0;position:relative}
.cf-ph .cf-cover{height:150px;border-radius:0}
.cf-cover .cf-btn{position:absolute;right:10px;bottom:10px;background:var(--card) !important;min-height:36px}
.cf-ph .cf-cover .cf-btn{bottom:auto;top:10px}
.cf-pinfo{display:flex;flex-direction:column;align-items:center;text-align:center;padding:0 16px 16px;gap:6px}
.cf-pinfo .cf-av{margin-top:-64px;border:4px solid var(--card);z-index:1}
.cf-ph .cf-pinfo .cf-av{margin-top:-54px}
.cf-pinfo h2{margin:2px 0 0;font-size:22px;font-weight:700;color:var(--ink);line-height:1.25}
.cf-pinfo p{margin:0;color:var(--dim);max-width:46ch}
.cf-pinfo p.bio{color:var(--ink)}
.cf-ptabs{display:flex;gap:4px;border-top:1px solid var(--line);padding:4px 8px}
.cf-ptabs button{min-height:42px;padding:0 16px !important;border-radius:9px !important;font-weight:600 !important;color:var(--dim) !important}
.cf-ptabs button.on{color:var(--acc) !important;background:var(--soft) !important}
.cf-about{padding:14px 16px;display:flex;flex-direction:column;gap:12px}
.cf-about dt{font-size:12px;color:var(--dim);font-weight:600}
.cf-about dd{margin:2px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
.cf-about dl{margin:0;display:flex;flex-direction:column;gap:12px}
.cf-pics{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:8px}
.cf-pics button img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;display:block}
.cf-sec{padding:14px 16px;display:flex;flex-direction:column;gap:4px}
.cf-sec h3{margin:0 0 6px;font-size:15px;font-weight:700;color:var(--ink)}
.cf-sw{display:flex;align-items:center;gap:12px;min-height:52px;width:100%;text-align:left}
.cf-sw .l{flex:1;min-width:0}
.cf-sw .l small{display:block;color:var(--dim);font-size:12.5px}
.cf-sw .k{width:46px;height:28px;border-radius:99px;background:#bcc0c4;position:relative;flex:none;transition:background .15s}
.cf-sw .k::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:left .15s}
.cf-sw[aria-checked=true] .k{background:var(--acc)}
.cf-sw[aria-checked=true] .k::after{left:21px}
.cf-row{display:flex;align-items:center;gap:10px;min-height:50px}
.cf-row .n{flex:1;min-width:0}
.cf-row .n small{display:block;color:var(--dim);font-size:12.5px}
.cf-hits{display:flex;flex-direction:column}
.cf-hits:not(:empty){border:1px solid var(--line);border-radius:12px;padding:4px 8px}
.cf-rep{border:1px solid var(--line);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:8px}
.cf-ph .cf-ptabs{gap:2px;padding:4px}
.cf-ph .cf-ptabs button{flex:1 1 auto;padding:0 3px !important;white-space:nowrap;font-size:13.5px !important}
.cf.cf-switch{min-height:0;display:flex;gap:4px;padding:4px;background:var(--card);border:1px solid var(--line);border-radius:12px;width:calc(100% - 16px);max-width:560px;margin:8px auto 12px}
.cf-switch button{flex:1;min-width:0;min-height:44px;display:flex !important;align-items:center;justify-content:center;gap:6px;border-radius:9px !important;font-weight:600 !important;font-size:13px !important;color:var(--dim) !important}
.cf-switch button.on{color:var(--acc) !important;background:var(--soft) !important}
.cf-count{position:absolute;top:3px;right:4px;z-index:2;min-width:20px;height:20px;padding:0 5px;border-radius:99px;background:#e41e3f;color:#fff;font:700 11px/20px system-ui,sans-serif;letter-spacing:0;text-align:center;pointer-events:none;box-shadow:0 0 0 2px #fff}
.cf-tab .cf-count{top:2px;right:auto;left:calc(50% + 5px);min-width:19px;height:19px;line-height:19px;font-size:10px}
@media (prefers-reduced-motion:reduce){.cf *{transition:none !important}}

/* finish: flat surfaces, hairline rules, one accent. No gradients or glows. */
.cf{--bg:#f4f5f7;--card:#fff;--ink:#17191c;--dim:#5f6670;--line:#e3e6ea;--soft:#f1f2f4;--acc:#1f3f8f;border-radius:14px;-webkit-font-smoothing:antialiased}
.cf-card{border-radius:10px;border:1px solid var(--line);box-shadow:none}
.cf .cf-av{background:#e7e9ee}
.cf .cf-av i{color:#414a59;font-weight:600}
.cf-pc{gap:28px;padding:20px;grid-template-columns:216px minmax(0,600px) 260px}
.cf-pc.two{grid-template-columns:208px minmax(0,640px)}
.cf-pc .cf-left{gap:1px}
.cf-nav{min-height:42px;padding:6px 10px !important;border-radius:7px !important;font-weight:500 !important;color:var(--ink) !important}
.cf-nav:hover{background:rgba(120,130,145,.1) !important}
.cf-nav.on{background:var(--card) !important;color:var(--acc) !important;font-weight:600 !important;box-shadow:inset 0 0 0 1px var(--line)}
.cf-main{gap:12px}
.cf-compose{padding:12px 14px;gap:12px}
.cf-compose .t{min-height:42px;border-radius:8px !important;background:var(--soft) !important;padding:0 14px !important}
.cf-compose .t:hover{background:var(--line) !important}
.cf-compose .p{width:42px;height:42px;border-radius:8px !important;color:var(--dim) !important}
.cf-compose .p:hover{background:var(--soft) !important}
.cf input[type=search].cf-find{background:var(--card) !important;border:1px solid var(--line);border-radius:8px !important;min-height:42px;padding:0 14px;font-size:15px}
.cf input[type=search].cf-find:focus{border-color:var(--acc)}
.cf-post{padding-top:16px}
.cf-head{gap:11px;padding:0 16px}
.cf-club{padding-top:0;overflow:hidden}
.cf-clubform{display:flex;flex-direction:column;gap:9px;padding:12px}
.cf-clubform p{margin:0;font-size:13px;color:var(--dim)}
.cf-clubform p b{color:var(--ink);font-weight:600}
.cf-clubform label{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--dim);margin:0}
.cf-clubform select{flex:1;min-width:0;min-height:40px;padding:0 10px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--ink);font-size:16px}
.cf-clubform textarea{width:100%;padding:10px 12px;border-radius:8px;border:1px solid var(--line);background:var(--soft);color:var(--ink);font:inherit;font-size:16px;resize:vertical;outline:none}
.cf-clubform textarea:focus{border-color:var(--acc)}
.cf-clubform > div{display:flex;justify-content:flex-end}
.cf-clubtag{display:flex;align-items:center;gap:8px;padding:9px 16px;margin-bottom:12px;border-bottom:1px solid var(--line);background:rgba(28,44,91,.05);font-size:13px;min-width:0}
.cf-clubtag img{width:24px;height:24px;border-radius:7px;object-fit:cover;flex-shrink:0}
.cf-clubtag span{min-width:0;overflow-wrap:anywhere}
.cf-clubtag b{font-weight:600}
.cf-clubtag em{margin-left:auto;flex-shrink:0;font-style:normal;font-size:11.5px;color:var(--dim)}
.cf-ph .cf-clubtag{padding:8px 13px}
.cf-who b{font-size:15px;line-height:1.3}
.cf-who small{margin-top:1px;font-size:12.5px}
.cf-body{padding:10px 16px 14px;font-size:15.5px;line-height:1.58}
.cf-body.big{font-size:17px;line-height:1.5}
.cf-grid{gap:2px;background:var(--card)}
.cf-shared{margin:0 16px 12px;border-radius:8px}
.cf-shared .cf-head{padding:0 12px}
.cf-counts{padding:6px 16px 10px;font-size:13px}
.cf-eye{border-radius:6px;font-weight:500}
.cf-acts{gap:0;margin:0;padding:3px 8px;border-top:1px solid var(--line)}
.cf-act{min-height:40px;border-radius:7px !important;font-size:14px !important;font-weight:500 !important}
.cf-act:hover{background:var(--soft) !important}
.cf-act.on{color:var(--acc) !important;font-weight:600 !important}
.cf-picker{padding:5px;border:1px solid var(--line);box-shadow:0 4px 14px rgba(0,0,0,.1)}
.cf-comments{padding:12px 16px 14px;gap:12px}
.cf-c .b{border-radius:10px;padding:8px 12px}
.cf-cin textarea{border-radius:10px !important}
.cf-status{margin:0 16px 12px;border-radius:8px}
.cf-review{padding:0 16px 14px}
.cf-btn{border-radius:8px !important}
.cf-over .cf{border-radius:12px}
.cf-over.ph .cf{border-radius:14px 14px 0 0}
.cf-mh button{border-radius:8px !important}
.cf-vchips button{border-radius:8px}
.cf-vchips button.on{background:var(--acc);border-color:var(--acc)}
.cf-cover{border-radius:10px 10px 0 0;background-image:none;background-color:#1c2c5b}
.cf-ptabs{gap:0;padding:0 8px}
.cf-ptabs button{border-radius:0 !important;font-weight:500 !important;box-shadow:inset 0 -2px 0 transparent}
.cf-ptabs button.on{background:none !important;color:var(--ink) !important;font-weight:600 !important;box-shadow:inset 0 -2px 0 var(--acc)}
.cf.cf-spaces{max-width:640px;gap:8px}
.cf-sp{gap:0;padding:0;border-radius:0;background:none;box-shadow:none;border-bottom:1px solid var(--line,#e3e6ea)}
.cf-sp button{border-radius:0;min-height:42px;font-weight:500;color:var(--dim,#5f6670);box-shadow:inset 0 -2px 0 transparent}
.cf-sp button:hover{background:none;color:var(--ink,#17191c)}
.cf-sp button.on{background:none;color:var(--ink,#17191c);font-weight:600;box-shadow:inset 0 -2px 0 var(--acc,#1f3f8f)}
.cf-spaces small{text-align:left}
.cf.cf-switch{border-radius:10px;padding:3px}
.cf-switch button{border-radius:7px !important;font-weight:500 !important}
.cf-ph .cf-main{gap:10px;padding:10px 0 96px}
.cf-ph .cf-card{border-radius:0;margin:0;border-left:0;border-right:0}
.cf-ph .cf-cover{border-radius:10px 10px 0 0;margin:0 8px}
.cf-ph input[type=search].cf-find{width:calc(100% - 16px) !important;margin:0 8px}
.cf-ph .cf-spaces{padding:0 8px !important}
.cf-ph .cf-spaces .cf-sp button{padding:0 8px;font-size:13.5px;gap:6px}
.cf-ph .cf-spaces .cf-sp button svg{display:none}
.cf-ph .cf-head{padding:0 13px}
.cf-ph .cf-body{padding:9px 13px 12px}
.cf-ph .cf-acts{padding:3px 4px}
.cf-ph .cf-tabs{border-radius:10px 10px 0 0}
/* tighter posts: the same information and buttons, less empty space around them */
.cf-post{padding-top:10px}
.cf-head{gap:9px;padding:0 14px}
.cf-post .cf-dots{width:34px;height:34px}
.cf-body{padding:6px 14px 8px;line-height:1.5}
.cf-body.big{line-height:1.4}
.cf-counts{padding:2px 14px 6px;min-height:0;font-size:12.5px}
.cf-acts{padding:1px 6px}
.cf-act{min-height:36px}
.cf-main{gap:8px}
.cf-grid.n1 img,.cf-video{max-height:min(68vh,460px)}
.cf-shared{margin:0 14px 8px;padding-top:8px}
.cf-status{margin:0 14px 8px;padding:8px 12px}
.cf-review{padding:0 14px 10px}
.cf-poll{margin:2px 14px 8px}
.cf-ph .cf-head{padding:0 12px}
.cf-ph .cf-body{padding:6px 12px 8px}
.cf-ph .cf-acts{padding:1px 4px}
.cf-ph .cf-main{gap:6px}
/* reaction + comment counts share the Like / Comment / Share row */
.cf-acts .cf-counts{flex:0 0 auto;justify-content:flex-start;gap:10px;padding:0 10px 0 8px;min-height:0;font-size:13px;white-space:nowrap}
.cf-acts .cf-counts>span{display:inline-flex;align-items:center}
.cf-cc{display:inline-flex;align-items:center;gap:4px}
.cf-ph .cf-acts .cf-counts{gap:8px;padding:0 6px 0 4px;font-size:12.5px}
.cf-ph .cf-acts .cf-act{gap:5px;font-size:13px !important}
/* action row: counts, Like, Comment and Share share the width equally */
.cf-acts{align-items:center}
.cf-acts .cf-counts{flex:1 1 0;justify-content:center;padding:0 4px;min-width:0}
.cf-acts .cf-likewrap{flex:1 1 0;margin-left:0;min-width:0}
.cf-acts .cf-act{flex:1 1 0;min-width:0;padding:0 4px;gap:5px}
.cf-acts .cf-likewrap .cf-act{width:100%}
.cf-ph .cf-acts .cf-counts{gap:6px}
`;

  let root = null, opts = null, boot = null, view = 'feed', viewArg = null, phone = false, seq = 0;
  const posts = new Map();

  const call = async (action, payload) => {
    let r;
    try { r = await opts.call(action, payload || {}); } catch (e) { throw new Error((e && e.message) || 'No connection. Please try again.'); }
    if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Something went wrong. Please try again.');
    return r;
  };
  // A public post has a page anyone can open. Sending its link outside is noted once per post (it earns XP).
  async function sendLink(id) {
    const base = /^(localhost|127\.)/.test(location.hostname) ? location.origin : 'https://ccpc.portal.getinstigen.com';
    const url = `${base}/news.html?post=${encodeURIComponent(id)}`;
    const p = posts.get(id);
    const text = p ? `${p.author.name}: ${String(p.body || '').replace(/\s+/g, ' ').trim().slice(0, 140)}` : '';
    let sent = false;
    if (navigator.share) {
      try { await navigator.share({ title: 'Chattogram Cantonment Public College', text, url }); sent = true; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    if (!sent) {
      try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it anywhere.'); } catch (e) { toast(url); return; }
    }
    call('shared', { id }).catch(() => {});
  }

  function toast(text) {
    document.querySelectorAll('.cf-toast').forEach(t => t.remove());
    const t = document.createElement('div');
    t.className = 'cf-toast'; t.textContent = text; t.setAttribute('role', 'status');
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }
  const fail = e => toast(e.message || String(e));

  function sheet(title, bodyHtml, footHtml) {
    const o = document.createElement('div');
    o.className = 'cf-over' + (phone ? ' ph' : '');
    o.innerHTML = `<div class="cf" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="cf-mh"><span>${esc(title)}</span><button type="button" data-x aria-label="Close">${icon('x')}</button></div><div class="cf-mb">${bodyHtml}</div>${footHtml ? `<div class="cf-mf">${footHtml}</div>` : ''}</div>`;
    o.addEventListener('click', e => { if (e.target === o || e.target.closest('[data-x]')) o.remove(); });
    document.body.appendChild(o);
    return o;
  }
  function ask(title, text, yes, bad) {
    return new Promise(done => {
      const o = sheet(title, `<div>${esc(text)}</div>`, `<button type="button" class="cf-btn" data-x>Cancel</button><button type="button" class="cf-btn ${bad ? 'bad' : 'pri'}" data-yes>${esc(yes)}</button>`);
      o.addEventListener('click', e => {
        if (e.target.closest('[data-yes]')) { o.remove(); done(true); }
        else if (e.target === o || e.target.closest('[data-x]')) done(false);
      });
    });
  }
  // Share: a public post can be sent to any other app (WhatsApp, Messenger, mail, ...); anyone allowed to post can also repost it on the newsfeed.
  function shareChoice(id) {
    const p = posts.get(id);
    if (!p) return;
    const outside = p.is_public && p.status === 'approved', repost = boot.can.share && boot.can.post;
    if (outside && !repost) { sendLink(id); return; }
    if (!outside) { composer(null, p); return; }
    const o = sheet('Share post', `<div style="display:flex;flex-direction:column;gap:10px">
        <button type="button" class="cf-btn pri" data-sx="out" style="justify-content:flex-start">${icon('share', 18)}Send to another app</button>
        <button type="button" class="cf-btn" data-sx="repost" style="justify-content:flex-start">${icon('users', 18)}Share on the newsfeed</button></div>`, '');
    o.addEventListener('click', e => {
      const b = e.target.closest('[data-sx]');
      if (!b) return;
      o.remove();
      if (b.dataset.sx === 'out') sendLink(id); else composer(null, p);
    });
  }

  // The photo viewer. Swipe (or the arrows / arrow keys) to change photos; Back closes it; Download saves the photo on the phone.
  // Back: the portal watches for open boxes (an id ending in "Overlay", or the class cant-modal-back) and closes the newest one on Back, so this one carries both.
  // On a page without that watcher the viewer takes a history entry of its own instead.
  function lightbox(urls, start) {
    urls = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);
    if (!urls.length) return;
    let i = Math.min(Math.max(start || 0, 0), urls.length - 1), dx = 0, x0 = null, y0 = 0, moved = false, closed = false, mode = '';
    const many = urls.length > 1;
    const o = document.createElement('div');
    o.id = 'cfLightOverlay'; o.className = 'cf-light cant-modal-back'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', 'Photos');
    o.innerHTML = `<div class="tr">${urls.map(u => `<div class="sl"><img src="${esc(u)}" alt="" draggable="false"></div>`).join('')}</div>
      <div class="ct"></div>
      <button type="button" data-lx style="top:14px;right:14px" aria-label="Close">${icon('x', 24)}</button>
      ${many ? `<button type="button" class="nv l" data-lp aria-label="Previous photo">${icon('back', 24)}</button><button type="button" class="nv r" data-ln aria-label="Next photo">${icon('next', 24)}</button>` : ''}
      <div class="bt"><button type="button" data-ld>${icon('download', 20)}Download</button></div>`;
    const tr = o.querySelector('.tr'), ct = o.querySelector('.ct');
    const paint = (drag) => {
      tr.classList.toggle('drag', !!drag);
      tr.style.transform = `translateX(calc(${-i * 100}% + ${dx}px))`;
      ct.textContent = many ? `${i + 1} / ${urls.length}` : '';
    };
    const go = n => { i = Math.min(Math.max(n, 0), urls.length - 1); dx = 0; paint(false); };
    const onPop = () => finish();
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowLeft') go(i - 1);
      else if (e.key === 'ArrowRight') go(i + 1);
    };
    const watcher = new MutationObserver(() => { if (!o.isConnected || o.classList.contains('hidden')) finish(); }); // the portal hid or removed it on Back
    function finish() {
      if (closed) return; closed = true;
      watcher.disconnect(); window.removeEventListener('popstate', onPop); document.removeEventListener('keydown', onKey, true); o.remove();
    }
    // its own button: take back the history entry that was added for it, so the Back button is left as it was
    function close() {
      if (closed) return;
      const st = history.state || {};
      if ((mode === 'app' && st._modalGuard) || (mode === 'own' && st.cfLight)) history.back(); else finish();
    }
    o.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; x0 = e.clientX; y0 = e.clientY; dx = 0; moved = false; });
    o.addEventListener('pointermove', e => {
      if (x0 == null) return;
      const mx = e.clientX - x0;
      if (!moved && Math.abs(e.clientY - y0) > Math.abs(mx) && Math.abs(e.clientY - y0) > 10) { x0 = null; return; }
      if (Math.abs(mx) > 6) moved = true;
      if (!moved) return;
      dx = (i === 0 && mx > 0) || (i === urls.length - 1 && mx < 0) ? mx / 3 : mx;
      paint(true);
    });
    const end = e => {
      if (x0 == null) return;
      const mx = dx, tap = !moved; x0 = null;
      if (tap) { if (!e.target.closest('img')) close(); return; }
      const w = o.clientWidth || 300;
      if (mx < -Math.min(70, w / 5)) go(i + 1); else if (mx > Math.min(70, w / 5)) go(i - 1); else go(i);
    };
    o.addEventListener('pointerup', end);
    o.addEventListener('pointercancel', () => { if (x0 != null) { x0 = null; go(i); } });
    o.addEventListener('click', e => {
      if (e.target.closest('[data-lx]')) close();
      else if (e.target.closest('[data-lp]')) go(i - 1);
      else if (e.target.closest('[data-ln]')) go(i + 1);
      else if (e.target.closest('[data-ld]')) download(urls[i]);
    });
    document.body.appendChild(o);
    paint(false);
    watcher.observe(o, { attributes: true, attributeFilter: ['class'] });
    watcher.observe(document.body, { childList: true });
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => { // by now the portal's watcher, if the page has one, has added its history entry
      if (closed) return;
      if (history.state && history.state._modalGuard) { mode = 'app'; return; }
      try { history.pushState({ cfLight: true }, ''); mode = 'own'; window.addEventListener('popstate', onPop); } catch (_) { /* Back then simply cannot close it; the X still does */ }
    }, 0);
  }
  // Saves a photo into the phone's downloads. If the browser will not hand over the file, it is opened so it can be saved by hand.
  async function download(url) {
    const name = (decodeURIComponent((url.split('?')[0].split('/').pop() || '')) || 'ccpc-photo').replace(/[^\w.\-]+/g, '_');
    const file = /\.(jpe?g|png|gif|webp)$/i.test(name) ? name : name + '.jpg';
    try {
      const r = await fetch(url, { mode: 'cors' });
      if (!r.ok) throw new Error('x');
      const b = await r.blob(), a = document.createElement('a');
      a.href = URL.createObjectURL(b); a.download = file;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('Photo saved');
    } catch (e) {
      window.open(url, '_blank', 'noopener');
      toast('Opened in a new tab. Press and hold the photo to save it.');
    }
  }

  // ── uploads ────────────────────────────────────────────────────────────
  function shrink(file, maxSide) {
    if (file.type === 'image/gif') return Promise.resolve(file);
    return new Promise((done, bad) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(b => (b ? done(b) : bad(new Error('That photo could not be read.'))), 'image/jpeg', 0.8);
      };
      img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('That photo could not be read.')); };
      img.src = url;
    });
  }
  async function upload(kind, blob) {
    const r = await call('upload', { kind, type: blob.type, size: blob.size });
    const res = await fetch(r.url, { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob });
    if (!res.ok) throw new Error('The upload did not finish. Please try again.');
    return r.path;
  }

  // ── tagging people ─────────────────────────────────────────────────────
  // Type @ and a few letters of a name under any text box: a list of people opens, pick one and the name is put in
  // the text. Only names still in the text when it is sent are kept as tags. `up` opens the list above the box.
  function mentionable(ta, o = {}) {
    const picked = new Map((o.init || []).map(m => [m.id, m.name]));
    const api = {
      list: () => [...picked].filter(([, n]) => ta.value.toLowerCase().includes('@' + n.toLowerCase())).map(([id, name]) => ({ id, name })),
      reset: () => picked.clear(),
      insert: () => {
        const at = ta.selectionStart == null ? ta.value.length : ta.selectionStart, before = ta.value.slice(0, at);
        const lead = before && !/\s$/.test(before) ? ' ' : '';
        ta.setRangeText(lead + '@', at, ta.selectionEnd == null ? at : ta.selectionEnd, 'end');
        ta.focus();
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      },
    };
    if (!boot.can.mention) return api;
    if (o.wrap) { const w = document.createElement('div'); w.className = 'cf-mw'; ta.replaceWith(w); w.append(ta); }
    const host = ta.parentElement;
    host.classList.add('cf-mw');
    let pop = null, timer = 0, seq = 0, items = [], cur = 0;
    const close = () => { clearTimeout(timer); seq++; if (pop) { pop.remove(); pop = null; } items = []; };
    const query = () => {
      const upto = ta.value.slice(0, ta.selectionStart);
      const m = /(^|\s)@([^\s@][^\n@]{0,29})$/.exec(upto);
      return m ? { start: upto.length - m[2].length - 1, text: m[2].trim() } : null;
    };
    function paint(note) {
      if (!pop) { pop = document.createElement('div'); pop.className = 'cf-mpop ' + (o.up ? 'up' : 'dn'); pop.addEventListener('mousedown', e => e.preventDefault()); pop.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) choose(items[+b.dataset.i]); }); host.appendChild(pop); }
      pop.innerHTML = items.length
        ? items.map((p, i) => `<button type="button" class="cf-vrow${i === cur ? ' on' : ''}" data-i="${i}">${avatar(p, 36)}<span class="t"><b>${esc(p.name)}</b><small>${esc(p.sub)}</small></span></button>`).join('')
        : `<div class="cf-note">${esc(note || 'No one found.')}</div>`;
    }
    function choose(p) {
      const q = query();
      if (!p || !q) { close(); return; }
      ta.setRangeText('@' + p.name + ' ', q.start, ta.selectionStart, 'end');
      picked.set(p.id, p.name);
      close();
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus();
    }
    ta.addEventListener('input', () => {
      const q = query();
      if (!q || q.text.length < 2) { if (q && !pop) { items = []; paint('Keep typing a name…'); } else if (!q) close(); return; }
      clearTimeout(timer);
      const mine = ++seq;
      timer = setTimeout(async () => {
        try {
          const r = await call('mention_people', { q: q.text });
          if (mine !== seq) return;
          items = r.people; cur = 0; paint();
        } catch (e) { if (mine === seq) { items = []; paint(e.message); } }
      }, 220);
    });
    ta.addEventListener('keydown', e => {
      if (!pop || !items.length) { if (pop && e.key === 'Escape') close(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cur = (cur + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; paint(); }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(items[cur]); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    ta.addEventListener('blur', () => setTimeout(close, 150));
    return api;
  }

  // ── composer ───────────────────────────────────────────────────────────
  // The post box under a space's tabs (Class, Staff room): the same box as the popup, drawn in the page, with the
  // audience options (classes and sections, single people) open under the name instead of behind a button.
  function inlineBox(bodyHtml, footHtml, host) {
    const o = document.createElement('div');
    o.className = 'cf-card cf-inl';
    o.innerHTML = `<div class="cf-mb">${bodyHtml}</div><div class="cf-mf">${footHtml}</div>`;
    host.replaceChildren(o);
    return o;
  }
  function composer(edit, share, inline) {
    const files = [];
    const canFiles = !edit && !share;
    const make = inline ? (title, b, f) => inlineBox(b, f, inline.host) : sheet;
    const o = make(edit ? 'Edit post' : share ? 'Share post' : 'Create post',
      `<div class="cf-row">${avatar(boot.me, 42)}<div class="n"><b>${esc(boot.me.name)}</b><small>${boot.needs_approval ? 'Will appear after it is approved' : 'Will appear on the newsfeed now'}</small></div>
       </div>${!edit && !share ? (inline ? '<div class="cf-audin" data-audin></div>' : `<div class="cf-audline"><button type="button" class="cf-audbtn" data-aud title="Who can see this post">${icon('globe', 14)}<span>CCPC</span>${icon('chev', 12)}</button></div>`) : ''}
       <textarea rows="5" maxlength="5000" placeholder="${share ? 'Say something about this…' : 'What’s on your mind?'}">${edit ? esc(edit.body) : ''}</textarea>
       ${share ? `<div class="cf-rep"><b>${esc(share.author.name)}</b><div>${esc(String(share.body || '').slice(0, 280))}</div></div>` : ''}
       ${!canFiles && boot.can.mention ? `<div class="cf-row"><button type="button" class="cf-btn" data-tag>${icon('at', 18)} Tag people</button></div>` : ''}
       ${canFiles && boot.can.poll ? `<div class="cf-pb" data-pb hidden>
         <b>Poll choices</b><small style="color:var(--dim)">Your text above is the question.</small>
         <div data-opts style="display:flex;flex-direction:column;gap:6px"></div>
         <button type="button" class="cf-btn" data-addopt>+ Add a choice</button>
         <label><input type="checkbox" data-multi> Allow more than one answer</label>
         <label>Closes <select data-days><option value="0">Never</option><option value="1">After 1 day</option><option value="3">After 3 days</option><option value="7">After 7 days</option></select></label>
         <button type="button" class="cf-btn" data-nopoll>Remove poll</button></div>` : ''}
       ${canFiles ? `<div class="cf-prev"></div>
       <div class="cf-row">
         <label class="cf-btn">${icon('photo')} Photos<input type="file" accept="image/*" multiple hidden data-f="photo"></label>
         ${boot.can.video ? `<label class="cf-btn">${icon('video')} Video<input type="file" accept="video/mp4,video/webm,video/quicktime" hidden data-f="video"></label>` : ''}
         ${boot.can.poll ? `<button type="button" class="cf-btn" data-poll>${icon('poll', 18)} Poll</button>` : ''}
         ${boot.can.mention ? `<button type="button" class="cf-btn" data-tag>${icon('at', 18)} Tag people</button>` : ''}
       </div>
       <small style="color:var(--dim)">${boot.can.video ? `Video up to ${boot.video_max_mb} MB.` : 'For a video, paste a YouTube or Facebook link.'}</small>` : ''}
       <div class="cf-err" hidden></div>`,
      `<button type="button" class="cf-btn pri" data-go>${edit ? 'Save' : share ? 'Share' : 'Post'}</button>`);
    const ta = o.querySelector('textarea'), err = o.querySelector('.cf-err'), prev = o.querySelector('.cf-prev'), go = o.querySelector('[data-go]');
    const say = m => { err.textContent = m || ''; err.hidden = !m; };
    const tags = mentionable(ta, { init: edit && edit.mentions, wrap: true });
    const pb = o.querySelector('[data-pb]'), optBox = pb && pb.querySelector('[data-opts]');
    let pollOn = false;
    const optRow = (v, n) => `<div class="r"><input type="text" maxlength="100" placeholder="Choice ${n}" value="${esc(v || '')}" aria-label="Choice ${n}"><button type="button" data-rmopt aria-label="Remove choice">${icon('x', 16)}</button></div>`;
    const optCount = () => optBox.querySelectorAll('.r').length;
    function pollShow(on) {
      pollOn = on; pb.hidden = !on;
      const b = o.querySelector('[data-poll]'); if (b) b.classList.toggle('pri', on);
      if (on && !optCount()) { optBox.innerHTML = optRow('', 1) + optRow('', 2); optBox.querySelector('input').focus(); }
    }
    let aud = inline ? Object.assign(CCPC_AUD(), { mode: 'selective', staff: inline.kind === 'staff' }) : CCPC_AUD();   // who can see the new post: CCPC, or classes / clubs / staff / single people
    if (inline && !edit && !share) audienceSheet(aud, a => { aud = a; }, { host: o.querySelector('[data-audin]'), kind: inline.kind });
    function draw() {
      prev.innerHTML = files.map((f, i) => `<div>${f.kind === 'video' ? `<video src="${f.url}" muted></video>` : `<img src="${f.url}" alt="">`}<button type="button" data-rm="${i}" aria-label="Remove">${icon('x', 16)}</button></div>`).join('');
    }
    o.addEventListener('change', e => {
      const kind = e.target.dataset && e.target.dataset.f;
      if (!kind) return;
      say('');
      for (const file of e.target.files) {
        if (kind === 'video') {
          if (file.size > boot.video_max_mb * 1048576) { say(`The video must be under ${boot.video_max_mb} MB.`); continue; }
          const at = files.findIndex(f => f.kind === 'video');
          if (at >= 0) files.splice(at, 1);
        } else if (files.filter(f => f.kind === 'photo').length >= boot.max_photos) { say(`A post can have up to ${boot.max_photos} photos.`); break; }
        files.push({ kind, file, url: URL.createObjectURL(file) });
      }
      e.target.value = '';
      draw();
    });
    o.addEventListener('click', async e => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { files.splice(+rm.dataset.rm, 1); draw(); return; }
      if (e.target.closest('[data-tag]')) { tags.insert(); return; }
      if (e.target.closest('[data-poll]')) { pollShow(!pollOn); return; }
      if (e.target.closest('[data-nopoll]')) { pollShow(false); return; }
      if (e.target.closest('[data-addopt]')) {
        if (optCount() >= 8) { say('A poll can have up to 8 choices.'); return; }
        optBox.insertAdjacentHTML('beforeend', optRow('', optCount() + 1)); optBox.lastElementChild.querySelector('input').focus(); return;
      }
      const rmo = e.target.closest('[data-rmopt]');
      if (rmo) { if (optCount() <= 2) { say('A poll needs at least two choices.'); return; } rmo.closest('.r').remove(); return; }
      const ab = e.target.closest('[data-aud]');
      if (ab) {
        audienceSheet(aud, a => {
          aud = a;
          ab.classList.toggle('sel', a.mode === 'selective');
          ab.innerHTML = `${icon(a.mode === 'selective' ? 'lock' : 'globe', 14)}<span>${esc(audText(a))}</span>${icon('chev', 12)}`;
        });
        return;
      }
      if (!e.target.closest('[data-go]') || go.disabled) return;
      say('');
      if (!ta.value.trim() && !files.length && !share && !edit) { say('Write something or add a photo first.'); return; }
      let poll = null;
      if (pollOn) {
        if (!ta.value.trim()) { say('Write the question for your poll.'); return; }
        const opts = [...optBox.querySelectorAll('input')].map(x => x.value.trim()).filter(Boolean);
        if (new Set(opts.map(x => x.toLowerCase())).size < 2) { say('A poll needs at least two different choices.'); return; }
        poll = { options: opts, multiple: pb.querySelector('[data-multi]').checked, days: +pb.querySelector('[data-days]').value };
      }
      go.disabled = true;
      try {
        let r;
        if (edit) r = await call('edit', { id: edit.id, body: ta.value, mentions: tags.list() });
        else {
          const photos = []; let video = null;
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            go.textContent = `Uploading ${i + 1} of ${files.length}…`;
            if (!f.path) f.path = await upload(f.kind, f.kind === 'photo' ? await shrink(f.file, 1600) : f.file);
            if (f.kind === 'video') video = f.path; else photos.push(f.path);
          }
          go.textContent = 'Posting…';
          r = await call('create', { body: ta.value, mentions: tags.list(), photos, video_path: video, share_of: share ? share.id : null, ...(poll ? { poll } : {}), ...(aud.mode === 'selective' ? { audience: aud } : {}) });
        }
        o.remove();
        toast(r.post.status === 'pending' ? 'Sent. It will appear after it is approved.' : edit ? 'Saved.' : 'Posted.');
        if (inline) go_(view); else go_(r.post.status === 'pending' ? 'user' : view === 'saved' || view === 'controls' ? 'feed' : view, r.post.status === 'pending' ? null : viewArg);
      } catch (x) {
        say(x.message);
        go.disabled = false; go.textContent = edit ? 'Save' : share ? 'Share' : 'Post';
      }
    });
    if (!phone && !inline) ta.focus();
  }


  // ── who can see a post ────────────────────────────────────────────────
  // CCPC (everyone signed in) or "only some people": classes and sections, clubs, the staff, single people.
  let audOpts = null;
  const audienceOptions = async () => (audOpts = audOpts || await call('audience_options'));
  const CCPC_AUD = () => ({ mode: 'ccpc', classes: [], clubs: [], staff: false, people: [] });
  function audText(a) {
    if (!a || a.mode !== 'selective') return 'CCPC';
    const parts = [
      ...(a.classes || []).map(c => `Class ${c.class}${c.section ? ' ' + c.section : ''}`),
      ...(a.clubs || []).map(c => c.label),
      ...(a.staff ? ['Staff'] : []),
      ...((a.people || []).length ? [`${a.people.length} ${a.people.length === 1 ? 'person' : 'people'}`] : []),
    ];
    return parts.length > 2 ? `${parts.slice(0, 2).join(', ')} +${parts.length - 2}` : parts.join(', ') || 'Choose who';
  }
  // The picker. `current` is the audience now; `done(newAudience)` runs when the person presses Done.
  // `inline` ({ host, kind }) draws it in the page instead of a popup, for Class or Staff room, and reports every change.
  function audienceSheet(current, done, inline) {
    const st = Object.assign(CCPC_AUD(), JSON.parse(JSON.stringify(current || {})));
    ['classes', 'clubs', 'people'].forEach(k => { if (!Array.isArray(st[k])) st[k] = []; });
    if (inline) { st.mode = 'selective'; st.clubs = []; if (inline.kind === 'staff') st.staff = true; else st.staff = false; }
    let opt = null, found = [], busy = 0;
    let o, body;
    if (inline) { o = document.createElement('div'); inline.host.replaceChildren(o); body = o; body.innerHTML = '<div class="cf-note" style="padding:0">Loading…</div>'; }
    else { o = sheet('Who can see this post?', '<div class="cf-note" style="padding:0">Loading…</div>', '<button type="button" class="cf-btn" data-x>Cancel</button><button type="button" class="cf-btn pri" data-done>Done</button>'); body = o.querySelector('.cf-mb'); }
    const sel = () => st.mode === 'selective';
    const hasClass = (c, sec) => st.classes.some(x => x.class === c && (x.section || '') === (sec || ''));
    const toggleClass = (c, sec) => {
      const i = st.classes.findIndex(x => x.class === c && (x.section || '') === (sec || ''));
      if (i >= 0) { st.classes.splice(i, 1); return; }
      // the whole class and one of its sections never stay together
      st.classes = st.classes.filter(x => x.class !== c || (sec ? (x.section || '') !== '' : false));
      st.classes.push({ class: c, section: sec || '' });
    };
    const clubKey = c => `${c.club_id}|${c.branch_id == null ? '' : c.branch_id}`;
    function draw() {
      const byClass = new Map();
      (opt.classes || []).forEach(c => { if (!byClass.has(c.class)) byClass.set(c.class, []); if (c.section) byClass.get(c.class).push(c.section); });
      const chosenClasses = new Set(st.classes.map(c => c.class));
      body.innerHTML = `<div class="cf-aud${inline ? ' cf-audinl' : ''}">
        ${inline ? `<div class="cf-audhead"><b>${inline.kind === 'staff' ? 'Staff room' : 'Class'}</b><small>${inline.kind === 'staff' ? 'Seen by all teachers and staff. You can also add single people.' : 'Choose the classes and sections that will see this post.'}</small></div>` : `<button type="button" class="cf-audcard${sel() ? '' : ' on'}" data-mode="ccpc"><i>${icon('globe')}</i><span><b>CCPC</b><small>Everyone signed in to the portal</small></span><em></em></button>
        <button type="button" class="cf-audcard${sel() ? ' on' : ''}" data-mode="selective"><i>${icon('lock')}</i><span><b>Only some people</b><small>Pick classes, clubs${opt.staff ? ', staff or single people' : ''}</small></span><em></em></button>`}
        ${sel() ? `<div class="cf-audopts">
          ${byClass.size && (!inline || inline.kind === 'class') ? `<div class="cf-audgrp"><h5>${opt.people ? 'Classes' : 'Your class'}</h5><div class="cf-chips">${[...byClass.keys()].map(c => `<button type="button" class="${chosenClasses.has(c) ? 'on' : ''}" data-class="${esc(c)}">${esc(c)}</button>`).join('')}</div>
            ${[...chosenClasses].map(c => `<div class="cf-secs"><small>${esc(c)}: all sections, or only some</small><div class="cf-chips"><button type="button" class="${hasClass(c, '') ? 'on' : ''}" data-sec="${esc(c)}|">All sections</button>${(byClass.get(c) || []).map(x => `<button type="button" class="${hasClass(c, x) ? 'on' : ''}" data-sec="${esc(c)}|${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`).join('')}</div>` : ''}
          ${!inline && (opt.clubs || []).length ? `<div class="cf-audgrp"><h5>Clubs</h5><div class="cf-chips">${opt.clubs.map(c => `<button type="button" class="${st.clubs.some(x => clubKey(x) === clubKey(c)) ? 'on' : ''}" data-club="${esc(clubKey(c))}">${esc(c.label)}</button>`).join('')}</div></div>` : ''}
          ${!inline && opt.staff ? `<div class="cf-audgrp"><h5>Staff</h5><div class="cf-chips"><button type="button" class="${st.staff ? 'on' : ''}" data-staff>All teachers and staff</button></div></div>` : ''}
          ${opt.people ? `<div class="cf-audgrp"><h5>Single people <u>student ID, class + section + roll, or a name</u></h5>
            ${st.people.length ? `<div class="cf-chips" style="margin-bottom:8px">${st.people.map(p => `<span class="cf-pill">${esc(p.name)}<button type="button" data-rmp="${esc(p.id)}" aria-label="Remove">${icon('x', 14)}</button></span>`).join('')}</div>` : ''}
            <div class="cf-audfind">${icon('search', 18)}<input type="search" placeholder="Search a person…" autocomplete="off" name="cf-aud-find" spellcheck="false"></div>
            <div class="cf-audres" ${found.length ? '' : 'hidden'}>${found.map(p => `<button type="button" data-addp="${esc(p.id)}">${avatar(p, 34)}<span><b>${esc(p.name)}</b><small>${esc(p.sub || '')}</small></span></button>`).join('')}</div></div>` : ''}
        </div>` : ''}
      </div>`;
      if (inline) done(st);
    }
    audienceOptions().then(r => {
      opt = r;
      // a student's own class is chosen to begin with
      if (inline && inline.kind === 'class' && boot.me.kind === 'student' && !st.classes.length && (opt.classes || [])[0]) st.classes.push({ class: opt.classes[0].class, section: '' });
      draw();
    }, x => { body.innerHTML = `<div class="cf-err">${esc(x.message)}</div>`; });
    let timer = null;
    o.addEventListener('input', e => {
      if (!e.target.matches('.cf-audfind input')) return;
      clearTimeout(timer);
      const q = e.target.value.trim(), mine = ++busy;
      timer = setTimeout(async () => {
        if (q.length < 2) { found = []; const box = body.querySelector('.cf-audres'); if (box) box.hidden = true; return; }
        try {
          const r = await call('audience_people', { q });
          if (mine !== busy) return;
          found = r.people || [];
          const keep = e.target.value; draw();
          const inp = body.querySelector('.cf-audfind input'); if (inp) { inp.value = keep; inp.focus(); }
        } catch (x) { /* the list simply stays as it was */ }
      }, 280);
    });
    o.addEventListener('click', e => {
      if (!opt) return;
      const t = e.target;
      const m = t.closest('[data-mode]'); if (m) { st.mode = m.dataset.mode; draw(); return; }
      const c = t.closest('[data-class]');
      if (c) {
        const name = c.dataset.class;
        if (st.classes.some(x => x.class === name)) st.classes = st.classes.filter(x => x.class !== name); else st.classes.push({ class: name, section: '' });
        draw(); return;
      }
      const sc = t.closest('[data-sec]'); if (sc) { const [cls, sec] = sc.dataset.sec.split('|'); toggleClass(cls, sec); if (!st.classes.some(x => x.class === cls)) st.classes.push({ class: cls, section: '' }); draw(); return; }
      const cl = t.closest('[data-club]');
      if (cl) { const club = opt.clubs.find(x => clubKey(x) === cl.dataset.club); const i = st.clubs.findIndex(x => clubKey(x) === cl.dataset.club); if (i >= 0) st.clubs.splice(i, 1); else if (club) st.clubs.push({ club_id: club.club_id, branch_id: club.branch_id, label: club.label }); draw(); return; }
      if (t.closest('[data-staff]')) { st.staff = !st.staff; draw(); return; }
      const rp = t.closest('[data-rmp]'); if (rp) { st.people = st.people.filter(p => String(p.id) !== rp.dataset.rmp); draw(); return; }
      const ap = t.closest('[data-addp]'); if (ap) { const p = found.find(x => String(x.id) === ap.dataset.addp); if (p && !st.people.some(x => String(x.id) === String(p.id))) st.people.push({ id: p.id, name: p.name, sub: p.sub }); found = []; draw(); return; }
      if (t.closest('[data-done]')) {
        if (sel() && !st.classes.length && !st.clubs.length && !st.staff && !st.people.length) { toast('Choose at least one class, club or person, or pick CCPC.'); return; }
        o.remove(); done(sel() ? st : CCPC_AUD());
      }
    });
  }
  // Change the audience of a post that is already on the screen (the author and an Admin).
  function audienceEdit(id) {
    const p = posts.get(id);
    if (!p || !p.can.audience) return;
    audienceSheet(p.audience || CCPC_AUD(), async aud => {
      try {
        const r = await call('set_audience', { id, audience: aud });
        toast('Saved. This post is now for: ' + audText(aud));
        const el = root.querySelector(`.cf-post[data-id="${id}"]`);
        if (el && r.post) { posts.set(id, r.post); const tmp = document.createElement('div'); tmp.innerHTML = postHtml(r.post); el.replaceWith(tmp.firstElementChild); }
      } catch (x) { fail(x); }
    });
  }
  const audChip = p => {
    const lim = p.audience_label && p.audience_label !== 'CCPC';
    const inner = `${icon(lim ? 'lock' : 'globe', 13)}${esc(lim ? p.audience_label : 'CCPC')}`;
    return p.can && p.can.audience ? `<span>·</span><button type="button" class="cf-audchip" data-do="audience" title="Who can see this post">${inner}</button>` : `<span>·</span><span class="cf-audchip" title="Who can see this post">${inner}</span>`;
  };

  // ── posts ──────────────────────────────────────────────────────────────
  function mediaHtml(p) {
    let h = '';
    const n = p.photos.length;
    if (n) h += `<div class="cf-grid n${Math.min(n, 4)}">${p.photos.slice(0, 4).map((x, i) => `<button type="button" data-photo="${esc(x.url)}" aria-label="Open photo"><img src="${esc(x.url)}" alt="" loading="lazy">${i === 3 && n > 4 ? `<span class="more">+${n - 4}</span>` : ''}</button>`).join('')}</div>`;
    if (p.video) h += `<video class="cf-video" src="${esc(p.video)}" controls preload="metadata" playsinline></video>`;
    const yt = !n && !p.video ? youtubeId(p.body) : null;
    if (yt) h += `<button type="button" class="cf-yt" data-yt="${yt}" aria-label="Play video"><img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" alt="" loading="lazy"><span></span></button>`;
    return h;
  }
  function headHtml(author, at, extra, menu, eye) {
    return `<div class="cf-head"><button type="button" data-person="${esc(author.id)}" aria-label="Open profile">${avatar(author, 38)}</button>
      <div class="cf-who"><button type="button" data-person="${esc(author.id)}"><b>${esc(author.name)}</b></button><small>${esc(author.sub)}<span>·</span>${esc(ago(at))}${extra || ''}</small></div>
      ${eye || ''}${menu ? `<button type="button" class="cf-dots" data-do="menu" aria-label="More options">${icon('more')}</button>` : ''}</div>`;
  }
  // The seen count sits in the top right corner of the post, next to the menu, so it takes no row of its own.
  // Everyone sees the count of their own posts; only an Admin can open the list of names.
  function eyeHtml(p) {
    if (p.views == null) return '';
    return boot.admin ? `<button type="button" class="cf-eye" data-do="viewers" title="Seen by ${p.views}">${icon('eye', 15)}${p.views}</button>` : `<span class="cf-eye" title="Seen by ${p.views}">${icon('eye', 15)}${p.views}</span>`;
  }
  function countsHtml(p) {
    const top = Object.entries(p.reactions).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => rx(k)[0]).join('');
    if (!p.total && !p.comments) return '';
    return `<span>${p.total ? `<button type="button" class="cf-rx" data-do="reactors" title="See who reacted">${top} ${p.total}</button>` : ''}</span><span>${p.comments ? `<span class="cf-cc" title="${p.comments} comment${p.comments === 1 ? '' : 's'}" aria-label="${p.comments} comment${p.comments === 1 ? '' : 's'}">${icon('comment', 14)}${p.comments}</span>` : ''}</span>`;
  }
  function noticeHtml(p) {
    return `<article class="cf-card cf-club" data-id="${esc(p.id)}">
      <div class="cf-clubtag">${p.club.badge ? `<img src="${esc(p.club.badge)}" alt="" onerror="this.remove()">` : ''}<span><b>${esc(p.club.name)}</b>${p.club.branch ? ` · ${esc(p.club.branch)}` : ''}</span><em>Club notice</em></div>
      ${headHtml(p.author, p.at)}
      <div class="cf-body">${linkify(p.body)}</div>
      ${p.waiting ? `<div class="cf-status" style="margin-top:0">${p.waiting.review ? 'This post is waiting for your approval.' : 'Waiting for your club teacher’s approval. Only you and the approvers can see it.'}</div>
      <div class="cf-review">${p.waiting.review ? `<button type="button" class="cf-btn pri" data-clubok="${esc(p.waiting.id)}">Approve</button><button type="button" class="cf-btn" data-clubno="${esc(p.waiting.id)}">Reject</button>` : `<button type="button" class="cf-btn" data-clubno="${esc(p.waiting.id)}">Withdraw</button>`}</div>` : ''}
    </article>`;
  }
  // The box for writing to a club branch. Drawn only for people who may write in one.
  function clubComposer(main, mySeq) {
    const slot = document.createElement('div');
    slot.style.display = 'contents';
    main.appendChild(slot);
    call('club_targets').then(r => {
      if (mySeq !== seq || !r.targets || !r.targets.length) return;
      const t = r.targets;
      slot.innerHTML = `<form class="cf-card cf-clubform">
        ${t.length > 1 ? `<label><span>Post in</span><select>${t.map((x, i) => `<option value="${i}">${esc(x.label)}</option>`).join('')}</select></label>` : `<p>Posting in <b>${esc(t[0].label)}</b></p>`}
        <textarea rows="2" maxlength="5000" placeholder="Write to your club…" aria-label="Your club post"></textarea>
        <div><button type="submit" class="cf-btn pri">Post</button></div>
      </form>`;
      const f = slot.firstElementChild, btn = f.querySelector('button');
      f.addEventListener('submit', async e => {
        e.preventDefault();
        const body = f.querySelector('textarea').value.trim();
        if (!body || btn.disabled) return;
        const to = t[t.length > 1 ? +f.querySelector('select').value : 0];
        btn.disabled = true;
        try {
          const res = await call('club_post', { club_id: to.club_id, branch_id: to.branch_id, body });
          toast(res.waiting ? 'Sent to your club teacher for approval.' : 'Posted.');
          go_('club');
        } catch (x) { btn.disabled = false; fail(x); }
      });
    }, () => {});
  }
  function classHtml(p) {
    const n = p.klass.replies;
    return `<article class="cf-card cf-club" data-id="${esc(p.id)}">
      <div class="cf-clubtag"><span><b>${esc(p.klass.name)}</b></span><em>Class post</em></div>
      ${headHtml(p.author, p.at)}
      ${p.body ? `<div class="cf-body">${linkify(p.body)}</div>` : '<div style="height:10px"></div>'}
      ${mediaHtml(p)}
      ${opts.spaces && opts.spaces.openPost ? `<div class="cf-acts"><button type="button" class="cf-act" data-classpost="${esc(p.klass.id)}">${icon('comment')}${n ? `${n} repl${n === 1 ? 'y' : 'ies'}` : 'Reply'}</button></div>` : ''}
    </article>`;
  }
  // A poll under a post: each choice is a bar with its share of the voters; tapping votes (tap again to take it back).
  function closesText(iso) {
    const ms = new Date(iso) - Date.now();
    if (ms <= 0) return 'closed';
    if (ms < 3600e3) return 'in ' + Math.max(1, Math.round(ms / 60e3)) + ' min';
    if (ms < 86400e3) return 'in ' + Math.round(ms / 3600e3) + ' h';
    return 'in ' + Math.round(ms / 86400e3) + ' d';
  }
  function pollHtml(p) {
    const q = p.poll;
    if (!q) return '';
    const can = boot.can.poll && !q.closed && p.status === 'approved';
    const rows = q.options.map(o => {
      const on = q.mine.includes(o.id), pc = q.voters ? Math.round(o.votes * 100 / q.voters) : 0;
      return `<button type="button" class="cf-po${on ? ' on' : ''}" data-vote="${esc(o.id)}"${can ? '' : ' disabled'} aria-pressed="${on}"><i class="bar" style="width:${pc}%"></i><span class="ck">${on ? icon('tick', 14) : ''}</span><span class="tx">${esc(o.text)}</span><span class="nn">${o.votes} · ${pc}%</span></button>`;
    }).join('');
    const state = q.closed ? 'Poll closed' : q.closes_at ? 'Closes ' + closesText(q.closes_at) : 'Open';
    return `<div class="cf-poll${q.multiple ? ' multi' : ''}">${rows}<div class="foot"><span>${q.voters} ${q.voters === 1 ? 'person' : 'people'} voted · ${state}${q.multiple && !q.closed ? ' · choose any' : ''}</span>${q.can_see_voters && q.voters ? '<button type="button" data-pollact="voters">See who voted</button>' : ''}${q.can_close ? '<button type="button" data-pollact="close">Close poll</button>' : ''}</div></div>`;
  }
  function redrawPoll(id) {
    const el = root.querySelector(`.cf-post[data-id="${id}"] .cf-poll`), p = posts.get(id);
    if (el && p) el.outerHTML = pollHtml(p);
  }
  async function castVote(id, optionId) {
    const p = posts.get(id), el = root.querySelector(`.cf-post[data-id="${id}"] .cf-poll`);
    if (!p || !p.poll || !el) return;
    const had = p.poll.mine.includes(optionId);
    const next = p.poll.multiple ? (had ? p.poll.mine.filter(x => x !== optionId) : [...p.poll.mine, optionId]) : (had ? [] : [optionId]);
    el.classList.add('busy');
    try { const r = await call('vote', { id, options: next }); p.poll = r.poll; } catch (e) { fail(e); }
    redrawPoll(id);
  }
  async function votersSheet(id) {
    try {
      const r = await call('poll_voters', { id });
      sheet('Who voted', r.options.map(o => `<div style="font-weight:600;margin:10px 0 2px">${esc(o.text)} <span style="color:var(--dim);font-weight:400">· ${o.total}</span></div>${o.people.length ? o.people.map(v => `<div class="cf-vrow">${avatar(v, 36)}<div class="t"><b>${esc(v.name)}</b><small>${esc(v.sub)}</small></div></div>`).join('') : '<div class="cf-note" style="padding:4px 0">No votes</div>'}`).join(''));
    } catch (e) { fail(e); }
  }
  function postHtml(p) {
    if (p.club) return noticeHtml(p);
    if (p.klass) return classHtml(p);
    posts.set(p.id, p);
    const extra = (p.edited ? '<span>· Edited</span>' : '') + (p.is_pinned ? `<span>·</span>${icon('pin', 13)}` : '') + (p.is_public ? `<span>·</span>${icon('globe', 13)}` : '') + (p.status === 'approved' ? audChip(p) : '');
    const approved = p.status === 'approved';
    const mine = p.mine ? rx(p.mine) : null;
    let inner = '';
    if (p.share) inner = p.share.gone
      ? '<div class="cf-shared"><div class="cf-note" style="padding-top:0">The shared post is no longer available.</div></div>'
      : `<div class="cf-shared">${headHtml(p.share.author, p.share.at)}<div class="cf-body">${linkify(p.share.body, p.share.mentions)}</div>${mediaHtml(p.share)}</div>`;
    return `<article class="cf-card cf-post" data-id="${p.id}">
      ${headHtml(p.author, p.at, extra, true, eyeHtml(p))}
      ${p.body ? `<div class="cf-body${p.body.length < 90 && !p.photos.length && !p.video && !p.share ? ' big' : ''}">${linkify(p.body, p.mentions)}</div>` : '<div style="height:10px"></div>'}
      ${mediaHtml(p)}${pollHtml(p)}${inner}
      ${p.status === 'pending' ? `<div class="cf-status" style="margin-top:10px">${p.can.review ? 'This post is waiting for your approval.' : 'Waiting for approval. Only you and the approvers can see it.'}</div>` : ''}
      ${p.status === 'rejected' ? `<div class="cf-status no" style="margin-top:10px">Not approved${p.reject_reason ? ': ' + esc(p.reject_reason) : '.'}</div>` : ''}
      ${p.can.review ? `<div class="cf-review"><button type="button" class="cf-btn pri" data-do="approve">Approve</button>${p.status === 'pending' ? '<button type="button" class="cf-btn" data-do="reject">Reject</button>' : ''}</div>` : ''}
      ${approved ? `<div class="cf-acts">
        <div class="cf-counts">${countsHtml(p)}</div>
        ${boot.can.react ? `<div class="cf-likewrap"><div class="cf-picker">${Object.entries(REACT).map(([k, v]) => `<button type="button" data-react="${k}" aria-label="${v[1]}" title="${v[1]}">${v[0]}</button>`).join('')}${recentRx().map(k => `<button type="button" data-react="${esc(k)}" aria-label="Reaction ${esc(k)}">${esc(k)}</button>`).join('')}<button type="button" class="cf-more" data-rxmore aria-label="Choose any emoji from the keyboard" title="Any emoji">+</button>
            <form class="cf-rxin" hidden><input type="text" maxlength="24" enterkeyhint="done" autocomplete="off" placeholder="Type or paste an emoji" aria-label="Your own reaction"><button type="submit">React</button></form></div>
          <button type="button" class="cf-act${mine ? ' on' : ''}" data-do="like" aria-haspopup="true" title="Click to like. Press and hold for more reactions.">${mine ? `<span>${mine[0]}</span>${mine[1]}` : `${icon('thumb')}Like`}</button></div>` : ''}
        <button type="button" class="cf-act" data-do="comments">${icon('comment')}Comment</button>
        ${(boot.can.share && boot.can.post) || (p.is_public && p.status === 'approved') ? `<button type="button" class="cf-act" data-do="share">${icon('share')}Share</button>` : ''}
      </div>
      <div class="cf-comments" hidden></div>` : ''}
    </article>`;
  }
  function redrawPost(id) {
    const el = root.querySelector(`.cf-post[data-id="${id}"]`), p = posts.get(id);
    if (!el || !p) return;
    el.querySelector('.cf-counts').innerHTML = countsHtml(p);
    const b = el.querySelector('[data-do=like]');
    if (b) {
      const m = p.mine ? rx(p.mine) : null;
      b.classList.toggle('on', !!m);
      b.innerHTML = m ? `<span>${m[0]}</span>${m[1]}` : `${icon('thumb')}Like`;
    }
  }
  async function react(id, kind) {
    const p = posts.get(id);
    const before = { mine: p.mine, total: p.total, reactions: { ...p.reactions } };
    const next = p.mine === kind ? null : kind;
    if (next) rememberRx(next);
    if (p.mine) { if (!--p.reactions[p.mine]) delete p.reactions[p.mine]; p.total--; }
    if (next) { p.reactions[next] = (p.reactions[next] || 0) + 1; p.total++; }
    p.mine = next;
    redrawPost(id);
    try { await call('react', { id, kind: next }); } catch (e) { Object.assign(p, before); redrawPost(id); fail(e); }
  }

  // ── comments ───────────────────────────────────────────────────────────
  function commentHtml(c) {
    return `<div class="cf-c${c.parent ? ' re' : ''}" data-c="${c.id}"><button type="button" class="cf-cp" data-person="${esc(c.author.id)}" aria-label="Open the profile of ${esc(c.author.name)}">${avatar(c.author, c.parent ? 28 : 34)}</button><div style="min-width:0"><div class="b"><button type="button" class="cf-cn" data-person="${esc(c.author.id)}"><b>${esc(c.author.name)}</b></button>${linkify(c.body, c.mentions)}</div>
      <div class="m"><span>${esc(ago(c.at))}</span>${boot.can.comment ? `<button type="button" data-do="reply" data-cid="${c.id}" data-name="${esc(c.author.name)}">Reply</button>` : ''}
      ${c.can_delete ? `<button type="button" data-do="uncomment" data-cid="${c.id}">Delete</button>` : ''}
      ${c.author.id !== boot.me.id ? `<button type="button" data-do="report-comment" data-cid="${c.id}">Report</button>` : ''}</div></div></div>`;
  }
  async function loadComments(card) {
    const box = card.querySelector('.cf-comments');
    box.hidden = false;
    if (!box.innerHTML) box.innerHTML = '<div class="cf-note">Loading…</div>';
    try {
      const r = await call('comments', { id: card.dataset.id });
      const top = r.comments.filter(c => !c.parent);
      box.innerHTML = top.map(c => commentHtml(c) + r.comments.filter(x => x.parent === c.id).map(commentHtml).join('')).join('')
        + (boot.can.comment ? `<div class="cf-note" data-replying hidden style="padding:0"></div><div class="cf-cin">${avatar(boot.me, 34)}<textarea rows="1" maxlength="2000" enterkeyhint="send" placeholder="Write a comment…"></textarea>${boot.can.mention ? `<button type="button" class="cf-btn cf-tagbtn" data-do="tag" aria-label="Tag someone" title="Tag someone">${icon('at', 18)}</button>` : ''}<button type="button" class="cf-btn pri" data-do="send">Send</button></div>` : '');
      const cta = box.querySelector('.cf-cin textarea');
      box._tags = cta ? mentionable(cta, { up: true }) : null;
      const p = posts.get(card.dataset.id);
      p.comments = r.comments.length;
      redrawPost(p.id);
    } catch (e) { box.innerHTML = `<div class="cf-err">${esc(e.message)}</div>`; }
  }

  // Who reacted: a small floating list that opens from the reaction count under a post (on a computer it opens when the
  // pointer rests on the count; a tap or click opens it too). On a phone it is a sheet.
  let rxPop = null, rxTimer = 0, rxAnchor = null;
  function closeReactors() { clearTimeout(rxTimer); if (rxPop) { rxPop.remove(); rxPop = null; } rxAnchor = null; }
  function reactorsHtml(list) {
    const kinds = [...new Set(list.map(v => v.reaction))].sort((a, b) => list.filter(v => v.reaction === b).length - list.filter(v => v.reaction === a).length);
    return `<div class="cf-rxtabs"><button type="button" class="on" data-rk="">All ${list.length}</button>${kinds.map(k => `<button type="button" data-rk="${k}" title="${esc(rx(k)[1])}">${rx(k)[0]} ${list.filter(v => v.reaction === k).length}</button>`).join('')}</div><div class="cf-rxlist"></div>`;
  }
  function reactorsWire(box, list, after, close) {
    const rows = box.querySelector('.cf-rxlist');
    const paint = kind => {
      const show = list.filter(v => !kind || v.reaction === kind);
      rows.innerHTML = show.map(v => `<div class="cf-vrow">${v.id ? `<button type="button" data-rperson="${esc(v.id)}" aria-label="Open the profile of ${esc(v.name)}">${avatar(v, 36)}</button><div class="t"><button type="button" data-rperson="${esc(v.id)}" style="text-align:left"><b>${esc(v.name)}</b></button>` : `${avatar(v, 36)}<div class="t"><b>${esc(v.name)}</b>`}<small>${esc(v.sub)}</small></div><span class="e" title="${esc(rx(v.reaction)[1])}">${esc(rx(v.reaction)[0])}</span></div>`).join('');
      if (after) after();
    };
    box.addEventListener('click', e => {
      const who = e.target.closest('[data-rperson]');
      if (who) { close(); if (!openOwn(who.dataset.rperson)) go_('user', who.dataset.rperson); return; }
      const b = e.target.closest('[data-rk]');
      if (!b) return;
      box.querySelectorAll('[data-rk]').forEach(x => x.classList.toggle('on', x === b));
      paint(b.dataset.rk);
    });
    paint('');
  }
  async function reactorsOpen(id, anchor) {
    closeReactors();
    if (phone) {
      const o = sheet('Reactions', '<div class="cf-note" style="padding:0">Loading…</div>');
      const box = o.querySelector('.cf-mb');
      try {
        const list = (await call('reactors', { id })).reactors;
        if (!list.length) { box.innerHTML = '<div class="cf-note" style="padding:0">No reactions yet.</div>'; return; }
        box.innerHTML = reactorsHtml(list);
        reactorsWire(box, list, null, () => o.remove());
      } catch (e) { box.innerHTML = `<div class="cf-err">${esc(e.message)}</div>`; }
      return;
    }
    const pop = document.createElement('div');
    pop.className = 'cf cf-pop';
    pop.innerHTML = '<div class="cf-note" style="padding:12px">Loading…</div>';
    document.body.appendChild(pop);
    rxPop = pop; rxAnchor = anchor;
    const place = () => {
      if (!anchor.isConnected) { closeReactors(); return; }
      const r = anchor.getBoundingClientRect(), w = pop.offsetWidth || 320, h = pop.offsetHeight || 120;
      pop.style.left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8) + 'px';
      pop.style.top = (r.top - h - 6 >= 8 ? r.top - h - 6 : Math.min(r.bottom + 6, window.innerHeight - h - 8)) + 'px';
    };
    place();
    try {
      const list = (await call('reactors', { id })).reactors;
      if (rxPop !== pop) return;
      if (!list.length) { pop.innerHTML = '<div class="cf-note" style="padding:12px">No reactions yet.</div>'; place(); return; }
      pop.innerHTML = reactorsHtml(list);
      reactorsWire(pop, list, place, closeReactors);
      place();
    } catch (e) { if (rxPop === pop) { pop.innerHTML = `<div class="cf-err" style="padding:12px">${esc(e.message)}</div>`; place(); } }
  }
  const canHover = () => window.matchMedia && window.matchMedia('(hover: hover)').matches;
  function onRxOver(e) {
    const b = !phone && canHover() && e.target.closest && e.target.closest('[data-do="reactors"]');
    if (!b) return;
    clearTimeout(rxTimer);
    if (rxAnchor === b) return;
    const card = b.closest('.cf-post');
    if (card) rxTimer = setTimeout(() => reactorsOpen(card.dataset.id, b), 350);
  }
  function onRxOut(e) {
    if (!canHover()) return;
    const from = e.target.closest && e.target.closest('[data-do="reactors"]');
    if (!from) { clearTimeout(rxTimer); return; }
    const to = e.relatedTarget;
    if (to && rxPop && rxPop.contains(to)) return;
    clearTimeout(rxTimer);
    rxTimer = setTimeout(() => { if (rxPop && !rxPop.matches(':hover')) closeReactors(); }, 300);
  }
  document.addEventListener('mouseout', e => {
    if (rxPop && rxPop.contains(e.target) && !(e.relatedTarget && (rxPop.contains(e.relatedTarget) || (rxAnchor && rxAnchor.contains(e.relatedTarget))))) { clearTimeout(rxTimer); rxTimer = setTimeout(() => closeReactors(), 300); }
  });
  document.addEventListener('mousedown', e => { if (rxPop && !rxPop.contains(e.target) && !(rxAnchor && rxAnchor.contains(e.target))) closeReactors(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeReactors(); });
  window.addEventListener('scroll', () => { if (rxPop) closeReactors(); }, true);

  async function viewersSheet(id) {
    const o = sheet('Seen by', '<div class="cf-note" style="padding:0">Loading…</div>');
    const box = o.querySelector('.cf-mb');
    let all;
    try { all = (await call('viewers', { id })).viewers; } catch (e) { box.innerHTML = `<div class="cf-err">${esc(e.message)}</div>`; return; }
    if (!all.length) { box.innerHTML = '<div class="cf-note" style="padding:0">Nobody else has seen this post yet. Counting started when this feature was added.</div>'; return; }
    const n = k => all.filter(v => v.kind === k).length;
    box.innerHTML = `<div class="cf-vchips"><button type="button" class="on" data-k="">All ${all.length}</button><button type="button" data-k="staff">Teachers & staff ${n('staff')}</button><button type="button" data-k="student">Students ${n('student')}</button></div>
      <input type="search" class="cf-find" placeholder="Search a name, class or designation…" aria-label="Search viewers"><div class="cf-vlist"></div>`;
    const rows = box.querySelector('.cf-vlist'), find = box.querySelector('input');
    let kind = '';
    const paint = () => {
      const text = find.value.trim().toLowerCase();
      const show = all.filter(v => (!kind || v.kind === kind) && (!text || (v.name + ' ' + v.sub + ' ' + v.id).toLowerCase().includes(text)));
      rows.innerHTML = show.length ? show.map(v => `<div class="cf-vrow">${avatar(v, 38)}<div class="t"><b>${esc(v.name)}</b><small>${esc(v.sub)}</small></div><time>${esc(ago(v.at))}</time></div>`).join('') : '<div class="cf-note">No one found.</div>';
    };
    find.addEventListener('input', paint);
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      kind = b.dataset.k;
      box.querySelectorAll('[data-k]').forEach(x => x.classList.toggle('on', x === b));
      paint();
    });
    paint();
  }

  // Notes which posts have been on screen for a second, and sends them in small batches.
  const viewSent = new Set(), viewDue = new Set(), viewTimers = new Map();
  let viewEye = null, viewFlush = null;
  function sendViews() {
    viewFlush = null;
    const ids = [...viewDue].slice(0, 40);
    if (!ids.length || !opts) return;
    ids.forEach(id => viewDue.delete(id));
    call('views', { ids }).catch(() => ids.forEach(id => viewSent.delete(id)));
  }
  function watchViews() {
    if (viewEye || !('IntersectionObserver' in window)) return;
    viewEye = new IntersectionObserver(list => {
      for (const x of list) {
        const id = x.target.dataset.id;
        const enough = x.isIntersecting && (x.intersectionRatio >= 0.5 || x.intersectionRect.height >= 240);
        if (!enough) { clearTimeout(viewTimers.get(x.target)); viewTimers.delete(x.target); continue; }
        if (viewSent.has(id) || viewTimers.has(x.target)) continue;
        viewTimers.set(x.target, setTimeout(() => {
          viewTimers.delete(x.target);
          if (document.hidden || !x.target.isConnected || !x.target.getClientRects().length || viewSent.has(id)) return;
          const p = posts.get(id);
          if (!p || p.status !== 'approved' || (boot && p.author.id === boot.me.id)) return;
          viewSent.add(id); viewDue.add(id);
          if (!viewFlush) viewFlush = setTimeout(sendViews, 2500);
        }, 1000));
      }
    }, { threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] });
    const scan = () => root && root.querySelectorAll('.cf-post[data-id]:not([data-eye])').forEach(el => { el.dataset.eye = '1'; viewEye.observe(el); });
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    scan();
  }

  function reportSheet(id, commentId) {
    const o = sheet(commentId ? 'Report comment' : 'Report post', `<div>Tell the Admin what is wrong. The person won’t see that it was you.</div><textarea rows="3" maxlength="500" placeholder="What is the problem?"></textarea>`,
      `<button type="button" class="cf-btn pri" data-go>Send report</button>`);
    o.querySelector('[data-go]').addEventListener('click', async () => {
      try { await call('report', { id, comment_id: commentId || null, reason: o.querySelector('textarea').value }); o.remove(); toast('Report sent. Thank you.'); } catch (e) { fail(e); }
    });
  }
  function postMenu(id) {
    const p = posts.get(id);
    const items = [];
    if (p.status === 'approved') items.push([p.saved ? 'Remove from saved' : 'Save post', 'save']);
    if (p.can.edit) items.push(['Edit post', 'edit']);
    if (p.can.pin) items.push([p.is_pinned ? 'Unpin from the top' : 'Pin to the top', 'pin']);
    if (p.can.publish) items.push([p.is_public ? 'Make CCPC-only again' : 'Make public (anyone on the internet)', 'public']);
    if (p.author.id !== boot.me.id) items.push(['Report post', 'report']);
    if (p.can.delete) items.push(['Delete post', 'delete', 1]);
    const o = sheet('Post options', `<div class="cf-menu">${items.map(i => `<button type="button" data-m="${i[1]}" class="${i[2] ? 'bad' : ''}">${esc(i[0])}</button>`).join('')}</div>`);
    o.querySelector('.cf-mb').style.padding = '0';
    o.addEventListener('click', async e => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      o.remove();
      const m = b.dataset.m;
      try {
        if (m === 'edit') return composer(p);
        if (m === 'report') return reportSheet(id);
        if (m === 'save') { await call('save', { id, on: !p.saved }); p.saved = !p.saved; toast(p.saved ? 'Saved.' : 'Removed from saved.'); if (view === 'saved') go_('saved'); }
        if (m === 'pin') { await call('pin', { id, on: !p.is_pinned }); go_(view, viewArg); }
        if (m === 'public') {
          if (!p.is_public && !(await ask('Make this post public?', 'Anyone on the internet will be able to see this post, its photos and the name of the person who wrote it.', 'Make public'))) return;
          await call('make_public', { id, on: !p.is_public }); go_(view, viewArg);
        }
        if (m === 'delete') {
          if (!(await ask('Delete this post?', 'The post, its photos, comments and reactions will be removed. This cannot be undone.', 'Delete', true))) return;
          await call('remove', { id }); root.querySelector(`.cf-post[data-id="${id}"]`)?.remove(); toast('Deleted.');
        }
      } catch (x) { fail(x); }
    });
  }
  function rejectSheet(id) {
    const o = sheet('Reject this post', `<div>Write a short reason, so the student knows what to change.</div><textarea rows="3" maxlength="500" placeholder="For example: please remove the phone number"></textarea>`,
      `<button type="button" class="cf-btn bad" data-go>Reject</button>`);
    o.querySelector('[data-go]').addEventListener('click', async () => {
      try { await call('review', { id, approve: false, reason: o.querySelector('textarea').value }); o.remove(); reviewed(id, 'Rejected.'); } catch (e) { fail(e); }
    });
  }
  function reviewed(id, msg) {
    toast(msg);
    if (view === 'pending') {
      root.querySelector(`.cf-post[data-id="${id}"]`)?.remove();
      boot.pending = Math.max(0, boot.pending - 1);
      root.querySelectorAll('[data-badge=pending]').forEach(b => { b.textContent = boot.pending; b.hidden = !boot.pending; });
    } else go_(view, viewArg);
  }

  // ── screens ────────────────────────────────────────────────────────────
  function openOwn(id) {
    if (opts.details && (!id || String(id) === String(boot.me.id))) { opts.details(); return true; }
    return false;
  }
  function tabs() {
    const t = [['feed', 'home', 'Newsfeed'], ['profile', 'user', 'My profile'], ['saved', 'bookmark', 'Saved']];
    if (opts && opts.spaces && opts.spaces.activity) t.push(['activity', 'pulse', 'Activity']);
    if (boot.approver) t.push(['pending', 'check', 'Approvals', boot.pending, 'pending']);
    if (boot.admin) t.push(['controls', 'gear', 'Controls', boot.reports, 'reports']);
    return t;
  }
  const isOn = k => (k === 'profile' ? (view === 'profile' || view === 'user') && (!viewArg || viewArg === boot.me.id) : view === k || (k === 'feed' && view === 'club'));
  function frame() {
    if (opts.embed) {
      root.innerHTML = '<div class="cf-emb"><div class="cf-main"></div></div>';
      return root.querySelector('.cf-main');
    }
    const badge = t => (t[4] ? `<span class="cf-badge" data-badge="${t[4]}"${t[3] ? '' : ' hidden'}>${t[3] || 0}</span>` : '');
    if (phone) {
      root.innerHTML = `<div class="cf-ph"><nav class="cf-tabs">${tabs().map(t => `<button type="button" class="cf-tab${isOn(t[0]) ? ' on' : ''}" data-go="${t[0]}">${icon(t[1], 22)}<span>${t[0] === 'profile' ? 'Profile' : t[0] === 'details' ? 'Details' : t[2]}</span>${badge(t)}</button>`).join('')}</nav><div class="cf-main"></div></div>`;
    } else {
      const wide = root.clientWidth >= 1130;
      root.innerHTML = `<div class="cf-pc${wide ? '' : ' two'}"><aside class="cf-left">${tabs().map(t => `<button type="button" class="cf-nav${isOn(t[0]) ? ' on' : ''}" data-go="${t[0]}">${t[0] === 'profile' ? avatar(boot.me, 32) : icon(t[1], 24)}<span>${t[0] === 'profile' ? esc(boot.me.name) : t[2]}</span>${badge(t)}</button>`).join('')}</aside>
        <div class="cf-main"></div>
        <aside class="cf-right"><div class="cf-card cf-sec"><h3>Posting here</h3><div style="color:var(--dim);font-size:13.5px">Students’ posts appear after a teacher approves them. If a post shouldn’t be here, choose Report from its ••• menu.</div></div></aside></div>`;
    }
    return root.querySelector('.cf-main');
  }
  function composeBar() {
    if (!boot.can.post) return `<div class="cf-card cf-note">${boot.blocked ? 'You can read the newsfeed, but posting is switched off for your account.' : 'Posting is switched off at the moment.'}</div>`;
    return `<div class="cf-card cf-compose">${avatar(boot.me, 42)}<button type="button" class="t" data-do="compose">What’s on your mind?</button><button type="button" class="p" data-do="compose" aria-label="Add photos">${icon('photo', 26)}</button></div>`;
  }
  async function fillList(box, query, emptyText, mySeq) {
    const holder = document.createElement('div');
    holder.style.display = 'contents';
    holder.innerHTML = '<div class="cf-empty">Loading…</div>';
    box.appendChild(holder);
    async function page(before) {
      const r = await call('list', { ...query, before });
      if (mySeq !== seq) return;
      if (!before) holder.innerHTML = '';
      holder.querySelector('.cf-more')?.remove();
      holder.insertAdjacentHTML('beforeend', r.posts.map(postHtml).join(''));
      if (!before && !r.posts.length) holder.innerHTML = `<div class="cf-empty">${esc(emptyText)}</div>`;
      if (r.next) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'cf-btn cf-more'; b.textContent = 'Show older posts';
        b.onclick = () => { b.disabled = true; page(r.next).catch(e => { b.disabled = false; fail(e); }); };
        holder.appendChild(b);
      }
    }
    try { await page(null); } catch (e) { holder.innerHTML = `<div class="cf-empty">${esc(e.message)}</div>`; }
  }

  async function profileScreen(box, id, mySeq) {
    box.innerHTML = '<div class="cf-empty">Loading…</div>';
    let r;
    try { r = await call('profile', { user_id: id }); } catch (e) { box.innerHTML = `<div class="cf-empty">${esc(e.message)}</div>`; return; }
    if (mySeq !== seq) return;
    const p = r.person;
    box.innerHTML = opts.embed ? '<div class="cf-pbody" style="display:contents"></div>' : `<div class="cf-card">
        <div class="cf-cover"></div>
        <div class="cf-pinfo">${avatar(p, phone ? 108 : 132)}<h2>${esc(p.name)}</h2><p>${esc(p.sub)}</p>${r.bio ? `<p class="bio">${esc(r.bio)}</p>` : ''}
          ${r.mine ? '<button type="button" class="cf-btn pri" data-edit style="margin-top:6px">Edit profile</button>' : ''}</div>
        <div class="cf-ptabs"><button type="button" class="on" data-pt="posts">Posts</button><button type="button" data-pt="photos">Photos</button><button type="button" data-pt="about">About</button>${r.mine && opts.details ? '<button type="button" data-details>My details</button>' : ''}</div>
      </div><div class="cf-pbody" style="display:contents"></div>`;
    const body = box.querySelector('.cf-pbody');
    const coverBox = box.querySelector('.cf-cover');
    if (coverBox) cover(coverBox, opts.call, r);
    const labels = { from: 'From', hobbies: 'Hobbies', favourite: 'Favourite subject', aim: 'Aim in life', achievements: 'Achievements' };
    function show(tab) {
      box.querySelectorAll('[data-pt]').forEach(b => b.classList.toggle('on', b.dataset.pt === tab));
      body.innerHTML = '';
      if (tab === 'posts') {
        if (r.mine) body.insertAdjacentHTML('beforeend', composeBar());
        fillList(body, { scope: 'user', user_id: id }, r.mine ? 'You haven’t posted anything yet.' : 'No posts yet.', mySeq);
      } else if (tab === 'photos') {
        body.innerHTML = r.photos.length ? `<div class="cf-card cf-pics">${r.photos.map(u => `<button type="button" data-photo="${esc(u)}" aria-label="Open photo"><img src="${esc(u)}" alt="" loading="lazy"></button>`).join('')}</div>` : '<div class="cf-empty">No photos yet.</div>';
      } else {
        const rows = Object.entries(labels).filter(([k]) => r.about[k]).map(([k, l]) => `<div><dt>${l}</dt><dd>${esc(r.about[k])}</dd></div>`).join('');
        body.innerHTML = `<div class="cf-card cf-about">${opts.embed && r.bio ? `<div>${esc(r.bio)}</div>` : ''}${rows ? `<dl>${rows}</dl>` : `<div style="color:var(--dim)">${r.mine ? 'Tell people a little about yourself.' : 'Nothing here yet.'}</div>`}${opts.embed ? '<div><button type="button" class="cf-btn" data-edit>Edit</button></div>' : ''}</div>`;
        body.querySelector('[data-edit]')?.addEventListener('click', editAbout);
      }
    }
    box.querySelectorAll('[data-pt]').forEach(b => b.addEventListener('click', () => show(b.dataset.pt)));
    box.querySelector('[data-details]')?.addEventListener('click', () => opts.details());
    box.querySelector('[data-edit]')?.addEventListener('click', editAbout);
    function editAbout() {
      const o = sheet('Edit profile', `<label><small>A few words about you</small><textarea rows="2" maxlength="300" data-k="bio">${esc(r.bio)}</textarea></label>
        ${Object.entries(labels).map(([k, l]) => `<label><small>${l}</small><input type="text" maxlength="300" data-k="${k}" value="${esc(r.about[k] || '')}"></label>`).join('')}
        <small style="color:var(--dim)">Everyone on the newsfeed can read this. Don’t write phone numbers or your address. Your name and photo come from your portal profile.</small>`,
        '<button type="button" class="cf-btn pri" data-go>Save</button>');
      o.querySelector('[data-go]').addEventListener('click', async () => {
        const about = {}; let bio = '';
        o.querySelectorAll('[data-k]').forEach(i => { if (i.dataset.k === 'bio') bio = i.value; else about[i.dataset.k] = i.value; });
        try { await call('profile_save', { bio, about }); o.remove(); toast('Profile saved.'); go_(view, viewArg); } catch (e) { fail(e); }
      });
    }
    show(opts.embed ? opts.embed.tab() : 'posts');
  }

  async function controlsScreen(box, mySeq) {
    box.innerHTML = '<div class="cf-empty">Loading…</div>';
    let r;
    try { r = await call('controls'); } catch (e) { box.innerHTML = `<div class="cf-empty">${esc(e.message)}</div>`; return; }
    if (mySeq !== seq) return;
    const s = r.settings;
    const sw = (k, label, hint) => `<button type="button" class="cf-sw" role="switch" aria-checked="${!!s[k]}" data-sw="${k}"><span class="l">${label}${hint ? `<small>${hint}</small>` : ''}</span><span class="k"></span></button>`;
    const personRow = (p, btn) => `<div class="cf-row">${avatar(p, 36)}<div class="n">${esc(p.name)}<small>${esc(p.sub)}</small></div>${btn}</div>`;
    box.innerHTML = `
      <div class="cf-card cf-sec"><h3>Newsfeed</h3>${sw('enabled', 'Open the newsfeed to everyone', 'While this is off, only Admins can see it.')}</div>
      <div class="cf-card cf-sec"><h3>Posting</h3>${sw('staff_posting', 'Teachers and staff can post')}${sw('student_posting', 'Students can post')}${sw('staff_comments', 'Teachers and staff can comment')}${sw('student_comments', 'Students can comment')}${sw('reactions', 'Likes and reactions')}${sw('sharing', 'Sharing posts')}${sw('mentions', 'Tagging people (@name)', 'People get a notice when they are tagged in a post or comment.')}${sw('polls', 'Polls')}</div>
      <div class="cf-card cf-sec"><h3>Approval</h3>${sw('student_approval', 'Student posts wait for approval')}${sw('class_teacher_approves', 'The class teacher can approve', 'For students of their own class and section.')}${sw('staff_approval', 'Teacher and staff posts wait for approval')}
        <h3 style="margin-top:10px">These roles can approve any post</h3>
        ${r.roles.map(role => `<button type="button" class="cf-sw" role="switch" aria-checked="${s.approver_roles.includes(role)}" data-role="${esc(role)}"${role === 'Admin' ? ' disabled' : ''}><span class="l">${role === 'Cord' ? 'Coordinator' : esc(role)}${role === 'Admin' ? '<small>Always</small>' : ''}</span><span class="k"></span></button>`).join('')}</div>
      <div class="cf-card cf-sec"><h3>Video upload</h3>${sw('video_staff', 'All teachers and staff can upload videos')}${sw('video_students', 'All students can upload videos')}
        <div class="cf-row"><div class="n">Largest video (MB)<small>Videos fill the server quickly.</small></div><input type="number" min="1" max="100" value="${s.video_max_mb}" data-num="video_max_mb" style="width:92px"></div>
        <h3 style="margin-top:10px">Only these people, when the switches above are off</h3>
        ${r.video_people.map(p => personRow(p, `<button type="button" class="cf-btn" data-unvideo="${esc(p.id)}">Remove</button>`)).join('')}
        <input type="search" placeholder="Search a teacher or student to allow…" data-find="video"><div class="cf-hits" data-hits="video"></div></div>
      <div class="cf-card cf-sec"><h3>Other</h3>${sw('public_posts', 'Admin can make a post public', 'A public post can be seen on the internet without signing in.')}
        <div class="cf-row"><div class="n">Photos in one post</div><input type="number" min="1" max="12" value="${s.max_photos}" data-num="max_photos" style="width:92px"></div>
        <div class="cf-row"><div class="n">Posts one person can make in a day</div><input type="number" min="1" max="500" value="${s.posts_per_day}" data-num="posts_per_day" style="width:92px"></div></div>
      <div class="cf-card cf-sec"><h3>Blocked from posting</h3>
        ${r.blocks.length ? r.blocks.map(b => personRow(b.person, `<button type="button" class="cf-btn" data-unblock="${esc(b.person.id)}">Unblock</button>`)).join('') : '<div style="color:var(--dim);font-size:13.5px">Nobody is blocked.</div>'}
        <input type="search" placeholder="Search a teacher or student to block…" data-find="block"><div class="cf-hits" data-hits="block"></div></div>
      <div class="cf-card cf-sec"><h3>Reports</h3>
        ${r.reports.length ? r.reports.map(x => `<div class="cf-rep"><div><b>${esc(x.author ? x.author.name : 'Deleted')}</b> <span style="color:var(--dim)">· ${x.comment_id ? 'comment' : 'post'} · reported by ${esc(x.by.name)}, ${esc(ago(x.at))}</span></div>${x.text ? `<div>${esc(x.text)}</div>` : ''}${x.reason ? `<div style="color:var(--dim)">“${esc(x.reason)}”</div>` : ''}
          <div class="cf-row" style="min-height:0"><button type="button" class="cf-btn bad" data-rdel="${esc(x.id)}" data-post="${esc(x.post_id)}" data-comment="${esc(x.comment_id || '')}">Delete the ${x.comment_id ? 'comment' : 'post'}</button><button type="button" class="cf-btn" data-rok="${esc(x.id)}">It’s fine</button></div></div>`).join('') : '<div style="color:var(--dim);font-size:13.5px">No reports.</div>'}</div>`;

    const save = async (patch, again) => {
      try { const res = await call('controls_save', { settings: patch }); Object.assign(s, res.settings); toast('Saved.'); if (again) go_('controls'); return true; } catch (e) { fail(e); return false; }
    };
    box.onclick = async e => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      try {
        if (b.dataset.sw) {
          const k = b.dataset.sw, v = !s[k];
          if (k === 'enabled' && v && !(await ask('Open the newsfeed?', 'All teachers, staff and students will see the newsfeed in their portal.', 'Open it'))) return;
          if (await save({ [k]: v })) b.setAttribute('aria-checked', String(!!s[k]));
        } else if (b.dataset.role) {
          const role = b.dataset.role;
          const next = s.approver_roles.includes(role) ? s.approver_roles.filter(x => x !== role) : [...s.approver_roles, role];
          if (await save({ approver_roles: next })) b.setAttribute('aria-checked', String(s.approver_roles.includes(role)));
        } else if (b.dataset.unvideo) { await save({ video_people: s.video_people.filter(x => x !== b.dataset.unvideo) }, true); }
        else if (b.dataset.unblock) { await call('block', { user_id: b.dataset.unblock, on: false }); go_('controls'); }
        else if (b.dataset.pick) {
          if (b.dataset.kind === 'video') await save({ video_people: [...s.video_people, b.dataset.pick] }, true);
          else if (await ask('Block from posting?', 'They will still be able to read the newsfeed, but not post, comment or react. You can unblock them here any time.', 'Block', true)) { await call('block', { user_id: b.dataset.pick, on: true }); go_('controls'); }
        } else if (b.dataset.rok) { await call('report_close', { id: b.dataset.rok }); boot.reports = Math.max(0, boot.reports - 1); go_('controls'); }
        else if (b.dataset.rdel) {
          if (!(await ask('Delete it?', 'This cannot be undone.', 'Delete', true))) return;
          if (b.dataset.comment) await call('uncomment', { comment_id: b.dataset.comment }); else await call('remove', { id: b.dataset.post });
          boot.reports = Math.max(0, boot.reports - 1); go_('controls');
        }
      } catch (x) { fail(x); }
    };
    box.onchange = e => { const k = e.target.dataset && e.target.dataset.num; if (k) save({ [k]: e.target.value }); };
    let timer = null;
    box.oninput = e => {
      const kind = e.target.dataset && e.target.dataset.find;
      if (!kind) return;
      clearTimeout(timer);
      const out = box.querySelector(`[data-hits="${kind}"]`), q = e.target.value.trim();
      if (q.length < 2) { out.innerHTML = ''; return; }
      timer = setTimeout(async () => {
        try {
          const res = await call('find_people', { q });
          out.innerHTML = res.people.length ? res.people.map(p => personRow(p, `<button type="button" class="cf-btn" data-pick="${esc(p.id)}" data-kind="${kind}">${kind === 'video' ? 'Allow' : 'Block'}</button>`)).join('') : '<div class="cf-note">Nobody found.</div>';
        } catch (x) { fail(x); }
      }, 300);
    };
  }

  // ── new-post counter on the menu icon ──────────────────────────────────
  let watching = null;
  function paintCount() {
    if (!watching) return;
    const n = watching.count, text = n > 99 ? '99+' : String(n);
    document.querySelectorAll(watching.selector + ', .cf [data-go=feed]').forEach(el => {
      let b = el.querySelector('.cf-count');
      if (!n) { if (b) b.remove(); return; }
      if (!b) {
        if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
        b = document.createElement('span'); b.className = 'cf-count'; el.appendChild(b);
      }
      if (b.textContent !== text) { b.textContent = text; b.title = text + ' new'; }
    });
  }
  function askCount() {
    const w = watching;
    if (!w || document.hidden) return;
    w.call('unread', {}).then(r => { if (w === watching && r && r.result === 'success') { w.count = r.count || 0; paintCount(); } }, () => {});
  }
  // watch(call, selector) keeps a red count of unseen posts on every element matching selector.
  function watch(call_, selector) {
    unwatch();
    addStyle();
    watching = { call: call_, selector, count: 0, timers: [setInterval(askCount, 60000), setInterval(paintCount, 1000)] };
    askCount();
  }
  function unwatch() {
    if (!watching) return;
    watching.timers.forEach(clearInterval);
    watching = null;
    document.querySelectorAll('.cf-count').forEach(b => b.remove());
  }
  document.addEventListener('visibilitychange', askCount);
  function markSeen() {
    call('seen').then(() => { if (watching) { watching.count = 0; paintCount(); } }, () => {});
  }

  function go_(next, arg) {
    // Inside the portal's own profile page only this person's profile is drawn here.
    if (opts.embed && !(next === 'profile' || (next === 'user' && (!arg || String(arg) === String(boot.me.id))))) { opts.embed.open(next, arg || null); return; }
    if (next === 'activity' && opts.spaces) { opts.spaces.go('activity'); return; }
    view = next; viewArg = arg || null;
    const mySeq = ++seq;
    posts.clear();
    const main = frame();
    if (view === 'profile' || view === 'user') { profileScreen(main, viewArg || boot.me.id, mySeq); return; }
    if (view === 'controls') { controlsScreen(main, mySeq); return; }
    if (view === 'saved') { fillList(main, { scope: 'saved' }, 'Posts you save will appear here.', mySeq); return; }
    if (view === 'pending') { fillList(main, { scope: 'pending' }, 'Nothing is waiting for approval.', mySeq); return; }
    if (view === 'club') {
      spaceBar(main, 'club');
      clubComposer(main, mySeq);
      fillList(main, { scope: 'club' }, 'No club notices yet. When your club posts a notice, it will appear here.', mySeq);
      return;
    }
    if ((view === 'class' || view === 'staff') && opts.spaces && (opts.spaces.inline || []).includes(view)) {
      spaceBar(main, view);
      if (boot.can.post) { const host = document.createElement('div'); main.appendChild(host); composer(null, null, { kind: view, host }); }
      else main.insertAdjacentHTML('beforeend', '<div class="cf-card cf-status" style="margin:0">Posting is switched off for you at the moment.</div>');
      if (view === 'class') { roomFilter(main, mySeq); return; }
      fillList(main, { scope: view }, 'Nothing in the staff room yet. Write the first post above.', mySeq);
      return;
    }
    if (view === 'one') {
      main.innerHTML = '<div class="cf-empty">Loading…</div>';
      call('one', { id: viewArg }).then(r => {
        if (mySeq !== seq) return;
        main.innerHTML = postHtml(r.post);
        const card = main.querySelector('.cf-post');
        if (card && card.querySelector('.cf-comments')) loadComments(card);
      }, e => { if (mySeq === seq) main.innerHTML = `<div class="cf-empty">${esc(e.message)}</div>`; });
      return;
    }
    if (boot.admin && !boot.enabled) main.insertAdjacentHTML('beforeend', '<div class="cf-card cf-status" style="margin:0">The newsfeed is closed. Only Admins can see it now. Open it for everyone in Controls.</div>');
    spaceBar(main, 'school');
    main.insertAdjacentHTML('beforeend', composeBar() + '<input type="search" class="cf-find" placeholder="Search the newsfeed…" aria-label="Search the newsfeed" autocomplete="off" name="cf-find-posts" spellcheck="false"><div class="cf-results" style="display:contents"></div>');
    const results = main.querySelector('.cf-results');
    markSeen();
    fillList(results, { scope: 'all' }, 'No posts yet. Be the first to share something.', mySeq);
    let timer = null;
    main.querySelector('.cf-find').addEventListener('input', e => {
      clearTimeout(timer);
      const text = e.target.value.trim();
      timer = setTimeout(() => {
        if (mySeq !== seq && view !== 'feed') return;
        const s2 = ++seq;
        results.innerHTML = '';
        fillList(results, text ? { scope: 'all', search: text } : { scope: 'all' }, text ? 'No posts found.' : 'No posts yet. Be the first to share something.', s2);
      }, 350);
    });
  }

  // The tabs above the feed. CCPC and Club are drawn here; the portal opens the others.
  // ── Class room: which posts to see ─────────────────────────────────────
  // Chips for the common cases (all, my class, given by me, sent to me) and one big-button sheet to pick classes and sections.
  // The last choice is remembered on this phone.
  function roomFilter(main, mySeq) {
    const KEY = 'cf-room-' + boot.me.id, staff = boot.me.kind === 'staff';
    let rf = { view: 'all', classes: [] };
    try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); if (o && typeof o === 'object') rf = { view: ['all', 'mine', 'given', 'direct'].includes(o.view) ? o.view : 'all', classes: Array.isArray(o.classes) ? o.classes.filter(c => c && c.class) : [] }; } catch (_) { /* start fresh */ }
    if (!staff) rf.classes = [];
    const bar = document.createElement('div'); bar.className = 'cf-rf';
    const list = document.createElement('div'); list.style.display = 'contents';
    main.appendChild(bar); main.appendChild(list);
    let opt = null;
    const label = c => `Class ${c.class}${c.section ? ' · ' + c.section : ''}`;
    const store = () => { try { localStorage.setItem(KEY, JSON.stringify(rf)); } catch (_) { /* not kept */ } };
    const views = () => [['all', staff ? 'All classes' : 'All for me'], ...(opt && opt.mine && opt.mine.length ? [['mine', staff ? 'My class & my posts' : 'My class']] : []), ...(staff ? [['given', 'Given by me']] : []), ['direct', 'Sent to me']];
    const EMPTY = { all: 'No class posts yet. Write the first one above.', mine: 'Nothing for your class yet.', given: 'You have not given any class post yet.', direct: 'Nothing has been sent to you yet.' };
    function paintList() {
      list.replaceChildren();
      fillList(list, { scope: 'class', view: rf.view, classes: rf.classes }, rf.classes.length ? 'No posts for the classes you picked.' : EMPTY[rf.view], mySeq);
    }
    function paintBar() {
      if (rf.view !== 'all' && !views().some(v => v[0] === rf.view)) rf.view = 'all';
      bar.innerHTML = `<div class="cf-chips">${views().map(([k, n]) => `<button type="button" class="${rf.view === k ? 'on' : ''}" data-rv="${k}">${n}</button>`).join('')}</div>`
        + (staff ? `<div class="cf-chips"><button type="button" class="${rf.classes.length ? 'on' : ''}" data-rpick>Class / section ▾</button>${rf.classes.map((c, i) => `<span class="cf-pill">${esc(label(c))}<button type="button" data-rrm="${i}" aria-label="Remove ${esc(label(c))}">${icon('x', 14)}</button></span>`).join('')}${rf.classes.length > 1 ? '<button type="button" data-rclr>Clear</button>' : ''}</div>` : '');
    }
    function picker() {
      const all = (opt && opt.classes) || [];
      const names = [...new Set(all.map(c => c.class))];
      const secs = c => all.filter(x => x.class === c && x.section).map(x => x.section);
      let sel = rf.classes.map(c => ({ class: c.class, section: c.section || '' }));
      const has = c => sel.some(x => x.class === c);
      const o = sheet('Pick classes', '', '<button type="button" class="cf-btn" data-x>Cancel</button><button type="button" class="cf-btn pri" data-done>Show these</button>');
      const body = o.querySelector('.cf-mb');
      const draw = () => {
        body.innerHTML = `<div class="cf-cgrid">${names.map(c => `<button type="button" class="${has(c) ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>`
          + names.filter(has).map(c => {
            const mineSecs = sel.filter(x => x.class === c).map(x => x.section);
            return `<div class="cf-csec"><small>Class ${esc(c)} — all sections, or only some</small><div class="cf-chips"><button type="button" class="${mineSecs.includes('') ? 'on' : ''}" data-s="${esc(c)}" data-sec="">All sections</button>${secs(c).map(sc => `<button type="button" class="${mineSecs.includes(sc) ? 'on' : ''}" data-s="${esc(c)}" data-sec="${esc(sc)}">${esc(sc)}</button>`).join('')}</div></div>`;
          }).join('')
          + (names.length ? '' : '<div class="cf-note">No classes found.</div>');
      };
      draw();
      o.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.done !== undefined) { rf.classes = sel; store(); o.remove(); paintBar(); paintList(); return; }
        if (b.dataset.c) { const c = b.dataset.c; if (has(c)) sel = sel.filter(x => x.class !== c); else sel.push({ class: c, section: '' }); draw(); }
        else if (b.dataset.s !== undefined && b.dataset.sec !== undefined) {
          const c = b.dataset.s, sc = b.dataset.sec;
          if (!sc) sel = [...sel.filter(x => x.class !== c), { class: c, section: '' }];
          else {
            const had = sel.some(x => x.class === c && x.section === sc);
            sel = sel.filter(x => !(x.class === c && (x.section === '' || x.section === sc)));
            if (!had) sel.push({ class: c, section: sc });
            if (!sel.some(x => x.class === c)) sel.push({ class: c, section: '' });
          }
          draw();
        }
      });
    }
    bar.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.rv) { rf.view = b.dataset.rv; store(); paintBar(); paintList(); }
      else if (b.dataset.rrm !== undefined) { rf.classes.splice(Number(b.dataset.rrm), 1); store(); paintBar(); paintList(); }
      else if (b.dataset.rclr !== undefined) { rf.classes = []; store(); paintBar(); paintList(); }
      else if (b.dataset.rpick !== undefined) picker();
    });
    paintBar(); paintList();
    audienceOptions().then(r => { opt = r; if (mySeq === seq) paintBar(); }, () => { /* the chips stay as they are */ });
  }

  function spaceBar(main, active) {
    const cfg = opts.spaces;
    if (!cfg || cfg.keys.length < 2) return;
    const bar = document.createElement('div');
    main.appendChild(bar);
    const here = k => k === 'school' || k === 'club' || (cfg.inline || []).includes(k);
    spaces(bar, { ...cfg, go: k => (here(k) ? go_(k === 'school' ? 'feed' : k) : cfg.go(k)) }, active);
  }

  let lpTimer = 0, lpDone = false, lpX = 0, lpY = 0;
  function closePickers() {
    root.querySelectorAll('.cf-likewrap.open').forEach(w => {
      w.classList.remove('open');
      const m = w.querySelector('[data-rxmore]'), f = w.querySelector('.cf-rxin');
      if (m) m.hidden = false;
      if (f) { f.hidden = true; f.querySelector('input').value = ''; }
    });
  }
  function openPicker(wrap) { closePickers(); wrap.classList.add('open'); }
  function holdWire() {
    const likeBtn = e => e.target.closest && e.target.closest('[data-do="like"]');
    root.addEventListener('pointerdown', e => {
      const b = likeBtn(e);
      if (!b || (e.pointerType === 'mouse' && e.button !== 0)) return;
      lpDone = false; clearTimeout(lpTimer); lpX = e.clientX; lpY = e.clientY;
      lpTimer = setTimeout(() => {
        lpDone = true;
        openPicker(b.closest('.cf-likewrap'));
        try { if (navigator.vibrate) navigator.vibrate(12); } catch (_) { /* fine */ }
      }, 420);
    });
    const stop = () => clearTimeout(lpTimer);
    root.addEventListener('pointerup', stop);
    root.addEventListener('pointercancel', stop);
    root.addEventListener('pointermove', e => { if (lpTimer && Math.hypot(e.clientX - lpX, e.clientY - lpY) > 10) stop(); });
    // a long press on a phone would otherwise open the browser's own menu
    root.addEventListener('contextmenu', e => { if (likeBtn(e)) e.preventDefault(); });
    // keyboard: Up arrow (or Shift+Enter) opens the reactions
    root.addEventListener('keydown', e => {
      const b = likeBtn(e);
      if (b && (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey))) { e.preventDefault(); openPicker(b.closest('.cf-likewrap')); const f = b.closest('.cf-likewrap').querySelector('.cf-picker button'); if (f) f.focus(); }
      if (e.key === 'Escape') closePickers();
    });
    root.addEventListener('submit', e => {
      const f = e.target.closest && e.target.closest('.cf-rxin');
      if (!f) return;
      e.preventDefault();
      const input = f.querySelector('input'), em = firstEmoji(input.value);
      if (!em) { input.value = ''; input.placeholder = 'Please type an emoji'; input.focus(); return; }
      const id = f.closest('.cf-post').dataset.id;
      closePickers();
      react(id, em);
    });
  }

  function onClick(e) {
    if (!e.target.closest('.cf-likewrap')) closePickers();
    const photo = e.target.closest('[data-photo]');
    if (photo) {
      // every photo of the post (or of the post it shares), opened at the one that was tapped
      const own = photo.closest('.cf-post'), pp = own && posts.get(own.dataset.id), url = photo.dataset.photo;
      const lists = pp ? [pp.photos, pp.share && pp.share.photos].filter(Array.isArray) : [];
      const list = (lists.find(l => l.some(x => x.url === url)) || [{ url }]).map(x => x.url);
      lightbox(list, Math.max(0, list.indexOf(url)));
      return;
    }
    const yt = e.target.closest('[data-yt]');
    if (yt) {
      const f = document.createElement('iframe');
      f.className = 'cf-yt'; f.src = `https://www.youtube-nocookie.com/embed/${yt.dataset.yt}?autoplay=1`;
      f.allow = 'autoplay; encrypted-media; picture-in-picture'; f.allowFullscreen = true; f.title = 'Video';
      yt.replaceWith(f); return;
    }
    const tab = e.target.closest('[data-go]');
    if (tab && root.contains(tab)) { if (tab.dataset.go !== 'profile' || !openOwn()) go_(tab.dataset.go); return; }
    const person = e.target.closest('[data-person]');
    if (person) { if (!openOwn(person.dataset.person)) go_('user', person.dataset.person); return; }
    const rb = e.target.closest('[data-react]');
    if (rb) { closePickers(); react(rb.closest('.cf-post').dataset.id, rb.dataset.react); return; }
    const more = e.target.closest('[data-rxmore]');
    if (more) { const w = more.closest('.cf-picker'); more.hidden = true; const f = w.querySelector('.cf-rxin'); f.hidden = false; f.querySelector('input').focus(); return; }
    const verdict = e.target.closest('[data-clubok],[data-clubno]');
    if (verdict) {
      if (verdict.disabled) return;
      verdict.disabled = true;
      call('club_review', { id: verdict.dataset.clubok || verdict.dataset.clubno, approve: !!verdict.dataset.clubok })
        .then(() => go_('club'), x => { verdict.disabled = false; fail(x); });
      return;
    }
    const classPost = e.target.closest('[data-classpost]');
    if (classPost) { opts.spaces.openPost(classPost.dataset.classpost); return; }
    const vote = e.target.closest('[data-vote]');
    if (vote) { if (!vote.disabled) castVote(vote.closest('.cf-post').dataset.id, vote.dataset.vote); return; }
    const pa = e.target.closest('[data-pollact]');
    if (pa) {
      const pid = pa.closest('.cf-post').dataset.id;
      if (pa.dataset.pollact === 'voters') votersSheet(pid);
      else ask('Close this poll?', 'Nobody can vote after this. The results stay on the post.', 'Close poll').then(yes => {
        if (!yes) return;
        call('poll_close', { id: pid }).then(r => { posts.get(pid).poll = r.poll; redrawPoll(pid); }, fail);
      });
      return;
    }
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const card = b.closest('.cf-post'), id = card && card.dataset.id, act = b.dataset.do;
    if (act === 'compose') composer();
    else if (act === 'menu') postMenu(id);
    else if (act === 'viewers') viewersSheet(id);
    else if (act === 'reactors') reactorsOpen(id, b);
    else if (act === 'audience') audienceEdit(id);
    else if (act === 'like') {
      // one click likes (or takes the reaction back); press and hold opens the other reactions
      if (lpDone) { lpDone = false; return; }
      const p = posts.get(id);
      closePickers();
      react(id, p.mine || 'like');
    }
    else if (act === 'share') shareChoice(id);
    else if (act === 'link') sendLink(id);
    else if (act === 'approve') { b.disabled = true; call('review', { id, approve: true }).then(() => reviewed(id, 'Approved. It is on the newsfeed now.'), x => { b.disabled = false; fail(x); }); }
    else if (act === 'reject') rejectSheet(id);
    else if (act === 'comments') {
      const box = card.querySelector('.cf-comments');
      if (box.hidden) loadComments(card); else box.hidden = true;
    }
    else if (act === 'reply') {
      const box = card.querySelector('.cf-comments'), note = box.querySelector('[data-replying]');
      box.dataset.parent = b.dataset.cid;
      note.hidden = false; note.textContent = 'Replying to ' + b.dataset.name;
      box.querySelector('textarea').focus();
    }
    else if (act === 'tag') {
      const box = card.querySelector('.cf-comments');
      if (box._tags) box._tags.insert();
    }
    else if (act === 'send') {
      const box = card.querySelector('.cf-comments'), ta = box.querySelector('textarea');
      if (!ta.value.trim() || b.disabled) return;
      b.disabled = true;
      call('comment', { id, body: ta.value, parent: box.dataset.parent || null, mentions: box._tags ? box._tags.list() : [] })
        .then(() => { delete box.dataset.parent; loadComments(card); }, x => { b.disabled = false; fail(x); });
    }
    else if (act === 'uncomment') {
      ask('Delete this comment?', 'This cannot be undone.', 'Delete', true).then(yes => {
        if (yes) call('uncomment', { comment_id: b.dataset.cid }).then(() => loadComments(card), fail);
      });
    }
    else if (act === 'report-comment') reportSheet(id, b.dataset.cid);
  }

  function addStyle() {
    if (document.getElementById('cf-style')) return;
    const st = document.createElement('style');
    st.id = 'cf-style'; st.textContent = CSS;
    document.head.appendChild(st);
  }
  // The bar above the portal's own profile screen ("My details"), leading back to the newsfeed.
  // The newsfeed and the Forum share one screen. This bar picks the space: the whole school,
  // a class, the staff room or the activity log. The portal supplies where each one leads.
  const SPACES = {
    school: ['home', 'CCPC', 'Everything in one place: CCPC posts, your class and your clubs.'],
    class: ['cap', 'Class', 'Posts for a class, its students and their teachers.'],
    club: ['flag', 'Club', 'Posts for your club branch. Only that branch and its teachers can see them.'],
    staff: ['users', 'Staff room', 'Only teachers and staff can see these posts.'],
    activity: ['pulse', 'Activity', 'What colleagues have done in the portal lately.'],
  };
  const spaceCounts = {};
  function paintSpaceCounts() {
    document.querySelectorAll('.cf-sp [data-n]').forEach(b => {
      const n = spaceCounts[b.dataset.n] || 0;
      b.hidden = !n; b.textContent = n > 99 ? '99+' : n;
    });
  }
  function setSpaceCounts(counts) { Object.assign(spaceCounts, counts || {}); paintSpaceCounts(); }
  function spaces(el, cfg, active) {
    addStyle();
    const names = cfg.labels || {}, hints = cfg.hints || {};
    el.className = 'cf cf-spaces';
    el.innerHTML = `<div class="cf-sp" role="tablist">${cfg.keys.map(k => `<button type="button" role="tab" aria-selected="${k === active}" class="${k === active ? 'on' : ''}" data-sp="${k}">${icon(SPACES[k][0], 19)}<span>${esc(names[k] || SPACES[k][1])}</span><i data-n="${k}" hidden></i></button>`).join('')}</div><small>${esc(hints[active] || SPACES[active][2])}</small>`;
    el.onclick = e => {
      const b = e.target.closest('[data-sp]');
      if (!b) return;
      e.stopPropagation();
      if (b.dataset.sp !== active) cfg.go(b.dataset.sp);
    };
    paintSpaceCounts();
    if (cfg.counts) Promise.resolve(cfg.counts()).then(setSpaceCounts, () => {});
  }

  // The newsfeed's side menu, drawn beside a screen that is not the feed itself (Staff room, Class,
  // Activity), so the menu stays put. `main` is that screen's content; go(key) opens a newsfeed tab.
  function side(main, callFn, go, extra = {}) {
    addStyle();
    const wrapped = () => !main.isConnected || main.parentElement.classList.contains('cf-shell');
    if (!main || wrapped()) return;
    Promise.resolve(boot && boot.me ? boot : callFn('boot')).then(r => {
      if (!r || !r.me || wrapped()) return;
      if (!boot || !boot.me) boot = r;
      const small = window.innerWidth < 768;
      const badge = t => (t[3] ? `<span class="cf-badge">${t[3]}</span>` : '');
      const on = t => (t[0] === (extra.active || 'feed') ? ' on' : '');
      const items = tabs().filter(t => t[0] !== 'activity');
      if (extra.activity) items.splice(3, 0, ['activity', 'pulse', 'Activity']);
      const nav = document.createElement('div');
      nav.className = 'cf cf-shellnav';
      nav.innerHTML = small
        ? `<nav class="cf-tabs">${items.map(t => `<button type="button" class="cf-tab${on(t)}" data-s="${t[0]}">${icon(t[1], 22)}<span>${t[0] === 'profile' ? 'Profile' : t[2]}</span>${badge(t)}</button>`).join('')}</nav>`
        : `<aside class="cf-left">${items.map(t => `<button type="button" class="cf-nav${on(t)}" data-s="${t[0]}">${t[0] === 'profile' ? avatar(boot.me, 32) : icon(t[1], 24)}<span>${t[0] === 'profile' ? esc(boot.me.name) : t[2]}</span>${badge(t)}</button>`).join('')}</aside>`;
      nav.addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) go(b.dataset.s); });
      const shell = document.createElement('div');
      shell.className = 'cf-shell';
      main.before(shell);
      shell.append(nav, main);
    }).catch(() => {});
  }
  const shellCss = document.createElement('style');
  shellCss.textContent = `
    .cf.cf-shellnav{min-height:0 !important;height:auto !important;background:transparent !important;padding-bottom:10px}
    .cf-shellnav .cf-left{display:flex;flex-direction:column;gap:1px}
    @media (min-width:768px){
      .cf-shell{display:grid;grid-template-columns:220px minmax(0,1fr);gap:16px;align-items:start}
      .cf.cf-shellnav{position:sticky;top:12px;padding-top:16px}
      .cf-shell > :nth-child(2){min-width:0}
    }`;
  document.head.appendChild(shellCss);

  function switcher(el, go) {
    addStyle();
    el.className = 'cf cf-switch';
    el.innerHTML = `<button type="button" data-s="feed">${icon('home', 19)}<span>Newsfeed</span></button><button type="button" data-s="profile">${icon('user', 19)}<span>My profile</span></button>`;
    el.lastElementChild.classList.add('on');
    el.lastElementChild.removeAttribute('data-s');
    el.onclick = e => { const b = e.target.closest('[data-s]'); if (b) go(b.dataset.s); };
  }

  let mq = null;
  function onKey(e) {
    const ta = e.target;
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !ta || ta.tagName !== 'TEXTAREA' || !ta.closest('.cf-cin')) return;
    e.preventDefault();
    const send = ta.closest('.cf-cin').querySelector('[data-do=send]');
    if (send && !send.disabled) send.click();
  }
  // On a phone the portal's own padding left a strip of empty space on both sides of the feed. The feed reaches
  // the screen edges there: it measures that padding and cancels it with negative side margins.
  function bleed() {
    if (!root || !root.isConnected) return;
    root.style.marginLeft = root.style.marginRight = '';
    if (!phone) return;
    const r = root.getBoundingClientRect(), vw = document.documentElement.clientWidth;
    if (r.left > 0 && r.left < 60) root.style.marginLeft = -r.left + 'px';
    if (vw - r.right > 0 && vw - r.right < 60) root.style.marginRight = -(vw - r.right) + 'px';
  }
  window.addEventListener('resize', () => bleed());
  async function mount(el, options) {
    opts = options;
    addStyle();
    if (root) { root.removeEventListener('click', onClick); root.removeEventListener('mouseover', onRxOver); root.removeEventListener('mouseout', onRxOut); root.removeEventListener('keydown', onKey); }
    root = el;
    root.classList.add('cf');
    root.addEventListener('click', onClick);
    holdWire();
    root.addEventListener('mouseover', onRxOver);
    root.addEventListener('mouseout', onRxOut);
    // Enter sends a comment (Shift+Enter starts a new line); on a phone the keyboard key says "Send"
    root.addEventListener('keydown', onKey);
    watchViews();
    if (!mq) {
      mq = window.matchMedia('(max-width: 900px)');
      mq.addEventListener('change', () => { phone = mq.matches; bleed(); if (root && root.isConnected && boot && boot.enabled !== undefined && boot.me) go_(view, viewArg); });
    }
    phone = mq.matches;
    bleed();
    root.innerHTML = '<div class="cf-empty">Loading the newsfeed…</div>';
    try { boot = await call('boot'); } catch (e) { root.innerHTML = `<div class="cf-empty">${esc(e.message)}</div>`; return; }
    if (!boot.me) { root.innerHTML = '<div class="cf-empty">The newsfeed is not open yet. It’s coming soon.</div>'; return; }
    if (options.post) go_('one', options.post); else go_(options.view || 'feed', options.arg);
  }
  // A cover photo, showing the part its owner chose. The owner gets buttons to change it and to drag it
  // into place. `known` is an already loaded profile; without it, this is the signed-in person's own cover.
  function cover(el, callFn, known) {
    addStyle();
    opts = { ...(opts || {}), call: callFn };
    el.style.position = 'relative';
    let url = null, pos = { x: 50, y: 50 }, acts = null;
    const place = p => { el.style.backgroundPosition = `${p.x}% ${p.y}%`; };
    const paint = r => {
      url = r.cover || null;
      pos = r.cover_pos || { x: 50, y: 50 };
      if (url) { el.style.backgroundImage = `url("${String(url).replace(/"/g, '%22')}")`; el.style.backgroundSize = 'cover'; place(pos); }
      if (!acts) return;
      acts.querySelector('label span').textContent = url ? 'Change cover' : 'Add cover';
      acts.querySelector('[data-move]').hidden = !url;
    };
    async function reposition(fresh) {
      if (!url || el.querySelector('.cf-coverdrag')) return;
      const img = new Image();
      img.src = url;
      try { await img.decode(); } catch { if (!fresh) fail(new Error('The photo could not be opened. Please try again.')); return; }
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || el.querySelector('.cf-coverdrag')) return;
      const k = Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight);
      const room = { x: img.naturalWidth * k - box.width, y: img.naturalHeight * k - box.height };
      if (room.x < 2 && room.y < 2) { if (!fresh) toast('This photo already fits the space exactly.'); return; }
      const now = { ...pos };
      const d = document.createElement('div');
      d.className = 'cf-coverdrag';
      d.tabIndex = 0;
      d.innerHTML = '<div class="cf-coveracts"><button type="button" class="cf-coverbtn" data-no>Cancel</button><button type="button" class="cf-coverbtn pri" data-yes>Save</button></div><span>Drag the photo to fit</span>';
      el.appendChild(d);
      acts.hidden = true;
      const clamp = v => Math.min(100, Math.max(0, v));
      const move = (from, dx, dy) => {
        if (room.x >= 2) now.x = clamp(from.x - dx / room.x * 100);
        if (room.y >= 2) now.y = clamp(from.y - dy / room.y * 100);
        place(now);
      };
      let from = null;
      d.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        from = { px: e.clientX, py: e.clientY, x: now.x, y: now.y };
        try { d.setPointerCapture(e.pointerId); } catch { /* dragging still works inside the photo */ }
      });
      d.addEventListener('pointermove', e => { if (from) move(from, e.clientX - from.px, e.clientY - from.py); });
      d.addEventListener('pointerup', () => { from = null; });
      d.addEventListener('pointercancel', () => { from = null; });
      d.addEventListener('keydown', e => {
        const step = { ArrowUp: [0, 8], ArrowDown: [0, -8], ArrowLeft: [8, 0], ArrowRight: [-8, 0] }[e.key];
        if (step && e.target === d) { e.preventDefault(); move({ ...now }, step[0], step[1]); }
      });
      const end = () => { d.remove(); acts.hidden = false; };
      d.querySelector('[data-no]').addEventListener('click', () => { place(pos); end(); });
      d.querySelector('[data-yes]').addEventListener('click', async e => {
        const b = e.currentTarget;
        b.disabled = true;
        try {
          await call('profile_save', { cover_pos: now });
          pos = { ...now };
          end();
          toast('Cover photo saved.');
        } catch (x) { b.disabled = false; fail(x); }
      });
    }
    if (!known || known.mine) {
      acts = document.createElement('div');
      acts.className = 'cf-coveracts';
      acts.innerHTML = `<button type="button" class="cf-coverbtn" data-move hidden>${icon('move', 17)}<span>Reposition</span></button><label class="cf-coverbtn">${icon('photo', 17)}<span>Add cover</span><input type="file" accept="image/*" hidden></label>`;
      el.removeAttribute('aria-hidden');
      el.appendChild(acts);
      acts.querySelector('[data-move]').addEventListener('click', () => reposition(false));
      acts.querySelector('input').addEventListener('change', async e => {
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        toast('Uploading your cover photo…');
        try {
          const path = await upload('photo', await shrink(f, 1600));
          await call('profile_save', { cover_path: path });
          paint(await call('profile'));
          toast('Cover photo saved.');
          reposition(true);
        } catch (x) { fail(x); }
      });
    }
    if (known) paint(known);
    else call('profile').then(paint, () => acts && acts.remove());
  }
  // Posts, Photos or About, drawn inside the portal's own profile page.
  // cfg: { call, tab: () => 'posts'|'photos'|'about', open: (view, arg) => void }
  function embed(el, cfg) {
    el.classList.add('cf-bare');
    return mount(el, { call: cfg.call, embed: cfg, view: 'profile' });
  }

  window.CCPCFeed = { mount, embed, cover, switcher, side, watch, unwatch, spaces, setSpaceCounts };
})();
