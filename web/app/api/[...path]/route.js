import { handle, Problem } from '../../../lib/api.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COOKIE = 'ghanti';
const reply = (status, data, extra = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...extra } });

async function serve(req, { params }) {
  try {
    const host = req.headers.get('host') ?? '';
    const method = req.method;
    let body = {};
    if (method === 'POST') {
      // Only this app's own pages may send changes.
      const from = req.headers.get('origin');
      if (from && URL.parse(from)?.host !== host) return reply(403, { error: 'Open the app itself to do this.' });
      if (!req.headers.get('content-type')?.startsWith('application/json')) return reply(415, { error: 'Send JSON.' });
      const raw = await req.text();
      if (raw.length > 1_500_000) return reply(413, { error: 'File or message is too large (max 1.5 MB).' });
      try {
        body = JSON.parse(raw);
      } catch {}
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(400, { error: 'Send JSON.' });
    }
    const token = req.headers.get('cookie')?.match(/(?:^|;\s*)ghanti=([\w-]+)/)?.[1];
    const out = await handle({
      method,
      path: (await params).path.join('/'),
      body,
      token,
      ip: req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim(),
      // A server you run yourself with the built-in database needs no setup key.
      local: !process.env.DATABASE_URL,
    });
    const headers = {};
    if (out.token !== undefined) {
      const secure = req.headers.get('x-forwarded-proto') === 'https' ? '; Secure' : '';
      headers['Set-Cookie'] = `${COOKIE}=${out.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${out.token ? 2592000 : 0}${secure}`;
    }
    return reply(200, out.data, headers);
  } catch (e) {
    if (e instanceof Problem) return reply(e.status, { error: e.message });
    console.error(e);
    return reply(500, { error: 'Something broke on the server. Try again.' });
  }
}

export { serve as GET, serve as POST };
