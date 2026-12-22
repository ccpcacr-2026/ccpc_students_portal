import { NextResponse } from 'next/server';
import { verifyQuizToken } from '../../../lib/quiz-token.mjs';

// Phone alerts for students: this phone says yes or no, and can ask for a test alert. The sender itself
// runs in ccpc-teachers (lib/push-dispatcher.mjs): it watches the shared notifications list and pushes each new
// row. A "test" just adds a notification to this student's own list. Like the other student routes, the student
// is read from the signed pass, never from the request body.
export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;
const enc = encodeURIComponent;
const fail = (message, status = 400, code) => NextResponse.json({ result: 'error', message, code }, { status });

async function sb(path, { method = 'GET', body, schema, prefer } = {}) {
  const headers = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' };
  if (schema) headers[method === 'GET' ? 'Accept-Profile' : 'Content-Profile'] = schema;
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!res.ok) throw new Error((json && (json.message || json.error)) || `Database error ${res.status}`);
  return json;
}

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return fail('Bad request.'); }
  const id = verifyQuizToken(body && body.token);
  if (!id) return fail('Please sign in again.', 401, 'reauth');
  const who = `student:${id}`;
  const action = String(body.action || '');
  try {
    if (action === 'key') {
      const [row] = (await sb('push_state?id=eq.1&select=vapid_public')) || [];
      if (!row || !row.vapid_public) return fail('Phone alerts are not ready yet. Try again in a minute.', 503);
      return NextResponse.json({ result: 'success', publicKey: row.vapid_public });
    }
    if (action === 'status') {
      const rows = await sb(`push_subscriptions?user_id=eq.${enc(who)}&select=endpoint`);
      return NextResponse.json({ result: 'success', phones: (rows || []).length, endpoints: (rows || []).map(r => r.endpoint) });
    }
    if (action === 'subscribe') {
      const s = body.subscription || {};
      const keys = s.keys || {};
      if (!/^https:\/\//.test(String(s.endpoint || '')) || !keys.p256dh || !keys.auth) return fail('This phone sent an incomplete pass.');
      await sb('push_subscriptions?on_conflict=endpoint', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
        body: { endpoint: String(s.endpoint).slice(0, 1000), user_id: who, p256dh: String(keys.p256dh).slice(0, 200), auth: String(keys.auth).slice(0, 100), user_agent: String(req.headers.get('user-agent') || '').slice(0, 200), fail_count: 0 },
      });
      return NextResponse.json({ result: 'success' });
    }
    if (action === 'unsubscribe') {
      const endpoint = String(body.endpoint || '');
      if (endpoint) await sb(`push_subscriptions?endpoint=eq.${enc(endpoint)}&user_id=eq.${enc(who)}`, { method: 'DELETE', prefer: 'return=minimal' });
      return NextResponse.json({ result: 'success' });
    }
    if (action === 'test') {
      await sb('notifications', { method: 'POST', schema: 'teacher_staff', prefer: 'return=minimal', body: [{ user_id: who, type: 'push_test', title: 'Phone alerts are on', message: 'This is a test alert from the CCPC portal.', data: {}, is_read: false, created_at: new Date().toISOString() }] });
      return NextResponse.json({ result: 'success' });
    }
    return fail('Unknown action.');
  } catch (e) {
    console.error('push api', action, e && e.message);
    return fail('Something went wrong. Please try again.', 500);
  }
}
