// The owner's own sign-in.
//   POST {action:'invite'}                      developer only: a one-time setup link for the owner (no expiry)
//   GET  ?invite=TOKEN                          is that link still good?
//   POST {action:'claim', token, user, password} the owner chooses his ID and password; the developer key stops working
//   POST {action:'password', current, next}     the owner changes his password; other devices are signed out
import { setup, guard, send, body, sleep, sameOrigin, readAccess, writeAccess, hashPw, pwMatches, sessionCookie, token, sha256, same } from './_lib.js';
import crypto from 'node:crypto';

const USER = /^[^\s<>]{3,80}$/;
function pwProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Use at least 10 characters for the password.';
  if (pw.length > 200) return 'That password is too long.';
  return '';
}
function inviteOk(acc, t) {
  return !acc.owner && acc.invite && typeof t === 'string' && t.length > 20 && same(sha256(t), acc.invite.h);
}

export default async function handler(req, res) {
  if (!setup().password || !setup().storage) return send(res, 503, { error: 'Studio has not been set up yet.' });
  try {
    if (req.method === 'GET') {
      const t = String((req.query && req.query.invite) || '');
      const c = await readAccess(true);
      return send(res, 200, { valid: !!inviteOk(c.acc, t) });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
    if (!sameOrigin(req)) return send(res, 403, { error: 'Not allowed.' });
    const b = (await body(req)) || {};

    if (b.action === 'claim') {
      const c = await readAccess(true);
      if (!inviteOk(c.acc, b.token)) { await sleep(800); return send(res, 410, { error: 'This setup link has already been used or replaced. Ask your web team for a new one.' }); }
      const user = typeof b.user === 'string' ? b.user.trim() : '';
      if (!USER.test(user)) return send(res, 400, { error: 'Choose an ID of at least 3 characters, without spaces.' });
      const bad = pwProblem(b.password); if (bad) return send(res, 400, { error: bad });
      const acc = { owner: { user, ...hashPw(b.password), since: new Date().toISOString() }, gen: crypto.randomBytes(9).toString('base64url'), invite: null };
      await writeAccess(acc, c.sha, 'Studio: owner sign-in set up');
      res.setHeader('Set-Cookie', sessionCookie('o', acc.gen));
      return send(res, 200, { ok: true, who: 'owner', user });
    }

    const s = await guard(req, res); if (!s) return;
    if (b.action === 'invite') {
      if (s.who !== 'dev') return send(res, 403, { error: 'Not allowed.' });
      const c = await readAccess(true);
      if (c.acc.owner) return send(res, 409, { error: 'The owner has already set up his sign-in.' });
      const t = token();
      await writeAccess({ ...c.acc, invite: { h: sha256(t) } }, c.sha, 'Studio: owner setup link');
      return send(res, 200, { ok: true, token: t });
    }
    if (b.action === 'password') {
      if (s.who !== 'owner') return send(res, 403, { error: 'Not allowed.' });
      const c = await readAccess(true);
      if (!pwMatches(c.acc.owner, b.current)) { await sleep(1200); return send(res, 401, { error: 'Your current password is not right.' }); }
      const bad = pwProblem(b.next); if (bad) return send(res, 400, { error: bad });
      const acc = { ...c.acc, owner: { ...c.acc.owner, ...hashPw(b.next) }, gen: crypto.randomBytes(9).toString('base64url') };
      await writeAccess(acc, c.sha, 'Studio: owner password changed');
      res.setHeader('Set-Cookie', sessionCookie('o', acc.gen));
      return send(res, 200, { ok: true });
    }
    return send(res, 400, { error: 'Bad request.' });
  } catch (e) {
    if (res.headersSent) return;
    return send(res, 502, { error: 'Could not save. Please try again.' });
  }
}
