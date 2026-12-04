// Makes the website's sizes from an uploaded original: WebP, quality 90, at the same widths as the rest of the site.
import sharp from 'sharp';
import crypto from 'node:crypto';
import { put, del } from '@vercel/blob';
import { guard, send, body } from './_lib.js';

export const config = { maxDuration: 60 };
const WW = [640, 1024, 1600, 2400, 3200, 3840];
const widths = fw => { const o = WW.filter(w => w < fw * 0.9); o.push(fw); return o; };

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  if (!guard(req, res)) return;
  const b = await body(req);
  let u;
  try { u = new URL(b && b.url); } catch { return send(res, 400, { error: 'Bad request.' }); }
  if (u.protocol !== 'https:' || !/\.public\.blob\.vercel-storage\.com$/.test(u.hostname) || !u.pathname.startsWith('/originals/'))
    return send(res, 400, { error: 'Bad request.' });
  const cover = !!(b && b.cover);
  try {
    const r = await fetch(u.href);
    if (!r.ok) throw new Error('Could not read the upload.');
    const input = Buffer.from(await r.arrayBuffer());
    const { data, info } = await sharp(input, { limitInputPixels: false })
      .rotate().toColourspace('srgb').flatten({ background: '#ffffff' }).removeAlpha()
      .raw().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height, ar = W / H, cap = cover ? 3840 : 3200;
    const fw = W >= H ? Math.min(W, cap) : Math.min(W, Math.round(cap * ar));
    const id = crypto.randomBytes(16).toString('hex');
    let base = '';
    for (const w of widths(fw)) {
      const out = await sharp(data, { raw: { width: W, height: H, channels: info.channels } })
        .resize({ width: w, kernel: 'lanczos3' })
        .webp({ quality: 90, smartSubsample: true, effort: 4 })
        .toBuffer();
      const p = await put(`img/${id}-${w}.webp`, out, {
        access: 'public', addRandomSuffix: false, contentType: 'image/webp', cacheControlMaxAge: 31536000
      });
      base = p.url.replace(/-\d+\.webp$/, '');
    }
    del(u.href).catch(() => {});
    return send(res, 200, { id, b: base, fw, ar: Math.round(ar * 10000) / 10000, w: W, h: H });
  } catch (e) {
    return send(res, 500, { error: 'This photo could not be prepared. Try a JPEG or PNG file.' });
  }
}
