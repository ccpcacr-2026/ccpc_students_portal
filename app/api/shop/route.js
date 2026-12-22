// Rewards Shop, student side: spend Gyanix on rewards the school sets up. Like /api/quiz, /api/study and
// /api/challenge, every action needs the signed pass issued at login and the student is read from it,
// never from the request body. The purchase itself is one database function (student.shop_redeem) that
// locks the student, so a double tap cannot spend the same Gyanix twice. Rules the two apps share:
// lib/shop-core.mjs. Tables and functions: migration_rewards.sql in ccpc-teachers.
import { NextResponse } from 'next/server';
import { verifyStudyToken } from '../../../lib/quiz-token.mjs';

// Preview (a teacher or the Principal looking at a student's shop) is read only.
const PREVIEW_READ = new Set(['shop', 'balance']);
import * as S from '../../../lib/shop-core.mjs';
import { starSet, STAR_COLUMNS } from '../../../lib/xp-core.mjs';

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const enc = encodeURIComponent;

class Refusal extends Error {
  constructor(message, status = 400, code) { super(message); this.status = status; this.code = code; }
}

async function sb(path, { method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json',
      'Accept-Profile': 'student', 'Content-Profile': 'student',
      ...(method === 'GET' ? {} : { Prefer: prefer || 'return=representation' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
    err.dbStatus = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : [];
}

async function rpc(name, body) {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, {
    method: 'POST', cache: 'no-store',
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json', 'Accept-Profile': 'student', 'Content-Profile': 'student' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const posInt = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

async function loadMe(id) {
  const [row] = await sb(`students_data?student_id=eq.${enc(id)}&select=student_id,student_name,class,section,roll&limit=1`);
  if (!row) throw new Refusal('Please sign in again.', 401, 'reauth');
  return row;
}

const money = r => ({ earned: Number(r?.earned) || 0, stars: Number(r?.stars) || 0, spent: Number(r?.spent) || 0, balance: Number(r?.balance) || 0 });

const orderView = o => ({
  id: o.id, item_id: o.item_id, title: o.item_title, icon: o.item_icon, kind: o.item_kind, effect: o.effect || {}, price: o.price,
  status: o.status, status_label: S.STATUS_LABEL[o.status] || o.status,
  code: o.status === 'pending' ? o.code : '', note: o.status === 'pending' ? '' : (o.staff_note || ''),
  created_at: o.created_at, decided_at: o.decided_at,
});

// Pays the Gyanix for badge stars the student holds and has not been paid for yet, and returns the
// balance. Each star is paid once (the database keeps one grant per student per star). If the badge
// data cannot be read, the balance is still returned, just without the new grants.
async function syncStars(studentId) {
  try {
    const [goals, stats, extra] = await Promise.all([
      sb(`badge_goals?audience=eq.student&select=track,title,${STAR_COLUMNS}`),
      rpc('badge_stats', { p_student: studentId }),
      rpc('badge_extra', { p_audience: 'student', p_user: studentId }),
    ]);
    const tracks = [
      ...goals.map(g => ({ key: g.track, title: g.title, value: Math.floor(Number(stats && stats[g.track]) || 0), ...starSet(g) })),
      ...((extra && extra.tracks) || []),
    ];
    const refs = S.starRefs(tracks);
    if (refs.length) return await rpc('gyanix_sync', { p_student: studentId, p_stars: refs });
  } catch (e) {
    console.error('shop stars', e.message);
  }
  return null;
}

// What each of the five stars pays, from the shop settings.
async function starRates() {
  try {
    const [s] = await sb('reward_settings?select=star_gyanix&limit=1');
    return S.cleanStarGyanix(s && s.star_gyanix);
  } catch { return S.STAR_GYANIX_DEFAULT; }
}

// Everything the Shop screen shows, for this student only.
async function shopData(me) {
  await syncStars(me.student_id);
  const [settings, items, orders, equipped, gyanix, rates] = await Promise.all([
    sb('reward_settings?select=shop_open,xp_per_gyanix&limit=1'),
    sb('reward_items?active=eq.true&select=*&order=sort.asc,id.asc&limit=200'),
    sb(`reward_orders?student_id=eq.${enc(me.student_id)}&select=*&order=id.desc&limit=300`),
    sb(`reward_equipped?student_id=eq.${enc(me.student_id)}&select=title,frame`),
    rpc('gyanix', { p_student: me.student_id }),
    starRates(),
  ]);
  const open = settings[0] ? settings[0].shop_open !== false : true;
  const money_ = money(gyanix);
  const now = Date.now();
  const live = orders.filter(o => o.status === 'pending' || o.status === 'fulfilled');
  const shown = items
    .map(it => {
      const taken = live.filter(o => o.item_id === it.id && Date.parse(o.created_at) >= S.periodStart(it.per_period, now)).length;
      return { it, ...S.itemState(it, { now, myClass: me.class || '', taken, balance: money_.balance, open }) };
    })
    // a reward for another class, or one that has ended, is not shown at all
    .filter(x => x.state !== 'class' && x.state !== 'ended')
    .map(({ it, state, message }) => ({
      id: it.id, title: it.title, description: it.description, icon: it.icon, kind: it.kind, effect: it.effect || {},
      price: it.price, needs_approval: it.needs_approval, per_student: it.per_student, per_period: it.per_period,
      left: it.stock !== null && it.stock !== undefined && it.stock <= 20 ? Number(it.stock) : null,
      closes_at: it.closes_at, state, message,
    }));
  const eq = equipped[0] || {};
  const owned = orders.filter(o => o.status === 'fulfilled' && o.item_kind === 'digital').map(o => ({
    order_id: o.id, title: o.item_title, icon: o.item_icon, effect: o.effect || {},
    on: (o.effect && o.effect.title && o.effect.title === eq.title) || (o.effect && o.effect.frame && o.effect.frame === eq.frame) || false,
  }));
  return {
    open, currency: S.CURRENCY, me_name: me.student_name, ...money_, star_gyanix: rates, xp_per: S.cleanXpPer(settings[0] && settings[0].xp_per_gyanix), stars: Number(gyanix && gyanix.stars) || 0, items: shown, orders: orders.slice(0, 50).map(orderView), owned,
    equipped: { title: eq.title || null, frame: eq.frame || null },
  };
}

const actions = {
  async shop(studentId) {
    return shopData(await loadMe(studentId));
  },

  // Just the balance, for the XP panel.
  async balance(studentId) {
    await syncStars(studentId);
    return { currency: S.CURRENCY, ...money(await rpc('gyanix', { p_student: studentId })) };
  },

  async redeem(studentId, payload) {
    const item = posInt(payload.item_id);
    if (!item) throw new Refusal('Choose a reward.');
    await syncStars(studentId);   // stars just won count towards the price
    const res = await rpc('shop_redeem', { p_student: studentId, p_item: item });
    if (!res || !res.ok) throw new Refusal((res && res.message) || 'Could not buy this reward.', 400, res && res.code);
    return { order_id: res.order_id, status: res.status, code: res.code, balance: Number(res.balance) || 0 };
  },

  // A student can take back an order that is still waiting; the Gyanix come back.
  async cancel(studentId, payload) {
    const order = posInt(payload.order_id);
    if (!order) throw new Refusal('Choose an order.');
    const res = await rpc('shop_settle', { p_order: order, p_to: 'cancelled', p_by: studentId, p_by_name: '', p_note: 'Cancelled by the student', p_student: studentId });
    if (!res || !res.ok) throw new Refusal((res && res.message) || 'Could not cancel.');
    return { status: res.status };
  },

  // Switch a title or frame the student owns on, or off (order_id missing).
  async equip(studentId, payload) {
    const slot = payload.slot === 'title' || payload.slot === 'frame' ? payload.slot : null;
    if (!slot) throw new Refusal('Choose title or frame.');
    let value = null;
    if (payload.order_id) {
      const id = posInt(payload.order_id);
      const [o] = id ? await sb(`reward_orders?id=eq.${id}&student_id=eq.${enc(studentId)}&status=eq.fulfilled&item_kind=eq.digital&select=effect`) : [];
      value = o && o.effect ? o.effect[slot] : null;
      if (!value) throw new Refusal('You do not have that reward.');
    }
    await sb('reward_equipped?on_conflict=student_id', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { student_id: studentId, [slot]: value, updated_at: new Date().toISOString() },
    });
    return { equipped: slot, value };
  },
};

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ result: 'error', message: 'Bad request.' }, { status: 400 }); }
  const { action, token, payload = {} } = body || {};
  if (!Object.prototype.hasOwnProperty.call(actions, action)) return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
  try {
    const pass = verifyStudyToken(token);
    if (!pass) return NextResponse.json({ result: 'error', message: 'Please sign in again.', code: 'reauth' }, { status: 401 });
    if (pass.preview && !PREVIEW_READ.has(action)) return NextResponse.json({ result: 'error', message: 'Preview only: nothing is saved.' }, { status: 400 });
    return NextResponse.json({ result: 'success', ...(await actions[action](pass.id, payload || {})) });
  } catch (e) {
    if (e instanceof Refusal) return NextResponse.json({ result: 'error', message: e.message, code: e.code }, { status: e.status });
    console.error('shop', action, e);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
