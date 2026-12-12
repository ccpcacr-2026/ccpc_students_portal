// Challenge (Arena) rules: who wins a duel, who is paid what, when a pair runs out of time and how a
// round is ranked. Pure functions: the database and the clock are passed in.
// Keep this file identical in ccpc-teachers and ccpc-students.

export const HOUR_MS = 60 * 60 * 1000;
export const REACTIONS = ['🔥', '👏', '😮', 'GG'];
export const PER_DUEL = [5, 10, 15];
export const DEFAULTS = { per_duel: 10, question_sec: 20, pair_hours: 24, max_sent: 3, min_answered_ratio: 0.5, live_accept_sec: 60 };

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const ms = v => { const t = v instanceof Date ? v.getTime() : Date.parse(v); return Number.isFinite(t) ? t : null; };

// The XP values come from student.xp_rules (rows challenge_play, challenge_win, t_challenge).
export function xpRates(rules) {
  const rate = key => { const r = (rules || []).find(x => x.key === key); return r && r.active !== false ? { xp: num(r.xp), cap: r.daily_cap === null || r.daily_cap === undefined ? null : num(r.daily_cap) } : { xp: 0, cap: null }; };
  return { play: rate('challenge_play'), win: rate('challenge_win'), teacher: rate('t_challenge') };
}

// How many of the duel's questions a side really answered.
export function answeredCount(side) {
  return Object.values((side && side.answers) || {}).filter(v => (Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && v !== '')).length;
}
const finished = side => !!side && side.status && side.status !== 'in_progress';

// Higher points win; then more correct answers; then less time. All equal = a draw.
export function duelOutcome(a, b) {
  const key = s => [num(s.points), num(s.correct_count), -num(s.time_taken_sec, 1e9)];
  const ka = key(a), kb = key(b);
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] > kb[i] ? 'a' : 'b';
  return 'draw';
}

// When a challenge runs out: the pair's own window, but never after the round closes.
export function pairDeadline(round, sentAt, hours) {
  const own = sentAt + Math.max(1, num(hours, DEFAULTS.pair_hours)) * HOUR_MS;
  const end = ms(round && round.closes_at);
  return end !== null ? Math.min(own, end) : own;
}

export function roundState(round, now) {
  if (!round || round.status === 'draft') return 'draft';
  if (round.status === 'paused') return 'paused';
  if (round.status === 'closed') return 'closed';
  const open = ms(round.opens_at), close = ms(round.closes_at);
  if (open !== null && now < open) return 'scheduled';
  if (close !== null && now >= close) return 'ended';
  return 'open';
}

// Works out what a duel is now, from both sides' attempts.
//   challenge: { id, challenger_id, opponent_id, status, expires_at }
//   sides:     { [student_id]: attempt | null }   attempt = a row of student.quiz_attempts
//   total:     number of questions in the duel
// Returns { status, winner_id, reason, pay: [{ student_id, kind, xp }], decided }.
// A pair that does not finish pays nothing for a win: a forfeit is never rewarded.
export function settleDuel({ challenge, sides, total, rates, now }) {
  const a = challenge.challenger_id, b = challenge.opponent_id;
  const sa = sides[a] || null, sb = sides[b] || null;
  const need = Math.max(1, Math.ceil(num(total) * DEFAULTS.min_answered_ratio));
  const played = s => finished(s) && answeredCount(s) >= 1;
  const pay = [];
  const play = id => { if (rates.play.xp) pay.push({ student_id: id, kind: 'challenge_play', xp: rates.play.xp }); };

  if (['declined', 'cancelled', 'done', 'expired'].includes(challenge.status)) return { status: challenge.status, winner_id: null, reason: '', pay: [], decided: false };

  const over = ms(challenge.expires_at) !== null && now >= ms(challenge.expires_at);
  if (finished(sa) && finished(sb)) {
    if (played(sa)) play(a);
    if (played(sb)) play(b);
    let who = duelOutcome(sa, sb);
    // Winning against someone who barely played, or while barely playing, pays no bonus.
    let reason = '';
    let winner = who === 'a' ? a : who === 'b' ? b : null;
    if (winner) {
      const w = winner === a ? sa : sb;
      if (answeredCount(w) < need) { reason = 'The winner answered too few questions for the win bonus.'; }
      else if (rates.win.xp) pay.push({ student_id: winner, kind: 'challenge_win', xp: rates.win.xp });
    }
    return { status: 'done', winner_id: winner, reason: reason || (who === 'draw' ? 'A draw.' : ''), pay, decided: true, draw: who === 'draw' };
  }
  if (over) {
    // Time is up and only one side (or nobody) finished: the finisher is paid for playing, nobody for winning.
    if (played(sa)) play(a);
    if (played(sb)) play(b);
    return { status: 'expired', winner_id: null, reason: pay.length ? 'The other side did not finish in time.' : 'Nobody finished in time.', pay, decided: true, draw: false };
  }
  return { status: challenge.status, winner_id: null, reason: '', pay: [], decided: false };
}

// Trim what a day's cap leaves, given what was already paid today.
export function clipToCap(xp, cap, paidToday) {
  if (cap === null || cap === undefined) return xp;
  return Math.max(0, Math.min(xp, cap - Math.max(0, paidToday)));
}

// Round ranking: challenge XP, then wins, then less total time. Ties share a place.
//   duels: decided challenges [{ challenger_id, opponent_id, winner_id, status, result: { [id]: { xp, time } } }]
export function standings(duels, names = {}) {
  const t = new Map();
  const row = id => { if (!t.has(id)) t.set(id, { student_id: id, name: names[id] || id, xp: 0, wins: 0, losses: 0, draws: 0, duels: 0, time: 0 }); return t.get(id); };
  duels.filter(d => d.status === 'done' || d.status === 'expired').forEach(d => {
    [d.challenger_id, d.opponent_id].forEach(id => {
      const mine = (d.result && d.result[id]) || {};
      if (!num(mine.xp) && d.status === 'expired') return;
      const r = row(id);
      r.xp += num(mine.xp); r.time += num(mine.time); r.duels += d.status === 'done' ? 1 : 0;
      if (d.status === 'done') { if (d.winner_id === id) r.wins++; else if (d.winner_id) r.losses++; else r.draws++; }
    });
  });
  const list = [...t.values()].sort((x, y) => y.xp - x.xp || y.wins - x.wins || x.time - y.time || String(x.name).localeCompare(String(y.name)));
  let place = 0;
  list.forEach((r, i) => {
    const p = list[i - 1];
    if (!p || p.xp !== r.xp || p.wins !== r.wins || p.time !== r.time) place = i + 1;
    r.place = place;
  });
  return list;
}

// The ultimate winner: the top place, only if someone really earned XP.
export const champion = list => (list.length && list[0].xp > 0 ? list.filter(r => r.place === 1) : []);

// Pairs a teacher should look at: a side that barely played, or a score of zero that still lost.
export function reviewFlags(challenge, sides, total) {
  const flags = [];
  const half = Math.ceil(num(total) / 2);
  [challenge.challenger_id, challenge.opponent_id].forEach(id => {
    const s = sides[id];
    if (finished(s) && answeredCount(s) < half) flags.push({ student_id: id, why: 'Answered fewer than half the questions' });
    else if (finished(s) && num(s.points) === 0) flags.push({ student_id: id, why: 'Scored zero' });
  });
  return flags;
}

// Who can be challenged: the same class and section (and session), not yourself, not already met this round.
export function rivalsFor(me, students, challenges) {
  const met = new Set();
  challenges.filter(c => c.status !== 'cancelled').forEach(c => { if (c.challenger_id === me.student_id) met.add(c.opponent_id); if (c.opponent_id === me.student_id) met.add(c.challenger_id); });
  const same = (x, y) => String(x ?? '').trim().toLowerCase() === String(y ?? '').trim().toLowerCase();
  return students.filter(s => s.student_id !== me.student_id && same(s.class, me.class) && same(s.section, me.section)
    && (!me.session || !s.session || same(s.session, me.session)) && !met.has(s.student_id));
}
