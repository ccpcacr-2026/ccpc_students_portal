// Class matching for the exam routine (same rules as ccpc-teachers/lib/exam-core.mjs).
const text = (v, n = 120) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const ROMAN = { NUR: 'Nursery', NURSERY: 'Nursery', KG: 'KG', I: 'One', II: 'Two', III: 'Three', IV: 'Four', V: 'Five', VI: 'Six', VII: 'Seven', VIII: 'Eight', IX: 'Nine', X: 'Ten', XI: 'Eleven', XII: 'Twelve' };
const NUMBER = { 1: 'One', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten', 11: 'Eleven', 12: 'Twelve' };
/** The class a paper is for, in the student portal's wording ("X", "Ten", "10", "Class Ten" -> "Ten"; "X-BS-EV" stays the section). */
export function studentClassOf(c) {
  const head = text(c).toUpperCase().replace(/^CLASS\s+/, '').split('-')[0].replace(/\./g, '').trim();
  return ROMAN[head] || NUMBER[head] || (head ? head[0] + head.slice(1).toLowerCase() : '');
}
/** Does a paper written for `paperClass` ("X", "VII", "X-BS-EV") cover the routine class `cls` ("X-BS-EV")? */
export function classCovers(paperClass, cls) {
  const p = text(paperClass).toUpperCase(), c = text(cls).toUpperCase();
  return !!p && (p === c || c.startsWith(p + '-'));
}

