import { q, one } from './db.js';
import { bad, HttpError } from './http.js';
import { getSession, startSession, endSession, requireParent, playingKid, hashPassword, checkPassword, randomToken, limit, clientIp } from './auth.js';
import { makeJob, makeFlight, prefsOf, DEFAULT_PREFS } from './jobs.js';

const text = (v, max = 60) => { const s = String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max); return s; };
const need = (v, what, max) => { const s = text(v, max); if (!s) throw bad(`Please give a ${what}`); return s; };
const uuid = v => { if (!/^[0-9a-f-]{36}$/i.test(String(v))) throw new HttpError(404, 'Not found'); return String(v); };
const emoji = v => text(v, 8) || '🚃';

// ---------- signing in ----------

export async function status({ session }) {
  const pw = await one(`select 1 from settings where key = 'password'`);
  return { setup: !!pw, role: session?.role || null };
}

// The very first visit makes the parent password and the first kid. After that this is closed.
export async function setup({ body, res }) {
  if (await one(`select 1 from settings where key = 'password'`)) throw new HttpError(409, 'Already set up. Sign in instead.');
  const password = String(body.password || '');
  if (password.length < 6) throw bad('Use at least 6 characters for the password');
  await q(`insert into settings (key, value) values ('password', $1)`, [JSON.stringify(hashPassword(password))]);
  await q('insert into kids (name, avatar, link_token, prefs) values ($1, $2, $3, $4)',
    [need(body.kidName, 'name', 30), emoji(body.avatar || '🚂'), randomToken(), JSON.stringify(DEFAULT_PREFS)]);
  await startSession(res, 'parent');
  return { ok: true };
}

export async function login({ body, req, res }) {
  await limit('login:' + clientIp(req));
  const stored = (await one(`select value from settings where key = 'password'`))?.value;
  if (!stored || !checkPassword(String(body.password || ''), stored)) throw new HttpError(401, 'That password is not right');
  await startSession(res, 'parent');
  return { ok: true };
}
export async function logout({ req, res }) { await endSession(req, res); return { ok: true }; }

export async function changePassword({ session, body }) {
  requireParent(session);
  const stored = (await one(`select value from settings where key = 'password'`))?.value;
  if (!checkPassword(String(body.old || ''), stored)) throw bad('The current password is not right');
  if (String(body.password || '').length < 6) throw bad('Use at least 6 characters for the new password');
  await q(`update settings set value = $1 where key = 'password'`, [JSON.stringify(hashPassword(String(body.password)))]);
  await q(`delete from sessions where role = 'parent'`);
  return { ok: true, signedOut: true };
}

// A kid's device opens its link once (/play/<token>) and stays signed in as that kid.
export async function claim({ body, req, res }) {
  await limit('claim:' + clientIp(req), 20);
  const kid = await one('select id from kids where link_token = $1', [String(body.token || '')]);
  if (!kid) throw new HttpError(404, 'This link has been replaced. Ask a grown-up for the new one.');
  await startSession(res, 'kid', kid.id);
  return { ok: true };
}

// ---------- playing ----------

const jobOut = j => j && ({ id: j.id, mode: j.mode, flight: j.flight, status: j.status, engine: j.engine_id ? { id: j.engine_id, name: j.engine_name } : null,
  from: { city: j.from_city, place: j.from_place }, to: { city: j.to_city, place: j.to_place },
  cars: j.cars, word: j.word, words: j.words, text: j.text, createdAt: j.created_at, finishedAt: j.finished_at });

// The device's own time zone (for "today"), if it is a real one.
async function zoneOf(query) {
  const tz = String(query?.get('tz') || '');
  return /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz) && await one('select 1 from pg_timezone_names where name = $1', [tz]) ? tz : 'America/Denver';
}

async function kidStats(kid, tz = 'America/Denver') {
  const totals = await one(`select count(*) filter (where status = 'done')::int as done,
      count(*) filter (where status = 'done' and (finished_at at time zone $2)::date = (now() at time zone $2)::date)::int as today
    from jobs where kid_id = $1`, [kid.id, tz]);
  // Where they have been, by train (cities) and by plane (airports).
  const visits = await q(`select mode, city, count(*)::int as n from (select mode, from_city as city from jobs where kid_id = $1 and status = 'done'
    union all select mode, to_city from jobs where kid_id = $1 and status = 'done') x group by mode, city`, [kid.id]);
  const places = await q('select kind, name, code from cities where active order by name');
  const seen = mode => Object.fromEntries(visits.filter(v => v.mode === mode).map(v => [v.city, v.n]));
  return { ...totals, visited: seen('train'), cities: places.filter(c => c.kind === 'train').map(c => c.name),
           flown: seen('plane'), airports: places.filter(c => c.kind === 'plane').map(c => ({ name: c.name, code: c.code })) };
}

export async function play({ session, query }) {
  const kid = await playingKid(session, query.get('kid'));
  const job = await one(`select * from jobs where kid_id = $1 and status = 'open' order by created_at desc limit 1`, [kid.id]);
  const engines = await q('select id, kind, name, photo_id as photo from engines where active order by created_at');
  return { kid: { id: kid.id, name: kid.name, avatar: kid.avatar, prefs: prefsOf(kid) }, job: jobOut(job), engines,
           stats: await kidStats(kid, await zoneOf(query)), canExit: session.role === 'parent' };
}

export async function newJob({ session, body }) {
  const kid = await playingKid(session, body.kid);
  await q(`update jobs set status = 'skipped', finished_at = now() where kid_id = $1 and status = 'open'`, [kid.id]);
  return { job: jobOut(await (body.mode === 'plane' ? makeFlight(kid) : makeJob(kid))) };
}

export async function finishJob({ session, params, body, query }) {
  const kid = await playingKid(session, body.kid);
  const job = await one(`update jobs set status = 'done', finished_at = now() where id = $1 and kid_id = $2 and status = 'open' returning *`, [uuid(params.id), kid.id]);
  if (!job) throw new HttpError(404, 'That job is already finished');
  return { ok: true, stats: await kidStats(kid, await zoneOf(query)) };
}

export async function trips({ session, query }) {
  const kid = await playingKid(session, query.get('kid'));
  const rows = await q(`select * from jobs where kid_id = $1 and status = 'done' order by finished_at desc limit 50`, [kid.id]);
  return { trips: rows.map(jobOut) };
}

export async function photo({ session, params }) {
  if (!session) throw new HttpError(401, 'Please sign in');
  const p = await one('select mime, data from photos where id = $1', [uuid(params.id)]);
  if (!p) throw new HttpError(404, 'Not found');
  return { raw: p.data, type: p.mime, cache: 'private, max-age=31536000, immutable' };
}

// ---------- the parent page ----------

async function savePhoto(input) {
  if (!input) return undefined;
  const mime = String(input.mime || '');
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) throw bad('Please use a JPEG or PNG picture');
  const data = Buffer.from(String(input.data || '').replace(/^data:[^,]+,/, ''), 'base64');
  if (!data.length || data.length > 2_000_000) throw bad('That picture is too big');
  return (await one('insert into photos (mime, data) values ($1, $2) returning id', [mime, data])).id;
}
const dropPhoto = id => id && q('delete from photos where id = $1', [id]).catch(() => {});

export async function household({ session }) {
  requireParent(session);
  const kids = await q('select id, name, avatar, link_token as "linkToken", prefs from kids order by created_at');
  return {
    kids: kids.map(k => ({ ...k, prefs: prefsOf(k) })),
    engines: await q('select id, kind, name, photo_id as photo, active from engines order by created_at'),
    cars: await q('select id, name, emoji, count, cargo, prep, photo_id as photo, active from car_types order by sort, name'),
    cities: await q('select id, kind, name, code, places, active from cities order by name'),
    letters: (await one(`select value from settings where key = 'letters'`))?.value || { active: false, each: 0 },
  };
}

export async function addKid({ session, body }) {
  requireParent(session);
  return one('insert into kids (name, avatar, link_token, prefs) values ($1, $2, $3, $4) returning id',
    [need(body.name, 'name', 30), emoji(body.avatar || '🚂'), randomToken(), JSON.stringify(DEFAULT_PREFS)]);
}
function cleanPrefs(p = {}) {
  const n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : d;
  const out = { ...DEFAULT_PREFS };
  out.minCars = n(p.minCars, 1, 6, 1);
  out.maxCars = Math.max(out.minCars, n(p.maxCars, 1, 6, 2));
  out.word = [0, 3, 4].includes(+p.word) ? +p.word : 3;
  out.wordEvery = n(p.wordEvery, 1, 10, 3);
  for (const k of ['places', 'pictures', 'autoRead', 'continueTrip']) out[k] = p[k] === undefined ? DEFAULT_PREFS[k] : !!p[k];
  return out;
}
export async function updateKid({ session, params, body }) {
  requireParent(session);
  const kid = await one('select * from kids where id = $1', [uuid(params.id)]);
  if (!kid) throw new HttpError(404, 'Not found');
  await q('update kids set name = $1, avatar = $2, prefs = $3 where id = $4',
    [body.name !== undefined ? need(body.name, 'name', 30) : kid.name, body.avatar !== undefined ? emoji(body.avatar) : kid.avatar,
     JSON.stringify(body.prefs ? cleanPrefs({ ...prefsOf(kid), ...body.prefs }) : prefsOf(kid)), kid.id]);
  return { ok: true };
}
// A new device link: the old link stops working and devices signed in with it are signed out.
export async function newLink({ session, params }) {
  requireParent(session);
  const id = uuid(params.id);
  await q('update kids set link_token = $1 where id = $2', [randomToken(), id]);
  await q(`delete from sessions where role = 'kid' and kid_id = $1`, [id]);
  return { ok: true };
}
export async function removeKid({ session, params }) {
  requireParent(session);
  if ((await one('select count(*)::int as n from kids')).n <= 1) throw bad('Keep at least one kid');
  await q('delete from kids where id = $1', [uuid(params.id)]);
  return { ok: true };
}

export async function addEngine({ session, body }) {
  requireParent(session);
  const photoId = await savePhoto(body.photo);
  return one('insert into engines (kind, name, photo_id) values ($1, $2, $3) returning id',
    [body.kind === 'plane' ? 'plane' : 'train', need(body.name, body.kind === 'plane' ? 'name for the plane' : 'name for the engine', 40), photoId || null]);
}
export async function updateEngine({ session, params, body }) {
  requireParent(session);
  const e = await one('select * from engines where id = $1', [uuid(params.id)]);
  if (!e) throw new HttpError(404, 'Not found');
  const photoId = await savePhoto(body.photo);
  await q('update engines set name = $1, active = $2, photo_id = $3 where id = $4',
    [body.name !== undefined ? need(body.name, 'name for the engine', 40) : e.name, body.active !== undefined ? !!body.active : e.active, photoId ?? e.photo_id, e.id]);
  if (photoId) await dropPhoto(e.photo_id);
  return { ok: true };
}
export async function removeEngine({ session, params }) {
  requireParent(session);
  const e = await one('delete from engines where id = $1 returning photo_id', [uuid(params.id)]);
  await dropPhoto(e?.photo_id);
  return { ok: true };
}

function cleanCargo(list) {
  if (!Array.isArray(list)) return undefined;
  return list.slice(0, 30).map(c => ({ name: text(c?.name, 30), emoji: text(c?.emoji, 8) || '📦' })).filter(c => c.name);
}
export async function addCar({ session, body }) {
  requireParent(session);
  const name = need(body.name, 'name for the car', 30).toLowerCase();
  const id = name.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + randomToken(3).toLowerCase();
  const sort = (await one('select coalesce(max(sort), 0) + 1 as n from car_types')).n;
  await q('insert into car_types (id, name, emoji, count, cargo, prep, sort) values ($1, $2, $3, $4, $5, $6, $7)',
    [id, name, emoji(body.emoji), 1, JSON.stringify(cleanCargo(body.cargo) || []), body.prep === 'on' ? 'on' : 'in', sort]);
  return { id };
}
export async function updateCar({ session, params, body }) {
  requireParent(session);
  const c = await one('select * from car_types where id = $1', [String(params.id)]);
  if (!c) throw new HttpError(404, 'Not found');
  const photoId = await savePhoto(body.photo);
  const count = body.count !== undefined ? Math.max(0, Math.min(20, body.count | 0)) : c.count;
  await q('update car_types set name = $1, emoji = $2, count = $3, cargo = $4, prep = $5, active = $6, photo_id = $7 where id = $8',
    [body.name !== undefined ? need(body.name, 'name for the car', 30) : c.name, body.emoji !== undefined ? emoji(body.emoji) : c.emoji, count,
     JSON.stringify(cleanCargo(body.cargo) ?? c.cargo), body.prep ? (body.prep === 'on' ? 'on' : 'in') : c.prep,
     body.active !== undefined ? !!body.active : c.active, photoId ?? c.photo_id, c.id]);
  if (photoId) await dropPhoto(c.photo_id);
  return { ok: true };
}
export async function removeCar({ session, params }) {
  requireParent(session);
  const c = await one('delete from car_types where id = $1 returning photo_id', [String(params.id)]);
  await dropPhoto(c?.photo_id);
  return { ok: true };
}
export async function setLetters({ session, body }) {
  requireParent(session);
  const value = { active: !!body.active, each: Math.max(0, Math.min(9, body.each | 0)) };
  await q(`insert into settings (key, value) values ('letters', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(value)]);
  return { ok: true };
}

const code = v => text(v, 4).toUpperCase().replace(/[^A-Z]/g, '') || null;
const cleanPlaces = list => Array.isArray(list) ? [...new Set(list.map(p => text(p, 40)).filter(Boolean))].slice(0, 30) : undefined;
export async function addCity({ session, body }) {
  requireParent(session);
  const kind = body.kind === 'plane' ? 'plane' : 'train';
  const row = await one('insert into cities (kind, name, code) values ($1, $2, $3) on conflict (kind, name) do nothing returning id',
    [kind, need(body.name, 'city name', 40), kind === 'plane' ? code(body.code) : null]);
  if (!row) throw bad('That city is already on the list');
  return row;
}
export async function updateCity({ session, params, body }) {
  requireParent(session);
  const c = await one('select * from cities where id = $1', [params.id | 0]);
  if (!c) throw new HttpError(404, 'Not found');
  await q('update cities set name = $1, places = $2, active = $3, code = $4 where id = $5',
    [body.name !== undefined ? need(body.name, 'city name', 40) : c.name, JSON.stringify(cleanPlaces(body.places) ?? c.places),
     body.active !== undefined ? !!body.active : c.active, body.code !== undefined ? code(body.code) : c.code, c.id]).catch(err => { throw err.code === '23505' ? bad('That city is already on the list') : err; });
  return { ok: true };
}
export async function removeCity({ session, params }) {
  requireParent(session);
  await q('delete from cities where id = $1', [params.id | 0]);
  return { ok: true };
}

// How a kid is doing: totals, the last two weeks day by day, where they have been, and their recent jobs.
export async function progress({ session, params, query }) {
  requireParent(session);
  const kid = await one('select * from kids where id = $1', [uuid(params.id)]);
  if (!kid) throw new HttpError(404, 'Not found');
  const tz = await zoneOf(query);
  const totals = await one(`select count(*) filter (where status = 'done')::int as done,
      count(*) filter (where status = 'done' and mode = 'plane')::int as flights,
      count(*) filter (where status = 'skipped')::int as skipped,
      count(*) filter (where status = 'done' and finished_at > now() - interval '7 days')::int as week,
      count(*) filter (where status = 'done' and word is not null)::int as words,
      (select count(*) from jobs j2, jsonb_array_elements(j2.cars) c where j2.kid_id = $1 and j2.status = 'done' and c->>'type' not in ('letters', 'plane'))::int as cars,
      percentile_cont(0.5) within group (order by extract(epoch from finished_at - created_at)) filter (where status = 'done') as median_sec
    from jobs where kid_id = $1`, [kid.id]);
  const days = await q(`select to_char(d, 'YYYY-MM-DD') as day, count(j.id)::int as n
    from generate_series((now() at time zone $2)::date - 13, (now() at time zone $2)::date, interval '1 day') d
    left join jobs j on j.kid_id = $1 and j.status = 'done' and (j.finished_at at time zone $2)::date = d::date
    group by d order by d`, [kid.id, tz]);
  const recent = await q(`select * from jobs where kid_id = $1 and status <> 'open' order by created_at desc limit 40`, [kid.id]);
  const stats = await kidStats(kid, tz);
  const cargo = await q(`select c->>'cargo' as cargo, c->>'cargoEmoji' as emoji, count(*)::int as n
    from jobs, jsonb_array_elements(cars) c where kid_id = $1 and status = 'done' group by 1, 2 order by n desc limit 12`, [kid.id]);
  return { kid: { id: kid.id, name: kid.name, avatar: kid.avatar }, totals, days, cargo, visited: stats.visited, cities: stats.cities, flown: stats.flown, airports: stats.airports,
           recent: recent.map(j => ({ ...jobOut(j), seconds: j.finished_at ? Math.round((new Date(j.finished_at) - new Date(j.created_at)) / 1000) : null })) };
}
