// Student quizzes: hub, intro, play, result, leaderboard and review.
// Talks to /api/quiz with the quiz pass issued at login (window._quizToken).
(function () {
  'use strict';

  const COLORS = ['#6D28D9', '#0F766E', '#C2410C', '#BE185D', '#1D4ED8', '#4D7C0F'];
  const THEMES = {
    ocean: ['#0B3D91', '#1E88E5'], sunset: ['#7B1E5A', '#E8553D'], forest: ['#0F5132', '#2E9E66'],
    galaxy: ['#24124A', '#6A3FD8'], candy: ['#7A1450', '#D63A8A'], ember: ['#5A1A00', '#C2570C'],
  };
  const LABELS = { ABCD: ['A', 'B', 'C', 'D', 'E', 'F'], 'কখগঘ': ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'] };
  const TYPES = { preparatory: '🚀 Preparatory', post_lesson: '✅ Post-lesson' };
  const BADGE_ICONS = { first: '🎈', perfect: '💯', speedster: '⚡', on_fire: '🔥', unstoppable: '🚀', comeback: '📈', early_bird: '🐦', consistent: '🎯', marathon: '🏅' };

  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const safePhoto = v => (/^(https?:|data:image\/)/i.test(String(v || '')) ? String(v) : '');
  const theme = name => { const t = THEMES[name] || THEMES.ocean; return `--t1:${t[0]};--t2:${t[1]}`; };
  const calm = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  const clock = seconds => {
    const s = Math.max(0, Math.ceil(seconds));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
  };
  const span = ms => {
    const minutes = Math.max(0, Math.floor(ms / 60000));
    const d = Math.floor(minutes / 1440), h = Math.floor((minutes % 1440) / 60), m = minutes % 60;
    if (d) return `${plural(d, 'day')}${h ? ` ${h} h` : ''}`;
    if (h) return `${h} h ${m} min`;
    return m ? `${m} min` : `${Math.max(1, Math.ceil(ms / 1000))} s`;
  };
  const when = v => (v ? new Date(v).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '');

  let clockOffset = 0;                 // server time minus phone time
  const now = () => Date.now() + clockOffset;

  // ── Server ────────────────────────────────────────────────────────────────

  async function request(action, payload = {}) {
    let json;
    let status = 200;
    if (window.CCPCQuizDemo) json = await window.CCPCQuizDemo(action, payload);
    else {
      const send = () => fetch('/api/quiz', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, token: window._quizToken || '', payload }),
      });
      let res;
      try {
        res = await send();
        // An old or missing pass: sign in again quietly, once.
        if (res.status === 401 && window.quizReauth && await window.quizReauth()) res = await send();
      } catch (_) {
        throw Object.assign(new Error('No connection. Check your internet.'), { offline: true });
      }
      status = res.status;
      json = await res.json().catch(() => null);
    }
    if (!json || json.result !== 'success') {
      throw Object.assign(new Error((json && json.message) || 'Something went wrong. Please try again.'), { code: json && json.code, status, offline: !json });
    }
    if (json.server_now) clockOffset = Date.parse(json.server_now) - Date.now();
    return json;
  }

  // ── Sound and vibration ───────────────────────────────────────────────────

  let audio = null;
  let muted = false;
  try { muted = localStorage.getItem('ccpc_quiz_mute') === '1'; } catch (_) { /* storage blocked */ }
  function tone(freq, dur = 0.12, type = 'sine', delay = 0, gain = 0.08) {
    if (muted) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const t = audio.currentTime + delay;
      const osc = audio.createOscillator(), vol = audio.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      vol.gain.setValueAtTime(gain, t);
      vol.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(vol).connect(audio.destination);
      osc.start(t);
      osc.stop(t + dur);
    } catch (_) { /* no audio on this device */ }
  }
  const SOUND = {
    tap: () => tone(520, 0.06, 'triangle'),
    count: () => tone(440, 0.15, 'square', 0, 0.05),
    go: () => { tone(660, 0.12, 'square', 0, 0.05); tone(990, 0.25, 'square', 0.1, 0.05); },
    right: () => { tone(660, 0.12); tone(880, 0.2, 'sine', 0.1); },
    wrong: () => { tone(220, 0.25, 'sawtooth', 0, 0.05); tone(160, 0.3, 'sawtooth', 0.12, 0.05); },
    tick: () => tone(980, 0.05, 'square', 0, 0.04),
    up: () => { tone(300, 0.3, 'square', 0, 0.06); tone(200, 0.4, 'square', 0.25, 0.06); },
    fanfare: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.28, 'triangle', i * 0.13)),
  };
  const buzz = pattern => { if (!muted && navigator.vibrate) { try { navigator.vibrate(pattern); } catch (_) { /* not allowed */ } } };

  function confetti(count = 140) {
    if (calm()) return;
    const box = document.createElement('div');
    box.className = 'cq-confetti';
    box.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < count; i++) {
      const p = document.createElement('i');
      p.style.cssText = `left:${Math.random() * 100}%;background:${COLORS[i % 6]};animation-delay:${Math.random() * 0.7}s;animation-duration:${1.8 + Math.random() * 1.6}s;--dx:${(Math.random() - 0.5) * 220}px;--rot:${(Math.random() - 0.5) * 900}deg`;
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 4200);
  }

  function loadFont() {
    if (document.getElementById('cq-font')) return;
    const link = document.createElement('link');
    link.id = 'cq-font';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Baloo+Da+2:wght@500;600;700;800&display=swap';
    document.head.appendChild(link);
  }

  // ── Questions ─────────────────────────────────────────────────────────────

  const parseVideo = media => {
    if (!media || !media.url) return null;
    const url = String(media.url);
    if (media.type === 'youtube' && /^[\w-]{11}$/.test(media.vid || '')) return media;
    if (media.type === 'vimeo' && /^\d+$/.test(media.vid || '')) return media;
    if (media.type === 'drive' && /^[\w-]{10,}$/.test(media.vid || '')) return media;
    if ((media.type === 'file' || media.type === 'animation') && /^(https:|http:\/\/localhost|http:\/\/127\.)/.test(url)) return media;
    return null;
  };

  function playerHtml(media) {
    const start = Number(media.start) || 0, end = Number(media.end) || 0;
    const frame = src => `<iframe src="${esc(src)}" title="Question video" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    if (media.type === 'youtube') return frame(`https://www.youtube-nocookie.com/embed/${media.vid}?autoplay=1&rel=0&playsinline=1${start ? `&start=${start}` : ''}${end ? `&end=${end}` : ''}`);
    if (media.type === 'vimeo') return frame(`https://player.vimeo.com/video/${media.vid}?autoplay=1&playsinline=1${/^[\w]+$/.test(media.hash || '') ? `&h=${media.hash}` : ''}`);
    if (media.type === 'drive') return frame(`https://drive.google.com/file/d/${media.vid}/preview`);
    const clip = start || end ? `#t=${start}${end ? `,${end}` : ''}` : '';
    return `<video src="${esc(media.url + clip)}" controls autoplay playsinline controlslist="nodownload"></video>`;
  }

  function mediaHtml(media) {
    const m = parseVideo(media);
    if (!m) return '';
    if (m.type === 'animation') return `<div class="cq-media anim"><img src="${esc(m.url)}" alt="Animation for this question"></div>`;
    const poster = m.type === 'youtube' ? `<img src="https://i.ytimg.com/vi/${m.vid}/hqdefault.jpg" alt="">` : '';
    return `<div class="cq-media">${poster}<button type="button" data-a="play-video" aria-label="Play the video"><b>▶</b></button></div>`;
  }

  const stemHtml = q => `
    ${mediaHtml(q.media)}
    ${q.image ? `<button type="button" class="cq-pic" data-a="zoom" data-src="${esc(q.image)}" aria-label="Enlarge the picture"><img src="${esc(q.image)}" alt="Picture for this question"></button>` : ''}
    ${q.text ? `<p class="cq-text">${esc(q.text)}</p>` : ''}`;

  const wide = q => q.options.some(o => o.image) ? q.options.some(o => (o.text || '').length > 40) : q.options.some(o => (o.text || '').length > 22 || /\S{13,}/.test(o.text || ''));

  // ── Hub (the Quizzes tab) ─────────────────────────────────────────────────

  let pane = null;
  let hub = null;          // last data shown
  let hubTimer = null;
  let loadSeq = 0;

  function setBadge(count) {
    document.querySelectorAll('.nav-item-btn[data-tab-id="quizzes"]').forEach(btn => {
      let dot = btn.querySelector('.cq-dot');
      if (count > 0) {
        if (!dot) { dot = document.createElement('span'); dot.className = 'cq-dot'; btn.appendChild(dot); }
        dot.textContent = count > 9 ? '9+' : String(count);
      } else if (dot) dot.remove();
    });
  }

  async function refreshBadge() {
    if (!window._quizToken && !window.CCPCQuizDemo) return;
    try { setBadge((await request('get_my_quizzes')).waiting); } catch (_) { /* try again next time */ }
  }

  function card(z) {
    const upcoming = z.state === 'scheduled';
    const time = z.timer_mode === 'quiz' ? `⏱ ${Number(z.time_limit_min)} min` : z.timer_mode === 'per_question' ? '⏱ timed questions' : 'no timer';
    let foot = '';
    if (upcoming) foot = `<span class="cq-count">Starts in <b data-opens="${esc(z.opens_at)}">${span(Date.parse(z.opens_at) - now())}</b></span><span class="cq-small">${esc(when(z.opens_at))}</span>`;
    else if (z.can_start) {
      const left = z.closes_at ? `Closes in ${span(Date.parse(z.closes_at) - now())}` : '';
      foot = `<span class="cq-small">${esc(left)}</span><span class="cq-go">${z.in_progress ? 'Resume' : z.finished ? 'Play again' : 'Play'} ▶</span>`;
    } else foot = `<span class="cq-small">${z.finished ? 'Done' : 'Closed'}</span><span class="cq-go ghost">Open</span>`;
    const score = z.my_result ? `<span class="cq-score">${Math.round(z.my_result.percent)}%</span>` : '';
    return `
      <button type="button" class="cq-card ${z.state === 'closed' && !z.finished ? 'dim' : ''}" data-quiz="${z.id}" style="${theme(z.theme)}">
        <span class="cq-card-top"><span class="cq-chip">${TYPES[z.quiz_type] || 'Quiz'}</span>${score}</span>
        <span class="cq-card-title">${esc(z.title)}</span>
        <span class="cq-small">${esc([z.subject, z.chapter].filter(Boolean).join(' · '))}</span>
        <span class="cq-small">${plural(z.questions, 'question')} · ${time}${z.teacher ? ` · ${esc(z.teacher)}` : ''}</span>
        <span class="cq-card-foot">${foot}</span>
      </button>`;
  }

  // The XP jar above this list belongs to the Study Zone (js/study.js).
  function profileHtml(p) {
    if (!p) return '';
    return `
      ${p.stats.quizzes ? `<p class="cq-small cq-tally">${p.stats.quizzes} ${p.stats.quizzes === 1 ? 'quiz' : 'quizzes'} done · average ${Math.round(p.stats.avg_percent)}%</p>` : ''}
      <div class="cq-badges">${p.badges.map(b => `<button type="button" class="cq-badge ${b.earned ? '' : 'locked'}" data-badge="${esc(`${b.label}: ${b.hint}`)}" aria-label="${esc(`${b.label}${b.earned ? ', earned' : ', not yet earned'}. ${b.hint}`)}"><span aria-hidden="true">${BADGE_ICONS[b.key] || '⭐'}</span><small>${esc(b.label)}</small></button>`).join('')}</div>`;
  }

  function renderHub(list, profile) {
    const section = (title, items) => (items.length ? `<h3 class="cq-h">${title}</h3><div class="cq-grid">${items.map(card).join('')}</div>` : '');
    const nothing = !list.open.length && !list.upcoming.length && !list.done.length && !list.missed.length;
    pane.innerHTML = `<div class="cq-hub">
      ${profileHtml(profile)}
      ${nothing ? '<div class="cq-empty"><div aria-hidden="true">🎮</div><b>No quizzes yet</b><span>When a teacher sets one for your class, it appears here.</span></div>' : ''}
      ${section('Open now', list.open)}
      ${section('Coming up', list.upcoming)}
      ${section('Completed', list.done)}
      ${section('Missed', list.missed)}
    </div>`;
    clearInterval(hubTimer);
    if (!list.upcoming.length) return;
    hubTimer = setInterval(() => {
      if (!pane || !pane.isConnected) { clearInterval(hubTimer); return; }
      let due = false;
      pane.querySelectorAll('[data-opens]').forEach(el => {
        const left = Date.parse(el.dataset.opens) - now();
        if (left <= 0) due = true;
        el.textContent = span(left);
      });
      if (due && !stage) { clearInterval(hubTimer); loadHub(); }
    }, 1000);
  }

  async function loadHub() {
    if (!pane) return;
    const seq = ++loadSeq;
    if (!hub) pane.innerHTML = '<div class="cq-hub"><div class="cq-empty"><span class="cq-spin"></span></div></div>';
    try {
      const [list, profile] = await Promise.all([request('get_my_quizzes'), request('get_my_quiz_profile').catch(() => null)]);
      if (seq !== loadSeq) return;
      hub = list;
      setBadge(list.waiting);
      renderHub(list, profile);
    } catch (err) {
      if (seq !== loadSeq) return;
      pane.innerHTML = `<div class="cq-hub"><div class="cq-empty"><div aria-hidden="true">📡</div><b>${esc(err.message)}</b><button type="button" class="cq-btn solid" data-retry>Try again</button></div></div>`;
    }
  }

  function mount(el) {
    loadFont();
    if (pane !== el) {
      pane = el;
      hub = null;
      el.addEventListener('click', e => {
        const quiz = e.target.closest('[data-quiz]');
        const badge = e.target.closest('[data-badge]');
        if (quiz) openIntro(Number(quiz.dataset.quiz));
        else if (badge) toast(badge.dataset.badge);
        else if (e.target.closest('[data-retry]')) loadHub();
      });
    }
    loadHub();
  }

  // ── Full-screen stage ─────────────────────────────────────────────────────

  let stage = null;
  let screen = '';           // intro | count | play | result | review | board
  let guard = false;         // a history entry of ours is waiting for Back
  let previous = null;       // how to return from review / leaderboard

  function pushGuard() {
    if (guard) return;
    history.pushState({ cqStage: true }, '');
    guard = true;
  }
  // Before the portal's own Back handler, which would switch to the home grid.
  window.addEventListener('popstate', e => {
    guard = false;
    if (!stage) return;
    e.stopImmediatePropagation();
    onBack().then(() => { if (stage) pushGuard(); });
  }, true);

  function openStage(themeName) {
    loadFont();
    if (!stage) {
      stage = document.createElement('div');
      stage.className = 'cq-stage';
      stage.setAttribute('role', 'dialog');
      stage.setAttribute('aria-modal', 'true');
      stage.setAttribute('aria-label', 'Quiz');
      document.body.appendChild(stage);
      document.body.classList.add('cq-lock');
      stage.addEventListener('click', onClick);
      pushGuard();
    }
    if (themeName) stage.setAttribute('style', theme(themeName));
  }

  function closeStage() {
    stopGame();
    stopBoard();
    if (stage) stage.remove();
    stage = null;
    screen = '';
    document.body.classList.remove('cq-lock');
    const back = duelDone;   // a duel (js/challenge.js) takes over once this stage is gone
    duelDone = null;
    if (back) back({ finished: false });
    else if (pane && pane.isConnected) loadHub();
  }

  function show(name, html) {
    screen = name;
    stage.innerHTML = html;
    stage.scrollTop = 0;
  }

  function toast(message) {
    const el = document.createElement('div');
    el.className = 'cq-toast';
    el.setAttribute('role', 'status');
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2800);
  }

  function ask(title, text, okLabel, cancelLabel = 'Cancel') {
    return new Promise(resolve => {
      const box = document.createElement('div');
      box.className = 'cq-dialog';
      box.innerHTML = `<div role="alertdialog" aria-label="${esc(title)}"><b>${esc(title)}</b><p>${esc(text)}</p><div><button type="button" class="cq-btn plain" data-r="0">${esc(cancelLabel)}</button><button type="button" class="cq-btn solid" data-r="1">${esc(okLabel)}</button></div></div>`;
      box.addEventListener('click', e => {
        e.stopPropagation();
        const button = e.target.closest('[data-r]');
        if (button) { box.remove(); resolve(button.dataset.r === '1'); }
      });
      stage.appendChild(box);
      box.querySelector('[data-r="1"]').focus();
    });
  }

  async function onBack() {
    const zoom = stage.querySelector('.cq-zoom, .cq-dialog');
    if (zoom) { zoom.remove(); return; }
    if (screen === 'play') {
      if (await ask('Leave the quiz?', 'The clock keeps running. You can come back while time is left.', 'Leave', 'Stay')) {
        saveNow();
        closeStage();
      }
    } else if ((screen === 'review' || screen === 'board') && previous) {
      stopBoard();
      previous();
    } else if (screen !== 'count') closeStage();
  }

  const loading = () => '<div class="cq-center"><span class="cq-spin light"></span></div>';
  const failed = message => `<div class="cq-center"><div class="cq-panel"><div class="cq-emoji" aria-hidden="true">📡</div><b>${esc(message)}</b><button type="button" class="cq-btn solid" data-a="close">Close</button></div></div>`;
  const closeButton = '<button type="button" class="cq-round" data-a="close" aria-label="Close">✕</button>';
  const soundButton = () => `<button type="button" class="cq-round" data-a="mute" aria-label="${muted ? 'Turn sound on' : 'Turn sound off'}">${muted ? '🔇' : '🔊'}</button>`;

  // ── Intro ─────────────────────────────────────────────────────────────────

  let intro = null;
  let duelDone = null;       // set while a duel is played: called when the stage closes

  // The Arena plays a duel on the same game screen, straight from "Play" (no intro).
  async function playDuel(id, theme, done) {
    duelDone = done;
    openStage(theme);
    show('intro', loading());
    try {
      intro = await request('open_quiz', { quiz_id: id });
      if (!stage) return;
      if (!intro.can_start) throw new Error(intro.finished ? 'You have already played this duel.' : 'This duel cannot be played now.');
      await start();
    } catch (err) {
      if (stage) { toast(err.message); closeStage(); }
    }
  }

  async function openIntro(id) {
    const z = hub && [...hub.open, ...hub.upcoming, ...hub.done, ...hub.missed].find(x => x.id === id);
    openStage(z ? z.theme : 'ocean');
    show('intro', loading());
    try {
      intro = await request('open_quiz', { quiz_id: id });
      if (!stage) return;
      renderIntro();
    } catch (err) {
      if (stage) show('intro', failed(err.message));
    }
  }

  function renderIntro() {
    const q = intro.quiz;
    openStage(q.theme);
    const facts = [
      ['❓', plural(q.questions, 'question')],
      q.timer_mode === 'quiz' ? ['⏱', `${Number(q.time_limit_min)} minutes`] : q.timer_mode === 'per_question' ? ['⏱', `${q.question_time_sec} s a question`] : ['⏱', 'No timer'],
      q.total_marks ? ['🏆', `${q.total_marks} marks`] : null,
      ['🔁', intro.attempts_allowed === null ? 'Unlimited tries' : `${Math.max(0, intro.attempts_allowed - intro.attempts_used)} of ${plural(intro.attempts_allowed, 'try').replace('trys', 'tries')} left`],
      q.negative_mark ? ['⚠️', `−${q.negative_mark} for a wrong answer`] : null,
      q.feedback_mode === 'instant' ? ['💡', 'Answer shown after each question'] : null,
      q.lifelines ? ['✂️', `${q.lifelines} × 50:50`] : null,
      q.has_video ? ['🎬', 'Has videos'] : null,
    ].filter(Boolean);
    const scheduled = intro.state === 'scheduled';
    show('intro', `
      <div class="cq-top">${closeButton}<span class="cq-grow"></span>${soundButton()}</div>
      <div class="cq-intro">
        <span class="cq-chip light">${TYPES[q.quiz_type] || 'Quiz'}</span>
        <h2>${esc(q.title)}</h2>
        <p class="cq-soft">${esc([q.subject, q.chapter].filter(Boolean).join(' · '))}${q.teacher ? `<br>by ${esc(q.teacher)}` : ''}</p>
        <ul class="cq-facts">${facts.map(([icon, label]) => `<li><span aria-hidden="true">${icon}</span>${esc(label)}</li>`).join('')}</ul>
        ${q.instructions ? `<p class="cq-note">${esc(q.instructions)}</p>` : ''}
        ${intro.my_result ? `<p class="cq-note">Your ${q.score_policy === 'average' ? 'average' : q.score_policy === 'latest' ? 'latest' : 'best'} score: <b>${Math.round(intro.my_result.percent)}%</b> (${intro.my_result.score}/${intro.my_result.total})</p>` : ''}
        ${scheduled ? `<p class="cq-note">Starts ${esc(when(q.opens_at))}</p>` : q.closes_at ? `<p class="cq-soft">${intro.state === 'closed' ? 'Closed' : 'Closes'} ${esc(when(q.closes_at))}</p>` : ''}
        <div class="cq-actions">
          ${intro.can_start ? `<button type="button" class="cq-btn start" data-a="start">${intro.in_progress ? 'Resume' : intro.finished ? 'Play again' : 'Start'} ▶</button>` : ''}
          ${intro.finished ? '<button type="button" class="cq-btn glass" data-a="result">My result</button>' : ''}
          ${intro.leaderboard_visible ? '<button type="button" class="cq-btn glass" data-a="board">🏆 Leaderboard</button>' : ''}
        </div>
      </div>`);
    previous = renderIntro;
  }

  async function start() {
    const button = stage.querySelector('[data-a="start"]');
    if (button) button.disabled = true;
    SOUND.tap();
    try {
      const data = await request('start_quiz', { quiz_id: intro.quiz.id });
      if (!stage) return;
      beginGame(data);
      if (!data.resumed) await countdown();
      if (stage && G) renderPlay();
    } catch (err) {
      toast(err.message);
      if (stage) { if (duelDone) closeStage(); else openIntro(intro.quiz.id); }
    }
  }

  async function countdown() {
    screen = 'count';
    for (const [text, sound] of [['3', SOUND.count], ['2', SOUND.count], ['1', SOUND.count], ['Go!', SOUND.go]]) {
      if (!stage) return;
      stage.innerHTML = `<div class="cq-center"><div class="cq-count3" aria-live="assertive">${text}</div></div>`;
      sound();
      await wait(750);
    }
  }

  // ── Play ──────────────────────────────────────────────────────────────────

  let G = null;

  const localKey = id => `ccpc_quiz_${id}`;
  function readLocal(id) { try { return JSON.parse(localStorage.getItem(localKey(id)) || 'null'); } catch (_) { return null; } }
  function writeLocal() {
    if (!G || G.quiz.sequential) return;
    try { localStorage.setItem(localKey(G.attempt.id), JSON.stringify({ answers: G.answers, times: G.times, index: G.index })); } catch (_) { /* storage full */ }
  }
  const dropLocal = id => { try { localStorage.removeItem(localKey(id)); } catch (_) { /* ignore */ } };

  function beginGame(data) {
    stopGame();
    const free = !data.quiz.sequential;
    G = {
      quiz: data.quiz, attempt: data.attempt, questions: data.questions,
      answers: { ...data.attempt.answers }, times: { ...data.attempt.times },
      index: free ? 0 : data.attempt.index,
      focus: data.attempt.focus_lost_count || 0,
      busy: false, over: false, dirty: false, shownAt: Date.now(), lastSecond: null,
    };
    if (free) {
      const local = readLocal(data.attempt.id);
      if (local) {
        Object.assign(G.answers, local.answers);
        Object.assign(G.times, local.times);
        G.index = Math.min(local.index || 0, G.questions.length - 1);
        G.dirty = true;
      }
    }
    G.tick = setInterval(tick, 250);
    G.ping = setInterval(() => saveNow(true), 15000);
  }

  function stopGame() {
    if (!G) return;
    clearInterval(G.tick);
    clearInterval(G.ping);
    clearTimeout(G.saveTimer);
    G = null;
  }

  const question = () => (G.quiz.sequential ? G.questions[0] : G.questions[G.index]);
  const position = () => (G.quiz.sequential ? G.attempt.index : G.index);
  const chosen = () => G.answers[question().id] || [];
  const answered = () => G.questions.filter(q => (G.answers[q.id] || []).length).length;

  // Seconds spent on the open question are added up while it is on screen.
  function bankTime() {
    if (!G || G.quiz.sequential) return;
    const q = question();
    if (G.shownAt) G.times[q.id] = (Number(G.times[q.id]) || 0) + (Date.now() - G.shownAt) / 1000;
    G.shownAt = document.hidden ? null : Date.now();
  }

  function progressHtml() {
    const total = G.attempt.total;
    const at = position();
    if (total > 30) return `<div class="cq-bar"><i style="width:${((at + 1) / total) * 100}%"></i></div>`;
    return `<div class="cq-segs">${Array.from({ length: total }, (_, i) => `<i class="${i === at ? 'at' : ''} ${(G.quiz.sequential ? i < at : (G.answers[G.questions[i].id] || []).length) ? 'done' : ''}"></i>`).join('')}</div>`;
  }

  function statusHtml() {
    const q = question();
    const total = G.attempt.total;
    const right = G.quiz.feedback_mode === 'instant'
      ? `<span class="cq-pill">⭐ <b data-points>${G.attempt.points || 0}</b></span>${G.attempt.streak > 1 ? `<span class="cq-pill fire">🔥 ${G.attempt.streak}</span>` : ''}`
      : G.quiz.sequential ? '' : `<span class="cq-pill">${answered()}/${total} answered</span>`;
    return `<span>Question <b>${position() + 1}</b> of ${total} · ${q.marks} mark${q.marks > 1 ? 's' : ''}</span><span class="cq-status-right">${right}</span>`;
  }

  function tilesHtml(q) {
    const labels = LABELS[G.quiz.option_labels] || LABELS.ABCD;
    const picked = G.answers[q.id] || [];
    return q.options.map((o, i) => `
      <button type="button" class="cq-tile ${picked.includes(o.id) ? 'sel' : ''} ${q.hidden.includes(o.id) ? 'gone' : ''}" style="background:${COLORS[i % 6]}" data-a="pick" data-opt="${esc(o.id)}" aria-pressed="${picked.includes(o.id)}" ${q.hidden.includes(o.id) ? 'disabled' : ''}>
        <span class="cq-letter">${labels[i]}</span>
        <span class="cq-opt">${o.image ? `<img src="${esc(o.image)}" alt="Option ${labels[i]}">` : ''}${o.text ? `<span>${esc(o.text)}</span>` : ''}</span>
      </button>`).join('');
  }

  function footHtml() {
    const q = question();
    const last = position() === G.attempt.total - 1;
    const lifeline = G.quiz.lifelines && q.options.length > 2
      ? `<button type="button" class="cq-btn glass" data-a="fifty" ${!G.attempt.lifelines_left || q.hidden.length ? 'disabled' : ''}>50:50 <small>${G.attempt.lifelines_left}</small></button>` : '';
    if (G.quiz.sequential) {
      const label = !chosen().length ? (last ? 'Finish' : 'Skip') : G.quiz.feedback_mode === 'instant' ? 'Check' : last ? 'Finish' : 'Lock in';
      return `${lifeline}<button type="button" class="cq-btn next" data-a="lock">${label} ▶</button>`;
    }
    return `
      ${lifeline}
      <button type="button" class="cq-btn glass" data-a="prev" ${G.index === 0 ? 'disabled' : ''} aria-label="Previous question">‹</button>
      <button type="button" class="cq-btn glass" data-a="palette" aria-label="All questions">▦</button>
      <button type="button" class="cq-btn next" data-a="${last ? 'finish' : 'next'}">${last ? 'Finish ✓' : 'Next ›'}</button>`;
  }

  function renderPlay() {
    openStage(G.quiz.theme);
    const q = question();
    G.shownAt = document.hidden ? null : Date.now();
    G.lastSecond = null;
    show('play', `
      <header class="cq-top">
        <button type="button" class="cq-round" data-a="leave" aria-label="Leave the quiz">✕</button>
        <div class="cq-grow" data-progress>${progressHtml()}</div>
        <span class="cq-timer" data-timer role="timer" aria-label="Time"></span>
        ${soundButton()}
      </header>
      <div class="cq-status" data-status>${statusHtml()}</div>
      <main class="cq-body">
        <div class="cq-qcard">${stemHtml(q)}${q.type === 'multi' ? '<span class="cq-multi">Select all that apply</span>' : ''}</div>
        <div class="cq-tiles ${wide(q) ? 'one' : ''}" data-tiles>${tilesHtml(q)}</div>
      </main>
      <footer class="cq-foot" data-foot>${footHtml()}</footer>`);
    tick();
  }

  // Updates choices without rebuilding the screen, so a playing video goes on.
  function refreshChoices() {
    const q = question();
    stage.querySelectorAll('[data-opt]').forEach(tile => {
      const on = (G.answers[q.id] || []).includes(tile.dataset.opt);
      const gone = q.hidden.includes(tile.dataset.opt);
      tile.classList.toggle('sel', on);
      tile.classList.toggle('gone', gone);
      tile.setAttribute('aria-pressed', String(on));
      if (gone) tile.disabled = true;
    });
    stage.querySelector('[data-progress]').innerHTML = progressHtml();
    stage.querySelector('[data-status]').innerHTML = statusHtml();
    stage.querySelector('[data-foot]').innerHTML = footHtml();
  }

  function pick(id) {
    if (G.busy || G.over) return;
    const q = question();
    if (q.hidden.includes(id)) return;
    const have = G.answers[q.id] || [];
    G.answers[q.id] = q.type === 'multi'
      ? (have.includes(id) ? have.filter(x => x !== id) : [...have, id])
      : (have[0] === id ? [] : [id]);
    SOUND.tap();
    refreshChoices();
    changed();
  }

  function changed() {
    G.dirty = true;
    writeLocal();
    if (G.quiz.sequential) return;
    clearTimeout(G.saveTimer);
    G.saveTimer = setTimeout(() => saveNow(), 2000);
  }

  // Autosave; also notices when the server has ended or moved the attempt.
  async function saveNow(ping) {
    if (!G || G.busy || G.over) return;
    const game = G;
    bankTime();
    writeLocal();
    if (!ping && !game.dirty && !game.quiz.sequential) return;
    game.dirty = false;
    try {
      const res = await request('save_quiz_progress', {
        attempt_id: game.attempt.id, focus_lost: game.focus,
        ...(game.quiz.sequential ? {} : { answers: game.answers, times: game.times }),
      });
      if (G !== game || game.busy) return;
      if (res.state === 'result') finished(res);
      else if (res.state === 'playing' && game.quiz.sequential && res.attempt.index !== game.attempt.index) applyNext(res);
    } catch (_) {
      game.dirty = true; // kept on the phone and sent next time
    }
  }

  function go(index) {
    if (index < 0 || index >= G.questions.length || index === G.index) return;
    bankTime();
    G.index = index;
    writeLocal();
    renderPlay();
    if (G.dirty) saveNow();
  }

  function palette() {
    const box = document.createElement('div');
    box.className = 'cq-dialog';
    box.innerHTML = `<div role="dialog" aria-label="All questions"><b>All questions</b>
      <div class="cq-palette">${G.questions.map((q, i) => `<button type="button" data-jump="${i}" class="${(G.answers[q.id] || []).length ? 'done' : ''} ${i === G.index ? 'at' : ''}" aria-label="Question ${i + 1}${(G.answers[q.id] || []).length ? ', answered' : ', not answered'}">${i + 1}</button>`).join('')}</div>
      <p>${answered()} of ${G.questions.length} answered</p>
      <div><button type="button" class="cq-btn plain" data-jump="-1">Back</button><button type="button" class="cq-btn solid" data-jump="-2">Finish quiz</button></div></div>`;
    box.addEventListener('click', e => {
      e.stopPropagation();
      const button = e.target.closest('[data-jump]');
      if (!button && e.target !== box) return;
      box.remove();
      const to = button ? Number(button.dataset.jump) : -1;
      if (to >= 0) go(to);
      else if (to === -2) finishQuiz();
    });
    stage.appendChild(box);
  }

  async function finishQuiz() {
    const left = G.questions.length - answered();
    if (!(await ask('Submit your answers?', left ? `${plural(left, 'question')} still unanswered.` : 'All questions answered.', 'Submit', 'Not yet'))) return;
    submit();
  }

  function holdScreen(text) {
    let box = stage.querySelector('.cq-hold');
    if (!box) {
      box = document.createElement('div');
      box.className = 'cq-dialog cq-hold';
      box.addEventListener('click', e => e.stopPropagation());
      stage.appendChild(box);
    }
    box.innerHTML = `<div role="status"><span class="cq-spin"></span><p>${esc(text)}</p></div>`;
  }

  // Sends everything; keeps trying while the phone is offline.
  async function submit(timeUp) {
    if (!G || G.busy) return;
    const game = G;
    bankTime();
    game.busy = true;
    game.over = true;
    clearTimeout(game.saveTimer);
    holdScreen(timeUp ? "Time's up! Sending your answers…" : 'Sending your answers…');
    for (;;) {
      try {
        const res = await request('submit_quiz', { attempt_id: game.attempt.id, answers: game.answers, times: game.times, focus_lost: game.focus });
        if (G === game) finished(res);
        return;
      } catch (err) {
        if (G !== game) return;
        if (!err.offline && err.status && err.status < 500) { toast(err.message); closeStage(); return; }
        holdScreen('No connection. Your answers are kept and will be sent when it returns.');
        await wait(3000);
        if (G !== game) return;
      }
    }
  }

  function applyNext(res) {
    G.attempt = res.attempt;
    G.questions = res.questions;
    G.answers = { ...res.attempt.answers };
    G.busy = false;
    renderPlay();
  }

  async function lock(auto) {
    if (!G || G.busy || G.over) return;
    const game = G;
    const q = question();
    game.busy = true;
    const button = stage.querySelector('[data-a="lock"]');
    if (button) button.disabled = true;
    const instant = game.quiz.feedback_mode === 'instant';
    try {
      const res = await request(instant ? 'check_answer' : 'advance_question', {
        attempt_id: game.attempt.id, question_id: q.id, answer: game.answers[q.id] || [], focus_lost: game.focus,
      });
      if (G !== game) return;
      if (res.feedback) await showFeedback(res.feedback, q);
      if (G !== game) return;
      if (res.state === 'result') finished(res);
      else applyNext(res);
    } catch (err) {
      if (G !== game) return;
      game.busy = false;
      if (button) button.disabled = false;
      toast(err.offline ? 'No connection. Trying again…' : err.message);
      if (auto) { game.over = true; await wait(3000); if (G === game) { game.over = false; lock(true); } }
    }
  }

  function showFeedback(feedback, q) {
    return new Promise(resolve => {
      stage.querySelectorAll('[data-opt]').forEach(tile => {
        const id = tile.dataset.opt;
        const mine = feedback.selected.includes(id);
        // Without correct_ids (a try is still left) only the choice is judged.
        const right = feedback.correct_ids ? feedback.correct_ids.includes(id) : mine && feedback.correct;
        tile.disabled = true;
        if (right) tile.classList.add('right');
        else if (!mine) tile.classList.add('faded');
        // A partly right multiple answer is not marked wrong tile by tile.
        else if (feedback.correct_ids || q.type !== 'multi') tile.classList.add('wrong');
      });
      if (feedback.correct) { SOUND.right(); } else { SOUND.wrong(); buzz(180); }
      const skipped = !feedback.selected.length;
      const box = document.createElement('div');
      box.className = `cq-feedback ${feedback.correct ? 'right' : 'wrong'}`;
      box.setAttribute('role', 'status');
      box.innerHTML = `
        <div class="cq-feedback-head"><span aria-hidden="true">${feedback.correct ? '✓' : '✕'}</span><b>${feedback.correct ? 'Correct!' : skipped ? 'No answer' : 'Not quite'}</b>
          <span class="cq-grow"></span>${feedback.gained ? `<b>+${feedback.gained}</b>` : ''}${feedback.streak > 1 ? `<span>🔥 ${feedback.streak}</span>` : ''}</div>
        ${feedback.explanation ? `<p>${esc(feedback.explanation)}</p>` : ''}
        <button type="button" class="cq-btn solid" data-next>Continue</button>`;
      let done = false;
      const next = () => { if (done) return; done = true; clearTimeout(timer); resolve(); };
      const timer = setTimeout(next, feedback.explanation ? 6000 : 1800);
      box.addEventListener('click', e => { e.stopPropagation(); if (e.target.closest('[data-next]')) next(); });
      stage.querySelector('[data-foot]').replaceWith(box);
    });
  }

  async function fifty() {
    const q = question();
    const button = stage.querySelector('[data-a="fifty"]');
    if (button) button.disabled = true;
    try {
      const res = await request('use_fifty_fifty', { attempt_id: G.attempt.id, question_id: q.id });
      if (!G) return;
      if (res.state === 'result') { finished(res); return; }
      q.hidden = res.hidden;
      G.attempt.lifelines_left = res.lifelines_left;
      G.answers[q.id] = (G.answers[q.id] || []).filter(id => !res.hidden.includes(id));
      SOUND.go();
      refreshChoices();
    } catch (err) {
      toast(err.message);
      if (button) button.disabled = false;
    }
  }

  function tick() {
    if (!G || screen !== 'play') return;
    const el = stage.querySelector('[data-timer]');
    if (!el) return;
    const mode = G.quiz.timer_mode;
    const started = Date.parse(G.attempt.started_at) + 3000;
    const deadline = G.attempt.deadline_at ? Date.parse(G.attempt.deadline_at) : null;
    let left = null, level = '';

    if (mode === 'per_question') {
      const q = question();
      left = Math.min(q.time_sec, (Date.parse(G.attempt.question_deadline_at) - now()) / 1000);
      const share = Math.max(0, left / q.time_sec);
      level = left <= 5 ? 'red' : share <= 0.4 ? 'amber' : '';
      el.className = `cq-timer ring ${level}`;
      el.style.setProperty('--p', `${share * 360}deg`);
      el.innerHTML = `<b>${Math.max(0, Math.ceil(left))}</b>`;
    } else if (deadline !== null && (mode === 'quiz' || deadline - now() < 600000)) {
      left = (deadline - now()) / 1000;
      const total = Math.max(1, (deadline - started) / 1000);
      level = left <= Math.min(60, total * 0.15) ? 'red' : left <= Math.min(300, total * 0.4) ? 'amber' : '';
      el.className = `cq-timer ${level}`;
      el.textContent = clock(left);
    } else {
      el.className = 'cq-timer';
      el.textContent = clock(Math.max(0, (now() - started) / 1000));
    }

    if (G.over || G.busy || left === null) return;
    const second = Math.ceil(left);
    if (second !== G.lastSecond) {
      G.lastSecond = second;
      if (second > 0 && second <= 5) SOUND.tick();
    }
    if (left <= 0) {
      SOUND.up();
      buzz([200, 100, 200]);
      if (mode === 'per_question') lock(true);
      else submit(true);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!G || screen !== 'play' || G.over) return;
    if (document.hidden) {
      G.focus++;
      bankTime();
      G.shownAt = null;
      saveNow();
    } else {
      G.shownAt = Date.now();
      saveNow(true);
    }
  });

  // ── Result ────────────────────────────────────────────────────────────────

  let outcome = null;

  function finished(res) {
    const id = G && G.attempt.id;
    if (id) dropLocal(id);
    stopGame();
    outcome = res;
    // A duel does not show the score: the Arena keeps it sealed until both have played.
    if (duelDone) {
      const back = duelDone;
      duelDone = null;
      closeStage();
      back({ finished: true });
      return;
    }
    renderResult(true);
  }

  async function openResult() {
    show('result', loading());
    try {
      outcome = await request('get_quiz_result', { quiz_id: intro.quiz.id });
      if (stage) renderResult(false);
    } catch (err) {
      if (stage) show('result', failed(err.message));
    }
  }

  function countUp(el, to) {
    if (calm()) { el.textContent = to.toLocaleString('en-US'); return; }
    const from = performance.now();
    const step = t => {
      const k = Math.min(1, (t - from) / 900);
      el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))).toLocaleString('en-US');
      if (k < 1 && el.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function renderResult(celebrate) {
    const r = outcome;
    openStage(r.quiz.theme);
    previous = () => renderResult(false);
    if (!intro || intro.quiz.id !== r.quiz.id) intro = { quiz: r.quiz };
    const buttons = `
      <div class="cq-actions">
        ${r.review ? '<button type="button" class="cq-btn glass" data-a="review">📖 Review answers</button>' : ''}
        ${r.answers_note ? `<p class="cq-note">🔒 ${esc(r.answers_note)}</p>` : ''}
        ${r.leaderboard ? '<button type="button" class="cq-btn glass" data-a="board">🏆 Leaderboard</button>' : ''}
        ${r.can_retake ? `<button type="button" class="cq-btn start" data-a="start">Play again${r.attempts_left ? ` (${r.attempts_left} left)` : ''}</button>` : ''}
        <button type="button" class="cq-btn solid" data-a="close">Done</button>
      </div>`;
    if (r.hidden) {
      show('result', `<div class="cq-top">${closeButton}</div><div class="cq-intro"><div class="cq-emoji" aria-hidden="true">📬</div><h2>Answers sent!</h2><p class="cq-note">${esc(r.message)}</p><p class="cq-soft">🫙 Your XP arrives when you can see the score.</p>${buttons}</div>`);
      if (celebrate) SOUND.right();
      return;
    }
    const a = r.attempt;
    const percent = Math.round(a.percent);
    const stars = percent >= 90 ? 3 : percent >= 70 ? 2 : percent >= 40 ? 1 : 0;
    const circumference = 2 * Math.PI * 52;
    const praise = percent >= 90 ? 'Brilliant!' : percent >= 70 ? 'Great job!' : percent >= 40 ? 'Good effort!' : 'Keep practising!';
    show('result', `
      <div class="cq-top">${closeButton}<span class="cq-grow"></span>${soundButton()}</div>
      <div class="cq-intro">
        ${a.status === 'auto_submitted' ? '<span class="cq-chip light">⏰ Submitted when time ran out</span>' : ''}
        <div class="cq-ring">
          <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="track"/><circle cx="60" cy="60" r="52" class="fill" style="stroke-dasharray:${circumference};stroke-dashoffset:${celebrate && !calm() ? circumference : circumference * (1 - a.percent / 100)}"/></svg>
          <div><b>${percent}%</b><span>${a.score}/${a.total}</span></div>
        </div>
        <div class="cq-stars" role="img" aria-label="${stars} of 3 stars">${[1, 2, 3].map(i => `<span class="${i <= stars ? 'on' : ''}" style="animation-delay:${0.25 * i}s">★</span>`).join('')}</div>
        <h2>${praise}</h2>
        <div class="cq-stats">
          <div><b data-points>${a.points}</b><span>points</span></div>
          <div><b>${a.best_streak}🔥</b><span>best streak</span></div>
          <div><b>${clock(a.time_taken_sec)}</b><span>time</span></div>
        </div>
        <p class="cq-soft">✓ ${a.correct} correct · ✕ ${a.wrong} wrong · ○ ${a.skipped} skipped</p>
        ${r.rank ? `<p class="cq-note">You are <b>#${r.rank}</b> of ${r.ranked}${r.personal_best ? ' · Personal best! 🎉' : ''}</p>` : r.personal_best ? '<p class="cq-note">Personal best! 🎉</p>' : ''}
        ${r.xp_gained > 0 ? `<p class="cq-note">🫙 <b>+${r.xp_gained} XP</b> into your jar</p>` : r.xp_gained < 0 ? `<p class="cq-note">🫙 <b>−${-r.xp_gained} XP</b> from negative marks</p>` : ''}
        ${r.level_up ? `<p class="cq-note">⬆️ Level up — you are now <b>${esc(r.level_up)}</b></p>` : ''}
        ${(r.new_badges || []).length ? `<div class="cq-new">${r.new_badges.map(b => `<span><i aria-hidden="true">${BADGE_ICONS[b.key] || '⭐'}</i>${esc(b.label)}</span>`).join('')}</div>` : ''}
        ${buttons}
      </div>`);
    if (!celebrate) return;
    window.dispatchEvent(new Event('ccpc-xp-changed'));
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const fill = stage && stage.querySelector('.cq-ring .fill');
      if (fill) fill.style.strokeDashoffset = circumference * (1 - a.percent / 100);
    }));
    const points = stage.querySelector('[data-points]');
    if (points) countUp(points, a.points);
    SOUND.fanfare();
    if (percent >= 80) confetti();
  }

  function renderReview() {
    const r = outcome;
    const labels = LABELS[r.quiz.option_labels] || LABELS.ABCD;
    const mark = { correct: ['✓ Correct', 'right'], wrong: ['✕ Wrong', 'wrong'], skipped: ['○ Skipped', ''], void: ['Not counted', ''] };
    show('review', `
      <div class="cq-top"><button type="button" class="cq-round" data-a="back" aria-label="Back">‹</button><b class="cq-grow">Review${r.attempts.length > 1 ? '' : ' your answers'}</b></div>
      ${r.attempts.length > 1 ? `<div class="cq-tries">${r.attempts.map(a => `<button type="button" data-a="try" data-id="${a.id}" class="cq-btn ${a.id === r.attempt.id ? 'solid' : 'glass'}">Try ${a.attempt_no} · ${Math.round(a.percent)}%</button>`).join('')}</div>` : ''}
      <div class="cq-review">${r.review.map((q, i) => `
        <article class="cq-rcard">
          <div class="cq-rhead"><span>Question ${i + 1}</span><span class="cq-tag ${mark[q.outcome][1]}">${mark[q.outcome][0]}${q.points ? ` · +${q.points}` : ''}</span></div>
          ${stemHtml(q)}
          <ul>${q.options.map((o, k) => {
            const right = q.correct.includes(o.id), mine = q.selected.includes(o.id);
            return `<li class="${right ? 'right' : mine ? 'wrong' : ''}"><span class="cq-letter" style="background:${COLORS[k % 6]}">${labels[k]}</span><span class="cq-opt">${o.image ? `<img src="${esc(o.image)}" alt="">` : ''}${o.text ? `<span>${esc(o.text)}</span>` : ''}</span><span class="cq-mark">${mine ? 'You ' : ''}${right ? '✓' : mine ? '✕' : ''}</span></li>`;
          }).join('')}</ul>
          ${q.explanation ? `<p class="cq-explain">💡 ${esc(q.explanation)}</p>` : ''}
        </article>`).join('')}</div>`);
  }

  // ── Leaderboard ───────────────────────────────────────────────────────────

  let boardTimer = null;
  function stopBoard() { clearInterval(boardTimer); boardTimer = null; }

  async function openBoard(quizId) {
    stopBoard();
    show('board', loading());
    const draw = async first => {
      try {
        const res = await request('get_quiz_leaderboard', { quiz_id: quizId });
        if (!stage || screen !== 'board') return;
        renderBoard(res);
        if (first && res.live) boardTimer = setInterval(() => { if (!document.hidden && stage && screen === 'board') draw(false); }, 30000);
      } catch (err) {
        if (stage && first) show('board', `<div class="cq-top"><button type="button" class="cq-round" data-a="back" aria-label="Back">‹</button></div>${failed(err.message)}`);
      }
    };
    draw(true);
  }

  function renderBoard(res) {
    const value = r => (res.rank_by === 'points' ? `${r.points.toLocaleString('en-US')} pts` : `${Math.round(r.percent)}%`);
    const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    // a picture that does not load gives way to the initials
    const face = r => (safePhoto(r.photo) ? `<img src="${esc(safePhoto(r.photo))}" alt="" data-i="${esc(initials(r.name))}" onerror="this.replaceWith(Object.assign(document.createElement('span'),{textContent:this.dataset.i}))">` : `<span>${esc(initials(r.name))}</span>`);
    const top = res.rows.slice(0, 3);
    const order = [top[1], top[0], top[2]].filter(Boolean);
    const medal = ['🥇', '🥈', '🥉'];
    const line = r => `<li class="${r.me ? 'me' : ''}"><b class="cq-rank">${r.rank}</b><span class="cq-av" aria-hidden="true">${esc(initials(r.name))}${safePhoto(r.photo) ? `<img src="${esc(safePhoto(r.photo))}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span><span class="cq-grow">${esc(r.name)}${r.me ? ' (you)' : ''}<small>${esc(r.section || '')} · ${clock(r.time_taken_sec)}</small></span><b>${value(r)}</b></li>`;
    stage.innerHTML = `
      <div class="cq-top"><button type="button" class="cq-round" data-a="back" aria-label="Back">‹</button><b class="cq-grow">🏆 Leaderboard</b>${res.live ? '<span class="cq-chip light">● Live</span>' : ''}</div>
      <div class="cq-podium">${order.map(r => `
        <div class="p${Math.min(3, r.rank)} ${r.me ? 'me' : ''}">
          <div class="cq-face">${face(r)}<i aria-hidden="true">${medal[Math.min(3, r.rank) - 1]}</i></div>
          <b>${esc(r.name)}</b><small>${value(r)}</small>
          <div class="cq-step">${r.rank}</div>
        </div>`).join('')}</div>
      <ul class="cq-board">${res.rows.slice(3).map(line).join('')}${res.me ? `<li class="gap" aria-hidden="true">⋯</li>${line(res.me)}` : ''}</ul>
      <p class="cq-soft cq-pad">${plural(res.total, 'student')} finished</p>`;
  }

  // ── Clicks ────────────────────────────────────────────────────────────────

  async function onClick(e) {
    const button = e.target.closest('[data-a]');
    if (!button || !stage.contains(button) || button.disabled) {
      if (e.target.closest('.cq-zoom')) e.target.closest('.cq-zoom').remove();
      return;
    }
    switch (button.dataset.a) {
      case 'close': closeStage(); break;
      case 'leave': onBack(); break;
      case 'back': stopBoard(); if (previous) previous(); else closeStage(); break;
      case 'mute':
        muted = !muted;
        try { localStorage.setItem('ccpc_quiz_mute', muted ? '1' : '0'); } catch (_) { /* ignore */ }
        button.textContent = muted ? '🔇' : '🔊';
        button.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
        break;
      case 'start': start(); break;
      case 'result': openResult(); break;
      case 'review': renderReview(); break;
      case 'board': openBoard(intro.quiz.id); break;
      case 'try':
        try {
          outcome = await request('get_quiz_result', { quiz_id: outcome.quiz.id, attempt_id: Number(button.dataset.id) });
          if (stage && outcome.review) renderReview();
        } catch (err) { toast(err.message); }
        break;
      case 'play-video': {
        const stem = question && G && screen === 'play' ? question() : outcome && outcome.review[[...stage.querySelectorAll('.cq-rcard')].indexOf(button.closest('.cq-rcard'))];
        const media = stem && parseVideo(stem.media);
        if (media) button.parentElement.innerHTML = playerHtml(media);
        break;
      }
      case 'zoom': {
        const box = document.createElement('div');
        box.className = 'cq-zoom';
        box.innerHTML = `<img src="${esc(button.dataset.src)}" alt="Enlarged picture"><span>Tap to close</span>`;
        stage.appendChild(box);
        break;
      }
      case 'pick': pick(button.dataset.opt); break;
      case 'prev': go(G.index - 1); break;
      case 'next': go(G.index + 1); break;
      case 'palette': palette(); break;
      case 'finish': finishQuiz(); break;
      case 'lock': lock(false); break;
      case 'fifty': fifty(); break;
      default: break;
    }
  }

  document.addEventListener('keydown', e => {
    if (!stage || screen !== 'play' || !G || stage.querySelector('.cq-dialog')) return;
    const n = '123456'.indexOf(e.key);
    const q = question();
    if (n >= 0 && q.options[n]) pick(q.options[n].id);
    else if (e.key === 'ArrowRight' && !G.quiz.sequential) go(G.index + 1);
    else if (e.key === 'ArrowLeft' && !G.quiz.sequential) go(G.index - 1);
  });

  // Signing out or switching account.
  function reset() {
    stopGame();
    stopBoard();
    clearInterval(hubTimer);
    if (stage) stage.remove();
    stage = null;
    screen = '';
    document.body.classList.remove('cq-lock');
    pane = null;
    hub = null;
    intro = null;
    outcome = null;
    duelDone = null;
    loadSeq++;
  }

  window.CCPCQuiz = { mount, refreshBadge, reset, playDuel, confetti };

  // index.html?quiz_demo=1 plays a built-in sample: no login, nothing saved.
  if (/[?&]quiz_demo=1\b/.test(location.search)) {
    const script = document.createElement('script');
    script.src = '/js/quiz-demo.js';
    script.onload = () => {
      const host = document.createElement('div');
      host.className = 'cq-demo';
      host.innerHTML = '<p class="cq-demo-note">Demo — a sample quiz. Nothing is saved.</p><div></div>';
      document.body.appendChild(host);
      (window.CCPCStudy ? window.CCPCStudy.mount : mount)(host.lastElementChild);
    };
    document.body.appendChild(script);
  }
})();
