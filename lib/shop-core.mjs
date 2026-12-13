// Rewards Shop rules both apps share. Gyanix is what students spend; XP stays the lifetime score.
// The database (student.shop_redeem in migration_rewards.sql) makes the final decision on every
// purchase; the checks here only tell a student early why a reward cannot be bought.
// Keep this file identical in ccpc-teachers and ccpc-students.

export const CURRENCY = 'Gyanix';
export const KINDS = ['digital', 'privilege', 'item'];
export const PERIODS = ['forever', 'month', 'week'];
export const KIND_LABEL = { digital: 'Digital extra', privilege: 'Class privilege', item: 'Real item' };
export const TITLE_MAX = 24;

// Avatar frames a digital reward can give, with the colour each one draws.
export const FRAMES = { gold: '#f59e0b', emerald: '#10b981', royal: '#6366f1', flame: '#ef4444', ice: '#38bdf8', rose: '#ec4899' };
export const FRAME_LABEL = { gold: 'Gold', emerald: 'Emerald', royal: 'Royal blue', flame: 'Flame', ice: 'Ice', rose: 'Rose' };

const clean = (v, n) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, n);

// The effect a digital reward has: a title under the name or a coloured frame. Others have none.
export function cleanEffect(kind, effect) {
  if (kind !== 'digital') return { effect: {} };
  const title = clean(effect && effect.title, TITLE_MAX);
  const frame = clean(effect && effect.frame, 20);
  if (title && frame) return { error: 'A digital reward gives a title or a frame, not both.' };
  if (title) return { effect: { title } };
  if (frame) return Object.prototype.hasOwnProperty.call(FRAMES, frame) ? { effect: { frame } } : { error: 'Choose one of the listed frames.' };
  return { error: 'Choose a title or a frame for this digital reward.' };
}

// The start of this week or month in Bangladesh time (UTC+6, no summer time), as a time stamp in ms.
const DHAKA = 6 * 3600 * 1000;
export function periodStart(period, now = Date.now()) {
  if (period === 'forever' || !PERIODS.includes(period)) return -Infinity;
  const local = new Date(now + DHAKA);
  if (period === 'month') return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - DHAKA;
  const dayStart = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  return dayStart - sinceMonday * 86400000 - DHAKA;
}

const toMs = v => (v ? Date.parse(v) : null);

// Can this student buy this reward now? `taken` is how many of it they already hold in the item's
// period (pending or given). Returns { state, message } where state is 'ok' or why not.
export function itemState(item, { now = Date.now(), myClass = '', taken = 0, balance = 0, open = true } = {}) {
  if (!open) return { state: 'closed', message: 'The shop is closed for now.' };
  const from = toMs(item.opens_at);
  const to = toMs(item.closes_at);
  if (from !== null && from > now) return { state: 'soon', message: 'Not open yet.' };
  if (to !== null && to <= now) return { state: 'ended', message: 'This reward has ended.' };
  const classes = Array.isArray(item.classes) ? item.classes : [];
  if (classes.length && !classes.includes(myClass)) return { state: 'class', message: 'Not for your class.' };
  if (item.stock !== null && item.stock !== undefined && Number(item.stock) <= 0) return { state: 'sold_out', message: 'Sold out.' };
  if (item.per_student && taken >= item.per_student) {
    return { state: 'limit', message: item.per_period === 'forever' ? 'You already have this.' : `Limit reached this ${item.per_period}.` };
  }
  if (balance < item.price) return { state: 'poor', message: `Need ${item.price - balance} more ${CURRENCY}.` };
  return { state: 'ok', message: '' };
}

export const STATUS_LABEL = { pending: 'Waiting for the school', fulfilled: 'Given', rejected: 'Not approved', cancelled: 'Cancelled' };

// ── Gyanix for badge stars ───────────────────────────────────────────────────
export const STAR_GYANIX_DEFAULT = [10, 20, 30, 50, 100];

// Amounts for stars 1..5 from the shop settings; anything odd becomes the default for that star.
export function cleanStarGyanix(v) {
  const list = Array.isArray(v) ? v : [];
  return STAR_GYANIX_DEFAULT.map((d, i) => {
    const n = Number(list[i]);
    return Number.isInteger(n) && n >= 0 && n <= 100000 ? n : d;
  });
}

// The stars a person holds now, as the database wants them: one entry per star, e.g. ref 'star:quizzes:2'.
// A star pays once, ever, because the ref is unique per student.
export function starRefs(tracks) {
  const out = [];
  for (const t of tracks || []) {
    if (!t || !/^[A-Za-z0-9_]+$/.test(String(t.key))) continue;
    const goals = Array.isArray(t.goals) ? t.goals.map(Number) : [];
    const held = goals.filter(g => Number(t.value) >= g).length;
    for (let n = 1; n <= held; n++) out.push({ ref: `star:${t.key}:${n}`, star: n, label: `${t.title} ${'★'.repeat(n)}` });
  }
  return out;
}

// How many XP make one Gyanix (default 100).
export const XP_PER_GYANIX_DEFAULT = 100;
export function cleanXpPer(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 100000 ? n : XP_PER_GYANIX_DEFAULT;
}
