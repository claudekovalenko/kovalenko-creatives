// Stress test for the client portal API: many people at once against the real Cloudflare functions and an
// in-memory database. Checks that heavy, simultaneous use never leaks access, loses posts, or breaks limits.
// Run with `node tools/stress-test.mjs` (part of `npm test`). Never point this at the live site.
import { DatabaseSync } from 'node:sqlite';
import * as posts from '../functions/api/posts.js';
import * as projects from '../functions/api/projects.js';
import * as login from '../functions/api/admin-login.js';
import * as me from '../functions/api/me.js';
import * as googleStart from '../functions/api/auth/google.js';
import * as googleBack from '../functions/api/auth/callback.js';
import * as share from '../functions/api/share.js';
import * as inquiry from '../functions/api/inquiry.js';
import * as requests from '../functions/api/requests.js';

process.removeAllListeners('warning');
const sqlite = new DatabaseSync(':memory:');
class Stmt {
  constructor(sql, p = []) { this.sql = sql; this.p = p; }
  bind(...p) { return new Stmt(this.sql, p.map(v => (v === undefined ? null : v))); }
  async first() { const r = sqlite.prepare(this.sql).get(...this.p); return r ? { ...r } : null; }
  async all() { return { results: sqlite.prepare(this.sql).all(...this.p).map(r => ({ ...r })) }; }
  async run() { sqlite.prepare(this.sql).run(...this.p); return { success: true }; }
}
const env = {
  DB: { prepare: sql => new Stmt(sql) }, ADMIN_PASSWORD: 'test-admin-password-long-enough',
  GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'secret', OWNER_EMAILS: 'owner@example.com',
};
const ORIGIN = 'https://portal.test';
const raw = (mod, path, { method = 'GET', body, headers = {} } = {}) => {
  const request = new Request(ORIGIN + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const fn = mod.onRequest || (method === 'POST' ? mod.onRequestPost : mod.onRequestGet);
  return fn({ request, env });
};
const call = async (mod, path, opts) => {
  const res = await raw(mod, path, opts);
  let data = null;
  try { data = await res.json(); } catch { /* not json */ }
  return { status: res.status, data };
};
const cookieFrom = res => res.headers.getSetCookie().map(c => c.split(';')[0]).filter(c => !c.endsWith('=')).join('; ');
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
// One stand-in for Google's token endpoint, keyed by the code each sign-in sends.
const who = new Map();
globalThis.fetch = async (_url, init) => {
  const email = who.get(new URLSearchParams(String(init?.body || '')).get('code'));
  return new Response(JSON.stringify({ id_token: `${b64({ alg: 'RS256' })}.${b64({ aud: env.GOOGLE_CLIENT_ID, iss: 'https://accounts.google.com', exp: Math.floor(Date.now() / 1000) + 600, email, email_verified: true, name: email.split('@')[0], sub: 'sub-' + email })}.sig` }), { status: 200 });
};
async function signIn(email) {
  const start = await raw(googleStart, '/api/auth/google');
  const loc = new URL(start.headers.get('location'));
  const code = 'c-' + email;
  who.set(code, email);
  const back = await raw(googleBack, `/api/auth/callback?code=${code}&state=${loc.searchParams.get('state')}`, { headers: { cookie: cookieFrom(start) } });
  return { cookie: cookieFrom(back), origin: ORIGIN };
}

const failures = [];
const passes = [];
const check = (ok, label) => (ok ? passes : failures).push(label);
const t0 = Date.now();

const admin = (await call(login, '/api/admin-login', { method: 'POST', body: { password: env.ADMIN_PASSWORD } })).data.token;
const A = { Authorization: `Bearer ${admin}` };
const P = { 'X-Project-Access': (await call(projects, '/api/projects?code=JPN2026')).data.access, 'X-Portal-Name': 'Craig' };

// 1. 60 people sign in with Google at the same time; each gets their own working session.
const N = 60;
const people = await Promise.all(Array.from({ length: N }, (_, i) => signIn(`person${i}@example.com`)));
check(people.every(p => p.cookie.startsWith('__Host-kc_member=')) && new Set(people.map(p => p.cookie)).size === N, `${N} simultaneous sign-ins each get their own session`);

// 2. Half add the project code, half add the reviewer code, all at once.
const link = (await call(share, '/api/share', { method: 'POST', headers: A, body: { plan_id: 'jpn-mvp' } })).data.token;
const adds = await Promise.all(people.map((p, i) => call(me, '/api/me', { method: 'POST', headers: p, body: { code: i % 2 ? link : 'JPN2026' } })));
check(adds.every(r => r.status === 201), 'simultaneous code adds all succeed');
check(adds.every((r, i) => (i % 2 ? r.data.project.role === 'reviewer' : !r.data.project.role)), 'each person gets exactly the access their code gives');

// 3. Everyone tries to read tasks at once: only collaborators get in, never reviewers.
const reads = await Promise.all(people.map(p => call(posts, '/api/posts?plan_id=jpn-mvp&kind=task', { headers: p })));
check(reads.every((r, i) => r.status === (i % 2 ? 401 : 200)), 'under load, reviewers never get task access and collaborators always do');

// 4. A burst of 300 posts from collaborators and the client at once: none lost, none duplicated.
const burst = await Promise.all(Array.from({ length: 300 }, (_, i) => {
  const h = i % 3 === 0 ? P : people[(i % (N / 2)) * 2];
  return call(posts, '/api/posts', { method: 'POST', headers: h, body: { plan_id: 'jpn-mvp', author_name: 'Craig', body: `burst ${i}`, kind: 'message' } });
}));
check(burst.every(r => r.status === 201), '300 simultaneous messages are all accepted');
const saved = sqlite.prepare("SELECT COUNT(*) n, COUNT(DISTINCT body) d FROM portal_posts WHERE plan_id = 'jpn-mvp' AND body LIKE 'burst %'").get();
check(saved.n === 300 && saved.d === 300, 'every message is saved exactly once');

// 5. While the burst settles, strangers and forged passes hammer the API: all refused.
const stranger = await signIn('stranger@example.com');
const attacks = await Promise.all([
  ...Array.from({ length: 50 }, () => call(posts, '/api/posts?plan_id=jpn-mvp', { headers: stranger })),
  ...Array.from({ length: 50 }, (_, i) => call(posts, '/api/posts?plan_id=jpn-mvp', { headers: { 'X-Project-Access': `${Date.now() + 9e6}.jpn-mvp.forged${i}` } })),
  ...Array.from({ length: 50 }, () => call(projects, '/api/projects?all=1', { headers: people[0] })),
]);
check(attacks.every(r => r.status === 401), '150 simultaneous unauthorised requests are all refused');

// 6. A flood of wrong codes: all refused, none adds a project.
const guesses = await Promise.all(Array.from({ length: 40 }, (_, i) => call(me, '/api/me', { method: 'POST', headers: stranger, body: { code: i % 2 ? `R-AAAA-BBBB-${String(i).padStart(4, '0')}` : `KC-GUESS-${i}` } })));
check(guesses.every(r => r.status === 404), '40 simultaneous code guesses are all refused');
check(!(await call(me, '/api/me', { headers: stranger })).data.projects.length, 'guessing never adds a project');

// 7. The link is turned off in the middle of reviewer traffic: afterwards, no reviewer gets in.
const RP = adds.filter((_, i) => i % 2).map(r => ({ 'X-Project-Access': r.data.project.access, 'X-Portal-Name': 'R' }));
const during = Promise.all(RP.map(h => call(posts, '/api/posts?plan_id=jpn-mvp&kind=sitenote', { headers: h })));
await call(share, `/api/share?token=${link}`, { method: 'DELETE', headers: A });
await during;
const after = await Promise.all(RP.map(h => call(posts, '/api/posts?plan_id=jpn-mvp&kind=sitenote', { headers: h })));
check(after.every(r => r.status === 401), 'once the link is off, every reviewer pass stops working');
const ppl = (await call(projects, '/api/projects?all=1', { headers: A })).data.projects.find(p => p.id === 'jpn-mvp').people;
check(ppl.length === N / 2 && ppl.every(u => u.role === 'collaborator'), 'All projects lists every collaborator and no turned-off reviewers');

// 8. An inquiry flood: the hourly ceiling holds even when requests arrive together.
const flood = await Promise.all(Array.from({ length: 50 }, (_, i) => call(inquiry, '/api/inquiry', { method: 'POST', headers: { origin: ORIGIN }, body: { name: 'Bot', email: `f${i}@example.com`, kind: 'website', details: 'A small website for our bakery with a menu and order form.' } })));
const kept = sqlite.prepare('SELECT COUNT(*) n FROM portal_requests').get().n;
check(flood.filter(r => r.status === 201).length === 30 && kept === 30, `the inquiry ceiling holds under a flood (${kept} kept of 50)`);

// 9. One account sends 20 project requests at once: only three may be waiting.
const asks = await Promise.all(Array.from({ length: 20 }, () => call(requests, '/api/requests', { method: 'POST', headers: people[0], body: { org: 'Grace Church', template: 'church-website', details: 'A church website with sermons, events and online giving.' } })));
check(asks.filter(r => r.status === 201).length === 3, 'the three-waiting-requests limit holds when requests arrive together');

const secs = (Date.now() - t0) / 1000;
check(secs < 60, `the whole stress run finishes in reasonable time (${secs.toFixed(1)}s)`);

for (const p of passes) console.log(`  ok    ${p}`);
for (const f of failures) console.log(`  FAIL  ${f}`);
console.log(`\nStress: ${passes.length} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
