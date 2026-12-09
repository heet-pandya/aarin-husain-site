// GET: the content currently in the repository. POST: publish — one commit with the new photos and the
// updated page; Vercel then rebuilds the website automatically (about a minute).
import { guard, send, body, gh, BRANCH } from './_lib.js';

const ID = /^[a-z0-9-]{6,64}$/i;
const DATA = /(<script type="application\/json" id="data">)([\s\S]*?)(<\/script>)/;
const INDEX = 'public/index.html';

function clean(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.projects) || !d.lib || typeof d.lib !== 'object') return null;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const num = v => (typeof v === 'number' && isFinite(v) && v > 0 ? v : 0);
  // a tiny blurred preview shown while the photo loads
  const ph = v => (typeof v === 'string' && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]{20,1400}$/.test(v) ? v : '');
  const lib = {};
  for (const [k, L] of Object.entries(d.lib)) {
    if (!ID.test(k) || !L || typeof L !== 'object') continue;
    const fw = Math.round(num(L.fw)), ar = num(L.ar);
    if (fw && ar) {
      lib[k] = { fw, ar: Math.round(ar * 10000) / 10000 };
      const q = ph(L.q); if (q) lib[k].q = q;
      // the point that stays in view where a frame crops the photo (square tiles, Work covers)
      if (/^\d{1,3}% \d{1,3}%$/.test(L.fp || '') && L.fp !== '50% 50%') lib[k].fp = L.fp;
    }
  }
  const projects = d.projects.slice(0, 50).filter(p => p && ID.test(p.id || '')).map(p => {
    const o = {};
    for (const [k, v] of Object.entries(p)) {
      if (k === 'media') continue;
      if (typeof v === 'string') o[k] = v.slice(0, 2000);
      else if (Array.isArray(v) && v.every(x => typeof x === 'string')) o[k] = v.slice(0, 30).map(x => x.slice(0, 600));
    }
    o.media = (Array.isArray(p.media) ? p.media : []).slice(0, 500)
      .filter(m => m && ID.test(m.id || '') && lib[m.id])
      .map(m => ({ id: m.id, t: 'i', o: lib[m.id].ar >= 1.1 ? 'l' : 'p', alt: str(m.alt, 300), ar: lib[m.id].ar }));
    return o;
  });
  const covers = (Array.isArray(d.covers) ? d.covers : []).slice(0, 40)
    .filter(c => c && ID.test(c.id || '') && num(c.fw) && num(c.ar))
    .map(c => ({ id: c.id, fw: Math.round(num(c.fw)), ar: Math.round(num(c.ar) * 10000) / 10000, alt: str(c.alt, 300),
      pos: /^\d{1,3}% \d{1,3}%$/.test(c.pos || '') ? c.pos : '50% 50%',
      slot: ['dawn', 'day', 'dusk', 'night'].includes(c.slot) ? c.slot : 'day', ...(ph(c.q) ? { q: c.q } : {}) }));
  if (!covers.length) return null;
  const usedIds = new Set();
  projects.forEach(p => p.media.forEach(m => usedIds.add(m.id)));
  for (const k of Object.keys(lib)) if (!usedIds.has(k)) delete lib[k];
  const out = { ...d, projects, lib, covers };
  delete out._new; delete out.updated;
  // a marker Studio looks for on the live page to know when the update is live
  if (typeof d.rev === 'string' && /^[a-z0-9]{6,40}$/i.test(d.rev)) out.rev = d.rev; else delete out.rev;
  return out;
}
async function current() {
  const ref = await gh('/git/ref/heads/' + BRANCH);
  const head = ref.object.sha;
  const commit = await gh('/git/commits/' + head);
  const f = await gh('/contents/' + INDEX + '?ref=' + head);
  const html = Buffer.from(f.content || '', 'base64').toString('utf8');
  const m = html.match(DATA);
  if (!m) throw new Error('Page data not found.');
  return { head, tree: commit.tree.sha, html, data: JSON.parse(m[2].replace(/<\\\//g, '</')), when: commit.committer && commit.committer.date };
}

export default async function handler(req, res) {
  if (!(await guard(req, res))) return;
  if (!process.env.GITHUB_TOKEN) return send(res, 503, { error: 'Saving is not connected yet.' });
  try {
    if (req.method === 'GET') {
      const c = await current();
      return send(res, 200, { data: c.data, version: c.head, when: c.when });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
    const b = await body(req);
    const d = clean(b && b.data);
    if (!d) return send(res, 400, { error: 'Nothing to publish.' });
    const files = (Array.isArray(b.files) ? b.files : []).filter(f => f && /^img\/[a-f0-9]{32}-\d{2,4}\.webp$/.test(f.path || '') && /^[a-f0-9]{40}$/.test(f.sha || '') && (d.lib[f.path.slice(4, 36)] || d.covers.some(c => c.id === f.path.slice(4, 36))));
    for (let attempt = 0; attempt < 2; attempt++) {
      const c = await current();
      const json = JSON.stringify(d).replace(/<\//g, '<\\/');
      const html = c.html.replace(DATA, (all, a, _m, z) => a + json + z);
      const page = await gh('/git/blobs', { method: 'POST', body: JSON.stringify({ content: html, encoding: 'utf-8' }) });
      const entries = [{ path: INDEX, mode: '100644', type: 'blob', sha: page.sha }]
        .concat(files.map(f => ({ path: 'public/' + f.path, mode: '100644', type: 'blob', sha: f.sha })));
      // take photos that are no longer used off the site (they stay in the repository's history)
      const used = new Set(Object.keys(d.lib).concat(d.covers.map(x => x.id)));
      const tree = await gh('/git/trees/' + c.tree + '?recursive=1');
      (tree.tree || []).forEach(t => {
        const m = t.type === 'blob' && t.path.match(/^public\/img\/([a-f0-9]{32})-\d+\.webp$/);
        if (m && !used.has(m[1])) entries.push({ path: t.path, mode: '100644', type: 'blob', sha: null });
      });
      const nt = await gh('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: c.tree, tree: entries }) });
      const cm = await gh('/git/commits', { method: 'POST', body: JSON.stringify({ message: 'Studio: update photos', tree: nt.sha, parents: [c.head] }) });
      try {
        await gh('/git/refs/heads/' + BRANCH, { method: 'PATCH', body: JSON.stringify({ sha: cm.sha, force: false }) });
        return send(res, 200, { ok: true, version: cm.sha, when: new Date().toISOString() });
      } catch (e) {
        if (attempt === 1 || e.status !== 422) throw e;
      }
    }
  } catch (e) {
    return send(res, 502, { error: 'Publishing failed. Please try again in a minute.' });
  }
}
