// Study Zone: the XP jar on top, then Quizzes (js/quiz.js), Flashcards and Create
// (js/study-cards.js), Library (js/study-library.js) and Ranks.
(function () {
  'use strict';

  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => Math.round(Number(v) || 0).toLocaleString('en-US');
  const safePhoto = v => (/^(https?:|data:image\/)/i.test(String(v || '')) ? String(v) : '');
  const MEDALS = ['🥇', '🥈', '🥉'];

  let pane = null;
  let section = 'quizzes';
  let jar = null;
  let scope = 'class';
  let period = 'all';
  let wing = 'School';
  let seq = 0;

  async function request(action, payload = {}) {
    let json;
    if (window.CCPCStudyDemo) json = await window.CCPCStudyDemo(action, payload);
    else {
      const send = () => fetch('/api/study', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, token: window._quizToken || '', payload }),
      });
      let res;
      try {
        res = await send();
        if (res.status === 401 && window.quizReauth && await window.quizReauth()) res = await send();
      } catch (_) {
        throw new Error('No connection. Check your internet.');
      }
      json = await res.json().catch(() => null);
    }
    if (!json || json.result !== 'success') throw new Error((json && json.message) || 'Something went wrong. Please try again.');
    return json;
  }

  // ── The jar ───────────────────────────────────────────────────────────────

  // Days in a row with a quiz or a new card.
  function streakHtml() {
    const days = Number(jar.streak) || 0;
    if (!days) return jar.studied_today === false ? '<div class="sz-streak">🔥 Study today to start a streak</div>' : '';
    return `<div class="sz-streak">🔥 ${days}-day streak${jar.studied_today ? '' : ' · study today to keep it'}</div>`;
  }

  function jarHtml() {
    if (!jar) return '<div class="sz-jar"><span class="cq-spin"></span></div>';
    const level = jar.level;
    return `
      <div class="sz-jar">
        <div class="sz-level" aria-hidden="true">${level.number}</div>
        <div class="sz-grow">
          <div class="sz-jar-top"><b>${esc(level.name)}</b><span data-xp-total>${num(jar.total)} XP</span></div>
          <div class="sz-bar" role="progressbar" aria-valuenow="${level.progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Progress to the next level"><i style="width:${level.progress}%"></i></div>
          <div class="sz-small">${level.next === null ? 'Top level reached!' : `${num(level.next - jar.total)} XP to ${esc(level.next_name)}`} · ${num(jar.month)} this month</div>
          ${streakHtml()}
        </div>
        <button type="button" class="sz-how" data-how aria-label="How to earn XP">?</button>
      </div>
      <div class="sz-card sz-rules" hidden>
        <b>How to earn XP</b>
        <ul>${(jar.rules || []).map(r => `<li><span>${esc(r.label)}</span><b class="${r.xp < 0 ? 'minus' : ''}">${r.xp > 0 ? '+' : '−'}${num(Math.abs(r.xp))}</b></li>`).join('')}</ul>
        <p class="sz-small">In a quiz only your best try counts. XP arrives when you can see your result.</p>
        ${(jar.recent || []).length ? `<b>Latest</b><ul>${jar.recent.map(r => `<li><span>${esc(r.title || (jar.rules || []).find(x => x.key === r.kind)?.label || r.kind)}</span><b class="${r.xp < 0 ? 'minus' : ''}">${r.xp > 0 ? '+' : '−'}${num(Math.abs(r.xp))}</b></li>`).join('')}</ul>` : ''}
      </div>`;
  }

  async function loadJar() {
    if (!pane) return;
    const owner = pane;
    try {
      const data = await request('get_xp');
      if (owner !== pane) return;
      jar = data;
      const box = pane.querySelector('[data-jar]');
      if (box) box.innerHTML = jarHtml();
    } catch (err) {
      if (owner !== pane) return;
      const box = pane.querySelector('[data-jar]');
      if (box && !jar) box.innerHTML = '';   // the quizzes still work without the jar
    }
  }

  // ── Ranks ─────────────────────────────────────────────────────────────────

  const scopes = () => [['section', 'Section'], ['class', 'Class'], ['wing', wing], ['all', 'Institution']];
  const chips = (name, list, current) => `<div class="sz-chips" role="group">${list.map(([v, label]) => `<button type="button" data-${name}="${v}" aria-pressed="${v === current}" class="${v === current ? 'on' : ''}">${esc(label)}</button>`).join('')}</div>`;
  const seat = r => [r.class, r.section].filter(Boolean).join(' ');

  function rankFrame(body) {
    return `${chips('scope', scopes(), scope)}${chips('period', [['all', 'All time'], ['month', 'This month']], period)}${body}`;
  }

  async function loadRanks() {
    const box = pane && pane.querySelector('[data-body="ranks"]');
    if (!box) return;
    const mine = ++seq;
    box.innerHTML = rankFrame('<div class="sz-card sz-center"><span class="cq-spin"></span></div>');
    try {
      const [board, past] = await Promise.all([
        request('get_ranks', { scope, period }),
        request('get_winners', { scope }).catch(() => ({ months: [] })),
      ]);
      if (mine !== seq || !box.isConnected) return;
      if (board.wing) wing = board.wing;
      const me = board.me || { place: '—', xp: 0 };
      const rows = (board.top || []).map(r => `
        <li class="${r.me ? 'me' : ''}">
          <span class="sz-place">${r.place <= 3 ? MEDALS[r.place - 1] : r.place}</span>
          ${r.place <= 3 && safePhoto(r.photo) ? `<img src="${esc(safePhoto(r.photo))}" alt="" loading="lazy">` : ''}
          <span class="sz-grow"><b>${esc(r.name)}${r.me ? ' (you)' : ''}</b><small>${esc(seat(r))}</small></span>
          <b class="sz-xp">${num(r.xp)}</b>
        </li>`).join('');
      const months = (past.months || []).map(m => `
        <li><b>${esc(new Date(`${m.month}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }))}</b>
        <span>${m.winners.map(w => `${MEDALS[w.place - 1] || ''} ${esc(w.name)} <small>${esc(seat(w))} · ${num(w.xp)}</small>`).join('<br>')}</span></li>`).join('');
      box.innerHTML = rankFrame(`
        <div class="sz-card sz-mine"><span>Your rank</span><b>#${me.place}</b><small>of ${num(board.size)} · ${num(me.xp)} XP${period === 'month' ? ' this month' : ''}</small></div>
        ${rows ? `<ol class="sz-card sz-board">${rows}</ol>` : `<div class="sz-card sz-center">Nobody has earned XP here ${period === 'month' ? 'this month' : 'yet'}. Be the first!</div>`}
        ${months ? `<h3 class="sz-h">Past monthly winners</h3><ul class="sz-card sz-months">${months}</ul>` : ''}`);
    } catch (err) {
      if (mine !== seq || !box.isConnected) return;
      box.innerHTML = rankFrame(`<div class="sz-card sz-center">${esc(err.message)}<button type="button" class="sz-btn" data-retry-ranks>Try again</button></div>`);
    }
  }

  // ── Shell ─────────────────────────────────────────────────────────────────

  function show(next) {
    section = next;
    pane.querySelectorAll('[data-section]').forEach(b => {
      b.classList.toggle('on', b.dataset.section === section);
      b.setAttribute('aria-selected', String(b.dataset.section === section));
    });
    pane.querySelectorAll('[data-body]').forEach(b => { b.hidden = b.dataset.body !== section; });
    const body = pane.querySelector(`[data-body="${section}"]`);
    if (window.CCPCCards && section !== 'cards') window.CCPCCards.pause();
    if (window.CCPCLibrary && section !== 'library') window.CCPCLibrary.pause();
    if (section === 'ranks') loadRanks();
    else if (section === 'library') window.CCPCLibrary && window.CCPCLibrary.mount(body, request);
    else if (section === 'cards') window.CCPCCards && window.CCPCCards.study(body, request);
    else if (section === 'create') window.CCPCCards && window.CCPCCards.create(body, request);
    else if (window.CCPCQuiz) window.CCPCQuiz.mount(body);
  }

  function onClick(e) {
    const t = e.target.closest('[data-section], [data-scope], [data-period], [data-how], [data-retry-ranks]');
    if (!t) return;
    if (t.dataset.section) show(t.dataset.section);
    else if (t.dataset.scope) { scope = t.dataset.scope; loadRanks(); }
    else if (t.dataset.period) { period = t.dataset.period; loadRanks(); }
    else if (t.hasAttribute('data-how')) { const rules = pane.querySelector('.sz-rules'); rules.hidden = !rules.hidden; }
    else loadRanks();
  }

  function mount(el) {
    if (pane !== el || !el.querySelector('[data-jar]')) {
      pane = el;
      el.innerHTML = `<div class="sz">
        <div data-jar>${jarHtml()}</div>
        <div class="sz-tabs" role="tablist">
          <button type="button" role="tab" data-section="quizzes"><i aria-hidden="true">🎮</i> Quizzes</button>
          <button type="button" role="tab" data-section="cards"><i aria-hidden="true">🃏</i> Cards</button>
          <button type="button" role="tab" data-section="library"><i aria-hidden="true">📚</i> Library</button>
          <button type="button" role="tab" data-section="create"><i aria-hidden="true">✍️</i> Create</button>
          <button type="button" role="tab" data-section="ranks"><i aria-hidden="true">🏆</i> Ranks</button>
        </div>
        <div data-body="quizzes"></div>
        <div data-body="cards" hidden></div>
        <div data-body="library" hidden></div>
        <div data-body="create" hidden></div>
        <div data-body="ranks" hidden></div>
      </div>`;
      el.addEventListener('click', onClick);
    }
    show(section);
    loadJar();
  }

  // A finished quiz may have added XP.
  window.addEventListener('ccpc-xp-changed', () => { if (pane && pane.isConnected) loadJar(); });

  // Signing out or switching account.
  function reset() {
    if (window.CCPCCards) window.CCPCCards.reset();
    if (window.CCPCLibrary) window.CCPCLibrary.reset();
    if (pane) { pane.removeEventListener('click', onClick); pane.innerHTML = ''; }
    pane = null;
    jar = null;
    section = 'quizzes';
    scope = 'class';
    period = 'all';
    wing = 'School';
    seq++;
  }

  window.CCPCStudy = { mount, reset };
})();
