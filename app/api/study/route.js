// Study Zone: the XP jar, leaderboards, flashcards and the library. Like /api/quiz, every action
// needs the signed pass issued at login and the student is read from it, never from
// the request body. XP rules and the study clock are in the database
// (migration_study_*.sql in ccpc-teachers).
import { NextResponse } from 'next/server';
import { verifyStudyToken } from '../../../lib/quiz-token.mjs';

// A teacher or the Principal previewing a student's Study Zone may only read, and must not move the student's XP or study time.
const PREVIEW_READ = new Set(['xp_total', 'history', 'status', 'get_xp', 'get_ranks', 'get_winners', 'my_cards', 'card_decks', 'card_search', 'cards', 'get_version', 'library', 'my_materials']);
import { levelFor, levelsFor, starSet, STAR_COLUMNS, decorateBoard } from '../../../lib/xp-core.mjs';
import { cleanStarGyanix } from '../../../lib/shop-core.mjs';
import { parseMediaUrl, versionOf, studentVersion } from '../../../lib/quiz-core.mjs';
import { fuzzyQuery, fuzzyIndex, fuzzyScore } from '../../../lib/fuzzy.mjs';

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const SCOPES = ['section', 'class', 'wing', 'all'];
const BUCKET = 'quiz';                  // same public bucket as question pictures
const MAX_WAITING = 5;
const STORE = 'study';                  // uploaded study material
const PDF_MAX = 20 * 1024 * 1024;
const STORE_MAX = 3 * 1024 * 1024 * 1024;   // all uploads together; the server disk is small
const MAX_WAITING_MATERIAL = 3;
const PAGE_MAX_SEC = 180;               // one PDF page counts at most this long
const VIDEO_PART_SEC = 10;              // video is counted in parts, each once
const WAITING = 'or=(card_status.eq.pending,question_status.eq.pending)';
const enc = encodeURIComponent;

// A message meant for the student.
class Refusal extends Error {}

async function sb(path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      'Accept-Profile': 'student',
      'Content-Profile': 'student',
      ...(method === 'GET' ? {} : { Prefer: 'return=representation' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : [];
}

// Every row, in pages. `path` must carry an order= so pages don't overlap.
async function sbAll(path) {
  let out = [];
  for (let from = 0; ; from += 1000) {
    const rows = await sb(path, { headers: { 'Range-Unit': 'items', Range: `${from}-${from + 999}` } });
    out = out.concat(rows);
    if (rows.length < 1000) return out;
  }
}

// The leaderboards show this many people, then the viewer's own row if they are further down.
const BOARD_SIZE = 100;
const BADGE_KEEP_MS = 90 * 1000;
const badgeCache = new Map();   // student id -> { at, info }
let badgeCrowns = [];
let goalCache = { at: 0, rows: [] };

// A function in the `public` schema (the leaderboard functions live there).
async function publicRpc(name, body) {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      'Accept-Profile': 'public',
      'Content-Profile': 'public',
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

// The leaderboard with a crown and badges on every row. Badge numbers are kept for a minute and a half
// so opening the board again does not count a hundred people again.
async function ranksWithBadges(student, scope, month) {
  const board = await publicRpc('study_leaderboard', { p_student: student, p_scope: scope, p_month: month, p_limit: BOARD_SIZE });
  const ids = [...new Set([...(board.top || []), board.me_row].filter(Boolean).map(r => r.uid))];
  const now = Date.now();
  const missing = ids.filter(id => !badgeCache.has(id) || now - badgeCache.get(id).at > BADGE_KEEP_MS);
  try {
    if (missing.length) {
      const got = await publicRpc('board_badges', { p_audience: 'student', p_ids: missing });
      if (got.crowns && got.crowns.length) badgeCrowns = got.crowns;
      for (const id of missing) badgeCache.set(id, { at: now, info: (got.rows || {})[id] || {} });
      if (badgeCache.size > 3000) for (const [k, v] of badgeCache) if (now - v.at > BADGE_KEEP_MS) badgeCache.delete(k);
    }
    if (now - goalCache.at > 5 * 60 * 1000) goalCache = { at: now, rows: await sb(`badge_goals?audience=eq.student&select=track,title,unit,${STAR_COLUMNS}&order=sort.asc`) };
  } catch (e) {
    // the list is still worth showing without badges
    return decorateBoard(board, { crowns: [], rows: {} }, []);
  }
  const rows = {};
  for (const id of ids) rows[id] = badgeCache.get(id)?.info || {};
  return decorateBoard(board, { crowns: badgeCrowns, rows }, goalCache.rows);
}

async function rpc(name, body) {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      'Accept-Profile': 'student',
      'Content-Profile': 'student',
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const scopeOf = v => (SCOPES.includes(v) ? v : 'class');

const line = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const block = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);

async function profileOf(studentId) {
  const [row] = await sb(`students_data?student_id=eq.${enc(studentId)}&select=student_id,student_name,class,section,session,version&limit=1`);
  if (!row) throw new Refusal('Your student record was not found.');
  return row;
}

// ── Cards in two languages ──────────────────────────────────────────────────
// public.card_twins pairs a Bangla Version card with its English Version twin.
// public.study_prefs keeps the version a student chose to read; without a choice
// it is the version of the student's own section (Q.studentVersion).
let twinCache = { at: 0, map: new Map() };

// The approved cards of a class with their search words, kept a minute so typing is quick.
const searchCache = new Map();   // class -> { at, rows }
const cardWords = r => [
  { text: r.topic, weight: 1 }, { text: r.chapter, weight: 0.8 }, { text: r.subject, weight: 0.6 },
  { text: r.card && r.card.front, weight: 0.95 }, { text: r.card && r.card.back, weight: 0.75 },
];
async function classCards(className) {
  const hit = searchCache.get(className);
  if (hit && Date.now() - hit.at < 60 * 1000) return hit.rows;
  const rows = await sbAll(`submissions?card_status=eq.approved&class_name=eq.${enc(className || '')}&select=id,subject,chapter,topic,version,card&order=id.asc`);
  rows.forEach(r => { r.index = fuzzyIndex(cardWords(r)); });
  searchCache.set(className, { at: Date.now(), rows });
  if (searchCache.size > 30) searchCache.delete(searchCache.keys().next().value);
  return rows;
}

async function twinMap() {
  if (Date.now() - twinCache.at < 30 * 1000) return twinCache.map;
  let rows = [];
  for (let from = 0; ; from += 1000) {
    const part = await sb('card_twins?select=bn_id,en_id&order=id.asc', { headers: { 'Accept-Profile': 'public', 'Content-Profile': 'public', 'Range-Unit': 'items', Range: `${from}-${from + 999}` } });
    rows = rows.concat(part);
    if (part.length < 1000) break;
  }
  twinCache = { at: Date.now(), map: new Map(rows.flatMap(t => [[Number(t.bn_id), Number(t.en_id)], [Number(t.en_id), Number(t.bn_id)]])) };
  return twinCache.map;
}

// The version this student reads: their own choice, else their section's.
async function versionFor(student, me) {
  const [row] = await sb(`study_prefs?audience=eq.student&user_id=eq.${enc(student)}&select=version`, { headers: { 'Accept-Profile': 'public', 'Content-Profile': 'public' } });
  const own = studentVersion({ version: me.version, class: me.class, section: me.section });
  const chosen = versionOf(row?.version);
  return { view: chosen || own || null, own: own || null, chosen: chosen || null };
}

// One card of each pair: the one in the version being read. Cards without a twin stay as they are.
function collapsePairs(rows, view, twinOf) {
  const byId = new Map(rows.map(r => [Number(r.id), r]));
  const taken = new Set();
  const out = [];
  for (const r of rows) {
    const id = Number(r.id);
    const twin = byId.get(twinOf.get(id));
    if (!twin) { out.push({ row: r, mate: twinOf.get(id) || null }); continue; }
    if (taken.has(id)) continue;
    taken.add(id); taken.add(Number(twin.id));
    const first = versionOf(r.version) === view || (versionOf(twin.version) !== view && id < Number(twin.id));
    out.push({ row: first ? r : twin, mate: Number(first ? twin.id : r.id), paired: true });
  }
  return out;
}

// Material may be shared with one session of the class; without one it is for all.
const forSession = (material, me) => !material.session
  || String(material.session).trim().toLowerCase() === String(me.session ?? '').trim().toLowerCase();

// ── Learning paths: material taken in a fixed order ─────────────────────────

async function pathsFor(me) {
  const rows = await sb(`study_paths?published=eq.true&archived=eq.false&class_name=eq.${enc(me.class || '')}&select=id,title,session,steps,created_by_name&order=id.asc`);
  return rows.filter(r => forSession(r, me));
}

// Walks each path in order: finished steps, then one open step, the rest locked.
// A step whose time is already there is written down as finished on the way.
// `materials` holds the approved ones; a step whose material is gone is left out.
async function walkPaths(student, paths, materials, spent) {
  if (!paths.length) return [];
  const rows = await sb(`study_step_done?student_id=eq.${enc(student)}&path_id=in.(${paths.map(p => p.id).join(',')})&select=path_id,material_id`);
  const done = new Set(rows.map(r => `${r.path_id}:${r.material_id}`));
  const earned = [];
  const walked = paths.map(path => {
    let open = false;     // the one step the student is on has been passed
    const steps = (path.steps || []).filter(s => materials.has(Number(s.material_id))).map(s => {
      const id = Number(s.material_id);
      const seconds = spent.get(`m:${id}`) || 0;
      let state = done.has(`${path.id}:${id}`) ? 'done' : open ? 'locked' : 'open';
      if (state === 'open' && seconds >= s.seconds) {
        state = 'done';
        earned.push({ path_id: path.id, material_id: id, student_id: student });
      }
      if (state === 'open') open = true;
      return { material_id: id, need: s.seconds, seconds, state };
    });
    return { ...path, steps };
  });
  if (earned.length) {
    // XP first: if saving the step then fails, the next visit pays nothing twice.
    const [rule] = await sb('xp_rules?key=eq.path_step&active=eq.true&select=xp');
    if (rule) {
      await sb('xp_ledger?on_conflict=student_id,kind,ref', {
        method: 'POST',
        body: [...new Set(earned.map(e => e.material_id))].map(id => ({ student_id: student, kind: 'path_step', ref: String(id), xp: Number(rule.xp) })),
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      });
    }
    await sb('study_step_done?on_conflict=path_id,material_id,student_id', {
      method: 'POST', body: earned, headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    });
  }
  return walked;
}

// The paths holding this material, walked for this student.
async function pathsHolding(student, me, materialId) {
  const paths = (await pathsFor(me)).filter(p => (p.steps || []).some(s => Number(s.material_id) === materialId));
  if (!paths.length) return [];
  const ids = [...new Set(paths.flatMap(p => p.steps.map(s => Number(s.material_id))))];
  const [live, progress] = await Promise.all([
    sb(`materials?id=in.(${ids.join(',')})&status=eq.approved&select=id`),
    sb(`study_progress?student_id=eq.${enc(student)}&item=in.(${ids.map(i => `"m:${i}"`).join(',')})&select=item,seconds`),
  ]);
  return walkPaths(student, paths, new Map(live.map(m => [Number(m.id), m])), new Map(progress.map(p => [p.item, p.seconds])));
}

// A card side has up to three pictures, each with its own description, placed
// side by side, one below another, or in a random mix. A card saved before this
// has one picture in front_image / back_image.
const PICTURES_PER_SIDE = 3;
const SIDES = ['front', 'back'];
const LAYOUTS = ['horizontal', 'vertical', 'random'];
const layoutOf = v => (LAYOUTS.includes(v) ? v : 'vertical');
const picsOf = (card, side) => {
  const list = Array.isArray(card?.[`${side}_pics`]) ? card[`${side}_pics`]
    : card?.[`${side}_image`] ? [{ url: card[`${side}_image`] }] : [];
  return list.filter((p, i) => typeof p?.url === 'string' && p.url && list.findIndex(o => o?.url === p.url) === i);
};

// A picture is either new (a data: address to upload) or one already on the card.
async function savePicture(value, saved, studentId) {
  if (saved.has(value)) return value;
  const match = String(value).match(/^data:(image\/(jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new Refusal('Only JPEG, PNG or WebP pictures can be used.');
  const buffer = Buffer.from(match[3], 'base64');
  if (buffer.length > 300 * 1024) throw new Refusal('That picture is too big. Try a smaller one.');
  const folder = String(studentId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const key = `study/${folder}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${match[2] === 'jpeg' ? 'jpg' : match[2]}`;
  const res = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${key}`, {
    method: 'POST',
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': match[1] },
    body: buffer,
  });
  if (!res.ok) throw new Error(`Upload failed ${res.status}`);
  return `${SB_URL}/storage/v1/object/public/${BUCKET}/${key}`;
}

function cleanSubmittedQuestion(raw) {
  const options = (Array.isArray(raw?.options) ? raw.options : []).slice(0, 4)
    .map((o, i) => ({ id: 'abcd'[i], text: line(o?.text ?? o, 500) }));
  const text = block(raw?.text, 2000);
  const correct = options.findIndex(o => o.id === String(raw?.correct ?? ''));
  if (!text) throw new Refusal('Write your question.');
  const filled = options.filter(o => o.text);
  if (filled.length < 2) throw new Refusal('Write at least two answer choices.');
  if (correct < 0 || !options[correct].text) throw new Refusal('Mark which choice is correct.');
  if (new Set(filled.map(o => o.text.toLowerCase())).size !== filled.length) throw new Refusal('Two choices are the same.');
  const kept = filled.map((o, i) => ({ id: 'abcd'[i], text: o.text, was: o.id }));
  return {
    text,
    options: kept.map(({ id, text: t }) => ({ id, text: t })),
    correct: [kept.find(o => o.was === options[correct].id).id],
    explanation: block(raw?.explanation, 1000),
  };
}

const folderOf = studentId => `s/${String(studentId).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
const publicFile = path => `${SB_URL}/storage/v1/object/public/${STORE}/${path}`;

function tagsFrom(payload) {
  const tags = {
    class_name: line(payload.class_name, 60), subject: line(payload.subject, 120),
    chapter: line(payload.chapter, 200), topic: line(payload.topic, 200),
  };
  if (Object.values(tags).some(v => !v)) throw new Refusal('Choose the class, subject, chapter and topic.');
  return tags;
}

async function chosenTeacher(teacherId, tags, me) {
  const lists = await rpc('card_form_lists', {});
  if (!lists.classes.includes(tags.class_name) && tags.class_name !== me.class) throw new Refusal('Choose a class from the list.');
  const teacher = lists.teachers.find(t => t.id === String(teacherId || ''));
  if (!teacher) throw new Refusal('Choose the teacher who will check it.');
  return teacher;
}

async function waitingMaterials(studentId) {
  return sb(`materials?owner_type=eq.student&owner_id=eq.${enc(studentId)}&status=eq.pending&select=id`);
}

// Any https address can be a video link (Drive, Facebook, Vimeo and so on). It opens from that website,
// and is stored as kind 'video' with vid 'link'; the screens show it as kind 'link'.
function videoLink(input) {
  let raw = String(input ?? '').trim();
  if (!raw || raw.length > 1000 || /\s/.test(raw)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || !/\.[a-z]{2,}$/i.test(url.hostname)) return null;
  return url.href;
}

const materialView = r => ({
  id: r.id, class_name: r.class_name, subject: r.subject, chapter: r.chapter, topic: r.topic, title: r.title,
  kind: r.kind, url: r.url, vid: r.vid, status: r.status, note: r.note, teacher_name: r.teacher_name,
});

const submissionView = r => ({
  id: r.id, class_name: r.class_name, subject: r.subject, chapter: r.chapter, topic: r.topic,
  teacher_id: r.teacher_id, teacher_name: r.teacher_name, card: r.card, question: r.question,
  card_status: r.card_status, question_status: r.question_status, note: r.note,
  reviewed_by_name: r.reviewed_by_name, submitted_at: r.submitted_at,
});

const actions = {
  // The number in the top corner. `visit`: the portal was just opened or returned
  // to (one counts each hour). Also writes anything new into the XP history.
  async xp_total(student, payload) {
    const me = { p_audience: 'student', p_user: student };
    if (payload.visit) await rpc('xp_visit', me);
    return { total: Number(await rpc('xp_sync', me)) || 0 };
  },
  async history(student) {
    const me = { p_audience: 'student', p_user: student };
    await rpc('xp_sync', me);
    return { rows: await rpc('xp_history', me) };
  },
  // The crown, stars and section rank shown in the top corner.
  async status(student) {
    const [goals, stats, extra, board, shop] = await Promise.all([
      sb(`badge_goals?audience=eq.student&select=track,title,unit,${STAR_COLUMNS}&order=sort.asc`),
      rpc('badge_stats', { p_student: student }),
      rpc('badge_extra', { p_audience: 'student', p_user: student }),
      rpc('xp_leaderboard', { p_student: student, p_scope: 'section', p_month: false }),
      sb('reward_settings?select=shop_open,star_gyanix&limit=1').catch(() => []),   // only to say what a new star pays
    ]);
    return {
      total: Number(stats.xp) || 0,
      tracks: [...goals.map(g => ({
        key: g.track, title: g.title, unit: g.unit, value: Math.floor(Number(stats[g.track]) || 0), ...starSet(g),
      })), ...(extra?.tracks || [])],
      // the school's own crowns, and badges given by hand
      crowns: extra?.crowns || [],
      awards: extra?.awards || [],
      // what stars 1..5 pay in Gyanix; only told while the shop is open
      gyanix_stars: shop[0] && shop[0].shop_open ? cleanStarGyanix(shop[0].star_gyanix) : null,
      rank: board.me ? { place: board.me.place, of: board.size, among: 'in your section' } : null,
      top: board.top,
    };
  },
  async get_xp(student) {
    const xp = await rpc('xp_summary', { p_student: student });
    return { ...xp, level: levelFor(xp.total), levels: levelsFor('student') };
  },
  async get_ranks(student, payload) {
    const scope = scopeOf(payload.scope);
    const month = payload.period === 'month';
    const board = await ranksWithBadges(student, scope, month);
    return { scope, period: month ? 'month' : 'all', ...board };
  },
  async get_winners(student, payload) {
    return { months: await rpc('xp_winners', { p_student: student, p_scope: scopeOf(payload.scope) }) };
  },

  // ── Writing a card ────────────────────────────────────────────────────────

  async card_form(student) {
    const [me, lists, listed] = await Promise.all([profileOf(student), rpc('card_form_lists', {}),
      sb('subject_names?uses=cs.{study}&select=name&order=name.asc', { headers: { 'Accept-Profile': 'teacher_staff' } })]);
    return { my_class: me.class, ...lists, subjects: listed.map(s => s.name) };
  },

  async my_cards(student) {
    const rows = await sb(`submissions?student_id=eq.${enc(student)}&author_type=eq.student&select=*&order=created_at.desc,id.desc&limit=50`);
    return { items: rows.map(submissionView), max_waiting: MAX_WAITING };
  },

  async submit_card(student, payload) {
    const me = await profileOf(student);
    let previous = null;
    if (payload.id) {
      [previous] = await sb(`submissions?id=eq.${Number(payload.id) || 0}&student_id=eq.${enc(student)}&author_type=eq.student&select=*`);
      if (!previous || (previous.card_status !== 'returned' && previous.question_status !== 'returned')) {
        throw new Refusal('This one cannot be changed any more.');
      }
    }
    const tags = tagsFrom(payload);
    const teacher = await chosenTeacher(payload.teacher_id, tags, me);

    const waiting = await sb(`submissions?student_id=eq.${enc(student)}&author_type=eq.student&${WAITING}&select=id`);
    if (waiting.filter(r => r.id !== previous?.id).length >= MAX_WAITING) {
      throw new Refusal(`You already have ${MAX_WAITING} waiting for a teacher. Wait until one is checked.`);
    }

    // An approved or rejected half stays exactly as it was.
    const redoCard = !previous || previous.card_status === 'returned';
    const redoQuestion = !previous || previous.question_status === 'returned';
    const question = redoQuestion ? cleanSubmittedQuestion(payload.question) : previous.question;

    let card = previous?.card;
    if (redoCard) {
      const front = block(payload.card?.front, 600);
      const back = block(payload.card?.back, 1500);
      const pics = Object.fromEntries(SIDES.map(side => [side, picsOf(payload.card, side)]));
      if (SIDES.some(side => pics[side].length > PICTURES_PER_SIDE)) throw new Refusal(`Use at most ${PICTURES_PER_SIDE} pictures on each side.`);
      if (!front && !pics.front.length) throw new Refusal('Write the front of the card.');
      if (!back && !pics.back.length) throw new Refusal('Write the back of the card.');
      const saved = new Set(SIDES.flatMap(side => picsOf(previous?.card, side).map(p => p.url)));
      card = { front, back };
      for (const side of SIDES) {
        card[`${side}_pics`] = [];
        card[`${side}_layout`] = layoutOf(payload.card?.[`${side}_layout`]);
        for (const p of pics[side]) card[`${side}_pics`].push({ url: await savePicture(p.url, saved, student), note: line(p.note, 200) });
      }
    }

    const now = new Date().toISOString();
    const row = {
      ...tags, version: versionOf(me.version), teacher_id: teacher.id, teacher_name: teacher.name, card, question,
      card_status: redoCard ? 'pending' : previous.card_status,
      question_status: redoQuestion ? 'pending' : previous.question_status,
      submitted_at: now, updated_at: now,
    };
    const [saved] = previous
      ? await sb(`submissions?id=eq.${previous.id}&student_id=eq.${enc(student)}`, { method: 'PATCH', body: row })
      : await sb('submissions', {
        method: 'POST',
        body: { ...row, student_id: student, student_name: me.student_name || '', student_class: me.class || '', student_section: me.section || '' },
      });
    return { item: submissionView(saved) };
  },

  // ── Studying cards ────────────────────────────────────────────────────────

  // The approved cards of the student's own class, grouped by topic.
  async card_decks(student) {
    const me = await profileOf(student);
    const [cards, views, twinOf, ver] = await Promise.all([
      sbAll(`submissions?card_status=eq.approved&class_name=eq.${enc(me.class || '')}&select=id,subject,chapter,topic,version&order=id.asc`),
      sbAll(`card_views?student_id=eq.${enc(student)}&studied_at=not.is.null&select=card_id&order=card_id.asc`),
      twinMap(),
      versionFor(student, me),
    ]);
    const done = new Set(views.map(v => v.card_id));
    const decks = new Map();
    for (const { row: c, mate } of collapsePairs(cards, ver.view, twinOf)) {
      const key = JSON.stringify([c.subject, c.chapter, c.topic]);
      const deck = decks.get(key) || { subject: c.subject, chapter: c.chapter, topic: c.topic, total: 0, done: 0 };
      deck.total++;
      if (done.has(c.id) || (mate && done.has(mate))) deck.done++;   // a card counts as studied in either language
      decks.set(key, deck);
    }
    const order = (a, b) => ['subject', 'chapter', 'topic'].reduce((r, k) => r || a[k].localeCompare(b[k], 'en', { numeric: true }), 0);
    return { my_class: me.class, decks: [...decks.values()].sort(order), version: ver.view, own_version: ver.own, chosen_version: ver.chosen };
  },

  // Any word → the topics that match, best match first. Typing mistakes and part words are
  // fine, and a card is found by its front, its back, or its topic, chapter and subject, in
  // either language of a Bangla / English pair.
  async card_search(student, payload) {
    const query = fuzzyQuery(String(payload.q ?? '').slice(0, 120));
    if (!query.length) return { q: '', decks: [] };
    const me = await profileOf(student);
    const [rows, views, twinOf, ver] = await Promise.all([
      classCards(me.class),
      sbAll(`card_views?student_id=eq.${enc(student)}&studied_at=not.is.null&select=card_id&order=card_id.asc`),
      twinMap(),
      versionFor(student, me),
    ]);
    const done = new Set(views.map(v => v.card_id));
    const byId = new Map(rows.map(r => [Number(r.id), r]));
    const decks = new Map();
    for (const { row: c, mate } of collapsePairs(rows, ver.view, twinOf)) {
      const key = JSON.stringify([c.subject, c.chapter, c.topic]);
      const deck = decks.get(key) || { subject: c.subject, chapter: c.chapter, topic: c.topic, total: 0, done: 0, score: 0, hits: 0, found: [] };
      deck.total++;
      if (done.has(c.id) || (mate && done.has(mate))) deck.done++;
      const twin = mate ? byId.get(Number(mate)) : null;
      const index = twin ? c.index.concat(twin.index) : c.index;
      const score = fuzzyScore(query, index);
      if (score) {
        deck.score = Math.max(deck.score, score);
        const content = fuzzyScore(query, index.slice(3, 5).concat(twin ? twin.index.slice(3, 5) : []));
        if (content) { deck.hits++; deck.found.push({ id: c.id, front: String(c.card.front || c.card.back || '').slice(0, 90), score: content }); }
      }
      decks.set(key, deck);
    }
    const found = [...decks.values()].filter(d => d.score > 0)
      .sort((a, b) => b.score - a.score || b.hits - a.hits || a.topic.localeCompare(b.topic, 'en', { numeric: true }))
      .slice(0, 40)
      .map(d => ({ ...d, score: Math.round(d.score * 100) / 100, found: d.found.sort((a, b) => b.score - a.score).slice(0, 2).map(f => f.front) }));
    return { q: String(payload.q ?? '').slice(0, 120), decks: found, version: ver.view };
  },

  async cards(student, payload) {
    const me = await profileOf(student);
    const filters = ['subject', 'chapter', 'topic'].map(k => `${k}=eq.${enc(String(payload[k] ?? ''))}`).join('&');
    const [all, views, twinOf, ver] = await Promise.all([
      sb(`submissions?card_status=eq.approved&class_name=eq.${enc(me.class || '')}&${filters}&select=id,author_type,student_id,student_name,student_section,card,version&order=id.asc&limit=1000`),
      sbAll(`card_views?student_id=eq.${enc(student)}&studied_at=not.is.null&select=card_id&order=card_id.asc`),
      twinMap(),
      versionFor(student, me),
    ]);
    const done = new Set(views.map(v => v.card_id));
    for (const v of views) { const m = twinOf.get(Number(v.card_id)); if (m) done.add(m); }   // studied in either language
    const rows = collapsePairs(all, ver.view, twinOf).map(x => x.row);
    // Classmates' new cards first, then your own, then the studied ones.
    // The related question is never sent.
    const rank = c => (c.studied ? 2 : c.mine ? 1 : 0);
    return {
      cards: rows.map(r => ({
        id: r.id, ...r.card, studied: done.has(r.id),
        by: r.author_type === 'teacher' ? `${r.student_name} (teacher)` : r.student_name,
        mine: r.author_type !== 'teacher' && r.student_id === student,
      }))
        .sort((a, b) => rank(a) - rank(b)),
    };
  },

  // The version this student reads, kept until changed. Blank goes back to their section's.
  async set_version(student, payload) {
    const me = await profileOf(student);
    const word = String(payload.version ?? '').trim();
    if (!word) {
      await sb(`study_prefs?audience=eq.student&user_id=eq.${enc(student)}`, { method: 'DELETE', headers: { 'Accept-Profile': 'public', 'Content-Profile': 'public' } });
    } else {
      const version = versionOf(word);
      if (!version) throw new Refusal('Choose Bangla Version or English Version.');
      await sb('study_prefs?on_conflict=audience,user_id', {
        method: 'POST',
        headers: { 'Accept-Profile': 'public', 'Content-Profile': 'public', Prefer: 'resolution=merge-duplicates,return=representation' },
        body: { audience: 'student', user_id: student, version, updated_at: new Date().toISOString() },
      });
    }
    const ver = await versionFor(student, me);
    return { version: ver.view, own_version: ver.own, chosen_version: ver.chosen };
  },
  async get_version(student) {
    const me = await profileOf(student);
    const ver = await versionFor(student, me);
    return { version: ver.view, own_version: ver.own, chosen_version: ver.chosen };
  },

  async open_card(student, payload) {
    return rpc('card_open', { p_student: student, p_card: Number(payload.id) || 0 });
  },

  async finish_card(student, payload) {
    return rpc('card_done', { p_student: student, p_card: Number(payload.id) || 0 });
  },

  // ── Library ───────────────────────────────────────────────────────────────

  async library(student) {
    const me = await profileOf(student);
    const [rows, progress, paths] = await Promise.all([
      sbAll(`materials?status=eq.approved&class_name=eq.${enc(me.class || '')}&select=id,subject,chapter,topic,title,kind,url,vid,owner_name,session&order=id.desc`),
      sbAll(`study_progress?student_id=eq.${enc(student)}&select=item,seconds&order=item.asc`),
      pathsFor(me),
    ]);
    const spent = new Map(progress.map(p => [p.item, p.seconds]));
    const mine = new Map(rows.filter(r => forSession(r, me)).map(r => [Number(r.id), r]));
    const walked = await walkPaths(student, paths, mine, spent);
    // material that belongs to a path is reached through the path, in its turn
    const inPath = new Set(walked.flatMap(p => p.steps.map(s => s.material_id)));
    return {
      my_class: me.class,
      paths: walked.filter(p => p.steps.length).map(p => ({
        id: p.id, title: p.title, by: p.created_by_name,
        steps: p.steps.map(s => {
          const m = mine.get(s.material_id);
          // a locked step says what it is, but not where it is
          return { ...s, title: m.title, kind: m.kind, ...(s.state === 'locked' ? {} : { url: m.url, vid: m.vid }) };
        }),
      })),
      items: [...mine.values()].filter(r => !inPath.has(Number(r.id)))
        .map(r => ({ ...r, owner_name: undefined, session: undefined, by: r.owner_name, seconds: spent.get(`m:${r.id}`) || 0 })),
      books: Object.fromEntries(progress.filter(p => p.item.startsWith('book:')).map(p => [p.item.slice(5), p.seconds])),
    };
  },

  // The viewer's sign of life. How much time it is worth is decided by the database.
  async study_beat(student, payload) {
    const item = String(payload.item || '');
    let part = null;
    let max = null;
    let step = null;      // set when the material is part of a learning path
    const book = /^book:[\w-]{10,80}$/.test(item);
    if (!book) {
      const id = /^m:(\d{1,12})$/.exec(item)?.[1];
      if (!id) throw new Refusal('Unknown study item.');
      const me = await profileOf(student);
      const [material] = await sb(`materials?id=eq.${id}&status=eq.approved&class_name=eq.${enc(me.class || '')}&select=kind,vid,session`);
      if (!material || !forSession(material, me)) throw new Refusal('This material is no longer in your library.');
      const holding = await pathsHolding(student, me, Number(id));
      if (holding.length) {
        const reachable = holding.filter(p => p.steps.some(s => s.material_id === Number(id) && s.state !== 'locked'));
        if (!reachable.length) throw new Refusal('Finish the earlier steps first.');
        step = { me, id: Number(id), path: (reachable.find(p => p.id === Number(payload.path)) || reachable[0]).id };
      }
      if (material.vid === 'link') throw new Refusal('Study time is not counted for a video on another website.');
      if (material.kind === 'pdf') {
        part = `p${Math.min(5000, Math.max(1, Math.floor(Number(payload.page) || 1)))}`;
        max = PAGE_MAX_SEC;
      } else {
        part = `v${Math.min(8640, Math.max(0, Math.floor((Number(payload.position) || 0) / VIDEO_PART_SEC)))}`;
        max = VIDEO_PART_SEC;
      }
    }
    const out = await rpc('study_beat', { p_student: student, p_item: item, p_part: part, p_part_max: max, p_restart: !!payload.restart });
    if (!step) return out;
    // with the new time counted, the step may now be finished
    const path = (await pathsHolding(student, step.me, step.id)).find(p => p.id === step.path);
    const now = path?.steps.find(s => s.material_id === step.id);
    return now ? { ...out, step: { seconds: now.seconds, need: now.need, done: now.state === 'done' } } : out;
  },

  // ── Sharing material ──────────────────────────────────────────────────────

  async my_materials(student) {
    const rows = await sb(`materials?owner_type=eq.student&owner_id=eq.${enc(student)}&select=*&order=created_at.desc,id.desc&limit=30`);
    return { items: rows.map(materialView), max_waiting: MAX_WAITING_MATERIAL };
  },

  // A one-off address to upload a PDF straight to storage.
  async upload_start(student, payload) {
    const size = Number(payload.size) || 0;
    if (payload.mime !== 'application/pdf') throw new Refusal('Only PDF files can be uploaded. Slides can be saved as PDF.');
    if (size <= 0 || size > PDF_MAX) throw new Refusal('The PDF must be 20 MB or smaller.');
    if ((await waitingMaterials(student)).length >= MAX_WAITING_MATERIAL) {
      throw new Refusal(`You already have ${MAX_WAITING_MATERIAL} materials waiting for a teacher.`);
    }
    const folder = folderOf(student);
    const used = await rpc('study_storage', { p_folder: folder });
    if (used.today >= 5) throw new Refusal('You have uploaded enough for today. Try again tomorrow.');
    if (used.bytes + size > STORE_MAX) throw new Refusal('The library is full at the moment. Ask your teacher, or share a YouTube link.');
    const path = `${folder}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.pdf`;
    const res = await fetch(`${SB_URL}/storage/v1/object/upload/sign/${STORE}/${path}`, {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const signed = res.ok ? await res.json() : null;
    if (!signed?.url) throw new Error(`Upload signing failed ${res.status}`);
    return { upload_url: `${SB_URL}/storage/v1${signed.url}`, url: publicFile(path) };
  },

  async submit_material(student, payload) {
    const me = await profileOf(student);
    const tags = tagsFrom(payload);
    const teacher = await chosenTeacher(payload.teacher_id, tags, me);
    const title = line(payload.title, 160);
    if (!title) throw new Refusal('Give it a title.');
    if ((await waitingMaterials(student)).length >= MAX_WAITING_MATERIAL) {
      throw new Refusal(`You already have ${MAX_WAITING_MATERIAL} materials waiting for a teacher.`);
    }
    let source;
    const file = String(payload.file_url || '');
    if (file) {
      const own = publicFile(`${folderOf(student)}/`);
      if (!file.startsWith(own) || !/^[\w-]+\.pdf$/.test(file.slice(own.length))) throw new Refusal('Upload the PDF again.');
      source = { kind: 'pdf', url: file };
    } else {
      const video = parseMediaUrl(String(payload.link || ''));
      const other = video?.type === 'youtube' ? null : videoLink(payload.link);
      if (video?.type !== 'youtube' && !other) throw new Refusal('That link does not look right. Paste the full address of the video (it starts with https://), or upload a PDF.');
      source = other ? { kind: 'video', url: other, vid: 'link' } : { kind: 'youtube', url: video.url, vid: video.vid };
    }
    const [saved] = await sb('materials', {
      method: 'POST',
      body: {
        ...tags, ...source, title, status: 'pending', owner_type: 'student', owner_id: student, owner_name: me.student_name || '',
        owner_class: [me.class, me.section].filter(Boolean).join(' '), teacher_id: teacher.id, teacher_name: teacher.name,
      },
    });
    return { item: materialView(saved) };
  },
};

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ result: 'error', message: 'Bad request.' }, { status: 400 }); }
  const { action, token, payload = {} } = body || {};
  if (!Object.prototype.hasOwnProperty.call(actions, action)) {
    return NextResponse.json({ result: 'error', message: 'Unknown action.' }, { status: 400 });
  }
  try {
    const pass = verifyStudyToken(token);
    if (!pass) return NextResponse.json({ result: 'error', message: 'Please sign in again.', code: 'reauth' }, { status: 401 });
    if (pass.preview && !PREVIEW_READ.has(action)) return NextResponse.json({ result: 'error', message: 'Preview only: nothing is saved.' }, { status: 400 });
    return NextResponse.json({ result: 'success', ...(await actions[action](pass.id, payload || {})) });
  } catch (e) {
    if (e instanceof Refusal) return NextResponse.json({ result: 'error', message: e.message }, { status: 400 });
    console.error('study', action, e);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
