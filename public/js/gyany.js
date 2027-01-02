/* Gyany: the help chat. A round button at the bottom right opens a chat window where signed-in people
   ask how to use the portal. Answers come from saved answers first and Claude Haiku second (on the server).
   The browser sends what the person types plus the NAMES of the menus, tabs and buttons on their screen (never
   records, table rows, numbers or what is typed in a field). An Admin can switch the screen names off.
   The same file is used by the staff portal and the student portal; each starts it with its own settings:
     GYANY.start({ endpoint, portal, lacking: () => [menu keys], auth: () => ({ user_id }) | ({ token }) | null, lift: <px>, screen: { page, menu, menuHidden, tabs, area } }) */
(function () {
  'use strict';
  if (window.GYANY) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const session = Math.random().toString(36).slice(2) + Date.now().toString(36);
  let cfg = null, btn, win, body, input, sugBox, sendBtn, timer = null, sugTimer = null, sugSeq = 0;
  let who = '', loaded = false, busy = false, lastFaq = null, open = false;
  let docked = null;   // set when another chat window (the AI Assistant) shows Gyany as one of its tabs

  const css = `
  #gy-btn{position:fixed;right:1rem;bottom:1rem;z-index:9990;width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;color:#fff;display:none;align-items:center;justify-content:center;
    background:linear-gradient(135deg,#0f766e,#2563eb);box-shadow:0 10px 28px rgba(15,118,110,.45);transition:transform .15s}
  #gy-btn.show{display:flex} #gy-btn:hover{transform:scale(1.06)} #gy-btn:active{transform:scale(.96)}
  body.gy-docked #gy-btn,body.gy-docked #gy-win{display:none !important}
  #gy-btn:focus-visible,#gy-win button:focus-visible,#gy-in:focus-visible{outline:3px solid #fbbf24;outline-offset:2px}
  body.aiw-on #gy-btn{bottom:5.25rem}
  #gy-win{position:fixed;right:1rem;bottom:5rem;z-index:9995;width:380px;max-width:calc(100vw - 2rem);height:min(620px,calc(100dvh - 7rem));display:none;flex-direction:column;overflow:hidden;
    background:#fff;border:1px solid #e2e8f0;border-radius:20px;box-shadow:0 24px 70px rgba(15,23,42,.28);font-family:inherit;color:#334155}
  body.aiw-on #gy-win{bottom:9.25rem;height:min(580px,calc(100dvh - 11rem))}
  #gy-win.open{display:flex}
  #gy-win header{display:flex;align-items:center;gap:.6rem;padding:.7rem .85rem;background:linear-gradient(135deg,#0f766e,#1d4ed8);color:#fff}
  #gy-win header .av{width:36px;height:36px;border-radius:12px;background:rgba(255,255,255,.18);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:18px}
  #gy-win header .t{font-weight:900;font-size:14px;line-height:1.1} #gy-win header .s{font-size:11px;font-weight:600;opacity:.9;margin-top:2px}
  #gy-win header .sp{flex:1}
  #gy-win header button{background:rgba(255,255,255,.16);border:0;color:#fff;width:34px;height:34px;border-radius:10px;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:15px}
  #gy-body{flex:1;overflow-y:auto;padding:.85rem;background:#f8fafc;display:flex;flex-direction:column;gap:.55rem;-webkit-overflow-scrolling:touch}
  .gy-m{max-width:88%;padding:.55rem .75rem;border-radius:16px;font-size:14px;line-height:1.5;white-space:pre-wrap;word-break:break-word}
  .gy-m.u{align-self:flex-end;background:#2563eb;color:#fff;border-bottom-right-radius:5px;font-weight:600}
  .gy-m.a{align-self:flex-start;background:#fff;border:1px solid #e2e8f0;border-bottom-left-radius:5px}
  .gy-m.e{align-self:flex-start;background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;font-weight:600}
  .gy-day{align-self:center;font-size:11px;font-weight:700;color:#94a3b8;margin:.2rem 0}
  .gy-fb{display:flex;gap:.35rem;margin-top:.35rem}
  .gy-fb button{border:1px solid #e2e8f0;background:#f8fafc;border-radius:999px;padding:.15rem .6rem;font-size:13px;cursor:pointer;color:#64748b;min-height:30px}
  .gy-fb button.on{background:#dcfce7;border-color:#86efac;color:#166534} .gy-fb button.on.no{background:#fee2e2;border-color:#fca5a5;color:#991b1b}
  .gy-ask{align-self:flex-start;max-width:92%;background:#fff;border:1px solid #99f6e4;border-radius:14px;padding:.55rem .7rem;flex-shrink:0}
  .gy-ask fieldset{border:0;margin:0;padding:0;min-width:0} .gy-ask legend{float:none;width:auto;font-size:13px;font-weight:800;color:#0f766e;padding:0;margin-bottom:.25rem}
  .gy-ask label{display:flex;align-items:center;gap:.5rem;font-size:13px;min-height:34px;margin:0;cursor:pointer}
  .gy-ask input{width:18px;height:18px;margin:0;accent-color:#0f766e;flex-shrink:0}
  .gy-ask button{margin-top:.35rem;border:0;border-radius:10px;background:#0f766e;color:#fff;font-weight:800;font-size:13px;min-height:36px;padding:0 1.1rem;cursor:pointer} .gy-ask button:disabled{opacity:.5;cursor:default}
  .gy-search{border:0;width:100%;height:64px;flex-shrink:0}
  .gy-chips{display:flex;flex-direction:column;gap:.35rem;align-self:flex-start;max-width:92%}
  .gy-chips .h{font-size:11px;font-weight:800;color:#64748b;letter-spacing:.02em}
  .gy-chip{text-align:left;border:1px solid #bfdbfe;background:#eff6ff;color:#1e40af;border-radius:14px;padding:.4rem .7rem;font-size:13px;font-weight:600;cursor:pointer;min-height:36px;line-height:1.35}
  .gy-chip:hover{background:#dbeafe}
  .gy-chip.show{border-color:#86efac;background:#f0fdf4;color:#166534}
  .gy-chip.show:hover{background:#dcfce7}
  .gy-point{outline:3px solid #f59e0b!important;outline-offset:3px;border-radius:8px;animation:gyPoint 1s ease-in-out 6}
  @keyframes gyPoint{50%{outline-color:rgba(245,158,11,.25);outline-offset:6px}}
  @media(prefers-reduced-motion:reduce){.gy-point{animation:none}}
  #gy-intro{position:fixed;right:1rem;z-index:9996;width:min(330px,calc(100vw - 2rem));background:#fff;border:1px solid #cbd5e1;border-radius:18px;padding:1rem 1rem .85rem;
    box-shadow:0 20px 60px rgba(15,23,42,.3);font-family:inherit;color:#334155;display:none;animation:gyi .35s ease-out}
  #gy-intro.show{display:block}
  #gy-intro::after{content:"";position:absolute;right:20px;bottom:-8px;width:14px;height:14px;background:#fff;border-right:1px solid #cbd5e1;border-bottom:1px solid #cbd5e1;transform:rotate(45deg)}
  #gy-intro h3{margin:0 0 .35rem;font-size:15px;font-weight:900;color:#0f172a;line-height:1.25;padding-right:1.5rem}
  #gy-intro p{margin:0 0 .6rem;font-size:13px;line-height:1.5}
  #gy-intro .x{position:absolute;top:.5rem;right:.55rem;width:30px;height:30px;border:0;background:transparent;border-radius:8px;cursor:pointer;font-size:15px;color:#64748b}
  #gy-intro .qs{display:flex;flex-direction:column;gap:.3rem;margin-bottom:.7rem}
  #gy-intro .qs button{text-align:left;border:1px solid #99f6e4;background:#f0fdfa;color:#0f766e;border-radius:10px;padding:.4rem .6rem;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit}
  #gy-intro .row{display:flex;gap:.5rem}
  #gy-intro .go{flex:1;border:0;border-radius:10px;padding:.55rem .8rem;font-weight:800;font-size:13px;color:#fff;cursor:pointer;background:linear-gradient(135deg,#0f766e,#2563eb);font-family:inherit}
  #gy-intro .later{border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:10px;padding:.55rem .8rem;font-weight:700;font-size:13px;cursor:pointer;font-family:inherit}
  #gy-intro button:focus-visible{outline:3px solid #fbbf24;outline-offset:2px}
  #gy-btn.pulse{animation:gyp 1.6s ease-in-out infinite}
  @keyframes gyi{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
  @keyframes gyp{0%,100%{box-shadow:0 10px 28px rgba(15,118,110,.45),0 0 0 0 rgba(37,99,235,.5)}50%{box-shadow:0 10px 28px rgba(15,118,110,.45),0 0 0 12px rgba(37,99,235,0)}}
  .gy-dots{display:inline-flex;gap:4px;padding:.2rem 0} .gy-dots i{width:7px;height:7px;border-radius:50%;background:#94a3b8;animation:gyb 1s infinite ease-in-out}
  .gy-dots i:nth-child(2){animation-delay:.15s} .gy-dots i:nth-child(3){animation-delay:.3s}
  @keyframes gyb{0%,80%,100%{opacity:.3;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}
  #gy-sug{display:none;border-top:1px solid #e2e8f0;background:#fff;max-height:170px;overflow-y:auto}
  #gy-sug.show{display:block}
  #gy-sug button{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid #f1f5f9;background:#fff;padding:.5rem .85rem;font-size:13px;color:#334155;cursor:pointer;min-height:38px}
  #gy-sug button:hover{background:#f0f9ff}
  #gy-form{display:flex;gap:.5rem;padding:.6rem;border-top:1px solid #e2e8f0;background:#fff}
  #gy-in{flex:1;border:1px solid #cbd5e1;border-radius:14px;padding:.55rem .75rem;font-size:15px;font-family:inherit;min-height:42px;color:#0f172a;background:#fff}
  #gy-send{border:0;border-radius:14px;padding:0 .9rem;min-height:42px;background:#0f766e;color:#fff;font-weight:800;cursor:pointer;font-size:14px}
  #gy-send:disabled{opacity:.5;cursor:default}
  @media(max-width:600px){#gy-win,body.aiw-on #gy-win{inset:0;right:0;bottom:0;width:100%;max-width:none;height:100dvh;border-radius:0;border:0}}
  @media(max-width:600px){
    #gy-btn{width:46px;height:46px;touch-action:none;transition:transform .2s,opacity .2s}
    #gy-btn svg{width:22px;height:22px}
    body.fab-typing #gy-btn{opacity:0 !important;pointer-events:none !important}
    #gy-btn.fab-peek{opacity:.55 !important;transform:translateX(var(--peek,58%)) !important}
  }
  @media(prefers-reduced-motion:reduce){#gy-btn,.gy-dots i,#gy-intro,#gy-btn.pulse{transition:none;animation:none}}`;

  const icon = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M9 10h.01M12 10h.01M15 10h.01"/></svg>';

  // What the person's screen shows right now: the NAMES of menus, tabs and buttons, nothing else. Never table rows,
  // list items, numbers or what is typed in a field. The server keeps only short letters-only names and an Admin can
  // switch this off. cfg.screen = { page, menu, menuHidden, tabs, area } as CSS selectors for the portal.
  const SKIP = '#gy-win,#gy-btn,#gy-intro,#aiw-win,#aiw-btn';
  const labelOf = el => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
  const shown = el => { if (!el.isConnected) return false; const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 && r.height > 0; };
  const niceLabel = t => t.length >= 2 && t.length <= 30 && !/\d/.test(t);
  function gather() {
    const sc = cfg && cfg.screen; if (!sc) return null;
    const all = sel => (sel ? [...document.querySelectorAll(sel)].filter(e => !e.closest(SKIP)) : []);
    const named = (els, needShown) => { const seen = new Set(), out = []; els.forEach(el => { if (needShown && !shown(el)) return; const t = labelOf(el); if (!niceLabel(t) || seen.has(t.toLowerCase())) return; seen.add(t.toLowerCase()); out.push({ label: t, el }); }); return out; };
    const inData = el => el.closest('tr,td,th,li,table,select,option,[role=row],[role=listitem]') || (el.parentElement && [...el.parentElement.children].filter(n => n.tagName === el.tagName && n.className === el.className).length >= 6);
    const area = sc.area ? document.querySelector(sc.area) : null, pg = sc.page ? document.querySelector(sc.page) : null;
    return {
      page: pg ? labelOf(pg) : '',
      menu: named(all(sc.menu), !sc.menuHidden),
      tabs: named(all(sc.tabs), true),
      buttons: area ? named([...area.querySelectorAll('button,[role=button],a.btn,.btn')].filter(e => !e.closest(SKIP) && !inData(e)), true) : [],
    };
  }
  // The menus this person does not have (the portal tells us), so Gyany does not explain screens they cannot open.
  const lacking = () => { try { return cfg.lacking ? cfg.lacking() : undefined; } catch (_) { return undefined; } };
  function collectScreen() {
    try {
      const g = gather(); if (!g) return undefined;
      const names = l => l.map(x => x.label);
      return { page: g.page, menu: names(g.menu).slice(0, 40), tabs: names(g.tabs).slice(0, 20), buttons: names(g.buttons).slice(0, 30) };
    } catch (_) { return undefined; }
  }
  // The "Show me" chips: open the menu, or point at the tab or button, on the person's own screen.
  function act(a) {
    const g = gather(); if (!g) return;
    const same = x => x.label.toLowerCase() === String(a.label).toLowerCase();
    const hit = a.type === 'open' ? g.menu.find(same) : (g.tabs.find(same) || g.buttons.find(same));
    if (!hit) { add('a', esc('Sorry, I cannot find that on your screen any more.')); return; }
    if (window.matchMedia('(max-width:600px)').matches) setOpen(false);   // the chat covers the whole phone screen
    if (a.type === 'open') { (hit.el.closest('button,a') || hit.el).click(); return; }
    hit.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    hit.el.classList.add('gy-point');
    setTimeout(() => hit.el.classList.remove('gy-point'), 7000);
  }
  function showMe(actions) {
    const box = document.createElement('div');
    box.className = 'gy-chips';
    box.innerHTML = '<div class="h">I can show you</div>';
    actions.forEach(a => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'gy-chip show'; b.textContent = (a.type === 'open' ? 'Open ' : 'Show me ') + a.label;
      b.addEventListener('click', () => act(a));
      box.appendChild(b);
    });
    body.appendChild(box); scroll();
  }

  async function call(action, payload) {
    const a = cfg.auth();
    if (!a) throw new Error('Please sign in to use Gyany.');
    const res = await fetch(cfg.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, payload, session, ...a }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.result === 'error') throw new Error(j.message || 'Gyany could not answer just now. Please try again.');
    return j;
  }

  const scroll = () => { body.scrollTop = body.scrollHeight; };
  function add(cls, html) { const d = document.createElement('div'); d.className = 'gy-m ' + cls; d.innerHTML = html; body.appendChild(d); scroll(); return d; }
  const clearChips = () => body.querySelectorAll('.gy-chips').forEach(n => n.remove());

  function chips(title, items, onPick) {
    if (!items || !items.length) return;
    const box = document.createElement('div');
    box.className = 'gy-chips';
    box.innerHTML = `<div class="h">${esc(title)}</div>`;
    items.forEach(it => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'gy-chip'; b.textContent = it.question;
      b.addEventListener('click', () => onPick(it));
      box.appendChild(b);
    });
    body.appendChild(box); scroll();
  }

  // "Did this solve your problem?" under the newest answer: tick what applies, then send.
  const ASK_EN = { q: 'Did this solve your problem?', send: 'Send', yes: 'Great, I am glad it helped. Ask me anything else about the portal.', no: 'Thank you. Tell me what you were trying to do, or what you see on your screen, and I will try again.',
    o: [['solved', 'Yes, it solved it'], ['unclear', 'I still do not understand'], ['mismatch', 'My screen looks different'], ['steps', 'I need more steps'], ['wrong', 'It did not answer my question']] };
  const ASK_BN = { q: 'আপনার সমস্যার সমাধান হয়েছে কি?', send: 'পাঠান', yes: 'শুনে ভালো লাগল। পোর্টাল নিয়ে আর কিছু জানার থাকলে জিজ্ঞেস করুন।', no: 'ধন্যবাদ। কী করতে চাইছিলেন বা স্ক্রিনে কী দেখছেন তা লিখুন, আমি আবার চেষ্টা করব।',
    o: [['solved', 'হ্যাঁ, সমাধান হয়েছে'], ['unclear', 'এখনও বুঝতে পারিনি'], ['mismatch', 'আমার স্ক্রিন অন্যরকম'], ['steps', 'আরও ধাপ দরকার'], ['wrong', 'আমার প্রশ্নের উত্তর পাইনি']] };
  const ANSWERED = ['faq', 'ai', 'topic', 'general'];
  const clearAsk = () => body.querySelectorAll('.gy-ask').forEach(n => n.remove());
  function askSolved(logId, answer) {
    clearAsk();
    if (!logId) return;
    const t = /[\u0980-\u09FF]/.test(answer || '') ? ASK_BN : ASK_EN;
    const box = document.createElement('form');
    box.className = 'gy-ask';
    box.innerHTML = '<fieldset><legend>' + esc(t.q) + '</legend>' + t.o.map(([k, l]) => '<label><input type="checkbox" value="' + k + '"> <span>' + esc(l) + '</span></label>').join('') + '</fieldset><button type="submit" disabled>' + esc(t.send) + '</button>';
    const boxes = [...box.querySelectorAll('input')], go = box.querySelector('button');
    box.addEventListener('change', e => {
      // "solved" and the problems exclude each other
      if (e.target.checked) boxes.forEach(c => { if (c !== e.target && (c.value === 'solved') !== (e.target.value === 'solved')) c.checked = false; });
      go.disabled = !boxes.some(c => c.checked);
    });
    box.addEventListener('submit', async e => {
      e.preventDefault();
      const choices = boxes.filter(c => c.checked).map(c => c.value);
      if (!choices.length) return;
      go.disabled = true;
      try { await call('feedback', { log_id: logId, choices }); } catch (err) { add('e', esc(err.message)); go.disabled = false; return; }
      box.remove();
      add('a', esc(choices[0] === 'solved' ? t.yes : t.no));
    });
    body.appendChild(box); scroll();
  }
  // Google's own search suggestions, shown as Google sends them, in a closed frame.
  function searchBox(html) {
    const f = document.createElement('iframe');
    f.className = 'gy-search'; f.title = 'Google Search suggestions';
    f.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
    f.srcdoc = '<base target="_blank">' + html;
    body.appendChild(f); scroll();
  }

  const sleep = ms => new Promise(res => setTimeout(res, ms));
  const dotsHtml = '<span class="gy-dots" aria-label="Gyany is typing"><i></i><i></i><i></i></span>';
  const pause = text => Math.min(1500, 450 + String(text).length * 9);   // a person needs a moment to type
  // A longer answer arrives as a few short messages, like someone typing in a chat; steps stay together.
  function chunks(text) {
    const p = String(text || '').split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    if (p.length <= 3) return p.length ? p : [String(text || '')];
    return [p[0], p.slice(1, -1).join('\n\n'), p[p.length - 1]];
  }
  async function showAnswer(r, parts) {
    parts = parts || chunks(r.answer);
    let m = add('a', esc(parts[0]));
    for (let i = 1; i < parts.length; i++) {
      const dots = add('a', dotsHtml);
      await sleep(Math.min(1200, 350 + parts[i].length * 7));
      dots.remove();
      m = add('a', esc(parts[i]));
    }
    if (r.search) searchBox(r.search);
    if (r.note) add('a', esc(r.note));
    if (ANSWERED.includes(r.source)) askSolved(r.log_id, r.answer);
    lastFaq = r.faq_id || null;
    if (r.actions && r.actions.length) showMe(r.actions);
    if (r.related && r.related.length) chips('You may also ask', r.related, pick);
    if (r.suggestions && r.suggestions.length) chips('Try asking', r.suggestions, pick);
  }

  async function ask(text, faqId) {
    const q = String(text || '').trim();
    if (!q || busy) return;
    busy = true; sendBtn.disabled = true; hideSug(); clearChips(); clearAsk();
    add('u', esc(q));
    const wait = add('a', dotsHtml);
    const t0 = Date.now();
    try {
      const r = await call('ask', { question: q, faq_id: faqId || undefined, prev_faq_id: lastFaq || undefined, screen: collectScreen(), lacking: lacking() });
      const parts = chunks(r.answer);
      const left = pause(parts[0]) - (Date.now() - t0);
      if (left > 0) await sleep(left);
      wait.remove(); await showAnswer(r, parts);
    } catch (e) { wait.remove(); add('e', esc(e.message)); }
    busy = false; sendBtn.disabled = false; if (open) input.focus();
  }
  const pick = it => ask(it.question, it.id);

  function hideSug() { sugBox.classList.remove('show'); sugBox.innerHTML = ''; }
  function typing() {
    clearTimeout(sugTimer);
    const q = input.value.trim();
    if (q.length < 2) { hideSug(); return; }
    const seq = ++sugSeq;
    sugTimer = setTimeout(async () => {
      try {
        const r = await call('suggest', { q, lacking: lacking() });
        if (seq !== sugSeq || !input.value.trim()) return;
        sugBox.innerHTML = '';
        (r.items || []).forEach(it => {
          const b = document.createElement('button');
          b.type = 'button'; b.textContent = it.question;
          b.addEventListener('click', () => { input.value = ''; pick(it); });
          sugBox.appendChild(b);
        });
        sugBox.classList.toggle('show', !!sugBox.children.length);
      } catch (_) { hideSug(); }
    }, 250);
  }

  const dayLabel = iso => { try { return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); } catch (_) { return ''; } };

  async function loadHistory() {
    body.innerHTML = '';
    let items = [];
    try { items = (await call('history', {})).items || []; } catch (_) { /* start fresh */ }
    let day = '';
    items.forEach(h => {
      const d = dayLabel(h.at);
      if (d && d !== day) { day = d; const t = document.createElement('div'); t.className = 'gy-day'; t.textContent = d; body.appendChild(t); }
      add('u', esc(h.question));
      if (h.answer) add('a', esc(h.answer));
    });
    const last = items[items.length - 1];
    lastFaq = last && last.faq_id || null;
    if (last && ANSWERED.includes(last.source) && !last.rating) askSolved(last.id, last.answer);
    add('a', items.length ? 'Welcome back! What would you like to know?' : (cfg.portal === 'students' ? 'Hi! I am Gyany. 😊 Ask me how to do something in the portal, in your own words, and I will explain the steps.' : 'Hello! I am Gyany, the portal help assistant. Ask me how to find a screen or complete a task, in your own words.'));
    try { const s = await call('suggest', { q: '', lacking: lacking() }); chips(items.length ? 'Popular questions' : 'Try asking', s.items, pick); } catch (_) { /* optional */ }
    loaded = true; scroll();
  }

  async function clearChat() {
    if (!confirm('Clear this chat from your screen?')) return;
    try { await call('clear', {}); } catch (_) { /* keep going */ }
    lastFaq = null; loaded = false; await loadHistory();
  }

  function setOpen(v) {
    if (v && introEl) closeIntro(true);
    if (docked) {
      if (v) { docked.open(); if (!loaded) loadHistory(); setTimeout(() => input.focus(), 50); scroll(); }
      else docked.close();
      return;
    }
    open = v; win.classList.toggle('open', v); btn.setAttribute('aria-expanded', String(v));
    if (v) { if (!loaded) loadHistory(); setTimeout(() => input.focus(), 50); scroll(); }
  }


  // Phone only: the round chat button can be dragged out of the way (the spot is remembered), slides half off the
  // screen edge when idle (first tap brings it back, the next tap opens the chat) and hides while a text box is
  // being typed in, so it never covers buttons the person needs.
  function fabMove(btn, key) {
    const mq = window.matchMedia('(max-width:600px)');
    let idle = null, st = null, quiet = 0;
    const place = (r, b) => { btn.style.right = r + 'px'; btn.style.bottom = b + 'px'; };
    const fit = () => {
      if (!mq.matches) return;
      const r = parseFloat(btn.style.right), b = parseFloat(btn.style.bottom); if (isNaN(r) || isNaN(b)) return;
      const w = btn.offsetWidth || 46, h = btn.offsetHeight || 46;
      place(Math.min(Math.max(4, r), innerWidth - w - 4), Math.min(Math.max(4, b), innerHeight - h - 4));
    };
    try { const p = JSON.parse(localStorage.getItem(key) || 'null'); if (p && mq.matches && isFinite(p.r) && isFinite(p.b)) place(p.r, p.b); } catch (_) { /* ignore */ }
    fit(); window.addEventListener('resize', fit);
    const chatOpen = () => !!document.querySelector('#gy-win.open,#aiw-win.open');
    const arm = () => {
      clearTimeout(idle); btn.classList.remove('fab-peek');
      if (!mq.matches) return;
      idle = setTimeout(() => {
        if (chatOpen() || btn.classList.contains('pulse') || st) return arm();
        btn.style.setProperty('--peek', (btn.getBoundingClientRect().left + 23 < innerWidth / 2 ? -58 : 58) + '%');
        btn.classList.add('fab-peek');
      }, 4500);
    };
    btn.addEventListener('pointerdown', e => {
      btn._wasPeek = btn.classList.contains('fab-peek'); arm();
      if (!mq.matches) return;
      const cs = getComputedStyle(btn);
      st = { x: e.clientX, y: e.clientY, r: parseFloat(cs.right) || 16, b: parseFloat(cs.bottom) || 16, moved: false, id: e.pointerId };
    });
    btn.addEventListener('pointermove', e => {
      if (!st || e.pointerId !== st.id) return;
      const dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.moved && Math.abs(dx) + Math.abs(dy) < 10) return;
      if (!st.moved) { st.moved = true; try { btn.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ } }
      place(st.r - dx, st.b - dy); fit();
    });
    const end = () => {
      if (st && st.moved) {
        quiet = Date.now() + 400;
        try { localStorage.setItem(key, JSON.stringify({ r: parseFloat(btn.style.right), b: parseFloat(btn.style.bottom) })); } catch (_) { /* ignore */ }
      }
      st = null; arm();
    };
    btn.addEventListener('pointerup', end); btn.addEventListener('pointercancel', end);
    btn.addEventListener('click', e => {
      if (Date.now() < quiet) { e.stopImmediatePropagation(); e.preventDefault(); return; }
      if (btn._wasPeek) { btn._wasPeek = false; e.stopImmediatePropagation(); e.preventDefault(); }
    }, true);
    if (!window._fabTyping) {
      window._fabTyping = 1;
      const TXT = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]):not([type=range]),textarea,select,[contenteditable=true]';
      const isField = el => !!(el && el.matches && el.matches(TXT) && !el.closest('#gy-win,#aiw-win,#gy-intro'));
      document.addEventListener('focusin', e => { if (isField(e.target) && mq.matches) document.body.classList.add('fab-typing'); });
      document.addEventListener('focusout', () => setTimeout(() => { if (!isField(document.activeElement)) document.body.classList.remove('fab-typing'); }, 150));
    }
    arm();
  }

  function build() {
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    btn = document.createElement('button');
    btn.id = 'gy-btn'; btn.type = 'button'; btn.setAttribute('aria-label', 'Open Gyany, the help chat'); btn.setAttribute('aria-expanded', 'false'); btn.innerHTML = icon;
    if (cfg.lift) btn.style.bottom = cfg.lift + 'px';
    win = document.createElement('div');
    win.id = 'gy-win'; win.setAttribute('role', 'dialog'); win.setAttribute('aria-label', 'Gyany help chat');
    win.innerHTML = `<header><div class="av">G</div><div><div class="t">Gyany</div><div class="s">Your help chat</div></div><div class="sp"></div>
      <button type="button" id="gy-clear" aria-label="Clear chat" title="Clear chat">🗑</button><button type="button" id="gy-close" aria-label="Close chat" title="Close">✕</button></header>
      <div id="gy-body" aria-live="polite"></div><div id="gy-sug"></div>
      <form id="gy-form" autocomplete="off"><input id="gy-in" type="text" maxlength="400" placeholder="Ask how to do something…" aria-label="Your question"><button id="gy-send" type="submit">Send</button></form>`;
    document.body.append(btn, win);
    body = win.querySelector('#gy-body'); input = win.querySelector('#gy-in'); sugBox = win.querySelector('#gy-sug'); sendBtn = win.querySelector('#gy-send');
    if (cfg.lift && window.matchMedia('(min-width:601px)').matches) win.style.bottom = (cfg.lift + 64) + 'px';
    fabMove(btn, 'gy-fab-pos');
    btn.addEventListener('click', () => setOpen(!open));
    win.querySelector('#gy-close').addEventListener('click', () => setOpen(false));
    win.querySelector('#gy-clear').addEventListener('click', clearChat);
    win.querySelector('#gy-form').addEventListener('submit', e => { e.preventDefault(); const t = input.value; input.value = ''; ask(t); });
    input.addEventListener('input', typing);
    win.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });
  }

  // The welcome card: once per person, the first time they are in the portal after Gyany arrived.
  const INTRO = {
    students: {
      title: 'Hi, I am Gyany! 👋',
      text: 'I am your helper for this portal. Ask me how to see your routine, results, attendance or diary, or where to find anything. I explain the steps in simple words, in English or Bangla. Tap the round button any time.',
      asks: ['How do I see my attendance?', 'What is my result?', 'What is the Rewards Shop?'],
    },
    teachers: {
      title: 'Meet Gyany, your help assistant',
      text: 'Ask me how to find a screen or complete a task in the portal: attendance, routine, lesson plans, payslips, announcements and more. I can also show exam results: ask for a student by name, ID or class and roll, if they are your student. I cannot change anything. English or Bangla both work. The round button is always here.',
      asks: ['How do I record attendance?', 'Where do I see my payslip?', 'How do I create a quiz?'],
    },
  };
  let introEl = null, introTimer = null, introFor = '';
  function closeIntro(markDone) {
    clearTimeout(introTimer);
    if (introEl) { introEl.remove(); introEl = null; }
    btn.classList.remove('pulse');
    if (markDone) {
      try { localStorage.setItem('gy-intro-' + introFor, '1'); } catch (_) { /* private mode */ }
      call('intro_done', {}).catch(() => {});
    }
  }
  async function maybeIntro() {
    const id = who;
    if (!id || introEl || !btn.classList.contains('show')) return;
    try { if (localStorage.getItem('gy-intro-' + id)) return; } catch (_) { /* ignore */ }
    let r;
    try { r = await call('intro_check', {}); } catch (_) { return; }
    if (!r || !r.show || id !== who || open) { if (r && r.show === false) { try { localStorage.setItem('gy-intro-' + id, '1'); } catch (_) { /* ignore */ } } return; }
    const t = INTRO[cfg.portal === 'students' ? 'students' : 'teachers'];
    introFor = id;
    introEl = document.createElement('div');
    introEl.id = 'gy-intro'; introEl.setAttribute('role', 'region'); introEl.setAttribute('aria-label', 'Meet Gyany');
    introEl.innerHTML = `<button type="button" class="x" aria-label="Close">✕</button><h3>${esc(t.title)}</h3><p>${esc(t.text)}</p>
      <div class="qs">${t.asks.map((a, i) => `<button type="button" data-i="${i}">${esc(a)}</button>`).join('')}</div>
      <div class="row"><button type="button" class="go">Start chatting</button><button type="button" class="later">Maybe later</button></div>`;
    document.body.appendChild(introEl);
    const rect = btn.getBoundingClientRect();
    introEl.style.bottom = Math.max(12, window.innerHeight - rect.top + 14) + 'px';
    introEl.classList.add('show'); btn.classList.add('pulse');
    introEl.querySelector('.x').addEventListener('click', () => closeIntro(true));
    introEl.querySelector('.later').addEventListener('click', () => closeIntro(true));
    introEl.querySelector('.go').addEventListener('click', () => { closeIntro(true); setOpen(true); });
    introEl.querySelectorAll('.qs button').forEach(b => b.addEventListener('click', () => { const q = t.asks[Number(b.dataset.i)]; closeIntro(true); setOpen(true); setTimeout(() => ask(q), loaded ? 0 : 700); }));
    introTimer = setTimeout(() => closeIntro(true), 45000);   // not answered in 45 seconds: do not nag again
  }

  // Show the button only while someone is signed in; a different person gets a fresh window.
  function watch() {
    let a = null;
    try { a = cfg.auth(); } catch (_) { a = null; }
    const id = a ? JSON.stringify(a.user_id || (a.token || '').split('.')[0] || '') : '';
    if (!a) { btn.classList.remove('show'); if (open) setOpen(false); who = ''; loaded = false; return; }
    btn.classList.add('show');
    if (id !== who) { closeIntro(false); who = id; loaded = false; lastFaq = null; if (open) loadHistory(); setTimeout(maybeIntro, 2500); }
  }

  window.GYANY = {
    start(options) {
      if (cfg) return;
      cfg = options;
      const go = () => { build(); watch(); timer = setInterval(watch, 1500); };
      if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
    },
    open() { if (cfg) setOpen(true); },
    // Moves the chat into `host` and hides Gyany's own button and window. hooks = { open, close }.
    dock(host, hooks) {
      if (!cfg || !btn) return false;
      if (introEl) closeIntro(false);
      setOpen(false);
      [body, sugBox, win.querySelector('#gy-form')].forEach(n => host.appendChild(n));
      docked = hooks;
      document.body.classList.add('gy-docked');
      return true;
    },
    shown() { if (!loaded) loadHistory(); input.focus(); scroll(); },
    clear() { clearChat(); },
  };
})();
