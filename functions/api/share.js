// Review links (owner only). A review link lets someone see and add website notes for one project,
// and nothing else.
//   GET ?plan_id=      active review links for the project
//   POST {plan_id}     the project's reviewer link (one shared link per project; made the first time)
//   DELETE ?token=     turn a link off (anyone using it loses access straight away)
import { isAdminRequest } from './_auth.js';
import { getProject } from './_projects.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

let ready = null;
export function ensureShareTable(DB) {
  if (!ready) ready = DB.prepare(`CREATE TABLE IF NOT EXISTS portal_share_links (
      token TEXT PRIMARY KEY, plan_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'reviewer', label TEXT,
      created_at TEXT NOT NULL, revoked_at TEXT)`).run()
    .catch(e => { ready = null; throw e; });
  return ready;
}

export function newReviewToken() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const s = [...crypto.getRandomValues(new Uint8Array(12))].map(b => A[b % A.length]).join('');
  return `R-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

export async function onRequest({ request, env }) {
  await ensureShareTable(env.DB);
  if (!(await isAdminRequest(request, env))) return json({ error: 'Only Ivan can manage review links.' }, 403);
  const url = new URL(request.url);
  if (request.method === 'GET') {
    const rows = (await env.DB.prepare('SELECT token, label, created_at FROM portal_share_links WHERE plan_id = ? AND revoked_at IS NULL ORDER BY created_at')
      .bind(url.searchParams.get('plan_id') || '').all()).results;
    return json({ links: rows });
  }
  if (request.method === 'POST') {
    let data = {};
    try { data = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    if (!(await getProject(env, data.plan_id))) return json({ error: 'Unknown project' }, 400);
    const current = await env.DB.prepare('SELECT token FROM portal_share_links WHERE plan_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1')
      .bind(data.plan_id).first();
    if (current) return json({ token: current.token });
    const token = newReviewToken();
    await env.DB.prepare('INSERT INTO portal_share_links (token, plan_id, label, created_at) VALUES (?, ?, ?, ?)')
      .bind(token, data.plan_id, String(data.label || '').trim().slice(0, 80) || null, new Date().toISOString()).run();
    return json({ token }, 201);
  }
  if (request.method === 'DELETE') {
    await env.DB.prepare('UPDATE portal_share_links SET revoked_at = ? WHERE token = ? AND revoked_at IS NULL')
      .bind(new Date().toISOString(), url.searchParams.get('token') || '').run();
    return json({ ok: true });
  }
  return json({ error: 'Method not allowed' }, 405);
}
