// API for the No Place Left SoCal app (claudekovalenko.github.io/nplsocal), which is a static
// site on GitHub Pages and calls this from the browser. Anyone can add a report, a place or a
// prayer hour; reads return only totals, places and counts, never names or stories.
//
//   GET  /api/npl/totals?event=ID          sums per day, with the number of follow-ups
//   GET  /api/npl/teams?event=ID           sums per day and team, for the results map
//   POST /api/npl/reports                  { id, event_id, day, reporter, team, area, counts…, red, yellow, green, prayers, story, prayer }
//   POST /api/npl/followups                { id, event_id, day, name, phone, found_by, team }  (never read back)
//   GET  /api/npl/spots?events=A,B         places teams went
//   POST /api/npl/spots                    { id, event_id, day, region, place, lat, lon }
//   GET  /api/npl/prayer?event=ID          people per hour
//   POST /api/npl/prayer                   { id, token, event_id, day, hour, name }
//   POST /api/npl/prayer/cancel            { id, token }
import { NPL_SCHEMA, NPL_MIGRATIONS } from './_schema.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...CORS, ...extra } });
const bad = msg => json({ error: msg }, 400);

const ID = /^[A-Za-z0-9_-]{4,64}$/;
const EVENT = /^[a-z0-9][a-z0-9-]{0,99}$/;
const DAY = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const text = (v, max) => (typeof v === 'string' ? v.trim() : '').slice(0, max);
const count = v => (Number.isInteger(v) && v >= 0 && v <= 100000 ? v : null);
// red / yellow / green are the lights a team found: not interested, open, wants to meet again.
// prayers is how many people a team prayed with.
const COUNTS = ['conversations', 'gospel_shared', 'responded', 'baptized', 'groups_started', 'red', 'yellow', 'green', 'prayers'];

async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

let ready = null;
const ensure = DB => (ready ??= (async () => {
  for (const s of NPL_SCHEMA) await DB.prepare(s).run();
  for (const s of NPL_MIGRATIONS) await DB.prepare(s).run().catch(() => {});
})().catch(e => { ready = null; throw e; }));

export async function onRequest({ request, env, params }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const DB = env.NPL_DB;
  if (!DB) return json({ error: 'The NPL database is not connected.' }, 503);
  await ensure(DB);

  const route = [].concat(params?.path ?? []).join('/') || new URL(request.url).pathname.replace(/^\/api\/npl\/?/, '');
  const url = new URL(request.url);

  if (request.method === 'GET') {
    const cache = { 'Cache-Control': 'public, max-age=15' };
    if (route === 'totals') {
      const ev = url.searchParams.get('event') || '';
      if (!EVENT.test(ev)) return bad('event');
      const rows = (await DB.prepare(
        `SELECT day, SUM(conversations) conversations, SUM(gospel_shared) gospel_shared, SUM(responded) responded,
                SUM(baptized) baptized, SUM(groups_started) groups_started,
                SUM(red) red, SUM(yellow) yellow, SUM(green) green, SUM(prayers) prayers, COUNT(*) reports
         FROM npl_reports WHERE event_id = ? GROUP BY day ORDER BY day`
      ).bind(ev).all()).results;
      // Follow-ups are counted per day; who they are never leaves the database.
      const fu = (await DB.prepare(
        `SELECT day, COUNT(*) n FROM npl_followups WHERE event_id = ? GROUP BY day`
      ).bind(ev).all()).results;
      const byDay = new Map(rows.map(r => [r.day, { ...r, followups: 0 }]));
      for (const f of fu) {
        const r = byDay.get(f.day) ?? { day: f.day, ...Object.fromEntries(COUNTS.map(k => [k, 0])), reports: 0, followups: 0 };
        r.followups = f.n;
        byDay.set(f.day, r);
      }
      return json([...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)), 200, cache);
    }
    if (route === 'teams') {
      const ev = url.searchParams.get('event') || '';
      if (!EVENT.test(ev)) return bad('event');
      // The form saves a team as "Lead · Place". Only the lead is used, so a team that moves keeps its
      // numbers, and anything else someone typed there comes back as no team instead of being repeated.
      const lead = col => `CASE WHEN instr(${col}, ' · ') > 0 THEN substr(${col}, 1, instr(${col}, ' · ') - 1) ELSE '' END`;
      const shown = COUNTS.filter(k => ['gospel_shared', 'red', 'yellow', 'green', 'prayers'].includes(k));
      const rows = (await DB.prepare(
        `SELECT day, ${lead('area')} AS lead, ${shown.map(k => `SUM(${k}) ${k}`).join(', ')}, COUNT(*) reports
         FROM npl_reports WHERE event_id = ? GROUP BY 1, 2`
      ).bind(ev).all()).results;
      const fu = (await DB.prepare(
        `SELECT day, ${lead('team')} AS lead, COUNT(*) n FROM npl_followups WHERE event_id = ? GROUP BY 1, 2`
      ).bind(ev).all()).results;
      const key = r => `${r.day}|${r.lead}`;
      const all = new Map(rows.map(r => [key(r), { ...r, followups: 0 }]));
      for (const f of fu) {
        const r = all.get(key(f)) ?? { day: f.day, lead: f.lead, ...Object.fromEntries(shown.map(k => [k, 0])), reports: 0, followups: 0 };
        r.followups = f.n;
        all.set(key(f), r);
      }
      return json([...all.values()].sort((a, b) => key(a).localeCompare(key(b))), 200, cache);
    }
    if (route === 'spots') {
      const evs = (url.searchParams.get('events') || '').split(',').filter(e => EVENT.test(e)).slice(0, 10);
      if (!evs.length) return bad('events');
      const rows = (await DB.prepare(
        `SELECT id, event_id, day, region, place, lat, lon, created_at FROM npl_spots
         WHERE event_id IN (${evs.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 2000`
      ).bind(...evs).all()).results;
      return json(rows, 200, cache);
    }
    if (route === 'prayer') {
      const ev = url.searchParams.get('event') || '';
      if (!EVENT.test(ev)) return bad('event');
      const rows = (await DB.prepare(
        `SELECT day, hour, COUNT(*) people FROM npl_prayer WHERE event_id = ? GROUP BY day, hour`
      ).bind(ev).all()).results;
      return json(rows, 200, cache);
    }
    return json({ error: 'not found' }, 404);
  }

  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  if (Number(request.headers.get('content-length') || 0) > 20000) return json({ error: 'too large' }, 413);
  let b;
  try { b = await request.json(); } catch { return bad('Invalid JSON'); }
  if (!b || typeof b !== 'object') return bad('Invalid JSON');

  if (route === 'reports') {
    const reporter = text(b.reporter, 200);
    if (!ID.test(b.id || '') || !EVENT.test(b.event_id || '') || !DAY.test(b.day || '') || !reporter) return bad('report');
    const n = COUNTS.map(k => count(b[k] ?? 0));
    if (n.some(v => v === null)) return bad('counts');
    await DB.prepare(
      `INSERT OR IGNORE INTO npl_reports (id, event_id, day, reporter, team, area, ${COUNTS.join(', ')}, story, prayer)
       VALUES (?, ?, ?, ?, ?, ?, ${COUNTS.map(() => '?').join(', ')}, ?, ?)`
    ).bind(b.id, b.event_id, b.day, reporter, text(b.team, 200), text(b.area, 200), ...n, text(b.story, 8000), text(b.prayer, 4000)).run();
    return json({ ok: true }, 201);
  }
  if (route === 'followups') {
    const phone = text(b.phone, 50);
    if (!ID.test(b.id || '') || !EVENT.test(b.event_id || '') || !DAY.test(b.day || '') || !/\d{3}/.test(phone)) return bad('follow-up');
    await DB.prepare(
      `INSERT OR IGNORE INTO npl_followups (id, event_id, day, name, phone, found_by, team) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(b.id, b.event_id, b.day, text(b.name, 200), phone, text(b.found_by, 200), text(b.team, 200)).run();
    return json({ ok: true }, 201);
  }
  if (route === 'spots') {
    const lat = Math.round(Number(b.lat) * 1000) / 1000;
    const lon = Math.round(Number(b.lon) * 1000) / 1000;
    if (!ID.test(b.id || '') || !EVENT.test(b.event_id || '') || !DAY.test(b.day || '')) return bad('spot');
    if (!(lat >= 32.5 && lat <= 35.2 && lon >= -119.6 && lon <= -116)) return bad('That place is outside Southern California.');
    await DB.prepare(
      `INSERT OR IGNORE INTO npl_spots (id, event_id, day, region, place, lat, lon) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(b.id, b.event_id, b.day, text(b.region, 120), text(b.place, 120), lat, lon).run();
    return json({ ok: true }, 201);
  }
  if (route === 'prayer') {
    const name = text(b.name, 60);
    const tok = typeof b.token === 'string' ? b.token : '';
    if (!ID.test(b.id || '') || !EVENT.test(b.event_id || '') || !DAY.test(b.day || '') || !name) return bad('prayer');
    if (!Number.isInteger(b.hour) || b.hour < 0 || b.hour > 23 || tok.length < 16 || tok.length > 64) return bad('prayer');
    await DB.prepare(
      `INSERT OR IGNORE INTO npl_prayer (id, token_hash, event_id, day, hour, name) VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(b.id, await sha256(tok), b.event_id, b.day, b.hour, name).run();
    return json({ ok: true }, 201);
  }
  if (route === 'prayer/cancel') {
    if (!ID.test(b.id || '') || typeof b.token !== 'string') return bad('cancel');
    await DB.prepare(`DELETE FROM npl_prayer WHERE id = ? AND token_hash = ?`).bind(b.id, await sha256(b.token)).run();
    return json({ ok: true });
  }
  return json({ error: 'not found' }, 404);
}
