// Requests: people signed in with Google ask for a new project, or for a change to a project they
// already have. Ivan can create both himself, in the portal or from Claude Code (tools/new-request.mjs).
//   GET              the signed-in person's own requests (Ivan: every request; studio key: project names)
//   POST             a new project {org, details, template, timeline?, budget?}; Ivan may add {name, email}
//                    a change {plan_id, details}, saved as a task in that project's plan
//   PATCH ?id=       Ivan only: {action:'accept', name?} or {action:'decline', reason?}
// Accepting creates the project with a starter plan from its template, adds it to the requester's
// account, and queues a job for the studio assistant to suggest project-specific tasks. Those
// suggestions wait for Ivan's approval before the client can see them (see README, "Studio assistant").
import { isAdminRequest, isStudioRequest } from './_auth.js';
import { memberFromRequest, sameOrigin, ensureMemberTables } from './_members.js';
import { ensureProjectTable, allProjects, getProject, newProjectCode } from './_projects.js';
import { TEMPLATES } from './_templates.js';
import { ASSISTANT } from './posts.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const BUDGETS = ['not-sure', 'under-3k', '3k-8k', '8k-20k', '20k-plus'];
const MAX_OPEN = 3;
const MAX_CHANGES = 20;
const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']+\.[a-z]{2,}$/i;

let ready = null;
export function ensureRequestTables(DB) {
  if (!ready) ready = (async () => {
    await DB.prepare(`CREATE TABLE IF NOT EXISTS portal_requests (
      id TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, org TEXT NOT NULL, template TEXT NOT NULL,
      details TEXT NOT NULL, timeline TEXT, budget TEXT, status TEXT NOT NULL DEFAULT 'new', reason TEXT,
      plan_id TEXT, created_at TEXT NOT NULL, decided_at TEXT)`).run();
    await DB.prepare(`CREATE TABLE IF NOT EXISTS portal_posts (
      id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, task_id TEXT, kind TEXT NOT NULL,
      author_name TEXT NOT NULL, body TEXT NOT NULL, urgency TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL)`).run();
    await DB.prepare(`CREATE TABLE IF NOT EXISTS portal_agent_jobs (
      id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, kind TEXT NOT NULL, input TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued', note TEXT, created_at TEXT NOT NULL, finished_at TEXT)`).run();
  })().catch(e => { ready = null; throw e; });
  return ready;
}

const rid = p => `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const slug = s => String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project';

// A change to an existing project: a task in its plan. Ivan's own go straight in. A client's waits for
// his approval. One from Claude Code also waits, and the client can't see it until he approves it.
async function addChange(env, { planId, details, who, urgency }) {
  // The Jesus People Network plan has its own stages, so its changes go in the last one; every other project has one general list.
  const stage = planId === 'jpn-mvp' ? 'sp3' : 'general';
  const add = env.DB.prepare(
    `INSERT INTO portal_posts (id, plan_id, task_id, kind, author_name, body, urgency, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ? = 'open' OR (SELECT COUNT(*) FROM portal_posts WHERE plan_id = ? AND kind = 'task' AND urgency = 'pending') < ?`);
  const id = rid('post');
  const now = new Date().toISOString();
  await add.bind(id, planId, stage, 'task', who, JSON.stringify({ text: details, assignee: null, date: null }), urgency, now, urgency, planId, MAX_CHANGES).run();
  if (!(await env.DB.prepare('SELECT 1 FROM portal_posts WHERE id = ?').bind(id).first())) return null;
  // Clients can read the history, so a hidden suggestion is not written there.
  if (who !== ASSISTANT) await add.bind(rid('hist'), planId, id, 'history', who, JSON.stringify({ action: urgency === 'open' ? 'added' : 'requested', text: details.slice(0, 300) }), 'open', now, 'open', planId, 0).run();
  return id;
}

export async function onRequest({ request, env }) {
  await ensureRequestTables(env.DB);
  await ensureMemberTables(env.DB);
  const admin = await isAdminRequest(request, env);
  // The studio key (Claude Code) can create requests and read project names. Nothing else.
  const studio = !admin && isStudioRequest(request, env);
  const member = admin || studio ? null : await memberFromRequest(request, env);
  const url = new URL(request.url);

  if (request.method === 'GET') {
    if (admin) {
      const rows = (await env.DB.prepare(`SELECT r.*, (SELECT status FROM portal_agent_jobs j WHERE j.plan_id = r.plan_id ORDER BY created_at DESC LIMIT 1) AS assistant
        FROM portal_requests r ORDER BY (r.status = 'new') DESC, r.created_at DESC LIMIT 100`).all()).results;
      return json({ requests: rows });
    }
    if (studio) return json({ projects: Object.values(await allProjects(env)).map(p => ({ id: p.id, name: p.name })) });
    if (!member) return json({ error: 'Please sign in first.' }, 401);
    const rows = (await env.DB.prepare(
      'SELECT id, org, template, details, timeline, budget, status, reason, plan_id, created_at, decided_at FROM portal_requests WHERE email = ? ORDER BY created_at DESC LIMIT 50',
    ).bind(member.email).all()).results;
    return json({ requests: rows });
  }

  if (!admin && !studio && !member) return json({ error: 'Please sign in with Google first.' }, 401);
  if (!studio && !sameOrigin(request) && !(admin && request.headers.get('authorization'))) return json({ error: 'Refused' }, 403);
  let data = {};
  try { data = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }

  if (request.method === 'POST') {
    if (data.plan_id) {
      const planId = String(data.plan_id);
      if (member && !member.projects.has(planId)) return json({ error: 'Add this project to your account first.' }, 403);
      const project = await getProject(env, planId);
      if (!project) return json({ error: 'No project with that id.' }, 404);
      const what = String(data.details || '').trim();
      if (what.length < 5) return json({ error: 'Say what you would like changed.' }, 400);
      if (what.length > 5000) return json({ error: 'Please keep it under 5,000 characters.' }, 413);
      const who = admin ? 'Ivan' : studio ? ASSISTANT : member.name;
      if (member && ['ivan', ASSISTANT.toLowerCase()].includes(who.trim().toLowerCase())) return json({ error: 'Refused' }, 403);
      const id = await addChange(env, { planId, details: what, who, urgency: admin ? 'open' : 'pending' });
      if (!id) return json({ error: 'This project already has a lot of requests waiting. Ivan will get to those first.' }, 429);
      return json({ id, project: { id: project.id, name: project.name } }, 201);
    }
    const org = String(data.org || '').trim().slice(0, 120);
    const details = String(data.details || '').trim();
    const template = TEMPLATES[data.template] ? data.template : 'other';
    const budget = BUDGETS.includes(data.budget) ? data.budget : 'not-sure';
    if (!org) return json({ error: 'Add the name of your church, ministry or business.' }, 400);
    if (details.length < 20) return json({ error: 'Tell a little more about what you need (a few sentences is perfect).' }, 400);
    if (details.length > 5000) return json({ error: 'Please keep it under 5,000 characters.' }, 413);
    if (!member) {
      // Ivan's own request, for a client or for himself. With a client's email, accepting it adds the
      // project to that person's account.
      const email = String(data.email || '').trim().toLowerCase();
      if (email && !EMAIL.test(email)) return json({ error: 'That email address does not look right.' }, 400);
      const id = rid('req');
      await env.DB.prepare(
        `INSERT INTO portal_requests (id, email, name, org, template, details, timeline, budget, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, email, String(data.name || '').trim().slice(0, 120) || 'Ivan', org, template, details,
        String(data.timeline || '').trim().slice(0, 200) || null, budget, new Date().toISOString()).run();
      return json({ id }, 201);
    }
    const open = await env.DB.prepare(`SELECT COUNT(*) n FROM portal_requests WHERE email = ? AND status = 'new'`).bind(member.email).first();
    if (open.n >= MAX_OPEN) return json({ error: 'You already have requests waiting. Ivan will get back to you on those first.' }, 429);
    const id = rid('req');
    // The limit is checked again inside the insert, so simultaneous requests cannot slip past it.
    await env.DB.prepare(
      `INSERT INTO portal_requests (id, email, name, org, template, details, timeline, budget, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM portal_requests WHERE email = ? AND status = 'new') < ?`,
    ).bind(id, member.email, member.name, org, template, details, String(data.timeline || '').trim().slice(0, 200) || null, budget, new Date().toISOString(), member.email, MAX_OPEN).run();
    if (!(await env.DB.prepare('SELECT 1 FROM portal_requests WHERE id = ?').bind(id).first())) return json({ error: 'You already have requests waiting. Ivan will get back to you on those first.' }, 429);
    return json({ id }, 201);
  }

  if (request.method === 'PATCH') {
    if (!admin) return json({ error: 'Only Ivan can accept or decline requests.' }, 403);
    const id = url.searchParams.get('id');
    const req = id ? await env.DB.prepare('SELECT * FROM portal_requests WHERE id = ?').bind(id).first() : null;
    if (!req) return json({ error: 'Not found' }, 404);
    if (req.status !== 'new') return json({ error: `This request was already ${req.status}.` }, 409);
    const now = new Date().toISOString();

    if (data.action === 'decline') {
      await env.DB.prepare(`UPDATE portal_requests SET status = 'declined', reason = ?, decided_at = ? WHERE id = ?`)
        .bind(String(data.reason || '').trim().slice(0, 1000) || null, now, id).run();
      return json({ ok: true });
    }
    if (data.action !== 'accept') return json({ error: 'Unknown action' }, 400);

    await ensureProjectTable(env.DB);
    const tpl = TEMPLATES[req.template] || TEMPLATES.other;
    const name = String(data.name || '').trim().slice(0, 120) || `${req.org} ${tpl.label.toLowerCase()}`;
    const existing = await allProjects(env);
    let planId = slug(name);
    while (existing[planId]) planId = `${slug(name)}-${Math.random().toString(36).slice(2, 6)}`;
    const code = newProjectCode();
    await env.DB.prepare('INSERT INTO portal_projects (id, name, client, code, template, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(planId, name, req.org, code, req.template, id, now).run();
    if (req.email) await env.DB.prepare('INSERT OR IGNORE INTO portal_member_projects (email, plan_id, added_at) VALUES (?, ?, ?)').bind(req.email, planId, now).run();

    // Starter plan from the template.
    const add = (taskId, text, assignee, i) => env.DB.prepare(
      'INSERT INTO portal_posts (id, plan_id, task_id, kind, author_name, body, urgency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(`${planId}-t${i}`, planId, taskId, 'task', 'Ivan', JSON.stringify({ text, assignee, date: null }), 'open', new Date(Date.now() + i).toISOString()).run();
    let i = 0;
    for (const t of tpl.tasks) await add('general', t, null, i++);
    for (const t of tpl.client) await add('client', t, 'client', i++);
    await env.DB.prepare(
      'INSERT INTO portal_posts (id, plan_id, task_id, kind, author_name, body, urgency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(rid('hist'), planId, null, 'history', 'Ivan', JSON.stringify({ action: 'started', text: `the project (from ${req.name}'s request)` }), 'open', now).run();

    // Ask the studio assistant to suggest project-specific tasks (they wait for Ivan's approval).
    const brief = { project: name, client: req.org, template: tpl.label, details: req.details, timeline: req.timeline, starter_tasks: tpl.tasks };
    await env.DB.prepare('INSERT INTO portal_agent_jobs (id, plan_id, kind, input, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(rid('job'), planId, 'draft-plan', JSON.stringify(brief), now).run();

    await env.DB.prepare(`UPDATE portal_requests SET status = 'accepted', plan_id = ?, decided_at = ? WHERE id = ?`).bind(planId, now, id).run();
    return json({ project: { id: planId, name, client: req.org, code } });
  }

  return json({ error: 'Method not allowed' }, 405);
}
