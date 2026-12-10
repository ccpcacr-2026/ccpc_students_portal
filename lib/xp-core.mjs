// XP levels. Point values and daily limits live in the database (student.xp_rules).
// Keep this file identical in ccpc-teachers and ccpc-students.

const THRESHOLDS = [0, 300, 1000, 2500, 6000, 12000];
const NAMES = {
  student: ['Rookie', 'Explorer', 'Scholar', 'Ace', 'Master', 'Legend'],
  teacher: ['Starter', 'Contributor', 'Guide', 'Mentor', 'Master Mentor', 'Legend'],
};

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
