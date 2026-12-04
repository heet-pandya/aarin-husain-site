// Shared helpers for the studio API. Files starting with "_" are not routes.
import crypto from 'node:crypto';

export const COOKIE = 'ah_studio';
const DAY = 86400000;

export function setup() {
  const pw = process.env.STUDIO_PASSWORD || '';
  return { password: pw.length >= 8, storage: !!process.env.GITHUB_TOKEN };
}
function key() {
  // Changing STUDIO_PASSWORD signs everyone out.
  return crypto.createHash('sha256')
    .update('ah-studio|' + (process.env.STUDIO_SECRET || '') + '|' + (process.env.STUDIO_PASSWORD || ''))
    .digest();
}
function mac(v) { return crypto.createHmac('sha256', key()).update(v).digest('base64url'); }
function same(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
export function passwordOk(given) {
  const pw = process.env.STUDIO_PASSWORD || '';
  if (pw.length < 8 || typeof given !== 'string') return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(pw).digest();
  return crypto.timingSafeEqual(a, b);
}
export function sessionCookie() {
  const exp = String(Date.now() + 30 * DAY);
  const v = exp + '.' + mac(exp);
  return `${COOKIE}=${v}; Path=/; Max-Age=${30 * 86400}; HttpOnly; Secure; SameSite=Strict`;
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
export function signedIn(req) {
  if (!setup().password) return false;
  const v = cookies(req)[COOKIE];
  if (!v) return false;
  const [exp, sig] = v.split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Date.now() > Number(exp)) return false;
  return same(sig, mac(exp));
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
export function guard(req, res) {
  if (!sameOrigin(req)) { send(res, 403, { error: 'Not allowed.' }); return false; }
  if (!signedIn(req)) { send(res, 401, { error: 'Please sign in again.' }); return false; }
  return true;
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
  const r = await fetch('https://api.github.com/repos/' + REPO + path, {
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
