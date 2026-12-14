// XP levels. Point values and daily limits live in the database (student.xp_rules).
// Keep this file identical in ccpc-teachers and ccpc-students.

const THRESHOLDS = [0, 300, 1000, 2500, 6000, 12000];
const NAMES = {
  student: ['Rookie', 'Explorer', 'Scholar', 'Ace', 'Master', 'Legend'],
  teacher: ['Starter', 'Contributor', 'Guide', 'Mentor', 'Master Mentor', 'Legend'],
};

// Every level with the XP it starts at.
export const levelsFor = (audience = 'student') => THRESHOLDS.map((from, i) => ({ number: i + 1, name: (NAMES[audience] || NAMES.student)[i], from }));

export function levelFor(xp, audience = 'student') {
  const names = NAMES[audience] || NAMES.student;
  const total = Math.max(0, Number(xp) || 0);
  let i = 0;
  while (i < THRESHOLDS.length - 1 && total >= THRESHOLDS[i + 1]) i++;
  const from = THRESHOLDS[i];
  const next = THRESHOLDS[i + 1] ?? null;
  return {
    number: i + 1,
    name: names[i],
    from,
    next,
    next_name: next === null ? null : names[i + 1],
    progress: next === null ? 100 : Math.floor(((total - from) / (next - from)) * 100),
  };
}

// ── Badge stars ─────────────────────────────────────────────────────────────
// Every badge has up to five stars: goal1..goal5 (what each needs) and name1..name5.
export const STAR_COUNT = 5;
const STAR_N = [1, 2, 3, 4, 5];
export const STAR_COLUMNS = STAR_N.flatMap(i => [`goal${i}`, `name${i}`]).join(',');

// The goals and names of a badge row. A star missing from the row (the database before it had five)
// is left out, so older rows still work with three.
export function starSet(row) {
  const goals = [];
  const names = [];
  for (const i of STAR_N) {
    const g = row[`goal${i}`];
    if (g === null || g === undefined || g === '' || !Number.isFinite(Number(g))) break;
    goals.push(Number(g));
    names.push(String(row[`name${i}`] ?? ''));
  }
  return { goals, names };
}

// ── Leaderboard rows with their crown and badges ────────────────────────────
// `board` is a leaderboard from the database (rows carry `uid`); `data` is what
// public.board_badges returned ({ crowns, rows: { uid: { stats, tracks, awards } } });
// `goals` are the built-in badge_goals rows. Each row gets:
//   crown  { name, color } or null    stars  how many it holds
//   badges [{ title, icon?, stars, of, name }]  only badges with at least one star
//   awards [{ title, icon, reason }]            badges given by hand
// `uid` is removed, so other people's ids never reach the browser.
export function decorateBoard(board, data, goals) {
  const crowns = ((data && data.crowns) || []).map(c => ({ from: Number(c.from), name: String(c.name), color: String(c.color) }))
    .filter(c => Number.isFinite(c.from)).sort((a, b) => a.from - b.from);
  const sets = (goals || []).map(g => ({ key: g.track, title: g.title, ...starSet(g) }));
  const decorate = row => {
    if (!row) return row;
    const { uid, ...out } = row;
    const info = (data && data.rows && data.rows[uid]) || {};
    const stats = info.stats || {};
    const tracks = [
      ...sets.map(s => ({ title: s.title, goals: s.goals, names: s.names, value: Math.floor(Number(stats[s.key]) || 0) })),
      ...(info.tracks || []).map(t => ({ title: t.title, icon: t.icon, goals: t.goals || [], names: t.names || [], value: Math.floor(Number(t.value) || 0) })),
    ];
    out.badges = [];
    let total = 0;
    for (const t of tracks) {
      const won = t.goals.filter(g => t.value >= g).length;
      total += won;
      if (won) out.badges.push({ title: t.title, ...(t.icon ? { icon: t.icon } : {}), stars: won, of: t.goals.length, name: t.names[won - 1] || '' });
    }
    out.stars = total;
    const crown = crowns.reduce((best, c) => (total >= c.from ? c : best), null);
    out.crown = crown ? { name: crown.name, color: crown.color } : null;
    out.awards = (info.awards || []).map(a => ({ title: a.title, icon: a.icon, reason: a.reason || '' }));
    return out;
  };
  return { ...board, top: (board.top || []).map(decorate), me_row: board.me_row ? decorate(board.me_row) : null };
}
