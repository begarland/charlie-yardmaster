import { HttpError, send, readJson } from '../lib/http.js';
import { getSession } from '../lib/auth.js';
import * as r from '../lib/routes.js';

// method, path pattern (":id" is a parameter), handler
const ROUTES = [
  ['GET', 'status', r.status],
  ['POST', 'setup', r.setup],
  ['POST', 'login', r.login],
  ['POST', 'logout', r.logout],
  ['POST', 'password', r.changePassword],
  ['POST', 'claim', r.claim],
  ['GET', 'play', r.play],
  ['POST', 'jobs', r.newJob],
  ['POST', 'jobs/:id/done', r.finishJob],
  ['GET', 'trips', r.trips],
  ['GET', 'photos/:id', r.photo],
  ['GET', 'household', r.household],
  ['POST', 'kids', r.addKid],
  ['PATCH', 'kids/:id', r.updateKid],
  ['DELETE', 'kids/:id', r.removeKid],
  ['POST', 'kids/:id/link', r.newLink],
  ['GET', 'kids/:id/progress', r.progress],
  ['POST', 'engines', r.addEngine],
  ['PATCH', 'engines/:id', r.updateEngine],
  ['DELETE', 'engines/:id', r.removeEngine],
  ['POST', 'cars', r.addCar],
  ['PATCH', 'cars/:id', r.updateCar],
  ['DELETE', 'cars/:id', r.removeCar],
  ['PATCH', 'letters', r.setLetters],
  ['POST', 'cities', r.addCity],
  ['PATCH', 'cities/:id', r.updateCity],
  ['DELETE', 'cities/:id', r.removeCity],
];

function match(method, path) {
  const parts = path.split('/').filter(Boolean);
  for (const [m, pattern, handler] of ROUTES) {
    const want = pattern.split('/');
    if (m !== method || want.length !== parts.length) continue;
    const params = {};
    if (want.every((w, i) => w[0] === ':' ? (params[w.slice(1)] = decodeURIComponent(parts[i]), true) : w === parts[i])) return { handler, params };
  }
  return null;
}

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://local');
    const path = url.searchParams.get('__route') ?? url.pathname.replace(/^\/api\/?/, '');
    const route = match(req.method, path);
    if (!route) throw new HttpError(404, 'Not found');
    const [session, body] = await Promise.all([getSession(req), readJson(req)]);
    const result = await route.handler({ req, res, session, body, params: route.params, query: url.searchParams });
    if (result?.raw) {
      res.statusCode = 200;
      res.setHeader('Content-Type', result.type);
      res.setHeader('Cache-Control', result.cache);
      return res.end(result.raw);
    }
    send(res, 200, result);
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message, code: err.code });
    console.error(err);
    send(res, 500, { error: 'Something went wrong on our side' });
  }
}

// Photos arrive as base64 in JSON.
export const config = { api: { bodyParser: { sizeLimit: '4mb' } } };
