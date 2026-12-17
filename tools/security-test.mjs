// Security tests for the client portal API: run the real Cloudflare functions against an in-memory
// database (Node's built-in SQLite) and check that nobody can read or change a project's posts
// without that project's pass. Run with `node tools/security-test.mjs` (part of `npm test`).
import { DatabaseSync } from 'node:sqlite';
import * as posts from '../functions/api/posts.js';
import * as projects from '../functions/api/projects.js';
import * as login from '../functions/api/admin-login.js';
import * as me from '../functions/api/me.js';
import * as googleStart from '../functions/api/auth/google.js';
import * as googleBack from '../functions/api/auth/callback.js';
import * as logout from '../functions/api/auth/logout.js';
import * as meetings from '../functions/api/meetings.js';
import * as requests from '../functions/api/requests.js';
import * as inquiry from '../functions/api/inquiry.js';
import * as share from '../functions/api/share.js';
import * as files from '../functions/api/files.js';

process.removeAllListeners('warning');
const sqlite = new DatabaseSync(':memory:');
class Stmt {
  constructor(sql, p = []) { this.sql = sql; this.p = p; }
  bind(...p) { return new Stmt(this.sql, p.map(v => (v === undefined ? null : v))); }
  async first() { const r = sqlite.prepare(this.sql).get(...this.p); return r ? { ...r } : null; }
  async all() { return { results: sqlite.prepare(this.sql).all(...this.p).map(r => ({ ...r })) }; }
  async run() { sqlite.prepare(this.sql).run(...this.p); return { success: true }; }
}
const env = { DB: { prepare: sql => new Stmt(sql) }, ADMIN_PASSWORD: 'test-admin-password-long-enough' };
const ORIGIN = 'https://portal.test';
const call = async (mod, path, { method = 'GET', body, headers = {} } = {}) => {
  const request = new Request(ORIGIN + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const fn = mod.onRequest || (method === 'POST' ? mod.onRequestPost : mod.onRequestGet);
  const res = await fn({ request, env });
  let data = null;
  try { data = await res.json(); } catch { /* not json */ }
  return { status: res.status, data };
};

const failures = [];
const passes = [];
const check = (ok, label) => (ok ? passes : failures).push(label);

// Set up: the admin signs in and posts; a client opens the project with its code.
const admin = (await call(login, '/api/admin-login', { method: 'POST', body: { password: env.ADMIN_PASSWORD } })).data.token;
const A = { Authorization: `Bearer ${admin}` };
await call(posts, '/api/posts', { method: 'POST', headers: A, body: { plan_id: 'jpn-mvp', author_name: 'Ivan', body: 'Private plan detail', kind: 'message', id: 'p1' } });
const opened = (await call(projects, '/api/projects?code=JPN2026')).data;
check(!!opened?.access, 'opening a project with its code gives a project pass');
const P = { 'X-Project-Access': opened.access, 'X-Portal-Name': 'Craig' };

// Without a pass: nothing.
check((await call(posts, '/api/posts?plan_id=jpn-mvp')).status === 401, 'reading posts without a pass is refused');
check((await call(posts, '/api/posts?plan_id=jpn-mvp&kind=message')).status === 401, 'reading messages without a pass is refused');
check((await call(posts, '/api/posts', { method: 'POST', body: { plan_id: 'jpn-mvp', author_name: 'Stranger', body: 'spam', kind: 'message' } })).status === 401, 'posting without a pass is refused');
check((await call(posts, '/api/posts?id=p1', { method: 'DELETE', headers: { 'X-Portal-Name': 'Ivan' } })).status === 401, 'deleting without a pass is refused');
check((await call(posts, '/api/posts?id=p1', { method: 'PATCH', body: { urgency: 'done' } })).status === 401, 'changing without a pass is refused');
check((await call(posts, '/api/posts?plan_id=jpn-mvp', { headers: { 'X-Project-Access': 'forged.jpn-mvp.abc' } })).status === 401, 'a made-up pass is refused');
const otherPlan = opened.access.replace('.jpn-mvp.', '.other-client.');
check((await call(posts, '/api/posts?plan_id=other-client', { headers: { 'X-Project-Access': otherPlan } })).status === 401, 'a pass edited to name another project is refused');
const expired = `${Date.now() - 1000}.jpn-mvp.${opened.access.split('.')[2]}`;
check((await call(posts, '/api/posts?plan_id=jpn-mvp', { headers: { 'X-Project-Access': expired } })).status === 401, 'an expired pass is refused');

// With the project's pass: the client works normally, but only in their own project.
const read = await call(posts, '/api/posts?plan_id=jpn-mvp', { headers: P });
check(read.status === 200 && read.data.length === 1, 'with the pass, the client reads their project');
check((await call(posts, '/api/posts', { method: 'POST', headers: P, body: { plan_id: 'jpn-mvp', author_name: 'Craig', body: 'Looks good', kind: 'message', id: 'c1' } })).status === 201, 'with the pass, the client can post');
check((await call(posts, '/api/posts?plan_id=another-project', { headers: P })).status === 401, 'a pass for one project cannot read another');
check((await call(posts, '/api/posts', { method: 'POST', headers: P, body: { plan_id: 'another-project', author_name: 'Craig', body: 'x', kind: 'message' } })).status === 401, 'a pass for one project cannot post to another');
check((await call(posts, '/api/posts?id=p1', { method: 'DELETE', headers: { ...P, 'X-Portal-Name': 'Ivan' } })).status === 403, 'a client cannot delete the admin’s posts');
check((await call(posts, '/api/posts', { method: 'POST', headers: P, body: { plan_id: 'jpn-mvp', author_name: 'Ivan', body: 'pretend', kind: 'message' } })).status === 403, 'a client cannot post as the admin');
check((await call(posts, '/api/posts', { method: 'POST', headers: P, body: { plan_id: 'jpn-mvp', author_name: 'Craig', body: 'x'.repeat(20001), kind: 'message' } })).status === 413, 'oversized posts are refused');

// The admin still sees everything.
check((await call(posts, '/api/posts?plan_id=jpn-mvp', { headers: A })).data.length === 2, 'the admin reads every project');
check((await call(projects, '/api/projects?all=1')).status === 401 && (await call(projects, '/api/projects?all=1', { headers: A })).status === 200, 'the all-projects view needs the admin sign-in');
check((await call(login, '/api/admin-login', { method: 'POST', body: { password: 'wrong' } })).status === 401, 'a wrong admin password is refused');

// Finishing tasks and project history
const newTask = await call(posts, '/api/posts', { method: 'POST', headers: A, body: { plan_id: 'jpn-mvp', task_id: 'sp1', author_name: 'Ivan', kind: 'task', body: JSON.stringify({ text: 'Contact page' }), urgency: 'open' } });
const taskId = newTask.data.id;
check((await call(posts, `/api/posts?id=${taskId}`, { method: 'PATCH', headers: P, body: { urgency: 'done' } })).status === 200, 'a client can mark a task done');
await call(posts, `/api/posts?id=${taskId}`, { method: 'PATCH', headers: A, body: { urgency: 'open' } });
let hist = (await call(posts, '/api/posts?plan_id=jpn-mvp&kind=history', { headers: P })).data.map(h => ({ ...h, d: JSON.parse(h.body) }));
check(hist.some(h => h.d.action === 'added' && h.d.text === 'Contact page' && h.author_name === 'Ivan'), 'history records who added a task');
check(hist.some(h => h.d.action === 'finished' && h.author_name === 'Craig'), 'history records who finished a task');
check(hist.some(h => h.d.action === 'reopened' && h.author_name === 'Ivan'), 'history records reopening');
check((await call(posts, '/api/posts?plan_id=jpn-mvp&kind=history')).status === 401, 'history needs the project pass too');
check((await call(posts, '/api/posts', { method: 'POST', headers: P, body: { plan_id: 'jpn-mvp', author_name: 'Craig', kind: 'history', body: '{"action":"finished","text":"fake"}' } })).status === 400, 'nobody can write fake history');
check((await call(posts, `/api/posts?id=${hist[0].id}`, { method: 'PATCH', headers: { ...P, 'X-Portal-Name': hist[0].author_name }, body: { body: 'changed' } })).status === 403, 'history cannot be edited');
check((await call(posts, `/api/posts?id=${hist[0].id}`, { method: 'DELETE', headers: { ...P, 'X-Portal-Name': hist[0].author_name } })).status === 403, 'a client cannot delete history');
await call(posts, `/api/posts?id=${taskId}`, { method: 'DELETE', headers: A });
hist = (await call(posts, '/api/posts?plan_id=jpn-mvp&kind=history', { headers: A })).data.map(h => JSON.parse(h.body));
check(hist.some(h => h.action === 'removed' && h.text === 'Contact page') && hist.some(h => h.action === 'finished'), 'removing a task keeps its history and records the removal');

// Google sign-in: accounts remember their projects
env.GOOGLE_CLIENT_ID = 'client-123.apps.googleusercontent.com';
env.GOOGLE_CLIENT_SECRET = 'secret';
env.OWNER_EMAILS = 'owner@example.com';
const raw = async (mod, path, { method = 'GET', headers = {}, body } = {}) => {
  const request = new Request(ORIGIN + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const fn = mod.onRequest || (method === 'POST' ? mod.onRequestPost : mod.onRequestGet);
  return fn({ request, env });
};
const cookieFrom = res => res.headers.getSetCookie().map(c => c.split(';')[0]).filter(c => !c.endsWith('=')).join('; ');
// Stand-in for Google's token endpoint: returns an ID token for whoever we choose.
const realFetch = globalThis.fetch;
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
async function googleSignIn(email, name, { aud = env.GOOGLE_CLIENT_ID, verified = true } = {}) {
  const start = await raw(googleStart, '/api/auth/google');
  const loc = new URL(start.headers.get('location'));
  const stateCookie = cookieFrom(start);
  globalThis.fetch = async () => new Response(JSON.stringify({ id_token: `${b64({ alg: 'RS256' })}.${b64({ aud, iss: 'https://accounts.google.com', exp: Math.floor(Date.now() / 1000) + 600, email, email_verified: verified, name, sub: 'sub-' + email })}.sig` }), { status: 200 });
  try {
    const back = await raw(googleBack, `/api/auth/callback?code=abc&state=${loc.searchParams.get('state')}`, { headers: { cookie: stateCookie } });
    return { location: back.headers.get('location'), cookie: cookieFrom(back), startLocation: loc };
  } finally { globalThis.fetch = realFetch; }
}
const g = await googleSignIn('pat@example.com', 'Pat Rivera');
check(g.startLocation.hostname === 'accounts.google.com' && g.startLocation.searchParams.get('code_challenge_method') === 'S256', 'Google sign-in starts with a state and PKCE check');
check(g.location === `${ORIGIN}/portal/` && g.cookie.startsWith('__Host-kc_member='), 'Google sign-in creates a session and returns to the portal');
const forged = await raw(googleBack, '/api/auth/callback?code=abc&state=guess');
check(forged.headers.get('location').includes('signin=failed') && !cookieFrom(forged), 'a callback without the matching state is refused');
check((await googleSignIn('x@example.com', 'X', { aud: 'someone-else' })).location.includes('signin=failed'), 'an ID token meant for another app is refused');
check((await googleSignIn('y@example.com', 'Y', { verified: false })).location.includes('signin=failed'), 'an unverified Google email is refused');
const G = { cookie: g.cookie, origin: ORIGIN };
let mine = (await call(me, '/api/me', { headers: G })).data;
check(mine.signedIn && mine.name === 'Pat Rivera' && mine.projects.length === 0 && !mine.adminToken, 'a new Google account starts with no projects and no admin rights');
check((await call(posts, '/api/posts?plan_id=jpn-mvp', { headers: G })).status === 401, 'a Google account cannot read a project it has not added');
check((await call(me, '/api/me', { method: 'POST', headers: G, body: { code: 'WRONG' } })).status === 404, 'a wrong project code is refused');
check((await call(me, '/api/me', { method: 'POST', headers: { cookie: g.cookie, origin: 'https://evil.example' }, body: { code: 'JPN2026' } })).status === 403, 'adding a project from another site is refused');
check((await call(me, '/api/me', { method: 'POST', headers: G, body: { code: 'jpn2026' } })).status === 201, 'adding a project by its code works (any letter case)');
mine = (await call(me, '/api/me', { headers: G })).data;
check(mine.projects.length === 1 && mine.projects[0].id === 'jpn-mvp' && !!mine.projects[0].access, 'the account remembers the project for next time');
check((await call(posts, '/api/posts?plan_id=jpn-mvp', { headers: G })).status === 200, 'a Google account reads the projects it added');
check((await call(posts, '/api/posts?plan_id=oahu-seminary', { headers: G })).status === 401, 'but not other projects');
const asPat = await call(posts, '/api/posts', { method: 'POST', headers: G, body: { plan_id: 'jpn-mvp', author_name: 'Ivan', body: 'pretending', kind: 'message' } });
const patPost = (await call(posts, '/api/posts?plan_id=jpn-mvp&kind=message', { headers: G })).data.find(p => p.id === asPat.data?.id);
check(asPat.status === 201 && patPost?.author_name === 'Pat Rivera', 'posts from a Google account always carry its real name');
check((await call(posts, '/api/posts', { method: 'POST', headers: { cookie: g.cookie, origin: 'https://evil.example' }, body: { plan_id: 'jpn-mvp', author_name: 'x', body: 'x', kind: 'message' } })).status === 403, 'posting with the sign-in cookie from another site is refused');
await call(me, '/api/me', { method: 'POST', headers: G, body: { code: 'OAHU2026' } });
check((await call(me, '/api/me', { headers: G })).data.projects.length === 2, 'another project can be added with another code');
const owner = await googleSignIn('owner@example.com', 'Ivan Kovalenko');
const ownerMe = (await call(me, '/api/me', { headers: { cookie: owner.cookie } })).data;
check(ownerMe.isOwner && !!ownerMe.adminToken, 'the owner’s Google account gets the admin view');
await raw(logout, '/api/auth/logout', { method: 'POST', headers: G });
check((await call(me, '/api/me', { headers: G })).data.signedIn === false, 'signing out ends the session');

// Meetings: clients see when and where, only the admin sees who gets the reminder.
const soon = new Date(Date.now() + 7 * 86400000).toISOString();
const mtBody = { plan_id: 'jpn-mvp', title: 'Check-in', starts_at: soon, timezone: 'America/Los_Angeles', join_url: 'https://zoom.us/j/1', attendees: 'client@example.com', remind_at: soon };
check((await call(meetings, '/api/meetings', { method: 'POST', headers: P, body: mtBody })).status === 403, 'a client cannot schedule meetings');
check((await call(meetings, '/api/meetings', { method: 'POST', headers: A, body: { ...mtBody, join_url: 'javascript:alert(1)' } })).status === 400, 'a meeting link must be https');
check((await call(meetings, '/api/meetings', { method: 'POST', headers: A, body: { ...mtBody, attendees: 'not-an-email' } })).status === 400, 'reminder emails are checked');
const mt = await call(meetings, '/api/meetings', { method: 'POST', headers: A, body: mtBody });
check(mt.status === 201, 'the admin schedules a meeting');
check((await call(meetings, '/api/meetings?plan_id=jpn-mvp')).status === 401, 'meetings are hidden without a pass');
const seen = (await call(meetings, '/api/meetings?plan_id=jpn-mvp', { headers: P })).data.meetings;
check(seen.length === 1 && seen[0].join_url && !('attendees' in seen[0]), 'the client sees the meeting but not who is emailed');
check((await call(meetings, '/api/meetings?plan_id=jpn-mvp', { headers: A })).data.meetings[0].attendees[0] === 'client@example.com', 'the admin sees who is emailed');
check((await call(meetings, '/api/meetings?plan_id=oahu-seminary', { headers: P })).status === 401, 'one project pass cannot see another project’s meetings');
check((await call(meetings, `/api/meetings?id=${mt.data.id}`, { method: 'PATCH', headers: P, body: { status: 'cancelled' } })).status === 403, 'a client cannot cancel a meeting');
await call(meetings, `/api/meetings?id=${mt.data.id}`, { method: 'PATCH', headers: A, body: { status: 'cancelled' } });
check((await call(meetings, '/api/meetings?plan_id=jpn-mvp', { headers: P })).data.meetings.length === 0, 'a cancelled meeting disappears');

// Project requests: someone signs in with Google, asks for a project, Ivan accepts.
const sam = await googleSignIn('sam@example.com', 'Sam Lee');
const S = { cookie: sam.cookie, origin: ORIGIN };
const ask = { template: 'church-website', org: 'Grace Fellowship', details: 'We need a new website with sermons and events for our church.' };
check((await call(requests, '/api/requests', { method: 'POST', body: ask })).status === 401, 'sending a request needs a Google sign-in');
check((await call(requests, '/api/requests', { method: 'POST', headers: { cookie: sam.cookie, origin: 'https://evil.example' }, body: ask })).status === 403, 'a request from another site is refused');
check((await call(requests, '/api/requests', { method: 'POST', headers: S, body: { ...ask, details: 'hi' } })).status === 400, 'a request needs a real description');
const sent = await call(requests, '/api/requests', { method: 'POST', headers: S, body: ask });
check(sent.status === 201, 'a signed-in person can send a request');
check((await call(requests, `/api/requests?id=${sent.data.id}`, { method: 'PATCH', headers: S, body: { action: 'accept' } })).status === 403, 'the requester cannot accept their own request');
const other = await googleSignIn('pat2@example.com', 'Pat Two');
check((await call(requests, '/api/requests', { headers: { cookie: other.cookie } })).data.requests.length === 0, 'people only see their own requests');
const adminList = (await call(requests, '/api/requests', { headers: A })).data.requests;
check(adminList.some(q => q.id === sent.data.id && q.email === 'sam@example.com'), 'Ivan sees every request with who sent it');
const accepted = await call(requests, `/api/requests?id=${sent.data.id}`, { method: 'PATCH', headers: A, body: { action: 'accept', name: 'Grace Fellowship website' } });
const np = accepted.data?.project;
check(accepted.status === 200 && np && /^KC-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(np.code), 'accepting creates a project with a long random code');
check((await call(requests, `/api/requests?id=${sent.data.id}`, { method: 'PATCH', headers: A, body: { action: 'accept' } })).status === 409, 'a request cannot be accepted twice');
const samMe = (await call(me, '/api/me', { headers: S })).data;
check(samMe.projects.some(p => p.id === np.id), 'the new project is added to the requester’s account');
const samTasks = (await call(posts, `/api/posts?plan_id=${np.id}&kind=task`, { headers: S })).data;
check(samTasks.length >= 8, 'the new project starts with the template plan');
check((await call(posts, `/api/posts?plan_id=${np.id}`, { headers: { cookie: other.cookie } })).status === 401, 'other accounts cannot open the new project');
check((await call(projects, `/api/projects?code=${np.code}`)).data?.id === np.id, 'the new project opens with its code');
check((await call(meetings, '/api/meetings', { method: 'POST', headers: A, body: { ...mtBody, plan_id: np.id } })).status === 201, 'meetings work on new projects');
// The assistant's suggestions stay private until Ivan approves them.
sqlite.prepare(`INSERT INTO portal_posts (id, plan_id, task_id, kind, author_name, body, urgency, created_at) VALUES ('sug1', ?, 'general', 'task', 'Studio assistant', '{"text":"Add an online giving page"}', 'pending', ?)`).run(np.id, new Date().toISOString());
check(!(await call(posts, `/api/posts?plan_id=${np.id}&kind=task`, { headers: S })).data.some(t => t.id === 'sug1'), 'clients cannot see unapproved assistant suggestions');
check((await call(posts, `/api/posts?plan_id=${np.id}&kind=task`, { headers: A })).data.some(t => t.id === 'sug1'), 'Ivan sees assistant suggestions');
check((await call(posts, '/api/posts', { method: 'POST', headers: S, body: { plan_id: np.id, author_name: 'x', body: 'x', kind: 'task' } })).status === 201
  && (await call(posts, '/api/posts', { method: 'POST', headers: P, body: { plan_id: 'jpn-mvp', author_name: 'Studio assistant', body: '{"text":"x"}', kind: 'task' } })).status === 403, 'nobody can post as the studio assistant');
await call(posts, '/api/posts?id=sug1', { method: 'PATCH', headers: A, body: { urgency: 'open' } });
check((await call(posts, `/api/posts?plan_id=${np.id}&kind=task`, { headers: S })).data.some(t => t.id === 'sug1'), 'once approved, the client sees it');
const job = sqlite.prepare(`SELECT status, input FROM portal_agent_jobs WHERE plan_id = ?`).get(np.id);
check(job && job.status === 'queued' && JSON.parse(job.input).details.includes('sermons'), 'accepting queues a planning job for the assistant');
const sent2 = await call(requests, '/api/requests', { method: 'POST', headers: S, body: { ...ask, org: 'Grace Youth' } });
await call(requests, `/api/requests?id=${sent2.data.id}`, { method: 'PATCH', headers: A, body: { action: 'decline', reason: 'Fully booked until spring' } });
check((await call(requests, '/api/requests', { headers: S })).data.requests.find(q => q.id === sent2.data.id)?.status === 'declined', 'a declined request shows as declined to the requester');

// Inquiries from the public website's form: no sign-in, straight into Ivan's request list.
const SITE = { origin: ORIGIN };
const inq = { name: 'Dana Lee', email: 'Dana@Example.com', org: 'Lee Bakery', kind: 'website', details: 'A small site with our menu and an order form for cakes.', timeline: 'March', budget: '3k-8k' };
check((await call(inquiry, '/api/inquiry', { method: 'POST', headers: { origin: 'https://evil.example' }, body: inq })).status === 403, 'an inquiry posted from another site is refused');
check((await call(inquiry, '/api/inquiry', { headers: SITE })).status === 405, 'inquiries cannot be read back from the website');
check((await call(inquiry, '/api/inquiry', { method: 'POST', headers: SITE, body: { ...inq, email: 'not-an-email' } })).status === 400, 'an inquiry needs a real email address');
check((await call(inquiry, '/api/inquiry', { method: 'POST', headers: SITE, body: { ...inq, details: 'hi' } })).status === 400, 'an inquiry needs a real description');
check((await call(inquiry, '/api/inquiry', { method: 'POST', headers: SITE, body: { ...inq, details: 'x'.repeat(5001) } })).status === 413, 'an overlong inquiry is refused');
const before = (await call(requests, '/api/requests', { headers: A })).data.requests.length;
check((await call(inquiry, '/api/inquiry', { method: 'POST', headers: SITE, body: { ...inq, website: 'http://spam.example' } })).status === 201
  && (await call(requests, '/api/requests', { headers: A })).data.requests.length === before, 'a bot that fills the hidden field is thanked but not saved');
check((await call(inquiry, '/api/inquiry', { method: 'POST', headers: SITE, body: inq })).status === 201, 'anyone can send an inquiry from the website');
const got = (await call(requests, '/api/requests', { headers: A })).data.requests.find(q => q.org === 'Lee Bakery');
check(got && got.status === 'new' && got.email === 'dana@example.com' && got.template === 'website', 'the inquiry shows up in Ivan\'s request list as a website request');
for (let i = 0; i < 2; i++) await call(inquiry, '/api/inquiry', { method: 'POST', headers: SITE, body: inq });
check((await call(inquiry, '/api/inquiry', { method: 'POST', headers: SITE, body: inq })).status === 429, 'one email address can have at most three inquiries waiting');
const acc = await call(requests, `/api/requests?id=${got.id}`, { method: 'PATCH', headers: A, body: { action: 'accept', name: 'Lee Bakery website' } });
check(acc.status === 200 && /^KC-/.test(acc.data.project.code), 'accepting an inquiry creates the project with a code to send them');

// Review links: website notes only.
check((await call(share, '/api/share', { method: 'POST', headers: P, body: { plan_id: 'jpn-mvp' } })).status === 403, 'clients cannot make review links');
const link = await call(share, '/api/share', { method: 'POST', headers: A, body: { plan_id: 'jpn-mvp', label: 'Staff' } });
check(link.status === 201 && /^R-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(link.data.token), 'Ivan makes a review link with a long random code');
check((await call(share, '/api/share', { method: 'POST', headers: A, body: { plan_id: 'jpn-mvp' } })).data.token === link.data.token, 'all reviewers share one link per project');
const rv = (await call(projects, `/api/projects?code=${link.data.token}`)).data;
check(rv?.id === 'jpn-mvp' && rv.role === 'reviewer', 'a review link opens the project as a reviewer');
const R = { 'X-Project-Access': rv.access, 'X-Portal-Name': 'Reviewer' };
await call(posts, '/api/posts', { method: 'POST', headers: A, body: { plan_id: 'jpn-mvp', author_name: 'Ivan', body: '{"text":"Fix header"}', kind: 'sitenote', id: 'sn1' } });
await call(posts, '/api/posts', { method: 'POST', headers: A, body: { plan_id: 'jpn-mvp', author_name: 'Ivan', body: 'On it', kind: 'message', task_id: 'sn1', id: 'snr1' } });
check((await call(posts, '/api/posts?plan_id=jpn-mvp&kind=sitenote', { headers: R })).data.some(n => n.id === 'sn1'), 'a reviewer sees the website notes');
const rmsgs = (await call(posts, '/api/posts?plan_id=jpn-mvp&kind=message', { headers: R })).data;
check(rmsgs.some(m => m.id === 'snr1') && !rmsgs.some(m => m.id === 'p1' || m.id === 'c1'), 'a reviewer sees replies to notes but not the project chat');
for (const k of ['task', 'update', 'history', 'idea', 'link']) check((await call(posts, `/api/posts?plan_id=jpn-mvp&kind=${k}`, { headers: R })).status === 401, `a reviewer cannot see ${k}s`);
check((await call(posts, '/api/posts?plan_id=jpn-mvp', { headers: R })).status === 401, 'a reviewer cannot read everything at once');
check((await call(meetings, '/api/meetings?plan_id=jpn-mvp', { headers: R })).status === 401, 'a reviewer cannot see meetings');
check((await call(posts, '/api/posts', { method: 'POST', headers: R, body: { plan_id: 'jpn-mvp', author_name: 'Reviewer', body: '{"text":"Bigger logo"}', kind: 'sitenote' } })).status === 201, 'a reviewer can add a website note');
check((await call(posts, '/api/posts', { method: 'POST', headers: R, body: { plan_id: 'jpn-mvp', author_name: 'Reviewer', body: 'thanks', kind: 'message', task_id: 'sn1' } })).status === 201, 'a reviewer can reply to a note');
check((await call(posts, '/api/posts', { method: 'POST', headers: R, body: { plan_id: 'jpn-mvp', author_name: 'Reviewer', body: 'hi', kind: 'message' } })).status === 401, 'a reviewer cannot post in the project chat');
check((await call(posts, '/api/posts', { method: 'POST', headers: R, body: { plan_id: 'jpn-mvp', author_name: 'Reviewer', body: '{"text":"x"}', kind: 'task' } })).status === 401, 'a reviewer cannot add tasks');
check((await call(posts, '/api/posts?id=p1', { method: 'DELETE', headers: { ...R, 'X-Portal-Name': 'Ivan' } })).status === 401, 'a reviewer cannot delete chat messages');
check((await call(posts, '/api/posts?plan_id=oahu-seminary&kind=sitenote', { headers: R })).status === 401, 'a review link only reaches its own project');
const rc = await call(posts, '/api/posts', { method: 'POST', headers: R, body: { plan_id: 'jpn-mvp', author_name: 'Reviewer', body: 'Looks clean overall', kind: 'message', task_id: 'review' } });
check(rc.status === 201, 'a reviewer can leave a comment on the website');
const rthread = (await call(posts, '/api/posts?plan_id=jpn-mvp&kind=message&task_id=review', { headers: R })).data;
check(rthread.some(m => m.id === rc.data.id), 'reviewers see the website comments');
check((await call(posts, '/api/posts?plan_id=jpn-mvp&kind=message&task_id=review', { headers: P })).data.some(m => m.id === rc.data.id), 'collaborators see the website comments too');
check((await call(posts, '/api/posts?plan_id=jpn-mvp&kind=message', { headers: R })).data.every(m => m.task_id), 'website comments never expose the project chat');
await call(share, `/api/share?token=${link.data.token}`, { method: 'DELETE', headers: A });
check((await call(posts, '/api/posts?plan_id=jpn-mvp&kind=sitenote', { headers: R })).status === 401, 'turning a link off stops access straight away');
check((await call(projects, `/api/projects?code=${link.data.token}`)).status === 404, 'a turned-off link no longer opens');
const fresh = await call(share, '/api/share', { method: 'POST', headers: A, body: { plan_id: 'jpn-mvp' } });
check(fresh.data.token !== link.data.token, 'after turning a link off, a new reviewer link is made');

{
// Attachments: files on edits and notes follow the project's access rules.
const fileCall = async (path, { method = 'GET', bytes, type = 'application/octet-stream', headers = {} } = {}) => {
  const res = await files.onRequest({ request: new Request(ORIGIN + path, { method, headers: { 'content-type': type, ...headers }, body: bytes }), env });
  return { status: res.status, res };
};
const as = name => ({ 'X-Project-Access': opened.access, 'X-Portal-Name': name });
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const up = await fileCall('/api/files?plan_id=jpn-mvp&name=shot.png', { method: 'POST', bytes: png, type: 'image/png', headers: as('Craig') });
const upId = up.status === 201 ? (await up.res.json()).id : null;
check(!!upId, 'a collaborator can attach a photo');
check((await fileCall('/api/files?plan_id=jpn-mvp&name=x.png', { method: 'POST', bytes: png, type: 'image/png' })).status === 401, 'attaching without a pass is refused');
check((await fileCall(`/api/files?id=${upId}`)).status === 401, 'opening a file without a pass is refused');
const got = await fileCall(`/api/files?id=${upId}`, { headers: P });
check(got.status === 200 && Buffer.from(await got.res.arrayBuffer()).equals(Buffer.from(png)) && got.res.headers.get('content-type') === 'image/png', 'with the pass, the photo comes back exactly');
check((await fileCall('/api/files?plan_id=jpn-mvp&name=page.html', { method: 'POST', bytes: new TextEncoder().encode('<script>alert(1)</script>'), type: 'text/html', headers: P })).status === 415, 'web pages and scripts cannot be attached');
check((await fileCall('/api/files?plan_id=jpn-mvp&name=big.pdf', { method: 'POST', bytes: new Uint8Array(10 * 1024 * 1024 + 1), type: 'application/pdf', headers: P })).status === 413, 'files over 10 MB are refused');
const bigBytes = Uint8Array.from({ length: 2600000 }, (_, i) => (i * 31) % 251);
const bigUp = await fileCall('/api/files?plan_id=jpn-mvp&name=plan.pdf', { method: 'POST', bytes: bigBytes, type: 'application/pdf', headers: as('Craig') });
const bigId = (await bigUp.res.json()).id;
const bigGot = await fileCall(`/api/files?id=${bigId}`, { headers: P });
check(Buffer.from(await bigGot.res.arrayBuffer()).equals(Buffer.from(bigBytes)), 'a file larger than one database row comes back intact');
const docUp = await fileCall('/api/files?plan_id=jpn-mvp&name=notes.docx', { method: 'POST', bytes: new Uint8Array([80, 75, 3, 4]), type: '', headers: as('Craig') });
const docId = (await docUp.res.json()).id;
const docGot = await fileCall(`/api/files?id=${docId}`, { headers: P });
check(docGot.res.headers.get('content-type') === 'application/octet-stream' && /^attachment/.test(docGot.res.headers.get('content-disposition')) && docGot.res.headers.get('x-content-type-options') === 'nosniff', 'documents always download, never open as a page');
const ivanFile = await fileCall('/api/files?plan_id=jpn-mvp&name=ivan.png', { method: 'POST', bytes: png, type: 'image/png', headers: A });
const ivanId = (await ivanFile.res.json()).id;
check((await fileCall(`/api/files?id=${ivanId}`, { method: 'DELETE', headers: as('Ivan') })).status === 403, 'nobody can delete Ivan’s files by typing his name');
check((await fileCall(`/api/files?id=${docId}`, { method: 'DELETE', headers: as('Pat') })).status === 403, 'people cannot delete someone else’s file');
check((await fileCall(`/api/files?id=${docId}`, { method: 'DELETE', headers: as('Craig') })).status === 200, 'people can delete their own file');
const noteWithFiles = await call(posts, '/api/posts', { method: 'POST', headers: as('Craig'), body: { plan_id: 'jpn-mvp', author_name: 'Craig', kind: 'sitenote', body: JSON.stringify({ text: 'See photo', attachments: [{ id: upId, name: 'shot.png', type: 'image/png', size: png.length }, { id: ivanId }] }) } });
const edited = await call(posts, `/api/posts?id=${noteWithFiles.data.id}`, { method: 'PATCH', headers: as('Craig'), body: { body: JSON.stringify({ text: 'See photo (updated)', attachments: [{ id: upId }, { id: ivanId }], edited_at: new Date().toISOString() }) } });
check(edited.status === 200, 'people can edit their own note');
check((await call(posts, `/api/posts?id=${noteWithFiles.data.id}`, { method: 'PATCH', headers: as('Pat'), body: { body: '{"text":"hijacked"}' } })).status === 403, 'people cannot edit someone else’s note');
await call(posts, `/api/posts?id=${noteWithFiles.data.id}`, { method: 'DELETE', headers: as('Craig') });
check((await fileCall(`/api/files?id=${upId}`, { headers: P })).status === 404 && (await fileCall(`/api/files?id=${ivanId}`, { headers: P })).status === 404, 'deleting a note deletes its attachments');
check((await fileCall(`/api/files?id=${bigId}`, { headers: P })).status === 200, 'other files stay when a note is deleted');
const otherUp = await fileCall('/api/files?plan_id=other-client&name=x.png', { method: 'POST', bytes: png, type: 'image/png', headers: P });
check(otherUp.status === 401, 'a pass for one project cannot attach files to another');

}
for (const p of passes) console.log(`  ok    ${p}`);
for (const f of failures) console.log(`  FAIL  ${f}`);
console.log(`\nSecurity: ${passes.length} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
