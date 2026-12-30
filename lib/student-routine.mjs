/** Which published routine belongs to a student.
 *  The routine names classes "VI-A", "IX-BS-B" (school), "XI-Sc-A", "XII-HUM-B" (college), "BBA-3", "Mgt-2" (honours);
 *  student records say class "Eleven", section "A", group "Science", session "2026-2027". */

const ROMAN = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V', 6: 'VI', 7: 'VII', 8: 'VIII', 9: 'IX', 10: 'X' };
const WORDS = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten' };
const GROUPS = { science: 'Sc', businessstudies: 'BS', humanities: 'HUM' };
export const clean = v => String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]/g, '');

const gradeNumber = className => {
  const c = clean(className);
  return Object.keys(ROMAN).find(n => c === n || c === ROMAN[n].toLowerCase() || c === WORDS[n]) || null;
};
const isFirstYearName = c => ['eleven', 'xi', '11'].includes(c);
const isSecondYearName = c => ['twelve', 'xii', '12'].includes(c);

/** school | college | honours */
export function routineSectionOf(className) {
  const c = clean(className);
  if (isFirstYearName(c) || isSecondYearName(c)) return 'college';
  if (c.startsWith('bba') || c.startsWith('mgt')) return 'honours';
  return 'school';
}

/** XI or XII. College records keep saying "Eleven" for the second year, so an older session than the newest one is XII. */
export function collegeYear(className, session, latestSession) {
  if (isSecondYearName(clean(className))) return 'XII';
  return session && latestSession && String(session) < String(latestSession) ? 'XII' : 'XI';
}

/** The routine class names that can be this student's: one when certain, several when the record is not enough
 *  (no group, honours) and the student has to choose, none when there is no routine. */
export function routineClassesFor(student, names, latestSession) {
  const { class: cls, section, group, session } = student || {};
  const list = [...new Set(names || [])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const where = routineSectionOf(cls);
  if (where === 'honours') {
    const prefix = /man|mgt/i.test(String(cls)) ? 'mgt' : 'bba';
    return list.filter(n => clean(n).startsWith(prefix));
  }
  const g = GROUPS[clean(group)];
  const sec = clean(section);
  if (where === 'college') {
    const year = collegeYear(cls, session, latestSession).toLowerCase();
    const mine = list.filter(n => { const p = n.split('-'); return clean(p[0]) === year && clean(p[p.length - 1]) === sec; });
    const exact = g ? mine.filter(n => clean(n) === clean(`${year}${g}${sec}`)) : [];
    if (exact.length) return exact;
    if (mine.length) return mine;
    // no section in the record: the student chooses among that year's classes of their group
    return list.filter(x => { const p = x.split('-'); return clean(p[0]) === year && (!g || clean(p[1]) === clean(g)); });
  }
  const n = gradeNumber(cls);
  const grades = clean(cls) === 'nursery' ? ['NUR'] : n ? [n, ROMAN[n], WORDS[n]] : [cls];
  // the records write the English version business section "BS-E", the routine "BS-EV"
  const sections = sec === 'bse' ? [sec, 'bsev'] : [sec];
  const find = mid => list.filter(x => grades.some(f => sections.some(y => clean(x) === clean(`${f}${mid}${y}`))));
  const own = g ? find(g) : [];
  return own.length ? own : find('');
}
