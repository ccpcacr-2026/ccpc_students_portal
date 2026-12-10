// Sample data for index.html?quiz_demo=1. Stands in for /api/quiz in the
// browser: no login, nothing saved, and it is never used otherwise.
(function () {
  'use strict';
  const opts = list => list.map((text, i) => ({ id: 'abcdef'[i], text, image: null }));
  const item = (id, text, list, correct, explanation, type) => ({ id, text, options: opts(list), correct, explanation, type: type || 'single', marks: type === 'multi' ? 2 : 1, image: null, media: null });

  const QUIZZES = {
    1: {
      id: 1, title: 'Solar system warm-up', theme: 'galaxy', quiz_type: 'preparatory', subject: 'Science', chapter: 'Space',
      timer_mode: 'per_question', question_time_sec: 20, feedback_mode: 'instant', lifelines: 1, option_labels: 'ABCD', negative_mark: 0,
      questions: [
        item('d1', 'Which planet is closest to the Sun?', ['Venus', 'Mercury', 'Earth', 'Mars'], ['b'], 'Mercury orbits nearest to the Sun.'),
        item('d2', 'কোন গ্রহকে লাল গ্রহ বলা হয়?', ['মঙ্গল', 'বৃহস্পতি', 'শনি', 'শুক্র'], ['a'], 'মঙ্গলের মাটিতে প্রচুর লোহার অক্সাইড আছে।'),
        item('d3', 'Which of these are gas giants?', ['Jupiter', 'Mars', 'Saturn', 'Mercury'], ['a', 'c'], 'Jupiter and Saturn are mostly hydrogen and helium.', 'multi'),
        item('d4', 'The Moon makes its own light.', ['True', 'False'], ['b'], 'It reflects sunlight.'),
      ],
    },
    2: {
      id: 2, title: 'Quick maths check', theme: 'sunset', quiz_type: 'post_lesson', subject: 'Mathematics', chapter: 'Numbers',
      timer_mode: 'quiz', time_limit_min: 2, feedback_mode: 'end', lifelines: 0, option_labels: 'ABCD', negative_mark: 0,
      questions: [
        item('m1', 'What is 7 × 8?', ['54', '56', '64', '48'], ['b'], '7 × 8 = 56.'),
        item('m2', 'Which numbers are prime?', ['2', '9', '11', '15'], ['a', 'c'], '9 = 3 × 3 and 15 = 3 × 5.', 'multi'),
        item('m3', 'The square root of 144 is', ['10', '11', '12', '14'], ['c'], '12 × 12 = 144.'),
        item('m4', 'A triangle with all sides equal is called', ['Isosceles', 'Scalene', 'Equilateral', 'Right-angled'], ['c'], 'Equi-lateral means equal sides.'),
        item('m5', 'What is 15% of 200?', ['15', '30', '45', '20'], ['b'], '0.15 × 200 = 30.'),
      ],
    },
  };
  const sequential = z => z.timer_mode === 'per_question' || z.feedback_mode === 'instant';
  const iso = ms => new Date(ms).toISOString();
  const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  const results = {};
  let game = null;

  const settings = z => ({ id: z.id, title: z.title, theme: z.theme, option_labels: z.option_labels, timer_mode: z.timer_mode, feedback_mode: z.feedback_mode, lifelines: z.lifelines, negative_mark: z.negative_mark, sequential: sequential(z) });
  const shown = (z, q) => ({ id: q.id, type: q.type, text: q.text, image: null, media: null, marks: q.marks, time_sec: z.question_time_sec || 30, options: q.options, hidden: game.hidden[q.id] || [] });

  function play() {
    const z = game.quiz;
    const q = z.questions[game.index];
    return {
      result: 'success', state: 'playing', server_now: iso(Date.now()), quiz: settings(z),
      attempt: {
        id: game.id, attempt_no: 1, total: z.questions.length, index: sequential(z) ? game.index : 0,
        started_at: iso(game.started), deadline_at: z.timer_mode === 'quiz' ? iso(game.started + 3000 + z.time_limit_min * 60000) : null,
        question_deadline_at: z.timer_mode === 'per_question' ? iso(game.questionStarted + z.question_time_sec * 1000) : null,
        answers: game.answers, times: {}, lifelines_left: z.lifelines - Object.keys(game.hidden).length, focus_lost_count: 0,
        points: game.points, streak: game.streak,
      },
      questions: sequential(z) ? [shown(z, q)] : z.questions.map(x => shown(z, x)),
    };
  }

  function mark(q) {
    const picked = game.answers[q.id] || [];
    const right = same(picked, q.correct);
    game.streak = right ? game.streak + 1 : 0;
    game.best = Math.max(game.best, game.streak);
    const gained = right ? Math.round(130 * q.marks * (game.hidden[q.id] ? 0.5 : 1)) : 0;
    game.points += gained;
    return { picked, right, gained };
  }

  function finish() {
    const z = game.quiz;
    let score = 0, total = 0, correct = 0, wrong = 0, skipped = 0;
    if (!sequential(z)) { game.points = 0; game.streak = 0; game.best = 0; }
    const review = z.questions.map(q => {
      const m = sequential(z) ? { picked: game.answers[q.id] || [], right: same(game.answers[q.id] || [], q.correct), gained: 0 } : mark(q);
      total += q.marks;
      if (!m.picked.length) skipped++;
      else if (m.right) { correct++; score += game.hidden[q.id] ? q.marks / 2 : q.marks; } else wrong++;
      return { ...shown(z, q), selected: m.picked, correct: q.correct, explanation: q.explanation, outcome: !m.picked.length ? 'skipped' : m.right ? 'correct' : 'wrong', points: m.gained };
    });
    const attempt = { id: game.id, attempt_no: 1, status: 'submitted', score, total, percent: (score / total) * 100, points: game.points, best_streak: game.best, correct, wrong, skipped, time_taken_sec: Math.max(1, Math.round((Date.now() - game.started) / 1000) - 3), submitted_at: iso(Date.now()) };
    results[z.id] = {
      result: 'success', state: 'result', quiz: settings(z), attempt, attempts: [attempt], counted: attempt, attempts_used: 1, attempts_left: 0,
      can_retake: false, score_policy: 'best', leaderboard: true, rank: attempt.percent >= 80 ? 1 : 3, ranked: 8, answers_visible: true, review,
      new_badges: attempt.percent === 100 ? [{ key: 'perfect', label: 'Perfect Score' }] : [{ key: 'first', label: 'First Quiz' }],
    };
    game = null;
    return results[z.id];
  }

  const card = z => ({
    id: z.id, title: z.title, quiz_type: z.quiz_type, subject: z.subject, chapter: z.chapter, theme: z.theme, teacher: 'Demo teacher',
    state: 'open', closes_at: iso(Date.now() + 2 * 86400000), questions: z.questions.length, timer_mode: z.timer_mode, time_limit_min: z.time_limit_min,
    in_progress: false, finished: !!results[z.id], can_start: true,
    my_result: results[z.id] ? { percent: results[z.id].attempt.percent } : null,
  });

  // Sample XP jar and ranks for the Study Zone.
  window.CCPCStudyDemo = async action => {
    if (action === 'get_xp') {
      return {
        result: 'success', total: 1840, month: 420, level: { number: 3, name: 'Scholar', from: 1000, next: 2500, next_name: 'Ace', progress: 56 },
        rules: [{ key: 'exam_mark', label: 'Each quiz mark you earn', xp: 10 }, { key: 'exam_negative', label: 'Each negative mark you lose', xp: -5 }],
        recent: [{ kind: 'exam', xp: 50, title: 'Solar system warm-up' }],
      };
    }
    if (action === 'get_winners') return { result: 'success', months: [{ month: '2026-11', winners: [{ place: 1, name: 'Sample Student', class: 'Nine', section: 'A', xp: 900 }] }] };
    const names = ['Sample Student', 'Demo Learner', 'You', 'Test Pupil', 'Practice Kid'];
    return {
      result: 'success', size: 42, wing: 'School', me: { place: 3, xp: 1840 },
      top: names.map((name, i) => ({ place: i + 1, name, class: 'Nine', section: 'A', xp: [2600, 2100, 1840, 900, 400][i], me: name === 'You', photo: null })),
    };
  };

  window.CCPCQuizDemo = async (action, payload) => {
    const ok = data => ({ result: 'success', ...data });
    const z = QUIZZES[payload.quiz_id];
    switch (action) {
      case 'get_my_quizzes':
        return ok({
          server_now: iso(Date.now()), open: [card(QUIZZES[1]), card(QUIZZES[2])],
          upcoming: [{ ...card(QUIZZES[2]), id: 3, title: 'Friday revision', theme: 'forest', state: 'scheduled', opens_at: iso(Date.now() + 5400000), can_start: false, finished: false, my_result: null }],
          done: [], missed: [], waiting: 2,
        });
      case 'get_my_quiz_profile':
        return ok({
          xp: 1840, level: { index: 1, name: 'Explorer', min: 1000, next: 3000, next_name: 'Scholar' }, stats: { quizzes: 4, avg_percent: 78, best_streak: 6 },
          badges: [['first', 'First Quiz', true], ['perfect', 'Perfect Score', false], ['speedster', 'Speedster', false], ['on_fire', 'On Fire', true], ['comeback', 'Comeback', false], ['consistent', 'Consistent', false]]
            .map(([key, label, earned]) => ({ key, label, earned, hint: 'Sample badge' })),
        });
      case 'open_quiz': {
        if (!z) return { result: 'error', message: 'This one has not started yet.' };
        return ok({
          server_now: iso(Date.now()),
          quiz: { ...settings(z), quiz_type: z.quiz_type, subject: z.subject, chapter: z.chapter, instructions: 'This is a sample. Try everything!', teacher: 'Demo teacher', questions: z.questions.length, total_marks: z.questions.reduce((s, q) => s + q.marks, 0), time_limit_min: z.time_limit_min, question_time_sec: z.question_time_sec, closes_at: iso(Date.now() + 2 * 86400000), score_policy: 'best' },
          state: 'open', attempts_used: 0, attempts_allowed: null, in_progress: false, finished: !!results[z.id], can_start: true, leaderboard_visible: !!results[z.id],
        });
      }
      case 'start_quiz':
        game = { id: Date.now(), quiz: z, index: 0, answers: {}, hidden: {}, points: 0, streak: 0, best: 0, started: Date.now(), questionStarted: Date.now() + 3000 };
        return { ...play(), resumed: false };
      case 'save_quiz_progress':
        if (payload.answers && game) Object.assign(game.answers, payload.answers);
        return ok({ state: 'saved' });
      case 'use_fifty_fifty': {
        const q = game.quiz.questions[game.index];
        game.hidden[q.id] = q.options.map(o => o.id).filter(id => !q.correct.includes(id)).slice(0, 2);
        return ok({ state: 'lifeline', question_id: q.id, hidden: game.hidden[q.id], lifelines_left: 0 });
      }
      case 'check_answer':
      case 'advance_question': {
        const q = game.quiz.questions[game.index];
        game.answers[q.id] = payload.answer || [];
        const m = mark(q);
        const feedback = action === 'check_answer' ? { correct: m.right, correct_ids: q.correct, selected: m.picked, explanation: q.explanation, gained: m.gained, points: game.points, streak: game.streak } : undefined;
        game.index++;
        if (game.index >= game.quiz.questions.length) return { ...finish(), feedback };
        game.questionStarted = Date.now() + (feedback ? 2500 : 0);
        return { ...play(), feedback };
      }
      case 'submit_quiz':
        Object.assign(game.answers, payload.answers);
        return finish();
      case 'get_quiz_result':
        return results[payload.quiz_id] || { result: 'error', message: 'Play it first.' };
      case 'get_quiz_leaderboard': {
        const mine = results[payload.quiz_id];
        const names = [['Nusrat Jahan', 96], ['Tanvir Hasan', 90], ['Salma Khatun', 84], ['Rahim Uddin', 72], ['Mitu Akter', 60]];
        const rows = names.map(([name, percent]) => ({ name, section: 'A', percent, points: percent * 6, time_taken_sec: 120 - percent, me: false, photo: null }));
        if (mine) rows.push({ name: 'You', section: 'A', percent: mine.attempt.percent, points: mine.attempt.points, time_taken_sec: mine.attempt.time_taken_sec, me: true, photo: null });
        rows.sort((a, b) => b.points - a.points).forEach((r, i) => { r.rank = i + 1; });
        return ok({ quiz: settings(z), rank_by: 'points', live: false, total: rows.length, rows, me: null });
      }
      default:
        return { result: 'error', message: 'Not in the demo.' };
    }
  };
})();
