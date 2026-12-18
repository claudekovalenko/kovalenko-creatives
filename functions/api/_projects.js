// Client projects. The ones below are fixed; projects created by accepting a request in the portal
// live in the portal_projects table and are merged in by allProjects().
export const PROJECTS = {
  'jpn-mvp': {
    id: 'jpn-mvp',
    name: 'Jesus People Network MVP',
    client: 'Craig',
    code: 'JPN2026',
  },
  'oahu-seminary': { id: 'oahu-seminary', name: 'Oahu Theological Seminary website', client: 'Oahu Theological Seminary', code: 'OAHU2026' },
  'nn-website': { id: 'nn-website', name: 'Neighbors & Nations website', client: 'Neighbors & Nations', code: 'NN2026' },
  'nn-reading': { id: 'nn-reading', name: 'Neighbors & Nations reading plan', client: 'Neighbors & Nations', code: 'NNREAD2026' },
  'redeemer-kona': { id: 'redeemer-kona', name: 'Redeemer Church website', client: 'Redeemer Church, Kailua-Kona', code: 'REDEEMER2026' },
  'npl-socal': { id: 'npl-socal', name: 'No Place Left SoCal website', client: 'No Place Left SoCal', code: 'NPL-GQZ4-86TG' },
  'petrol-club': { id: 'petrol-club', name: 'The Petrol Club website', client: 'The Petrol Club', code: 'PETROL-97S6-JE5Z' },
  // The studio's own site and portal. The release checker records each release here and asks Ivan
  // its questions here. The code is not given to anyone.
  'kc-site': { id: 'kc-site', name: 'Kovalenko Creatives site and portal', client: 'Kovalenko Creatives', code: 'KC-K92R-5FG3' },
};

export const projectByCode = code => Object.values(PROJECTS).find(p => p.code === String(code || '').trim().toUpperCase()) || null;

let ready = null;
export function ensureProjectTable(DB) {
  if (!ready) ready = DB.prepare(`CREATE TABLE IF NOT EXISTS portal_projects (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, client TEXT NOT NULL, code TEXT NOT NULL UNIQUE,
      template TEXT, request_id TEXT, created_at TEXT NOT NULL)`).run()
    .catch(e => { ready = null; throw e; });
  return ready;
}

// Every project: the fixed ones plus the ones created from requests.
export async function allProjects(env) {
  const out = { ...PROJECTS };
  if (!env.DB) return out;
  await ensureProjectTable(env.DB);
  const rows = (await env.DB.prepare('SELECT id, name, client, code, template FROM portal_projects ORDER BY created_at').all()).results;
  for (const r of rows) if (!out[r.id]) out[r.id] = { ...r };
  return out;
}

export async function getProject(env, id) {
  if (!id) return null;
  return PROJECTS[id] || (await allProjects(env))[id] || null;
}

export async function findProjectByCode(env, code) {
  const want = String(code || '').trim().toUpperCase();
  if (!want) return null;
  return Object.values(await allProjects(env)).find(p => p.code === want) || null;
}

// Long random codes for new projects (no look-alike letters), e.g. KC-7QH4-MX2P.
export function newProjectCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint8Array(8));
  const s = [...r].map(b => A[b % A.length]).join('');
  return `KC-${s.slice(0, 4)}-${s.slice(4)}`;
}
