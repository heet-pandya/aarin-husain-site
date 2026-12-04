// GET: the published content (public). POST: publish from the studio (signed in only).
import { put, get, list, del } from '@vercel/blob';
import { guard, send, body } from './_lib.js';

const PATH = 'content/site.json';
const ID = /^[a-z0-9-]{6,64}$/i;

function clean(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.projects) || !d.lib || typeof d.lib !== 'object') return null;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const num = v => (typeof v === 'number' && isFinite(v) && v > 0 ? v : 0);
  const blobUrl = v => (typeof v === 'string' && /^https:\/\/[a-z0-9.-]+\.public\.blob\.vercel-storage\.com\/img\/[a-f0-9]{32}$/.test(v) ? v : undefined);
  const lib = {};
  for (const [k, L] of Object.entries(d.lib)) {
    if (!ID.test(k) || !L || typeof L !== 'object') continue;
    const o = { fw: Math.round(num(L.fw)), ar: num(L.ar) };
    if (blobUrl(L.b)) o.b = blobUrl(L.b);
    if (typeof L.s === 'string' && ID.test(L.s)) o.s = L.s;
    if (num(L.sw)) o.sw = Math.round(num(L.sw));
    if (o.fw) lib[k] = o;
  }
  const projects = d.projects.slice(0, 50).map(p => ({
    id: str(p.id, 64), title: str(p.title, 120), kind: str(p.kind, 40), place: str(p.place, 120), credit: str(p.credit, 200),
    note: str(p.note, 2000), lines: Array.isArray(p.lines) ? p.lines.slice(0, 20).map(x => str(x, 400)) : [],
    loc: str(p.loc, 120), year: str(p.year, 20), cover: str(p.cover, 64),
    media: (Array.isArray(p.media) ? p.media : []).slice(0, 400)
      .filter(m => m && ID.test(m.id) && lib[m.id])
      .map(m => ({ id: m.id, t: 'i', o: m.o === 'l' ? 'l' : 'p', alt: str(m.alt, 300), ar: num(m.ar) || lib[m.id].ar }))
  })).filter(p => p.id && ID.test(p.id));
  const covers = (Array.isArray(d.covers) ? d.covers : []).slice(0, 40)
    .filter(c => c && ID.test(c.id) && num(c.fw))
    .map(c => {
      const o = { id: c.id, fw: Math.round(num(c.fw)), ar: num(c.ar) || 1.5, alt: str(c.alt, 300),
        pos: /^\d{1,3}% \d{1,3}%$/.test(c.pos || '') ? c.pos : '50% 50%',
        slot: ['dawn', 'day', 'dusk', 'night'].includes(c.slot) ? c.slot : 'day' };
      if (blobUrl(c.b)) o.b = blobUrl(c.b);
      return o;
    });
  const site = d.site && typeof d.site === 'object' ? Object.fromEntries(Object.entries(d.site).filter(([k, v]) => typeof v === 'string').map(([k, v]) => [k.slice(0, 40), v.slice(0, 2000)])) : {};
  return { v: 2, updated: new Date().toISOString(), projects, lib, covers, site };
}

async function read() {
  const r = await get(PATH, { access: 'public', useCache: false });
  if (!r || r.statusCode !== 200) return null;
  return JSON.parse(await new Response(r.stream).text());
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      if (!process.env.BLOB_READ_WRITE_TOKEN) return send(res, 200, { published: false });
      const fresh = req.query && req.query.fresh === '1';
      const d = await read();
      if (!d) return send(res, 200, { published: false });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', fresh ? 'no-store' : 'public, max-age=0, s-maxage=20, stale-while-revalidate=600');
      return res.end(JSON.stringify(d));
    } catch (e) {
      return send(res, 200, { published: false });
    }
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  if (!guard(req, res)) return;
  if (!process.env.BLOB_READ_WRITE_TOKEN) return send(res, 503, { error: 'Photo storage is not connected yet.' });
  const d = clean(await body(req));
  if (!d) return send(res, 400, { error: 'Nothing to publish.' });
  try {
    await put(PATH, JSON.stringify(d), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 });
    // Tidy storage: remove uploaded photos that are no longer used and are more than a day old.
    try {
      const used = new Set(Object.keys(d.lib));
      let cursor;
      const old = Date.now() - 86400000, gone = [];
      do {
        const r = await list({ prefix: 'img/', cursor, limit: 1000 });
        r.blobs.forEach(x => { const m = x.pathname.match(/^img\/([a-f0-9]{32})-\d+\.webp$/); if (m && !used.has(m[1]) && new Date(x.uploadedAt).getTime() < old) gone.push(x.url); });
        cursor = r.hasMore ? r.cursor : undefined;
      } while (cursor);
      if (gone.length) await del(gone);
    } catch (e) {}
    return send(res, 200, { ok: true, updated: d.updated });
  } catch (e) {
    return send(res, 500, { error: 'Publishing failed. Please try again.' });
  }
}
