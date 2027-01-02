// Study Zone: studying flashcards, and sending a teacher something to check (a
// flashcard with a question, or study material). js/study.js owns the tabs and gives each screen its box and the API.
(function () {
  'use strict';

  const DWELL_MS = 5300;   // a little over the 5 seconds the server insists on
  const MAX_PICTURE = 300 * 1024;
  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = v => (/^(https?:|data:image\/)/i.test(String(v || '')) ? String(v) : '');
  const spin = '<div class="sz-card sz-center"><span class="cq-spin"></span></div>';
  const errorCard = (message, hook) => `<div class="sz-card sz-center">${esc(message)}<button type="button" class="sz-btn" ${hook}>Try again</button></div>`;

  let request = null;
  let deckBox = null;
  let makeBox = null;
  let deck = null;       // { tags, cards, index, flipped }
  let timer = null;
  let turn = 0;          // changes whenever a different card comes on screen
  let form = null;       // lists for the Create form
  let mine = [];
  let maxWaiting = 5;
  let sharing = 'card';  // what the Create tab is about: 'card' or 'material'

  // ── Studying ──────────────────────────────────────────────────────────────

  function stopTimer() {
    clearTimeout(timer);
    timer = null;
    turn++;
  }

  // ── Look: one colour theme and one icon per subject ───────────────────────

  const THEMES = [   // front from/to, back from/to
    ['#4f46e5', '#7c3aed', '#0f766e', '#0d9488'], ['#be185d', '#ea580c', '#6d28d9', '#4f46e5'],
    ['#0369a1', '#0891b2', '#b45309', '#c2410c'], ['#15803d', '#4d7c0f', '#4338ca', '#6d28d9'],
    ['#b91c1c', '#e11d48', '#047857', '#0f766e'], ['#7e22ce', '#c026d3', '#a16207', '#b45309'],
    ['#c2410c', '#d97706', '#1d4ed8', '#4338ca'], ['#0f766e', '#16a34a', '#9d174d', '#be185d'],
  ];
  const themeOf = subject => THEMES[[...String(subject || '')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7) % THEMES.length];
  const EMOJI = [[/phys|পদার্থ/i, '⚛️'], [/chem|রসায়ন/i, '🧪'], [/bio|জীব/i, '🧬'], [/math|গণিত|অংক/i, '➗'], [/english|ইংরেজি/i, '🔤'], [/bangla|bengali|বাংলা/i, '📚'],
    [/ict|comput|তথ্য/i, '💻'], [/histor|ইতিহাস/i, '🏛️'], [/geograph|ভূগোল/i, '🌍'], [/islam|religio|ধর্ম/i, '🕌'], [/econom|অর্থনীতি/i, '📈'], [/account|হিসাব/i, '🧾'],
    [/science|বিজ্ঞান/i, '🔬'], [/social|সমাজ/i, '🤝'], [/agri|কৃষি/i, '🌾'], [/civic|নাগরিক/i, '⚖️'], [/financ|ফিন্যান্স/i, '💰'], [/busi|ব্যবসা/i, '💼']];
  const chevron = dir => `<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="${dir < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const emojiOf = subject => (EMOJI.find(([re]) => re.test(String(subject || ''))) || [0, '🎯'])[1];
  const tile = (d, attrs, extra) => {
    const th = themeOf(d.subject);
    const pct = d.total ? Math.round(100 * d.done / d.total) : 0;
    return `<button type="button" class="sz-card sz-deck szd" ${attrs} style="--a:${th[0]};--b:${th[1]}">
        <span class="szd-icon" aria-hidden="true">${emojiOf(d.subject)}</span>
        <span class="sz-grow"><b>${esc(d.topic)}</b><small>${esc(d.chapter)}</small>${extra || ''}<span class="sz-bar"><i style="width:${pct}%"></i></span></span>
        <span class="sz-count ${d.done === d.total ? 'all' : ''}">${d.done === d.total ? '✓ ' : ''}${d.done}/${d.total}</span>
      </button>`;
  };

  async function loadDecks() {
    const box = deckBox;
    stopTimer();
    deck = null;
    box.innerHTML = spin;
    try {
      const data = await request('card_decks');
      if (box !== deckBox || deck) return;
      if (!data.decks.length) {
        box.innerHTML = '<div class="sz-card sz-center">No flashcards for your class yet.<br>Make the first one in ✍️ Create and earn XP.</div>';
        return;
      }
      const subjects = [...new Set(data.decks.map(d => d.subject))];
      const reading = data.version ? `<p class="sz-verline">Reading <b>${esc(data.version)}</b> where a card has a twin · <button type="button" data-szver>Change</button></p>` : '';
      box.innerHTML = reading + `
        <label class="sz-searchbox"><span aria-hidden="true">🔍</span>
          <input type="search" data-cardsearch placeholder="Search any word to find a topic" aria-label="Search flashcards" autocomplete="off" enterkeyhint="search"></label>
        <div data-cardfound hidden></div>
        <div data-decklist>` + subjects.map(subject => `
        <h3 class="sz-h szd-h">${emojiOf(subject)} ${esc(subject)}</h3>
        ${data.decks.map((d, i) => [d, i]).filter(([d]) => d.subject === subject).map(([d, i]) => tile(d, `data-deck="${i}"`)).join('')}`).join('') + '</div>';
      box.decks = data.decks;
    } catch (err) {
      if (box === deckBox) box.innerHTML = errorCard(err.message, 'data-reload-decks');
    }
  }

  async function openDeck(tags) {
    const box = deckBox;
    box.innerHTML = spin;
    try {
      const data = await request('cards', { subject: tags.subject, chapter: tags.chapter, topic: tags.topic });
      if (box !== deckBox) return;
      if (!data.cards.length) return void loadDecks();
      deck = { tags, cards: data.cards, index: 0, flipped: false };
      showCard();
    } catch (err) {
      if (box === deckBox) box.innerHTML = errorCard(err.message, 'data-reload-decks');
    }
  }

  // ── Pictures on a card ────────────────────────────────────────────────────

  // Up to three on each side, each with a description. A card saved earlier has
  // one picture in front_image / back_image.
  const PICTURES = 3;
  const LAYOUTS = [['horizontal', 'Horizontal'], ['vertical', 'Vertical'], ['random', 'Random']];
  const layoutOf = v => (LAYOUTS.some(([key]) => key === v) ? v : 'vertical');
  const picsOf = (card, side) => (Array.isArray(card?.[`${side}_pics`]) ? card[`${side}_pics`]
    : card?.[`${side}_image`] ? [{ url: card[`${side}_image`] }] : []);

  // A random arrangement mixes the order and the sizes each time it is drawn.
  function shots(pics, layout) {
    const list = pics.filter(p => safeUrl(p.url));
    if (!list.length) return '';
    let mix = '';
    if (layout === 'random' && list.length > 1) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      mix = ` mix${Math.floor(Math.random() * 3)}`;
    }
    return `<span class="sz-shots ${layoutOf(layout)} n${list.length}${mix}">${list.map(p => `<span class="sz-shot"><img src="${esc(safeUrl(p.url))}" alt="${esc(p.note || 'Picture on the card')}">${p.note ? `<em>${esc(p.note)}</em>` : ''}</span>`).join('')}</span>`;
  }

  // Big text for short cards, smaller for long ones.
  const sizeOf = (text, hasPics) => { const n = String(text || '').length; return hasPics ? (n > 60 ? 's' : 'm') : n <= 28 ? 'xl' : n <= 80 ? 'l' : n <= 180 ? 'm' : 's'; };
  const faceHtml = (card, side, kind, hint) => {
    const pics = shots(picsOf(card, side), card[`${side}_layout`]);
    return `<span class="szc-face ${kind}"><em class="szc-pill">${kind === 'szc-front' ? '❓ Question' : '✅ Answer'}</em>
      <span class="szc-body ${sizeOf(card[side], !!pics)}">${card[side] ? `<span>${esc(card[side])}</span>` : ''}${pics}</span>
      <small class="szc-hint">${hint}</small></span>`;
  };

  function showCard(dir) {
    stopTimer();
    const card = deck.cards[deck.index];
    const last = deck.index === deck.cards.length - 1;
    const th = themeOf(deck.tags.subject);
    deck.flipped = false;
    deckBox.innerHTML = `
      <div class="szc" style="--f1:${th[0]};--f2:${th[1]};--b1:${th[2]};--b2:${th[3]}">
        <div class="szc-top">
          <button type="button" class="szc-topics" data-reload-decks>← Topics</button>
          <span class="szc-count"><b>${deck.index + 1}</b> / ${deck.cards.length}</span>
        </div>
        <div class="szc-prog" role="progressbar" aria-label="Cards in this topic" aria-valuemin="1" aria-valuemax="${deck.cards.length}" aria-valuenow="${deck.index + 1}"><i style="width:${Math.round(100 * (deck.index + 1) / deck.cards.length)}%"></i></div>
        <p class="szc-path"><span aria-hidden="true">${emojiOf(deck.tags.subject)}</span> ${esc(deck.tags.subject)} <span class="szc-sep">›</span> ${esc(deck.tags.topic)}</p>
        <div class="szc-stage ${last ? '' : 'more'}">
          <button type="button" class="szc-card" data-flip aria-live="polite" aria-label="Flashcard. Tap to turn it over.">
            ${faceHtml(card, 'front', 'szc-front', '↻ Tap to see the answer')}
            ${faceHtml(card, 'back', 'szc-rear', '↻ Tap to see the question')}
          </button>
        </div>
        <div class="szc-nav">
          <button type="button" class="szc-round" data-step="-1" aria-label="Previous card" ${deck.index === 0 ? 'disabled' : ''}>${chevron(-1)}</button>
          <button type="button" class="szc-flipbtn" data-flip>↻ Flip card</button>
          ${last ? '<button type="button" class="szc-round go fin" data-finish aria-label="Finish this topic">🏁</button>'
            : '<button type="button" class="szc-round go" data-step="1" aria-label="Next card">' + chevron(1) + '</button>'}
        </div>
        <div class="sz-dwell" data-dwell></div>
        <p class="szc-by">${card.mine ? '⭐ Your own card' : `Made by ${esc(card.by)}`} · swipe the card to move on</p>
      </div>`;
    paintFace();
    if (dir) slideIn(deckBox.querySelector('.szc-stage'), dir);
    else {   // a topic was just opened: bring the card and its buttons up to the top of the screen
      const top = deckBox.querySelector('.szc');
      if (top && top.getBoundingClientRect().top > 140) top.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    startDwell();
  }

  // The topic is finished: a little celebration, then study again or pick another topic.
  function finishDeck() {
    stopTimer();
    const th = themeOf(deck.tags.subject);
    const studied = deck.cards.filter(c => c.studied).length;
    deckBox.innerHTML = `
      <div class="szc szc-done" style="--f1:${th[0]};--f2:${th[1]}">
        <div class="szc-burst" aria-hidden="true"><span>🎉</span><span>⭐</span><span>🏆</span><span>✨</span><span>🎊</span></div>
        <h3>Topic complete!</h3>
        <p class="szc-done-topic">${emojiOf(deck.tags.subject)} ${esc(deck.tags.topic)}</p>
        <p>You went through <b>${deck.cards.length}</b> card${deck.cards.length === 1 ? '' : 's'}${studied ? ` · <b>${studied}</b> counted as studied` : ''}.</p>
        <button type="button" class="szc-cta" data-restart>↻ Study again</button>
        <button type="button" class="szc-cta alt" data-reload-decks>More topics</button>
      </div>`;
  }

  // The new card slides in from the side it was swiped from (not when motion is turned off).
  function slideIn(el, dir) {
    if (!el || !el.animate || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    el.animate([{ transform: `translateX(${dir > 0 ? 48 : -48}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: 'ease-out' });
  }

  // Swipe left for the next card, right for the one before.
  let touchFrom = null;
  let swipedAt = 0;
  function onDeckTouch(e) {
    if (!deck || !deckBox.querySelector('[data-flip]')) return;
    if (e.type === 'touchstart') { const t = e.touches[0]; touchFrom = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null; return; }
    if (!touchFrom) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchFrom.x, dy = t.clientY - touchFrom.y;
    touchFrom = null;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;   // a tap or a scroll, not a swipe
    const by = dx < 0 ? 1 : -1;
    const next = deck.index + by;
    if (next < 0 || next >= deck.cards.length) return;
    swipedAt = Date.now();
    deck.index = next;
    showCard(by);
  }

  function paintFace() {
    const el = deckBox.querySelector('.szc-card');
    if (!el) return;
    el.classList.toggle('is-back', !!deck.flipped);
    el.setAttribute('aria-label', deck.flipped ? 'Answer side. Tap to see the question.' : 'Question side. Tap to see the answer.');
    const btn = deckBox.querySelector('.szc-flipbtn');
    if (btn) btn.textContent = deck.flipped ? '↻ Show question' : '↻ Flip card';
  }

  const watching = () => !document.hidden && deckBox && deckBox.isConnected && deckBox.offsetParent !== null;

  function dwellText(html) {
    const el = deckBox && deckBox.querySelector('[data-dwell]');
    if (el) el.innerHTML = html;
  }

  // Counts only while the card is really on screen; leaving starts it again.
  async function startDwell() {
    stopTimer();
    const card = deck && deck.cards[deck.index];
    if (!card || !watching()) return;
    if (card.studied) return dwellText('<span class="done">✓ Studied</span>');
    const mineTurn = turn;
    dwellText('<span class="sz-small">Stay on a new card for 5 seconds to count it</span>');
    try {
      const opened = await request('open_card', { id: card.id });
      if (mineTurn !== turn || !opened.ok) return;
      if (opened.studied) { card.studied = true; return dwellText('<span class="done">✓ Studied</span>'); }
    } catch (_) { return; }
    dwellText('<span class="sz-small">Keep reading…</span><div class="sz-bar sz-timer"><i></i></div>');
    timer = setTimeout(async () => {
      if (mineTurn !== turn) return;
      if (!watching()) return;
      try {
        const done = await request('finish_card', { id: card.id });
        if (done.studied) card.studied = true;
        if (done.gained) window.dispatchEvent(new CustomEvent('ccpc-xp-changed'));
        if (mineTurn !== turn) return;
        if (done.capped) dwellText('<span class="sz-small">You have reached today’s card XP. Come back tomorrow.</span>');
        else if (done.studied) dwellText(`<span class="done">✓ Studied${done.gained ? ` · +${done.gained} XP` : ''}</span>`);
        else dwellText('');
      } catch (_) { dwellText(''); }
    }, DWELL_MS);
  }

  document.addEventListener('visibilitychange', () => {
    if (!deck) return;
    if (document.hidden) stopTimer();
    else startDwell();
  });

  // ── Search: any word, best match first ───────────────────────────────────────

  let searchTimer = null;
  let searchSeq = 0;

  function foundHtml(data) {
    if (!data.decks.length) return `<div class="sz-card sz-center">No topic matches “${esc(data.q)}”.<br><small>Try another word or a shorter part of it.</small></div>`;
    return `<p class="sz-found">${data.decks.length} topic${data.decks.length === 1 ? '' : 's'} · best match first</p>` + data.decks.map((d, i) => tile(d, `data-sdeck="${i}"`,
      `<small>${esc(d.subject)}</small>${d.found.map(f => `<em class="sz-hit">${esc(f)}</em>`).join('')}${d.hits ? `<small class="sz-hits">${d.hits} card${d.hits === 1 ? '' : 's'} with this word</small>` : ''}`)).join('');
  }

  function onDeckInput(e) {
    if (!e.target.matches('[data-cardsearch]')) return;
    const box = deckBox;
    const q = e.target.value.trim();
    clearTimeout(searchTimer);
    const found = box.querySelector('[data-cardfound]');
    const list = box.querySelector('[data-decklist]');
    if (!q) { searchSeq++; found.hidden = true; list.hidden = false; return; }
    searchTimer = setTimeout(async () => {
      const mine = ++searchSeq;
      try {
        const data = await request('card_search', { q });
        if (mine !== searchSeq || box !== deckBox || !box.contains(found)) return;
        box.found = data.decks;
        found.innerHTML = foundHtml(data);
        found.hidden = false; list.hidden = true;
      } catch (err) {
        if (mine === searchSeq && box.contains(found)) { found.innerHTML = `<div class="sz-card sz-center">${esc(err.message)}</div>`; found.hidden = false; list.hidden = true; }
      }
    }, 300);
  }

  function onDeckClick(e) {
    if (Date.now() - swipedAt < 400) return;   // the end of a swipe is not a tap on the card
    const t = e.target.closest('[data-deck], [data-sdeck], [data-flip], [data-step], [data-finish], [data-restart], [data-reload-decks]');
    if (!t) return;
    if (t.dataset.sdeck !== undefined) openDeck(deckBox.found[Number(t.dataset.sdeck)]);
    else if (t.dataset.deck !== undefined) openDeck(deckBox.decks[Number(t.dataset.deck)]);
    else if (t.hasAttribute('data-flip')) { deck.flipped = !deck.flipped; paintFace(); }
    else if (t.hasAttribute('data-finish')) finishDeck();
    else if (t.hasAttribute('data-restart')) { deck.index = 0; showCard(-1); }
    else if (t.dataset.step) { deck.index = Math.min(deck.cards.length - 1, Math.max(0, deck.index + Number(t.dataset.step))); showCard(Math.sign(Number(t.dataset.step))); }
    else loadDecks();
  }

  // ── Creating ──────────────────────────────────────────────────────────────

  const STATE = { pending: 'Waiting', approved: 'Approved', returned: 'Sent back', rejected: 'Not accepted', removed: 'Removed' };
  const isWaiting = r => r.card_status === 'pending' || r.question_status === 'pending';
  const canFix = r => r.card_status === 'returned' || r.question_status === 'returned';

  const kinds = () => `<div class="sz-chips">${[['card', '🃏 Flashcard'], ['material', '📄 PDF or video']]
    .map(([v, label]) => `<button type="button" data-kind="${v}" aria-pressed="${v === sharing}" class="${v === sharing ? 'on' : ''}">${label}</button>`).join('')}</div>`;

  async function loadMine() {
    const box = makeBox;
    const kind = sharing;
    box.innerHTML = spin;
    try {
      const data = await request(kind === 'card' ? 'my_cards' : 'my_materials');
      if (box !== makeBox || kind !== sharing) return;
      mine = data.items;
      maxWaiting = data.max_waiting;
      if (kind === 'card') showMine();
      else showMaterials();
    } catch (err) {
      if (box === makeBox) box.innerHTML = errorCard(err.message, 'data-reload-mine');
    }
  }

  const pictureNote = card => {
    const n = picsOf(card, 'front').length + picsOf(card, 'back').length;
    return n ? ` · 📷 ${n}` : '';
  };

  function showMine(sent) {
    const waiting = mine.filter(isWaiting).length;
    makeBox.innerHTML = `
      ${kinds()}
      ${sent ? '<div class="sz-card sz-ok" role="status">Sent! You get XP when your teacher approves it.</div>' : ''}
      <button type="button" class="sz-btn wide" data-new ${waiting >= maxWaiting ? 'disabled' : ''}>✍️ New flashcard and question</button>
      <p class="sz-small sz-by">${waiting} of ${maxWaiting} waiting for a teacher</p>
      ${mine.map(r => `
        <div class="sz-card sz-sub">
          <p class="sz-small">${esc(r.subject)} › ${esc(r.topic)} · Class ${esc(r.class_name)}${pictureNote(r.card)}</p>
          <b>${esc(r.card.front || 'Picture card')}</b>
          <p class="sz-states">
            <span class="${r.card_status}">Card: ${STATE[r.card_status]}</span>
            <span class="${r.question_status}">Question: ${STATE[r.question_status]}</span>
          </p>
          <p class="sz-small">${esc(r.teacher_name)}${r.note ? ` wrote: “${esc(r.note)}”` : ''}</p>
          ${canFix(r) ? `<button type="button" class="sz-btn" data-fix="${r.id}">Fix and send again</button>` : ''}
        </div>`).join('')}`;
  }

  // ── Study material ────────────────────────────────────────────────────────

  function showMaterials(sent) {
    const waiting = mine.filter(r => r.status === 'pending').length;
    makeBox.innerHTML = `
      ${kinds()}
      ${sent ? '<div class="sz-card sz-ok" role="status">Sent! You get XP when your teacher approves it.</div>' : ''}
      <button type="button" class="sz-btn wide" data-new ${waiting >= maxWaiting ? 'disabled' : ''}>📄 Share a PDF or video</button>
      <p class="sz-small sz-by">${waiting} of ${maxWaiting} waiting for a teacher</p>
      ${mine.map(r => `
        <div class="sz-card sz-sub">
          <p class="sz-small">${esc(r.subject)} › ${esc(r.topic)} · Class ${esc(r.class_name)}</p>
          <b>${r.kind === 'pdf' ? '📄' : '▶️'} ${esc(r.title)}</b>
          <p class="sz-states"><span class="${r.status}">${STATE[r.status]}</span></p>
          <p class="sz-small">${esc(r.teacher_name)}${r.note ? ` wrote: “${esc(r.note)}”` : ''}</p>
        </div>`).join('')}`;
  }

  // The class, topic and teacher questions both forms ask.
  const whereFields = p => `
    <div class="sz-card">
      <label>Class<select name="class_name">${classOptions(p.class_name)}</select></label>
      <label>Subject<select name="subject"><option value="${esc(p.subject)}">${esc(p.subject || 'Choose a subject')}</option></select></label>
      <label>Chapter<input name="chapter" list="sz-chapter" value="${esc(p.chapter)}" maxlength="200" autocomplete="off"></label>
      <label>Topic<input name="topic" list="sz-topic" value="${esc(p.topic)}" maxlength="200" autocomplete="off"></label>
      <datalist id="sz-chapter"></datalist><datalist id="sz-topic"></datalist>
      <label>Teacher who will check it<input name="find" type="search" placeholder="Type a name or subject to search" autocomplete="off"></label>
      <select name="teacher_id" aria-label="Teacher">${teacherOptions('', p.teacher_id)}</select>
    </div>`;

  function wireWhere(f) {
    fillSuggestions(f);
    f.addEventListener('input', e => {
      if (e.target.name === 'find') f.teacher_id.innerHTML = teacherOptions(e.target.value, f.teacher_id.value);
      else if (['subject', 'chapter'].includes(e.target.name)) fillSuggestions(f);
    });
    f.addEventListener('change', e => { if (e.target.name === 'class_name') fillSuggestions(f); });
  }

  function putFile(ticket, file, onProgress) {
    if (window.CCPCStudyDemo) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('PUT', ticket.upload_url);
      x.setRequestHeader('Content-Type', 'application/pdf');
      x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = () => (x.status < 300 ? resolve() : reject(new Error('Upload failed. Please try again.')));
      x.onerror = () => reject(new Error('Upload failed. Check your internet.'));
      x.send(file);
    });
  }

  function showMaterialForm() {
    makeBox.innerHTML = `
      <form class="sz-form" novalidate>
        <button type="button" class="sz-link" data-reload-mine>← My material</button>
        ${whereFields({ class_name: form.my_class })}
        <div class="sz-card">
          <label>Title<input name="title" maxlength="160" autocomplete="off"></label>
          <label>PDF file (up to 20 MB). Save slides as PDF first.<input name="file" type="file" accept="application/pdf,.pdf"></label>
          <label>or a video link (YouTube, Google Drive, Facebook, Vimeo…)<input name="link" type="url" placeholder="https://…" autocomplete="off"></label>
          <p class="sz-small">Only share work you are allowed to share.</p>
        </div>
        <p class="sz-error" role="alert" data-error></p>
        <button type="submit" class="sz-btn wide">Send to teacher</button>
      </form>`;
    const f = makeBox.querySelector('form');
    wireWhere(f);
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const button = f.querySelector('[type="submit"]');
      if (button.disabled) return;
      const error = f.querySelector('[data-error]');
      error.textContent = '';
      const file = f.file.files[0];
      const payload = Object.fromEntries(['class_name', 'subject', 'chapter', 'topic', 'teacher_id', 'title', 'link'].map(n => [n, f.elements[n].value]));
      const missing = ['subject', 'chapter', 'topic'].some(n => !payload[n].trim()) ? 'Choose the class, subject, chapter and topic.'
        : !payload.teacher_id ? 'Choose the teacher who will check it.'
          : !payload.title.trim() ? 'Give it a title.'
            : !file && !payload.link.trim() ? 'Choose a PDF or paste a video link.' : '';
      if (missing) { error.textContent = missing; return; }   // before uploading anything
      button.disabled = true;
      button.textContent = 'Sending…';
      try {
        if (file) {
          const ticket = await request('upload_start', { mime: 'application/pdf', size: file.size });
          await putFile(ticket, file, done => { button.textContent = `Uploading ${Math.round(done * 100)}%`; });
          payload.file_url = ticket.url;
          payload.link = '';
        }
        const data = await request('submit_material', payload);
        mine = [data.item, ...mine];
        if (f.isConnected) { showMaterials(true); makeBox.scrollIntoView({ block: 'start' }); }
      } catch (err) {
        error.textContent = err.message;
        button.disabled = false;
        button.textContent = 'Send to teacher';
      }
    });
  }

  async function openForm(previous) {
    const box = makeBox;
    box.innerHTML = spin;
    try {
      if (!form) form = await request('card_form');
      if (box !== makeBox) return;
      if (sharing === 'material') showMaterialForm();
      else showForm(previous);
    } catch (err) {
      if (box === makeBox) box.innerHTML = errorCard(err.message, 'data-reload-mine');
    }
  }

  const classOptions = selected => {
    const order = ['nursery', 'kg', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
    const rank = c => { const i = order.indexOf(String(c).toLowerCase()); return i < 0 ? order.length : i; };
    const list = [...new Set([...form.classes, form.my_class, selected].filter(Boolean))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    return list.map(c => `<option ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');
  };

  function teacherOptions(term, selected) {
    const needle = term.trim().toLowerCase();
    const list = form.teachers.filter(t => !needle || `${t.name} ${t.about}`.toLowerCase().includes(needle) || t.id === selected);
    return `<option value="">Choose a teacher (${list.length})</option>${list.map(t => `<option value="${esc(t.id)}" ${t.id === selected ? 'selected' : ''}>${esc(t.name)}${t.about ? ` — ${esc(t.about)}` : ''}</option>`).join('')}`;
  }

  // Suggestions for subject, chapter and topic, narrowed by what is chosen above.
  // The subject names of the NCTB textbooks, by class (same list as ccpc-teachers/public/js/qz-common.js: change both).
  const NCTB_BANDS = [
    { classes: ['one', 'two', 'three', 'four', 'five'], subjects: ['Bangla', 'English', 'Mathematics', 'Science', 'Bangladesh and Global Studies', 'Islam and Moral Education', 'Hindu Religion and Moral Education', 'Buddhist Religion and Moral Education', 'Christian Religion and Moral Education', 'Arts and Culture'] },
    { classes: ['six', 'seven', 'eight'], subjects: ['Bangla', 'English', 'Mathematics', 'Science', 'Bangladesh and Global Studies', 'Digital Technology', 'Life and Livelihood', 'Islam and Moral Education', 'Hindu Religion and Moral Education', 'Buddhist Religion and Moral Education', 'Christian Religion and Moral Education', 'Health Protection', 'Arts and Culture'] },
    { classes: ['nine', 'ten'], subjects: ['Bangla', 'English', 'Mathematics', 'ICT', 'Islam and Moral Education', 'Hindu Religion and Moral Education', 'Buddhist Religion and Moral Education', 'Christian Religion and Moral Education', 'Physics', 'Chemistry', 'Biology', 'Higher Mathematics', 'Accounting', 'Finance and Banking', 'Business Entrepreneurship', 'Geography and Environment', 'Economics', 'Bangladesh and Global Studies', 'History of Bangladesh and World Civilization', 'Civics and Citizenship', 'Agricultural Studies', 'Home Science', 'Fine Arts and Crafts', 'Music', 'Quran Majid and Tajweed', 'Hadith', 'Fiqh', 'Arabic 1st Paper', 'Arabic 2nd Paper'] },
    { classes: ['eleven', 'twelve'], subjects: ['Bangla', 'English', 'ICT', 'Higher Mathematics', 'Physics', 'Chemistry', 'Biology', 'Statistics', 'Business Organisation and Management', 'Accounting', 'Economics', 'Logic', 'Civics', 'Geography', 'Psychology'] },
  ];
  const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  function nctbSubjects(className) {
    const words = String(className || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(w => NUMBER_WORDS[Number(w)] || w);
    const bands = NCTB_BANDS.filter(b => words.some(w => b.classes.includes(w)));
    return [...new Set((bands.length ? bands : NCTB_BANDS).flatMap(b => b.subjects))];
  }

  // The subject is chosen from the school's list: the class's own subjects first.
  function fillSubjects(f) {
    const now = f.subject.value, all = form.subjects || [], forClass = nctbSubjects(f.class_name.value).filter(n => !all.length || all.includes(n));
    const rest = all.filter(n => !forClass.includes(n)), opt = n => `<option value="${esc(n)}" ${n === now ? 'selected' : ''}>${esc(n)}</option>`;
    f.subject.innerHTML = `<option value="">Choose a subject</option>${now && !forClass.includes(now) && !rest.includes(now) ? opt(now) : ''}<optgroup label="Class ${esc(f.class_name.value)}">${forClass.map(opt).join('')}</optgroup>${rest.length ? `<optgroup label="All other subjects">${rest.map(opt).join('')}</optgroup>` : ''}`;
  }

  function fillSuggestions(f) {
    fillSubjects(f);
    const chosen = [f.class_name.value, f.subject.value.trim().toLowerCase(), f.chapter.value.trim().toLowerCase()];
    ['subject', 'chapter', 'topic'].forEach((name, i) => {
      if (name === 'subject') return;
      const values = form.tags
        .filter(tag => tag.slice(0, i + 1).every((v, k) => (k === 0 ? v === chosen[0] : !chosen[k] || String(v).toLowerCase() === chosen[k])))
        .map(tag => tag[i + 1]);
      makeBox.querySelector(`#sz-${name}`).innerHTML = [...new Map(values.map(v => [String(v).trim().toLowerCase(), v])).values()].map(v => `<option value="${esc(v)}"></option>`).join('');
    });
  }

  const picRow = p => `
    <div class="sz-pic" data-value="${esc(p.url)}">
      <img src="${esc(safeUrl(p.url))}" alt="">
      <div>
        <input data-note maxlength="200" value="${esc(p.note || '')}" placeholder="Describe this picture" aria-label="Description of this picture">
        <button type="button" class="sz-link" data-drop>Remove</button>
      </div>
    </div>`;

  const picField = (card, side) => `
    <div class="sz-pics" data-pics="${side}">
      <div data-list>${picsOf(card, side).map(picRow).join('')}</div>
      <label class="sz-link" data-add>📷 Add a picture <span data-count></span><input type="file" accept="image/*" multiple hidden></label>
      <div data-arrange>
        <p class="sz-small">Arrangement of the pictures</p>
        <div class="sz-seg" role="radiogroup" aria-label="Arrangement of the pictures">${LAYOUTS.map(([key, word]) => `
          <label><input type="radio" name="${side}_layout" value="${key}" ${layoutOf(card[`${side}_layout`]) === key ? 'checked' : ''}><span>${word}</span></label>`).join('')}
        </div>
        <div class="sz-preview" data-preview></div>
      </div>
    </div>`;

  const readPics = wrap => [...wrap.querySelectorAll('.sz-pic')]
    .map(row => ({ url: row.dataset.value, note: row.querySelector('[data-note]').value.trim() }));
  const readLayout = wrap => wrap.querySelector('input[type="radio"]:checked')?.value || 'vertical';

  function paintPics(wrap) {
    const pics = readPics(wrap);
    wrap.querySelector('[data-add]').hidden = pics.length >= PICTURES;
    wrap.querySelector('[data-count]').textContent = `(${pics.length} of ${PICTURES})`;
    wrap.querySelector('[data-arrange]').hidden = pics.length < 2;
    wrap.querySelector('[data-preview]').innerHTML = pics.length < 2 ? '' : shots(pics, readLayout(wrap));
  }

  async function addPictures(input, error) {
    const wrap = input.closest('[data-pics]');
    const files = [...input.files];
    input.value = '';
    const full = () => wrap.querySelectorAll('.sz-pic').length >= PICTURES;
    error.textContent = '';
    for (const file of files) {
      try {
        const data = full() ? null : await shrink(file);
        if (!data || full()) { error.textContent = `Only ${PICTURES} pictures fit on each side.`; break; }
        wrap.querySelector('[data-list]').insertAdjacentHTML('beforeend', picRow({ url: data }));
      } catch (err) { error.textContent = err.message; }
      paintPics(wrap);
    }
  }

  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('That file is not a picture.'));
        i.src = url;
      });
      for (const [side, quality] of [[1000, .82], [900, .7], [700, .65], [520, .6]]) {
        const scale = Math.min(1, side / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL('image/jpeg', quality);
        if (data.length * 0.75 < MAX_PICTURE) return data;
      }
      throw new Error('That picture is too big. Try a smaller one.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function showForm(previous) {
    const p = previous || { class_name: form.my_class, card: {}, question: { options: [], correct: [] } };
    const lockCard = previous && previous.card_status !== 'returned';
    const lockQuestion = previous && previous.question_status !== 'returned';
    const choice = i => p.question.options[i] || { id: 'abcd'[i], text: '' };
    makeBox.innerHTML = `
      <form class="sz-form" novalidate>
        <button type="button" class="sz-link" data-reload-mine>← My flashcards</button>
        ${previous && previous.note ? `<div class="sz-card sz-note"><b>${esc(previous.teacher_name)} asks:</b> ${esc(previous.note)}</div>` : ''}
        ${whereFields(p)}
        ${lockCard ? '' : `
        <div class="sz-card">
          <b>🃏 Flashcard</b>
          <label>Front (a word, idea or short question)<textarea name="front" rows="2" maxlength="600">${esc(p.card.front)}</textarea></label>
          ${picField(p.card, 'front')}
          <label>Back (the answer or explanation)<textarea name="back" rows="3" maxlength="1500">${esc(p.card.back)}</textarea></label>
          ${picField(p.card, 'back')}
        </div>`}
        ${lockQuestion ? '' : `
        <div class="sz-card">
          <b>❓ One question about this card</b>
          <label>Question<textarea name="text" rows="2" maxlength="2000">${esc(p.question.text)}</textarea></label>
          <p class="sz-small">Write the choices and tick the correct one.</p>
          ${[0, 1, 2, 3].map(i => `
            <div class="sz-choice">
              <input type="radio" name="correct" value="${'abcd'[i]}" aria-label="Choice ${i + 1} is correct" ${p.question.correct.includes(choice(i).id) && choice(i).text ? 'checked' : ''}>
              <input name="option${i}" value="${esc(choice(i).text)}" maxlength="500" placeholder="Choice ${i + 1}${i > 1 ? ' (optional)' : ''}">
            </div>`).join('')}
          <label>Why is it correct? (optional)<textarea name="explanation" rows="2" maxlength="1000">${esc(p.question.explanation)}</textarea></label>
        </div>`}
        <p class="sz-error" role="alert" data-error></p>
        <button type="submit" class="sz-btn wide">Send to teacher</button>
      </form>`;
    const f = makeBox.querySelector('form');
    wireWhere(f);
    f.querySelectorAll('[data-pics]').forEach(paintPics);
    f.addEventListener('change', e => {
      const wrap = e.target.closest('[data-pics]');
      if (!wrap) return;
      if (e.target.type === 'file') addPictures(e.target, f.querySelector('[data-error]'));
      else paintPics(wrap);
    });
    f.addEventListener('submit', e => { e.preventDefault(); send(f, previous); });
  }

  async function send(f, previous) {
    const button = f.querySelector('[type="submit"]');
    if (button.disabled) return;
    const value = name => (f.elements[name] ? f.elements[name].value : '');
    const side = name => f.querySelector(`[data-pics="${name}"]`);
    const card = { front: value('front'), back: value('back') };
    ['front', 'back'].forEach(name => {
      card[`${name}_pics`] = side(name) ? readPics(side(name)) : [];
      card[`${name}_layout`] = side(name) ? readLayout(side(name)) : 'vertical';
    });
    const correct = f.querySelector('input[name="correct"]:checked');
    const payload = {
      id: previous ? previous.id : undefined,
      class_name: value('class_name'), subject: value('subject'), chapter: value('chapter'), topic: value('topic'),
      teacher_id: value('teacher_id'),
      card,
      question: {
        text: value('text'), explanation: value('explanation'), correct: correct ? correct.value : '',
        options: [0, 1, 2, 3].map(i => ({ text: value(`option${i}`) })),
      },
    };
    const error = f.querySelector('[data-error]');
    error.textContent = '';
    button.disabled = true;
    button.textContent = 'Sending…';
    try {
      const data = await request('submit_card', payload);
      mine = [data.item, ...mine.filter(r => r.id !== data.item.id)];
      if (f.isConnected) { showMine(true); makeBox.scrollIntoView({ block: 'start' }); }
    } catch (err) {
      error.textContent = err.message;
      button.disabled = false;
      button.textContent = 'Send to teacher';
    }
  }

  function onMakeClick(e) {
    const t = e.target.closest('[data-new], [data-fix], [data-drop], [data-reload-mine], [data-kind]');
    if (!t) return;
    if (t.dataset.kind) { sharing = t.dataset.kind; loadMine(); }
    else if (t.hasAttribute('data-new')) openForm();
    else if (t.dataset.fix) openForm(mine.find(r => r.id === Number(t.dataset.fix)));
    else if (t.hasAttribute('data-drop')) {
      const wrap = t.closest('[data-pics]');
      t.closest('.sz-pic').remove();
      paintPics(wrap);
    }
    else loadMine();
  }

  // ── Wiring ────────────────────────────────────────────────────────────────

  window.CCPCCards = {
    study(box, api) {
      request = api;
      if (deckBox !== box) { deckBox = box; box.addEventListener('click', onDeckClick); box.addEventListener('input', onDeckInput); box.addEventListener('touchstart', onDeckTouch, { passive: true }); box.addEventListener('touchend', onDeckTouch, { passive: true }); }
      if (deck && box.querySelector('[data-flip]')) startDwell();
      else loadDecks();
    },
    create(box, api) {
      request = api;
      if (makeBox !== box) { makeBox = box; box.addEventListener('click', onMakeClick); }
      if (!box.querySelector('form')) loadMine();   // a half-written card is kept
    },
    pause: stopTimer,
    reset() {
      stopTimer();
      deckBox = makeBox = deck = form = null;
      mine = [];
      sharing = 'card';
    },
  };
})();
