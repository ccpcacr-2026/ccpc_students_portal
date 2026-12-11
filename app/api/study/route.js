// Study Zone: the XP jar, leaderboards and flashcards. Like /api/quiz, every action
// needs the signed pass issued at login and the student is read from it, never from
// the request body. XP rules are in the database (migration_study_xp.sql and
// migration_study_cards.sql, both in ccpc-teachers).
import { NextResponse } from 'next/server';
import { verifyQuizToken } from '../../../lib/quiz-token.mjs';
import { levelFor } from '../../../lib/xp-core.mjs';

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const SCOPES = ['section', 'class', 'wing', 'all'];
const BUCKET = 'quiz';                  // same public bucket as question pictures
const MAX_WAITING = 5;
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
  const [row] = await sb(`students_data?student_id=eq.${enc(studentId)}&select=student_id,student_name,class,section&limit=1`);
  if (!row) throw new Refusal('Your student record was not found.');
  return row;
}

// A picture is either new (a data: address to upload) or the one already saved.
async function savePicture(value, previous, studentId) {
  if (!value) return null;
  if (value === previous) return previous;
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

const submissionView = r => ({
  id: r.id, class_name: r.class_name, subject: r.subject, chapter: r.chapter, topic: r.topic,
  teacher_id: r.teacher_id, teacher_name: r.teacher_name, card: r.card, question: r.question,
  card_status: r.card_status, question_status: r.question_status, note: r.note,
  reviewed_by_name: r.reviewed_by_name, submitted_at: r.submitted_at,
});

const actions = {
  async get_xp(student) {
    const xp = await rpc('xp_summary', { p_student: student });
    return { ...xp, level: levelFor(xp.total) };
  },
  async get_ranks(student, payload) {
    const scope = scopeOf(payload.scope);
    const month = payload.period === 'month';
    const board = await rpc('xp_leaderboard', { p_student: student, p_scope: scope, p_month: month });
    return { scope, period: month ? 'month' : 'all', ...board };
  },
  async get_winners(student, payload) {
    return { months: await rpc('xp_winners', { p_student: student, p_scope: scopeOf(payload.scope) }) };
  },

  // ── Writing a card ────────────────────────────────────────────────────────

  async card_form(student) {
    const [me, lists] = await Promise.all([profileOf(student), rpc('card_form_lists', {})]);
    return { my_class: me.class, ...lists };
  },

  async my_cards(student) {
    const rows = await sb(`submissions?student_id=eq.${enc(student)}&select=*&order=created_at.desc,id.desc&limit=50`);
    return { items: rows.map(submissionView), max_waiting: MAX_WAITING };
  },

  async submit_card(student, payload) {
    const me = await profileOf(student);
    let previous = null;
    if (payload.id) {
      [previous] = await sb(`submissions?id=eq.${Number(payload.id) || 0}&student_id=eq.${enc(student)}&select=*`);
      if (!previous || (previous.card_status !== 'returned' && previous.question_status !== 'returned')) {
        throw new Refusal('This one cannot be changed any more.');
      }
    }
    const tags = {
      class_name: line(payload.class_name, 60), subject: line(payload.subject, 120),
      chapter: line(payload.chapter, 200), topic: line(payload.topic, 200),
    };
    if (Object.values(tags).some(v => !v)) throw new Refusal('Choose the class, subject, chapter and topic.');

    const lists = await rpc('card_form_lists', {});
    if (!lists.classes.includes(tags.class_name) && tags.class_name !== me.class) throw new Refusal('Choose a class from the list.');
    const teacher = lists.teachers.find(t => t.id === String(payload.teacher_id || ''));
    if (!teacher) throw new Refusal('Choose the teacher who will check it.');

    const waiting = await sb(`submissions?student_id=eq.${enc(student)}&${WAITING}&select=id`);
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
      if (!front && !payload.card?.front_image) throw new Refusal('Write the front of the card.');
      if (!back && !payload.card?.back_image) throw new Refusal('Write the back of the card.');
      card = {
        front, back,
        front_image: await savePicture(payload.card?.front_image, previous?.card?.front_image, student),
        back_image: await savePicture(payload.card?.back_image, previous?.card?.back_image, student),
      };
    }

    const now = new Date().toISOString();
    const row = {
      ...tags, teacher_id: teacher.id, teacher_name: teacher.name, card, question,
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
    const [cards, views] = await Promise.all([
      sbAll(`submissions?card_status=eq.approved&class_name=eq.${enc(me.class || '')}&select=id,subject,chapter,topic&order=id.asc`),
      sbAll(`card_views?student_id=eq.${enc(student)}&studied_at=not.is.null&select=card_id&order=card_id.asc`),
    ]);
    const done = new Set(views.map(v => v.card_id));
    const decks = new Map();
    for (const c of cards) {
      const key = JSON.stringify([c.subject, c.chapter, c.topic]);
      const deck = decks.get(key) || { subject: c.subject, chapter: c.chapter, topic: c.topic, total: 0, done: 0 };
      deck.total++;
      if (done.has(c.id)) deck.done++;
      decks.set(key, deck);
    }
    const order = (a, b) => ['subject', 'chapter', 'topic'].reduce((r, k) => r || a[k].localeCompare(b[k], 'en', { numeric: true }), 0);
    return { my_class: me.class, decks: [...decks.values()].sort(order) };
  },

  async cards(student, payload) {
    const me = await profileOf(student);
    const filters = ['subject', 'chapter', 'topic'].map(k => `${k}=eq.${enc(String(payload[k] ?? ''))}`).join('&');
    const [rows, views] = await Promise.all([
      sb(`submissions?card_status=eq.approved&class_name=eq.${enc(me.class || '')}&${filters}&select=id,student_id,student_name,student_section,card&order=id.asc&limit=200`),
      sbAll(`card_views?student_id=eq.${enc(student)}&studied_at=not.is.null&select=card_id&order=card_id.asc`),
    ]);
    const done = new Set(views.map(v => v.card_id));
    // Classmates' new cards first, then your own, then the studied ones.
    // The related question is never sent.
    const rank = c => (c.studied ? 2 : c.mine ? 1 : 0);
    return {
      cards: rows.map(r => ({ id: r.id, ...r.card, by: r.student_name, mine: r.student_id === student, studied: done.has(r.id) }))
        .sort((a, b) => rank(a) - rank(b)),
    };
  },

  async open_card(student, payload) {
    return rpc('card_open', { p_student: student, p_card: Number(payload.id) || 0 });
  },

  async finish_card(student, payload) {
    return rpc('card_done', { p_student: student, p_card: Number(payload.id) || 0 });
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
    const student = verifyQuizToken(token);
    if (!student) return NextResponse.json({ result: 'error', message: 'Please sign in again.', code: 'reauth' }, { status: 401 });
    return NextResponse.json({ result: 'success', ...(await actions[action](student, payload || {})) });
  } catch (e) {
    if (e instanceof Refusal) return NextResponse.json({ result: 'error', message: e.message }, { status: 400 });
    console.error('study', action, e);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
