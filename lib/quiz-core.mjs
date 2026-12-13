// Quiz rules shared by both apps.
// IDENTICAL COPY in ccpc-teachers/lib/quiz-core.mjs and ccpc-students/lib/quiz-core.mjs.
// Change both together. Pure functions only (no fetch, no env), so they can be
// unit-tested with plain node.

export const INTRO_MS = 3000;          // the 3-2-1 countdown before question 1
export const GRACE_MS = 60 * 1000;     // late-submit grace after the deadline
export const Q_GRACE_MS = 5000;        // per-question network grace
export const DEFAULT_QUESTION_SEC = 30;

export const LEVELS = [
  { name: 'Rookie', min: 0 },
  { name: 'Explorer', min: 1000 },
  { name: 'Scholar', min: 3000 },
  { name: 'Ace', min: 7000 },
  { name: 'Master', min: 15000 },
  { name: 'Legend', min: 30000 },
];

export const BADGES = [
  { key: 'first', label: 'First Quiz', hint: 'Finish your first quiz' },
  { key: 'perfect', label: 'Perfect Score', hint: 'Score 100% in a quiz' },
  { key: 'speedster', label: 'Speedster', hint: '80% or more in under half the time' },
  { key: 'on_fire', label: 'On Fire', hint: '5 correct answers in a row' },
  { key: 'unstoppable', label: 'Unstoppable', hint: '10 correct answers in a row' },
  { key: 'comeback', label: 'Comeback', hint: 'Improve by 20% on a retake' },
  { key: 'early_bird', label: 'Early Bird', hint: 'Finish within an hour of a quiz opening' },
  { key: 'consistent', label: 'Consistent', hint: '5 quizzes in a row at 70% or more' },
  { key: 'marathon', label: 'Marathon', hint: 'Finish 10 quizzes' },
];

export const PARTICIPATION_LABELS = {
  not_seen: 'Not seen',
  seen: 'Seen, not opened',
  opened: 'Opened, not started',
  in_progress: 'In progress',
  timed_out: 'Timed out',
  finished: 'Finished',
};

const num = (v, d = 0) => { const n = Number(v); return v === null || v === '' || !Number.isFinite(n) ? d : n; };
const norm = v => String(v ?? '').trim().toLowerCase();
// "Bangla", "EN", "বাংলা ভার্সন" … → the two names lesson plans use; otherwise null.
export function versionOf(v) {
  const t = String(v ?? '').trim().toLowerCase().replace(/\s*(version|medium|ভার্সন|মাধ্যম)$/, '').trim();
  if (['bangla', 'bengali', 'bn', 'b', 'বাংলা'].includes(t)) return 'Bangla Version';
  if (['english', 'en', 'e', 'ইংরেজি', 'ইংলিশ'].includes(t)) return 'English Version';
  return null;
}

export const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
export const toMs = v => {
  if (v === null || v === undefined || v === '') return null;
  const t = typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(t) ? t : null;
};
const isDone = a => a.status === 'submitted' || a.status === 'auto_submitted';
const byQuestionId = quiz => new Map((quiz.questions || []).map(q => [q.id, q]));

export function newId(prefix = 'q', rng = Math.random) {
  return prefix + '_' + Math.floor(rng() * 36 ** 8).toString(36).padStart(8, '0');
}

export function shuffle(list, rng = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── Video and animation stems ───────────────────────────────────────────────
// Only sources the players know how to show. The teacher browser has the same
// parser (public/js/qz-common.js, QZ.parseMedia) — change both.

export const MEDIA_MAX_BYTES = 25 * 1024 * 1024;
export const MEDIA_MIME = ['video/mp4', 'video/webm', 'image/gif', 'image/webp'];
export const MAX_WATCH_SEC = 600;

// "90", "90s", "1m30s", "1:30" → seconds, or null.
export function parseClock(v) {
  const t = String(v ?? '').trim().toLowerCase();
  if (!t) return null;
  if (/^\d+$/.test(t)) return Number(t);
  let m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (m) return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  return m ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : null;
}

export function parseMediaUrl(input) {
  let raw = String(input ?? '').trim();
  const frame = raw.match(/<iframe[^>]*\ssrc=["']([^"']+)["']/i);   // pasted embed code
  if (frame) raw = frame[1].replace(/&amp;/g, '&');
  if (!raw || raw.length > 1000 || /\s/.test(raw)) return null;
  if (/^\/\//.test(raw)) raw = `https:${raw}`;
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  const param = k => url.searchParams.get(k);

  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    let id = null;
    if (host === 'youtu.be') id = parts[0];
    else if (parts[0] === 'watch') id = param('v');
    else if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) id = parts[1];
    if (!/^[A-Za-z0-9_-]{11}$/.test(id || '')) return null;
    return {
      type: 'youtube', vid: id, url: `https://www.youtube.com/watch?v=${id}`,
      start: parseClock(param('t') || param('start')), end: parseClock(param('end')),
    };
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const at = parts.findIndex(x => /^\d{6,12}$/.test(x));
    if (at < 0) return null;
    const id = parts[at];
    const hash = param('h') || (/^[a-f0-9]{8,16}$/i.test(parts[at + 1] || '') ? parts[at + 1] : '');
    return {
      type: 'vimeo', vid: id, hash: /^[a-f0-9]{8,16}$/i.test(hash) ? hash : '',
      url: `https://vimeo.com/${id}${/^[a-f0-9]{8,16}$/i.test(hash) ? `/${hash}` : ''}`, start: null, end: null,
    };
  }
  if (host === 'drive.google.com') {
    const id = parts[0] === 'file' && parts[1] === 'd' ? parts[2] : param('id');
    if (!/^[A-Za-z0-9_-]{10,}$/.test(id || '')) return null;
    return { type: 'drive', vid: id, url: `https://drive.google.com/file/d/${id}/view`, start: null, end: null };
  }
  // A plain file over http would be blocked by the browser; localhost is trusted like https.
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') return null;
  if (/\.(mp4|webm|m4v|ogv)$/i.test(url.pathname)) return { type: 'file', url: url.href, start: null, end: null };
  if (/\.(gif|webp)$/i.test(url.pathname)) return { type: 'animation', url: url.href, start: null, end: null };
  return null;
}

// The stored form: {type,url,vid,hash,start,end,watch_sec}, or null.
export function cleanMedia(raw) {
  const found = raw && parseMediaUrl(raw.url);
  if (!found) return null;
  const whole = (v, max) => { const n = Math.round(Number(v)); return v !== null && v !== '' && Number.isFinite(n) && n > 0 ? Math.min(max, n) : null; };
  const timed = found.type === 'youtube' || found.type === 'file';
  const start = timed ? whole(raw.start ?? found.start, 86400) : null;
  let end = timed ? whole(raw.end ?? found.end, 86400) : null;
  if (end !== null && end <= (start || 0)) end = null;
  const out = { type: found.type, url: found.url, start, end, watch_sec: whole(raw.watch_sec, MAX_WATCH_SEC) || 0 };
  if (found.vid) out.vid = found.vid;
  if (found.hash) out.hash = found.hash;
  return out;
}

// Seconds added to a question's own time so watching doesn't use it up.
export const watchSeconds = q => Math.min(MAX_WATCH_SEC, Math.max(0, Math.round(num(q?.media?.watch_sec))));

// ── Questions ───────────────────────────────────────────────────────────────

export function validateQuestion(q) {
  if (q.media && !parseMediaUrl(q.media.url)) return 'That video link cannot be played here.';
  if (!String(q.text || '').trim() && !q.image && !q.media) return 'Write the question, or add a picture or video.';
  const opts = Array.isArray(q.options) ? q.options : [];
  if (opts.length < 2) return 'Add at least two options.';
  if (opts.length > 6) return 'A question can have at most six options.';
  if (opts.some(o => !String(o.text || '').trim() && !o.image)) return 'Every option needs text or a picture.';
  const ids = new Set(opts.map(o => o.id));
  if (ids.size !== opts.length) return 'Option ids must be unique.';
  const correct = (q.correct || []).filter(id => ids.has(id));
  if (!correct.length) return 'Mark the correct answer.';
  if (q.type !== 'multi' && correct.length !== 1) return 'A single-answer question needs exactly one correct option.';
  if (!(num(q.marks, 0) > 0)) return 'Marks must be more than 0.';
  return null;
}

// Time to answer, not counting any video.
export function answerSeconds(quiz, q) {
  if (num(q?.time_sec) > 0) return num(q.time_sec);
  return num(quiz.question_time_sec) > 0 ? num(quiz.question_time_sec) : DEFAULT_QUESTION_SEC;
}

// Per-question timer: answering time plus watching time.
export function questionSeconds(quiz, q) {
  return answerSeconds(quiz, q) + watchSeconds(q);
}

export function summariseTags(questions) {
  const uniq = k => [...new Set((questions || []).map(q => String(q[k] || '').trim()).filter(Boolean))];
  return { subject: uniq('subject').join(', '), chapter: uniq('chapter').join(', '), topics: uniq('topic').join(', ') };
}

export function quizTotals(questions) {
  const live = (questions || []).filter(q => !q.voided);
  return { question_count: live.length, total_marks: round2(live.reduce((s, q) => s + num(q.marks, 1), 0)) };
}

// ── Drawing n of m ──────────────────────────────────────────────────────────

function largestRemainder(sizes, total) {
  const sum = sizes.reduce((a, b) => a + b, 0);
  const exact = sizes.map(s => (total * s) / sum);
  const quota = exact.map(Math.floor);
  let left = total - quota.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x), size: sizes[i] }))
    .sort((a, b) => b.frac - a.frac || b.size - a.size || a.i - b.i);
  for (const o of order) {
    if (left <= 0) break;
    if (quota[o.i] < sizes[o.i]) { quota[o.i]++; left--; }
  }
  return quota;
}

// Picks the questions (and option order) for one new attempt. A retake takes
// the questions this student has seen least, and among those the ones seen
// longest ago, so it differs as much as the pool allows.
export function drawQuestions(quiz, priorAttempts = [], rng = Math.random) {
  const all = Array.isArray(quiz.questions) ? quiz.questions : [];
  const pool = all.filter(q => !q.voided);
  const m = pool.length;
  const want = num(quiz.draw_count) > 0 ? Math.min(Math.floor(num(quiz.draw_count)), m) : m;

  const times = new Map(), last = new Map();
  [...priorAttempts]
    .sort((x, y) => num(x.attempt_no) - num(y.attempt_no))
    .forEach((a, i) => (a.question_ids || []).forEach(id => {
      times.set(id, (times.get(id) || 0) + 1);
      last.set(id, i + 1);
    }));
  const staleness = q => (times.get(q.id) || 0) * 10000 + (last.get(q.id) || 0);

  // With topic balance, each topic's fair share of the draw.
  const topicOf = q => (quiz.balance_topics ? norm(q.topic) || norm(q.chapter) : '');
  const sizes = new Map();
  pool.forEach(q => sizes.set(topicOf(q), (sizes.get(topicOf(q)) || 0) + 1));
  const shares = largestRemainder([...sizes.values()], want);
  const owed = new Map([...sizes.keys()].map((key, i) => [key, shares[i]]));

  let picked = want >= m ? pool.slice() : [];
  const levels = [...new Set(pool.map(staleness))].sort((x, y) => x - y);
  for (const level of levels) {
    if (picked.length >= want) break;
    const left = shuffle(pool.filter(q => staleness(q) === level), rng);
    while (left.length && picked.length < want) {
      // The topic still owed the most goes next.
      let best = 0;
      left.forEach((q, i) => { if (owed.get(topicOf(q)) > owed.get(topicOf(left[best]))) best = i; });
      const [q] = left.splice(best, 1);
      owed.set(topicOf(q), owed.get(topicOf(q)) - 1);
      picked.push(q);
    }
  }

  const position = new Map(all.map((q, i) => [q.id, i]));
  picked = quiz.shuffle_questions === false
    ? picked.sort((a, b) => position.get(a.id) - position.get(b.id))
    : shuffle(picked, rng);

  const option_orders = {};
  picked.forEach(q => {
    const ids = (q.options || []).map(o => o.id);
    option_orders[q.id] = quiz.shuffle_options === false || q.fixed_order ? ids : shuffle(ids, rng);
  });
  return { question_ids: picked.map(q => q.id), option_orders };
}

// What a student may see before review: no correct answers, no explanation,
// no topic (it can give the answer away).
export function sanitizeQuestion(quiz, q, optionOrder) {
  const byId = new Map((q.options || []).map(o => [o.id, o]));
  const order = (optionOrder || []).filter(id => byId.has(id));
  byId.forEach((_, id) => { if (!order.includes(id)) order.push(id); });
  return {
    id: q.id,
    type: q.type === 'multi' ? 'multi' : 'single',
    text: q.text || '',
    image: q.image || null,
    media: q.media || null,
    marks: num(q.marks, 1),
    time_sec: questionSeconds(quiz, q),
    options: order.map(id => ({ id, text: byId.get(id).text || '', image: byId.get(id).image || null })),
  };
}

// ── Grading and points ──────────────────────────────────────────────────────

export function cleanAnswer(q, raw) {
  const valid = new Set((q.options || []).map(o => o.id));
  const list = Array.isArray(raw) ? raw : raw === null || raw === undefined || raw === '' ? [] : [raw];
  const out = [...new Set(list.map(String).filter(id => valid.has(id)))];
  return q.type === 'multi' ? out : out.slice(0, 1);
}

export function isCorrect(q, selected) {
  const want = new Set(q.correct || []);
  return want.size > 0 && selected.length === want.size && selected.every(id => want.has(id));
}

export function gradeAttempt(quiz, attempt) {
  const byId = byQuestionId(quiz);
  const negative = Math.max(0, num(quiz.negative_mark));
  let score = 0, total = 0, correct = 0, wrong = 0, skipped = 0, earned = 0, lost = 0;
  const per = {};
  (attempt.question_ids || []).forEach(id => {
    const q = byId.get(id);
    if (!q || q.voided) { per[id] = 'void'; return; }
    const marks = num(q.marks, 1);
    total += marks;
    const selected = cleanAnswer(q, (attempt.answers || {})[id]);
    if (!selected.length) { skipped++; per[id] = 'skipped'; return; }
    if (isCorrect(q, selected)) {
      correct++; per[id] = 'correct';
      const got = (attempt.lifelines_used || {})[id] ? marks / 2 : marks;
      score += got; earned += got;
    } else {
      wrong++; per[id] = 'wrong';
      score -= negative; lost += negative;
    }
  });
  score = Math.max(0, round2(score));
  total = round2(total);
  return {
    score, total, percent: total > 0 ? round2((score / total) * 100) : 0,
    correct_count: correct, wrong_count: wrong, skipped_count: skipped, per,
    marks_earned: round2(earned), marks_lost: round2(lost), // XP is worked out from these
  };
}

export function pointsTimeBudget(quiz, q, questionCount) {
  if (quiz.timer_mode === 'per_question') return answerSeconds(quiz, q);
  if (quiz.timer_mode === 'quiz' && num(quiz.time_limit_min) > 0 && questionCount > 0) {
    return Math.max(5, (num(quiz.time_limit_min) * 60) / questionCount);
  }
  return DEFAULT_QUESTION_SEC;
}

// streak = consecutive correct answers including this one.
export function questionPoints({ marks, timeSec, budgetSec, streak, halved }) {
  const base = 100 * marks;
  const speed = timeSec === null || timeSec === undefined || !(budgetSec > 0)
    ? 0 : 50 * marks * Math.max(0, 1 - timeSec / budgetSec);
  const bonus = streak >= 3 ? Math.min(50, 10 * (streak - 2)) : 0;
  return Math.round((base + speed + bonus) * (halved ? 0.5 : 1));
}

export function scorePoints(quiz, attempt) {
  const byId = byQuestionId(quiz);
  const ids = attempt.question_ids || [];
  let streak = 0, best = 0, points = 0;
  const per = {};
  ids.forEach(id => {
    const q = byId.get(id);
    if (!q || q.voided) return;
    const selected = cleanAnswer(q, (attempt.answers || {})[id]);
    if (!selected.length || !isCorrect(q, selected)) { streak = 0; per[id] = 0; return; }
    streak++;
    best = Math.max(best, streak);
    const t = (attempt.question_times || {})[id];
    per[id] = questionPoints({
      marks: num(q.marks, 1),
      timeSec: t === null || t === undefined ? null : Math.max(0, num(t) - watchSeconds(q)),   // watching is free
      budgetSec: pointsTimeBudget(quiz, q, ids.length),
      streak,
      halved: !!(attempt.lifelines_used || {})[id],
    });
    points += per[id];
  });
  return { points, best_streak: best, per };
}

// Free-navigation modes: the phone reports seconds per question. They are
// scaled to add up to the duration the server measured, so the total can't be
// understated to farm speed bonuses. (Forward-only modes are timed by the
// server and skip this.)
export function normaliseTimes(questionIds, clientTimes, serverSeconds) {
  const raw = questionIds.map(id => Math.max(0, num((clientTimes || {})[id])));
  const sum = raw.reduce((a, b) => a + b, 0);
  const total = Math.max(0, num(serverSeconds));
  const out = {};
  questionIds.forEach((id, i) => {
    out[id] = round2(sum > 0 ? (raw[i] * total) / sum : total / (questionIds.length || 1));
  });
  return out;
}

// ── Windows, eligibility, timers ────────────────────────────────────────────

export function windowState(quiz, now = Date.now()) {
  if (!quiz || quiz.status === 'draft') return 'draft';
  const closes = toMs(quiz.closes_at);
  const opens = toMs(quiz.opens_at);
  if (quiz.status === 'closed' || quiz.archived || (closes !== null && now >= closes)) return 'closed';
  if (opens !== null && now < opens) return 'scheduled';
  return 'open';
}

export function isEligible(quiz, student) {
  const a = quiz.audience || {};
  const sid = String(student.student_id ?? '').trim();
  if (a.mode === 'students') return (a.student_ids || []).some(id => String(id).trim() === sid);
  // A chosen section may be limited to one session; a.session is the older,
  // one-for-all form of the same thing.
  const inSection = (a.sections || []).some(s => norm(s.class) === norm(student.class) && norm(s.section) === norm(student.section)
    && (!s.session || norm(s.session) === norm(student.session)));
  if (!inSection) return false;
  if (a.group && norm(a.group) !== norm(student.group)) return false;
  if (a.session && norm(a.session) !== norm(student.session)) return false;
  return true;
}

export function attemptsAllowed(quiz, studentId) {
  if (quiz.max_attempts === null || quiz.max_attempts === undefined) return Infinity;
  return Math.max(0, num(quiz.max_attempts, 1)) + Math.max(0, num((quiz.extra_attempts || {})[studentId]));
}

// Forward-only: a per-question timer, or instant feedback (answer, see the
// result, move on).
export function isSequential(quiz) {
  return quiz.timer_mode === 'per_question' || quiz.feedback_mode === 'instant';
}

export function effectiveDrawCount(quiz) {
  const m = num(quiz.question_count, (quiz.questions || []).filter(q => !q.voided).length);
  return num(quiz.draw_count) > 0 ? Math.min(num(quiz.draw_count), m) : m;
}

export function effectiveLimitSec(quiz) {
  if (quiz.timer_mode === 'quiz' && num(quiz.time_limit_min) > 0) return num(quiz.time_limit_min) * 60;
  if (quiz.timer_mode === 'per_question') {
    const live = (quiz.questions || []).filter(q => !q.voided);
    const each = live.length ? live.reduce((s, q) => s + questionSeconds(quiz, q), 0) / live.length : questionSeconds(quiz, null);
    return Math.round(effectiveDrawCount(quiz) * each);
  }
  return null;
}

// Overall deadline in epoch ms, or null when nothing limits the attempt.
export function computeDeadline(quiz, startMs, questionIds) {
  const closes = toMs(quiz.closes_at);
  let own = null;
  if (quiz.timer_mode === 'quiz' && num(quiz.time_limit_min) > 0) {
    own = startMs + INTRO_MS + num(quiz.time_limit_min) * 60000;
  } else if (quiz.timer_mode === 'per_question') {
    const byId = byQuestionId(quiz);
    own = (questionIds || []).reduce(
      (acc, id) => acc + questionSeconds(quiz, byId.get(id)) * 1000 + Q_GRACE_MS,
      startMs + INTRO_MS,
    );
  }
  if (own === null) return closes;
  return closes === null ? own : Math.min(own, closes);
}

export function isExpired(attempt, now = Date.now(), grace = GRACE_MS) {
  const d = toMs(attempt.deadline_at);
  return d !== null && now > d + grace;
}

// Per-question timer: the clock keeps running while the student is away.
// Returns the current position; `done` once every question's time has passed.
export function advanceQuestionClock(quiz, attempt, now = Date.now()) {
  const ids = attempt.question_ids || [];
  const byId = byQuestionId(quiz);
  const from = num(attempt.q_index);
  let i = from;
  let started = toMs(attempt.q_started_at) ?? toMs(attempt.started_at) ?? now;
  const times = { ...(attempt.question_times || {}) };
  while (i < ids.length) {
    const limit = questionSeconds(quiz, byId.get(ids[i]));
    if (now <= started + limit * 1000 + Q_GRACE_MS) break;
    times[ids[i]] = limit;
    started += limit * 1000;
    i++;
  }
  return {
    q_index: i, q_started_at: new Date(started).toISOString(), question_times: times,
    done: i >= ids.length, changed: i !== from,
  };
}

// Everything written when an attempt ends, whatever ended it (student submit,
// per-question clock, deadline, teacher closing the quiz).
export function finalizeAttempt(quiz, attempt, { now = Date.now(), status = 'submitted' } = {}) {
  const started = toMs(attempt.started_at) ?? now;
  const deadline = toMs(attempt.deadline_at);
  const end = deadline !== null ? Math.min(now, deadline) : now;
  const timeTaken = Math.max(0, Math.round((end - started - INTRO_MS) / 1000));
  const times = isSequential(quiz)
    ? { ...(attempt.question_times || {}) }
    : normaliseTimes(attempt.question_ids || [], attempt.question_times, timeTaken);
  return {
    status,
    submitted_at: new Date(end).toISOString(),
    time_taken_sec: timeTaken,
    question_times: times,
    ...rescoreAttempt(quiz, { ...attempt, question_times: times }),
  };
}

// Marks and points only (used again when a teacher corrects a key).
export function rescoreAttempt(quiz, attempt) {
  const g = gradeAttempt(quiz, attempt);
  const p = scorePoints(quiz, attempt);
  return {
    score: g.score, total: g.total, percent: g.percent,
    correct_count: g.correct_count, wrong_count: g.wrong_count, skipped_count: g.skipped_count,
    points: p.points, best_streak: p.best_streak,
    marks_earned: g.marks_earned, marks_lost: g.marks_lost,
  };
}

// ── Results ─────────────────────────────────────────────────────────────────

function pickAttempt(a) {
  return {
    score: num(a.score), total: num(a.total), percent: num(a.percent), points: num(a.points),
    time_taken_sec: num(a.time_taken_sec), correct_count: num(a.correct_count),
    wrong_count: num(a.wrong_count), skipped_count: num(a.skipped_count),
    best_streak: num(a.best_streak), submitted_at: a.submitted_at || null, attempt_no: a.attempt_no,
  };
}

// The result that counts for one student on one quiz.
export function countedResult(attempts, policy = 'best') {
  const done = (attempts || []).filter(isDone);
  if (!done.length) return null;
  let r;
  if (policy === 'latest') {
    r = pickAttempt(done.slice().sort((x, y) => num(y.attempt_no) - num(x.attempt_no))[0]);
  } else if (policy === 'average') {
    const avg = k => round2(done.reduce((s, a) => s + num(a[k]), 0) / done.length);
    r = {
      score: avg('score'), total: avg('total'), percent: avg('percent'), points: Math.round(avg('points')),
      time_taken_sec: Math.round(avg('time_taken_sec')), correct_count: avg('correct_count'),
      wrong_count: avg('wrong_count'), skipped_count: avg('skipped_count'),
      best_streak: Math.max(...done.map(a => num(a.best_streak))),
      submitted_at: done.map(a => a.submitted_at).filter(Boolean).sort().pop() || null,
      attempt_no: null,
    };
  } else {
    r = pickAttempt(done.slice().sort((x, y) =>
      num(y.percent) - num(x.percent) || num(y.points) - num(x.points) || num(x.time_taken_sec) - num(y.time_taken_sec))[0]);
  }
  r.attempts_used = attempts.length;
  return r;
}

// Competition ranking (1, 2, 2, 4). Ties on points/marks are split by time.
export function rankRows(rows, rankBy = 'points') {
  const key = r => rankBy === 'marks'
    ? [num(r.percent), -num(r.time_taken_sec)]
    : [num(r.points), num(r.percent), -num(r.time_taken_sec)];
  const sorted = rows.slice().sort((a, b) => {
    const ka = key(a), kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return 0;
  });
  let rank = 0, prev = null;
  return sorted.map((r, i) => {
    const k = key(r).join('|');
    if (k !== prev) { rank = i + 1; prev = k; }
    return { ...r, rank };
  });
}

export function resultVisible(quiz, now = Date.now()) {
  if (quiz.result_visibility === 'after_close') return windowState(quiz, now) === 'closed';
  if (quiz.result_visibility === 'manual') return !!quiz.results_released;
  return true;
}

// Correct answers never show while the student can still try again.
// `outOfTries`: every allowed attempt is used and none is still running.
// 'after_submit' means after the last try; closing the quiz ends all tries.
export function answersVisible(quiz, now = Date.now(), outOfTries = false) {
  if (!resultVisible(quiz, now)) return false;
  const closed = windowState(quiz, now) === 'closed';
  if (quiz.show_answers === 'after_submit') return closed || outOfTries;
  if (quiz.show_answers === 'after_close') return closed;
  return false;
}

export function leaderboardVisible(quiz, now = Date.now()) {
  return quiz.leaderboard !== 'off' && resultVisible(quiz, now);
}

export function participationState(view, attempts = [], now = Date.now()) {
  const live = attempts.some(a => a.status === 'in_progress' && !isExpired(a, now));
  let state;
  if (attempts.some(a => a.status === 'submitted')) state = 'finished';
  else if (live) state = 'in_progress';
  else if (attempts.length) state = 'timed_out';
  else if (view && view.first_opened_at) state = 'opened';
  else if (view && view.first_listed_at) state = 'seen';
  else state = 'not_seen';
  return { state, in_progress: live, total_time_sec: attempts.reduce((s, a) => s + num(a.time_taken_sec), 0) };
}

// XP, level and badges. entries: [{ quiz, attempts }] — pass only quizzes
// whose results the student is allowed to see.
export function profileFor(entries) {
  const finished = [];
  let bestStreak = 0, perfect = false, speedster = false, comeback = false, earlyBird = false;
  (entries || []).forEach(({ quiz, attempts }) => {
    const done = (attempts || []).filter(isDone).sort((a, b) => num(a.attempt_no) - num(b.attempt_no));
    if (!done.length) return;
    const counted = countedResult(attempts, quiz.score_policy);
    finished.push({ percent: counted.percent, points: counted.points, at: toMs(counted.submitted_at) || 0 });
    const limit = effectiveLimitSec(quiz);
    const openedAt = toMs(quiz.opens_at) ?? toMs(quiz.published_at);
    done.forEach((a, i) => {
      bestStreak = Math.max(bestStreak, num(a.best_streak));
      if (num(a.total) > 0 && num(a.percent) >= 100) perfect = true;
      if (i > 0 && num(a.percent) - num(done[i - 1].percent) >= 20) comeback = true;
      if (a.status !== 'submitted') return;
      if (limit && num(a.percent) >= 80 && num(a.time_taken_sec) < limit / 2) speedster = true;
      const at = toMs(a.submitted_at);
      if (openedAt !== null && at !== null && at >= openedAt && at - openedAt <= 3600000) earlyBird = true;
    });
  });
  finished.sort((a, b) => a.at - b.at);
  let run = 0, consistent = false;
  finished.forEach(f => { run = f.percent >= 70 ? run + 1 : 0; if (run >= 5) consistent = true; });

  const xp = finished.reduce((s, f) => s + f.points, 0);
  let index = 0;
  LEVELS.forEach((l, i) => { if (xp >= l.min) index = i; });
  const next = LEVELS[index + 1] || null;
  const earned = {
    first: finished.length >= 1, perfect, speedster,
    on_fire: bestStreak >= 5, unstoppable: bestStreak >= 10,
    comeback, early_bird: earlyBird, consistent, marathon: finished.length >= 10,
  };
  return {
    xp,
    level: { index, name: LEVELS[index].name, min: LEVELS[index].min, next: next ? next.min : null, next_name: next ? next.name : null },
    stats: {
      quizzes: finished.length,
      avg_percent: finished.length ? round2(finished.reduce((s, f) => s + f.percent, 0) / finished.length) : 0,
      best_streak: bestStreak,
    },
    badges: BADGES.map(b => ({ ...b, earned: !!earned[b.key] })),
  };
}

// ── Question bank reuse ─────────────────────────────────────────────────────

// Bank question ids sitting in a scheduled or open quiz, mapped to when they
// free up (null = that quiz has no closing time).
export function lockedBankIds(quizzes, now = Date.now()) {
  const map = new Map();
  (quizzes || []).forEach(z => {
    const state = windowState(z, now);
    if (state !== 'open' && state !== 'scheduled') return;
    const until = toMs(z.closes_at);
    (z.bank_ids || []).forEach(id => {
      const key = Number(id);
      if (!map.has(key)) map.set(key, until);
      else map.set(key, map.get(key) === null || until === null ? null : Math.max(map.get(key), until));
    });
  });
  return map;
}

// 'own'    : the viewer wrote it (always usable and editable)
// 'shared' : another teacher made it available and it is not in a live exam
// 'locked' : shared, but in a scheduled/open quiz right now (hidden from others)
// 'hidden' : not shared (or archived)
export function bankVisibility(question, viewerId, locked = new Map()) {
  if (String(question.created_by) === String(viewerId)) return 'own';
  // shared with everyone, or named in `shared_with` (teacher ids, set by the server)
  const named = Array.isArray(question.shared_with) && question.shared_with.map(String).includes(String(viewerId));
  if (!(question.is_shared || named) || question.archived) return 'hidden';
  return locked.has(Number(question.id)) ? 'locked' : 'shared';
}

// ── Two languages, one quiz (BV / EV) ───────────────────────────────────────
// A bank question and its translation ("twin") are linked in public.qbank_twins.
// A quiz question carries the twin as `alt`, with the twin's options relabelled
// to the question's own option ids, so grading, answers and attempts never
// change: only the words a student sees. Both repos use this file; keep them equal.

const sameText = (a, b) => norm(a).replace(/^class\s+/, '') === norm(b).replace(/^class\s+/, '');
const correctSpots = q => (q.options || []).map((o, i) => ((q.correct || []).includes(o.id) ? i : -1)).filter(i => i >= 0).join(',');

// Which language a student reads. The student's own Version cell wins; where it
// is blank the section tells (the school's rule: Nursery–Five A,B Bangla and
// C–E English; Six–Eight A–C Bangla and D,E English; Nine–Ten A, B, BS-B Bangla
// and C, D, BS-E English). Anything else: null, so the question stays as written.
export function studentVersion(student) {
  const own = versionOf(student?.version);
  if (own) return own;
  const cls = norm(student?.class).replace(/^class\s+/, '');
  const sec = String(student?.section ?? '').trim().toUpperCase();
  const rule = ['nursery', 'kg', 'one', 'two', 'three', 'four', 'five'].includes(cls) ? [['A', 'B'], ['C', 'D', 'E']]
    : ['six', 'seven', 'eight'].includes(cls) ? [['A', 'B', 'C'], ['D', 'E']]
    : ['nine', 'ten'].includes(cls) ? [['A', 'B', 'BS-B'], ['C', 'D', 'BS-E', 'BS-EV']] : null;
  if (!rule) return null;
  if (rule[0].includes(sec)) return 'Bangla Version';
  if (rule[1].includes(sec)) return 'English Version';
  return null;
}

// Why two bank questions cannot be twins, or null when they can.
export function twinProblem(a, b) {
  const va = versionOf(a?.version), vb = versionOf(b?.version);
  if (!va || !vb) return 'Both questions need a Version (Bangla or English).';
  if (va === vb) return 'Twins must be one Bangla Version and one English Version question.';
  if (!sameText(a.class_name, b.class_name) || !sameText(a.subject, b.subject)) return 'Twins must be in the same class and subject.';
  if ((a.type === 'multi') !== (b.type === 'multi')) return 'One allows several answers and the other only one.';
  const na = (a.options || []).length, nb = (b.options || []).length;
  if (na < 2 || na !== nb) return 'The two questions need the same number of options.';
  if (correctSpots(a) !== correctSpots(b) || !correctSpots(a)) return 'The correct answer is not in the same place in both (for example A in one and C in the other).';
  return null;
}

// The twin as stored inside a quiz question.
export function buildAlt(base, twin) {
  return {
    bank_id: Number(twin.id) || null,
    version: versionOf(twin.version),
    text: twin.text || '',
    image: twin.image || null,
    media: twin.media || null,
    explanation: twin.explanation || '',
    options: (twin.options || []).map((o, i) => ({ id: base.options[i].id, text: o.text || '', image: o.image || null })),
  };
}

// The question as this language's student should read it. `alt` never leaves.
export function localizeQuestion(q, version) {
  if (!q || !q.alt) return q;
  const { alt, ...rest } = q;
  if (!version || alt.version !== version || versionOf(q.version) === version) return rest;
  if ((alt.options || []).length !== (q.options || []).length) return rest;
  return {
    ...rest,
    text: alt.text || rest.text,
    image: alt.image || null,
    media: alt.media || null,
    explanation: alt.explanation || rest.explanation || '',
    options: q.options.map((o, i) => ({ ...o, text: alt.options[i].text || o.text, image: alt.options[i].image || null })),
  };
}

export const localizeQuiz = (quiz, version) => ({ ...quiz, questions: (quiz.questions || []).map(q => localizeQuestion(q, version)) });

// Likely twins among questions not yet linked: per teacher, class and subject, the
// English and Bangla ones in the order they were saved, lined up by what they
// have in common (kind, number of options, where the answer is). A person checks
// each one before it is linked.
export function suggestTwins(list) {
  const sig = q => `${q.type === 'multi' ? 'm' : 's'}|${(q.options || []).length}|${correctSpots(q)}|${q.image ? 1 : 0}`;
  const groups = new Map();
  (list || []).forEach(q => {
    const v = versionOf(q.version);
    if (!v) return;
    const key = [q.created_by, norm(q.class_name).replace(/^class\s+/, ''), norm(q.subject)].join('\u0001');
    if (!groups.has(key)) groups.set(key, { en: [], bn: [] });
    groups.get(key)[v === 'English Version' ? 'en' : 'bn'].push(q);
  });
  const out = [];
  groups.forEach(({ en, bn }) => {
    en.sort((a, b) => a.id - b.id); bn.sort((a, b) => a.id - b.id);
    if (!en.length || !bn.length || en.length * bn.length > 640000) return;
    const w = bn.length + 1;
    const t = new Uint16Array((en.length + 1) * w);
    for (let i = en.length - 1; i >= 0; i--) {
      for (let j = bn.length - 1; j >= 0; j--) {
        t[i * w + j] = sig(en[i]) === sig(bn[j]) ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < en.length && j < bn.length) {
      if (sig(en[i]) === sig(bn[j]) && t[i * w + j] === t[(i + 1) * w + j + 1] + 1) { out.push({ en_id: en[i].id, bn_id: bn[j].id }); i++; j++; }
      else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++;
      else j++;
    }
  });
  return out;
}
