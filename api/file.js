// POST: save one prepared photo size to the repository (as a Git blob; it joins the site when Studio publishes).
// GET ?sha=: return a saved-but-unpublished photo so Studio can preview it.
import { guard, send, gh, raw } from './_lib.js';

const PATH = /^img\/[a-f0-9]{32}-\d{2,4}\.webp$/;
const MAX = 4.4 * 1024 * 1024;

export default async function handler(req, res) {
  if (!(await guard(req, res))) return;
  if (!process.env.GITHUB_TOKEN) return send(res, 503, { error: 'Saving is not connected yet.' });
  try {
    if (req.method === 'GET') {
      const sha = String((req.query && req.query.sha) || '');
      if (!/^[a-f0-9]{40}$/.test(sha)) return send(res, 400, { error: 'Bad request.' });
      const b = await gh('/git/blobs/' + sha);
      const buf = Buffer.from(b.content || '', 'base64');
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
      res.setHeader('X-Robots-Tag', 'noindex');
      return res.end(buf);
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
    const path = String(req.headers['x-ah-path'] || '');
    if (!PATH.test(path)) return send(res, 400, { error: 'Bad file name.' });
    const buf = await raw(req, MAX);
    if (!buf || buf.length < 64) return send(res, 413, { error: 'This file is too large to save.' });
    if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return send(res, 400, { error: 'Not a WebP image.' });
    const b = await gh('/git/blobs', { method: 'POST', body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' }) });
    return send(res, 200, { path, sha: b.sha, size: buf.length });
  } catch (e) {
    return send(res, 502, { error: 'Could not save the photo. Please try again.' });
  }
}
