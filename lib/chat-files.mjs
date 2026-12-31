// Files and pictures sent in chat. They live in a private bucket: the browser uploads through a one-time
// address and reads through a short-lived one. A deleted message keeps only the fact that it was there.
// The same file is in ccpc-students/lib.
import { randomUUID } from 'node:crypto';

export const BUCKET = 'chat-files';
export const MAX_BYTES = 10 * 1024 * 1024;
export const TYPES = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf', 'text/plain': 'txt', 'text/csv': 'csv',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt', 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};

export const folderOf = id => String(id).replace(/[^A-Za-z0-9_-]/g, '_');
const isPath = p => typeof p === 'string' && /^[A-Za-z0-9_-]+\/[0-9a-f-]{36}\.[a-z0-9]+$/.test(p);

export function checkUpload({ type, size } = {}) {
  if (!TYPES[type]) return 'Only pictures, PDF, Word, Excel, PowerPoint and text files can be sent.';
  return Number(size) > 0 && Number(size) <= MAX_BYTES ? '' : 'The file must be under 10 MB.';
}

// What may be stored with a message: only a file the sender uploaded.
export function cleanAttachment(a, senderId) {
  if (!a || !isPath(a.path) || !a.path.startsWith(folderOf(senderId) + '/') || !TYPES[a.type]) return null;
  return { path: a.path, type: a.type, name: String(a.name || 'file').replace(/[\\/\r\n"<>]+/g, ' ').trim().slice(0, 120) || 'file', size: Number(a.size) || 0 };
}

export const DELETED_TEXT = 'This message was deleted';
export const previewOf = m => (m.deleted_at || m.deleted ? DELETED_TEXT : m.message || m.text || (m.attachment ? `📎 ${m.attachment.name}` : ''));

async function storage(path, method, body) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL}/storage/v1/${path}`, {
    method, cache: 'no-store', signal: AbortSignal.timeout(10000),
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body == null ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { ok: res.ok, json, text };
}

let bucketReady = false;
export async function uploadAddress(senderId, file) {
  const wrong = checkUpload(file);
  if (wrong) return { result: 'error', message: wrong };
  if (!bucketReady) {
    const have = await storage(`bucket/${BUCKET}`, 'GET');
    if (!have.ok) {
      const made = await storage('bucket', 'POST', { id: BUCKET, name: BUCKET, public: false, file_size_limit: MAX_BYTES, allowed_mime_types: Object.keys(TYPES) });
      if (!made.ok && !/exist|duplicate/i.test(made.text)) throw new Error('bucket: ' + made.text.slice(0, 200));
    }
    bucketReady = true;
  }
  const path = `${folderOf(senderId)}/${randomUUID()}.${TYPES[file.type]}`;
  const r = await storage(`object/upload/sign/${BUCKET}/${path}`, 'POST', {});
  if (!r.ok || !r.json?.url) throw new Error('sign upload: ' + r.text.slice(0, 200));
  return { result: 'success', path, url: `${process.env.SUPABASE_URL}/storage/v1${r.json.url}` };
}

async function addresses(paths) {
  const unique = [...new Set(paths.filter(isPath))];
  if (!unique.length) return {};
  const r = await storage(`object/sign/${BUCKET}`, 'POST', { expiresIn: 6 * 3600, paths: unique });
  const out = {};
  if (r.ok && Array.isArray(r.json)) for (const row of r.json) if (row.signedURL) out[row.path] = `${process.env.SUPABASE_URL}/storage/v1${row.signedURL}`;
  return out;
}

// Messages as they may be shown: a deleted one carries no words and no file, the others get a file address.
export async function present(messages) {
  const rows = Array.isArray(messages) ? messages : [];
  const url = await addresses(rows.filter(m => !m.deleted_at && !m.deleted && m.attachment).map(m => m.attachment.path));
  return rows.map(m => {
    if (m.deleted_at || m.deleted) {
      const { attachment, reply_to, deleted_by, ...rest } = m;
      return { ...rest, deleted: true, ...('message' in m ? { message: '' } : {}), ...('text' in m ? { text: '' } : {}) };
    }
    return m.attachment ? { ...m, attachment: { ...m.attachment, url: url[m.attachment.path] || '' } } : m;
  });
}
