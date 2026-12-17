import { isAdminRequest, isNotesRequest, projectFromRequest, reviewFromRequest } from './_auth.js';
import { memberFromRequest, sameOrigin } from './_members.js';
import { deleteFiles } from './files.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Portal-Name, X-Project-Access',
};

let ready = null;
function ensureTable(DB) {
  if (!ready) ready = (async () => {
    await DB.prepare(`CREATE TABLE IF NOT EXISTS portal_posts (
      id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, task_id TEXT, kind TEXT NOT NULL,
      author_name TEXT NOT NULL, body TEXT NOT NULL, urgency TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL)`).run();
    await DB.prepare('CREATE INDEX IF NOT EXISTS portal_posts_plan ON portal_posts (plan_id, kind, created_at)').run();
    const has = await DB.prepare('SELECT 1 FROM portal_posts LIMIT 1').first();
    if (!has) await DB.prepare(`INSERT OR IGNORE INTO portal_posts (id, plan_id, task_id, kind, author_name, body, urgency, created_at)
      SELECT id, plan_id, task_id, kind, author_name, body, urgency, created_at FROM posts`).run().catch(() => {});
  })().catch(e => { ready = null; throw e; });
  return ready;
}

export const ASSISTANT = 'Studio assistant';

export async function onRequest(context) {
  const { request, env } = context;
  await ensureTable(env.DB);

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  let admin = await isAdminRequest(request, env);
  // Everyone except the admin needs a pass for the project they are reading or changing.
  const allowedPlan = admin ? null : await projectFromRequest(request, env);
  // People signed in with Google can use every project they have added to their account.
  const member = admin ? null : await memberFromRequest(request, env);
  const noAccess = () => json({ error: 'Open this project with its code first.' }, 401);
  const mayUse = planId => admin || (!!allowedPlan && planId === allowedPlan) || !!(member && member.projects.has(planId));
  // Review links only reach the project's website notes and the replies to them.
  const reviewPlan = admin || allowedPlan ? null : await reviewFromRequest(request, env);
  const reviewOnly = planId => !mayUse(planId) && !!reviewPlan && planId === reviewPlan;
  // A change relying only on the sign-in cookie must come from this site.
  if (member && !allowedPlan && !reviewPlan && request.method !== 'GET' && !sameOrigin(request)) return json({ error: 'Refused' }, 403);
  const notesAdmin = !admin && await isNotesRequest(request, env);
  if (notesAdmin && request.method === 'DELETE') {
    const r = await env.DB.prepare('SELECT kind FROM portal_posts WHERE id = ?').bind(new URL(request.url).searchParams.get('id')).first();
    if (r && r.kind === 'sitenote') admin = true;
  }
  // A Google-signed-in person always acts under their own account name.
  const caller = (member ? member.name : (request.headers.get('x-portal-name') || '')).trim().toLowerCase();
  const isIvan = n => String(n || '').trim().toLowerCase() === 'ivan';
  const rowById = id => env.DB.prepare('SELECT author_name, urgency, kind, plan_id, body, task_id FROM portal_posts WHERE id = ?').bind(id).first();
  // Project history: the server records task changes itself, so the timeline can't be edited from a browser.
  const actor = () => (admin ? 'Ivan' : member ? member.name : (request.headers.get('x-portal-name') || '').trim().slice(0, 80) || 'Someone');
  const taskText = body => { try { return String(JSON.parse(body).text || '').slice(0, 300); } catch { return String(body || '').slice(0, 300); } };
  const logHistory = (planId, taskId, action, text) => env.DB.prepare(
    'INSERT INTO portal_posts (id, plan_id, task_id, kind, author_name, body, urgency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(`hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, planId, taskId, 'history', actor(), JSON.stringify({ action, text }), 'open', new Date().toISOString()).run();
  const forbidden = () => json({ error: 'Only Ivan can do that. Sign in as Ivan with the admin password.' }, 403);

  if (request.method === 'GET') {
    const url = new URL(request.url);
    const plan_id = url.searchParams.get('plan_id');
    const kind = url.searchParams.get('kind');
    const task_id = url.searchParams.get('task_id');

    if (!plan_id) return json({ error: 'Missing plan_id' }, 400);
    const reviewing = reviewOnly(plan_id);
    if (!mayUse(plan_id) && !(reviewing && ['sitenote', 'message'].includes(kind))) return noAccess();

    let sql = 'SELECT id, task_id, kind, author_name, body, urgency, created_at FROM portal_posts WHERE plan_id = ?';
    const params = [plan_id];
    // Suggestions from the studio assistant stay private to Ivan until he approves them.
    if (!admin) { sql += " AND NOT (urgency = 'pending' AND author_name = ?)"; params.push(ASSISTANT); }
    if (reviewing && kind === 'message') { sql += " AND (task_id = 'review' OR task_id IN (SELECT id FROM portal_posts WHERE plan_id = ? AND kind = 'sitenote'))"; params.push(plan_id); }
    if (kind) { sql += ' AND kind = ?'; params.push(kind); }
    if (task_id) { sql += ' AND task_id = ?'; params.push(task_id); }
    sql += ' ORDER BY created_at ASC LIMIT 500';

    const result = await env.DB.prepare(sql).bind(...params).all();
    return new Response(JSON.stringify(result.results), {
      headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }

  if (request.method === 'POST') {
    let data;
    try { data = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }

    const { plan_id, body, kind, task_id, urgency, id: clientId } = data;
    const author_name = member ? member.name : data.author_name;
    if (!plan_id || !author_name || !body || !kind) return json({ error: 'Missing fields' }, 400);
    const parent = kind === 'message' && task_id ? await rowById(task_id) : null;
    const replyToNote = (!!parent && parent.kind === 'sitenote' && parent.plan_id === plan_id) || (kind === 'message' && task_id === 'review');
    if (!mayUse(plan_id) && !(reviewOnly(plan_id) && (kind === 'sitenote' || replyToNote))) return noAccess();
    if (String(body).length > 20000 || String(author_name).length > 80) return json({ error: 'Too long' }, 413);
    if (!['message', 'update', 'idea', 'task', 'link', 'sitenote'].includes(kind)) return json({ error: 'Invalid kind' }, 400);

    const siteReply = kind === 'message' && task_id && (await rowById(task_id))?.kind === 'sitenote';
    const notesOk = (notesAdmin && kind === 'message') || kind === 'sitenote' || siteReply;
    if (!admin && !notesOk && isIvan(author_name)) return forbidden();
    if (!admin && String(author_name).trim().toLowerCase() === ASSISTANT.toLowerCase()) return forbidden();
    if (!admin && ['update', 'link'].includes(kind)) return forbidden();
    const safeUrgency = !admin && (kind === 'task' || kind === 'idea') ? 'pending' : urgency;

    const id = clientId || `post-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const created_at = (typeof data.created_at === 'string' && !isNaN(Date.parse(data.created_at)))
      ? new Date(data.created_at).toISOString() : new Date().toISOString();

    const existing = await env.DB.prepare('SELECT plan_id FROM portal_posts WHERE id = ?').bind(id).first();
    if (existing) return mayUse(existing.plan_id) || reviewOnly(existing.plan_id) ? json({ id, existed: true }, 200) : noAccess();
    await env.DB.prepare(
      'INSERT INTO portal_posts (id, plan_id, task_id, kind, author_name, body, urgency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(id, plan_id, task_id || null, kind, author_name, body, safeUrgency || 'open', created_at).run();
    if (kind === 'task' && !clientId) await logHistory(plan_id, id, (safeUrgency || 'open') === 'pending' ? 'requested' : 'added', taskText(body));

    return json({ id, created_at }, 201);
  }

  if (request.method === 'PATCH') {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!id) return json({ error: 'Missing id' }, 400);
    let data;
    try { data = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    const { urgency, body } = data;
    if (!urgency && !body) return json({ error: 'Missing urgency or body' }, 400);
    const row = await rowById(id);
    if (!row) return json({ error: 'Not found' }, 404);
    if (!mayUse(row.plan_id) && !(reviewOnly(row.plan_id) && row.kind === 'sitenote')) return noAccess();
    if (row.kind === 'history') return json({ error: 'History cannot be changed' }, 403);
    if (!admin) {
      if (row.urgency === 'pending' || urgency === 'pending') return forbidden();
      const own = caller && caller === String(row.author_name).toLowerCase() && !isIvan(row.author_name);
      const tickOnly = !body || row.kind === 'task';
      if (!own && !(tickOnly && ['done', 'open'].includes(urgency))) return forbidden();
      if (body && row.kind !== 'task' && !own) return forbidden();
    }
    if (urgency) await env.DB.prepare('UPDATE portal_posts SET urgency = ? WHERE id = ?').bind(urgency, id).run();
    if (row.kind === 'task' && urgency && urgency !== row.urgency) {
      const action = urgency === 'done' ? 'finished' : row.urgency === 'pending' ? 'approved' : row.urgency === 'done' ? 'reopened' : null;
      if (action) await logHistory(row.plan_id, id, action, taskText(body || row.body));
    }
    if (body) await env.DB.prepare('UPDATE portal_posts SET body = ? WHERE id = ?').bind(body, id).run();
    return json({ updated: id });
  }

  if (request.method === 'DELETE') {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!id) return json({ error: 'Missing id' }, 400);
    const target = await rowById(id);
    const noteReply = target && target.kind === 'message' && target.task_id && (target.task_id === 'review' || (await rowById(target.task_id))?.kind === 'sitenote');
    if (target && !mayUse(target.plan_id) && !(reviewOnly(target.plan_id) && (target.kind === 'sitenote' || noteReply))) return noAccess();
    if (target && target.kind === 'history' && !admin) return json({ error: 'History cannot be changed' }, 403);
    if (!admin) {
      const row = target;
      if (!row) return json({ deleted: id });
      const own = caller && caller === String(row.author_name).toLowerCase() && (!isIvan(row.author_name) || row.kind === 'sitenote');
      if (!own) return forbidden();
    }
    await env.DB.prepare('DELETE FROM portal_posts WHERE id = ?').bind(id).run();
    // A deleted note takes its attachments with it.
    if (target && target.kind === 'sitenote') {
      let ids = [];
      try { ids = (JSON.parse(target.body).attachments || []).map(a => a && a.id).filter(Boolean); } catch { /* plain text note */ }
      await deleteFiles(env.DB, target.plan_id, ids);
    }
    if (target && target.kind === 'task') await logHistory(target.plan_id, id, target.urgency === 'pending' ? 'declined' : 'removed', taskText(target.body));
    // Also delete comments on this task
    await env.DB.prepare("DELETE FROM portal_posts WHERE task_id = ? AND kind != 'history'").bind(id).run();
    return json({ deleted: id });
  }

  return new Response('Method not allowed', { status: 405, headers: CORS });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}
