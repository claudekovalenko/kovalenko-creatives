// Project inquiries from the public website's form. No sign-in: anyone can send one, and it lands in
// the same list as requests from the portal (portal_requests), where Ivan accepts or declines it.
//   POST  {name, email, org, kind, details, timeline?, budget?}  -> 201
// Only this site's own pages may post here. A hidden "website" field catches simple bots; their
// posts get the same answer but are not saved. Limits keep one person, or a flood, from filling
// the list: three open inquiries per email address, and a ceiling on new ones each hour.
import { ensureRequestTables } from './requests.js';
import { sameOrigin } from './_members.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const KINDS = { website: 'website', app: 'app-or-integration', integration: 'app-or-integration', other: 'other' };
const BUDGETS = ['not-sure', 'under-3k', '3k-8k', '8k-20k', '20k-plus'];
const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']+\.[a-z]{2,}$/i;
export const MAX_OPEN_PER_EMAIL = 3;
export const MAX_PER_HOUR = 30;

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!sameOrigin(request)) return json({ error: 'Refused' }, 403);
  if (!(request.headers.get('content-type') || '').includes('application/json')) return json({ error: 'Send JSON' }, 415);
  const raw = await request.text();
  if (raw.length > 20000) return json({ error: 'That is too long. Please keep it under 5,000 characters.' }, 413);
  let data;
  try { data = JSON.parse(raw); } catch { return json({ error: 'Invalid JSON' }, 400); }
  if (!data || typeof data !== 'object') return json({ error: 'Invalid JSON' }, 400);

  // A bot that fills in every field: thank it and move on.
  if (clean(data.website, 200)) return json({ ok: true }, 201);

  const name = clean(data.name, 120);
  const email = clean(data.email, 254).toLowerCase();
  const org = clean(data.org, 120) || name;
  const details = clean(data.details, 6000);
  const template = KINDS[data.kind] || 'other';
  const budget = BUDGETS.includes(data.budget) ? data.budget : 'not-sure';
  const timeline = clean(data.timeline, 200) || null;
  if (!name) return json({ error: 'Add your name.' }, 400);
  if (!EMAIL.test(email)) return json({ error: 'Add an email address we can reply to.' }, 400);
  if (details.length < 20) return json({ error: 'Tell a little more about what you need (a few sentences is perfect).' }, 400);
  if (details.length > 5000) return json({ error: 'Please keep it under 5,000 characters.' }, 413);

  await ensureRequestTables(env.DB);
  const open = await env.DB.prepare(`SELECT COUNT(*) n FROM portal_requests WHERE email = ? AND status = 'new'`).bind(email).first();
  if (open.n >= MAX_OPEN_PER_EMAIL) return json({ error: 'You already have inquiries waiting. Ivan will get back to you on those first.' }, 429);
  const since = new Date(Date.now() - 3600_000).toISOString();
  const recent = await env.DB.prepare(`SELECT COUNT(*) n FROM portal_requests WHERE created_at > ?`).bind(since).first();
  if (recent.n >= MAX_PER_HOUR) return json({ error: 'Lots of inquiries right now. Please try again in an hour, or email kovalenkocreatives@gmail.com.' }, 429);

  const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  // The limits are checked again inside the insert itself, so a burst of simultaneous inquiries
  // cannot all slip past the counts above.
  await env.DB.prepare(
    `INSERT INTO portal_requests (id, email, name, org, template, details, timeline, budget, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM portal_requests WHERE created_at > ?) < ?
       AND (SELECT COUNT(*) FROM portal_requests WHERE email = ? AND status = 'new') < ?`,
  ).bind(id, email, name, org, template, details, timeline, budget, new Date().toISOString(), since, MAX_PER_HOUR, email, MAX_OPEN_PER_EMAIL).run();
  const saved = await env.DB.prepare('SELECT 1 FROM portal_requests WHERE id = ?').bind(id).first();
  if (!saved) return json({ error: 'Lots of inquiries right now. Please try again in an hour, or email kovalenkocreatives@gmail.com.' }, 429);
  return json({ ok: true }, 201);
}
