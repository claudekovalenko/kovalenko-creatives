const enc = new TextEncoder();
const DAYS = 30;

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function sameString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function makeAdminToken(env) {
  const exp = Date.now() + DAYS * 86400000;
  return `${exp}.${await hmac(env.ADMIN_PASSWORD, 'admin.' + exp)}`;
}

export async function makeNotesToken(env) {
  const exp = Date.now() + 7 * 86400000;
  return `${exp}.${await hmac(env.ADMIN_PASSWORD, 'notes.' + exp)}`;
}

export async function isNotesRequest(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return sameString(await hmac(env.ADMIN_PASSWORD, 'notes.' + exp), sig);
}

export async function isAdminRequest(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return sameString(await hmac(env.ADMIN_PASSWORD, 'admin.' + exp), sig);
}

// The studio key lets Claude Code create requests (functions/api/requests.js). It is not an admin sign-in:
// no other endpoint accepts it. Off until STUDIO_KEY is set in Cloudflare, and short keys are ignored.
export function isStudioRequest(request, env) {
  const key = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  return typeof env.STUDIO_KEY === 'string' && env.STUDIO_KEY.length >= 32 && sameString(key, env.STUDIO_KEY);
}

// Project access passes. Opening a project with its code gives the browser a signed pass for that one
// project; every read and change of its posts must carry it (header X-Project-Access). Without a pass,
// or with a pass for a different project, nothing is returned. Passes last 90 days.
const PROJECT_DAYS = 90;
const projectSecret = env => env.PORTAL_SECRET || env.ADMIN_PASSWORD;

export async function makeProjectPass(env, planId) {
  const secret = projectSecret(env);
  if (!secret) return null;
  const exp = Date.now() + PROJECT_DAYS * 86400000;
  return `${exp}.${planId}.${await hmac(secret, 'project.' + planId + '.' + exp)}`;
}

// The project id this request's pass allows, or null.
export async function projectFromRequest(request, env) {
  const secret = projectSecret(env);
  if (!secret) return null;
  const pass = request.headers.get('x-project-access') || '';
  const parts = pass.split('.');
  if (parts.length !== 3) return null;
  const [exp, planId, sig] = parts;
  if (!exp || !planId || !sig || Number(exp) < Date.now()) return null;
  return sameString(await hmac(secret, 'project.' + planId + '.' + exp), sig) ? planId : null;
}

// Review links: a lower level of access for people who only review the website. Opening a review link
// (code R-XXXX-XXXX-XXXX) gives a review pass that only allows the project's website notes and their
// replies, never the plan, progress, chat, updates, history or meetings. Turning a link off in the portal
// stops its passes at once, because every request checks the link is still active.
export async function makeReviewPass(env, planId, token) {
  const secret = projectSecret(env);
  if (!secret) return null;
  const exp = Date.now() + PROJECT_DAYS * 86400000;
  return `${exp}.${planId}.${token}.${await hmac(secret, 'review.' + planId + '.' + token + '.' + exp)}`;
}

// The project id this request's review pass allows (if its link is still active), or null.
export async function reviewFromRequest(request, env) {
  const secret = projectSecret(env);
  if (!secret || !env.DB) return null;
  const parts = (request.headers.get('x-project-access') || '').split('.');
  if (parts.length !== 4) return null;
  const [exp, planId, token, sig] = parts;
  if (!exp || !planId || !token || !sig || Number(exp) < Date.now()) return null;
  if (!sameString(await hmac(secret, 'review.' + planId + '.' + token + '.' + exp), sig)) return null;
  const row = await env.DB.prepare('SELECT plan_id FROM portal_share_links WHERE token = ? AND revoked_at IS NULL').bind(token).first().catch(() => null);
  return row && row.plan_id === planId ? planId : null;
}
