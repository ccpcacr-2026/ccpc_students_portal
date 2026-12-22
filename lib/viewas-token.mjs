// The "view-as ticket": a short-lived, signed pass the staff portal hands to the
// student portal so an Admin can open it as one chosen student. Signed with a key
// derived from the service key (same pattern as quiz-token.mjs), so there is no
// new secret to configure. Keep this file identical in ccpc-teachers and ccpc-students.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const VIEWAS_TTL_MS = 3 * 60 * 1000;      // first ticket: opened right after the Admin clicks
export const VIEWAS_MAX_MS = 12 * 60 * 60 * 1000;  // the longest any ticket may live

const key = () => {
  const secret = process.env.SUPABASE_SERVICE_KEY;
  if (!secret) throw new Error('SUPABASE_SERVICE_KEY is not set');
  return createHmac('sha256', secret).update('ccpc-viewas-v1').digest();
};
const sign = body => createHmac('sha256', key()).update(body).digest('base64url');

// scope 'study': a teacher or the Principal looking at one student's Study Zone, nothing else (see /api/study-preview).
export function signViewAs({ student, admin, mode, log, ttl, scope }, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({
    s: String(student), a: String(admin), m: mode === 'edit' ? 'edit' : 'view', l: Number(log) || 0, t: now, x: ttl ? Math.min(Number(ttl), VIEWAS_MAX_MS) : undefined, z: scope === 'study' ? 'study' : undefined,
  }), 'utf8').toString('base64url');
  return `${body}.${sign(body)}`;
}

// { student, admin, mode, log } or null when the ticket is missing, altered or too old.
export function verifyViewAs(ticket, now = Date.now()) {
  const parts = String(ticket || '').split('.');
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  const want = Buffer.from(sign(body));
  const got = Buffer.from(signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  let v;
  try { v = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  const age = now - Number(v.t);
  const limit = Math.min(Number(v.x) || VIEWAS_TTL_MS, VIEWAS_MAX_MS);
  if (!Number.isFinite(age) || age > limit || age < -60 * 1000) return null;
  if (!v.s || !v.a) return null;
  return { student: String(v.s), admin: String(v.a), mode: v.m === 'edit' ? 'edit' : 'view', log: Number(v.l) || 0, scope: v.z === 'study' ? 'study' : '' };
}
