// Shared helpers for the studio API. Files starting with "_" are not routes.
import crypto from 'node:crypto';

export const COOKIE = 'ah_studio';
const DAY = 86400000;
// A sign-in has no expiry of its own. Browsers keep a cookie for at most 400 days, so it is renewed to the
// full 400 days every time Studio is opened, and a device stays signed in for as long as it is used.
const KEEP = 400;

export function setup() {
  const pw = process.env.STUDIO_PASSWORD || '';
  return { password: pw.length >= 8, storage: !!process.env.GITHUB_TOKEN };
}
function key() {
  // Changing STUDIO_PASSWORD or STUDIO_SECRET signs everyone out.
  return crypto.createHash('sha256')
    .update('ah-studio|' + (process.env.STUDIO_SECRET || '') + '|' + (process.env.STUDIO_PASSWORD || ''))
    .digest();
}
function mac(v) { return crypto.createHmac('sha256', key()).update(v).digest('base64url'); }
export function same(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
// The developer key (STUDIO_PASSWORD). It only opens Studio until the owner has set up his own sign-in.
export function devKeyOk(given) {
  const pw = process.env.STUDIO_PASSWORD || '';
  if (pw.length < 8 || typeof given !== 'string') return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(pw).digest();
  return crypto.timingSafeEqual(a, b);
}

/* ---------- the owner's sign-in ----------
   Kept in the repository at studio/access.json (not part of the website), encrypted with a key made from
   STUDIO_PASSWORD, so the file is unreadable to anyone who sees the repository. Passwords are stored only as
   scrypt hashes. Changing STUDIO_PASSWORD in Vercel makes the file unreadable, which resets Studio to setup mode. */
const ACCESS = 'studio/access.json';
function encKey() { return crypto.createHash('sha256').update('ah-access|' + (process.env.STUDIO_PASSWORD || '')).digest(); }
function seal(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
}
function open(text) {
  try {
    const f = JSON.parse(text), d = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(f.iv, 'base64'));
    d.setAuthTag(Buffer.from(f.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(f.data, 'base64')), d.final()]).toString('utf8'));
  } catch { return null; }
}
const EMPTY = () => ({ owner: null, gen: '', invite: null });
let CACHE = null; // { at, acc, sha }
export async function readAccess(fresh) {
  if (!fresh && CACHE && Date.now() - CACHE.at < 20000) return CACHE;
  let acc = EMPTY(), sha = null;
  try {
    const f = await gh('/contents/' + ACCESS + '?ref=' + BRANCH);
    sha = f.sha;
    const o = open(Buffer.from(f.content || '', 'base64').toString('utf8'));
    if (o && typeof o === 'object') acc = { ...EMPTY(), ...o };
  } catch (e) { if (e.status !== 404) throw e; }
  CACHE = { at: Date.now(), acc, sha };
  return CACHE;
}
export async function writeAccess(acc, sha, message) {
  const r = await gh('/contents/' + ACCESS, { method: 'PUT', body: JSON.stringify({
    message, branch: BRANCH, content: Buffer.from(seal(acc), 'utf8').toString('base64'), ...(sha ? { sha } : {}) }) });
  CACHE = { at: Date.now(), acc, sha: r && r.content && r.content.sha };
  return CACHE;
}
export function hashPw(pw, salt) {
  salt = salt || crypto.randomBytes(16).toString('base64');
  return { salt, hash: crypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 }).toString('base64') };
}
export function pwMatches(owner, pw) {
  if (!owner || typeof pw !== 'string') return false;
  return same(hashPw(pw, owner.salt).hash, owner.hash);
}
export const token = () => crypto.randomBytes(24).toString('base64url');
export const sha256 = v => crypto.createHash('sha256').update(String(v)).digest('base64url');

/* ---------- sessions ----------
   Cookie: expiry . who (o = owner, d = developer key) . generation . signature.
   Owner sessions end when he changes his password (new generation); developer sessions end once the owner exists. */
export function sessionCookie(who, gen) {
  const exp = String(Date.now() + KEEP * DAY), body = exp + '.' + who + '.' + (gen || '0');
  return `${COOKIE}=${body}.${mac(body)}; Path=/; Max-Age=${KEEP * 86400}; HttpOnly; Secure; SameSite=Strict`;
}
export function clearCookie() {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}
function cookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
// Who is signed in: { who: 'owner' | 'dev', acc } or null.
export async function session(req) {
  if (!setup().password || !process.env.GITHUB_TOKEN) return null;
  const v = cookies(req)[COOKIE];
  if (!v) return null;
  const p = v.split('.');
  if (p.length !== 4) return null;
  const [exp, who, gen, sig] = p;
  if (!/^\d+$/.test(exp) || Date.now() > Number(exp) || (who !== 'o' && who !== 'd')) return null;
  if (!same(sig, mac(exp + '.' + who + '.' + gen))) return null;
  const ok = a => who === 'o' ? !!(a.owner && a.gen && same(a.gen, gen)) : !a.owner;
  let c = await readAccess();
  if (!ok(c.acc)) c = await readAccess(true); // another server may have just changed it
  return ok(c.acc) ? { who: who === 'o' ? 'owner' : 'dev', acc: c.acc } : null;
}
// Requests that change things must come from this site's own pages.
export function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}
export function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(JSON.stringify(obj));
}
export async function guard(req, res) {
  if (!sameOrigin(req)) { send(res, 403, { error: 'Not allowed.' }); return null; }
  let s = null;
  try { s = await session(req); } catch { send(res, 503, { error: 'Studio could not be reached. Please try again.' }); return null; }
  if (!s) { send(res, 401, { error: 'Please sign in again.' }); return null; }
  return s;
}
export async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return null; } }
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 2e6) return null; chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// GitHub: the website's own repository is where Studio saves photos and content.
export const REPO = process.env.GITHUB_REPO || 'heet-pandya/aarin-husain-site';
export const BRANCH = process.env.GITHUB_BRANCH || 'main';
export async function gh(path, opt = {}) {
  const r = await fetch((process.env.GITHUB_API || 'https://api.github.com') + '/repos/' + REPO + path, {
    ...opt,
    headers: {
      'Authorization': 'Bearer ' + process.env.GITHUB_TOKEN,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'aarin-husain-studio',
      ...(opt.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opt.headers || {})
    }
  });
  const text = await r.text();
  let j = null; try { j = text ? JSON.parse(text) : null; } catch { j = null; }
  if (!r.ok) { const e = new Error((j && j.message) || ('GitHub ' + r.status)); e.status = r.status; throw e; }
  return j;
}
export async function raw(req, max) {
  if (Buffer.isBuffer(req.body)) return req.body.length > max ? null : req.body;
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) return null; chunks.push(c); }
  return Buffer.concat(chunks);
}
