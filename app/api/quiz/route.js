// Quizzes for students. The rules live in lib/quiz-core.mjs (shared with the
// teacher app). Every action needs the quiz pass issued at login, and the
// student is read from it — never from the request body. Answer keys leave
// this file only through feedback and review, as the quiz settings allow.
import { NextResponse } from 'next/server';
import * as Q from '../../../lib/quiz-core.mjs';
import { verifyStudyToken } from '../../../lib/quiz-token.mjs';

// Preview (a teacher or the Principal looking at a student's quizzes) is read only, and a quiz is not opened.
const PREVIEW_READ = new Set(['get_my_quizzes', 'get_quiz_result', 'get_quiz_leaderboard', 'get_my_quiz_profile']);
import { levelFor } from '../../../lib/xp-core.mjs';

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
// Instant feedback: the next question's clock starts after this long, which
// covers the time the feedback card is on screen.
const FEEDBACK_MS = 2500;

const META = 'id,title,quiz_type,subject,chapter,instructions,audience,question_count,total_marks,draw_count,opens_at,closes_at,published_at,timer_mode,time_limit_min,question_time_sec,max_attempts,extra_attempts,score_policy,negative_mark,option_labels,result_visibility,results_released,show_answers,leaderboard,rank_by,theme,feedback_mode,lifelines,status,archived,created_by_name';

class QuizError extends Error {
  constructor(message, status = 400, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function sb(path, { method = 'GET', body, prefer, range } = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      'Accept-Profile': 'student',
      'Content-Profile': 'student',
      Prefer: prefer || 'return=representation',
      ...(range ? { Range: range } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
    err.dbStatus = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : [];
}

async function sbAll(path) {
  const PAGE = 1000;
  let all = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await sb(path, { range: `${offset}-${offset + PAGE - 1}` });
    all = all.concat(page);
    if (page.length < PAGE) return all;
  }
}

const enc = encodeURIComponent;
const idList = ids => ids.map(Number).filter(Number.isInteger).join(',');
const posInt = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
const iso = ms => new Date(ms).toISOString();

async function loadStudent(studentId) {
  const [row] = await sb(`students_data?student_id=eq.${enc(studentId)}&select=student_id,student_name,class,section,roll,group,session,photo,version`);
  if (!row) throw new QuizError('Please sign in again.', 401, 'reauth');
  // the version they chose to read in Study Zone (public.study_prefs); none = their section's
  try {
    const res = await fetch(`${SB_URL}/rest/v1/study_prefs?audience=eq.student&user_id=eq.${enc(studentId)}&select=version`, {
      cache: 'no-store',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Accept-Profile': 'public' },
    });
    const [pref] = res.ok ? await res.json() : [];
    if (pref && pref.version) row.pref_version = pref.version;
  } catch { /* the section's version applies */ }
  return row;
}

async function loadQuiz(id, student) {
  const n = posInt(id);
  const [quiz] = n ? await sb(`quizzes?id=eq.${n}&select=*`) : [];
  if (!quiz || quiz.status === 'draft' || quiz.archived || !Q.isEligible(quiz, student)) {
    throw new QuizError('This quiz is not available to you.', 404);
  }
  return forLanguage(quiz, student);
}

// A quiz that carries both a Bangla and an English wording of its questions is
// read in the student's own language. Answers, option ids and marks do not change.
const forLanguage = (quiz, student) => Q.localizeQuiz(quiz, Q.versionOf(student.pref_version) || Q.studentVersion(student));

const myAttempts = (quizId, studentId) => sb(`quiz_attempts?quiz_id=eq.${quizId}&student_id=eq.${enc(studentId)}&select=*&order=attempt_no.asc`);

const questionMap = quiz => new Map((quiz.questions || []).map(q => [q.id, q]));

// ── Ending attempts ─────────────────────────────────────────────────────────

async function endAttempt(quiz, attempt, status, now = Date.now()) {
  const rows = await sb(`quiz_attempts?id=eq.${attempt.id}&status=eq.in_progress`, {
    method: 'PATCH',
    body: {
      answers: attempt.answers || {},
      focus_lost_count: attempt.focus_lost_count || 0,
      q_index: attempt.q_index || 0,
      last_saved_at: iso(now),
      ...Q.finalizeAttempt(quiz, attempt, { now, status }),
    },
  });
  // Someone else (a second tab, the teacher) may have ended it first.
  return rows[0] || (await sb(`quiz_attempts?id=eq.${attempt.id}&select=*`))[0];
}

// Brings a live attempt up to date: runs the per-question clock and ends the
// attempt if its time is over or the quiz has closed.
async function settle(quiz, attempt, now = Date.now()) {
  if (!attempt || attempt.status !== 'in_progress') return attempt;
  let current = attempt;
  let clockDone = false;
  if (quiz.timer_mode === 'per_question') {
    const clock = Q.advanceQuestionClock(quiz, attempt, now);
    current = { ...attempt, q_index: clock.q_index, q_started_at: clock.q_started_at, question_times: clock.question_times };
    clockDone = clock.done;
    if (clock.changed && !clock.done) {
      await sb(`quiz_attempts?id=eq.${attempt.id}&status=eq.in_progress&q_index=eq.${attempt.q_index || 0}`, {
        method: 'PATCH', body: { q_index: clock.q_index, q_started_at: clock.q_started_at, question_times: clock.question_times },
      });
    }
  }
  const closes = Q.toMs(quiz.closes_at);
  const over = quiz.status === 'closed' || quiz.archived || (closes !== null && now > closes + Q.GRACE_MS)
    || clockDone || Q.isExpired(current, now);
  return over ? endAttempt(quiz, current, 'auto_submitted', now) : current;
}

// ── What the phone gets ─────────────────────────────────────────────────────

const quizSettings = quiz => ({
  id: quiz.id,
  title: quiz.title,
  theme: quiz.theme,
  option_labels: quiz.option_labels,
  timer_mode: quiz.timer_mode,
  feedback_mode: quiz.feedback_mode,
  lifelines: quiz.lifelines || 0,
  negative_mark: Number(quiz.negative_mark) || 0,
  sequential: Q.isSequential(quiz),
});

function forStudent(quiz, attempt, id) {
  const q = questionMap(quiz).get(id);
  if (!q) return null;
  const out = Q.sanitizeQuestion(quiz, q, (attempt.option_orders || {})[id]);
  out.hidden = (attempt.lifelines_used || {})[id] || [];
  return out;
}

// Points and streak so far (shown while playing only with instant feedback,
// since they give away whether answers were right).
function running(quiz, attempt) {
  const done = (attempt.question_ids || []).slice(0, attempt.q_index || 0);
  const scored = Q.scorePoints(quiz, { ...attempt, question_ids: done });
  let streak = 0;
  for (const id of done.slice().reverse()) {
    if (!(scored.per[id] > 0)) break;
    streak++;
  }
  return { points: scored.points, streak };
}

function play(quiz, attempt, now = Date.now()) {
  const ids = attempt.question_ids || [];
  const sequential = Q.isSequential(quiz);
  const index = sequential ? Math.min(attempt.q_index || 0, ids.length - 1) : 0;
  const shown = sequential ? [ids[index]] : ids;
  let questionDeadline = null;
  if (quiz.timer_mode === 'per_question') {
    const q = questionMap(quiz).get(ids[index]);
    questionDeadline = iso((Q.toMs(attempt.q_started_at) ?? now) + Q.questionSeconds(quiz, q) * 1000);
  }
  return {
    state: 'playing',
    server_now: iso(now),
    quiz: quizSettings(quiz),
    attempt: {
      id: attempt.id,
      attempt_no: attempt.attempt_no,
      total: ids.length,
      index,
      started_at: attempt.started_at,
      deadline_at: attempt.deadline_at,
      question_started_at: attempt.q_started_at,
      question_deadline_at: questionDeadline,
      answers: attempt.answers || {},
      times: attempt.question_times || {},
      lifelines_left: Math.max(0, (quiz.lifelines || 0) - Object.keys(attempt.lifelines_used || {}).length),
      focus_lost_count: attempt.focus_lost_count || 0,
      ...(quiz.feedback_mode === 'instant' ? running(quiz, attempt) : {}),
    },
    questions: shown.map(id => forStudent(quiz, attempt, id)).filter(Boolean),
  };
}

// ── Results, ranks and profile ──────────────────────────────────────────────

async function standings(quiz) {
  const attempts = await sbAll(`quiz_attempts?quiz_id=eq.${quiz.id}&select=*&order=id.asc`);
  const byStudent = new Map();
  attempts.forEach(a => {
    if (!byStudent.has(a.student_id)) byStudent.set(a.student_id, []);
    byStudent.get(a.student_id).push(a);
  });
  const rows = [];
  byStudent.forEach((list, studentId) => {
    const counted = Q.countedResult(list, quiz.score_policy);
    if (counted) rows.push({ student_id: studentId, student_name: list[0].student_name, section: list[0].section, ...counted });
  });
  return Q.rankRows(rows, quiz.rank_by);
}

// XP and badges over every quiz whose result this student may already see.
async function profileEntries(student) {
  const attempts = await sbAll(`quiz_attempts?student_id=eq.${enc(student.student_id)}&select=*&order=id.asc`);
  const ids = idList([...new Set(attempts.map(a => a.quiz_id))]);
  const quizzes = ids ? await sb(`quizzes?id=in.(${ids})&select=${META}`) : [];
  return quizzes.filter(z => Q.resultVisible(z)).map(quiz => ({ quiz, attempts: attempts.filter(a => a.quiz_id === quiz.id) }));
}

function review(quiz, attempt) {
  const byId = questionMap(quiz);
  const graded = Q.gradeAttempt(quiz, attempt);
  const points = Q.scorePoints(quiz, attempt);
  return (attempt.question_ids || []).map(id => {
    const q = byId.get(id);
    if (!q) return null;
    return {
      ...Q.sanitizeQuestion(quiz, q, (attempt.option_orders || {})[id]),
      selected: Q.cleanAnswer(q, (attempt.answers || {})[id]),
      correct: q.correct || [],
      explanation: q.explanation || '',
      outcome: graded.per[id],
      points: points.per[id] || 0,
      time_sec_taken: (attempt.question_times || {})[id] ?? null,
    };
  }).filter(Boolean);
}

// What this attempt added to the XP jar (only the gain over an earlier best try).
async function xpGain(quiz, student, attempt) {
  try {
    const [rows, summary] = await Promise.all([
      sb(`xp_entries?student_id=eq.${enc(student.student_id)}&kind=eq.exam&ref=eq.${quiz.id}&select=xp,at`),
      sb('rpc/xp_summary', { method: 'POST', body: { p_student: student.student_id } }),
    ]);
    const row = rows.find(r => Date.parse(r.at) === Date.parse(attempt.submitted_at));
    const gained = row ? Number(row.xp) : 0;
    const total = Number(summary.total);
    const after = levelFor(total);
    return { xp_gained: gained, xp_total: total, level_up: after.number > levelFor(total - gained).number ? after.name : null };
  } catch (e) {
    console.error('quiz xp', e); // never lose a result over the jar
    return {};
  }
}

async function resultFor(quiz, student, { attemptId, celebrate = false } = {}) {
  const now = Date.now();
  const attempts = await myAttempts(quiz.id, student.student_id);
  const done = attempts.filter(a => a.status !== 'in_progress');
  if (!done.length) throw new QuizError('You have not finished this quiz yet.', 404);
  const latest = done[done.length - 1];
  const chosen = done.find(a => a.id === Number(attemptId)) || latest;
  const allowed = Q.attemptsAllowed(quiz, student.student_id);
  const base = {
    state: 'result',
    quiz: quizSettings(quiz),
    attempts_used: attempts.length,
    attempts_left: allowed === Infinity ? null : Math.max(0, allowed - attempts.length),
    can_retake: Q.windowState(quiz, now) === 'open' && attempts.length < allowed,
    score_policy: quiz.score_policy,
  };
  if (!Q.resultVisible(quiz, now)) {
    return {
      ...base,
      hidden: true,
      message: quiz.result_visibility === 'after_close' ? 'Your answers are in. The score appears when the quiz closes.' : 'Your answers are in. The score appears when your teacher releases it.',
      closes_at: quiz.closes_at,
    };
  }
  const summary = a => ({
    id: a.id, attempt_no: a.attempt_no, status: a.status, score: Number(a.score), total: Number(a.total), percent: Number(a.percent),
    points: a.points, best_streak: a.best_streak, correct: a.correct_count, wrong: a.wrong_count, skipped: a.skipped_count,
    time_taken_sec: a.time_taken_sec, submitted_at: a.submitted_at,
  });
  const out = {
    ...base,
    attempt: summary(chosen),
    attempts: done.map(summary),
    counted: Q.countedResult(attempts, quiz.score_policy),
    personal_best: done.length > 1 && done.slice(0, -1).every(a => Number(latest.percent) > Number(a.percent)),
    leaderboard: Q.leaderboardVisible(quiz, now),
    // Never while another try is possible, including one still running.
    answers_visible: Q.answersVisible(quiz, now, attempts.length >= allowed && done.length === attempts.length),
  };
  if (!out.answers_visible && quiz.show_answers !== 'never') {
    out.answers_note = quiz.show_answers === 'after_submit' && allowed !== Infinity && attempts.length < allowed
      ? 'Correct answers appear after your last try.'
      : 'Correct answers appear when the quiz closes.';
  }
  if (out.leaderboard) {
    const table = await standings(quiz);
    const mine = table.find(r => r.student_id === student.student_id);
    if (mine) { out.rank = mine.rank; out.ranked = table.length; }
  }
  if (out.answers_visible) out.review = review(quiz, chosen);
  if (celebrate) {
    // Badges and level that this attempt unlocked.
    const entries = await profileEntries(student);
    const after = Q.profileFor(entries);
    const before = Q.profileFor(entries.map(e => (e.quiz.id === quiz.id ? { ...e, attempts: e.attempts.filter(a => a.id !== latest.id) } : e)));
    const had = new Set(before.badges.filter(b => b.earned).map(b => b.key));
    out.new_badges = after.badges.filter(b => b.earned && !had.has(b.key));
    Object.assign(out, await xpGain(quiz, student, latest));
  }
  return out;
}

// ── Attempt actions ─────────────────────────────────────────────────────────

// The caller's own attempt with its quiz, brought up to date.
async function loadAttempt(attemptId, student) {
  const n = posInt(attemptId);
  const [attempt] = n ? await sb(`quiz_attempts?id=eq.${n}&student_id=eq.${enc(student.student_id)}&select=*`) : [];
  if (!attempt) throw new QuizError('That attempt was not found.', 404);
  const [quiz] = await sb(`quizzes?id=eq.${attempt.quiz_id}&select=*`);
  if (!quiz) throw new QuizError('This quiz is no longer available.', 404);
  const before = attempt.q_index || 0;
  const current = await settle(quiz, attempt);
  return { quiz: forLanguage(quiz, student), attempt: current, moved: current.status === 'in_progress' && (current.q_index || 0) !== before };
}

const ended = async (quiz, student, extra = {}) => ({ ...(await resultFor(quiz, student, { celebrate: true })), ...extra });

const focusCount = (attempt, v) => Math.max(attempt.focus_lost_count || 0, Math.min(999, Math.max(0, Math.floor(Number(v) || 0))));

// Answers and times a phone sends for a free-navigation attempt.
function merge(quiz, attempt, payload) {
  const byId = questionMap(quiz);
  const answers = { ...(attempt.answers || {}) };
  const times = { ...(attempt.question_times || {}) };
  for (const id of attempt.question_ids || []) {
    const q = byId.get(id);
    if (!q) continue;
    if (payload.answers && Object.prototype.hasOwnProperty.call(payload.answers, id)) {
      const hidden = new Set((attempt.lifelines_used || {})[id] || []);
      answers[id] = Q.cleanAnswer(q, payload.answers[id]).filter(o => !hidden.has(o));
    }
    const t = Number(payload.times?.[id]);
    if (Number.isFinite(t) && t >= 0) times[id] = Math.min(86400, Math.round(t * 10) / 10);
  }
  return { answers, question_times: times };
}

// Forward-only modes: locks the current question's answer and moves on. The
// server does the timing.
async function lockCurrent(quiz, attempt, payload, now, nextStartMs) {
  const ids = attempt.question_ids || [];
  const index = attempt.q_index || 0;
  const id = ids[index];
  const q = questionMap(quiz).get(id);
  if (!q || String(payload.question_id) !== id) return null;
  const started = Q.toMs(attempt.q_started_at) ?? Q.toMs(attempt.started_at) ?? now;
  const limit = quiz.timer_mode === 'per_question' ? Q.questionSeconds(quiz, q) : null;
  const elapsed = Math.max(0, (now - started) / 1000);
  const hidden = new Set((attempt.lifelines_used || {})[id] || []);
  const answer = Q.cleanAnswer(q, payload.answer).filter(o => !hidden.has(o));
  const next = {
    ...attempt,
    answers: { ...(attempt.answers || {}), [id]: answer },
    question_times: { ...(attempt.question_times || {}), [id]: Math.round((limit === null ? elapsed : Math.min(elapsed, limit)) * 10) / 10 },
    q_index: index + 1,
    q_started_at: iso(nextStartMs),
    focus_lost_count: focusCount(attempt, payload.focus_lost),
  };
  if (next.q_index >= ids.length) return { done: true, attempt: next, question: q, answer };
  const rows = await sb(`quiz_attempts?id=eq.${attempt.id}&status=eq.in_progress&q_index=eq.${index}`, {
    method: 'PATCH',
    body: { answers: next.answers, question_times: next.question_times, q_index: next.q_index, q_started_at: next.q_started_at, focus_lost_count: next.focus_lost_count, last_saved_at: iso(now) },
  });
  if (!rows[0]) return null; // already moved on
  return { done: false, attempt: rows[0], question: q, answer };
}

const ACTIONS = {
  async get_my_quizzes(payload, student) {
    const now = Date.now();
    const [all, attempts] = await Promise.all([
      sbAll(`quizzes?kind=eq.quiz&status=in.(published,closed)&archived=eq.false&select=${META}&order=id.desc`),
      sbAll(`quiz_attempts?student_id=eq.${enc(student.student_id)}&select=*&order=id.asc`),
    ]);
    const mine = all.filter(z => Q.isEligible(z, student));

    // Close off anything left running past its time.
    const stale = attempts.filter(a => a.status === 'in_progress');
    for (const attempt of stale) {
      const [quiz] = await sb(`quizzes?id=eq.${attempt.quiz_id}&select=*`);
      if (quiz) Object.assign(attempt, await settle(quiz, attempt, now));
    }

    const cards = mine.map(quiz => {
      const list = attempts.filter(a => a.quiz_id === quiz.id);
      const state = Q.windowState(quiz, now);
      const allowed = Q.attemptsAllowed(quiz, student.student_id);
      const live = list.some(a => a.status === 'in_progress');
      const done = list.filter(a => a.status !== 'in_progress');
      const counted = done.length && Q.resultVisible(quiz, now) ? Q.countedResult(list, quiz.score_policy) : null;
      return {
        id: quiz.id,
        title: quiz.title,
        quiz_type: quiz.quiz_type,
        subject: quiz.subject,
        chapter: quiz.chapter,
        theme: quiz.theme,
        teacher: quiz.created_by_name,
        state,
        opens_at: quiz.opens_at,
        closes_at: quiz.closes_at,
        questions: Q.effectiveDrawCount(quiz),
        timer_mode: quiz.timer_mode,
        time_limit_min: quiz.time_limit_min,
        attempts_used: list.length,
        attempts_allowed: allowed === Infinity ? null : allowed,
        in_progress: live,
        finished: done.length > 0,
        can_start: state === 'open' && (live || list.length < allowed),
        my_result: counted && { percent: counted.percent, score: counted.score, total: counted.total, points: counted.points },
      };
    });

    const seen = mine.filter(z => Q.windowState(z, now) !== 'closed');
    if (seen.length && !student.preview) {
      await sb('quiz_views?on_conflict=quiz_id,student_id', {
        method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
        body: seen.map(z => ({ quiz_id: z.id, student_id: student.student_id, first_listed_at: iso(now) })),
      });
    }

    const open = cards.filter(c => c.state === 'open' && (c.can_start));
    const todo = open.filter(c => !c.finished || c.in_progress);
    const byClosing = (a, b) => (Q.toMs(a.closes_at) ?? Infinity) - (Q.toMs(b.closes_at) ?? Infinity);
    return {
      server_now: iso(now),
      open: [...todo.sort(byClosing), ...open.filter(c => !todo.includes(c)).sort(byClosing)],
      upcoming: cards.filter(c => c.state === 'scheduled').sort((a, b) => Q.toMs(a.opens_at) - Q.toMs(b.opens_at)),
      done: cards.filter(c => c.finished && !open.includes(c) && c.state !== 'scheduled').slice(0, 60),
      missed: cards.filter(c => c.state === 'closed' && !c.finished).slice(0, 10),
      waiting: todo.length,
    };
  },

  async open_quiz(payload, student) {
    const quiz = await loadQuiz(payload.quiz_id, student);
    const now = Date.now();
    const [view] = await sb(`quiz_views?quiz_id=eq.${quiz.id}&student_id=eq.${enc(student.student_id)}&select=*`);
    if (view) {
      await sb(`quiz_views?quiz_id=eq.${quiz.id}&student_id=eq.${enc(student.student_id)}`, {
        method: 'PATCH', body: { first_opened_at: view.first_opened_at || iso(now), last_opened_at: iso(now), open_count: (view.open_count || 0) + 1 },
      });
    } else {
      await sb('quiz_views?on_conflict=quiz_id,student_id', {
        method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
        body: { quiz_id: quiz.id, student_id: student.student_id, first_listed_at: iso(now), first_opened_at: iso(now), last_opened_at: iso(now), open_count: 1 },
      });
    }
    let attempts = await myAttempts(quiz.id, student.student_id);
    attempts = await Promise.all(attempts.map(a => settle(quiz, a, now)));
    const state = Q.windowState(quiz, now);
    const allowed = Q.attemptsAllowed(quiz, student.student_id);
    const live = attempts.find(a => a.status === 'in_progress');
    const done = attempts.filter(a => a.status !== 'in_progress');
    const pool = (quiz.questions || []).filter(q => !q.voided);
    const counted = done.length && Q.resultVisible(quiz, now) ? Q.countedResult(attempts, quiz.score_policy) : null;
    return {
      server_now: iso(now),
      quiz: {
        ...quizSettings(quiz),
        quiz_type: quiz.quiz_type,
        subject: quiz.subject,
        chapter: quiz.chapter,
        instructions: quiz.instructions,
        teacher: quiz.created_by_name,
        questions: Q.effectiveDrawCount(quiz),
        pool: pool.length,
        total_marks: Q.effectiveDrawCount(quiz) === pool.length ? Number(quiz.total_marks) : null,
        time_limit_min: quiz.time_limit_min,
        question_time_sec: quiz.question_time_sec,
        opens_at: quiz.opens_at,
        closes_at: quiz.closes_at,
        score_policy: quiz.score_policy,
        leaderboard: quiz.leaderboard,
        result_visibility: quiz.result_visibility,
        has_video: pool.some(q => q.media),
      },
      state,
      attempts_used: attempts.length,
      attempts_allowed: allowed === Infinity ? null : allowed,
      in_progress: !!live,
      finished: done.length > 0,
      can_start: state === 'open' && (!!live || attempts.length < allowed),
      my_result: counted && { percent: counted.percent, score: counted.score, total: counted.total, points: counted.points },
      leaderboard_visible: done.length > 0 && Q.leaderboardVisible(quiz, now),
    };
  },

  async start_quiz(payload, student) {
    const quiz = await loadQuiz(payload.quiz_id, student);
    const now = Date.now();
    const state = Q.windowState(quiz, now);
    let attempts = await myAttempts(quiz.id, student.student_id);
    attempts = await Promise.all(attempts.map(a => settle(quiz, a, now)));
    const live = attempts.find(a => a.status === 'in_progress');
    if (live) return { ...play(quiz, live, now), resumed: true };
    if (state === 'scheduled') throw new QuizError('This quiz has not started yet.', 409, 'not_open');
    if (state !== 'open') throw new QuizError('This quiz is closed.', 409, 'closed');
    if (attempts.length >= Q.attemptsAllowed(quiz, student.student_id)) throw new QuizError('You have used all your attempts.', 409, 'no_attempts');

    const drawn = Q.drawQuestions(quiz, attempts);
    if (!drawn.question_ids.length) throw new QuizError('This quiz has no questions.', 409);
    const deadline = Q.computeDeadline(quiz, now, drawn.question_ids);
    try {
      const [attempt] = await sb('quiz_attempts', {
        method: 'POST',
        body: {
          quiz_id: quiz.id,
          student_id: student.student_id,
          attempt_no: attempts.reduce((m, a) => Math.max(m, a.attempt_no), 0) + 1,
          student_name: student.student_name || '',
          class: student.class || '',
          section: student.section || '',
          roll: String(student.roll ?? ''),
          group: student.group || '',
          session: student.session || '',
          ...drawn,
          started_at: iso(now),
          deadline_at: deadline === null ? null : iso(deadline),
          q_index: 0,
          q_started_at: iso(now + Q.INTRO_MS),
          status: 'in_progress',
        },
      });
      return { ...play(quiz, attempt, now), resumed: false };
    } catch (err) {
      if (err.dbStatus !== 409) throw err;
      // Two taps at once: carry on with the attempt that won.
      const winner = (await myAttempts(quiz.id, student.student_id)).find(a => a.status === 'in_progress');
      if (!winner) throw new QuizError('Could not start. Please try again.', 409);
      return { ...play(quiz, winner, now), resumed: true };
    }
  },

  // Autosave. Forward-only modes record only the left-the-screen count here.
  async save_quiz_progress(payload, student) {
    const { quiz, attempt, moved } = await loadAttempt(payload.attempt_id, student);
    if (attempt.status !== 'in_progress') return ended(quiz, student, { ended: true });
    const now = Date.now();
    const patch = { focus_lost_count: focusCount(attempt, payload.focus_lost), last_saved_at: iso(now) };
    if (!Q.isSequential(quiz)) Object.assign(patch, merge(quiz, attempt, payload));
    await sb(`quiz_attempts?id=eq.${attempt.id}&status=eq.in_progress`, { method: 'PATCH', body: patch });
    return moved ? play(quiz, { ...attempt, ...patch }, now) : { state: 'saved', server_now: iso(now) };
  },

  async advance_question(payload, student) {
    const { quiz, attempt } = await loadAttempt(payload.attempt_id, student);
    if (attempt.status !== 'in_progress') return ended(quiz, student, { ended: true });
    if (!Q.isSequential(quiz) || quiz.feedback_mode === 'instant') throw new QuizError('Not available for this quiz.');
    const now = Date.now();
    const locked = await lockCurrent(quiz, attempt, payload, now, now);
    if (!locked) return play(quiz, (await loadAttempt(payload.attempt_id, student)).attempt, now);
    if (!locked.done) return play(quiz, locked.attempt, now);
    await endAttempt(quiz, locked.attempt, 'submitted', now);
    return ended(quiz, student);
  },

  // Instant feedback: marks the current question and moves on.
  async check_answer(payload, student) {
    const { quiz, attempt } = await loadAttempt(payload.attempt_id, student);
    if (attempt.status !== 'in_progress') return ended(quiz, student, { ended: true });
    if (quiz.feedback_mode !== 'instant') throw new QuizError('Not available for this quiz.');
    const now = Date.now();
    const locked = await lockCurrent(quiz, attempt, payload, now, now + FEEDBACK_MS);
    if (!locked) return play(quiz, (await loadAttempt(payload.attempt_id, student)).attempt, now);
    const { question, answer } = locked;
    const upto = { ...locked.attempt };
    const so = running(quiz, upto);
    // Right or wrong at once; the answer itself only on the last try.
    const reveal = Q.answersVisible(quiz, now, attempt.attempt_no >= Q.attemptsAllowed(quiz, student.student_id));
    const feedback = {
      correct: !question.voided && Q.isCorrect(question, answer),
      ...(reveal ? { correct_ids: question.correct || [], explanation: question.explanation || '' } : {}),
      selected: answer,
      gained: Q.scorePoints(quiz, { ...upto, question_ids: upto.question_ids.slice(0, upto.q_index) }).per[question.id] || 0,
      points: so.points,
      streak: so.streak,
    };
    if (!locked.done) return { ...play(quiz, locked.attempt, now), feedback };
    await endAttempt(quiz, locked.attempt, 'submitted', now);
    return { ...(await ended(quiz, student)), feedback };
  },

  async use_fifty_fifty(payload, student) {
    const { quiz, attempt } = await loadAttempt(payload.attempt_id, student);
    if (attempt.status !== 'in_progress') return ended(quiz, student, { ended: true });
    const id = String(payload.question_id || '');
    const ids = attempt.question_ids || [];
    const q = questionMap(quiz).get(id);
    if (!q || !ids.includes(id) || (Q.isSequential(quiz) && ids[attempt.q_index || 0] !== id)) throw new QuizError('That question is not open.');
    const used = attempt.lifelines_used || {};
    if (used[id]) return { state: 'lifeline', question_id: id, hidden: used[id], lifelines_left: (quiz.lifelines || 0) - Object.keys(used).length };
    if (Object.keys(used).length >= (quiz.lifelines || 0)) throw new QuizError('No lifelines left.');
    const wrong = (q.options || []).map(o => o.id).filter(o => !(q.correct || []).includes(o));
    // Half of the wrong options, rounded up (two of the usual three), but one
    // wrong option always stays or the answer would simply be given away.
    const take = Math.min(Math.ceil(wrong.length / 2), wrong.length - 1);
    if ((q.options || []).length < 3 || take < 1) throw new QuizError('50:50 cannot be used on this question.');
    const hidden = Q.shuffle(wrong).slice(0, take);
    const next = { ...used, [id]: hidden };
    const answers = { ...(attempt.answers || {}) };
    if (answers[id]) answers[id] = answers[id].filter(o => !hidden.includes(o));
    await sb(`quiz_attempts?id=eq.${attempt.id}&status=eq.in_progress`, { method: 'PATCH', body: { lifelines_used: next, answers } });
    return { state: 'lifeline', question_id: id, hidden, lifelines_left: (quiz.lifelines || 0) - Object.keys(next).length };
  },

  async submit_quiz(payload, student) {
    const { quiz, attempt } = await loadAttempt(payload.attempt_id, student);
    if (attempt.status === 'in_progress') {
      const now = Date.now();
      // Past the deadline (beyond the grace) settle() has already ended it
      // with the last autosave, so what arrives here is in time.
      const final = {
        ...attempt,
        ...(Q.isSequential(quiz) ? {} : merge(quiz, attempt, payload)),
        focus_lost_count: focusCount(attempt, payload.focus_lost),
      };
      await endAttempt(quiz, final, 'submitted', now);
    }
    return ended(quiz, student);
  },

  async get_quiz_result(payload, student) {
    const quiz = await loadQuiz(payload.quiz_id, student);
    for (const attempt of await myAttempts(quiz.id, student.student_id)) await settle(quiz, attempt);
    return resultFor(quiz, student, { attemptId: payload.attempt_id });
  },

  async get_quiz_leaderboard(payload, student) {
    const quiz = await loadQuiz(payload.quiz_id, student);
    if (!Q.leaderboardVisible(quiz)) throw new QuizError('The leaderboard is not available for this quiz.', 403);
    const table = await standings(quiz);
    const mine = table.find(r => r.student_id === student.student_id) || null;
    // Seeing the others is for those who have taken it, or once it is over.
    if (!mine && Q.windowState(quiz) !== 'closed') throw new QuizError('Finish the quiz to see the leaderboard.', 403);
    const shown = quiz.leaderboard === 'top10' ? table.filter(r => r.rank <= 10) : table;
    // a picture for every name listed, the caller's own row included
    const ids = [...new Set([...shown.map(r => r.student_id), student.student_id])];
    const photos = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      const list = ids.slice(i, i + 100).map(v => enc(`"${v.replace(/["\\]/g, '\\$&')}"`)).join(',');
      (await sb(`students_data?student_id=in.(${list})&select=student_id,photo`)).forEach(r => photos.set(r.student_id, r.photo));
    }
    const row = r => ({
      rank: r.rank, name: r.student_name, section: r.section, points: r.points, percent: r.percent,
      time_taken_sec: r.time_taken_sec, me: r.student_id === student.student_id, photo: photos.get(r.student_id) || null,
    });
    return {
      quiz: quizSettings(quiz),
      rank_by: quiz.rank_by,
      live: Q.windowState(quiz) === 'open',
      total: table.length,
      rows: shown.map(row),
      me: mine && !shown.includes(mine) ? row(mine) : null,
    };
  },

  async get_my_quiz_profile(payload, student) {
    return Q.profileFor(await profileEntries(student));
  },
};

export async function POST(req) {
  try {
    const { action, token, payload = {} } = await req.json().catch(() => ({}));
    const handler = Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : null;
    if (!handler) throw new QuizError('Unknown action.');
    const pass = verifyStudyToken(token);
    if (!pass) throw new QuizError('Please sign in again.', 401, 'reauth');
    if (pass.preview && !PREVIEW_READ.has(action)) throw new QuizError('Preview only: nothing is saved.', 400);
    const student = await loadStudent(pass.id);
    if (pass.preview) student.preview = true;
    return NextResponse.json({ result: 'success', ...(await handler(payload || {}, student)) });
  } catch (err) {
    if (err instanceof QuizError) return NextResponse.json({ result: 'error', message: err.message, code: err.code }, { status: err.status });
    console.error('quiz api:', err);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
