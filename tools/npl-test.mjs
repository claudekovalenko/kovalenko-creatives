// Tests for the No Place Left SoCal API (functions/api/npl): run the real function against an
// in-memory SQLite and check that it saves what it should, refuses bad input, and never gives
// back names, stories or tokens. Run with `node tools/npl-test.mjs` (part of `npm test`).
import { DatabaseSync } from 'node:sqlite';
import * as api from '../functions/api/npl/[[path]].js';

process.removeAllListeners('warning');
const sqlite = new DatabaseSync(':memory:');
class Stmt {
  constructor(sql, p = []) { this.sql = sql; this.p = p; }
  bind(...p) { return new Stmt(this.sql, p); }
  async first() { const r = sqlite.prepare(this.sql).get(...this.p); return r ? { ...r } : null; }
  async all() { return { results: sqlite.prepare(this.sql).all(...this.p).map(r => ({ ...r })) }; }
  async run() { sqlite.prepare(this.sql).run(...this.p); return { success: true }; }
}
const env = { NPL_DB: { prepare: sql => new Stmt(sql) } };
const call = async (path, body) => {
  const request = new Request('https://x.test/api/npl/' + path, {
    method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  const res = await api.onRequest({ request, env, params: { path: path.split('?')[0].split('/') } });
  return { status: res.status, cors: res.headers.get('access-control-allow-origin'), data: await res.json().catch(() => null) };
};
const fails = [];
const check = (ok, label) => { if (!ok) fails.push(label); };
const EV = 'la-metro-gospel-push-2027';

const r1 = { id: 'rep00001', event_id: EV, day: '2027-01-09', reporter: 'Sam', area: 'Pasadena', conversations: 12, gospel_shared: 5, responded: 1, story: 'secret story' };
check((await call('reports', r1)).status === 201, 'a report saves');
check((await call('reports', r1)).status === 201, 'sending the same report twice is fine');
await call('reports', { ...r1, id: 'rep00002', conversations: 3, gospel_shared: 0, responded: 0, baptized: 2 });
const t = await call(`totals?event=${EV}`);
check(t.status === 200 && t.cors === '*', 'totals are public, with CORS');
check(t.data.length === 1 && t.data[0].conversations === 15 && t.data[0].baptized === 2 && t.data[0].reports === 2, 'totals add up, duplicates count once');
await call('reports', { ...r1, id: 'rep00010', conversations: 0, gospel_shared: 0, responded: 0, red: 4, yellow: 2, green: 1, prayers: 6 });
await call('reports', { ...r1, id: 'rep00011', conversations: 0, gospel_shared: 0, responded: 0, red: 1, green: 2 });
const tl = await call(`totals?event=${EV}`);
check(tl.data[0].red === 5 && tl.data[0].yellow === 2 && tl.data[0].green === 3 && tl.data[0].prayers === 6 && tl.data[0].reports === 4, 'red, yellow and green lights and prayers add up');
check((await call('reports', { ...r1, id: 'rep00012', green: -2 })).status === 400, 'negative lights are refused');
const f1 = { id: 'fu000001', event_id: EV, day: '2027-01-09', name: 'Maria', phone: '(714) 555-0199', found_by: 'Sam' };
check((await call('followups', f1)).status === 201, 'a follow-up saves');
check((await call('followups', f1)).status === 201, 'sending the same follow-up twice is fine');
await call('followups', { ...f1, id: 'fu000002', day: '2027-01-10' });
check((await call('followups', { ...f1, id: 'fu000003', phone: '' })).status === 400, 'a follow-up needs a phone number');
const tf = await call(`totals?event=${EV}`);
check(tf.data.find(r => r.day === '2027-01-09')?.followups === 1 && tf.data.find(r => r.day === '2027-01-10')?.followups === 1, 'follow-ups are counted per day, duplicates once');
check(tf.data.find(r => r.day === '2027-01-10')?.reports === 0, 'a day with only follow-ups still shows');
check(!JSON.stringify(tf.data).includes('Maria') && !JSON.stringify(tf.data).includes('555'), 'totals never include follow-up names or numbers');
check((await call('followups')).status === 404, 'follow-ups cannot be read back');
check(!JSON.stringify(t.data).includes('Sam') && !JSON.stringify(t.data).includes('secret'), 'totals never include names or stories');
check((await call('reports', { ...r1, id: 'rep00003', conversations: -1 })).status === 400, 'negative counts are refused');
check((await call('reports', { ...r1, id: 'rep00004', conversations: 1e9 })).status === 400, 'huge counts are refused');
check((await call('reports', { ...r1, id: 'rep00005', reporter: '' })).status === 400, 'a report needs a name');
check((await call('reports', { ...r1, id: "x'; DROP TABLE npl_reports;--" })).status === 400, 'odd ids are refused');
check((await call('totals?event=Bad Event')).status === 400, 'bad event ids are refused');

const EV2 = 'team-map-test';
const tr = { ...r1, event_id: EV2, conversations: 0, gospel_shared: 3, responded: 0, red: 1, yellow: 2, green: 0, prayers: 4 };
await call('reports', { ...tr, id: 'rep00020', area: 'Ben · Parks' });
await call('reports', { ...tr, id: 'rep00021', area: 'Ben · Lakewood Mall' });
await call('reports', { ...tr, id: 'rep00022', area: '' });
await call('reports', { ...tr, id: 'rep00023', area: 'Call Maria 555-0199' });
await call('followups', { ...f1, id: 'fu000020', event_id: EV2, team: 'Ben · Lakewood Mall' });
await call('followups', { ...f1, id: 'fu000021', event_id: EV2, team: 'Elise · East of Knott Ave' });
const tm = await call(`teams?event=${EV2}`);
const ben = tm.data.find(r => r.lead === 'Ben');
check(tm.status === 200 && tm.cors === '*', 'team totals are public, with CORS');
check(ben?.gospel_shared === 6 && ben.prayers === 8 && ben.yellow === 4 && ben.reports === 2 && ben.followups === 1, 'a team that moves keeps one total');
check(tm.data.find(r => r.lead === '')?.reports === 2, 'reports with no team are grouped together');
check(tm.data.find(r => r.lead === 'Elise')?.followups === 1, 'a team with only a follow-up still shows');
check(!/Maria|555|Sam|secret/.test(JSON.stringify(tm.data)), 'team totals never include names, numbers, stories or other typed text');
check((await call('teams?event=Bad Event')).status === 400, 'team totals refuse bad event ids');

const s1 = { id: 'spot0001', event_id: EV, day: '2027-01-09', region: 'Pasadena', place: 'Old Town', lat: 34.14567, lon: -118.15 };
check((await call('spots', s1)).status === 201, 'a place saves');
check((await call('spots', { ...s1, id: 'spot0002', lat: 40.7, lon: -74 })).status === 400, 'places outside SoCal are refused');
const sp = await call(`spots?events=${EV},npl-field`);
check(sp.data.length === 1 && sp.data[0].lat === 34.146 && sp.data[0].place === 'Old Town', 'places come back, rounded to ~100 m');

const p1 = { id: 'pray0001', token: 'tok-abcdefghijklmnop', event_id: EV, day: '2027-01-09', hour: 6, name: 'Ana' };
check((await call('prayer', p1)).status === 201, 'a prayer hour saves');
await call('prayer', { ...p1, id: 'pray0002', token: 'tok-zzzzzzzzzzzzzzzz', name: 'Ben' });
let c = await call(`prayer?event=${EV}`);
check(c.data.length === 1 && c.data[0].people === 2 && c.data[0].hour === 6, 'prayer counts per hour');
check(!JSON.stringify(c.data).includes('Ana') && !JSON.stringify(c.data).includes('tok-'), 'prayer counts never include names or tokens');
check((await call('prayer', { ...p1, id: 'pray0003', hour: 24 })).status === 400, 'hour 24 is refused');
check((await call('prayer', { ...p1, id: 'pray0004', token: 'short' })).status === 400, 'short tokens are refused');
await call('prayer/cancel', { id: 'pray0001', token: 'wrong-token-xxxxxxxx' });
c = await call(`prayer?event=${EV}`);
check(c.data[0].people === 2, 'cancelling with the wrong token does nothing');
await call('prayer/cancel', { id: 'pray0001', token: p1.token });
c = await call(`prayer?event=${EV}`);
check(c.data[0].people === 1, 'cancelling with the right token removes the hour');
check(sqlite.prepare('SELECT token_hash FROM npl_prayer').get().token_hash.length === 64, 'only a hash of the token is stored');
check((await call('nope')).status === 404, 'unknown routes are 404');

if (fails.length) { console.error('NPL API test failed:\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('NPL API test passed.');
