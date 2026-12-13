// Arena: challenge a classmate to a quiz duel (Study Zone > Arena).
// The server is app/api/challenge/route.js; the duel itself is played on the quiz screen (js/quiz.js, CCPCQuiz.playDuel).
(function () {
  'use strict';

  const THEMES = {
    ocean: ['#0B3D91', '#1E88E5'], sunset: ['#7B1E5A', '#E8553D'], forest: ['#0F5132', '#2E9E66'],
    galaxy: ['#24124A', '#6A3FD8'], candy: ['#7A1450', '#D63A8A'], ember: ['#5A1A00', '#C2570C'],
  };
  const STATE = { open: ['Open', 'ok'], paused: ['Paused', 'warn'], scheduled: ['Starts soon', 'info'], ended: ['Ended', 'off'], closed: ['Finished', 'off'] };

  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const safePhoto = v => (/^(https?:|data:image\/)/i.test(String(v || '')) ? String(v) : '');
  const themeStyle = name => { const t = THEMES[name] || THEMES.ocean; return `--t1:${t[0]};--t2:${t[1]}`; };
  const calm = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clock = sec => { const s = Math.max(0, Math.round(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const when = v => (v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

  let pane = null;
  let data = null;            // the last "arena" answer
  let offset = 0;             // server clock minus this phone's clock
  let stage = null;           // the full-screen sheet
  let timer = null;
  let seq = 0;

  const READS = new Set(['rivals', 'standings']);

  async function request(action, payload = {}) {
    let json;
    if (window.CCPCArenaDemo) json = await window.CCPCArenaDemo(action, payload);
    else {
      const send = () => fetch('/api/challenge', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, token: window._quizToken || '', payload }),
        xpQuiet: READS.has(action),
      });
      let res;
      try {
        res = await send();
        if (res.status === 401 && window.quizReauth && await window.quizReauth()) res = await send();
      } catch (_) { throw new Error('No connection. Check your internet.'); }
      json = await res.json().catch(() => null);
    }
    if (!json || json.result !== 'success') throw new Error((json && json.message) || 'Something went wrong. Please try again.');
    return json;
  }

  const now = () => Date.now() + offset;
  function left(iso) {
    const ms = Date.parse(iso) - now();
    if (!(ms > 0)) return 'time is up';
    const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
    return d ? `${plural(d, 'day')} ${h} h left` : h ? `${h} h ${m % 60} min left` : `${Math.max(1, m)} min left`;
  }

  const RINGS = { gold: '#f59e0b', emerald: '#10b981', royal: '#6366f1', flame: '#ef4444', ice: '#38bdf8', rose: '#ec4899' };
  const avatar = (name, photo, frame) => `<span class="ar-av${RINGS[frame] ? ' ar-ring' : ''}" ${RINGS[frame] ? `style="--ring:${RINGS[frame]}" ` : ''}aria-hidden="true">${esc(String(name || '?').charAt(0))}${safePhoto(photo) ? `<img src="${esc(safePhoto(photo))}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
  const chip = (kind, text) => `<span class="ar-chip ${kind}">${esc(text)}</span>`;

  // The red number on the Arena tab: duels waiting for this student.
  function dot(n) {
    const tab = document.querySelector('.sz-tabs [data-section="arena"]');
    if (!tab) return;
    const old = tab.querySelector('.ar-dot');
    if (old) old.remove();
    if (n > 0) tab.insertAdjacentHTML('beforeend', `<b class="ar-dot" aria-label="${n} waiting">${n > 9 ? '9+' : n}</b>`);
  }

  // ── The tab ───────────────────────────────────────────────────────────────

  function statusOf(d) {
    if (d.needs_my_answer) return ['warn', `${d.rival.name} challenged you!`];
    if (d.waiting_for_rival) return ['info', `Waiting for ${d.rival.name} to reply`];
    if (d.status === 'accepted') {
      if (d.my_state === 'finished') return ['info', `Your score is locked · waiting for ${d.rival.name}`];
      return ['warn', d.my_state === 'playing' ? 'Your duel is running: finish it!' : (d.rival_state === 'finished' ? `${d.rival.name} has played. Your turn!` : 'Accepted: play when you are ready')];
    }
    if (d.status === 'done') return [d.result && d.result.winner === 'me' ? 'ok' : d.result && d.result.winner === 'rival' ? 'off' : 'info', d.result && d.result.winner === 'me' ? 'You won! 🏆' : d.result && d.result.winner === 'rival' ? `${d.rival.name} won` : 'Draw 🤝'];
    if (d.status === 'declined') return ['off', 'Declined'];
    if (d.status === 'expired') return ['off', 'Time ran out'];
    return ['off', d.status];
  }

  function duelCard(d) {
    const [kind, text] = statusOf(d);
    const urgent = d.needs_my_answer || (d.status === 'accepted' && d.my_state !== 'finished');
    return `<button type="button" class="ar-duel ${urgent ? 'urgent' : ''}" data-duel="${d.id}" style="${themeStyle(d.theme)}">
      <span class="ar-vs">${avatar(data && data.me ? data.me.name : "Me")}<i>VS</i>${avatar(d.rival.name)}</span>
      <span class="ar-grow"><b>${esc(d.rival.name)}</b><small>${esc(d.round_title)}${d.topic ? ' · ' + esc(d.topic) : ''}</small>
        <span class="ar-line ${kind}">${esc(text)}</span>
        ${d.status === 'pending' || d.status === 'accepted' ? `<small>${esc(left(d.expires_at))}</small>` : ''}</span>
      <span class="ar-go" aria-hidden="true">›</span></button>`;
  }

  function roundCard(r) {
    const [label, kind] = STATE[r.state] || ['', 'off'];
    const open = r.state === 'open';
    return `<article class="ar-round" style="${themeStyle(r.theme)}">
      <div class="ar-round-top"><b>${esc(r.title)}</b>${chip(kind, label)}</div>
      <p class="ar-soft">${esc([r.subject, r.chapter].filter(Boolean).join(' · '))}${r.teacher ? ` · by ${esc(r.teacher)}` : ''}</p>
      <ul class="ar-facts"><li>❓ ${plural(r.per_duel, 'question')}</li><li>⏱ ${r.question_sec} s each</li><li>📅 ${r.state === 'closed' ? 'Closed' : 'Closes'} ${esc(when(r.closes_at))}</li><li>⚔️ ${r.sent} of ${r.max_sent} challenges sent</li></ul>
      ${r.champions && r.champions.length ? `<p class="ar-crown">👑 Winner: ${r.champions.map(c => esc(c.name) + (c.me ? ' (you!)' : '')).join(', ')}</p>` : ''}
      <div class="ar-actions">
        ${open ? (r.sent >= r.max_sent ? '<span class="ar-soft">You used all your challenges in this round.</span>' : `<button type="button" class="ar-btn" data-challenge="${r.id}">⚔️ Challenge a classmate</button>`) : ''}
        ${r.state === 'paused' ? '<span class="ar-soft">Your teacher paused this round.</span>' : ''}
        <button type="button" class="ar-btn plain" data-standings="${r.id}">🏆 Ranking</button>
      </div></article>`;
  }

  function render() {
    if (!pane) return;
    const todo = data.duels.filter(d => d.needs_my_answer || (d.status === 'accepted' && d.my_state !== 'finished'));
    const rest = data.duels.filter(d => !todo.includes(d));
    pane.innerHTML = `<div class="ar">
      ${todo.length ? `<h3 class="ar-h">⚡ Your move</h3><div class="ar-list">${todo.map(duelCard).join('')}</div>` : ''}
      <h3 class="ar-h">Rounds</h3>
      ${data.rounds.length ? `<div class="ar-rounds">${data.rounds.map(roundCard).join('')}</div>`
    : '<div class="ar-empty"><b>⚔️ No challenge round yet</b><span>When your teacher starts a round for your class and section, it appears here.</span></div>'}
      ${rest.length ? `<h3 class="ar-h">My duels</h3><div class="ar-list">${rest.map(duelCard).join('')}</div>` : ''}
    </div>`;
    dot(data.waiting);
  }

  async function load(quiet) {
    if (!pane) return;
    const owner = pane, mine = ++seq;
    if (!quiet && !data) pane.innerHTML = '<div class="ar"><div class="ar-empty"><span class="cq-spin"></span></div></div>';
    try {
      const res = await request('arena');
      if (owner !== pane || mine !== seq) return;
      data = res;
      offset = Date.parse(res.server_now) - Date.now();
      render();
    } catch (err) {
      if (owner !== pane || mine !== seq) return;
      if (quiet && data) return;
      pane.innerHTML = `<div class="ar"><div class="ar-empty"><b>${esc(err.message)}</b><button type="button" class="ar-btn" data-retry>Try again</button></div></div>`;
    }
  }

  function mount(el) {
    if (pane !== el) {
      pane = el;
      data = null;
      el.addEventListener('click', onPaneClick);
    }
    load();
    clearInterval(timer);
    // Replies arrive while the tab is open: look again now and then (and only while it is on screen).
    timer = setInterval(() => { if (!pane || !pane.isConnected) { clearInterval(timer); return; } if (!pane.hidden && !stage && !document.hidden) load(true); }, 25000);
  }

  // Study Zone asks once, so the red number shows before the student opens the tab.
  async function peek() {
    try { const res = await request('arena'); offset = Date.parse(res.server_now) - Date.now(); dot(res.waiting); } catch (_) { /* the tab shows the problem when opened */ }
  }

  function onPaneClick(e) {
    const t = e.target.closest('[data-duel], [data-challenge], [data-standings], [data-retry]');
    if (!t) return;
    if (t.dataset.duel) openDuel(Number(t.dataset.duel));
    else if (t.dataset.challenge) openChallenge(Number(t.dataset.challenge));
    else if (t.dataset.standings) openStandings(Number(t.dataset.standings));
    else load();
  }

  // ── The full-screen sheet ─────────────────────────────────────────────────

  function openStage(theme) {
    if (!stage) {
      stage = document.createElement('div');
      stage.className = 'ar-stage';
      stage.setAttribute('role', 'dialog');
      stage.setAttribute('aria-modal', 'true');
      stage.setAttribute('aria-label', 'Arena');
      document.body.appendChild(stage);
      document.body.classList.add('ar-lock');
      stage.addEventListener('click', onStageClick);
      history.pushState({ arStage: true }, '');
    }
    stage.setAttribute('style', themeStyle(theme));
  }
  function closeStage(refresh = true) {
    if (!stage) return;
    stage.remove();
    stage = null;
    document.body.classList.remove('ar-lock');
    if (refresh) load(true);
  }
  // Back closes the sheet first (before the portal's own Back handler).
  window.addEventListener('popstate', e => {
    if (!stage) return;
    e.stopImmediatePropagation();
    closeStage();
  }, true);

  const topBar = title => `<div class="ar-top"><button type="button" class="ar-round-btn" data-a="close" aria-label="Close">✕</button><b class="ar-grow">${esc(title || '')}</b></div>`;
  const loading = () => '<div class="ar-center"><span class="cq-spin light"></span></div>';
  const toast = message => {
    const el = document.createElement('div');
    el.className = 'cq-toast';
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  };

  // ── Challenge someone ─────────────────────────────────────────────────────

  let pick = null;

  async function openChallenge(roundId) {
    const round = data.rounds.find(r => r.id === roundId);
    if (!round) return;
    pick = { round, rival: null, topic: round.pick_mode === 'student' ? '' : null, list: [], find: '' };
    openStage(round.theme);
    stage.innerHTML = topBar('Challenge a classmate') + loading();
    try {
      pick.list = (await request('rivals', { round_id: roundId })).rivals;
      if (stage) drawChallenge();
    } catch (err) {
      if (stage) stage.innerHTML = `${topBar('Challenge a classmate')}<div class="ar-center"><div class="ar-panel"><b>${esc(err.message)}</b><button type="button" class="ar-btn solid" data-a="close">Close</button></div></div>`;
    }
  }

  function drawChallenge() {
    const { round } = pick;
    const q = pick.find.trim().toLowerCase();
    const list = pick.list.filter(r => !q || r.name.toLowerCase().includes(q));
    const ready = pick.rival && (pick.topic === null || pick.topic);
    stage.innerHTML = `${topBar(round.title)}
      <div class="ar-body">
        ${round.pick_mode === 'student' ? `<h3>1 · Pick a topic</h3><p class="ar-soft2">The questions are drawn at random from it. You and your classmate get the same ones.</p>
          <div class="ar-topics">${round.topics.map(t => `<button type="button" class="${pick.topic === t.name ? 'on' : ''}" data-topic="${esc(t.name)}">${esc(t.name)}<small>${plural(t.count, 'question')}</small></button>`).join('')}</div>` : `<p class="ar-soft2">${plural(round.per_duel, 'random question')} · ${round.question_sec} s each. The system picks them; you and your classmate get the same ones.</p>`}
        <h3>${round.pick_mode === 'student' ? '2 · ' : ''}Pick who to challenge</h3>
        <input type="search" class="ar-search" data-find placeholder="Search your classmates…" value="${esc(pick.find)}" aria-label="Search classmates">
        ${list.length ? `<ul class="ar-rivals">${list.map(r => `<li><button type="button" class="${pick.rival === r.id ? 'on' : ''}" data-rival="${esc(r.id)}">${avatar(r.name, r.photo)}<span class="ar-grow"><b>${esc(r.name)}</b><small>${r.roll ? 'Roll ' + esc(r.roll) : ''}${r.wins ? ` · 🏆 ${plural(r.wins, 'win')}` : ''}</small></span><i aria-hidden="true">${pick.rival === r.id ? '✓' : '⚔️'}</i></button></li>`).join('')}</ul>`
    : `<div class="ar-panel"><b>${pick.list.length ? 'Nobody matches your search.' : 'No classmates left to challenge in this round.'}</b></div>`}
      </div>
      <div class="ar-foot"><button type="button" class="ar-btn solid wide" data-a="send" ${ready ? '' : 'disabled'}>${ready ? `⚔️ Challenge ${esc(pick.list.find(r => r.id === pick.rival).name)}` : 'Choose to continue'}</button>
        <small>They have ${round.pair_hours} hours to reply and play. Each of you plays once.</small></div>`;
    const search = stage.querySelector('[data-find]');
    if (search && pick.find) { search.focus(); search.setSelectionRange(search.value.length, search.value.length); }
  }

  async function send() {
    const button = stage.querySelector('[data-a="send"]');
    button.disabled = true;
    try {
      await request('send', { round_id: pick.round.id, opponent_id: pick.rival, topic: pick.topic || undefined });
      const name = pick.list.find(r => r.id === pick.rival).name;
      closeStage(false);
      toast(`Challenge sent to ${name}!`);
      load(true);
    } catch (err) {
      toast(err.message);
      button.disabled = false;
    }
  }

  // ── One duel: VS screen, sealed screen, reveal ───────────────────────────

  let duel = null;

  async function openDuel(id) {
    const card = data && data.duels.find(d => d.id === id);
    openStage(card ? card.theme : 'ocean');
    stage.innerHTML = topBar('Duel') + loading();
    await refreshDuel(id);
  }

  async function refreshDuel(id) {
    try {
      duel = await request('duel', { id });
      offset = Date.parse(duel.server_now) - Date.now();
      if (stage) drawDuel();
    } catch (err) {
      if (stage) stage.innerHTML = `${topBar('Duel')}<div class="ar-center"><div class="ar-panel"><b>${esc(err.message)}</b><button type="button" class="ar-btn solid" data-a="close">Close</button></div></div>`;
    }
  }

  const side = (who, tag) => `<div class="ar-side">${avatar(who.name, who.photo, who.frame)}<b>${esc(who.name)}</b>${who.title ? `<span class="ar-title">${esc(who.title)}</span>` : ''}<small>${esc(who.level)}</small><small>🏆 ${plural(who.wins, 'win')}</small>${tag ? `<em>${esc(tag)}</em>` : ''}</div>`;
  const vsHead = d => `<div class="ar-vsrow">${side(duel.me, 'You')}<span class="ar-vsbig">VS</span>${side(duel.rival, '')}</div>
    ${duel.head_to_head.me + duel.head_to_head.rival ? `<p class="ar-h2h">Face to face: you ${duel.head_to_head.me} – ${duel.head_to_head.rival} ${esc(duel.rival.name)}</p>` : ''}
    <p class="ar-soft2">${esc(d.round_title)}${d.topic ? ' · ' + esc(d.topic) : ''} · ${plural(d.questions, 'question')}${d.question_sec ? ' · ' + d.question_sec + ' s each' : ''}</p>`;

  function drawDuel() {
    const d = duel.duel;
    openStage(d.theme);
    let inner;
    if (d.status === 'done' || d.status === 'expired') inner = revealHtml(d);
    else if (d.needs_my_answer) {
      inner = `${vsHead(d)}<h2 class="ar-title">${esc(d.rival.name)} challenges you!</h2>
        <p class="ar-note">Same questions for both of you. You each play once. Your score stays hidden until you have both finished. ${esc(left(d.expires_at))}.</p>
        <div class="ar-actions col"><button type="button" class="ar-btn solid wide" data-a="accept">⚔️ Accept the challenge</button><button type="button" class="ar-btn glass wide" data-a="later">Not now</button><button type="button" class="ar-btn glass wide" data-a="decline">Decline</button></div>`;
    } else if (d.waiting_for_rival) {
      inner = `${vsHead(d)}<h2 class="ar-title">Waiting for ${esc(d.rival.name)}…</h2><p class="ar-note">${esc(left(d.expires_at))} for a reply. You will see it here when they answer.</p>
        <div class="ar-actions col"><button type="button" class="ar-btn glass wide" data-a="withdraw">Take the challenge back</button></div>`;
    } else if (d.status === 'accepted' && d.my_state !== 'finished') {
      inner = `${vsHead(d)}<h2 class="ar-title">${d.my_state === 'playing' ? 'Your duel is still running' : 'Ready?'}</h2>
        <p class="ar-note">${d.my_state === 'playing' ? 'Come back to your questions.' : 'One try only. Fast and right answers earn more points.'} ${d.rival_state === 'finished' ? `${esc(d.rival.name)} has already played.` : ''} ${esc(left(d.expires_at))}.</p>
        <div class="ar-actions col"><button type="button" class="ar-btn solid wide" data-a="play">${d.my_state === 'playing' ? 'Resume ▶' : 'Play now ▶'}</button></div>`;
    } else if (d.status === 'accepted') {
      inner = `${vsHead(d)}<div class="ar-lock-ico" aria-hidden="true">🔒</div><h2 class="ar-title">Your score is locked</h2>
        <p class="ar-note">Waiting for ${esc(d.rival.name)} to finish. Scores are shown to both of you at the same time. ${esc(left(d.expires_at))}.</p>
        <div class="ar-actions col"><button type="button" class="ar-btn glass wide" data-a="reload">Check again</button></div>`;
    } else {
      inner = `${vsHead(d)}<h2 class="ar-title">${d.status === 'declined' ? 'Challenge declined' : 'Challenge cancelled'}</h2>`;
    }
    stage.innerHTML = `${topBar('Duel')}<div class="ar-body center">${inner}</div>`;
  }

  function revealHtml(d) {
    const r = d.result;
    const mine = r.winner === 'me';
    const line = (who, x, label) => `<div class="ar-score ${label}"><b>${esc(who)}</b><span class="n">${x.points}</span><small>points</small><small>✓ ${x.correct} · ${clock(x.time)}</small></div>`;
    const celebrate = mine && !calm();
    if (celebrate) setTimeout(() => window.CCPCQuiz && window.CCPCQuiz.confetti && window.CCPCQuiz.confetti(120), 250);
    window.dispatchEvent(new Event('ccpc-xp-changed'));
    return `${vsHead(d)}
      <h2 class="ar-title">${mine ? '🏆 You won!' : r.winner === 'rival' ? `${esc(d.rival.name)} won` : '🤝 It is a draw'}</h2>
      ${d.status === 'expired' ? `<p class="ar-note">${esc(r.reason || 'Time ran out before both played.')}</p>` : ''}
      ${d.status === 'done' ? `<div class="ar-scores">${line('You', r.me, mine ? 'win' : '')}${line(d.rival.name, r.rival, r.winner === 'rival' ? 'win' : '')}</div>${r.reason ? `<p class="ar-note">${esc(r.reason)}</p>` : ''}` : ''}
      ${r.me.xp ? `<p class="ar-xp">🫙 +${r.me.xp} XP</p>` : ''}
      ${d.status === 'done' ? `<div class="ar-react" role="group" aria-label="React">${duel.reaction_choices.map(e => `<button type="button" data-react="${esc(e)}" class="${duel.reactions.some(x => x.mine && x.emoji === e) ? 'on' : ''}">${esc(e)}</button>`).join('')}</div>
        ${duel.reactions.some(x => !x.mine) ? `<p class="ar-note">${esc(d.rival.name)} reacted ${esc(duel.reactions.filter(x => !x.mine).map(x => x.emoji).join(' '))}</p>` : ''}` : ''}
      <div class="ar-actions col"><button type="button" class="ar-btn glass wide" data-a="close">Done</button></div>`;
  }

  function play() {
    const d = duel.duel;
    if (!d.quiz_id || !window.CCPCQuiz) { toast('The game could not start. Reload the page.'); return; }
    const id = d.id;
    // The quiz screen closes itself at the end of the duel; then the sealed (or revealed) screen opens.
    stage.remove();
    stage = null;
    document.body.classList.remove('ar-lock');
    window.CCPCQuiz.playDuel(d.quiz_id, d.theme, () => {
      openStage(d.theme);
      stage.innerHTML = topBar('Duel') + loading();
      refreshDuel(id);
      load(true);
    });
  }

  async function answer(how) {
    const d = duel.duel;
    try {
      const res = await request('respond', { id: d.id, answer: how });
      if (how === 'accepted' || how === 'accept') { await refreshDuel(d.id); toast('Challenge accepted!'); }
      else if (how === 'decline') { closeStage(); toast('Challenge declined.'); }
      else closeStage();
      return res;
    } catch (err) { toast(err.message); return null; }
  }

  async function onStageClick(e) {
    const t = e.target.closest('[data-a], [data-topic], [data-rival], [data-react]');
    if (!t || t.disabled) return;
    if (t.dataset.topic) { pick.topic = t.dataset.topic; drawChallenge(); return; }
    if (t.dataset.rival) { pick.rival = t.dataset.rival; drawChallenge(); return; }
    if (t.dataset.react) {
      try { await request('react', { id: duel.duel.id, emoji: t.dataset.react }); await refreshDuel(duel.duel.id); } catch (err) { toast(err.message); }
      return;
    }
    switch (t.dataset.a) {
      case 'close': closeStage(); break;
      case 'send': send(); break;
      case 'accept': answer('accept'); break;
      case 'later': answer('later'); break;
      case 'decline': answer('decline'); break;
      case 'play': play(); break;
      case 'reload': refreshDuel(duel.duel.id); break;
      case 'withdraw':
        try { await request('withdraw', { id: duel.duel.id }); closeStage(); toast('Challenge taken back.'); } catch (err) { toast(err.message); }
        break;
      default: break;
    }
  }
  document.addEventListener('input', e => {
    if (stage && e.target.matches && e.target.matches('[data-find]') && pick) { pick.find = e.target.value; drawChallenge(); }
  });

  // ── Ranking ───────────────────────────────────────────────────────────────

  async function openStandings(roundId) {
    const round = data.rounds.find(r => r.id === roundId);
    openStage(round ? round.theme : 'ocean');
    stage.innerHTML = topBar('Ranking') + loading();
    try {
      const res = await request('standings', { round_id: roundId });
      if (!stage) return;
      const rows = res.top.map(r => `<li class="${r.me ? 'me' : ''}"><span class="ar-place">${r.place <= 3 ? ['🥇', '🥈', '🥉'][r.place - 1] : r.place}</span><span class="ar-grow"><b>${esc(r.name)}${r.me ? ' (you)' : ''}</b><small>${plural(r.wins, 'win')} · ${plural(r.duels, 'duel')}</small></span><b class="ar-xpn">${r.xp} XP</b></li>`).join('');
      stage.innerHTML = `${topBar(res.round.title)}<div class="ar-body">
        ${res.champions.length ? `<p class="ar-crown big">👑 Winner: ${res.champions.map(c => esc(c.name) + (c.me ? ' (you!)' : '')).join(', ')}</p>` : ''}
        <p class="ar-soft2">Ranked by challenge XP, then wins, then total time.</p>
        ${rows ? `<ol class="ar-board">${rows}</ol>` : '<div class="ar-panel"><b>No finished duel yet. Be the first!</b></div>'}
        ${res.me && !res.top.some(r => r.me) ? `<p class="ar-me">You are #${res.me.place} · ${res.me.xp} XP</p>` : ''}</div>`;
    } catch (err) {
      if (stage) stage.innerHTML = `${topBar('Ranking')}<div class="ar-center"><div class="ar-panel"><b>${esc(err.message)}</b><button type="button" class="ar-btn solid" data-a="close">Close</button></div></div>`;
    }
  }

  function reset() {
    clearInterval(timer);
    if (stage) closeStage(false);
    pane = null;
    data = null;
    duel = null;
    pick = null;
  }

  window.CCPCArena = { mount, peek, reset };
})();
