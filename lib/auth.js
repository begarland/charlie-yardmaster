import crypto from 'node:crypto';
import { q, one } from './db.js';
import { HttpError } from './http.js';

const COOKIE = 'ym';
const DAY = 86400;
const hash = token => crypto.createHash('sha256').update(token).digest('hex');
export const randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}
export function checkPassword(password, stored) {
  const [salt, want] = String(stored || '').split(':');
  if (!salt || !want) return false;
  const got = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(got, Buffer.from(want, 'hex'));
}

function readCookie(req) {
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)ym=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}
export async function getSession(req) {
  const token = readCookie(req);
  if (!token) return null;
  return one('select role, kid_id as "kidId" from sessions where token_hash = $1 and expires_at > now()', [hash(token)]);
}
export async function startSession(res, role, kidId = null) {
  const token = randomToken(32);
  const days = role === 'kid' ? 400 : 120;
  await q(`insert into sessions (token_hash, role, kid_id, expires_at) values ($1, $2, $3, now() + $4 * interval '1 day')`, [hash(token), role, kidId, days]);
  await q('delete from sessions where expires_at < now()');
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * DAY}${process.env.VERCEL ? '; Secure' : ''}`);
}
export async function endSession(req, res) {
  const token = readCookie(req);
  if (token) await q('delete from sessions where token_hash = $1', [hash(token)]);
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function requireParent(session) {
  if (session?.role !== 'parent') throw new HttpError(401, 'Please sign in', 'signin');
}
// A kid's device plays as that kid; a signed-in parent can play as any kid by naming one.
export async function playingKid(session, kidId) {
  if (!session) throw new HttpError(401, 'Please sign in', 'signin');
  const id = session.role === 'kid' ? session.kidId : kidId;
  const kid = id ? await one('select * from kids where id::text = $1', [String(id)]) : await one('select * from kids order by created_at limit 1');
  if (!kid) throw new HttpError(404, 'No kid yet', 'nokid');
  return kid;
}

// At most `max` tries per key in 15 minutes (password guesses, device links).
export async function limit(key, max = 10) {
  await q(`delete from attempts where at < now() - interval '15 minutes'`);
  const row = await one('select count(*)::int as n from attempts where key = $1', [key]);
  if (row.n >= max) throw new HttpError(429, 'Too many tries. Wait a few minutes and try again.');
  await q('insert into attempts (key) values ($1)', [key]);
}
export const clientIp = req => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
