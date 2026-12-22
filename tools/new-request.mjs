// Create a request in the portal from Claude Code or a terminal (see README, "Project requests").
//   node tools/new-request.mjs projects
//   node tools/new-request.mjs change --project npl-socal --details "Add the training on January 23"
//   node tools/new-request.mjs new --org "Grace Fellowship" --kind church-website --details "…"
//        [--name "Client name"] [--email client@example.com] [--timeline "…"] [--budget 3k-8k]
// --details - reads the details from standard input.
// The key comes from STUDIO_KEY, or in a cloud session from the environment's network secret for the
// portal's host, which replaces the placeholder below.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const API = `${process.env.PORTAL_URL || 'https://kovalenko-creatives.pages.dev'}/api/requests`;
const KINDS = ['website', 'church-website', 'ministry-platform', 'app-or-integration', 'other'];
const stop = msg => { console.error(msg); process.exit(1); };

const o = Object.fromEntries(['project', 'details', 'org', 'kind', 'name', 'email', 'timeline', 'budget'].map(k => [k, { type: 'string' }]));
let args;
try { args = parseArgs({ options: o, allowPositionals: true }); } catch (e) { stop(e.message); }
const { values: v, positionals: [what] } = args;
if (v.details === '-') v.details = readFileSync(0, 'utf8').trim();

let body;
if (what === 'change') {
  if (!v.project || !v.details) stop('A change needs --project and --details. Run "projects" to see the ids.');
  body = { plan_id: v.project, details: v.details };
} else if (what === 'new') {
  if (!v.org || !v.details) stop('A new project needs --org and --details.');
  if (v.kind && !KINDS.includes(v.kind)) stop(`--kind is one of: ${KINDS.join(', ')}`);
  body = { template: v.kind || 'other', org: v.org, details: v.details, name: v.name, email: v.email, timeline: v.timeline, budget: v.budget };
} else if (what !== 'projects') stop('Use: projects, change or new. See the top of tools/new-request.mjs.');

let res;
try {
  res = await fetch(API, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${process.env.STUDIO_KEY || 'set-by-network-secret'}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
} catch (e) { stop(`Could not reach the portal: ${e.cause?.message || e.message}`); }
const data = await res.json().catch(() => ({}));
if (res.status === 401) stop('The portal did not accept the studio key. See "From Claude Code" in README.md for the one-time setup.');
if (!res.ok) stop(data.error || `The portal answered ${res.status}.`);
if (!body) for (const p of data.projects) console.log(`${p.id}\t${p.name}`);
else console.log(data.project ? `Added to ${data.project.name}, waiting for approval in the portal (${data.id}).` : `New project request created, waiting in the portal (${data.id}).`);
