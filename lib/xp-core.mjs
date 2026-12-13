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
