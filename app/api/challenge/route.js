// Challenge (Arena): a student challenges a classmate to a quiz duel. Like /api/quiz and /api/study,
// every action needs the signed pass issued at login and the student is read from it, never from the
// request body. A duel is played on a hidden quiz (student.quizzes.kind = 'duel'), so the quiz
// engine (/api/quiz) runs the timer, grading and points. This file does the pairing and the sealed
// result; the rules are in lib/challenge-core.mjs and lib/challenge-settle.mjs (shared with ccpc-teachers).
// Tables: migration_challenges.sql in ccpc-teachers.
import { NextResponse } from 'next/server';
import { verifyStudyToken } from '../../../lib/quiz-token.mjs';

// Preview (a teacher or the Principal looking at a student's challenges) is read only.
const PREVIEW_READ = new Set(['arena', 'rivals', 'duel', 'standings']);
import * as Q from '../../../lib/quiz-core.mjs';
import * as C from '../../../lib/challenge-core.mjs';
import { settleChallenges, loadRules } from '../../../lib/challenge-settle.mjs';
import { levelFor } from '../../../lib/xp-core.mjs';

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const enc = encodeURIComponent;
const iso = ms => new Date(ms).toISOString();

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
const norm = v => String(v ?? '').trim().toLowerCase();
const STUDENT_COLUMNS = 'student_id,student_name,class,section,roll,group,session,photo';

async function loadMe(id) {
  const [row] = await sb(`students_data?student_id=eq.${enc(id)}&select=${STUDENT_COLUMNS}&limit=1`);
  if (!row) throw new Refusal('Please sign in again.', 401, 'reauth');
  return row;
}

// What the student may see of a round (never the pool or its keys).
const roundCard = (round, now) => ({
  id: round.id, title: round.title, subject: round.subject, chapter: round.chapter, pick_mode: round.pick_mode,
  topics: round.pick_mode === 'student' ? (round.topics || []).map(t => ({ name: t.name, count: t.count })) : [],
  per_duel: Math.min(round.per_duel, (round.questions || []).length), question_sec: round.question_sec, pair_hours: round.pair_hours,
  max_sent: round.max_sent, live: round.live, theme: round.theme, opens_at: round.opens_at, closes_at: round.closes_at,
  state: C.roundState(round, now), teacher: round.created_by_name, champions: round.status === 'closed' ? round.champions : [],
});

// Rounds that are for this student's class and section.
async function myRounds(me) {
  const rows = await sb('challenge_rounds?status=in.(open,paused,closed)&select=*&order=id.desc&limit=100');
  return rows.filter(r => Q.isEligible({ audience: r.audience }, me));
}

async function settleMine(me) {
  const [rules, list] = await Promise.all([
    loadRules(sb),
    sb(`challenges?or=(challenger_id.eq.${enc(me.student_id)},opponent_id.eq.${enc(me.student_id)})&select=*&order=id.desc&limit=300`),
  ]);
  return settleChallenges({ sb, challenges: list, rules });
}

const sideState = a => (!a ? 'not_started' : a.status === 'in_progress' ? 'playing' : 'finished');

// One duel as the student sees it. Scores stay sealed until the pair is decided.
function duelCard(c, me, round, attempts) {
  const mine = c.challenger_id === me.student_id;
  const otherId = mine ? c.opponent_id : c.challenger_id;
  const sides = attempts.get(c.quiz_id) || [];
  const my = sides.find(a => a.student_id === me.student_id);
  const their = sides.find(a => a.student_id === otherId);
  const decided = c.status === 'done' || c.status === 'expired';
  const result = c.result || {};
  return {
    id: c.id, round_id: c.round_id, round_title: round ? round.title : '', theme: round ? round.theme : 'ocean',
    role: mine ? 'challenger' : 'opponent', rival: { id: otherId, name: mine ? c.opponent_name : c.challenger_name },
    topic: c.topic, status: c.status, questions: (c.question_ids || []).length, question_sec: round ? round.question_sec : null,
    created_at: c.created_at, expires_at: c.expires_at, decided_at: c.decided_at,
    needs_my_answer: c.status === 'pending' && !mine,
    waiting_for_rival: c.status === 'pending' && mine,
    quiz_id: c.status === 'accepted' ? c.quiz_id : null,
    my_state: c.status === 'accepted' ? sideState(my) : null,
    rival_state: c.status === 'accepted' ? sideState(their) : null,
    result: decided ? {
      winner: c.winner_id === me.student_id ? 'me' : c.winner_id ? 'rival' : 'none', draw: !!c.draw, reason: c.reason,
      me: { points: (result[me.student_id] || {}).points ?? 0, correct: (result[me.student_id] || {}).correct ?? 0, time: (result[me.student_id] || {}).time ?? 0, xp: (result[me.student_id] || {}).xp ?? 0 },
      rival: { points: (result[otherId] || {}).points ?? 0, correct: (result[otherId] || {}).correct ?? 0, time: (result[otherId] || {}).time ?? 0, xp: (result[otherId] || {}).xp ?? 0 },
    } : null,
  };
}

async function attemptsFor(duels) {
  const ids = [...new Set(duels.filter(c => c.status === 'accepted' && c.quiz_id).map(c => c.quiz_id))];
  const map = new Map();
  if (!ids.length) return map;
  (await sb(`quiz_attempts?quiz_id=in.(${ids.join(',')})&select=quiz_id,student_id,status`)).forEach(a => {
    if (!map.has(a.quiz_id)) map.set(a.quiz_id, []);
    map.get(a.quiz_id).push(a);
  });
  return map;
}

// Who wins how often (for the rival list and the VS screen).
async function winCounts(ids) {
  if (!ids.length) return {};
  const rows = await sb(`challenges?status=eq.done&winner_id=in.(${ids.map(i => enc(`"${i}"`)).join(',')})&select=winner_id`);
  return rows.reduce((m, r) => { m[r.winner_id] = (m[r.winner_id] || 0) + 1; return m; }, {});
}

const actions = {
  // Everything the Arena tab shows.
  async arena(studentId) {
    const me = await loadMe(studentId);
    const now = Date.now();
    const [rounds, duels] = await Promise.all([myRounds(me), settleMine(me)]);
    const attempts = await attemptsFor(duels);
    const byRound = new Map(rounds.map(r => [r.id, r]));
    const sent = {};
    duels.filter(c => c.challenger_id === me.student_id && c.status !== 'cancelled').forEach(c => { sent[c.round_id] = (sent[c.round_id] || 0) + 1; });
    const cards = duels.filter(c => c.status !== 'cancelled').map(c => duelCard(c, me, byRound.get(c.round_id), attempts));
    return {
      server_now: iso(now),
      me: { id: me.student_id, name: me.student_name, class: me.class, section: me.section },
      rounds: rounds.map(r => ({ ...roundCard(r, now), sent: sent[r.id] || 0 })),
      duels: cards,
      waiting: cards.filter(d => d.needs_my_answer || (d.status === 'accepted' && d.my_state !== 'finished')).length,
    };
  },

  // Classmates a student can challenge in a round.
  async rivals(studentId, payload) {
    const me = await loadMe(studentId);
    const [round] = await sb(`challenge_rounds?id=eq.${posInt(payload.round_id) || 0}&select=*`);
    if (!round || !Q.isEligible({ audience: round.audience }, me)) throw new Refusal('This round is not for you.', 404);
    const [students, mine] = await Promise.all([
      sb(`students_data?class=eq.${enc(me.class || '')}&select=${STUDENT_COLUMNS}&order=roll.asc&limit=400`),
      sb(`challenges?round_id=eq.${round.id}&or=(challenger_id.eq.${enc(me.student_id)},opponent_id.eq.${enc(me.student_id)})&select=challenger_id,opponent_id,status`),
    ]);
    const list = C.rivalsFor(me, students, mine).filter(s => Q.isEligible({ audience: round.audience }, s));
    const wins = await winCounts(list.map(s => s.student_id));
    return { rivals: list.map(s => ({ id: s.student_id, name: s.student_name, roll: s.roll, photo: /^(https?:|data:image\/)/i.test(String(s.photo || '')) ? s.photo : '', wins: wins[s.student_id] || 0 })) };
  },

  async send(studentId, payload) {
    const me = await loadMe(studentId);
    const now = Date.now();
    const [round] = await sb(`challenge_rounds?id=eq.${posInt(payload.round_id) || 0}&select=*`);
    if (!round || !Q.isEligible({ audience: round.audience }, me)) throw new Refusal('This round is not for you.', 404);
    const state = C.roundState(round, now);
    if (state !== 'open') throw new Refusal(state === 'scheduled' ? 'This round has not started yet.' : state === 'paused' ? 'This round is paused by your teacher.' : 'This round is over.', 409);
    const [opp] = await sb(`students_data?student_id=eq.${enc(String(payload.opponent_id || ''))}&select=${STUDENT_COLUMNS}&limit=1`);
    if (!opp || opp.student_id === me.student_id || !Q.isEligible({ audience: round.audience }, opp)
      || norm(opp.class) !== norm(me.class) || norm(opp.section) !== norm(me.section)) throw new Refusal('You can only challenge a classmate from your own class and section.');
    const existing = await sb(`challenges?round_id=eq.${round.id}&or=(challenger_id.eq.${enc(me.student_id)},opponent_id.eq.${enc(me.student_id)})&select=challenger_id,opponent_id,status`);
    if (existing.filter(c => c.challenger_id === me.student_id && c.status !== 'cancelled').length >= round.max_sent) throw new Refusal(`You can send up to ${round.max_sent} challenges in this round.`, 409);
    if (existing.some(c => c.status !== 'cancelled' && [c.challenger_id, c.opponent_id].includes(opp.student_id))) throw new Refusal('You have already faced this classmate in this round.', 409);

    // The questions: the same for both. The system draws them at random, from the topic the student picked or the whole pool.
    let pool = round.questions || [];
    let topic = '';
    if (round.pick_mode === 'student') {
      const t = (round.topics || []).find(x => x.name === String(payload.topic || ''));
      if (!t) throw new Refusal('Pick a topic first.');
      const ids = new Set(t.question_ids);
      pool = pool.filter(q => ids.has(q.id));
      topic = t.name;
    }
    const chosen = Q.shuffle(pool.filter(q => !Q.validateQuestion(q))).slice(0, round.per_duel);
    if (chosen.length < Math.min(3, round.per_duel)) throw new Refusal('This round does not have enough questions yet. Ask your teacher.', 409);
    try {
      const [row] = await sb('challenges', {
        method: 'POST',
        body: {
          round_id: round.id, challenger_id: me.student_id, opponent_id: opp.student_id,
          challenger_name: me.student_name || '', opponent_name: opp.student_name || '', class: me.class || '', section: me.section || '',
          topic, question_ids: chosen.map(q => q.id), status: 'pending', expires_at: iso(C.pairDeadline(round, now, round.pair_hours)),
        },
      });
      return { duel_id: row.id };
    } catch (err) {
      if (err.dbStatus === 409) throw new Refusal('You have already faced this classmate in this round.', 409);
      throw err;
    }
  },

  async respond(studentId, payload) {
    const me = await loadMe(studentId);
    const now = Date.now();
    const [rules] = [await loadRules(sb)];
    const list = await settleChallenges({ sb, challenges: await sb(`challenges?id=eq.${posInt(payload.id) || 0}&select=*`), rules });
    const c = list[0];
    if (!c || c.opponent_id !== me.student_id) throw new Refusal('This challenge is not for you.', 404);
    if (c.status !== 'pending') throw new Refusal(c.status === 'accepted' ? 'You have already accepted this challenge.' : 'This challenge is no longer open.', 409);
    if (payload.answer === 'later') return { status: 'pending' };
    if (payload.answer === 'decline') {
      await sb(`challenges?id=eq.${c.id}&status=eq.pending`, { method: 'PATCH', body: { status: 'declined', responded_at: iso(now), decided_at: iso(now), paid: true } });
      return { status: 'declined' };
    }
    if (payload.answer !== 'accept') throw new Refusal('Choose accept or decline.');
    const [round] = await sb(`challenge_rounds?id=eq.${c.round_id}&select=*`);
    if (!round || C.roundState(round, now) !== 'open') throw new Refusal('This round is not open any more.', 409);
    const byId = new Map((round.questions || []).map(q => [q.id, q]));
    const questions = c.question_ids.map(id => byId.get(id)).filter(Boolean).map(q => ({ ...q, time_sec: null, voided: false }));
    if (!questions.length) throw new Refusal('The questions for this duel are no longer available.', 409);
    const expires = C.pairDeadline(round, now, round.pair_hours);
    const quiz = {
      title: `Duel: ${c.challenger_name} vs ${c.opponent_name}`.slice(0, 120), quiz_type: 'post_lesson', kind: 'duel',
      subject: round.subject || '', chapter: round.chapter || '', topics: c.topic || '', instructions: '',
      audience: { mode: 'students', sections: [], group: '', session: '', student_ids: [c.challenger_id, c.opponent_id] },
      questions, bank_ids: [], ...Q.quizTotals(questions), draw_count: null, balance_topics: false,
      opens_at: iso(now), closes_at: iso(expires), timer_mode: 'per_question', question_time_sec: round.question_sec,
      max_attempts: 1, score_policy: 'best', shuffle_questions: false, shuffle_options: true, negative_mark: 0, option_labels: 'ABCD',
      result_visibility: 'manual', results_released: false, show_answers: 'after_close', leaderboard: 'off', theme: round.theme,
      feedback_mode: 'end', lifelines: 0, rank_by: 'points', status: 'published', published_at: iso(now),
      created_by: `duel:${round.created_by}`, created_by_name: round.created_by_name || '',
    };
    const [made] = await sb('quizzes', { method: 'POST', body: quiz });
    const rows = await sb(`challenges?id=eq.${c.id}&status=eq.pending`, { method: 'PATCH', body: { status: 'accepted', quiz_id: made.id, responded_at: iso(now), expires_at: iso(expires) } });
    if (!rows.length) { await sb(`quizzes?id=eq.${made.id}`, { method: 'DELETE' }); throw new Refusal('This challenge is no longer open.', 409); }
    return { status: 'accepted', quiz_id: made.id };
  },

  // The challenger takes back a challenge nobody has accepted yet.
  async withdraw(studentId, payload) {
    const me = await loadMe(studentId);
    const rows = await sb(`challenges?id=eq.${posInt(payload.id) || 0}&challenger_id=eq.${enc(me.student_id)}&status=eq.pending`, { method: 'PATCH', body: { status: 'cancelled', decided_at: iso(Date.now()), paid: true } });
    if (!rows.length) throw new Refusal('This challenge cannot be taken back.', 409);
    return { status: 'cancelled' };
  },

  // One duel: for the VS screen, the sealed screen and the reveal.
  async duel(studentId, payload) {
    const me = await loadMe(studentId);
    const rules = await loadRules(sb);
    const list = await settleChallenges({ sb, challenges: await sb(`challenges?id=eq.${posInt(payload.id) || 0}&select=*`), rules });
    const c = list[0];
    if (!c || ![c.challenger_id, c.opponent_id].includes(me.student_id)) throw new Refusal('Duel not found.', 404);
    const [[round], attempts, rivalId] = [await sb(`challenge_rounds?id=eq.${c.round_id}&select=*`), await attemptsFor([c]), c.challenger_id === me.student_id ? c.opponent_id : c.challenger_id];
    const [mine, theirs, head, reactions, wins, looks] = await Promise.all([
      rpc('xp_summary', { p_student: me.student_id }).catch(() => null),
      rpc('xp_summary', { p_student: rivalId }).catch(() => null),
      sb(`challenges?status=eq.done&or=(and(challenger_id.eq.${enc(me.student_id)},opponent_id.eq.${enc(rivalId)}),and(challenger_id.eq.${enc(rivalId)},opponent_id.eq.${enc(me.student_id)}))&select=winner_id`),
      sb(`challenge_reactions?challenge_id=eq.${c.id}&select=student_id,emoji`),
      winCounts([me.student_id, rivalId]),
      // a title or frame bought in the Shop; the Arena works without it
      sb(`reward_equipped?student_id=in.(${enc(me.student_id)},${enc(rivalId)})&select=student_id,title,frame`).catch(() => []),
    ]);
    const look = id => { const r = looks.find(x => x.student_id === id) || {}; return { title: r.title || null, frame: r.frame || null }; };
    const card = duelCard(c, me, round, attempts);
    return {
      server_now: iso(Date.now()),
      duel: card,
      me: { name: me.student_name, level: levelFor(Number(mine && mine.total) || 0).name, wins: wins[me.student_id] || 0, ...look(me.student_id) },
      rival: { name: card.rival.name, level: levelFor(Number(theirs && theirs.total) || 0).name, wins: wins[rivalId] || 0, ...look(rivalId) },
      head_to_head: { me: head.filter(h => h.winner_id === me.student_id).length, rival: head.filter(h => h.winner_id === rivalId).length },
      reactions: c.status === 'done' ? reactions.map(r => ({ mine: r.student_id === me.student_id, emoji: r.emoji })) : [],
      reaction_choices: C.REACTIONS,
    };
  },

  async react(studentId, payload) {
    const me = await loadMe(studentId);
    if (!C.REACTIONS.includes(payload.emoji)) throw new Refusal('Pick one of the reactions.');
    const [c] = await sb(`challenges?id=eq.${posInt(payload.id) || 0}&select=id,challenger_id,opponent_id,status`);
    if (!c || ![c.challenger_id, c.opponent_id].includes(me.student_id) || c.status !== 'done') throw new Refusal('You can react after the duel is finished.', 409);
    await sb('challenge_reactions?on_conflict=challenge_id,student_id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { challenge_id: c.id, student_id: me.student_id, emoji: payload.emoji } });
    return { ok: true };
  },

  // The round's ranking: top 10 and the student's own place.
  async standings(studentId, payload) {
    const me = await loadMe(studentId);
    const [round] = await sb(`challenge_rounds?id=eq.${posInt(payload.round_id) || 0}&select=*`);
    if (!round || !Q.isEligible({ audience: round.audience }, me)) throw new Refusal('This round is not for you.', 404);
    const rules = await loadRules(sb);
    const duels = await settleChallenges({ sb, challenges: await sb(`challenges?round_id=eq.${round.id}&select=*&order=id.asc`), rules });
    const names = {};
    duels.forEach(c => { names[c.challenger_id] = c.challenger_name; names[c.opponent_id] = c.opponent_name; });
    const list = C.standings(duels, names);
    const mineRow = list.find(r => r.student_id === me.student_id);
    const row = r => ({ place: r.place, name: r.name, xp: r.xp, wins: r.wins, duels: r.duels, me: r.student_id === me.student_id });
    return {
      round: roundCard(round, Date.now()), size: list.length, top: list.slice(0, 10).map(row), me: mineRow ? row(mineRow) : null,
      champions: round.status === 'closed' ? (round.champions || []).map(c => ({ name: c.name, xp: c.xp, me: c.student_id === me.student_id })) : [],
    };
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
    console.error('challenge', action, e);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
