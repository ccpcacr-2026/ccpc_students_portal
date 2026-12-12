// Settles Challenge duels: reads both sides' quiz attempts, decides the pair, writes the result and
// pays the XP exactly once. Runs whenever a duel is read (never trusts a browser timer).
// Keep this file identical in ccpc-teachers and ccpc-students.
//
// `sb(path, { method, body, prefer })` talks to the `student` schema with the service key.
import * as Q from './quiz-core.mjs';
import * as C from './challenge-core.mjs';

const enc = encodeURIComponent;
const iso = ms => new Date(ms).toISOString();
const dhakaDayStart = now => {
  const offset = 6 * 3600 * 1000;           // Bangladesh is UTC+6 all year
  return Math.floor((now + offset) / 86400000) * 86400000 - offset;
};

export async function loadRules(sb) {
  return sb("xp_rules?key=in.(challenge_play,challenge_win,t_challenge)&select=key,xp,daily_cap,active");
}

// Ends an attempt whose time is over but that nobody closed (the student left).
async function endStale(sb, quiz, attempt, now) {
  const rows = await sb(`quiz_attempts?id=eq.${attempt.id}&status=eq.in_progress`, {
    method: 'PATCH',
    body: { last_saved_at: iso(now), ...Q.finalizeAttempt(quiz, attempt, { now, status: 'auto_submitted' }) },
  });
  return rows[0] || attempt;
}

async function paidToday(sb, studentId, kind, now) {
  const rows = await sb(`xp_ledger?student_id=eq.${enc(studentId)}&kind=eq.${kind}&created_at=gte.${enc(iso(dhakaDayStart(now)))}&select=xp`);
  return rows.reduce((n, r) => n + Number(r.xp || 0), 0);
}

// Writes the planned XP rows (one per student and kind per duel, whatever happens twice).
async function pay(sb, challenge, plan, rates, now) {
  const given = {};
  for (const p of plan) {
    const cap = (p.kind === 'challenge_win' ? rates.win : rates.play).cap;
    const clipped = C.clipToCap(p.xp, cap, cap === null ? 0 : await paidToday(sb, p.student_id, p.kind, now));
    given[p.student_id] = (given[p.student_id] || 0) + clipped;
    if (clipped <= 0) continue;
    await sb('xp_ledger?on_conflict=student_id,kind,ref', {
      method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
      body: { student_id: p.student_id, kind: p.kind, xp: clipped, ref: `c${challenge.id}` },
    });
  }
  return given;
}

// challenges: rows of student.challenges. Returns them updated.
export async function settleChallenges({ sb, challenges, rules, now = Date.now() }) {
  const rates = C.xpRates(rules);
  const open = challenges.filter(c => c.status === 'pending' || c.status === 'accepted');
  const unpaid = challenges.filter(c => (c.status === 'done' || c.status === 'expired') && c.paid === false && c.decided_at);
  if (!open.length && !unpaid.length) return challenges;

  const withQuiz = open.filter(c => c.status === 'accepted' && c.quiz_id);
  const quizIds = [...new Set(withQuiz.map(c => c.quiz_id))];
  const quizzes = new Map();
  const attempts = new Map();
  if (quizIds.length) {
    (await sb(`quizzes?id=in.(${quizIds.join(',')})&select=*`)).forEach(z => quizzes.set(z.id, z));
    (await sb(`quiz_attempts?quiz_id=in.(${quizIds.join(',')})&select=*&order=attempt_no.asc`)).forEach(a => {
      if (!attempts.has(a.quiz_id)) attempts.set(a.quiz_id, []);
      attempts.get(a.quiz_id).push(a);
    });
  }

  const out = [];
  for (const c of challenges) {
    if (c.status === 'done' || c.status === 'expired') {
      // A decided duel whose XP was not written yet (it stopped half-way): finish the job.
      if (c.paid === false && c.decided_at && c.result && c.result._pay) {
        const given = await pay(sb, c, c.result._pay, rates, now);
        const result = { ...c.result }; Object.keys(given).forEach(id => { result[id] = { ...(result[id] || {}), xp: given[id] }; }); delete result._pay;
        const [row] = await sb(`challenges?id=eq.${c.id}&paid=eq.false`, { method: 'PATCH', body: { paid: true, result } });
        out.push(row || c);
      } else out.push(c);
      continue;
    }
    if (c.status !== 'pending' && c.status !== 'accepted') { out.push(c); continue; }

    const quiz = quizzes.get(c.quiz_id);
    const list = attempts.get(c.quiz_id) || [];
    const sides = {};
    for (let i = 0; i < list.length; i++) {
      let a = list[i];
      if (a.status === 'in_progress' && quiz && (Q.isExpired(a, now) || now > Date.parse(c.expires_at) + Q.GRACE_MS)) {
        a = await endStale(sb, quiz, a, now);
      }
      if (!sides[a.student_id]) sides[a.student_id] = a;
    }
    const total = (c.question_ids || []).length;
    const verdict = C.settleDuel({ challenge: c, sides, total, rates, now });

    if (c.status === 'pending' && !verdict.decided && Date.parse(c.expires_at) <= now) {
      const [row] = await sb(`challenges?id=eq.${c.id}&status=eq.pending`, { method: 'PATCH', body: { status: 'expired', decided_at: iso(now), paid: true, reason: 'Not answered in time.' } });
      out.push(row || c);
      continue;
    }
    if (!verdict.decided) { out.push(c); continue; }

    const result = {};
    [c.challenger_id, c.opponent_id].forEach(id => {
      const s = sides[id];
      result[id] = s ? { points: Number(s.points || 0), correct: Number(s.correct_count || 0), time: Number(s.time_taken_sec || 0), answered: C.answeredCount(s), xp: 0 } : { points: 0, correct: 0, time: 0, answered: 0, xp: 0 };
    });
    // Claim the decision first so two readers cannot both pay.
    const [claimed] = await sb(`challenges?id=eq.${c.id}&status=in.(pending,accepted)`, {
      method: 'PATCH',
      body: { status: verdict.status, winner_id: verdict.winner_id, draw: !!verdict.draw, reason: verdict.reason, decided_at: iso(now), paid: false, result: { ...result, _pay: verdict.pay } },
    });
    if (!claimed) { out.push((await sb(`challenges?id=eq.${c.id}&select=*`))[0] || c); continue; }
    const given = await pay(sb, claimed, verdict.pay, rates, now);
    Object.keys(given).forEach(id => { result[id].xp = given[id]; });
    const [paid] = await sb(`challenges?id=eq.${c.id}`, { method: 'PATCH', body: { paid: true, result } });
    if (verdict.status === 'done' && c.quiz_id) {
      await sb(`quizzes?id=eq.${c.quiz_id}`, { method: 'PATCH', body: { status: 'closed', results_released: true, closed_at: iso(now) } });
    }
    out.push(paid || claimed);
  }
  return out;
}
