import { setup, passwordOk, sessionCookie, clearCookie, signedIn, sameOrigin, send, body, sleep } from './_lib.js';

export default async function handler(req, res) {
  if (req.method === 'GET') return send(res, 200, { signedIn: signedIn(req), setup: setup() });
  if (req.method === 'DELETE') { res.setHeader('Set-Cookie', clearCookie()); return send(res, 200, { ok: true }); }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  if (!sameOrigin(req)) return send(res, 403, { error: 'Not allowed.' });
  if (!setup().password) return send(res, 503, { error: 'The studio password has not been set up yet.' });
  const b = await body(req);
  if (!passwordOk(b && b.password)) { await sleep(1200); return send(res, 401, { error: 'That password is not right.' }); }
  res.setHeader('Set-Cookie', sessionCookie());
  return send(res, 200, { ok: true, setup: setup() });
}
