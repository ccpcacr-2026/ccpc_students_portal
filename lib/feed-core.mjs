// Newsfeed rules and data access, shared by both portals. This file is identical in
// ccpc-teachers and ccpc-students: change one, copy it to the other.
//
// The caller decides who is asking and passes `me`:
//   { id, kind: 'staff'|'student', isAdmin, roles: [], canReviewStudent?: async student => bool,
//     approversFor?: async student => [staff ids] }
// Ids follow the Forum's convention: staff = app_users.user_id, students = 'student:' + student_id.
import { randomUUID } from 'node:crypto';

const URL_ = () => process.env.SUPABASE_URL;
const KEY = () => process.env.SUPABASE_SERVICE_KEY;
const BUCKET = 'feed';
const PAGE = 12;

export const DEFAULTS = {
  enabled: false,
  staff_posting: true,
  student_posting: true,
  student_approval: true,
  staff_approval: false,
  class_teacher_approves: true,
  approver_roles: ['Admin', 'VP', 'Cord'],
  staff_comments: true,
  student_comments: true,
  reactions: true,
  sharing: true,
  public_posts: true,
  max_photos: 6,
  posts_per_day: 20,
  video_staff: false,
  video_students: false,
  video_people: [],
  video_max_mb: 25,
  polls: true,
  mentions: true,
  powers: {},
};
export const REACTIONS = ['like', 'love', 'haha', 'wow', 'sad', 'clap'];
// A reaction is one of the six named ones, or any single emoji the person typed (stored as the emoji itself).
const _SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export function reactionKind(raw) {
  const k = String(raw == null ? '' : raw);
  if (REACTIONS.includes(k)) return k;
  if (!k || k.length > 16 || !/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(k)) return null;
  if (/\p{L}|\p{N}/u.test(k.replace(/[0-9#*]\ufe0f?\u20e3/gu, ''))) return null;   // letters and digits are not emoji (a keycap such as 1 + keycap is)
  if (_SEG && [..._SEG.segment(k)].length !== 1) return null;
  return k;
}
const PHOTO_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const VIDEO_TYPES = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
const ROLES = ['Admin', 'VP', 'Cord', 'Principal', 'HR'];

// Powers an Admin can hand to other levels. An Admin always has all of them. A power goes to whole levels (a role, or all
// teachers and staff) and/or to named people. Settings: powers = { pin: { levels: ['VP'], people: ['12019183'] }, ... }
export const POWERS = [
  ['pin', 'Pin a post to the top'],
  ['publish', 'Make a post public'],
  ['delete_any', 'Delete any post or comment'],
  ['see_seen', 'See who has seen a post'],
  ['poll', 'See who voted and close any poll'],
  ['audience', 'Change who can see any post'],
  ['no_approval', 'Post without waiting for approval and without the daily limit'],
  ['block', 'Block people from posting'],
  ['reports', 'See and close reports'],
  ['controls', 'Open the newsfeed controls and change the settings'],
];
export const POWER_LEVELS = ['VP', 'Cord', 'Principal', 'HR', 'Staff'];
const has = (me, key) => {
  if (me.isAdmin) return true;
  if (me.kind !== 'staff') return false;
  const g = ((me.settings || {}).powers || {})[key];
  if (!g) return false;
  return (g.people || []).includes(String(me.id)) || (g.levels || []).some(l => l === 'Staff' || (me.roles || []).includes(l));
};

class Refused extends Error {}
const no = message => { throw new Refused(message); };
const enc = v => encodeURIComponent(String(v));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = v => (UUID.test(String(v || '')) ? String(v) : no('That post could not be found.'));
const list = ids => ids.map(id => enc('"' + String(id).replace(/["\\]/g, '') + '"')).join(',');

async function db(path, method = 'GET', body = null, schema = 'teacher_staff', prefer = 'return=representation') {
  const res = await fetch(`${URL_()}/rest/v1/${path}`, {
    method, cache: 'no-store',
    headers: {
      apikey: KEY(), Authorization: `Bearer ${KEY()}`, 'Content-Type': 'application/json',
      'Accept-Profile': schema, 'Content-Profile': schema, Prefer: prefer,
    },
    body: body == null ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`db ${method} ${path.split('?')[0]} -> ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : [];
}

async function storage(path, method, body) {
  const res = await fetch(`${URL_()}/storage/v1/${path}`, {
    method, cache: 'no-store',
    headers: { apikey: KEY(), Authorization: `Bearer ${KEY()}`, 'Content-Type': 'application/json' },
    body: body == null ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { ok: res.ok, status: res.status, json, text };
}

let bucketReady = false;
async function ensureBucket() {
  if (bucketReady) return;
  const r = await storage(`bucket/${BUCKET}`, 'GET');
  if (!r.ok) {
    const made = await storage('bucket', 'POST', {
      id: BUCKET, name: BUCKET, public: false, file_size_limit: 100 * 1024 * 1024,
      allowed_mime_types: [...Object.keys(PHOTO_TYPES), ...Object.keys(VIDEO_TYPES)],
    });
    if (!made.ok && !/exist|duplicate/i.test(made.text)) throw new Error('bucket: ' + made.text.slice(0, 200));
  }
  bucketReady = true;
}

async function signUrls(paths) {
  const unique = [...new Set(paths.filter(Boolean))];
  if (!unique.length) return {};
  const r = await storage(`object/sign/${BUCKET}`, 'POST', { expiresIn: 6 * 3600, paths: unique });
  const out = {};
  if (r.ok && Array.isArray(r.json)) {
    for (const row of r.json) if (row.signedURL) out[row.path] = `${URL_()}/storage/v1${row.signedURL}`;
  }
  return out;
}

const folderOf = id => String(id).replace(/[^A-Za-z0-9_-]/g, '_');
const ownPath = (me, p) => typeof p === 'string' && p.startsWith(folderOf(me.id) + '/') && /^[A-Za-z0-9_-]+\/[0-9a-f-]+\.[a-z0-9]+$/.test(p);

async function fileSize(path) {
  const [dir, name] = path.split('/');
  const r = await storage(`object/list/${BUCKET}`, 'POST', { prefix: dir, search: name, limit: 2 });
  const hit = r.ok && Array.isArray(r.json) ? r.json.find(o => o.name === name) : null;
  return hit ? Number(hit.metadata?.size || 0) : null;
}
async function removeFiles(paths) {
  const p = paths.filter(Boolean);
  if (p.length) await storage(`object/${BUCKET}`, 'DELETE', { prefixes: p }).catch(() => {});
}

export async function loadSettings() {
  const rows = await db('system_settings?key=eq.newsfeed&select=value');
  let v = rows[0]?.value || {};
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = {}; } }
  return { ...DEFAULTS, ...v };
}

function cleanSettings(input, current) {
  const out = { ...current };
  for (const [k, def] of Object.entries(DEFAULTS)) {
    if (!(k in input)) continue;
    const v = input[k];
    if (typeof def === 'boolean') out[k] = !!v;
    else if (typeof def === 'number') {
      const n = Math.round(Number(v));
      const max = { max_photos: 12, posts_per_day: 500, video_max_mb: 100 }[k];
      if (Number.isFinite(n)) out[k] = Math.min(max, Math.max(1, n));
    } else if (k === 'powers') {
      const src = v && typeof v === 'object' ? v : {};
      out.powers = Object.fromEntries(POWERS.map(([key]) => {
        const g = src[key] || {};
        return [key, {
          levels: [...new Set((Array.isArray(g.levels) ? g.levels : []).filter(l => POWER_LEVELS.includes(l)))],
          people: [...new Set((Array.isArray(g.people) ? g.people : []).map(String).filter(x => x && !x.startsWith('student:')))].slice(0, 200),
        }];
      }));
    } else if (k === 'approver_roles') out[k] = [...new Set(['Admin', ...(Array.isArray(v) ? v : []).filter(r => ROLES.includes(r))])];
    else if (k === 'video_people') out[k] = [...new Set((Array.isArray(v) ? v : []).map(String))].slice(0, 2000);
  }
  return out;
}

// ── people ────────────────────────────────────────────────────────────────
const isStudentId = id => String(id).startsWith('student:');
const rawStudent = id => String(id).slice('student:'.length);

async function people(ids) {
  const out = {};
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  const staff = unique.filter(id => !isStudentId(id));
  const students = unique.filter(isStudentId).map(rawStudent);
  const [s, t] = await Promise.all([
    students.length ? db(`students_data?student_id=in.(${list(students)})&select=student_id,student_name,class,section,photo`, 'GET', null, 'student') : [],
    staff.length ? db(`users_profile?teacher_id=in.(${list(staff)})&select=teacher_id,full_name,photo_url,designation,shortname`) : [],
  ]);
  for (const r of t) out[r.teacher_id] = { id: String(r.teacher_id), kind: 'staff', name: r.full_name || String(r.teacher_id), photo: r.photo_url || null, sub: [r.designation || 'Staff', r.shortname].filter(Boolean).join(' · ') };
  for (const r of s) {
    const id = 'student:' + r.student_id;
    out[id] = { id, kind: 'student', name: r.student_name || 'Student', photo: r.photo || null, sub: ['Class ' + (r.class || ''), r.section].filter(Boolean).join(' · ') };
  }
  for (const id of unique) if (!out[id]) out[id] = { id, kind: isStudentId(id) ? 'student' : 'staff', name: isStudentId(id) ? 'Student' : 'Staff member', photo: null, sub: '' };
  return out;
}

async function studentRow(id) {
  const rows = await db(`students_data?student_id=eq.${enc(rawStudent(id))}&select=*`, 'GET', null, 'student');
  return rows[0] || null;
}

async function notify(ids, title, message, postId) {
  const to = [...new Set(ids.filter(Boolean).map(String))];
  if (!to.length) return;
  try {
    await db('notifications', 'POST', to.map(user_id => ({
      user_id, type: 'feed', title, message: String(message || '').slice(0, 180), data: { feed_post_id: postId }, is_read: false,
    })), 'teacher_staff', 'return=minimal');
  } catch (e) { console.error('[feed] notify', e.message); }
}

// Tells the people who commented on or reacted to a post that something happened on it.
// Someone who already has an unread notice about this post is not told again, so a busy
// post does not bury their notifications.
async function notifyFollowers(p, except, commentedTitle, reactedTitle, message) {
  try {
    const [c, r] = await Promise.all([
      db(`feed_comments?post_id=eq.${p.id}&limit=1000&select=author_id`),
      db(`feed_reactions?post_id=eq.${p.id}&limit=1000&select=user_id`),
    ]);
    const skip = new Set(except.filter(Boolean).map(String));
    const commented = new Set(c.map(x => x.author_id).filter(id => !skip.has(id)));
    const reacted = new Set(r.map(x => x.user_id).filter(id => !skip.has(id) && !commented.has(id)));
    const all = [...commented, ...reacted];
    for (let i = 0; i < all.length; i += 100) {
      const unread = await db(`notifications?type=eq.feed&is_read=eq.false&data->>feed_post_id=eq.${p.id}&user_id=in.(${list(all.slice(i, i + 100))})&select=user_id`);
      for (const n of unread) { commented.delete(n.user_id); reacted.delete(n.user_id); }
    }
    await notify([...commented], commentedTitle, message, p.id);
    await notify([...reacted], reactedTitle, message, p.id);
  } catch (e) { console.error('[feed] notify followers', e.message); }
}

const aboutRow = async id => (await db(`feed_profiles?user_id=eq.${enc(id)}&select=about`))[0]?.about || {};

// ── permissions ───────────────────────────────────────────────────────────
const hasApproverRole = (me, s) => me.kind === 'staff' && (me.isAdmin || me.roles.some(r => s.approver_roles.includes(r)));

async function canReviewAuthor(me, s, authorId, memo) {
  if (me.kind !== 'staff') return false;
  if (hasApproverRole(me, s)) return true;
  if (!isStudentId(authorId) || !s.class_teacher_approves || !me.canReviewStudent) return false;
  if (memo && authorId in memo) return memo[authorId];
  const row = await studentRow(authorId);
  const yes = !!row && !!(await me.canReviewStudent(row));
  if (memo) memo[authorId] = yes;
  return yes;
}

const needsApproval = (me, s) => (me.kind === 'student' ? s.student_approval : s.staff_approval && !has(me, 'no_approval'));
const canVideo = (me, s) => me.isAdmin || s.video_people.includes(String(me.id)) || (me.kind === 'student' ? s.video_students : s.video_staff);

async function isBlocked(me) {
  if (me.isAdmin) return false;
  const rows = await db(`feed_blocks?user_id=eq.${enc(me.id)}&select=user_id`);
  return rows.length > 0;
}

async function visiblePost(me, s, id, memo) {
  const rows = await db(`feed_posts?id=eq.${uuid(id)}&select=*`);
  const p = rows[0];
  if (!p) no('This post is no longer available.');
  if (p.author_id === String(me.id) || (await canReviewAuthor(me, s, p.author_id, memo))) return p;
  if (p.status === 'approved' && mayView(me, p, isSelective(p) ? await audienceCtx(me) : null, true)) return p;
  return no('This post is no longer available.');
}

// ── who can see a post (its audience) ─────────────────────────────────────
// feed_posts.audience: { mode: 'ccpc' } (everyone signed in, the default) or
// { mode: 'selective', classes: [{ class, section }], clubs: [{ club_id, branch_id, label }], staff: bool, people: [{ id, name, sub }] }.
// The author and an Admin always see their post. A post with a chosen audience is never public.
const nrm = v => String(v == null ? '' : v).trim().toLowerCase();
const CCPC = { mode: 'ccpc' };
const isSelective = p => !!p && !!p.audience && p.audience.mode === 'selective';
let classCache = { at: 0, list: [] };
async function classSections() {
  if (Date.now() - classCache.at < 300000 && classCache.list.length) return classCache.list;
  const seen = new Map();
  for (let offset = 0; offset < 20000; offset += 1000) {
    const rows = await db(`students_data?select=class,section&order=student_id.asc&limit=1000&offset=${offset}`, 'GET', null, 'student');
    for (const r of rows) if (r.class) { const k = nrm(r.class) + '|' + nrm(r.section); if (!seen.has(k)) seen.set(k, { class: r.class, section: r.section || '' }); }
    if (rows.length < 1000) break;
  }
  classCache = { at: Date.now(), list: [...seen.values()].sort((a, b) => String(a.class).localeCompare(String(b.class), 'en', { numeric: true }) || String(a.section).localeCompare(String(b.section))) };
  return classCache.list;
}
// What the viewer belongs to: their class (student), the classes they are class teacher of (staff), their clubs.
async function audienceCtx(me) {
  const ctx = { clubOk: await clubViewer(me), mine: [] };
  try {
    if (me.kind === 'student') {
      const r = await studentRow(me.id);
      if (r) ctx.mine = [{ class: nrm(r.class), section: nrm(r.section) }];
    } else if (!me.isAdmin) {
      const rows = await db(`class_teacher_assignments?user_id=eq.${enc(me.id)}&select=class,section`, 'GET', null, 'student');
      ctx.mine = rows.map(r => ({ class: nrm(r.class), section: nrm(r.section) }));
    }
  } catch (e) { console.error('[feed] audience ctx', e.message); }
  return ctx;
}
// `room`: the Class room is open to every teacher and staff member, so a post for some classes can be read (and answered)
// by any of them. The main newsfeed keeps the stricter rule.
function mayView(me, p, ctx, room) {
  if (!isSelective(p) || p.author_id === String(me.id) || me.isAdmin) return true;
  const a = p.audience;
  if (room && me.kind === 'staff' && (a.classes || []).length) return true;
  if ((a.people || []).some(x => String(x.id) === String(me.id))) return true;
  if (a.staff && me.kind === 'staff') return true;
  if ((a.classes || []).some(c => ctx.mine.some(m => m.class === nrm(c.class) && (!nrm(c.section) || !m.section || m.section === nrm(c.section))))) return true;
  if ((a.clubs || []).some(c => ctx.clubOk({ club_id: c.club_id, branch_id: c.branch_id ?? null }))) return true;
  return false;
}
async function onlyVisible(me, rows) {
  if (!rows.some(isSelective)) return rows;
  const ctx = await audienceCtx(me);
  return rows.filter(p => mayView(me, p, ctx));
}
function audienceLabel(a) {
  if (!a || a.mode !== 'selective') return 'CCPC';
  const parts = [
    ...(a.classes || []).map(c => `Class ${c.class}${c.section ? ' ' + c.section : ''}`),
    ...(a.clubs || []).map(c => c.label),
    ...(a.staff ? ['Staff'] : []),
    ...((a.people || []).length ? [`${a.people.length} ${a.people.length === 1 ? 'person' : 'people'}`] : []),
  ];
  return parts.length > 3 ? `${parts.slice(0, 3).join(', ')} +${parts.length - 3}` : parts.join(', ') || 'Only some people';
}
async function existingPeople(ids) {
  const staff = ids.filter(id => !isStudentId(id)), students = ids.filter(isStudentId).map(rawStudent);
  const [t, st] = await Promise.all([
    staff.length ? db(`users_profile?teacher_id=in.(${list(staff)})&select=teacher_id`) : [],
    students.length ? db(`students_data?student_id=in.(${list(students)})&select=student_id`, 'GET', null, 'student') : [],
  ]);
  return new Set([...t.map(r => String(r.teacher_id)), ...st.map(r => 'student:' + r.student_id)]);
}
// What the person asked for -> what is stored. Students may pick only their own class and clubs.
async function cleanAudience(me, input) {
  if (!input || input.mode !== 'selective') return CCPC;
  const out = { mode: 'selective', classes: [], clubs: [], staff: false, people: [] };
  const known = await classSections();
  const ownRow = me.kind === 'student' ? await studentRow(me.id) : null;
  for (const c of (Array.isArray(input.classes) ? input.classes : []).slice(0, 80)) {
    const hit = known.find(k => nrm(k.class) === nrm(c.class) && (!nrm(c.section) || nrm(k.section) === nrm(c.section)));
    if (!hit) continue;
    if (ownRow && !(nrm(ownRow.class) === nrm(hit.class) && (!nrm(c.section) || nrm(ownRow.section) === nrm(c.section)))) no('You can choose only your own class.');
    const dup = out.classes.some(x => nrm(x.class) === nrm(hit.class) && nrm(x.section) === (nrm(c.section) ? nrm(hit.section) : ''));
    if (!dup) out.classes.push({ class: hit.class, section: nrm(c.section) ? hit.section : '' });
  }
  const wantClubs = Array.isArray(input.clubs) ? input.clubs : [];
  if (wantClubs.length) {
    const targets = await clubTargets(me);
    for (const c of wantClubs.slice(0, 40)) {
      const t = targets.find(x => String(x.club_id) === String(c.club_id) && String(x.branch_id ?? '') === String(c.branch_id ?? ''));
      if (!t) no('You can choose only your own clubs.');
      if (!out.clubs.some(x => String(x.club_id) === String(t.club_id) && String(x.branch_id ?? '') === String(t.branch_id ?? ''))) out.clubs.push({ club_id: t.club_id, branch_id: t.branch_id, label: t.label });
    }
  }
  if (input.staff) { if (me.kind === 'student') no('Students cannot choose the staff.'); out.staff = true; }
  const wantPeople = [...new Set((Array.isArray(input.people) ? input.people : []).map(x => String(x && x.id != null ? x.id : x)).filter(Boolean))].slice(0, 100);
  if (wantPeople.length) {
    if (me.kind === 'student') no('Students cannot choose single people.');
    const found = await existingPeople(wantPeople), who = await people(wantPeople.filter(id => found.has(id)));
    out.people = wantPeople.filter(id => found.has(id)).map(id => ({ id, name: who[id].name, sub: who[id].sub }));
  }
  if (!out.classes.length && !out.clubs.length && !out.staff && !out.people.length) no('Choose who can see this post.');
  return out;
}

// ── tags (@name) and polls ────────────────────────────────────────────────
// A tag is stored as { id, name } next to the text; the text itself holds the plain "@Name".
const MENTION_MAX = 20;

// People one may tag: staff can tag anyone, a student can tag classmates and any teacher.
async function searchPeople(me, raw) {
  const text = String(raw || '').replace(/[,()"\\*%:&]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (text.length < 2) return [];
  const like = enc(`*${text}*`);
  let classFilter = '';
  if (me.kind === 'student') {
    const mine = await studentRow(me.id);
    if (!mine) return [];
    classFilter = `&class=eq.${enc(mine.class)}`;
  }
  const [st, t] = await Promise.all([
    db(`students_data?student_name=ilike.${like}${classFilter}&order=student_name.asc&limit=8&select=student_id`, 'GET', null, 'student'),
    db(`users_profile?or=(full_name.ilike.${like},shortname.ilike.${like})&order=full_name.asc&limit=8&select=teacher_id`),
  ]);
  const ids = [...t.map(r => String(r.teacher_id)), ...st.map(r => 'student:' + r.student_id)].filter(id => id !== String(me.id));
  const who = await people(ids);
  return ids.map(id => who[id]);
}

// What the person tagged -> what is stored: only real people they may tag, and only those whose @name is still in the text.
async function cleanMentions(me, s, input, body) {
  if (!s.mentions || !Array.isArray(input) || !input.length) return [];
  const ids = [...new Set(input.map(x => String(x && x.id != null ? x.id : x)).filter(Boolean))].filter(id => id !== String(me.id)).slice(0, MENTION_MAX);
  if (!ids.length) return [];
  const found = await existingPeople(ids);
  let ok = ids.filter(id => found.has(id));
  if (me.kind === 'student') {
    const sids = ok.filter(isStudentId);
    if (sids.length) {
      const mine = await studentRow(me.id);
      const rows = mine ? await db(`students_data?student_id=in.(${list(sids.map(rawStudent))})&class=eq.${enc(mine.class)}&select=student_id`, 'GET', null, 'student') : [];
      const same = new Set(rows.map(r => 'student:' + r.student_id));
      ok = ok.filter(id => !isStudentId(id) || same.has(id));
    }
  }
  if (!ok.length) return [];
  const who = await people(ok);
  const text = nrm(body);
  return ok.filter(id => text.includes('@' + nrm(who[id].name))).map(id => ({ id, name: who[id].name }));
}

// Of these people, who can see a post that has a chosen audience (so nobody is told about a post they cannot open).
async function canSeeIds(p, ids) {
  const a = p.audience || {}, classes = a.classes || [], chosen = a.people || [];
  const students = ids.filter(id => isStudentId(id) && id !== p.author_id && !chosen.some(x => String(x.id) === id));
  const rows = students.length && classes.length ? await db(`students_data?student_id=in.(${list(students.map(rawStudent))})&select=student_id,class,section`, 'GET', null, 'student') : [];
  const byId = Object.fromEntries(rows.map(r => ['student:' + r.student_id, r]));
  return ids.filter(id => {
    if (id === p.author_id || chosen.some(x => String(x.id) === id)) return true;
    if (!isStudentId(id)) return !!a.staff;
    const r = byId[id];
    return !!r && classes.some(c => nrm(c.class) === nrm(r.class) && (!nrm(c.section) || nrm(c.section) === nrm(r.section)));
  });
}

// Tells the tagged people. Returns who was told, so they are not told again for the same thing.
async function tellMentioned(me, p, mentions, what, body, skipIds = []) {
  const skip = new Set([String(me.id), ...skipIds.filter(Boolean).map(String)]);
  let to = mentions.map(m => m.id).filter(id => !skip.has(id));
  if (to.length && isSelective(p)) to = await canSeeIds(p, to);
  if (!to.length) return [];
  const name = (await people([me.id]))[String(me.id)].name;
  await notify(to, `${name} tagged you in ${what}`, body, p.id);
  return to;
}

// A poll as stored: the question is the post's text, the choices live here.
function cleanPoll(input) {
  if (!input || typeof input !== 'object') return null;
  const texts = (Array.isArray(input.options) ? input.options : []).map(t => String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, 100)).filter(Boolean);
  const options = texts.filter((t, i) => texts.findIndex(x => nrm(x) === nrm(t)) === i);
  if (options.length < 2) no('A poll needs at least two different choices.');
  if (options.length > 8) no('A poll can have up to 8 choices.');
  const days = Number(input.days);
  return {
    options: options.map((text, i) => ({ id: 'o' + (i + 1), text })),
    multiple: !!input.multiple,
    closes_at: [1, 3, 7].includes(days) ? new Date(Date.now() + days * 864e5).toISOString() : null,
  };
}
const pollClosed = poll => !!poll && !!poll.closes_at && new Date(poll.closes_at) <= new Date();
// A poll as shown to one person: counts for everyone, their own choices, and who may close it or see the names.
function pollView(me, p, votes) {
  if (!p.poll) return null;
  const counts = {}, voters = new Set(), mine = [];
  for (const v of votes) {
    counts[v.option_id] = (counts[v.option_id] || 0) + 1;
    voters.add(v.user_id);
    if (v.user_id === String(me.id)) mine.push(v.option_id);
  }
  const closed = pollClosed(p.poll), owner = p.author_id === String(me.id) || has(me, 'poll');
  return {
    options: p.poll.options.map(o => ({ id: o.id, text: o.text, votes: counts[o.id] || 0 })),
    multiple: !!p.poll.multiple, closes_at: p.poll.closes_at || null, closed,
    voters: voters.size, mine, can_close: !closed && owner, can_see_voters: owner,
  };
}
async function pollVotes(postId) {
  const out = [];
  for (let offset = 0; offset < 50000; offset += 1000) {
    const rows = await db(`feed_poll_votes?post_id=eq.${postId}&order=user_id.asc,option_id.asc&limit=1000&offset=${offset}&select=user_id,option_id`);
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

// ── shaping posts for the screen ──────────────────────────────────────────
async function present(me, s, rows, prefiltered) {
  if (!prefiltered) rows = await onlyVisible(me, rows);
  if (!rows.length) return [];
  const ids = rows.map(p => p.id);
  const shareIds = [...new Set(rows.map(p => p.share_of).filter(Boolean))];
  const [reactions, comments, saves, sharedAll] = await Promise.all([
    db(`feed_reactions?post_id=in.(${ids.join(',')})&select=post_id,user_id,kind`),
    db(`feed_comments?post_id=in.(${ids.join(',')})&select=post_id`),
    db(`feed_saves?post_id=in.(${ids.join(',')})&user_id=eq.${enc(me.id)}&select=post_id`),
    shareIds.length ? db(`feed_posts?id=in.(${shareIds.join(',')})&status=eq.approved&select=*`) : [],
  ]);
  // (an original whose audience is limited is never shown inside a share)
  const shared = sharedAll.filter(p => !isSelective(p));
  const [who, urls] = await Promise.all([
    people([...rows, ...shared].map(p => p.author_id)),
    signUrls([...rows, ...shared].flatMap(p => [...(p.photos || []), p.video_path])),
  ]);
  const media = p => ({ photos: (p.photos || []).map(x => ({ path: x, url: urls[x] })).filter(x => x.url), video: p.video_path ? urls[p.video_path] || null : null });
  const votesOf = {};
  await Promise.all(rows.filter(p => p.poll).map(async p => { votesOf[p.id] = await pollVotes(p.id).catch(e => { console.error('[feed] poll votes', e.message); return []; }); }));
  const sharedById = Object.fromEntries(shared.map(p => [p.id, p]));
  // Admin sees the seen count of every post, everyone else only of their own posts (not the names).
  const countFor = rows.filter(p => has(me, 'see_seen') || p.author_id === String(me.id));
  const views = countFor.length ? await viewCounts(countFor) : null;
  const memo = {};
  const out = [];
  for (const p of rows) {
    const mine = p.author_id === String(me.id);
    const reviewer = await canReviewAuthor(me, s, p.author_id, memo);
    const counts = {};
    let my = null, total = 0;
    for (const r of reactions) if (r.post_id === p.id) { counts[r.kind] = (counts[r.kind] || 0) + 1; total++; if (r.user_id === String(me.id)) my = r.kind; }
    const orig = p.share_of ? sharedById[p.share_of] : null;
    out.push({
      id: p.id, author: who[p.author_id], body: p.body, mentions: p.mentions || [], ...media(p),
      poll: pollView(me, p, votesOf[p.id] || []),
      status: p.status, reject_reason: mine || reviewer ? p.reject_reason : null,
      is_public: p.is_public, is_pinned: p.is_pinned, edited: !!p.edited_at,
      at: p.published_at || p.created_at,
      reactions: counts, total, mine: my,
      comments: comments.filter(c => c.post_id === p.id).length,
      saved: saves.some(x => x.post_id === p.id),
      ...(views && views[p.id] != null ? { views: views[p.id] } : {}),
      audience_label: audienceLabel(p.audience),
      ...(isSelective(p) && (mine || has(me, 'audience')) ? { audience: p.audience } : {}),
      share: p.is_share ? (orig ? { id: orig.id, author: who[orig.author_id], body: orig.body, mentions: orig.mentions || [], ...media(orig), at: orig.published_at || orig.created_at } : { gone: true }) : null,
      can: {
        edit: mine,
        audience: mine || has(me, 'audience'),
        delete: mine || has(me, 'delete_any') || (reviewer && isStudentId(p.author_id)),
        review: reviewer && p.status !== 'approved',
        pin: has(me, 'pin') && p.status === 'approved',
        publish: has(me, 'publish') && s.public_posts && p.status === 'approved',
      },
    });
  }
  return out;
}

// Who has seen which post. Each person's feed_profiles row keeps { _views: { p<post id>: first seen } }.
const viewKey = id => 'p' + String(id).replace(/-/g, '').toLowerCase();
const VIEWS_KEPT = 1500;
async function everyRow(path) {
  const out = [];
  for (let offset = 0; offset < 50000; offset += 1000) {
    const rows = await db(`${path}&order=user_id.asc&limit=1000&offset=${offset}`);
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
async function viewCounts(rows) {
  const counts = Object.fromEntries(rows.map(p => [p.id, 0]));
  try {
    const all = await everyRow('feed_profiles?about->>_views=not.is.null&select=user_id,v:about->_views');
    for (const p of rows) {
      const k = viewKey(p.id);
      for (const r of all) if (r.v?.[k] && String(r.user_id) !== p.author_id) counts[p.id]++;
    }
  } catch (e) { console.error('[feed] view counts', e.message); return null; }
  return counts;
}

const cursorOf = v => { const d = new Date(String(v || '')); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };

async function pendingFor(me, s) {
  if (me.kind !== 'staff') return [];
  const rows = await db('feed_posts?status=eq.pending&order=created_at.asc&limit=300&select=*');
  const memo = {};
  const out = [];
  for (const p of rows) if (p.author_id !== String(me.id) || me.isAdmin) { if (await canReviewAuthor(me, s, p.author_id, memo)) out.push(p); }
  return out;
}

async function tellSharedAuthor(sharerId, originalId, newPostId) {
  try {
    const orig = (await db(`feed_posts?id=eq.${originalId}&select=author_id,body`))[0];
    if (!orig || orig.author_id === String(sharerId)) return;
    const who = await people([sharerId]);
    await notify([orig.author_id], `${who[String(sharerId)].name} shared your post`, orig.body, newPostId);
  } catch (e) { console.error('[feed] notify share', e.message); }
}

// ── club notices ──────────────────────────────────────────────────────────
// A notice posted in Clubs is club activity, so it also appears in the newsfeed — but only for that
// club's people: its members, its club teachers (a branch notice stays with that branch), whoever
// posted it, and Admin, VP and Cord.
async function clubViewer(me) {
  if (me.kind === 'student') {
    const rows = await db(`club_memberships?student_id=eq.${enc(rawStudent(me.id))}&select=club_id,branch_id`, 'GET', null, 'student');
    return n => rows.some(r => String(r.club_id) === String(n.club_id) && (n.branch_id == null || String(r.branch_id) === String(n.branch_id)));
  }
  if (me.isAdmin || me.roles.some(r => ['Admin', 'VP', 'Cord'].includes(r))) return () => true;
  const rows = await db(`club_teachers?user_id=eq.${enc(me.id)}&select=club_id,branch_id`);
  return n => String(n.posted_by) === String(me.id)
    || rows.some(r => String(r.club_id) === String(n.club_id) && (n.branch_id == null || r.branch_id == null || String(r.branch_id) === String(n.branch_id)));
}

async function presentNotices(rows) {
  if (!rows.length) return [];
  const clubIds = [...new Set(rows.map(n => n.club_id))];
  const branchIds = [...new Set(rows.map(n => n.branch_id).filter(x => x != null))];
  const [clubs, branches, who] = await Promise.all([
    db(`clubs?id=in.(${list(clubIds)})&select=id,name,badge_url`),
    branchIds.length ? db(`club_branches?id=in.(${list(branchIds)})&select=id,name`) : [],
    people(rows.map(n => n.posted_by)),
  ]);
  return rows.map(n => {
    const club = clubs.find(c => String(c.id) === String(n.club_id));
    const branch = branches.find(b => String(b.id) === String(n.branch_id));
    return {
      id: 'club-' + n.id, body: String(n.message || ''), at: n.created_at,
      author: who[String(n.posted_by)] || { id: '', kind: 'staff', name: 'Club', photo: null, sub: '' },
      club: { name: club?.name || 'Club', branch: branch?.name || null, badge: club?.badge_url || null },
    };
  });
}

// The notices that belong between two moments of the feed. Never allowed to break the feed itself.
async function clubNotices(me, after, before, text = '') {
  try {
    let q = 'club_notices?select=*&order=created_at.desc&limit=200';
    if (after) q += `&created_at=gte.${enc(after)}`;
    if (before) q += `&created_at=lt.${enc(before)}`;
    const rows = await db(q);
    if (!rows.length) return [];
    const find = text.toLowerCase();
    const sees = await clubViewer(me);
    return await presentNotices(rows.filter(n => sees(n) && (!find || String(n.message || '').toLowerCase().includes(find))));
  } catch (e) { console.error('[feed] club notices', e.message); return []; }
}

// Who can write in which club: a member in their own branch, a club teacher in the branches they
// teach (a whole-club teacher in all of them), and Admin, VP and Cord anywhere.
async function clubTargets(me) {
  let rows = null;
  if (me.kind === 'student') rows = await db(`club_memberships?student_id=eq.${enc(rawStudent(me.id))}&select=club_id,branch_id`, 'GET', null, 'student');
  else if (!(me.isAdmin || me.roles.some(r => ['Admin', 'VP', 'Cord'].includes(r)))) rows = await db(`club_teachers?user_id=eq.${enc(me.id)}&select=club_id,branch_id`);
  if (rows && !rows.length) return [];
  const ids = rows ? list([...new Set(rows.map(r => r.club_id))]) : null;
  const [clubs, branches] = await Promise.all([
    db(`clubs?${ids ? `id=in.(${ids})&` : ''}order=name.asc&select=id,name`),
    db(`club_branches?${ids ? `club_id=in.(${ids})&` : ''}order=name.asc&select=id,club_id,name`),
  ]);
  const out = [];
  for (const c of clubs) {
    const own = (rows || []).filter(r => String(r.club_id) === String(c.id));
    const mine = branches.filter(b => String(b.club_id) === String(c.id));
    const whole = !rows || own.some(r => r.branch_id == null);
    if (whole) out.push({ club_id: c.id, branch_id: null, label: me.kind === 'student' ? c.name : `${c.name} · Whole club` });
    for (const b of mine) {
      if (!rows || (me.kind !== 'student' && whole) || own.some(r => String(r.branch_id) === String(b.id))) out.push({ club_id: c.id, branch_id: b.id, label: `${c.name} · ${b.name}` });
    }
  }
  return out;
}

async function clubReviewer(me) {
  if (me.kind !== 'staff') return () => false;
  if (me.isAdmin || me.roles.some(r => ['Admin', 'VP', 'Cord'].includes(r))) return () => true;
  const rows = await db(`club_teachers?user_id=eq.${enc(me.id)}&select=club_id,branch_id`);
  return n => rows.some(r => String(r.club_id) === String(n.club_id) && (r.branch_id == null || String(r.branch_id) === String(n.branch_id)));
}

async function clubPeople(n, withMembers) {
  const club = enc(n.club_id), branch = n.branch_id == null ? null : enc(n.branch_id);
  const [teachers, leaders, members] = await Promise.all([
    db(`club_teachers?club_id=eq.${club}&select=user_id,branch_id`),
    db(`app_users?or=(role.ilike.*VP*,role.ilike.*Cord*)&select=user_id,role`),
    withMembers ? db(`club_memberships?club_id=eq.${club}${branch ? `&branch_id=eq.${branch}` : ''}&select=student_id`, 'GET', null, 'student') : [],
  ]);
  return [
    ...members.map(m => 'student:' + m.student_id),
    ...teachers.filter(t => !branch || t.branch_id == null || String(t.branch_id) === String(n.branch_id)).map(t => String(t.user_id)),
    ...leaders.filter(u => String(u.role || '').split(',').some(r => ['VP', 'Cord'].includes(r.trim()))).map(u => String(u.user_id)),
  ];
}

async function tellClub(ids, except, title, message, data) {
  const to = [...new Set(ids.map(String))].filter(id => id !== String(except));
  if (!to.length) return;
  try {
    await db('notifications', 'POST', to.map(user_id => ({ user_id, type: 'club_notice', title, message: String(message || '').slice(0, 180), data, is_read: false })), 'teacher_staff', 'return=minimal');
  } catch (e) { console.error('[feed] club notify', e.message); }
}

async function publishNotice(n) {
  const [row] = await db('club_notices', 'POST', { club_id: n.club_id, branch_id: n.branch_id, posted_by: n.author_id, message: n.message });
  const [shown] = await presentNotices([row]);
  const name = [shown.club.name, shown.club.branch].filter(Boolean).join(' · ');
  await tellClub(await clubPeople(n, true).catch(() => []), n.author_id, `${name}: new notice`, n.message, { club_notice_id: String(row.id) });
  return shown;
}

// Members' club posts waiting for a club teacher. They become club notices only once approved.
async function waitingNotices(me) {
  try {
    let rows = await db('club_post_requests?order=created_at.desc&limit=100&select=*', 'GET', null, 'public');
    if (!rows.length) return [];
    const may = await clubReviewer(me);
    rows = rows.filter(n => n.author_id === String(me.id) || may(n));
    const shown = await presentNotices(rows.map(n => ({ ...n, posted_by: n.author_id })));
    return shown.map((p, i) => ({ ...p, id: 'clubwait-' + rows[i].id, waiting: { id: String(rows[i].id), review: may(rows[i]) } }));
  } catch (e) { console.error('[feed] club requests', e.message); return []; }
}

// ── class posts ───────────────────────────────────────────────────────────
// Posts made in the Class tab also appear in the CCPC tab. Who may see one is decided by the portal
// that is asking (me.visibleClassPosts), with the same rule its Class tab uses.
const CLASS_DAYS = 122;
const classQuery = () => `forum_posts?section=eq.student&is_system=eq.false&last_activity_at=gte.${enc(new Date(Date.now() - CLASS_DAYS * 864e5).toISOString())}&order=created_at.desc`;
const classLabel = a => (a?.mode === 'students' ? 'Selected students' : ['Class ' + (a?.class || ''), a?.mode === 'class_section' && a?.section].filter(Boolean).join(' · '));

async function classPosts(me, after, before, text = '') {
  if (!me.visibleClassPosts) return [];
  try {
    let q = classQuery() + '&limit=200&select=id,body,photo_urls,author_id,audience,section,reply_count,created_at';
    if (after) q += `&created_at=gte.${enc(after)}`;
    if (before) q += `&created_at=lt.${enc(before)}`;
    if (text) q += `&body=ilike.${enc(`*${text}*`)}`;
    const rows = await db(q);
    if (!rows.length) return [];
    const seen = await me.visibleClassPosts(rows);
    if (!seen.length) return [];
    const who = await people(seen.map(p => p.author_id));
    return seen.map(p => ({
      id: 'class-' + p.id, body: String(p.body || ''), at: p.created_at, author: who[String(p.author_id)],
      photos: (Array.isArray(p.photo_urls) ? p.photo_urls : []).filter(u => typeof u === 'string' && /^https?:\/\//.test(u)).map(url => ({ url })),
      klass: { id: String(p.id), name: classLabel(p.audience), replies: Number(p.reply_count) || 0 },
    }));
  } catch (e) { console.error('[feed] class posts', e.message); return []; }
}

// ── actions ───────────────────────────────────────────────────────────────
const actions = {
  async boot(me, s) {
    const [who, blocked, pending, reports] = await Promise.all([
      people([me.id]),
      isBlocked(me),
      pendingFor(me, s),
      has(me, 'reports') ? db('feed_reports?status=eq.open&select=id') : [],
    ]);
    return {
      enabled: s.enabled, me: who[String(me.id)], admin: !!me.isAdmin, blocked,
      power: Object.fromEntries(POWERS.map(([key]) => [key, has(me, key)])),
      pending: pending.length, reports: reports.length,
      approver: hasApproverRole(me, s) || pending.length > 0,
      can: {
        post: !blocked && (me.isAdmin || (me.kind === 'student' ? s.student_posting : s.staff_posting)),
        comment: !blocked && (me.isAdmin || (me.kind === 'student' ? s.student_comments : s.staff_comments)),
        react: !blocked && s.reactions, share: !blocked && s.sharing,
        video: !blocked && canVideo(me, s),
        poll: !blocked && s.polls,
        mention: !blocked && s.mentions,
      },
      needs_approval: needsApproval(me, s),
      max_photos: s.max_photos, video_max_mb: s.video_max_mb,
    };
  },

  // How many posts by other people have appeared since this person last opened the newsfeed.
  async unread(me) {
    const seen = cursorOf((await aboutRow(me.id))._seen);
    const rows = await onlyVisible(me, await db(`feed_posts?status=eq.approved&author_id=neq.${enc(me.id)}${seen ? `&published_at=gt.${enc(seen)}` : ''}&limit=100&select=id,author_id,audience`));
    let club = 0;
    try {
      const notices = await db(`club_notices?select=club_id,branch_id,posted_by&order=created_at.desc&limit=100${seen ? `&created_at=gt.${enc(seen)}` : ''}`);
      if (notices.length) {
        const sees = await clubViewer(me);
        club = notices.filter(n => String(n.posted_by) !== String(me.id) && sees(n)).length;
      }
    } catch (e) { console.error('[feed] club unread', e.message); }
    let klass = 0;
    if (me.visibleClassPosts) try {
      const fresh = await db(`${classQuery()}&author_id=neq.${enc(me.id)}${seen ? `&created_at=gt.${enc(seen)}` : ''}&limit=100&select=id,author_id,audience,section`);
      if (fresh.length) klass = (await me.visibleClassPosts(fresh)).length;
    } catch (e) { console.error('[feed] class unread', e.message); }
    return { count: rows.length + club + klass };
  },

  // The posts that were on this person's screen. Only the first time is kept.
  async views(me, s, q) {
    const ids = [...new Set((Array.isArray(q.ids) ? q.ids : []).map(String).filter(id => UUID.test(id)))].slice(0, 40);
    if (!ids.length) return {};
    const posts = await db(`feed_posts?id=in.(${ids.join(',')})&status=eq.approved&author_id=neq.${enc(me.id)}&select=id`);
    if (!posts.length) return {};
    const about = await aboutRow(me.id);
    const seenPosts = { ...(about._views || {}) };
    const now = new Date().toISOString();
    let added = 0;
    for (const p of posts) if (!seenPosts[viewKey(p.id)]) { seenPosts[viewKey(p.id)] = now; added++; }
    if (!added) return {};
    const kept = Object.entries(seenPosts).sort((a, b) => (a[1] < b[1] ? 1 : -1)).slice(0, VIEWS_KEPT);
    await db('feed_profiles?on_conflict=user_id', 'POST', { user_id: String(me.id), about: { ...about, _views: Object.fromEntries(kept) } }, 'teacher_staff', 'return=minimal,resolution=merge-duplicates');
    return {};
  },

  async viewers(me, s, q) {
    if (!has(me, 'see_seen')) no('You cannot see who has seen a post.');
    const id = uuid(q.id), k = viewKey(id);
    const p = (await db(`feed_posts?id=eq.${id}&select=author_id`))[0];
    if (!p) no('This post is no longer available.');
    const rows = (await everyRow(`feed_profiles?about->_views->>${k}=not.is.null&select=user_id,at:about->_views->>${k}`))
      .filter(r => String(r.user_id) !== p.author_id);
    rows.sort((a, b) => (a.at < b.at ? 1 : -1));
    const who = {};
    for (let i = 0; i < rows.length; i += 150) Object.assign(who, await people(rows.slice(i, i + 150).map(r => r.user_id)));
    return { viewers: rows.map(r => ({ ...who[String(r.user_id)], at: r.at })) };
  },

  // Who reacted to a post, newest first, with the reaction each person chose. Anyone who can see the post can see this.
  async reactors(me, s, q) {
    const p = await visiblePost(me, s, q.id);
    const rows = await db(`feed_reactions?post_id=eq.${p.id}&order=created_at.desc&limit=1000&select=user_id,kind,created_at`);
    const who = {};
    for (let i = 0; i < rows.length; i += 150) Object.assign(who, await people(rows.slice(i, i + 150).map(r => r.user_id)));
    return { reactors: rows.map(r => ({ ...who[String(r.user_id)], reaction: r.kind, at: r.created_at })) };
  },

  // The link to a public post was sent outside the school. Kept once per post: { _shares: { p<post id>: when } }.
  async shared(me, s, q) {
    const id = uuid(q.id);
    if (!s.public_posts) no('Public posts are switched off in the newsfeed controls.');
    const [post] = await db(`feed_posts?id=eq.${id}&status=eq.approved&is_public=eq.true&select=id`);
    if (!post) no('That post is not public.');
    const about = await aboutRow(me.id);
    const sent = { ...(about._shares || {}) };
    if (!sent[viewKey(id)]) {
      sent[viewKey(id)] = new Date().toISOString();
      await db('feed_profiles?on_conflict=user_id', 'POST', { user_id: String(me.id), about: { ...about, _shares: sent } }, 'teacher_staff', 'return=minimal,resolution=merge-duplicates');
    }
    return {};
  },

  async seen(me) {
    const about = { ...(await aboutRow(me.id)), _seen: new Date().toISOString() };
    await db('feed_profiles?on_conflict=user_id', 'POST', { user_id: String(me.id), about }, 'teacher_staff', 'return=minimal,resolution=merge-duplicates');
    return {};
  },

  async list(me, s, q) {
    const scope = String(q.scope || 'all');
    const before = cursorOf(q.before);
    let rows;
    if (scope === 'club') {
      const [notices, waiting] = await Promise.all([clubNotices(me, null, before), before ? [] : waitingNotices(me)]);
      const page = notices.slice(0, PAGE);
      const edge = notices.length > PAGE ? page[page.length - 1].at : null;
      // posts from the main composer that were sent to a club show here too, in time order with the notices
      let aimed = [];
      try {
        const rows = await db(`feed_posts?status=eq.approved&audience->>mode=eq.selective${before ? `&published_at=lt.${enc(before)}` : ''}&order=published_at.desc&limit=60&select=*`);
        aimed = (await present(me, s, rows.filter(p => (p.audience.clubs || []).length))).filter(p => !edge || Date.parse(p.at) >= Date.parse(edge));
      } catch (e) { console.error('[feed] club audience posts', e.message); }
      const merged = [...page, ...aimed].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      return { posts: [...waiting, ...merged], next: edge };
    }
    // Staff room: posts for the staff.
    if (scope === 'staff') {
      const LOOK = 120;
      const found = await db(`feed_posts?status=eq.approved&audience->>mode=eq.selective${before ? `&published_at=lt.${enc(before)}` : ''}&order=published_at.desc&limit=${LOOK}&select=*`);
      const want = found.filter(p => !!p.audience.staff);
      const page = want.slice(0, PAGE);
      const edge = want.length > PAGE ? page[page.length - 1].published_at : (found.length >= LOOK ? found[found.length - 1].published_at : null);
      return { posts: await present(me, s, page), next: edge };
    }
    // Class room: what is for classes, or sent by a teacher to some students. Who sees what:
    //  - a class teacher: his own class and everything he gave himself;
    //  - a student: his own class and what any teacher sent to him;
    //  - any teacher: every class, or the classes picked in the filter.
    // view = all | mine | given | direct; classes = [{ class, section }] narrows it to those classes.
    if (scope === 'class') {
      const view = ['all', 'mine', 'given', 'direct'].includes(q.view) ? q.view : 'all';
      const pick = me.kind === 'staff' ? (Array.isArray(q.classes) ? q.classes : []).slice(0, 40).map(c => ({ class: nrm(c.class), section: nrm(c.section) })).filter(c => c.class) : [];
      const ctx = await audienceCtx(me);
      const meId = String(me.id);
      const overlaps = (a, list) => (a.classes || []).some(c => list.some(x => x.class === nrm(c.class) && (!x.section || !nrm(c.section) || x.section === nrm(c.section))));
      const isRoom = p => { const a = p.audience; return (a.classes || []).length > 0 || ((a.people || []).some(x => isStudentId(x.id)) && !isStudentId(p.author_id) && !a.staff && !(a.clubs || []).length); };
      const keep = p => {
        const a = p.audience;
        if (!isRoom(p) || !mayView(me, p, ctx, true)) return false;
        if (pick.length && !overlaps(a, pick)) return false;
        if (view === 'mine') return p.author_id === meId || overlaps(a, ctx.mine);
        if (view === 'given') return p.author_id === meId;
        if (view === 'direct') return (a.people || []).some(x => String(x.id) === meId);
        return true;
      };
      const got = [];
      let cursor = before, exhausted = false;
      for (let round = 0; round < 6 && got.length <= PAGE; round++) {
        const rows = await db(`feed_posts?status=eq.approved&audience->>mode=eq.selective${cursor ? `&published_at=lt.${enc(cursor)}` : ''}&order=published_at.desc&limit=100&select=*`);
        for (const p of rows) if (keep(p)) got.push(p);
        if (rows.length < 100) { exhausted = true; break; }
        cursor = rows[rows.length - 1].published_at;
      }
      const page = got.slice(0, PAGE);
      const edge = got.length > PAGE ? page[page.length - 1].published_at : (exhausted ? null : cursor);
      let posts = await present(me, s, page, true);
      // older class posts from the Forum join the full list (they cannot be narrowed to a class here)
      if (view === 'all' && !pick.length) {
        const old = await classPosts(me, edge, before, '').catch(e => { console.error('[feed] class posts', e.message); return []; });
        posts = [...posts, ...old].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      }
      return { posts, next: edge };
    }
    if (scope === 'pending') rows = (await pendingFor(me, s)).slice(0, 50);
    else if (scope === 'saved') {
      const saved = await db(`feed_saves?user_id=eq.${enc(me.id)}&order=created_at.desc&limit=100&select=post_id`);
      rows = saved.length ? await db(`feed_posts?id=in.(${saved.map(x => x.post_id).join(',')})&status=eq.approved&order=published_at.desc&select=*`) : [];
    } else if (scope === 'user') {
      const id = String(q.user_id || me.id);
      const own = id === String(me.id) || !!me.isAdmin;
      rows = await db(`feed_posts?author_id=eq.${enc(id)}${own ? '' : '&status=eq.approved'}${before ? `&created_at=lt.${enc(before)}` : ''}&order=created_at.desc&limit=${PAGE}&select=*`);
      return { posts: await present(me, s, rows), next: rows.length === PAGE ? rows[rows.length - 1].created_at : null };
    } else {
      const text = String(q.search || '').replace(/[,()"\\*%:&]/g, ' ').trim().slice(0, 80);
      const find = text ? `&body=ilike.${enc(`*${text}*`)}` : '';
      rows = await db(`feed_posts?status=eq.approved${text ? '' : '&is_pinned=eq.false'}${find}${before ? `&published_at=lt.${enc(before)}` : ''}&order=published_at.desc&limit=${PAGE}&select=*`);
      const next = rows.length === PAGE ? rows[rows.length - 1].published_at : null;
      if (!before && !text) rows = [...(await db('feed_posts?status=eq.approved&is_pinned=eq.true&order=published_at.desc&limit=5&select=*')), ...rows];
      const posts = await present(me, s, rows);
      const extra = (await Promise.all([clubNotices(me, next, before, text), classPosts(me, next, before, text)])).flat();
      if (!extra.length) return { posts, next };
      const pinned = posts.filter(p => p.is_pinned);
      const rest = [...posts.filter(p => !p.is_pinned), ...extra].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      return { posts: [...pinned, ...rest], next };
    }
    return { posts: await present(me, s, rows), next: null };
  },

  async club_targets(me, s) {
    const off = (me.kind === 'student' && !s.student_posting) || (await isBlocked(me));
    return { targets: off ? [] : await clubTargets(me) };
  },

  async club_post(me, s, q) {
    if (await isBlocked(me)) no('You cannot post on the newsfeed right now.');
    if (me.kind === 'student' && !s.student_posting) no('Posting is switched off at the moment.');
    const message = String(q.body || '').trim().slice(0, 5000);
    if (!message) no('Write something first.');
    const want = q.branch_id == null || q.branch_id === '' ? null : String(q.branch_id);
    const t = (await clubTargets(me)).find(x => String(x.club_id) === String(q.club_id) && (x.branch_id == null ? want === null : String(x.branch_id) === want));
    if (!t) no(me.kind === 'student' ? 'You can post only in your own club branch.' : 'You can post only in a club or branch you teach.');
    const n = { club_id: t.club_id, branch_id: t.branch_id, author_id: String(me.id), message };
    if (me.kind === 'student' && s.student_approval) {
      const waiting = await db(`club_post_requests?author_id=eq.${enc(me.id)}&select=id`, 'GET', null, 'public');
      if (waiting.length >= s.posts_per_day) no('You already have posts waiting for approval. Try again after they are checked.');
      await db('club_post_requests', 'POST', n, 'public', 'return=minimal');
      await tellClub(await clubPeople(n, false).catch(() => []), me.id, `A club post is waiting for approval: ${t.label}`, message, { club_tab: true });
      return { waiting: true };
    }
    await publishNotice(n);
    return { waiting: false };
  },

  async club_review(me, s, q) {
    const id = String(q.id || '');
    if (!/^\d+$/.test(id)) no('That post could not be found.');
    const n = (await db(`club_post_requests?id=eq.${id}&select=*`, 'GET', null, 'public'))[0];
    if (!n) no('This post has already been checked or removed.');
    const reviewer = (await clubReviewer(me))(n);
    const own = n.author_id === String(me.id);
    if (!reviewer && !(own && !q.approve)) no('Only the club teacher, VP, Cord or an Admin can do this.');
    const taken = await db(`club_post_requests?id=eq.${id}`, 'DELETE', null, 'public');
    if (!taken.length) no('This post has already been checked or removed.');
    if (q.approve) {
      try { await publishNotice(n); } catch (e) {
        await db('club_post_requests', 'POST', n, 'public', 'return=minimal').catch(() => {});
        throw e;
      }
      await tellClub([n.author_id], me.id, 'Your club post was approved', n.message, { club_tab: true });
    } else if (!own) await tellClub([n.author_id], me.id, 'Your club post was not approved', n.message, { club_tab: true });
    return {};
  },

  async one(me, s, q) {
    const notice = /^club-([0-9a-zA-Z-]+)$/.exec(String(q.id || ''));
    if (notice) {
      const rows = await db(`club_notices?id=eq.${enc(notice[1])}&select=*`);
      if (!rows.length || !(await clubViewer(me))(rows[0])) no('This notice is no longer available.');
      return { post: (await presentNotices(rows))[0] };
    }
    return { post: (await present(me, s, [await visiblePost(me, s, q.id)]))[0] };
  },

  async upload(me, s, q) {
    if (await isBlocked(me)) no('You cannot post on the newsfeed right now.');
    const video = q.kind === 'video';
    const ext = (video ? VIDEO_TYPES : PHOTO_TYPES)[q.type];
    if (!ext) no(video ? 'Please choose an MP4, WebM or MOV video.' : 'Please choose a photo (JPG, PNG, WebP or GIF).');
    if (video && !canVideo(me, s)) no('Video upload is switched off for you. You can paste a YouTube or Facebook link instead.');
    const max = video ? s.video_max_mb * 1024 * 1024 : PHOTO_MAX_BYTES;
    if (!(Number(q.size) > 0) || Number(q.size) > max) no(video ? `The video must be under ${s.video_max_mb} MB.` : 'That photo is too large.');
    await ensureBucket();
    const path = `${folderOf(me.id)}/${randomUUID()}.${ext}`;
    const r = await storage(`object/upload/sign/${BUCKET}/${path}`, 'POST', {});
    if (!r.ok || !r.json?.url) throw new Error('sign upload: ' + r.text.slice(0, 200));
    return { path, url: `${URL_()}/storage/v1${r.json.url}` };
  },

  async create(me, s, q) {
    if (await isBlocked(me)) no('You cannot post on the newsfeed right now.');
    if (!me.isAdmin && !(me.kind === 'student' ? s.student_posting : s.staff_posting)) no('Posting is switched off at the moment.');
    const body = String(q.body || '').trim().slice(0, 5000);
    const photos = Array.isArray(q.photos) ? q.photos : [];
    if (photos.length > s.max_photos) no(`A post can have up to ${s.max_photos} photos.`);
    if (!photos.every(p => ownPath(me, p))) no('A photo did not upload properly. Please add it again.');
    const video = q.video_path || null;
    if (video && (!ownPath(me, video) || !canVideo(me, s))) no('Video upload is switched off for you.');
    let shareOf = null;
    if (q.share_of) {
      if (!s.sharing) no('Sharing is switched off at the moment.');
      const src = await visiblePost(me, s, q.share_of);
      if (src.status !== 'approved') no('This post cannot be shared yet.');
      if (isSelective(src)) no('This post has a limited audience and cannot be shared.');
      shareOf = src.is_share && src.share_of ? src.share_of : src.id;
    }
    const audience = shareOf ? CCPC : await cleanAudience(me, q.audience);
    if (!body && !photos.length && !video && !shareOf) no('Write something or add a photo first.');
    let poll = null;
    if (q.poll) {
      if (!s.polls) no('Polls are switched off at the moment.');
      if (shareOf) no('A shared post cannot have a poll.');
      if (!body) no('Write the question for your poll.');
      poll = cleanPoll(q.poll);
    }
    const mentions = await cleanMentions(me, s, q.mentions, body);
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const today = await db(`feed_posts?author_id=eq.${enc(me.id)}&created_at=gt.${enc(since)}&select=id`);
    if (!has(me, 'no_approval') && today.length >= s.posts_per_day) no('You have reached the number of posts for today. Try again tomorrow.');
    for (const [p, max] of [...photos.map(p => [p, PHOTO_MAX_BYTES]), ...(video ? [[video, s.video_max_mb * 1024 * 1024]] : [])]) {
      const size = await fileSize(p);
      if (size == null) no('A file did not finish uploading. Please add it again.');
      if (size > max) { await removeFiles([p]); no('One of the files is too large.'); }
    }
    const pending = needsApproval(me, s);
    const [row] = await db('feed_posts', 'POST', {
      author_id: String(me.id), author_kind: me.kind, body, photos, video_path: video,
      share_of: shareOf, is_share: !!shareOf,
      ...(audience.mode === 'selective' ? { audience } : {}),
      ...(mentions.length ? { mentions } : {}), ...(poll ? { poll } : {}),
      status: pending ? 'pending' : 'approved', published_at: pending ? null : new Date().toISOString(),
    });
    if (shareOf && !pending) await tellSharedAuthor(me.id, shareOf, row.id);
    if (mentions.length && !pending) await tellMentioned(me, row, mentions, 'a post', body).catch(e => console.error('[feed] tag notify', e.message));
    if (pending && me.kind === 'student' && me.approversFor) {
      const student = await studentRow(me.id);
      if (student && s.class_teacher_approves) notify(await me.approversFor(student), 'A student post is waiting for your approval', body, row.id);
    }
    return { post: (await present(me, s, [row]))[0] };
  },

  async edit(me, s, q) {
    const p = await visiblePost(me, s, q.id);
    if (p.author_id !== String(me.id)) no('You can only edit your own post.');
    if (await isBlocked(me)) no('You cannot post on the newsfeed right now.');
    const body = String(q.body || '').trim().slice(0, 5000);
    if (!body && !(p.photos || []).length && !p.video_path && !p.is_share) no('A post cannot be empty.');
    const mentions = await cleanMentions(me, s, q.mentions, body);
    const patch = { body, mentions, edited_at: new Date().toISOString() };
    if (needsApproval(me, s)) Object.assign(patch, { status: 'pending', reject_reason: null, is_public: false });
    const [row] = await db(`feed_posts?id=eq.${p.id}`, 'PATCH', patch);
    if (row.status === 'approved') {
      const before = new Set((p.mentions || []).map(m => m.id));
      const added = mentions.filter(m => !before.has(m.id));
      if (added.length) await tellMentioned(me, row, added, 'a post', body).catch(e => console.error('[feed] tag notify', e.message));
    }
    if (row.status === 'approved' && body !== p.body) {
      const name = (await people([me.id]))[String(me.id)].name;
      await notifyFollowers(p, [me.id], `${name} updated a post you commented on`, `${name} updated a post you reacted to`, body);
    }
    return { post: (await present(me, s, [row]))[0] };
  },

  async remove(me, s, q) {
    const p = await visiblePost(me, s, q.id);
    const mine = p.author_id === String(me.id);
    if (!mine && !has(me, 'delete_any') && !(isStudentId(p.author_id) && (await canReviewAuthor(me, s, p.author_id)))) no('You cannot delete this post.');
    await db(`feed_posts?id=eq.${p.id}`, 'DELETE');
    await removeFiles([...(p.photos || []), p.video_path]);
    return {};
  },

  async review(me, s, q) {
    const p = await visiblePost(me, s, q.id);
    if (!(await canReviewAuthor(me, s, p.author_id))) no('Only the class teacher or an approver can do this.');
    const approve = !!q.approve;
    const reason = String(q.reason || '').trim().slice(0, 500);
    const patch = { status: approve ? 'approved' : 'rejected', reject_reason: approve ? null : reason || null, reviewed_by: String(me.id), reviewed_at: new Date().toISOString() };
    if (approve && !p.published_at) patch.published_at = patch.reviewed_at;
    if (!approve) { patch.is_public = false; patch.is_pinned = false; }
    await db(`feed_posts?id=eq.${p.id}`, 'PATCH', patch);
    notify([p.author_id], approve ? 'Your post is now on the newsfeed' : 'Your post was not approved', approve ? p.body : reason || p.body, p.id);
    if (approve && p.status !== 'approved') {
      if (!p.published_at && p.share_of) await tellSharedAuthor(p.author_id, p.share_of, p.id);
      if (!p.published_at && (p.mentions || []).length) {
        await tellMentioned({ id: p.author_id }, p, p.mentions, 'a post', p.body).catch(e => console.error('[feed] tag notify', e.message));
      }
      if (p.published_at && p.edited_at) {
        const name = (await people([p.author_id]))[p.author_id].name;
        await notifyFollowers(p, [p.author_id, me.id], `${name} updated a post you commented on`, `${name} updated a post you reacted to`, p.body);
      }
    }
    return {};
  },

  async react(me, s, q) {
    if (!s.reactions) no('Reactions are switched off at the moment.');
    if (await isBlocked(me)) no('You cannot react right now.');
    const p = await visiblePost(me, s, q.id);
    if (p.status !== 'approved') no('This post is waiting for approval.');
    const kind = q.kind == null ? null : String(q.kind);
    if (kind == null) {
      await db(`feed_reactions?post_id=eq.${p.id}&user_id=eq.${enc(me.id)}`, 'DELETE');
    } else {
      if (!reactionKind(kind)) no('Pick one emoji as your reaction.');
      const had = await db(`feed_reactions?post_id=eq.${p.id}&user_id=eq.${enc(me.id)}&select=kind`);
      await db('feed_reactions?on_conflict=post_id,user_id', 'POST', { post_id: p.id, user_id: String(me.id), kind }, 'teacher_staff', 'return=minimal,resolution=merge-duplicates');
      if (!had.length && p.author_id !== String(me.id)) {
        const who = await people([me.id]);
        notify([p.author_id], `${who[String(me.id)].name} reacted to your post`, p.body, p.id);
      }
    }
    return {};
  },

  async comments(me, s, q) {
    const p = await visiblePost(me, s, q.id);
    const rows = await db(`feed_comments?post_id=eq.${p.id}&order=created_at.asc&limit=500&select=*`);
    const who = await people(rows.map(c => c.author_id));
    const memo = {};
    const out = [];
    for (const c of rows) {
      out.push({
        id: c.id, parent: c.parent_id, author: who[c.author_id], body: c.body, mentions: c.mentions || [], at: c.created_at,
        can_delete: c.author_id === String(me.id) || p.author_id === String(me.id) || has(me, 'delete_any') || (isStudentId(c.author_id) && (await canReviewAuthor(me, s, c.author_id, memo))),
      });
    }
    return { comments: out };
  },

  async comment(me, s, q) {
    if (!me.isAdmin && !(me.kind === 'student' ? s.student_comments : s.staff_comments)) no('Comments are switched off at the moment.');
    if (await isBlocked(me)) no('You cannot comment right now.');
    const p = await visiblePost(me, s, q.id);
    if (p.status !== 'approved') no('This post is waiting for approval.');
    const body = String(q.body || '').trim().slice(0, 2000);
    if (!body) no('Write a comment first.');
    let parent = null, parentAuthor = null;
    if (q.parent) {
      const rows = await db(`feed_comments?id=eq.${uuid(q.parent)}&post_id=eq.${p.id}&select=id,parent_id,author_id`);
      if (!rows[0]) no('That comment is no longer there.');
      parent = rows[0].parent_id || rows[0].id;
      parentAuthor = rows[0].author_id;
    }
    const mentions = await cleanMentions(me, s, q.mentions, body);
    const [row] = await db('feed_comments', 'POST', { post_id: p.id, parent_id: parent, author_id: String(me.id), body, ...(mentions.length ? { mentions } : {}) });
    const who = await people([me.id]);
    const name = who[String(me.id)].name;
    // Tagged people get one notice ("tagged you"), not that and a second one for the same comment.
    const tagged = new Set(mentions.length ? await tellMentioned(me, p, mentions, 'a comment', body).catch(e => { console.error('[feed] tag notify', e.message); return []; }) : []);
    if (parentAuthor && parentAuthor !== String(me.id) && !tagged.has(parentAuthor)) notify([parentAuthor], `${name} replied to your comment`, body, p.id);
    if (p.author_id !== String(me.id) && p.author_id !== parentAuthor && !tagged.has(p.author_id)) notify([p.author_id], `${name} commented on your post`, body, p.id);
    await notifyFollowers(p, [me.id, p.author_id, parentAuthor, ...tagged], `${name} also commented on a post you commented on`, `${name} commented on a post you reacted to`, body);
    return { comment: { id: row.id, parent, author: who[String(me.id)], body, mentions, at: row.created_at, can_delete: true } };
  },

  async uncomment(me, s, q) {
    const rows = await db(`feed_comments?id=eq.${uuid(q.comment_id)}&select=*`);
    const c = rows[0];
    if (!c) return {};
    const p = await visiblePost(me, s, c.post_id);
    const ok = c.author_id === String(me.id) || p.author_id === String(me.id) || has(me, 'delete_any') || (isStudentId(c.author_id) && (await canReviewAuthor(me, s, c.author_id)));
    if (!ok) no('You cannot delete this comment.');
    await db(`feed_comments?id=eq.${c.id}`, 'DELETE');
    return {};
  },

  // People to tag: type @ and a few letters of a name.
  async mention_people(me, s, q) {
    if (!s.mentions) no('Tagging is switched off at the moment.');
    if (await isBlocked(me)) no('You cannot tag people right now.');
    return { people: await searchPeople(me, q.q) };
  },

  async vote(me, s, q) {
    if (!s.polls) no('Polls are switched off at the moment.');
    if (await isBlocked(me)) no('You cannot vote right now.');
    const p = await visiblePost(me, s, q.id);
    if (p.status !== 'approved') no('This post is waiting for approval.');
    if (!p.poll) no('This post has no poll.');
    if (pollClosed(p.poll)) no('This poll is closed.');
    const want = [...new Set((Array.isArray(q.options) ? q.options : []).map(String))].filter(id => p.poll.options.some(o => o.id === id));
    if (!p.poll.multiple && want.length > 1) no('Choose one answer.');
    await db(`feed_poll_votes?post_id=eq.${p.id}&user_id=eq.${enc(me.id)}`, 'DELETE');
    if (want.length) await db('feed_poll_votes', 'POST', want.map(option_id => ({ post_id: p.id, user_id: String(me.id), option_id })), 'teacher_staff', 'return=minimal');
    return { poll: pollView(me, p, await pollVotes(p.id)) };
  },

  // Who chose what: only for the person who made the poll and an Admin.
  async poll_voters(me, s, q) {
    const p = await visiblePost(me, s, q.id);
    if (!p.poll) no('This post has no poll.');
    if (p.author_id !== String(me.id) && !has(me, 'poll')) no('Only the person who made the poll or an Admin can see who voted.');
    const votes = await pollVotes(p.id);
    const who = await people(votes.slice(0, 2000).map(v => v.user_id));
    return {
      options: p.poll.options.map(o => ({ id: o.id, text: o.text, people: votes.filter(v => v.option_id === o.id).slice(0, 500).map(v => who[v.user_id]).filter(Boolean), total: votes.filter(v => v.option_id === o.id).length })),
    };
  },

  async poll_close(me, s, q) {
    const p = await visiblePost(me, s, q.id);
    if (!p.poll) no('This post has no poll.');
    if (p.author_id !== String(me.id) && !has(me, 'poll')) no('Only the person who made the poll or an Admin can close it.');
    const [row] = await db(`feed_posts?id=eq.${p.id}`, 'PATCH', { poll: { ...p.poll, closes_at: new Date().toISOString() } });
    return { poll: pollView(me, row, await pollVotes(p.id)) };
  },

  async save(me, s, q) {
    const p = await visiblePost(me, s, q.id);
    if (q.on) await db('feed_saves?on_conflict=post_id,user_id', 'POST', { post_id: p.id, user_id: String(me.id) }, 'teacher_staff', 'return=minimal,resolution=merge-duplicates');
    else await db(`feed_saves?post_id=eq.${p.id}&user_id=eq.${enc(me.id)}`, 'DELETE');
    return {};
  },

  async report(me, s, q) {
    const p = await visiblePost(me, s, q.id);
    let commentId = null;
    if (q.comment_id) {
      const rows = await db(`feed_comments?id=eq.${uuid(q.comment_id)}&post_id=eq.${p.id}&select=id`);
      if (!rows[0]) no('That comment is no longer there.');
      commentId = rows[0].id;
    }
    const open = await db(`feed_reports?reporter_id=eq.${enc(me.id)}&status=eq.open&select=id`);
    if (open.length >= 30) no('You have sent many reports already. An Admin will look at them.');
    await db('feed_reports', 'POST', { post_id: p.id, comment_id: commentId, reporter_id: String(me.id), reason: String(q.reason || '').trim().slice(0, 500) });
    return {};
  },

  async profile(me, s, q) {
    const id = String(q.user_id || me.id);
    const [who, rows, posts] = await Promise.all([
      people([id]),
      db(`feed_profiles?user_id=eq.${enc(id)}&select=*`),
      db(`feed_posts?author_id=eq.${enc(id)}&status=eq.approved&order=published_at.desc&limit=60&select=id,photos`),
    ]);
    const row = rows[0] || {};
    const { _seen, _views, _shares, _cover, ...about } = row.about || {};
    const photoPaths = posts.flatMap(p => p.photos || []).slice(0, 30);
    const urls = await signUrls([row.cover_path, ...photoPaths]);
    return {
      person: who[id], mine: id === String(me.id), bio: row.bio || '', about,
      cover: row.cover_path ? urls[row.cover_path] || null : null,
      cover_pos: _cover || null,
      post_count: posts.length, photos: photoPaths.map(p => urls[p]).filter(Boolean),
    };
  },

  async profile_save(me, s, q) {
    if (await isBlocked(me)) no('You cannot change your newsfeed profile right now.');
    const row = { user_id: String(me.id), updated_at: new Date().toISOString() };
    if ('bio' in q) row.bio = String(q.bio || '').trim().slice(0, 300);
    if ('about' in q || 'cover_path' in q || 'cover_pos' in q) {
      const cur = await aboutRow(me.id);
      let next = { ...cur };
      if ('about' in q) {
        next = {};
        for (const k of ['_seen', '_views', '_shares', '_cover']) if (cur[k]) next[k] = cur[k];
        for (const k of ['from', 'hobbies', 'favourite', 'aim', 'achievements']) {
          const v = String(q.about?.[k] || '').trim().slice(0, 300);
          if (v) next[k] = v;
        }
      }
      // Which part of the cover photo shows. A new photo starts from the middle again.
      if ('cover_path' in q) delete next._cover;
      if ('cover_pos' in q) {
        const at = v => (Number.isFinite(Number(v)) ? Math.min(100, Math.max(0, Math.round(Number(v) * 10) / 10)) : 50);
        next._cover = { x: at(q.cover_pos?.x), y: at(q.cover_pos?.y) };
      }
      row.about = next;
    }
    let old = null;
    if ('cover_path' in q) {
      if (q.cover_path && !ownPath(me, q.cover_path)) no('The cover photo did not upload properly. Please try again.');
      if (q.cover_path) {
        const size = await fileSize(q.cover_path);
        if (size == null || size > PHOTO_MAX_BYTES) no('The cover photo did not upload properly. Please try again.');
      }
      row.cover_path = q.cover_path || null;
      old = (await db(`feed_profiles?user_id=eq.${enc(me.id)}&select=cover_path`))[0]?.cover_path || null;
    }
    await db('feed_profiles?on_conflict=user_id', 'POST', row, 'teacher_staff', 'return=minimal,resolution=merge-duplicates');
    if (old && old !== row.cover_path) await removeFiles([old]);
    return {};
  },

  // ── Admin ──
  async pin(me, s, q) {
    if (!has(me, 'pin')) no('You cannot pin a post.');
    await db(`feed_posts?id=eq.${uuid(q.id)}&status=eq.approved`, 'PATCH', { is_pinned: !!q.on });
    return {};
  },

  // The classes (with sections), clubs and so on a person may choose from when they pick an audience.
  async audience_options(me, s) {
    const known = await classSections();
    let classes = known;
    if (me.kind === 'student') {
      const r = await studentRow(me.id);
      classes = r ? known.filter(k => nrm(k.class) === nrm(r.class) && (!nrm(r.section) || nrm(k.section) === nrm(r.section))) : [];
      if (r) classes = [{ class: r.class, section: '' }, ...classes];
    }
    const ctx = await audienceCtx(me);
    const mine = known.filter(k => ctx.mine.some(m => m.class === nrm(k.class) && (!m.section || m.section === nrm(k.section))));
    return { classes, mine: me.kind === 'student' ? (classes.some(c => c.section) ? classes.filter(c => c.section) : classes.slice(0, 1)) : mine, clubs: await clubTargets(me), staff: me.kind === 'staff', people: me.kind === 'staff' };
  },

  // Find single people to show a post to: a student id, "class section roll", or a name (students and teachers).
  async audience_people(me, s, q) {
    if (me.kind !== 'staff') no('Only staff can choose single people.');
    const text = String(q.q || '').replace(/[,()"\\*%:&]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (text.length < 2) return { people: [] };
    const like = enc(`*${text}*`), ids = new Set(), add = (arr, f) => arr.forEach(r => ids.add(f(r)));
    const jobs = [];
    if (/^\d{3,}$/.test(text)) {
      jobs.push(db(`students_data?student_id=eq.${enc(text)}&limit=3&select=student_id`, 'GET', null, 'student').then(r => add(r, x => 'student:' + x.student_id)));
      jobs.push(db(`users_profile?teacher_id=eq.${enc(text)}&limit=3&select=teacher_id`).then(r => add(r, x => String(x.teacher_id))));
    }
    const m = text.match(/^(\S+)\s+(\S+)\s+(\d+)$/);
    if (m) jobs.push(db(`students_data?class=ilike.${enc(m[1])}&section=ilike.${enc(m[2])}&roll=eq.${enc(m[3])}&limit=5&select=student_id`, 'GET', null, 'student').then(r => add(r, x => 'student:' + x.student_id)));
    jobs.push(db(`students_data?student_name=ilike.${like}&order=student_name.asc&limit=10&select=student_id`, 'GET', null, 'student').then(r => add(r, x => 'student:' + x.student_id)));
    jobs.push(db(`users_profile?or=(full_name.ilike.${like},shortname.ilike.${like})&order=full_name.asc&limit=10&select=teacher_id`).then(r => add(r, x => String(x.teacher_id))));
    await Promise.all(jobs.map(j => j.catch(e => console.error('[feed] audience people', e.message))));
    const all = [...ids].slice(0, 20), who = await people(all);
    return { people: all.map(id => who[id]) };
  },

  // The author and an Admin can change who sees a post, at any time.
  async set_audience(me, s, q) {
    const [p] = await db(`feed_posts?id=eq.${uuid(q.id)}&select=*`);
    if (!p) no('This post is no longer available.');
    if (p.author_id !== String(me.id) && !has(me, 'audience')) no('Only the author or an Admin can change who sees this post.');
    if (p.is_share && q.audience && q.audience.mode === 'selective') no('A shared post is always for everyone.');
    const audience = await cleanAudience(me, q.audience);
    const patch = { audience };
    if (audience.mode === 'selective') patch.is_public = false;
    const [row] = await db(`feed_posts?id=eq.${p.id}`, 'PATCH', patch);
    return { post: (await present(me, s, [row]))[0] || null };
  },

  async make_public(me, s, q) {
    if (!has(me, 'publish')) no('You cannot make a post public.');
    if (q.on && !s.public_posts) no('Public posts are switched off in the newsfeed controls.');
    if (q.on) {
      const [p] = await db(`feed_posts?id=eq.${uuid(q.id)}&select=audience`);
      if (p && isSelective(p)) no('This post has a limited audience. Set it to CCPC first to make it public.');
    }
    await db(`feed_posts?id=eq.${uuid(q.id)}&status=eq.approved`, 'PATCH', { is_public: !!q.on });
    return {};
  },

  async controls(me, s) {
    const can = { controls: has(me, 'controls'), block: has(me, 'block'), reports: has(me, 'reports'), powers: !!me.isAdmin };
    if (!can.controls && !can.block && !can.reports) no('You cannot open the newsfeed controls.');
    const [blocks, reports] = await Promise.all([
      can.block ? db('feed_blocks?order=created_at.desc&select=*') : [],
      can.reports ? db('feed_reports?status=eq.open&order=created_at.desc&limit=100&select=*') : [],
    ]);
    const posts = reports.length ? await db(`feed_posts?id=in.(${[...new Set(reports.map(r => r.post_id))].join(',')})&select=id,body,author_id`) : [];
    const cids = reports.map(r => r.comment_id).filter(Boolean);
    const comments = cids.length ? await db(`feed_comments?id=in.(${cids.join(',')})&select=id,body,author_id`) : [];
    const who = await people([...blocks.map(b => b.user_id), ...s.video_people, ...Object.values(s.powers || {}).flatMap(g => g.people || []), ...reports.map(r => r.reporter_id), ...posts.map(p => p.author_id), ...comments.map(c => c.author_id)]);
    return {
      can, settings: can.controls ? s : null, roles: ROLES,
      power_list: POWERS.map(([key, label]) => ({ key, label })),
      power_people: can.powers ? Object.fromEntries(POWERS.map(([key]) => [key, ((s.powers || {})[key]?.people || []).map(id => who[id]).filter(Boolean)])) : {},
      video_people: s.video_people.map(id => who[id]),
      blocks: blocks.map(b => ({ person: who[b.user_id], reason: b.reason, at: b.created_at })),
      reports: reports.map(r => {
        const target = r.comment_id ? comments.find(c => c.id === r.comment_id) : posts.find(p => p.id === r.post_id);
        return { id: r.id, post_id: r.post_id, comment_id: r.comment_id, reason: r.reason, at: r.created_at, by: who[r.reporter_id], author: target ? who[target.author_id] : null, text: target ? String(target.body).slice(0, 240) : '' };
      }),
    };
  },

  async controls_save(me, s, q) {
    if (!has(me, 'controls')) no('You cannot change the newsfeed controls.');
    const input = { ...(q.settings || {}) };
    if (!me.isAdmin) delete input.powers; // only an Admin hands out powers
    const value = cleanSettings(input, s);
    await db('system_settings?on_conflict=key', 'POST', { key: 'newsfeed', value }, 'teacher_staff', 'return=minimal,resolution=merge-duplicates');
    return { settings: value };
  },

  async block(me, s, q) {
    if (!has(me, 'block')) no('You cannot block someone.');
    const id = String(q.user_id || '');
    if (!id) no('Choose a person first.');
    if (q.on) await db('feed_blocks?on_conflict=user_id', 'POST', { user_id: id, blocked_by: String(me.id), reason: String(q.reason || '').trim().slice(0, 300) }, 'teacher_staff', 'return=minimal,resolution=merge-duplicates');
    else await db(`feed_blocks?user_id=eq.${enc(id)}`, 'DELETE');
    return {};
  },

  async report_close(me, s, q) {
    if (!has(me, 'reports')) no('You cannot close a report.');
    await db(`feed_reports?id=eq.${uuid(q.id)}`, 'PATCH', { status: 'closed' });
    return {};
  },

  async find_people(me, s, q) {
    if (!(has(me, 'controls') || has(me, 'block'))) no('You cannot do this.');
    const text = String(q.q || '').replace(/[,()"\\*%:&]/g, ' ').trim();
    if (text.length < 2) return { people: [] };
    const like = enc(`*${text}*`);
    const [t, st] = await Promise.all([
      db(`users_profile?full_name=ilike.${like}&order=full_name.asc&limit=8&select=teacher_id`),
      db(`students_data?student_name=ilike.${like}&order=student_name.asc&limit=8&select=student_id`, 'GET', null, 'student'),
    ]);
    const ids = [...t.map(r => String(r.teacher_id)), ...st.map(r => 'student:' + r.student_id)];
    const who = await people(ids);
    return { people: ids.map(id => who[id]) };
  },
};

// Posts an Admin marked public, for the page anyone can open without signing in.
export async function publicPosts(first) {
  const s = await loadSettings();
  if (!s.enabled || !s.public_posts) return [];
  const rows = await db('feed_posts?status=eq.approved&is_public=eq.true&order=published_at.desc&limit=30&select=*');
  // A shared link still opens its post when newer ones have pushed it off the list.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(first || '') && !rows.some(p => p.id === first)) {
    rows.unshift(...await db(`feed_posts?id=eq.${first}&status=eq.approved&is_public=eq.true&select=*`));
  }
  if (!rows.length) return [];
  const [who, urls] = await Promise.all([people(rows.map(p => p.author_id)), signUrls(rows.flatMap(p => [...(p.photos || []), p.video_path]))]);
  return rows.map(p => ({
    id: p.id, name: who[p.author_id].name, sub: who[p.author_id].sub, photo: who[p.author_id].photo,
    body: p.body, at: p.published_at,
    photos: (p.photos || []).map(x => urls[x]).filter(Boolean),
    video: p.video_path ? urls[p.video_path] || null : null,
  }));
}

// Everything except these is closed to non-Admins while the newsfeed is switched off.
const WHEN_OFF = new Set(['boot']);

export async function handleFeed(me, action, payload) {
  const run = Object.prototype.hasOwnProperty.call(actions, action) ? actions[action] : null;
  if (!run) return { result: 'error', message: 'Unknown request.' };
  try {
    const s = await loadSettings();
    if (!s.enabled && !me.isAdmin) {
      if (!WHEN_OFF.has(action)) return { result: 'error', message: 'The newsfeed is not open yet.' };
      return { result: 'success', enabled: false };
    }
    me = { ...me, settings: s };
    return { result: 'success', ...(await run(me, s, payload && typeof payload === 'object' ? payload : {})) };
  } catch (e) {
    if (e instanceof Refused) return { result: 'error', message: e.message };
    console.error('[feed]', action, e.message);
    return { result: 'error', message: 'Something went wrong. Please try again.' };
  }
}

// Pure parts, exported for the tests.
export const _audience = { mayView, audienceLabel, isSelective };

// Tags and polls: pure parts, exported for the tests.
export const _tags = { cleanPoll, pollView, pollClosed };

// Powers: pure parts, exported for the tests.
export const _powers = { has, cleanSettings };
