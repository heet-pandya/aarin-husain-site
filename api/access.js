// The owner's sign-in.
//   POST {action:'create', user, password}   first visit only: the owner chooses his name and password
//   POST {action:'password', current, next}  the owner changes his password; other devices are signed out
import { setup, guard, send, body, sleep, sameOrigin, readAccess, writeAccess, hashPw, pwMatches, sessionCookie } from './_lib.js';
import crypto from 'node:crypto';

const cleanName = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
function pwProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Use at least 8 characters for the password.';
  if (pw.length > 200) return 'That password is too long.';
  return '';
}

export default async function handler(req, res) {
  if (!setup().password || !setup().storage) return send(res, 503, { error: 'Studio has not been set up yet.' });
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  if (!sameOrigin(req)) return send(res, 403, { error: 'Not allowed.' });
  try {
    const b = (await body(req)) || {};
    if (b.action === 'create') {
      const c = await readAccess(true);
      if (c.acc.owner) { await sleep(800); return send(res, 409, { error: 'Studio already has its sign-in. Sign in with your name and password.' }); }
      const user = cleanName(b.user);
      if (user.length < 2 || user.length > 80 || /[<>]/.test(user)) return send(res, 400, { error: 'Enter your name.' });
      const bad = pwProblem(b.password); if (bad) return send(res, 400, { error: bad });
      const acc = { owner: { user, ...hashPw(b.password), since: new Date().toISOString() }, gen: crypto.randomBytes(9).toString('base64url') };
      try { await writeAccess(acc, c.sha, 'Studio: sign-in set up'); }
      catch (e) { if (e.status === 409 || e.status === 422) return send(res, 409, { error: 'Studio already has its sign-in. Sign in with your name and password.' }); throw e; }
      res.setHeader('Set-Cookie', sessionCookie('o', acc.gen));
      return send(res, 200, { ok: true, who: 'owner', user });
    }
    const s = await guard(req, res); if (!s) return;
    if (b.action === 'password') {
      const c = await readAccess(true);
      if (!pwMatches(c.acc.owner, b.current)) { await sleep(1200); return send(res, 401, { error: 'Your current password is not right.' }); }
      const bad = pwProblem(b.next); if (bad) return send(res, 400, { error: bad });
      const acc = { ...c.acc, owner: { ...c.acc.owner, ...hashPw(b.next) }, gen: crypto.randomBytes(9).toString('base64url') };
      await writeAccess(acc, c.sha, 'Studio: password changed');
      res.setHeader('Set-Cookie', sessionCookie('o', acc.gen));
      return send(res, 200, { ok: true });
    }
    return send(res, 400, { error: 'Bad request.' });
  } catch (e) {
    if (res.headersSent) return;
    return send(res, 502, { error: 'Could not save. Please try again.' });
  }
}
