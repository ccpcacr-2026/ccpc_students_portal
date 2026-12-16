// Study Zone library: approved PDFs and videos, plus the NCTB textbooks, opened
// inside the portal so the time actually spent can earn XP. The viewer only says
// "still here"; the server decides how many seconds that is worth.
// A learning path is material taken step by step: the server opens the next step
// once enough time has been studied on the one before.
(function () {
  'use strict';

  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174';
  const IDLE_MS = 90 * 1000;         // a PDF counts only if touched this recently
  const WATCH_MS = 5 * 60 * 1000;    // a playing video asks "still watching?"
  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = v => (/^https?:\/\//i.test(String(v || '')) ? String(v) : '');
  const spin = '<div class="sz-card sz-center"><span class="cq-spin"></span></div>';
  const minutes = sec => (sec >= 60 ? `${Math.floor(sec / 60)} min` : sec ? 'started' : '');
  const mmss = sec => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const bar = (part, whole) => `<span class="sz-bar sz-timer"><i style="width:${Math.min(100, Math.round((part / whole) * 100))}%"></i></span>`;
  // Test builds shorten the waits.
  const speed = () => Number(window.CCPCStudySpeed) || 1;

  let request = null;
  let box = null;
  let items = [];
  let books = [];
  let paths = [];
  let shown = null;      // the learning path whose steps are on screen
  let open = null;       // the thing in the viewer
  const scripts = {};

  function loadScript(src) {
    if (!scripts[src]) {
      scripts[src] = new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = src;
        el.onload = resolve;
        el.onerror = () => { el.remove(); delete scripts[src]; reject(new Error('Could not load the viewer. Check your internet.')); };
        document.head.appendChild(el);
      });
    }
    return scripts[src];
  }

  // ── The list ──────────────────────────────────────────────────────────────

  // The official books of this student's class (the portal's own catalogue).
  function textbooks(myClass, spent) {
    if (typeof NCTB_BOOKS === 'undefined' || typeof window._tbGuessClass !== 'function') return [];
    const raw = String(myClass || '').trim();
    if (!raw || /eleven|twelve|bba|nursery|kg|play|test/i.test(raw)) return [];
    const key = window._tbGuessClass(raw);
    if (key === 'One' && !/^(class\s*)?(one|1|i)$/i.test(raw)) return [];
    return (NCTB_BOOKS[key] || []).flatMap(([name, bangla, english]) => [[name, 'বাংলা', bangla], [name, 'English', english]])
      .map(([name, version, url]) => ({ name, version, id: /\/d\/([\w-]+)/.exec(url || '')?.[1] }))
      .filter(b => b.id)
      .map(b => ({ ...b, seconds: spent[b.id] || 0 }));
  }

  // The list, or the steps of one learning path. `step` also opens that step.
  async function load(pathId, step) {
    const mine = box;
    closeViewer();
    mine.innerHTML = spin;
    try {
      const data = await request('library');
      if (mine !== box || open) return;
      items = data.items;
      paths = data.paths || [];
      books = textbooks(data.my_class, data.books || {});
      const path = paths.find(p => p.id === pathId);
      if (!path) return void showList();
      showPath(path);
      if (step !== undefined && path.steps[step] && path.steps[step].state !== 'locked') openStep(path, step);
    } catch (err) {
      if (mine === box) mine.innerHTML = `<div class="sz-card sz-center">${esc(err.message)}<button type="button" class="sz-btn" data-lib-reload>Try again</button></div>`;
    }
  }

  const row = (attrs, icon, title, sub, spent) => `
    <button type="button" class="sz-card sz-deck" ${attrs}>
      <i aria-hidden="true">${icon}</i>
      <span class="sz-grow"><b>${esc(title)}</b><small>${esc(sub)}</small></span>
      ${spent ? `<span class="sz-count">${spent}</span>` : ''}
    </button>`;

  const doneCount = p => p.steps.filter(s => s.state === 'done').length;

  function pathRow(p, i) {
    const done = doneCount(p);
    return `
    <button type="button" class="sz-card sz-deck" data-lib-open-path="${i}">
      <i aria-hidden="true">${done === p.steps.length ? '🏁' : '🧭'}</i>
      <span class="sz-grow"><b>${esc(p.title)}</b><small>${done} of ${p.steps.length} steps done · ${esc(p.by)}</small>${bar(done, p.steps.length)}</span>
    </button>`;
  }

  function stepRow(s, i) {
    const need = `${Math.round((s.need / 60) * 10) / 10} min`;
    const icon = { done: '✅', open: s.kind === 'pdf' ? '📄' : '▶️', locked: '🔒' }[s.state];
    const note = s.state === 'done' ? 'Completed. You can open it again.'
      : s.state === 'locked' ? `${need} of study · opens after the step before it`
        : `${mmss(Math.min(s.seconds, s.need))} of ${mmss(s.need)} studied`;
    const inside = `
      <i aria-hidden="true">${icon}</i>
      <span class="sz-grow"><small>Step ${i + 1}</small><b>${esc(s.title)}</b><small>${note}</small>${s.state === 'open' ? bar(s.seconds, s.need) : ''}</span>`;
    return s.state === 'locked' ? `<div class="sz-card sz-deck sz-locked">${inside}</div>`
      : `<button type="button" class="sz-card sz-deck ${s.state === 'open' ? 'sz-now' : ''}" data-step="${i}">${inside}</button>`;
  }

  function showPath(path) {
    shown = path;
    box.innerHTML = `
      <div class="sz-deckbar"><button type="button" class="sz-link" data-lib-reload>← Library</button></div>
      <p class="sz-viewtitle">🧭 ${esc(path.title)}</p>
      <p class="sz-small">${doneCount(path) === path.steps.length ? '🎉 Path completed.' : 'Take the steps in order. Each one completes by itself once you have studied it long enough.'}</p>
      ${path.steps.map(stepRow).join('')}`;
    box.scrollIntoView({ block: 'start' });
  }

  function openStep(path, i) {
    const s = path.steps[i];
    show({
      key: `m:${s.material_id}`, kind: s.kind, url: s.url, vid: s.vid, title: s.title,
      path: path.id, stepNo: i + 1, steps: path.steps.length, need: s.need, seconds: s.seconds, done: s.state === 'done',
      othersDone: path.steps.every((o, k) => k === i || o.state === 'done'),
    });
  }

  // Under the viewer's clock: how far this step is, or the way to the next one.
  function paintStep(thing) {
    const panel = box && box.querySelector('[data-step-panel]');
    if (!panel || !thing.path) return;
    if (thing.done) {
      if (panel.dataset.done) return;
      panel.dataset.done = '1';
      const last = thing.stepNo === thing.steps;
      panel.innerHTML = `<b>✅ Step ${thing.stepNo} of ${thing.steps} completed${thing.othersDone ? ' · 🎉 Path completed' : ''}</b>
        ${!thing.othersDone && !last ? '<button type="button" class="sz-btn wide" data-lib-next>Next step →</button>' : '<button type="button" class="sz-btn wide plain" data-lib-path>See all steps</button>'}`;
      return;
    }
    panel.innerHTML = `<span class="sz-steprow"><b>Step ${thing.stepNo}/${thing.steps} · ${mmss(Math.min(thing.seconds, thing.need))} of ${mmss(thing.need)}</b><small data-step-live>${liveText(thing)}</small></span>${bar(thing.seconds, thing.need)}`;
  }

  // The panel stays on screen while reading, so it says whether time is counting.
  const liveText = thing => (eligible(thing) ? '⏱ counting' : thing.kind === 'pdf' ? '⏸ scroll or tap to count' : '⏸ play to count');

  function showList() {
    shown = null;
    const subjects = [...new Set(items.map(i => i.subject))].sort((a, b) => a.localeCompare(b));
    const material = subjects.map(subject => `
      <h3 class="sz-h">${esc(subject)}</h3>
      ${items.map((m, i) => [m, i]).filter(([m]) => m.subject === subject)
    .map(([m, i]) => row(`data-item="${i}"`, m.kind === 'pdf' ? '📄' : '▶️', m.title, `${m.topic} · ${m.by}`, minutes(m.seconds))).join('')}`).join('');
    const shelf = books.length ? `
      <h3 class="sz-h">📚 NCTB textbooks</h3>
      ${books.map((b, i) => row(`data-book="${i}"`, '📘', b.name, b.version, minutes(b.seconds))).join('')}` : '';
    box.innerHTML = `
      <p class="sz-small sz-by">Reading and watching here earns XP for the time you really spend.</p>
      ${paths.length ? `<h3 class="sz-h">🧭 Learning paths</h3>${paths.map(pathRow).join('')}` : ''}
      ${material || (paths.length ? '' : '<div class="sz-card sz-center">No material for your class yet.<br>You can share a PDF or a video link from ✍️ Create.</div>')}
      ${shelf}`;
  }

  // ── The viewer ────────────────────────────────────────────────────────────

  function closeViewer() {
    if (!open) return;
    clearInterval(open.ticker);
    if (open.player && open.player.destroy) { try { open.player.destroy(); } catch (_) { /* gone already */ } }
    if (open.doc) open.doc.destroy();
    open = null;
  }

  function show(thing) {
    closeViewer();
    // touched 0: a PDF's clock waits for the student's first scroll, tap or page turn
    open = { ...thing, page: 1, zoom: 1, next: 0, running: false, busy: false, touched: 0, since: Date.now(), asking: false };
    if (open.kind === 'video' && open.vid === 'link') open.kind = 'link';
    box.innerHTML = `
      <div class="sz-deckbar"><button type="button" class="sz-link" ${thing.path ? 'data-lib-path>← Steps' : 'data-lib-reload>← Library'}</button></div>
      <p class="sz-viewtitle">${esc(open.title)}</p>
      <div class="sz-clock" role="status" data-clock>${open.kind === 'link' ? 'This video is on another website, so study time is not counted.' : `Time counts while you ${open.kind === 'pdf' || open.kind === 'book' ? 'read' : 'watch'}.`}</div>
      <div class="sz-stage" data-stage>${spin}</div>
      ${thing.path ? '<div class="sz-step" role="status" data-step-panel></div>' : ''}
      <div class="sz-still" data-still hidden><b></b><button type="button" class="sz-btn" data-still-ok>Yes, I am here</button></div>`;
    paintStep(open);
    box.scrollIntoView({ block: 'start' });
    const mine = open;
    const stage = box.querySelector('[data-stage]');
    const start = { pdf: startPdf, video: startVideo, youtube: startYouTube, link: startLink, book: startBook }[open.kind];
    start(mine, stage).catch(err => {
      if (mine === open) stage.innerHTML = `<div class="sz-card sz-center">${esc(err.message || 'Could not open it.')}</div>`;
    });
    mine.ticker = setInterval(tick, 1000 / speed());
  }

  // A video on another website: shown here when that site allows it, and always with a button to open it there.
  function embedOf(address) {
    let u;
    try { u = new URL(address); } catch (_) { return null; }
    const host = u.hostname.toLowerCase().replace(/^(www|m|web)\./, '');
    let m;
    if (host === 'drive.google.com' && (m = /^\/file\/d\/([\w-]{10,})/.exec(u.pathname))) return { frame: `https://drive.google.com/file/d/${m[1]}/preview` };
    if ((host === 'vimeo.com' || host === 'player.vimeo.com') && (m = /\/(\d{6,12})(?:\/([a-f0-9]{8,16}))?\/?$/.exec(u.pathname))) return { frame: `https://player.vimeo.com/video/${m[1]}${m[2] ? `?h=${m[2]}` : ''}` };
    if (host === 'fb.watch' || (host === 'facebook.com' && /\/(videos?|watch|reel|share\/[vr])(\/|$)/.test(u.pathname))) return { frame: `https://www.facebook.com/plugins/video.php?show_text=false&href=${encodeURIComponent(u.href)}` };
    if (/\.(mp4|webm|m4v|ogv)$/i.test(u.pathname)) return { file: u.href };
    return null;
  }

  async function startLink(thing, stage) {
    const address = safeUrl(thing.url);
    if (!address) throw new Error('This link cannot be opened.');
    const show = embedOf(address);
    stage.innerHTML = `${!show ? '' : show.file
      ? `<video class="sz-video" src="${esc(show.file)}" controls playsinline></video>`
      : `<iframe class="sz-frame" src="${esc(show.frame)}" title="${esc(thing.title)}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen></iframe>`}
      <a class="sz-btn wide" style="display:flex;align-items:center;justify-content:center;text-decoration:none;margin-top:10px" href="${esc(address)}" target="_blank" rel="noopener noreferrer">▶ Open the video${show ? ' in a new tab' : ''}</a>`;
    thing.ready = true;
  }

  async function startBook(thing, stage) {
    stage.innerHTML = `<iframe class="sz-frame" src="https://drive.google.com/file/d/${esc(thing.vid)}/preview" title="${esc(thing.title)}" allow="autoplay"></iframe>`;
    thing.ready = true;
  }

  async function startPdf(thing, stage) {
    await loadScript(`${PDFJS}/pdf.min.js`);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.js`;
    // isEvalSupported off: an uploaded PDF must not be able to run anything.
    const doc = await window.pdfjsLib.getDocument({ url: safeUrl(thing.url), isEvalSupported: false }).promise;
    if (thing !== open) return void doc.destroy();
    thing.doc = doc;
    stage.innerHTML = `
      <div class="sz-pages">
        <button type="button" data-page="-1" aria-label="Previous page">◀</button>
        <b data-pageno></b>
        <button type="button" data-page="1" aria-label="Next page">▶</button>
        <span class="sz-grow"></span>
        <button type="button" data-zoom="-1" aria-label="Zoom out">−</button>
        <button type="button" data-zoom="1" aria-label="Zoom in">+</button>
      </div>
      <div class="sz-sheet" data-sheet></div>`;
    await drawPage(thing);
    if (thing !== open) return;
    thing.ready = true;
    thing.readyAt = Date.now();
    clockText('Scroll, tap or turn the page to start the timer.');
  }

  async function drawPage(thing) {
    const turn = (thing.turn = (thing.turn || 0) + 1);
    const sheet = box.querySelector('[data-sheet]');
    box.querySelector('[data-pageno]').textContent = `${thing.page} / ${thing.doc.numPages}`;
    const page = await thing.doc.getPage(thing.page);
    if (thing !== open || turn !== thing.turn) return;
    const base = page.getViewport({ scale: 1 });
    const width = Math.max(200, sheet.clientWidth || 320) * thing.zoom;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const viewport = page.getViewport({ scale: (width / base.width) * ratio });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.width = `${width}px`;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    if (thing !== open || turn !== thing.turn) return;
    sheet.replaceChildren(canvas);
  }

  async function startVideo(thing, stage) {
    stage.innerHTML = `<video class="sz-video" src="${esc(safeUrl(thing.url))}" controls playsinline controlslist="nodownload"></video>`;
    const video = stage.querySelector('video');
    thing.playing = () => !video.paused && !video.ended && video.readyState > 2;
    thing.position = () => video.currentTime;
    thing.pause = () => video.pause();
    video.addEventListener('seeking', () => { thing.running = false; });
    thing.ready = true;
  }

  function youTubeApi() {
    if (window.YT && window.YT.Player) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const before = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (before) before(); resolve(); };
      loadScript('https://www.youtube.com/iframe_api').catch(reject);
    });
  }

  async function startYouTube(thing, stage) {
    await youTubeApi();
    if (thing !== open) return;
    stage.innerHTML = '<div class="sz-yt"><div></div></div>';
    thing.player = new window.YT.Player(stage.querySelector('.sz-yt > div'), {
      videoId: thing.vid,
      host: 'https://www.youtube-nocookie.com',
      playerVars: { rel: 0, playsinline: 1 },
    });
    thing.playing = () => thing.player.getPlayerState && thing.player.getPlayerState() === 1;
    thing.position = () => thing.player.getCurrentTime();
    thing.pause = () => thing.player.pauseVideo();
    thing.ready = true;
  }

  // ── Counting ──────────────────────────────────────────────────────────────

  const onScreen = () => !document.hidden && document.hasFocus() && box && box.isConnected && box.offsetParent !== null;

  function eligible(thing) {
    if (!thing.ready || thing.asking || !onScreen()) return false;
    if (thing.kind === 'pdf') return Date.now() - thing.touched < IDLE_MS / speed();
    if (thing.kind === 'link') return false;   // nothing to time on another website
    if (thing.kind === 'book') return true;
    return !!thing.playing();
  }

  function clockText(text) {
    const el = box && box.querySelector('[data-clock]');
    if (el) el.textContent = text;
  }

  function ask(thing, question) {
    thing.asking = true;
    thing.running = false;
    if (thing.pause) thing.pause();
    const panel = box.querySelector('[data-still]');
    panel.querySelector('b').textContent = question;
    panel.hidden = false;
  }

  async function beat(thing, restart) {
    thing.busy = true;
    try {
      const payload = { item: thing.key, restart };
      if (thing.kind === 'pdf') payload.page = thing.page;
      // the middle of the stretch just watched
      if (thing.position) payload.position = Math.max(0, thing.position() - 5);
      if (thing.path) payload.path = thing.path;
      const data = await request('study_beat', payload);
      // a step just finished pays XP too
      if (data.gained || (data.step && data.step.done && !thing.done)) window.dispatchEvent(new CustomEvent('ccpc-xp-changed'));
      if (thing !== open) return;
      if (thing.path && data.step) {
        thing.seconds = data.step.seconds;
        thing.need = data.step.need;
        thing.done = thing.done || data.step.done;
        paintStep(thing);
      }
      if (restart) return;
      const spent = `⏱ ${Math.floor(data.seconds_today / 60)} min today · ${data.xp_today} XP from study`;
      const again = thing.kind === 'pdf' ? 'this page has counted all it can, go on to another' : 'this part is already counted';
      clockText(!data.counted ? `${spent} · ${again}` : data.capped ? `${spent} · today’s XP limit reached` : spent);
    } catch (err) {
      if (thing === open) clockText(err.message);
    } finally {
      thing.busy = false;
    }
  }

  // Once a second. A stretch is first marked as started, and only the beats after
  // it can count, so flicking past a page or skipping in a video earns nothing.
  function tick() {
    const thing = open;
    if (!thing) return;
    if (!box.isConnected) return void closeViewer();
    const now = Date.now();
    if (thing.kind === 'book' && now - thing.since > 180000 / speed() && !thing.asking && onScreen()) ask(thing, 'Still reading?');
    if (thing.position && thing.kind !== 'pdf' && now - thing.since > WATCH_MS / speed() && !thing.asking && eligible(thing)) ask(thing, 'Still watching?');
    const live = box.querySelector('[data-step-live]');
    if (live) live.textContent = liveText(thing);
    if (!eligible(thing)) {
      if (thing.running) {
        thing.running = false;
        clockText(thing.kind === 'pdf' ? 'Timer stopped. Scroll, tap or turn the page to go on.' : 'Timer stopped.');
      }
      return;
    }
    if (thing.position) {
      // a jump means the student skipped: start over
      const at = thing.position();
      if (thing.running && (at < thing.last - 1 || at > thing.last + 5)) thing.running = false;
      thing.last = at;
    }
    if (thing.busy) return;
    const first = 10000 / speed();
    if (!thing.running) {
      thing.running = true;
      thing.next = now + first;
      clockText('⏱ Timer running…');
      beat(thing, true);
    } else if (now >= thing.next) {
      thing.next = now + (thing.position ? 10000 : 15000) / speed();
      beat(thing, false);
    }
  }

  function touched(e) {
    if (!open) return;
    // opening the viewer scrolls the page by itself: that is not the student
    if (e && e.type === 'scroll' && !(open.readyAt && Date.now() - open.readyAt > 800)) return;
    open.touched = Date.now();
  }

  function onClick(e) {
    touched();
    const t = e.target.closest('[data-item], [data-book], [data-lib-reload], [data-lib-open-path], [data-lib-path], [data-lib-next], [data-step], [data-page], [data-zoom], [data-still-ok]');
    if (!t) return;
    if (t.dataset.libOpenPath !== undefined) showPath(paths[Number(t.dataset.libOpenPath)]);
    else if (t.dataset.step !== undefined) openStep(shown, Number(t.dataset.step));
    // both ask the server again: it decides what is open now
    else if (t.hasAttribute('data-lib-path') && open) load(open.path);
    else if (t.hasAttribute('data-lib-next') && open) load(open.path, open.stepNo);
    else if (t.dataset.item !== undefined) {
      const m = items[Number(t.dataset.item)];
      show({ key: `m:${m.id}`, kind: m.kind, url: m.url, vid: m.vid, title: m.title });
    } else if (t.dataset.book !== undefined) {
      const b = books[Number(t.dataset.book)];
      show({ key: `book:${b.id}`, kind: 'book', vid: b.id, title: `${b.name} (${b.version})` });
    } else if (t.hasAttribute('data-lib-reload')) load();
    else if (t.dataset.page && open && open.doc) {
      const page = Math.min(open.doc.numPages, Math.max(1, open.page + Number(t.dataset.page)));
      if (page === open.page) return;
      open.page = page;
      open.running = false;          // the new page starts its own 10 seconds
      drawPage(open);
    } else if (t.dataset.zoom && open && open.doc) {
      open.zoom = Math.min(3, Math.max(1, open.zoom + Number(t.dataset.zoom) * 0.5));
      drawPage(open);
    } else if (t.hasAttribute('data-still-ok') && open) {
      open.asking = false;
      open.since = open.touched = Date.now();
      box.querySelector('[data-still]').hidden = true;
    }
  }

  window.CCPCLibrary = {
    mount(el, api) {
      request = api;
      if (box !== el) {
        closeViewer();
        box = el;
        el.addEventListener('click', onClick);
        ['touchstart', 'touchmove', 'pointerdown', 'wheel', 'keydown'].forEach(type => el.addEventListener(type, touched, { passive: true }));
        el.addEventListener('scroll', touched, { passive: true, capture: true });
        window.addEventListener('scroll', touched, { passive: true });
        window.addEventListener('keydown', touched);
      }
      if (!open) load();
    },
    pause() {
      if (open && open.pause) open.pause();
    },
    reset() {
      closeViewer();
      box = null;
      items = [];
      books = [];
      paths = [];
      shown = null;
    },
  };
})();
