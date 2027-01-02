// Study Zone: the XP jar on top, then Quizzes (js/quiz.js), Flashcards and Create
// (js/study-cards.js), Library (js/study-library.js), Badges and Ranks.
(function () {
  'use strict';

  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => Math.round(Number(v) || 0).toLocaleString('en-US');
  const safePhoto = v => (/^(https?:|data:image\/)/i.test(String(v || '')) ? String(v) : '');
  const MEDALS = ['🥇', '🥈', '🥉'];
  // The profile picture over the first letter, which stays if there is none.
  const face = r => `<span class="sz-av" aria-hidden="true">${esc(String(r.name || '?').charAt(0))}${safePhoto(r.photo) ? `<img src="${esc(safePhoto(r.photo))}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;

  let pane = null;
  let section = 'quizzes';
  let jar = null;
  let scope = 'class';
  let period = 'all';
  let wing = 'School';
  let seq = 0;
  let ver = null;        // { view, own, chosen }: the version being read (Bangla / English), kept for this student

  const READS = new Set(['xp_total', 'status', 'get_xp', 'get_ranks', 'get_winners', 'history', 'get_version', 'set_version', 'card_search']);

  async function request(action, payload = {}) {
    let json;
    if (window.CCPCStudyDemo) json = await window.CCPCStudyDemo(action, payload);
    else {
      const send = () => fetch('/api/study', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, token: window._quizToken || '', payload }),
        xpQuiet: READS.has(action),   // looking never changes XP (see xp-counter.js)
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
    if (!days) return jar.studied_today === false ? ' · <span class="sz-streak">🔥 Study today to start a streak</span>' : '';
    return ` · <span class="sz-streak"${jar.studied_today ? '' : ' title="Study today to keep it"'}>🔥 ${days}-day streak</span>`;
  }

  // ── Bangla Version / English Version ───────────────────────────────────────
  const SHORT = { 'Bangla Version': 'BV', 'English Version': 'EV' };
  const versionButton = () => (ver ? `<button type="button" class="sz-how sz-ver" data-szver aria-haspopup="dialog" aria-label="Reading ${esc(ver.view || 'both versions')}. Change" title="${esc(ver.view || 'Version')}">${SHORT[ver.view] || 'BV·EV'}</button>` : '');

  function openVersion() {
    if (!ver || document.getElementById('szv-back')) return;
    const mine = ver.own ? `${esc(ver.own)} (my section)` : 'My section';
    const choice = (value, title, note, on) => `<button type="button" data-pick-version="${value}" class="szv-opt ${on ? 'on' : ''}" aria-pressed="${on}"><b>${title}</b><small>${note}</small></button>`;
    const back = document.createElement('div');
    back.id = 'szv-back';
    back.setAttribute('role', 'dialog');
    back.setAttribute('aria-modal', 'true');
    back.setAttribute('aria-label', 'Choose your version');
    back.innerHTML = `<div class="szv-box">
      <h3>Which version do you read?</h3>
      <p>Flashcards and quizzes that have a Bangla and an English wording show the one you choose. It stays until you change it.</p>
      ${choice('Bangla Version', 'Bangla Version (BV)', 'বাংলা ভার্সন', ver.view === 'Bangla Version' && ver.chosen)}
      ${choice('English Version', 'English Version (EV)', 'English', ver.view === 'English Version' && ver.chosen)}
      ${choice('', mine, ver.own ? 'The usual choice for your section' : 'Not set for your section, so both show as written', !ver.chosen)}
      <button type="button" class="szv-close" data-szv-close>Close</button></div>`;
    const close = () => { back.remove(); };
    back.addEventListener('click', async e => {
      if (e.target === back || e.target.closest('[data-szv-close]')) { close(); return; }
      const b = e.target.closest('[data-pick-version]');
      if (!b) return;
      b.disabled = true;
      try {
        const data = await request('set_version', { version: b.dataset.pickVersion });
        ver = { view: data.version, own: data.own_version, chosen: data.chosen_version };
        close();
        const box = pane && pane.querySelector('[data-jar]');
        if (box && jar) box.innerHTML = jarHtml();
        show(section);   // read the open tab again in the new version
      } catch (err) {
        b.disabled = false;
        b.querySelector('small').textContent = err.message;
      }
    });
    document.body.appendChild(back);
    back.querySelector('.on, [data-pick-version]').focus();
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
          <div class="sz-small">${level.next === null ? 'Top level reached!' : `${num(level.next - jar.total)} XP to ${esc(level.next_name)}`} ${streakHtml()} · ${num(jar.month)} this month</div>
        </div>
        <div class="sz-tools"><button type="button" class="sz-how" data-how aria-label="How to earn XP">?</button><button type="button" class="sz-how sz-fonts" data-szfont aria-label="Choose fonts" title="Fonts">Aa</button>${versionButton()}</div>
      </div>
      <div class="sz-card sz-rules" hidden>
        <b>How to earn XP</b>
        <ul>${(jar.rules || []).map(r => `<li><span>${esc(r.label)}</span><b class="${r.xp < 0 ? 'minus' : ''}">${r.xp > 0 ? '+' : '−'}${num(Math.abs(r.xp))}</b></li>`).join('')}</ul>
        <p class="sz-small">In a quiz only your best try counts. XP arrives when you can see your result.</p>
        <a class="sz-guide" href="https://ccpc.getinstigen.com/xp-guide/students" target="_blank" rel="noopener">📘 How XP works: read the guide</a>
        ${(jar.recent || []).length ? `<b>Latest</b><ul>${jar.recent.map(r => `<li><span>${esc(r.title || (jar.rules || []).find(x => x.key === r.kind)?.label || r.kind)}</span><b class="${r.xp < 0 ? 'minus' : ''}">${r.xp > 0 ? '+' : '−'}${num(Math.abs(r.xp))}</b></li>`).join('')}</ul>` : ''}
      </div>`;
  }

  async function loadJar() {
    if (!pane) return;
    const owner = pane;
    try {
      const [data, version] = await Promise.all([request('get_xp'), request('get_version').catch(() => null)]);
      if (owner !== pane) return;
      jar = data;
      if (version) ver = { view: version.version, own: version.own_version, chosen: version.chosen_version };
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
  const seat = r => [r.class, r.section, r.roll].filter(v => v && v !== '--').join('-');

  // The crown a student holds with the stars behind it, and every badge with the name of its highest star.
  const HEX = /^#[0-9a-f]{6}$/i;
  const crownSvg = (color, size) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="M2.6 7.2 7.4 11 12 3.6 16.6 11l4.8-3.8-1.9 11.4h-15z" fill="${HEX.test(color) ? color : '#94a3b8'}" stroke="rgba(15,23,42,.55)" stroke-width="1.1" stroke-linejoin="round"/><rect x="4.5" y="19.6" width="15" height="2.4" rx="1" fill="${HEX.test(color) ? color : '#94a3b8'}" stroke="rgba(15,23,42,.55)" stroke-width=".9"/></svg>`;
  const crownTag = r => (r.crown
    ? `<span class="sz-crown" data-crown title="${esc(r.crown.name)}, ${num(r.stars)} stars">${crownSvg(r.crown.color, 16)}<small>${esc(r.crown.name)} · ★${num(r.stars)}</small></span>`
    : (r.stars ? `<span class="sz-crown"><small>★${num(r.stars)}</small></span>` : ''));
  const chipList = r => {
    const list = [
      ...(r.badges || []).map(b => `<span class="sz-bchip" data-badge>${esc(b.icon || '🏅')} ${esc(b.title)}${b.name ? ` · <em>${esc(b.name)}</em>` : ''} <i>${'★'.repeat(b.stars)}</i></span>`),
      ...(r.awards || []).map(a => `<span class="sz-bchip award" data-award${a.reason ? ` title="${esc(a.reason)}"` : ''}>${esc(a.icon || '🎖️')} ${esc(a.title)}</span>`),
    ];
    return list.length ? `<span class="sz-chips-row" data-chips>${list.join('')}</span>` : '';
  };
  const boardRow = (r, extra) => `
        <li class="${r.me ? 'me' : ''}" ${extra || ''}>
          <span class="sz-place${String(r.place).length > 2 ? ' wide' : ''}">${r.place <= 3 ? MEDALS[r.place - 1] : r.place}</span>
          ${face(r)}
          <span class="sz-grow"><b>${esc(r.name)}${r.me ? ' (you)' : ''}</b><small>${esc(seat(r))}</small>${crownTag(r)}${chipList(r)}</span>
          <b class="sz-xp">${num(r.xp)}</b>
        </li>`;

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
      // Further down than the list: the student's own place comes last, after a gap.
      const rows = (board.top || []).map(r => boardRow(r)).join('')
        + (board.me_row ? `<li class="sz-gap" aria-hidden="true">⋮</li>${boardRow(board.me_row, 'data-board-me')}` : '');
      const months = (past.months || []).map(m => `
        <li><b>${esc(new Date(`${m.month}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }))}</b>
        <span>${m.winners.map(w => `<span class="sz-winner">${MEDALS[w.place - 1] || ''} ${face(w)} <span>${esc(w.name)} <small>${esc(seat(w))} · ${num(w.xp)}</small></span></span>`).join('')}</span></li>`).join('');
      box.innerHTML = rankFrame(`
        <div class="sz-card sz-mine"><span>Your rank</span><b>#${me.place}</b><small>of ${num(board.size)} · ${num(me.xp)} XP${period === 'month' ? ' this month' : ''}</small></div>
        ${rows ? `<ol class="sz-card sz-board">${rows}</ol>` : `<div class="sz-card sz-center">Nobody has earned XP here ${period === 'month' ? 'this month' : 'yet'}. Be the first!</div>`}
        ${months ? `<h3 class="sz-h">Past monthly winners</h3><ul class="sz-card sz-months">${months}</ul>` : ''}`);
    } catch (err) {
      if (mine !== seq || !box.isConnected) return;
      box.innerHTML = rankFrame(`<div class="sz-card sz-center">${esc(err.message)}<button type="button" class="sz-btn" data-retry-ranks>Try again</button></div>`);
    }
  }

  // ── Badges, levels and targets ────────────────────────────────────────────

  // What to do for each badge measure.
  const TARGET = {
    xp: 'Earn XP', content: 'Get your flashcards and materials approved', quizzes: 'Take different quizzes',
    questions: 'Get your questions approved', students: 'Have classmates study what you made', minutes: 'Minutes classmates spend on what you made',
  };
  const won = t => t.goals.filter(g => t.value >= g).length;

  function badgesPage(status) {
    const tracks = status.tracks;
    const stars = tracks.reduce((s, t) => s + won(t), 0);
    const starsAll = tracks.reduce((s, t) => s + t.goals.length, 0);
    // the three goals nearest to being reached
    const next = tracks.filter(t => won(t) < t.goals.length)
      .map(t => ({ t, n: won(t), goal: t.goals[won(t)] }))
      .sort((a, b) => b.t.value / b.goal - a.t.value / a.goal)
      .slice(0, 3);
    const level = jar && jar.level;
    return `
      <a class="sz-guide" href="https://ccpc.getinstigen.com/xp-guide/students" target="_blank" rel="noopener">📘 How XP works: read the guide</a>
      ${jar && jar.levels ? `
        <h3 class="sz-h">Your level</h3>
        <ol class="sz-card sz-levels">${jar.levels.map(l => {
    const state = l.number < level.number ? 'done' : l.number === level.number ? 'now' : '';
    return `<li class="${state}"${state === 'now' ? ' aria-current="step"' : ''}>
            <span class="sz-lv" aria-hidden="true">${state === 'done' ? '✓' : l.number}</span>
            <b class="sz-grow">${esc(l.name)}</b>
            <small>${state === 'now' ? 'You are here' : state === 'done' ? 'Reached' : `${num(l.from - jar.total)} XP to go`}</small>
          </li>`;
  }).join('')}</ol>` : ''}
      ${next.length ? `
        <h3 class="sz-h">Your next targets</h3>
        <ul class="sz-card sz-targets">${next.map(({ t, n, goal }) => `
          <li>
            <b>${'★'.repeat(n + 1)} ${esc(t.names[n])}</b>
            <span>${esc(TARGET[t.key] || t.title)}: ${num(goal - t.value)} more ${esc(t.unit)}</span>
            <i class="sz-bar" aria-hidden="true"><i style="width:${Math.min(100, (t.value / goal) * 100).toFixed(1)}%"></i></i>
          </li>`).join('')}</ul>` : `<div class="sz-card sz-center">You have won all ${starsAll} stars!</div>`}
      <h3 class="sz-h">All badges · ${stars} of ${starsAll} ★</h3>
      <div class="sz-medals">${window.CCPCXpCounter ? window.CCPCXpCounter.badgesHtml(tracks, status.awards) : ''}</div>`;
  }

  async function loadBadges() {
    const box = pane && pane.querySelector('[data-body="badges"]');
    if (!box) return;
    if (!box.firstElementChild) box.innerHTML = '<div class="sz-card sz-center"><span class="cq-spin"></span></div>';
    try {
      const [status, xp] = await Promise.all([request('status'), request('get_xp')]);
      if (!box.isConnected) return;
      jar = xp;
      box.innerHTML = badgesPage(status);
    } catch (err) {
      if (box.isConnected) box.innerHTML = `<div class="sz-card sz-center">${esc(err.message)}<button type="button" class="sz-btn" data-retry-badges>Try again</button></div>`;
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
    else if (section === 'badges') loadBadges();
    else if (section === 'arena') window.CCPCArena && window.CCPCArena.mount(body);
    else if (section === 'shop') window.CCPCShop && window.CCPCShop.mount(body);
    else if (section === 'library') window.CCPCLibrary && window.CCPCLibrary.mount(body, request);
    else if (section === 'cards') window.CCPCCards && window.CCPCCards.study(body, request);
    else if (section === 'create') window.CCPCCards && window.CCPCCards.create(body, request);
    else if (window.CCPCQuiz) window.CCPCQuiz.mount(body);
  }

  function onClick(e) {
    const t = e.target.closest('[data-section], [data-scope], [data-period], [data-how], [data-szver], [data-retry-ranks], [data-retry-badges]');
    if (!t) return;
    if (t.hasAttribute('data-szver')) openVersion();
    else if (t.dataset.section) show(t.dataset.section);
    else if (t.dataset.scope) { scope = t.dataset.scope; loadRanks(); }
    else if (t.dataset.period) { period = t.dataset.period; loadRanks(); }
    else if (t.hasAttribute('data-retry-badges')) loadBadges();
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
          <button type="button" role="tab" data-section="arena"><i aria-hidden="true">⚔️</i> Arena</button>
          <button type="button" role="tab" data-section="shop"><i aria-hidden="true">🛍️</i> Shop</button>
          <button type="button" role="tab" data-section="cards"><i aria-hidden="true">🃏</i> Cards</button>
          <button type="button" role="tab" data-section="library"><i aria-hidden="true">📚</i> Library</button>
          <button type="button" role="tab" data-section="create"><i aria-hidden="true">✍️</i> Create</button>
          <button type="button" role="tab" data-section="badges"><i aria-hidden="true">🏅</i> Badges</button>
          <button type="button" role="tab" data-section="ranks"><i aria-hidden="true">🏆</i> Ranks</button>
        </div>
        <div data-body="quizzes"></div>
        <div data-body="arena" hidden></div>
        <div data-body="shop" hidden></div>
        <div data-body="cards" hidden></div>
        <div data-body="library" hidden></div>
        <div data-body="create" hidden></div>
        <div data-body="badges" hidden></div>
        <div data-body="ranks" hidden></div>
      </div>`;
      el.addEventListener('click', onClick);
    }
    show(section);
    loadJar();
    if (window.CCPCArena && section !== 'arena') window.CCPCArena.peek();
  }

  // A finished quiz may have added XP.
  window.addEventListener('ccpc-xp-changed', () => {
    if (pane && pane.isConnected) loadJar();
    if (window.CCPCXpCounter) window.CCPCXpCounter.soon();
  });
  // The top-corner badge saw a change: keep the jar in step.
  window.addEventListener('ccpc:xp', () => {
    if (!pane || !pane.isConnected) return;
    loadJar();
    if (section === 'badges') loadBadges();
  });

  // ── The badge in the top corner (js/xp-counter.js) ────────────────────────

  const HOW = {
    exam_mark: 'Study Zone → Quizzes. Only your best try of each quiz counts.',
    exam_negative: 'Wrong answers in a quiz that has negative marking.',
    card_approved: 'Study Zone → Create → Flashcard. Your teacher approves it.',
    card_picture: 'Add pictures to your flashcard. Up to 3 on each side.',
    question_approved: 'Write one question with your flashcard. Your teacher approves it.',
    material_approved: 'Study Zone → Create → PDF or video. Your teacher approves it.',
    card_viewed: 'Study Zone → Cards. Read a card you have not studied for 5 seconds.',
    card_studied_by_other: 'Each time a classmate studies your approved card.',
    material_studied_by_other: 'Each classmate who spends a minute on your approved material.',
    question_used: 'Each quiz a teacher builds with your approved question.',
    study_minute: 'Study Zone → Library. Read or watch; idle time does not count.',
    path_step: 'Study Zone → Library → Learning paths. Study a step until its time is full.',
    daily_first: 'Take a quiz, study a card or read for a minute, once a day.',
    streak_7: 'Study every day for a week.',
    visit: 'Open or come back to the portal. One visit counts each hour.',
    forum: 'Write a post or a reply on the forum.',
    record: 'Reply on a diary entry, or submit a group form.',
    profile: 'Every filled detail on your profile and its forms. Changing a value adds nothing.',
    challenge_play: 'Study Zone → Arena. Finish a duel with a classmate. Each of you plays once.',
    challenge_win: 'Study Zone → Arena. A bonus on top, for the higher score. A tie has no bonus.',
  };

  // How an Arena duel goes, with pictures, under the ways to earn XP.
  const ARENA_GUIDE = {
    title: '⚔️ How Arena duels work',
    intro: 'Challenge a classmate from your own class and section. Swipe to see each step.',
    steps: [
      { img: '/img/arena/1-home.jpg', title: '1. Open Arena', text: 'Study Zone → Arena. Challenges waiting for you are at the top.' },
      { img: '/img/arena/2-pick.jpg', title: '2. Pick a classmate', text: 'Choose a topic if your teacher allows it, then tap who to challenge.' },
      { img: '/img/arena/3-vs.jpg', title: '3. Accept', text: 'Both of you get the same questions and play once.' },
      { img: '/img/arena/4-sealed.jpg', title: '4. Score locked', text: 'Your score stays hidden until your classmate has played too.' },
      { img: '/img/arena/5-reveal.jpg', title: '5. The reveal', text: 'The higher score wins. Play = 5 XP, win = 25 more.' },
      { img: '/img/arena/6-rank.jpg', title: '6. Ranking', text: 'The student with the most XP wins the round.' },
    ],
  };

  // The signed-in student's id, read from the sign-in pass.
  function who() {
    const pass = window._quizToken;
    if (!pass) return '';
    try { return atob(pass.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')); } catch (_) { return ''; }
  }

  if (window.CCPCXpCounter) {
    window.CCPCXpCounter.start({
      who,
      // phones: in the top bar; computers: fixed in the top right corner
      slot: () => (window.matchMedia('(max-width: 991px)').matches ? '#xpSlotPhone' : null),
      // no celebration on top of a quiz or something being read
      busy: () => !!document.querySelector('.cq-stage, .sz-stage'),
      load: async visit => (await request('xp_total', visit ? { visit: true } : {})).total,
      history: async () => (await request('history')).rows,
      status: () => request('status'),
      details: async () => {
        const [data, gx] = await Promise.all([request('get_xp'), window.CCPCShop ? window.CCPCShop.request('balance').catch(() => null) : null]);
        const level = data.level;
        return {
          total: data.total,
          line: `${level.name} (level ${level.number}) · ${num(data.month)} this month${data.streak ? ` · 🔥 ${data.streak}-day streak` : ''}`,
          progress: level.progress,
          rows: (data.rules || []).map(r => ({ label: r.label, hint: HOW[r.key] || '', xp: Number(r.xp), cap: r.daily_cap, earned: Number((data.by_kind || {})[r.key]) || 0 })),
          note: 'The more you study, practise and share, the higher you climb.',
          gyanix: gx ? { mark: '💠', name: gx.currency, balance: gx.balance, hint: 'Spend them in the Shop. Spending never lowers your level.' } : null,
          guide: (data.rules || []).some(r => r.key === 'challenge_play') ? ARENA_GUIDE : null,
          actions: [
            { label: '📚 Study Zone', run: () => { section = 'quizzes'; window.switchTab('quizzes'); } },
            { label: '🛍️ Shop', run: () => { section = 'shop'; window.switchTab('quizzes'); } },
            { label: '⚔️ Arena', run: () => { section = 'arena'; window.switchTab('quizzes'); } },
            { label: '🏆 My rank', run: () => { section = 'ranks'; window.switchTab('quizzes'); } },
          ],
        };
      },
    });
  }

  // Smart floating tutorial button (only shown in Study Zone, hides on reset or active quiz).
  const TUT_VID = 'yUOAgPEYRUk';
  const TUT_URL = `https://youtu.be/${TUT_VID}`;
  let tutDismissed = false;

  function openTutModal() {
    document.getElementById('ccpc-study-tut-modal')?.remove();
    const wrap = document.createElement('div');
    wrap.id = 'ccpc-study-tut-modal';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.65);display:flex;align-items:center;justify-content:center;padding:16px;';
    wrap.innerHTML = `<div style="background:#fff;border-radius:20px;max-width:780px;width:100%;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.35);">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #e2e8f0;">
        <strong style="font-size:15px;color:#0f172a;">Study Zone Video Tutorial (Bangla)</strong>
        <button type="button" data-close style="background:none;border:0;font-size:20px;cursor:pointer;color:#64748b;line-height:1;">×</button>
      </div>
      <div style="padding:16px;">
        <div style="position:relative;width:100%;padding-top:56.25%;background:#020617;border-radius:14px;overflow:hidden;">
          <iframe style="position:absolute;inset:0;width:100%;height:100%;border:0;" src="https://www.youtube-nocookie.com/embed/${TUT_VID}?rel=0" title="CCPC Study Zone Tutorial" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
        </div>
        <div style="display:flex;justify-content:flex-end;margin-top:12px;">
          <a href="${TUT_URL}" target="_blank" rel="noopener" style="padding:8px 14px;border-radius:10px;background:#dc2626;color:#fff;font-size:12px;font-weight:700;text-decoration:none;">Open on YouTube</a>
        </div>
      </div>
    </div>`;
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) wrap.remove(); });
    document.body.appendChild(wrap);
  }

  function syncTutFab() {
    let fab = document.getElementById('ccpc-study-tut-fab');
    const tab = document.getElementById('tab-quizzes');
    const active = Boolean(pane && tab && !tab.classList.contains('hidden') && !tutDismissed);
    if (!active) { if (fab) fab.style.display = 'none'; return; }
    if (!fab) {
      fab = document.createElement('div');
      fab.id = 'ccpc-study-tut-fab';
      fab.style.cssText = 'position:fixed;bottom:84px;right:18px;z-index:42;display:flex;align-items:center;gap:4px;background:rgba(15,23,42,0.92);color:#fff;border:1.5px solid rgba(56,189,248,0.65);border-radius:999px;padding:6px 10px 6px 12px;box-shadow:0 8px 24px rgba(15,23,42,0.28);';
      fab.innerHTML = `<button type="button" data-tut-open style="display:inline-flex;align-items:center;gap:6px;background:none;border:0;color:#fff;font-size:12px;font-weight:700;cursor:pointer;padding:2px 4px;"><span style="display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:999px;background:#ef4444;font-size:10px;">▶</span><span>Tutorial</span></button><button type="button" data-tut-hide aria-label="Hide tutorial button" style="background:none;border:0;color:#94a3b8;font-size:14px;line-height:1;cursor:pointer;padding:2px 4px;">×</button>`;
      fab.querySelector('[data-tut-open]').addEventListener('click', openTutModal);
      fab.querySelector('[data-tut-hide]').addEventListener('click', () => { tutDismissed = true; fab.style.display = 'none'; });
      document.body.appendChild(fab);
    }
    fab.style.display = 'flex';
  }

  // Signing out or switching account.
  function reset() {
    document.getElementById('ccpc-study-tut-fab')?.remove();
    document.getElementById('ccpc-study-tut-modal')?.remove();
    if (window.CCPCCards) window.CCPCCards.reset();
    if (window.CCPCLibrary) window.CCPCLibrary.reset();
    if (window.CCPCShop) window.CCPCShop.reset();
    if (pane) { pane.removeEventListener('click', onClick); pane.innerHTML = ''; }
    pane = null;
    jar = null;
    ver = null;
    section = 'quizzes';
    scope = 'class';
    period = 'all';
    wing = 'School';
    seq++;
  }

  if (typeof MutationObserver !== 'undefined') {
    const startObs = () => {
      const tab = document.getElementById('tab-quizzes');
      if (tab) new MutationObserver(syncTutFab).observe(tab, { attributes: true, attributeFilter: ['class'], childList: true });
      syncTutFab();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObs);
    else startObs();
  }

  window.CCPCStudy = { mount, reset };
})();
