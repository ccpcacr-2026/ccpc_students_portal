// The "quiz pass": proof, issued at login, of which student is calling the
// quiz API. studentId.issuedAt.signature — signed with a key derived from the
// service key, so there is no new secret to configure.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const QUIZ_TOKEN_MS = 30 * 24 * 60 * 60 * 1000;

const key = () => {
  const secret = process.env.SUPABASE_SERVICE_KEY;
  if (!secret) throw new Error('SUPABASE_SERVICE_KEY is not set');
  return createHmac('sha256', secret).update('ccpc-quiz-token-v1').digest();
};
const sign = body => createHmac('sha256', key()).update(body).digest('base64url');

export function signQuizToken(studentId, now = Date.now()) {
  const body = `${Buffer.from(String(studentId), 'utf8').toString('base64url')}.${now}`;
  return `${body}.${sign(body)}`;
}

// The Study Zone preview pass (a teacher or the Principal looking at one student's Study Zone, view only).
// Four parts, the third being "p": the ordinary verifyQuizToken refuses it, so it opens nothing except the
// routes that call verifyStudyToken (study, quiz, challenge, shop), and those only let it read.
export function signPreviewToken(studentId, now = Date.now()) {
  const body = `${Buffer.from(String(studentId), 'utf8').toString('base64url')}.${now}.p`;
  return `${body}.${sign(body)}`;
}

// { id, preview } for either kind of pass, or null.
export function verifyStudyToken(token, now = Date.now()) {
  const full = verifyQuizToken(token, now);
  if (full) return { id: full, preview: false };
  const parts = String(token || '').split('.');
  if (parts.length !== 4 || parts[2] !== 'p') return null;
  const [id, issued, scope, signature] = parts;
  const want = Buffer.from(sign(`${id}.${issued}.${scope}`));
  const got = Buffer.from(signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const age = now - Number(issued);
  if (!Number.isFinite(age) || age > 12 * 60 * 60 * 1000 || age < -5 * 60 * 1000) return null;
  const student = Buffer.from(id, 'base64url').toString('utf8');
  return student ? { id: student, preview: true } : null;
}

// The student id, or null when the token is missing, altered or expired.
export function verifyQuizToken(token, now = Date.now()) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [id, issued, signature] = parts;
  const want = Buffer.from(sign(`${id}.${issued}`));
  const got = Buffer.from(signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const age = now - Number(issued);
  if (!Number.isFinite(age) || age > QUIZ_TOKEN_MS || age < -5 * 60 * 1000) return null;
  return Buffer.from(id, 'base64url').toString('utf8') || null;
}
