// GET: is this device signed in, and is Studio set up? (Renews the sign-in, so it lasts while Studio is used.)
// POST: sign in. DELETE: sign out of this device.
import { setup, devKeyOk, pwMatches, sessionCookie, clearCookie, session, readAccess, sameOrigin, send, body, sleep } from './_lib.js';

function info(acc) { return { ...setup(), owner: !!(acc && acc.owner), invite: !!(acc && acc.invite) }; }

export default async function handler(req, res) {
  if (req.method === 'DELETE') { res.setHeader('Set-Cookie', clearCookie()); return send(res, 200, { ok: true }); }
  const ready = setup().password && setup().storage;
  if (req.method === 'GET') {
    if (!ready) return send(res, 200, { signedIn: false, setup: info(null) });
    try {
      const s = await session(req), c = await readAccess();
      if (s) res.setHeader('Set-Cookie', sessionCookie(s.who === 'owner' ? 'o' : 'd', s.who === 'owner' ? s.acc.gen : '0'));
      return send(res, 200, { signedIn: !!s, who: s ? s.who : null, user: s && s.who === 'owner' ? s.acc.owner.user : null, setup: info(c.acc) });
    } catch { return send(res, 503, { error: 'Studio could not be reached. Please try again.' }); }
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  if (!sameOrigin(req)) return send(res, 403, { error: 'Not allowed.' });
  if (!ready) return send(res, 503, { error: 'Studio has not been set up yet.' });
  const b = (await body(req)) || {};
  let c;
  try { c = await readAccess(true); } catch { return send(res, 503, { error: 'Studio could not be reached. Please try again.' }); }
  const o = c.acc.owner;
  if (o) {
    const okUser = typeof b.user === 'string' && b.user.trim().toLowerCase() === o.user.toLowerCase();
    const okPw = pwMatches(o, b.password); // always checked, so a wrong ID takes as long as a wrong password
    if (!okUser || !okPw) { await sleep(1200); return send(res, 401, { error: 'That ID or password is not right.' }); }
    res.setHeader('Set-Cookie', sessionCookie('o', c.acc.gen));
    return send(res, 200, { ok: true, who: 'owner', user: o.user, setup: info(c.acc) });
  }
  if (!devKeyOk(b.password)) { await sleep(1200); return send(res, 401, { error: 'That password is not right.' }); }
  res.setHeader('Set-Cookie', sessionCookie('d', '0'));
  return send(res, 200, { ok: true, who: 'dev', user: null, setup: info(c.acc) });
}
