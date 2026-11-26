// Meetings for a project, with an automatic reminder email the day before.
//   GET ?plan_id=        upcoming meetings for the project (anyone with access to it)
//   POST                 add a meeting (admin only)
//   PATCH ?id=           change or cancel a meeting (admin only)
//   DELETE ?id=          remove a meeting (admin only)
// Reminders are sent by a scheduled job (see README, "Meeting reminders"): it emails every meeting whose
// remind_at has passed and reminded_at is empty, then sets reminded_at. Attendee emails are only ever
// returned to the admin.
import { isAdminRequest, projectFromRequest } from './_auth.js';
import { memberFromRequest, sameOrigin } from './_members.js';
import { getProject } from './_projects.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

let ready = null;
function ensureTable(DB) {
  if (!ready) ready = DB.prepare(`CREATE TABLE IF NOT EXISTS portal_meetings (
      id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, title TEXT NOT NULL, starts_at TEXT NOT NULL, timezone TEXT NOT NULL,
      join_url TEXT, notes TEXT, attendees TEXT NOT NULL DEFAULT '[]', remind_at TEXT, reminded_at TEXT,
      status TEXT NOT NULL DEFAULT 'scheduled', created_at TEXT NOT NULL)`).run()
    .then(() => DB.prepare('CREATE INDEX IF NOT EXISTS portal_meetings_due ON portal_meetings (status, reminded_at, remind_at)').run())
    .catch(e => { ready = null; throw e; });
  return ready;
}

const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

function clean(data, existing = {}) {
  const pick = (k, max) => (data[k] === undefined ? existing[k] : String(data[k] || '').trim().slice(0, max));
  const out = {
    title: pick('title', 120) || 'Project meeting',
    starts_at: data.starts_at === undefined ? existing.starts_at : data.starts_at,
    timezone: pick('timezone', 60) || 'America/Los_Angeles',
    join_url: pick('join_url', 500) || null,
    notes: pick('notes', 2000) || null,
    remind_at: data.remind_at === undefined ? existing.remind_at : data.remind_at,
  };
  if (!out.starts_at || isNaN(Date.parse(out.starts_at))) throw new Error('Pick a date and time for the meeting.');
  out.starts_at = new Date(out.starts_at).toISOString();
  if (out.remind_at) {
    if (isNaN(Date.parse(out.remind_at))) throw new Error('The reminder time is not valid.');
    out.remind_at = new Date(out.remind_at).toISOString();
  }
  if (out.join_url && !/^https:\/\//i.test(out.join_url)) throw new Error('The meeting link must start with https://');
  try { new Intl.DateTimeFormat('en-US', { timeZone: out.timezone }); } catch { throw new Error('Unknown time zone.'); }
  const list = data.attendees === undefined ? JSON.parse(existing.attendees || '[]')
    : (Array.isArray(data.attendees) ? data.attendees : String(data.attendees || '').split(/[\s,;]+/))
      .map(e => String(e).trim().toLowerCase()).filter(Boolean);
  const bad = list.filter(e => !EMAIL.test(e));
  if (bad.length) throw new Error(`Not an email address: ${bad.join(', ')}`);
  out.attendees = JSON.stringify([...new Set(list)].slice(0, 20));
  return out;
}

export async function onRequest({ request, env }) {
  await ensureTable(env.DB);
  const url = new URL(request.url);
  const admin = await isAdminRequest(request, env);

  if (request.method === 'GET') {
    const planId = url.searchParams.get('plan_id');
    if (!(await getProject(env, planId))) return json({ error: 'Unknown project' }, 404);
    if (!admin) {
      const pass = await projectFromRequest(request, env);
      const member = pass === planId ? null : await memberFromRequest(request, env);
      if (pass !== planId && !(member && member.projects.has(planId))) return json({ error: 'Open this project with its code first.' }, 401);
    }
    const since = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    const rows = (await env.DB.prepare(
      `SELECT * FROM portal_meetings WHERE plan_id = ? AND status = 'scheduled' AND starts_at > ? ORDER BY starts_at LIMIT 20`,
    ).bind(planId, since).all()).results;
    return json({
      meetings: rows.map(m => ({
        id: m.id, title: m.title, starts_at: m.starts_at, timezone: m.timezone, join_url: m.join_url, notes: m.notes,
        ...(admin ? { attendees: JSON.parse(m.attendees || '[]'), remind_at: m.remind_at, reminded_at: m.reminded_at } : {}),
      })),
    });
  }

  if (!admin) return json({ error: 'Only Ivan can schedule meetings.' }, 403);
  if (!sameOrigin(request) && !request.headers.get('authorization')) return json({ error: 'Refused' }, 403);
  let data = {};
  if (request.method !== 'DELETE') { try { data = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); } }

  if (request.method === 'POST') {
    if (!(await getProject(env, data.plan_id))) return json({ error: 'Unknown project' }, 400);
    let m;
    try { m = clean(data); } catch (e) { return json({ error: e.message }, 400); }
    const id = `meet-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await env.DB.prepare(
      `INSERT INTO portal_meetings (id, plan_id, title, starts_at, timezone, join_url, notes, attendees, remind_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, data.plan_id, m.title, m.starts_at, m.timezone, m.join_url, m.notes, m.attendees, m.remind_at || null, new Date().toISOString()).run();
    return json({ id }, 201);
  }

  const id = url.searchParams.get('id');
  const row = id ? await env.DB.prepare('SELECT * FROM portal_meetings WHERE id = ?').bind(id).first() : null;
  if (!row) return json({ error: 'Not found' }, 404);

  if (request.method === 'PATCH') {
    if (data.status === 'cancelled') {
      await env.DB.prepare(`UPDATE portal_meetings SET status = 'cancelled' WHERE id = ?`).bind(id).run();
      return json({ ok: true });
    }
    let m;
    try { m = clean(data, row); } catch (e) { return json({ error: e.message }, 400); }
    // A new time or reminder time means the reminder should go out again at the new time.
    const resend = m.starts_at !== row.starts_at || m.remind_at !== row.remind_at;
    await env.DB.prepare(
      `UPDATE portal_meetings SET title = ?, starts_at = ?, timezone = ?, join_url = ?, notes = ?, attendees = ?, remind_at = ?, reminded_at = ? WHERE id = ?`,
    ).bind(m.title, m.starts_at, m.timezone, m.join_url, m.notes, m.attendees, m.remind_at || null, resend ? null : row.reminded_at, id).run();
    return json({ ok: true });
  }

  if (request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM portal_meetings WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }
  return json({ error: 'Method not allowed' }, 405);
}
