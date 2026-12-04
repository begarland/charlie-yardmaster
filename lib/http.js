export class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
export const bad = message => new HttpError(400, message);

export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

// Photos come in as base64 inside JSON, so allow a few megabytes.
export async function readJson(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return {};
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 4_000_000) throw new HttpError(413, 'That is too big'); chunks.push(chunk); }
  const text = Buffer.concat(chunks).toString('utf8');
  try { return text ? JSON.parse(text) : {}; } catch { throw bad('Bad request'); }
}
