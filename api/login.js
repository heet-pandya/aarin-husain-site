// GET: is this device signed in, and has Studio's sign-in been created? (Renews the sign-in on every visit.)
// POST {user, password}: sign in. DELETE: sign out of this device.
import { setup, pwMatches, sessionCookie, clearCookie, session, readAccess, sameOrigin, send, body, sleep } from './_lib.js';

const norm = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().toLowerCase() : '');
function info(acc) { return { ...setup(), owner: !!(acc && acc.owner) }; }

export default async function handler(req, res) {
  if (req.method === 'DELETE') { res.setHeader('Set-Cookie', clearCookie()); return send(res, 200, { ok: true }); }
  const ready = setup().password && setup().storage;
  if (req.method === 'GET') {
    if (!ready) return send(res, 200, { signedIn: false, setup: info(null) });
    try {
      const s = await session(req), c = await readAccess();
      if (s) res.setHeader('Set-Cookie', sessionCookie('o', s.acc.gen));
      return send(res, 200, { signedIn: !!s, user: s ? s.acc.owner.user : null, setup: info(c.acc) });
    } catch { return send(res, 503, { error: 'Studio could not be reached. Please try again.' }); }
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  if (!sameOrigin(req)) return send(res, 403, { error: 'Not allowed.' });
  if (!ready) return send(res, 503, { error: 'Studio has not been set up yet.' });
  const b = (await body(req)) || {};
  let c;
  try { c = await readAccess(true); } catch { return send(res, 503, { error: 'Studio could not be reached. Please try again.' }); }
  const o = c.acc.owner;
  if (!o) return send(res, 409, { error: 'Studio does not have a sign-in yet.', setup: info(c.acc) });
  const okPw = pwMatches(o, b.password); // always checked, so a wrong name takes as long as a wrong password
  if (norm(b.user) !== norm(o.user) || !okPw) { await sleep(1200); return send(res, 401, { error: 'That name or password is not right.' }); }
  res.setHeader('Set-Cookie', sessionCookie('o', c.acc.gen));
  return send(res, 200, { ok: true, user: o.user, setup: info(c.acc) });
}
