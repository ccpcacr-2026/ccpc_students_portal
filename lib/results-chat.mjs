// Results in Gyany: answers "what did Rahim get?", "who failed in 7A?", "my result" from the saved results
// (student.class_records). No AI is used and no mark is ever sent to one: the question is read by the rules below
// and the answer is written here. WHO may see WHOM is decided before this file is asked, from the signed-in account:
//   staff   -> scope = { all, classes: [{ cls, section, group, extra, year, teacher }] }   (lib/results-scope.mjs)
//   student -> their own ID only
// Identical copy in ccpc-teachers/lib and ccpc-students/lib. Keep both the same.
import { needsCare } from './help-core.mjs';

const enc = encodeURIComponent;
export const LOG_TEXT = 'The result was shown in the chat. Ask again to see it.';   // marks are not kept in the chat history
const hasBn = s => /[\u0980-\u09FF]/.test(s);

// ── reading the question ──
const clean = q => String(q || '').normalize('NFC').replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/[’`]/g, "'").toLowerCase().replace(/\s+/g, ' ').trim();

const RESULT = /\b(results?|marks?|gpa|grades?|scored?|scores|position|merit|rank|fail(ed|s|ing|ures?)?|pass(ed|es)?|topp?ers?|highest|lowest|average|performance|got|obtained|folafol|folaphol|rejalt|nombor|peyech\w*|peyec\w*|pelo|paise|fel)\b|\btop\b|\bhow (did|is|was|does) .+ (do|doing|perform)|\bdid .+ get\b|রেজাল্ট|ফলাফল|নম্বর|নাম্বার|জিপিএ|গ্রেড|মেধা|পজিশন|ফেল|পাস|পাশ|পেয়েছ|পেয়েছ|পেলো|পেল\b/;
// other screens that also talk about marks and results: those stay with the help topics
const OTHER = /\b(omr|quiz|quizzes|event|competition|house|ssc|hsc|jsc|board|attendance|salary|pay|payslip|password|phone|mobile|contact|upload|enter|entry|type|publish|unpublish|export|import|download|print|process|template|tabulation|setup|settings?|diary|lesson|admission|menu|button|screen|page|edit|change|delete|scanner|xp|points?|badge|gyanix|online|offline|book|library)\b|উপস্থিতি|কুইজ|ভর্তি|ফোন|মোবাইল|বেতন|আপলোড|প্রিন্ট|ডাউনলোড/;
const HOWTO = /\bhow (do|can|should|could|would) (i|we|you|a)\b|\bhow to\b|\bwhere\b|\bwhat is (a|the) (result|grade|gpa)\b|\b(kivabe|kibhabe|kothay|kothai)\b|কিভাবে|কীভাবে|কোথায়|কোথায়/;

const SUBJECTS = [
  [/\bhigher math(s|ematics)?\b|\bh\.? ?math\b|উচ্চতর গণিত/, /^higher math/i, 'Higher Mathematics'],
  [/\b(general |g\.? ?)?math(s|ematics)?\b|গণিত|অংক|অঙ্ক/, /^mathematics/i, 'Mathematics'],
  [/\bbgs\b|\bbangladesh and global\b|বাংলাদেশ ও বিশ্ব\S*/, /^bgs/i, 'BGS'],
  [/\bbangla\b|বাংলা/, /^bangla/i, 'Bangla'],
  [/\benglish\b|\bingreji\b|ইংরেজি|ইংরেজী/, /^english/i, 'English'],
  [/\bhome science\b/, /^home science/i, 'Home Science'],
  [/\bscience\b|\bbiggan\b|বিজ্ঞান/, /^science/i, 'Science'],
  [/\breligion\b|\bdhormo\b|ধর্ম/, /^religion/i, 'Religion'],
  [/\bict\b|আইসিটি/, /^ict/i, 'ICT'],
  [/\bphysics\b|পদার্থ\S*/, /^physics/i, 'Physics'],
  [/\bchemistry\b|রসায়ন|রসায়ন/, /^chemistry/i, 'Chemistry'],
  [/\bbiology\b|জীববিজ্ঞান/, /^biology/i, 'Biology'],
  [/\baccounting\b|হিসাববিজ্ঞান/, /^accounting/i, 'Accounting'],
  [/\bfinance\b|\bfb\b/, /^fb/i, 'FB'],
  [/\bbusiness ent\w*\b|\bentrepreneurship\b/, /^be$/i, 'BE'],
  [/\bdrawing\b/, /^drawing/i, 'Drawing'],
  [/\barts? (and|&) crafts?\b/, /^arts/i, 'Arts and Crafts'],
  [/\bphysical education\b/, /^physical/i, 'Physical Education'],
  [/\bcareer( education)?\b/, /^career/i, 'Career Education'],
];
const NAMES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const CLASS_WORD = { nursery: 'Nursery', nur: 'Nursery', kg: 'KG' };
NAMES.forEach((n, i) => { if (n) { CLASS_WORD[n.toLowerCase()] = n; CLASS_WORD[i] = n; } });
'i ii iii iv v vi vii viii ix x xi xii'.split(' ').forEach((r, i) => { CLASS_WORD[r] = NAMES[i + 1]; });
['প্রথম', 'দ্বিতীয়', 'তৃতীয়', 'চতুর্থ', 'পঞ্চম', 'ষষ্ঠ', 'সপ্তম', 'অষ্টম', 'নবম', 'দশম', 'একাদশ', 'দ্বাদশ'].forEach((w, i) => { CLASS_WORD[w.normalize('NFC')] = NAMES[i + 1]; });
const CW = Object.keys(CLASS_WORD).sort((a, b) => b.length - a.length).join('|');
const SEC = 'bs ?- ?ev|bs ?- ?e|bs ?- ?b|[a-h]';
const END = '(?![\\p{L}\\p{N}\\p{M}+-])', START = '(?<![\\p{L}\\p{N}\\p{M}])';
// "class 7", "class seven a", "ক্লাস ৭ এ", "7a", "VII-A", "seven section a", "সপ্তম শ্রেণি"
const WITH_WORD = new RegExp(`${START}(?:class|cls|ক্লাস|শ্রেণি|শ্রেণী) ?-?(${CW})(?: ?-? ?(?:section|sec|শাখা)? ?-? ?(${SEC})${END}|${END})`, 'u');
// a single Roman letter is an initial in a name ("V A Rahman") unless it is written with a hyphen ("X-A")
const BARE = new RegExp(`${START}(?<!top )(?!(?:i|v|x)(?! ?-))(${CW}) ?-? ?(?:section |sec |শাখা )?(${SEC})${END}`, 'u');
const BN_CLASS = new RegExp(`${START}(প্রথম|দ্বিতীয়|তৃতীয়|চতুর্থ|পঞ্চম|ষষ্ঠ|সপ্তম|অষ্টম|নবম|দশম) ?(?:শ্রেণি|শ্রেণী|ক্লাস)\\S*`, 'u');
const secOf = s => s ? s.toUpperCase().replace(/\s/g, '').replace(/^BS-EV$/, 'BS-E') : '';

const FILLER = new Set(('a an the is are am was were be been do does did can could would will shall may i me my mine we our you your he she it his her their they them this that these those to of in on at for from by with and or but if then ' +
  'so as how what where when why which who whom whose please tell show give get got see know want need find let help about all any every each full total details detail overall final latest last recent current currently now new ' +
  'result results mark marks gpa grade grades score scores scored position merit rank ranking pass passed fail failed failing failure failures top topper toppers highest lowest average best worst performance perform doing done obtained number numbers ' +
  'student students pupil class section sec roll id subject subjects paper 1st 2nd exam exams examination half yearly halfyearly annual aggregated combined term test list many much name names year session school ccpc good bad weak first second third ' +
  'and also then not no yes has have had out check report card sheet sir madam gyany hi hello dear bhai apu ' +
  'er ke te ta ti koto kato koy ki kar ke amar amr amader tar tader ekhon ekhn folafol folaphol rejalt nombor peyeche peyeches peyechi peyechen peyese pelo paise fel koreche korse dekhao dekhan dao den bolo bolen jante chai shob sob chatro chatri shikkharthi').split(' '));

const EXAMS = [
  [/half[ -]*yearly|\bhalf\b|mid[ -]?term|ardho ?barshik|অর্ধ ?-?বার্ষিক|ষান্মাসিক/g, 'Half Yearly'],
  [/aggregat\w*|\bcombined\b|সমন্বিত/g, 'Aggregated'],
  [/\byearly\b|\bannual\b|\bfinal exam\b|\bbarshik\b|বার্ষিক/g, 'Yearly'],
];

export function readQuestion(question) {
  let s = clean(question);
  const out = { bn: hasBn(s), result: RESULT.test(s), other: OTHER.test(s), howto: HOWTO.test(s) };
  const cut = re => { const m = re.exec(s); if (m) s = `${s.slice(0, m.index)} , ${s.slice(m.index + m[0].length)}`; return m; };
  out.ids = (s.match(/(?<!\d)\d{6,12}(?!\d)/g) || []).slice(0, 5);
  s = s.replace(/(?<!\d)\d{6,12}(?!\d)/g, ' , ');
  const y = cut(/(?<!\d)20[2-9]\d(?!\d)/); if (y) out.session = y[0];
  const r = cut(/(?:\broll(?: ?no\.?| number)?|রোল(?: নম্বর| নাম্বার| নং)?)\s*[:#-]?\s*(\d{1,3})(?!\d)/); if (r) out.roll = String(Number(r[1]));
  for (const [re, name] of EXAMS) { re.lastIndex = 0; if (re.test(s)) { out.exam ||= name; s = s.replace(re, ' , '); } }
  const top = cut(/\btop ?(\d{1,2})\b/); if (top) out.top = Number(top[1]);
  const c = cut(WITH_WORD) || cut(BN_CLASS) || cut(BARE);
  if (c) { out.cls = CLASS_WORD[c[1]]; out.section = secOf(c[2]); }
  out.subjects = [];
  for (const [re, match, name] of SUBJECTS) if (re.test(s)) { out.subjects.push({ match, name }); s = s.replace(re, ' , '); }
  const paper = /\b(1st|first) paper\b|প্রথম পত্র/.test(s) ? 1 : /\b(2nd|second) paper\b|দ্বিতীয় পত্র/.test(s) ? 2 : 0;
  if (paper) out.subjects = out.subjects.map(x => ({ ...x, paper }));
  out.mine = /\b(my|mine|our|amar|amr|amader)\b|আমার|আমাদের/.test(s);
  out.myClass = /\b(my|our|amar|amr|amader) (own )?(class|classes|section|students?|pupils)\b|আমার (ক্লাস|শ্রেণি|শ্রেণী|ছাত্র|শিক্ষার্থী)|আমাদের (ক্লাস|শ্রেণি)/.test(s);
  out.now = /\b(now|current|currently|this year'?s?|ekhon|ekhn)\b|এখন|বর্তমান/.test(s);
  out.failed = /\b(fail\w*|fel)\b|ফেল|অকৃতকার্য/.test(s);
  out.best = !!out.top || /\b(top|topp?ers?|highest|best|first|merit list)\b|সর্বোচ্চ|সেরা/.test(s);
  out.list = /\b(list|everyone|every student|all students|each student|all results|shob|sob)\b|তালিকা|সবার|সকল/.test(s);
  out.other_person = /\b(friend|friends|classmates?|brother|sister|his|her|him|their|someone|somebody|who|roll)\b|বন্ধু|কে কে|কার /.test(s) || out.roll != null;
  out.named = /\b(results?|marks?|gpa|grades?|scores?|position)\s+(of|for)\s+\p{L}|\p{L}{3,}'s\b|\bdid \p{L}{3,}.* (get|do|score)|\p{L}{3,}(er|র) (result|marks?|gpa|রেজাল্ট|ফলাফল|নম্বর)|\b\p{L}{3,} (got|scored)\b/u.test(s);
  out.words = s.replace(/'s\b/g, ' ').split(/[^\p{L}\p{M}\p{N}.]+/u).map(w => w.replace(/\./g, '')).filter(w => w.length >= 3 && !/\d/.test(w) && !FILLER.has(w) && !RESULT.test(w));
  return out;
}

// ── matching a typed name ──
const near = (a, b) => {                       // one letter different, missing or extra
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y || y.slice(1) === x || x.slice(1) === y.slice(1);
};
const wordScore = (w, n) => {
  if (w === n) return 2;
  const bare = w.replace(/(er|r|ke)$/, '');
  if (bare.length >= 3 && bare !== w && bare === n) return 1.8;
  if (w.length >= 4 && n.startsWith(w)) return 1.5;
  if (w.length >= 5 && n.length >= 5 && near(w, n)) return 1.2;
  return 0;
};
export function matchNames(words, people) {
  let best = 0, hit = [];
  for (const p of people) {
    const parts = clean(p.name).split(/[^\p{L}\p{M}]+/u).filter(x => x.length > 2);
    const s = words.reduce((n, w) => n + Math.max(0, ...parts.map(x => wordScore(w, x))), 0);
    if (s < 1.2) continue;
    if (s > best) { best = s; hit = [p]; } else if (s === best) hit.push(p);
  }
  return hit;
}

// ── reading a result ──
const num = v => (v == null || v === '' ? null : Number(v));
const show = n => (n == null ? '–' : String(Math.round(Number(n) * 100) / 100));
const ORDER = { Yearly: 3, 'Half Yearly': 2, Aggregated: 1 };
const byLatest = (a, b) => String(b.session).localeCompare(String(a.session)) || (ORDER[b.exam] || 0) - (ORDER[a.exam] || 0);
const taken = r => (Array.isArray(r.subjects) ? r.subjects : []).filter(x => x && x.subject && Object.keys(x.marks || {}).length);
const markOf = x => { const m = x.marks || {}; const v = num(m['+CT'] ?? m['+RT']); return v == null ? null : Math.max(0, v); };
const absentIn = x => Object.entries(x.marks || {}).filter(([k, v]) => !k.startsWith('+') && Number(v) === -1).map(([k]) => k);
const picks = (r, wanted) => taken(r).filter(x => wanted.some(w => w.match.test(x.subject) && (!w.paper || new RegExp(`-${'I'.repeat(w.paper)}$`).test(x.subject))));
const passed = r => String(r.grade || '').toUpperCase() !== 'F';
const ordinal = n => { const v = Number(n), t = v % 100; return v + (t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][v % 10] || 'th'); };
const classOf = r => `${r.class} ${r.section || ''}`.trim();

const T = bn => bn
  ? { total: 'মোট', grade: 'গ্রেড', inSec: n => `শাখায় মেধাস্থান ${n}`, inClass: n => `শ্রেণিতে মেধাস্থান ${n}`, failed: 'ফেল করা বিষয়', absent: 'অনুপস্থিত', noSub: 'এই পরীক্ষায় ঐ বিষয়ের নম্বর নেই।', none: 'এখনও কোনো সংরক্ষিত ফলাফল নেই।', own: 'আমি শুধু আপনার নিজের ফলাফল দেখাতে পারি।', yours: 'আপনার ফলাফল', roll: 'রোল', not: e => `${e} পরীক্ষার ফলাফল সংরক্ষিত নেই।` }
  : { total: 'Total', grade: 'Grade', inSec: n => `${ordinal(n)} in the section`, inClass: n => `${ordinal(n)} in the class`, failed: 'Failed in', absent: 'absent', noSub: 'There is no mark for that subject in this exam.', none: 'There is no saved result yet.', own: 'I can only show your own result.', yours: 'Your result', roll: 'roll', not: e => `There is no saved ${e} result.` };

const subjectLine = (x, t) => { const ab = absentIn(x); return `${x.subject}: ${show(markOf(x))}${x.grade ? ` (${x.grade})` : ''}${ab.length ? `, ${t.absent} (${ab.join(', ')})` : ''}`; };
function headLine(r, t) {
  const place = [r.merit_section > 0 && t.inSec(r.merit_section), r.merit_class > 0 && t.inClass(r.merit_class)].filter(Boolean);
  return [`${t.total} ${show(r.total)}`, `GPA ${show(r.gpa)}`, `${t.grade} ${r.grade || '–'}`, ...place].join(' · ');
}

/** One student's saved results as chat text. */
export function studentText(rows, ask, { own = false } = {}) {
  const t = T(ask.bn), all = [...(rows || [])].sort(byLatest);
  if (!all.length) return t.none;
  const pool = all.filter(r => (!ask.session || r.session === ask.session) && (!ask.exam || r.exam === ask.exam));
  const first = pool[0];
  if (!first) return `${t.not([ask.exam, ask.session].filter(Boolean).join(' '))} ${all.slice(0, 4).map(r => `${r.exam} ${r.session}`).join(', ')}.`;
  const title = own ? t.yours : `${first.name} (${classOf(first)}, ${t.roll} ${first.roll || '–'}, ID ${first.student_id})`;
  if (ask.subjects.length) {                             // one subject: every exam of that year, short
    const lines = pool.filter(r => r.session === first.session).map(r => { const x = picks(r, ask.subjects); return x.length ? `${r.exam} ${r.session}\n${x.map(s => subjectLine(s, t)).join('\n')}` : ''; }).filter(Boolean);
    return [title, ...(lines.length ? lines : [t.noSub])].join('\n\n');
  }
  const fails = taken(first).filter(x => x.grade === 'F').map(x => x.subject);
  const rest = pool.filter(r => r !== first && r.session === first.session).map(r => `${r.exam} ${r.session}: GPA ${show(r.gpa)}, ${r.grade || '–'}`);
  return [
    `${title}\n${first.exam} ${first.session}, ${classOf(first)}\n${headLine(first, t)}${fails.length ? `\n${t.failed}: ${fails.join(', ')}` : ''}`,
    taken(first).map(x => subjectLine(x, t)).join('\n'),
    rest.join('\n'),
  ].filter(Boolean).join('\n\n');
}

const better = (a, b) => Number(passed(b)) - Number(passed(a)) || (num(b.gpa) || 0) - (num(a.gpa) || 0) || (num(b.total) || 0) - (num(a.total) || 0);
const capped = (lines, max) => lines.length > max ? [...lines.slice(0, max), `… and ${lines.length - max} more`] : lines;

/** A class or section as chat text. rows = one exam of one session, with subjects. */
export function classText(rows, ask, title) {
  const many = new Set(rows.map(r => classOf(r))).size > 1;
  const who = r => `${r.name} (${many ? classOf(r) + ', ' : ''}roll ${r.roll || '–'})`;
  const { exam, session } = rows[0], head = `${title}\n${exam} ${session}, ${rows.length} students`;
  if (ask.subjects.length) {
    const name = ask.subjects.map(s => s.name + (s.paper ? ` paper ${s.paper}` : '')).join(', ');
    const got = rows.map(r => { const x = picks(r, ask.subjects); return { r, n: x.length, mark: x.reduce((a, s) => a + (markOf(s) || 0), 0), fail: x.some(s => s.grade === 'F') }; }).filter(x => x.n).sort((a, b) => b.mark - a.mark);
    if (!got.length) return `${head}\n\nThere are no ${name} marks here.`;
    const failed = got.filter(x => x.fail);
    if (ask.failed) return `${head}\n\nFailed in ${name}: ${failed.length}${failed.length ? '\n' + capped(failed.map(x => `${who(x.r)}: ${show(x.mark)}`), 40).join('\n') : ''}`;
    if (ask.list) return `${head}\n\n${name}\n${capped(got.map(x => `${who(x.r)}: ${show(x.mark)}${x.fail ? ' (F)' : ''}`), 80).join('\n')}`;
    return `${head}\n\n${name}\nAverage ${show(got.reduce((a, x) => a + x.mark, 0) / got.length)} · Highest ${show(got[0].mark)} · Lowest ${show(got[got.length - 1].mark)} · Failed ${failed.length}\n\nHighest marks\n${got.slice(0, ask.top || 5).map((x, i) => `${i + 1}. ${who(x.r)}: ${show(x.mark)}`).join('\n')}`;
  }
  const sorted = [...rows].sort(better), ok = sorted.filter(passed), failed = sorted.filter(r => !passed(r));
  if (ask.failed) {
    const lines = failed.map(r => `${who(r)}: ${taken(r).filter(x => x.grade === 'F').map(x => x.subject).join(', ') || 'F'}`);
    return `${head}\n\nFailed: ${failed.length}${lines.length ? '\n' + capped(lines, 40).join('\n') : ''}`;
  }
  const line = (r, i) => `${i + 1}. ${who(r)}: GPA ${show(r.gpa)}, total ${show(r.total)}`;
  if (ask.best) return `${head}\n\nTop ${Math.min(ask.top || 10, ok.length)}\n${ok.slice(0, ask.top || 10).map(line).join('\n')}`;
  if (ask.list) return `${head}\n\n${capped(sorted.map((r, i) => `${line(r, i)}${passed(r) ? '' : ' (F)'}`), 80).join('\n')}`;
  const grades = new Map(); sorted.forEach(r => grades.set(r.grade || '–', (grades.get(r.grade || '–') || 0) + 1));
  return `${head}\n\nPassed ${ok.length} · Failed ${failed.length} · Average GPA of those who passed ${ok.length ? show(ok.reduce((a, r) => a + (num(r.gpa) || 0), 0) / ok.length) : '–'}\n${[...grades].map(([g, n]) => `${g}: ${n}`).join(' · ')}\n\nTop 3\n${ok.slice(0, 3).map(line).join('\n')}`;
}

// ── the student portal: their own result and nothing else ──
export async function askOwn(db, studentId, question) {
  const a = readQuestion(question);
  if (!a.result || a.other || needsCare(question)) return null;
  const t = T(a.bn), someone = a.ids.some(i => i !== String(studentId)) || a.other_person || a.best || a.list || a.cls || a.named && !a.mine;
  if (!a.mine && !someone && !a.exam && !a.subjects.length && !/\b(what|koto|my)\b|কত/.test(clean(question)) && !/^(result|results|marks|gpa|রেজাল্ট|ফলাফল)\W*$/.test(clean(question))) return null;
  if (someone) return { answer: t.own, refused: true };
  const rows = await db(`class_records?student_id=eq.${enc(studentId)}&order=session.desc&limit=30`);
  return { answer: studentText(rows, a, { own: true }) };
}

// ── staff ──
const LIGHT = 'id,session,exam,class,section,student_id,roll,name';
async function pages(db, path) {
  const out = [];
  for (let from = 0; from < 20000; from += 1000) {
    const page = await db(`${path}&limit=1000&offset=${from}`);
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}
let index = null;                                 // who has a saved result (no marks), kept for a minute
async function loadIndex(db) {
  if (!index || index.db !== db || Date.now() - index.at > 60e3) index = { db, at: Date.now(), rows: await pages(db, `class_records?select=${LIGHT}&order=id.asc`) };
  return index.rows;
}
const same = (c, cls, section) => c.cls === cls && (!section || secOf(c.section) === section);
const currentRolls = (db, c) => pages(db, `students_data?class=eq.${enc(c.cls)}${c.section ? `&section=eq.${enc(secOf(c.section))}` : ''}${c.group ? `&group=eq.${enc(c.group)}` : ''}${Object.entries(c.extra || {}).map(([k, v]) => `&${enc(k)}=eq.${enc(v)}`).join('')}&select=student_id,roll&order=student_id.asc`).then(r => new Map(r.map(x => [String(x.student_id), String(x.roll ?? '')])));

// The rows of the index this person may see: students who are in their classes now, and the students of the class
// they had in the year of the result (after promotion the two are different people).
async function allowedRows(db, scope) {
  const rows = await loadIndex(db);
  if (scope.all) return rows;
  const now = new Set((await Promise.all(scope.classes.map(c => currentRolls(db, c)))).flatMap(m => [...m.keys()]));
  const taught = r => scope.classes.some(c => c.year && Number(String(r.session).slice(0, 4)) >= c.year && !c.group && !Object.keys(c.extra || {}).length && same(c, r.class, secOf(r.section)));
  const old = new Set(rows.filter(taught).map(r => r.id));
  const mine = new Set(rows.filter(r => now.has(String(r.student_id)) || old.has(r.id)).map(r => String(r.student_id)));
  return rows.filter(r => mine.has(String(r.student_id)));
}

const memory = new Map();                         // what each chat was last about, so "and English?" works
const remember = (key, v) => { memory.delete(key); memory.set(key, { ...v, at: Date.now() }); if (memory.size > 500) memory.delete(memory.keys().next().value); };
const ask = text => ({ question: text });

export async function askStaff(db, { scope: getScope, key, question }) {
  const a = readQuestion(question);
  if (a.other || needsCare(question)) return null;
  const last = memory.get(key), fresh = last && Date.now() - last.at < 15 * 60e3 ? last : null;
  const target = a.ids.length || a.cls || a.roll || a.myClass;
  const short = clean(question).split(' ').length <= 6;
  const follow = fresh && !target && !a.words.length && (a.result || a.exam || a.subjects.length) && (short || a.result);
  if (a.howto || (!a.result && !follow && !(a.exam && target))) return null;
  if (!target && !a.words.length && !follow) return null;

  const scope = await getScope();
  const nobody = !scope.all && !scope.classes.length;
  if (nobody) return target || a.named ? { answer: 'I can show results to class teachers and subject teachers for their own students. No class is linked to your account yet; please ask an Admin to check.', refused: true } : null;
  const rows = await allowedRows(db, scope);
  const full = async id => db(`class_records?student_id=eq.${enc(id)}&order=session.desc&limit=30`);
  const one = async id => {
    remember(key, { id });
    return { answer: studentText(await full(id), a) };
  };
  const notFound = scope.all ? 'I could not find a saved result for that student. Please check the spelling (names are in English), or give the student ID.'
    : 'I could not find that student among your own students. Please check the spelling (names are in English), or give the student ID. I can only show the results of the classes you teach.';
  const choose = list => {
    const seen = new Map(); [...list].sort(byLatest).forEach(r => { if (!seen.has(r.student_id)) seen.set(r.student_id, r); });
    return [...seen.values()];
  };

  if (a.ids.length) {
    const hit = rows.find(r => String(r.student_id) === a.ids[0]);
    return hit ? one(a.ids[0]) : { answer: notFound, refused: true };
  }

  const where = a.cls ? { cls: a.cls, section: a.section } : null;
  const nowIn = async w => {                         // the students in that class today, with today's roll
    const rolls = await currentRolls(db, w);
    return rows.filter(r => rolls.has(String(r.student_id)) && (!a.session || r.session === a.session)).map(r => ({ ...r, roll: rolls.get(String(r.student_id)) }));
  };
  const inClass = async w => {                       // that class in the year of the result; if nobody, the students who are in it now
    const y = [...new Set(rows.map(r => r.session))].sort().reverse();
    const session = a.session || y.find(s => rows.some(r => r.session === s && same({ cls: r.class, section: r.section }, w.cls, w.section)));
    const then = a.now || w.now ? [] : rows.filter(r => r.session === session && same({ cls: r.class, section: r.section }, w.cls, w.section));
    if (then.length) return { rows: then, now: false };
    return { rows: await nowIn(w), now: true };
  };

  if (a.roll && (where || fresh && fresh.where)) {
    const at = where || fresh.where, got = await inClass(at), onRoll = l => choose(l).filter(r => String(Number(r.roll)) === a.roll);
    const list = onRoll(got.rows);
    if (list.length === 1) {
      const res = await one(list[0].student_id);      // after promotion another student may have that roll
      const today = got.now || a.session ? [] : onRoll(await nowIn(at)).filter(r => r.student_id !== list[0].student_id);
      return today.length ? { answer: `${res.answer}\n\nThis is the ${list[0].session} student. Another student has this class and roll now.`, suggestions: today.slice(0, 3).map(r => ask(`Result of ${r.name}, ID ${r.student_id}`)) } : res;
    }
    if (list.length > 1) return { answer: 'More than one student has that roll. Which one?', suggestions: list.slice(0, 8).map(r => ask(`Result of ${r.name}, ID ${r.student_id}`)) };
    return { answer: notFound, refused: true };
  }
  if (a.roll) return { answer: 'Which class and section? For example: "result of class 7 A roll 5".' };

  if (a.words.length) {
    const pool = choose(where ? (await inClass(where)).rows : rows);
    const hit = matchNames(a.words, pool);
    if (hit.length === 1) return one(hit[0].student_id);
    if (hit.length > 1) return { answer: `${hit.length} students match that name.${hit.length > 8 ? ' Add the class, for example "' + hit[0].name.split(' ')[0] + ' of class 7 A", or pick one:' : ' Which one?'}`, suggestions: hit.slice(0, 8).map(r => ask(`Result of ${r.name}, ${classOf(r)}, ID ${r.student_id}`)) };
    if (!where && !a.myClass) return a.named ? { answer: notFound, refused: true } : null;
  }
  if (follow && fresh.id && !a.failed && !a.best && !a.list) return rows.some(r => String(r.student_id) === fresh.id) ? one(fresh.id) : null;

  let w = where || (follow && fresh.where) || null;
  if (!w && a.myClass) {
    const uniq = list => [...new Map(list.map(c => [`${c.cls} ${secOf(c.section)}`, { cls: c.cls, section: secOf(c.section) }])).values()];
    const own = uniq(scope.classes.filter(c => c.teacher)), mine = own.length ? own : uniq(scope.classes);
    if (!mine.length) return { answer: 'Which class? For example: "result of class 7 A".' };
    if (mine.length > 1) return { answer: 'Which class?', suggestions: mine.slice(0, 12).map(c => ask(`Result of class ${c.cls} ${c.section}`)) };
    w = mine[0];
  }
  if (!w) return null;
  const label = `Class ${w.cls}${w.section ? ' ' + w.section : ''}`;
  // a list of a class they do not take would hold only the few students they know, so it is not shown at all
  if (!scope.all && !scope.classes.some(c => same(c, w.cls, w.section))) return { answer: `I can only show the results of the classes you teach, and ${label} is not one of them. Ask "my class result" to see your own students.`, refused: true };
  const got = await inClass(w);
  if (!got.rows.length) return { answer: `There is no saved result for ${label} yet.` };
  const latest = [...got.rows].sort(byLatest).filter(r => !a.exam || r.exam === a.exam)[0];
  if (!latest) return { answer: `There is no saved ${a.exam} result for ${label}.` };
  const chosen = got.rows.filter(r => r.session === latest.session && r.exam === latest.exam);
  const rollNow = new Map(chosen.map(r => [r.id, r.roll])), ids = new Set(chosen.map(r => r.id)), classes = [...new Set(chosen.map(r => r.class))];
  const data = (await pages(db, `class_records?session=eq.${enc(latest.session)}&exam=eq.${enc(latest.exam)}&class=in.(${classes.map(enc).join(',')})&select=${LIGHT},total,gpa,grade,merit_class,merit_section,subjects&order=id.asc`)).filter(r => ids.has(r.id)).map(r => (got.now ? { ...r, roll: rollNow.get(r.id) } : r));
  if (!data.length) return { answer: `There is no saved result for ${label} yet.` };
  remember(key, { where: { ...w, now: got.now } });
  const title = (got.now ? `${label}: the students who are in it now` : label) + (!scope.all && !w.section ? ' (only the sections you teach)' : '');
  const sug = ['Who failed?', 'Top 10', 'Average in Mathematics'].map(x => `${x.replace('?', '')}${/^Top/.test(x) ? ' of' : ' in'} ${label}${got.now ? ' now' : ''}${/failed/.test(x) ? '?' : ''}`).map(x => x.replace('Average in Mathematics in', 'Mathematics marks of'));
  return { answer: classText(data, a, title), suggestions: a.failed || a.best || a.list || a.subjects.length ? [] : sug.map(ask) };
}
