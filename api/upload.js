// Gives the signed-in studio a short-lived token to send an original photo straight to storage.
import { handleUpload } from '@vercel/blob/client';
import { signedIn, sameOrigin, send, body } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
  const b = await body(req);
  if (!b) return send(res, 400, { error: 'Bad request.' });
  const generating = b.type === 'blob.generate-client-token';
  if (generating && (!sameOrigin(req) || !signedIn(req))) return send(res, 401, { error: 'Please sign in again.' });
  try {
    const out = await handleUpload({
      body: b,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^originals\/[a-z0-9-]+\.(jpe?g|png|webp|tiff?)$/i.test(pathname)) throw new Error('Unsupported file name.');
        return {
          allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/tiff'],
          maximumSizeInBytes: 150 * 1024 * 1024,
          addRandomSuffix: true,
          validUntil: Date.now() + 30 * 60 * 1000
        };
      },
      onUploadCompleted: async () => {}
    });
    return send(res, 200, out);
  } catch (e) {
    return send(res, 400, { error: (e && e.message) || 'Upload failed.' });
  }
}
