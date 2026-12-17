// The signed-in Google account: who they are and the projects they have added.
//   GET            -> { signedIn, google, name, email, isOwner, adminToken?, projects: [...] }
//   POST {code}    -> add a project to the account by its code
//   DELETE ?plan_id -> remove a project from the account (it stays in the portal)
import { ensureMemberTables, googleReady, memberFromRequest, sameOrigin } from './_members.js';
import { allProjects, findProjectByCode } from './_projects.js';
import { makeAdminToken, makeProjectPass, makeReviewPass } from './_auth.js';
import { ensureShareTable } from './share.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const view = async (env, p) => ({ id: p.id, name: p.name, client: p.client, code: p.code, access: await makeProjectPass(env, p.id) });
const reviewView = async (env, p, token) => ({ id: p.id, name: p.name, client: p.client, code: token, role: 'reviewer', access: await makeReviewPass(env, p.id, token) });
const activeReviewLink = (env, token) =>
  env.DB.prepare('SELECT plan_id FROM portal_share_links WHERE token = ? AND revoked_at IS NULL').bind(token).first();

export async function onRequest({ request, env }) {
  await ensureMemberTables(env.DB);
  await ensureShareTable(env.DB);
  const member = await memberFromRequest(request, env);
  if (request.method === 'GET') {
    if (!member) return json({ signedIn: false, google: googleReady(env) });
    await env.DB.prepare('UPDATE portal_members SET last_seen_at = ? WHERE email = ?').bind(new Date().toISOString(), member.email).run();
    const projects = [];
    const all = await allProjects(env);
    for (const id of member.projects) if (all[id]) projects.push(await view(env, all[id]));
    // Reviewer projects: only while their review code is still turned on.
    for (const r of member.reviews) {
      if (member.projects.has(r.planId) || !all[r.planId]) continue;
      const link = await activeReviewLink(env, r.token);
      if (link && link.plan_id === r.planId) projects.push(await reviewView(env, all[r.planId], r.token));
    }
    return json({
      signedIn: true, google: true, name: member.name, email: member.email, isOwner: member.isOwner,
      adminToken: member.isOwner && env.ADMIN_PASSWORD ? await makeAdminToken(env) : undefined,
      projects,
    });
  }
  if (!member) return json({ error: 'Please sign in first.' }, 401);
  if (!sameOrigin(request)) return json({ error: 'Refused' }, 403);
  if (request.method === 'POST') {
    let data = {};
    try { data = await request.json(); } catch { /* empty */ }
    const now = new Date().toISOString();
    const p = await findProjectByCode(env, data.code);
    if (p) {
      // A project code gives full access (and upgrades a reviewer).
      await env.DB.prepare(`INSERT INTO portal_member_projects (email, plan_id, added_at) VALUES (?, ?, ?)
        ON CONFLICT (email, plan_id) DO UPDATE SET role = NULL, review_token = NULL`).bind(member.email, p.id, now).run();
      return json({ project: await view(env, p) }, 201);
    }
    const token = String(data.code || '').trim().toUpperCase();
    if (/^R-/.test(token)) {
      const link = await activeReviewLink(env, token);
      const rp = link && (await allProjects(env))[link.plan_id];
      if (rp) {
        if (member.projects.has(rp.id)) return json({ project: await view(env, rp) }, 201); // never downgrade
        await env.DB.prepare(`INSERT INTO portal_member_projects (email, plan_id, added_at, role, review_token) VALUES (?, ?, ?, 'reviewer', ?)
          ON CONFLICT (email, plan_id) DO UPDATE SET review_token = excluded.review_token`).bind(member.email, rp.id, now, token).run();
        return json({ project: await reviewView(env, rp, token) }, 201);
      }
    }
    // Same short delay for wrong codes, to slow down guessing.
    await new Promise(r => setTimeout(r, 400));
    return json({ error: "That code doesn't match a project. Check the code Ivan sent you." }, 404);
  }
  if (request.method === 'DELETE') {
    const planId = new URL(request.url).searchParams.get('plan_id');
    await env.DB.prepare('DELETE FROM portal_member_projects WHERE email = ? AND plan_id = ?').bind(member.email, planId).run();
    return json({ ok: true });
  }
  return json({ error: 'Method not allowed' }, 405);
}
