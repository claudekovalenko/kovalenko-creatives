// Attachments for the client portal: photos, PDFs and documents added to edits and notes.
// Files are kept in the portal's D1 database, split into 1 MB pieces (a D1 row holds at most 2 MB),
// so no other storage service is needed. Access follows the same rules as the project's posts:
// people with the project's pass (or a Google account that added it) and its reviewers can add and
// open files; only the person who added a file, or Ivan, can delete it.
//
//   POST   /api/files?plan_id=…&name=…   body: the file's bytes, Content-Type: the file's type
//   GET    /api/files?id=…               the file
//   DELETE /api/files?id=…
import { isAdminRequest, projectFromRequest, reviewFromRequest } from './_auth.js';
import { memberFromRequest, sameOrigin } from './_members.js';

export const MAX_FILE = 10 * 1024 * 1024;
const MAX_PROJECT = 300 * 1024 * 1024;
const CHUNK = 1000000;
// Types a browser shows inline. Anything else allowed is always downloaded, never shown.
const INLINE = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']);
const ALLOWED = new Set([...INLINE,
  'text/plain', 'text/csv',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip']);
const BY_EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', zip: 'application/zip' };

let ready = null;
export function ensureFileTables(DB) {
  if (!ready) ready = (async () => {
    await DB.prepare(`CREATE TABLE IF NOT EXISTS portal_files (
      id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL,
      chunks INTEGER NOT NULL, author_name TEXT NOT NULL, created_at TEXT NOT NULL)`).run();
    await DB.prepare('CREATE INDEX IF NOT EXISTS portal_files_plan ON portal_files (plan_id)').run();
    await DB.prepare(`CREATE TABLE IF NOT EXISTS portal_file_chunks (
      file_id TEXT NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (file_id, n))`).run();
  })().catch(e => { ready = null; throw e; });
  return ready;
}

// Removes files that belonged to a deleted note (only ones in the same project).
export async function deleteFiles(DB, planId, ids) {
  if (!ids || !ids.length) return;
  await ensureFileTables(DB);
  for (const id of ids.slice(0, 50)) {
    const f = await DB.prepare('SELECT plan_id FROM portal_files WHERE id = ?').bind(String(id)).first();
    if (!f || f.plan_id !== planId) continue;
    await DB.prepare('DELETE FROM portal_file_chunks WHERE file_id = ?').bind(String(id)).run();
    await DB.prepare('DELETE FROM portal_files WHERE id = ?').bind(String(id)).run();
  }
}

const toB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const cleanName = n => String(n || 'file').replace(/[\\/\u0000-\u001f"<>|:*?]+/g, '_').replace(/^\.+/, '').trim().slice(0, 120) || 'file';

export async function onRequest({ request, env }) {
  await ensureFileTables(env.DB);
  const url = new URL(request.url);
  const admin = await isAdminRequest(request, env);
  const allowedPlan = admin ? null : await projectFromRequest(request, env);
  const member = admin ? null : await memberFromRequest(request, env);
  const reviewPlan = admin || allowedPlan ? null : await reviewFromRequest(request, env);
  const mayUse = planId => admin || planId === allowedPlan || planId === reviewPlan || !!(member && member.projects.has(planId));
  const noAccess = () => json({ error: 'Open this project with its code first.' }, 401);
  if (member && !allowedPlan && !reviewPlan && request.method !== 'GET' && !sameOrigin(request)) return json({ error: 'Refused' }, 403);
  const who = () => (admin ? 'Ivan' : member ? member.name : (request.headers.get('x-portal-name') || '').trim().slice(0, 80) || 'Someone');

  if (request.method === 'POST') {
    const planId = url.searchParams.get('plan_id');
    if (!planId) return json({ error: 'Missing plan_id' }, 400);
    if (!mayUse(planId)) return noAccess();
    const name = cleanName(url.searchParams.get('name'));
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
    let type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED.has(type)) type = BY_EXT[ext] || type;
    if (!ALLOWED.has(type)) return json({ error: 'That kind of file can’t be attached. Use a photo, PDF, Word, Excel, PowerPoint, text or zip file.' }, 415);
    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > MAX_FILE) return json({ error: 'Files can be up to 10 MB.' }, 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length) return json({ error: 'The file is empty.' }, 400);
    if (bytes.length > MAX_FILE) return json({ error: 'Files can be up to 10 MB.' }, 413);
    const used = (await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS total FROM portal_files WHERE plan_id = ?').bind(planId).first())?.total || 0;
    if (used + bytes.length > MAX_PROJECT) return json({ error: 'This project is out of room for attachments. Delete some older files first.' }, 413);

    const id = `file-${Date.now()}-${crypto.getRandomValues(new Uint32Array(2)).join('').slice(0, 12)}`;
    const chunks = Math.ceil(bytes.length / CHUNK);
    for (let n = 0; n < chunks; n++) {
      await env.DB.prepare('INSERT INTO portal_file_chunks (file_id, n, data) VALUES (?, ?, ?)')
        .bind(id, n, toB64(bytes.subarray(n * CHUNK, (n + 1) * CHUNK))).run();
    }
    await env.DB.prepare('INSERT INTO portal_files (id, plan_id, name, type, size, chunks, author_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, planId, name, type, bytes.length, chunks, who(), new Date().toISOString()).run();
    return json({ id, name, type, size: bytes.length }, 201);
  }

  const id = url.searchParams.get('id');
  if (!id) return json({ error: 'Missing id' }, 400);
  const file = await env.DB.prepare('SELECT * FROM portal_files WHERE id = ?').bind(id).first();
  if (!file) return json({ error: 'Not found' }, 404);
  if (!mayUse(file.plan_id)) return noAccess();

  if (request.method === 'GET') {
    const rows = (await env.DB.prepare('SELECT data FROM portal_file_chunks WHERE file_id = ? ORDER BY n').bind(id).all()).results;
    const parts = rows.map(r => fromB64(r.data));
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
    const inline = INLINE.has(file.type);
    return new Response(out, { headers: {
      'Content-Type': inline ? file.type : 'application/octet-stream',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${file.name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      'Cache-Control': 'private, max-age=3600',
    } });
  }

  if (request.method === 'DELETE') {
    const author = String(file.author_name).toLowerCase();
    const own = who().toLowerCase() === author && who() !== 'Someone' && author !== 'ivan';
    if (!admin && !own) return json({ error: 'Only the person who added this file, or Ivan, can delete it.' }, 403);
    await env.DB.prepare('DELETE FROM portal_file_chunks WHERE file_id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM portal_files WHERE id = ?').bind(id).run();
    return json({ deleted: id });
  }

  return new Response('Method not allowed', { status: 405 });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
}
