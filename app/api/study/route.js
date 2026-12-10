// Study Zone: the XP jar and leaderboards. Like /api/quiz, every action needs the
// signed pass issued at login and the student is read from it, never from the
// request body. The numbers come from the database (migration_study_xp.sql).
import { NextResponse } from 'next/server';
import { verifyQuizToken } from '../../../lib/quiz-token.mjs';
import { levelFor } from '../../../lib/xp-core.mjs';

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const SCOPES = ['section', 'class', 'wing', 'all'];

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
    console.error('study', action, e);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
