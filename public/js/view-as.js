// Student portal side of "view as a student" (opened by an Admin from the staff portal).
// Loaded in <head>. When the page is opened with ?viewas=<ticket> (or this tab already
// has a view-as session), it:
//   * keeps the Admin from touching the browser's saved student sign-in (this tab only),
//   * exchanges the ticket for the student's data (index.html calls CCPCViewAs.ticket()
//     and CCPCViewAs.begin(reply)),
//   * shows a banner, and blocks every save until the Admin presses "Switch to Edit"
//     (the staff tab asks the Admin to confirm).
(function () {
  'use strict';
  const KEY = 'ccpc_vas_student';
  const STAFF_ORIGIN = 'https://ccpc.getinstigen.com';

  const params = new URLSearchParams(location.search);
  const urlTicket = params.get('viewas');
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (_) { saved = null; }
  if (urlTicket) saved = null;   // a fresh ticket replaces whatever this tab had before
  const active = !!(urlTicket || (saved && saved.refresh));
  if (!active) { window.CCPCViewAs = { ticket: () => null, begin() {}, active: () => false, scope: () => '' }; return; }

  // The saved student sign-in lives in localStorage, shared by every tab of this site.
  // Hide it from this tab and never write to it, so the Admin's own browser is untouched.
  const BLOCK = new Set(['student_session', 'student_accounts']);
  const P = Storage.prototype, g = P.getItem, s = P.setItem, r = P.removeItem;
  P.getItem = function (k) { return BLOCK.has(k) ? null : g.apply(this, arguments); };
  P.setItem = function (k) { return BLOCK.has(k) ? undefined : s.apply(this, arguments); };
  P.removeItem = function (k) { return BLOCK.has(k) ? undefined : r.apply(this, arguments); };
  if (urlTicket) { try { history.replaceState(null, '', location.pathname + location.hash); } catch (_) { /* ignore */ } }

  const realFetch = window.fetch.bind(window);
  let state = null;   // { mode, log, name, id, refresh }
  let bannerTimer = 0;
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const persist = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ refresh: state.refresh, mode: state.mode, log: state.log, name: state.name, scope: state.scope || '' })); } catch (_) { /* ignore */ } };

  // ── view-only guard ──────────────────────────────────────────────────────
  const READ_ACTIONS = new Set('boot unread one comments profile club_targets reactors card_decks card_form card_search cards history library my_cards my_materials status xp_total canteen_active_orders canteen_history canteen_menu balance shop arena rivals standings duel viewas_login viewas_end'.split(' '));
  const READ_FIRST = new Set('get load list search find fetch read view check is has count lookup resolve preview export download stats summary report status history overview options show query validate verify exists available details leaderboard mine my today info'.split(' '));
  const WRITE_WORD = new Set('save set update create delete remove add mark submit send post upload record insert import reset change approve reject assign toggle publish touch beat ping track award claim redeem finish log visit login register enroll apply confirm cancel archive restore trigger generate issue pay transfer clear purge edit write store put patch rename replace reply react vote notify invite grant revoke place topup'.split(' '));
  const wordsOf = n => String(n || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9]+/g, ' ').trim().toLowerCase().split(' ').filter(Boolean);
  const isRead = name => {
    if (READ_ACTIONS.has(name)) return true;
    const w = wordsOf(name);
    return !!w.length && READ_FIRST.has(w[0]) && !w.slice(1).some(x => WRITE_WORD.has(x));
  };
  let msgTimer = 0;
  function flash(text) {
    const el = document.getElementById('vas-msg');
    if (!el) return;
    el.textContent = text; el.style.opacity = '1';
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => { el.style.opacity = '0'; }, 6000);
  }
  const deny = (msg, name) => { flash(msg); return Promise.resolve(new Response(JSON.stringify({ result: 'error', success: false, error: msg, message: msg, blocked: name || true }), { status: 200, headers: { 'Content-Type': 'application/json' } })); };

  window.fetch = function (input, init) {
    try {
      if (!state) return realFetch(input, init);
      const url = typeof input === 'string' ? input : (input && input.url) || String(input);
      const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      let path = url;
      try { const u = new URL(url, location.href); path = u.origin === location.origin ? u.pathname : u.href; } catch (_) { /* keep */ }
      const same = path.charAt(0) === '/';
      let body = null;
      if (init && typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch (_) { body = null; } }
      const name = body ? String(body.action || body.fn || '') : '';
      // Blocked in both modes: these make the student look active, earn XP or use their AI allowance.
      if (same && (path === '/api/help-chat' || path === '/api/bus-log')) return deny('Chat and tracking are switched off while viewing as a student.', path);
      if (same && path === '/api/feed' && (name === 'seen' || name === 'views' || name === 'shared')) return Promise.resolve(new Response('{"result":"success"}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
      if (name === 'study_beat') return deny('Study time is not counted while viewing as a student.', name);
      if (state.mode === 'edit') return realFetch(input, init);
      // Study Zone preview: the server only lets these four routes read for a preview pass, so let them through.
      if (state.scope === 'study' && same && /^\/api\/(study|quiz|challenge|shop)$/.test(path)) return realFetch(input, init);
      if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return realFetch(input, init);
      if (!same) return deny('Saving is blocked in View only mode. Press "Switch to Edit" to allow it.', 'upload');
      if (body && isRead(name)) return realFetch(input, init);
      return deny('Blocked in View only mode' + (name ? ' (' + name + ')' : '') + '. Press "Switch to Edit" to allow saving.', name);
    } catch (_) { return realFetch(input, init); }
  };

  // ── banner (fixed to the top; the page's own fixed bars are moved down) ──
  const css = document.createElement('style');
  css.textContent = ':root{--vas-h:38px}body{padding-top:var(--vas-h)!important}.mobile-header{top:var(--vas-h)!important}.sidebar-nav{top:var(--vas-h)!important;height:calc(100vh - var(--vas-h))!important}' +
    '#vas-banner{position:fixed;top:0;left:0;right:0;height:var(--vas-h);z-index:99999;display:flex;align-items:center;gap:8px;padding:0 10px;color:#fff;font:700 12px/1.2 system-ui,sans-serif;overflow:hidden}' +
    '#vas-banner b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:34vw}#vas-banner .vas-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '#vas-banner button{border:0;border-radius:8px;padding:5px 10px;font:800 11px system-ui,sans-serif;cursor:pointer;flex:none}' +
    '@media (max-width:600px){#vas-banner .vas-m{display:none}}';
  document.head.appendChild(css);

  function drawBanner() {
    if (!state || !document.body) return;
    let b = document.getElementById('vas-banner');
    if (!b) { b = document.createElement('div'); b.id = 'vas-banner'; b.className = 'ccpc-keep-colors'; document.body.appendChild(b); }
    const edit = state.mode === 'edit';
    b.style.background = edit ? '#b91c1c' : '#b45309';
    b.innerHTML =
      '<span style="font-weight:900;letter-spacing:.04em;text-transform:uppercase;font-size:10px;background:rgba(255,255,255,.2);border-radius:99px;padding:3px 8px;flex:none">' + (edit ? 'Editing' : (state.scope === 'study' ? 'Study Zone preview' : 'View only')) + '</span>' +
      '<span class="vas-t">' + (edit ? 'Acting as ' : (state.scope === 'study' ? 'Study Zone as ' : 'Viewing as ')) + '<b>' + esc(state.name) + '</b> · ' + esc(state.id) + '</span>' +
      '<span id="vas-msg" class="vas-m" style="opacity:0;transition:opacity .4s;font-weight:600;max-width:36vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>' +
      (edit ? '<button type="button" data-vas="view" style="background:rgba(255,255,255,.22);color:#fff">View only</button>' : (state.scope === 'study' ? '' : '<button type="button" data-vas="edit" style="background:rgba(255,255,255,.22);color:#fff">Switch to Edit</button>')) +
      '<button type="button" data-vas="exit" style="background:#fff;color:#7c2d12">Exit</button>';
    b.querySelectorAll('button').forEach(x => x.addEventListener('click', onClick));
  }

  async function exchange(ticket, action) {
    const res = await realFetch('/api/portal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: action || 'viewas_login', payload: { ticket } }) });
    return res.json().catch(() => null);
  }

  async function onClick(ev) {
    const what = ev.currentTarget.getAttribute('data-vas');
    if (what === 'exit') {
      try { await exchange(state.refresh, 'viewas_end'); } catch (_) { /* the log is closed on a best effort basis */ }
      try { sessionStorage.removeItem(KEY); } catch (_) { /* ignore */ }
      clearInterval(bannerTimer);
      state = null;   // stop the banner and the guard: the session is over
      document.body.innerHTML = '<div style="font:700 15px system-ui,sans-serif;padding:40px;text-align:center;color:#334155">Session ended. You can close this tab.</div>';
      try { window.close(); } catch (_) { /* may not be allowed */ }
      return;
    }
    if (what === 'view') { state.mode = 'view'; persist(); drawBanner(); return; }
    if (what === 'edit') {
      if (!window.opener) { flash('Open this student again from Administration > View as user to switch to Edit.'); return; }
      flash('Waiting for you to confirm in the staff tab…');
      window.opener.postMessage({ type: 'vas-edit', log: state.log }, STAFF_ORIGIN);
    }
  }

  window.addEventListener('message', async ev => {
    if (ev.origin !== STAFF_ORIGIN || !state) return;
    const m = ev.data || {};
    if (m.type === 'vas-denied') { flash(m.message || 'Editing was not allowed.'); return; }
    if (m.type !== 'vas-ticket' || !m.ticket) return;
    const j = await exchange(m.ticket);
    if (j && j.result === 'success' && j.mode === 'edit') {
      state.mode = 'edit'; state.refresh = j.refresh || state.refresh; persist(); drawBanner();
    } else flash((j && j.message) || 'Could not switch to Edit.');
  });

  window.CCPCViewAs = {
    active: () => true,
    // 'study' when a teacher or the Principal is only previewing this student's Study Zone
    scope: () => (state && state.scope) || (saved && saved.scope) || '',
    // index.html: the ticket to exchange (from the link, or this tab's saved refresh ticket)
    ticket: () => urlTicket || (saved && saved.refresh) || null,
    // index.html: the student's data arrived. Start the guard and banner.
    begin(reply) {
      let mode = reply.mode === 'edit' ? 'edit' : 'view';
      if (!urlTicket && saved && saved.mode === 'view') mode = 'view';   // "View only" chosen earlier in this tab sticks
      if (reply.scope === 'study') mode = 'view';
      state = { scope: reply.scope === 'study' ? 'study' : '', mode, log: reply.log, refresh: reply.refresh, name: (reply.data && reply.data.student_name) || '', id: (reply.data && reply.data.student_id) || '' };
      persist();
      drawBanner();
      clearInterval(bannerTimer);
      bannerTimer = setInterval(drawBanner, 3000);
    },
  };
})();
