// Rewards Shop: spend Gyanix on rewards the school sets up (Study Zone > Shop).
// The server is app/api/shop/route.js. XP stays the lifetime score; Gyanix is the spendable balance.
(function () {
  'use strict';

  const MARK = '💠';
  const FRAMES = { gold: '#f59e0b', emerald: '#10b981', royal: '#6366f1', flame: '#ef4444', ice: '#38bdf8', rose: '#ec4899' };
  const KINDS = [
    ['digital', '✨ Digital extras', 'Shown at once on your name and picture.'],
    ['privilege', '🎓 Class privileges', 'Your school gives these to you.'],
    ['item', '🎁 Real items', 'Collect these from the school with your code.'],
  ];

  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => Math.round(Number(n) || 0).toLocaleString('en-US');
  const day = v => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');

  let pane = null;
  let data = null;
  let sheet = null;
  let busy = false;
  let seq = 0;

  async function request(action, payload = {}) {
    const send = () => fetch('/api/shop', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, token: window._quizToken || '', payload }),
      xpQuiet: action === 'shop' || action === 'balance',
    });
    let res;
    try {
      res = await send();
      if (res.status === 401 && window.quizReauth && await window.quizReauth()) res = await send();
    } catch (_) { throw new Error('No connection. Check your internet.'); }
    const json = await res.json().catch(() => null);
    if (!json || json.result !== 'success') throw new Error((json && json.message) || 'Something went wrong. Please try again.');
    return json;
  }

  const toast = message => {
    const el = document.createElement('div');
    el.className = 'cq-toast';
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  };

  // What a title or frame looks like, so a student sees it before and after buying.
  function preview(effect, name) {
    if (effect && effect.frame && FRAMES[effect.frame]) {
      return `<span class="sh-av" style="--ring:${FRAMES[effect.frame]}" aria-hidden="true">${esc(String(name || 'A').charAt(0))}</span>`;
    }
    if (effect && effect.title) return `<span class="sh-title-tag">${esc(effect.title)}</span>`;
    return '';
  }

  const price = n => `<span class="sh-price">${MARK} ${num(n)}</span>`;

  // ── The tab ───────────────────────────────────────────────────────────────

  function itemCard(it) {
    const can = it.state === 'ok';
    const meta = [];
    if (it.needs_approval) meta.push('The school checks it first');
    if (it.left) meta.push(`${it.left} left`);
    if (it.per_student) meta.push(it.per_period === 'forever' ? `${it.per_student} per student` : `${it.per_student} a ${it.per_period} for each student`);
    if (it.closes_at) meta.push(`until ${day(it.closes_at)}`);
    return `<article class="sh-card ${can ? '' : 'off'}">
      <div class="sh-card-top"><span class="sh-icon" aria-hidden="true">${esc(it.icon)}</span><div class="sh-grow"><b>${esc(it.title)}</b>${price(it.price)}</div></div>
      ${it.description ? `<p class="sh-desc">${esc(it.description)}</p>` : ''}
      ${preview(it.effect, data && data.me_name) ? `<div class="sh-prev">${preview(it.effect, data && data.me_name)}</div>` : ''}
      ${meta.filter(Boolean).length ? `<p class="sh-meta">${meta.filter(Boolean).map(esc).join(' · ')}</p>` : ''}
      ${can ? `<button type="button" class="sh-btn" data-get="${it.id}">Get it</button>`
    : `<button type="button" class="sh-btn" disabled>${esc(it.message || 'Not available')}</button>`}
    </article>`;
  }

  function orderCard(o) {
    const waiting = o.status === 'pending';
    return `<article class="sh-order ${o.status}">
      <div class="sh-card-top"><span class="sh-icon" aria-hidden="true">${esc(o.icon)}</span><div class="sh-grow"><b>${esc(o.title)}</b>
        <small>${price(o.price)} · ${esc(day(o.created_at))}</small></div><span class="sh-chip ${o.status}">${esc(o.status_label)}</span></div>
      ${waiting ? `<div class="sh-code"><span>Your code</span><b>${esc(o.code)}</b><small>Show this to the school to get your reward.</small></div>
        <button type="button" class="sh-btn plain" data-cancel="${o.id}">Cancel and get my Gyanix back</button>` : ''}
      ${!waiting && o.note ? `<p class="sh-meta">${esc(o.note)}</p>` : ''}
    </article>`;
  }

  function ownedRow(x) {
    const slot = x.effect.frame ? 'frame' : 'title';
    return `<li class="sh-own"><span class="sh-icon" aria-hidden="true">${esc(x.icon)}</span>
      <span class="sh-grow"><b>${esc(x.title)}</b>${preview(x.effect, data.me_name)}</span>
      <button type="button" class="sh-btn small ${x.on ? 'on' : ''}" data-equip="${x.order_id}" data-slot="${slot}" data-on="${x.on ? 1 : 0}">${x.on ? 'On' : 'Switch on'}</button></li>`;
  }

  function render() {
    if (!pane || !data) return;
    const waiting = data.orders.filter(o => o.status === 'pending');
    const past = data.orders.filter(o => o.status !== 'pending');
    const sections = KINDS.map(([kind, title, hint]) => {
      const list = data.items.filter(i => i.kind === kind);
      return list.length ? `<h3 class="sh-h">${title}</h3><p class="sh-soft">${hint}</p><div class="sh-grid">${list.map(itemCard).join('')}</div>` : '';
    }).join('');
    pane.innerHTML = `<div class="sh">
      <section class="sh-wallet">
        <div><span class="sh-label">Your ${esc(data.currency)}</span><b class="sh-balance">${MARK} ${num(data.balance)}</b></div>
        <p>${data.xp_per ? `Every ${num(data.xp_per)} XP you earn gives 1 ${esc(data.currency)}: ` : `You earn ${esc(data.currency)} with your XP: `}${num(data.earned)} earned${data.stars ? ` · ${num(data.stars)} from badge stars` : ''} · ${num(data.spent)} spent. Spending never lowers your level.</p>
        ${Array.isArray(data.star_gyanix) && data.star_gyanix.some(n => n > 0) ? `<p class="sh-stars">Win a badge star, get ${esc(data.currency)}: ${data.star_gyanix.map((n, i) => `<span>${'★'.repeat(i + 1)} +${num(n)}</span>`).join('')}</p>` : ''}
      </section>
      ${data.open ? '' : '<p class="sh-banner">The shop is closed for now. Come back soon.</p>'}
      ${waiting.length ? `<h3 class="sh-h">⏳ Waiting for the school</h3><div class="sh-list">${waiting.map(orderCard).join('')}</div>` : ''}
      ${sections || '<div class="sh-empty"><b>🛍️ No rewards yet</b><span>When your school adds rewards, they appear here.</span></div>'}
      ${data.owned.length ? `<h3 class="sh-h">🎒 My extras</h3><ul class="sh-owns">${data.owned.map(ownedRow).join('')}</ul>` : ''}
      ${past.length ? `<details class="sh-history"><summary>History (${past.length})</summary><div class="sh-list">${past.map(orderCard).join('')}</div></details>` : ''}
    </div>`;
  }

  async function load(quiet) {
    if (!pane) return;
    const owner = pane, mine = ++seq;
    if (!quiet && !data) pane.innerHTML = '<div class="sh"><div class="sh-empty"><span class="cq-spin"></span></div></div>';
    try {
      const res = await request('shop');
      if (owner !== pane || mine !== seq) return;
      data = res;
      render();
    } catch (err) {
      if (owner !== pane || mine !== seq) return;
      if (quiet && data) return;
      pane.innerHTML = `<div class="sh"><div class="sh-empty"><b>${esc(err.message)}</b><button type="button" class="sh-btn" data-retry>Try again</button></div></div>`;
    }
  }

  function mount(el) {
    if (pane !== el) {
      pane = el;
      data = null;
      el.addEventListener('click', onPaneClick);
    }
    load();
  }

  function onPaneClick(e) {
    const t = e.target.closest('[data-get], [data-cancel], [data-equip], [data-retry]');
    if (!t) return;
    if (t.dataset.get) confirmBuy(Number(t.dataset.get));
    else if (t.dataset.cancel) cancelOrder(Number(t.dataset.cancel), t);
    else if (t.dataset.equip) equip(t);
    else load();
  }

  // ── Buying ────────────────────────────────────────────────────────────────

  function openSheet(html) {
    closeSheet();
    sheet = document.createElement('div');
    sheet.className = 'sh-back';
    sheet.innerHTML = `<div class="sh-sheet" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(sheet);
    history.pushState({ shSheet: true }, '');
    sheet.addEventListener('click', e => {
      if (e.target === sheet || e.target.closest('[data-close]')) closeSheet();
      else if (e.target.closest('[data-buy]')) buy(Number(e.target.closest('[data-buy]').dataset.buy));
    });
    const first = sheet.querySelector('button');
    if (first) first.focus();
  }
  function closeSheet() {
    if (!sheet) return;
    sheet.remove();
    sheet = null;
  }
  // Back closes the sheet first, before the portal's own Back handler.
  window.addEventListener('popstate', e => {
    if (!sheet) return;
    e.stopImmediatePropagation();
    closeSheet();
  }, true);

  function confirmBuy(id) {
    const it = data && data.items.find(i => i.id === id);
    if (!it || it.state !== 'ok') return;
    openSheet(`<span class="sh-icon big" aria-hidden="true">${esc(it.icon)}</span>
      <h3>Get “${esc(it.title)}”?</h3>
      ${preview(it.effect, data.me_name) ? `<div class="sh-prev">${preview(it.effect, data.me_name)}</div>` : ''}
      <p class="sh-soft">It costs ${price(it.price)}. You will have ${MARK} ${num(data.balance - it.price)} left.${it.needs_approval ? ' The school checks it first. You can cancel while it waits.' : ''}</p>
      <div class="sh-row"><button type="button" class="sh-btn plain" data-close>Not now</button><button type="button" class="sh-btn" data-buy="${it.id}">Get it for ${MARK} ${num(it.price)}</button></div>`);
  }

  async function buy(id) {
    if (busy) return;
    busy = true;
    const btn = sheet && sheet.querySelector('[data-buy]');
    if (btn) { btn.disabled = true; btn.textContent = 'Please wait…'; }
    try {
      const res = await request('redeem', { item_id: id });
      closeSheet();
      await load(true);
      if (res.status === 'pending') {
        openSheet(`<span class="sh-icon big" aria-hidden="true">⏳</span><h3>Sent to the school</h3>
          <div class="sh-code"><span>Your code</span><b>${esc(res.code)}</b><small>Show this to the school to get your reward.</small></div>
          <button type="button" class="sh-btn" data-close>Done</button>`);
      } else {
        if (window.CCPCQuiz && window.CCPCQuiz.confetti) window.CCPCQuiz.confetti(60);
        toast('It is yours! 🎉');
      }
      if (window.CCPCXpCounter) window.CCPCXpCounter.soon();
    } catch (err) {
      closeSheet();
      toast(err.message);
      load(true);
    }
    busy = false;
  }

  async function cancelOrder(id, button) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    try {
      await request('cancel', { order_id: id });
      toast('Cancelled. Your Gyanix are back.');
    } catch (err) { toast(err.message); }
    busy = false;
    load(true);
  }

  async function equip(button) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    try {
      await request('equip', { slot: button.dataset.slot, order_id: button.dataset.on === '1' ? null : Number(button.dataset.equip) });
    } catch (err) { toast(err.message); }
    busy = false;
    load(true);
  }

  function reset() {
    closeSheet();
    pane = null;
    data = null;
    seq++;
  }

  window.CCPCShop = { mount, reset, request };
})();
