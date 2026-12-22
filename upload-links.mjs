// Upload links: a short-lived, single-use address a file can be sent to without signing in, made for someone who is signed in.
// The MCP tool upload_asset hands one out, so Claude sends a file straight from disk with curl instead of writing it into a
// tool call as base64 (slow, and hopeless for a real picture).
//
//   make({ kind, name, show?, who }) → (show: the id of the show the art or sound is for)
//     { path: '/api/upload/<token>', expires: seconds }
//   take(req, res, pathname) → the API address to send the file on to ('/api/art?name=…'), or null when it has answered (refused)
//
// The token is signed (HMAC) and carries its kind, name, who it was made for and when it ends, so any server instance that shares
// SESSION_SECRET can check it. A link works until a file goes in through it (then it is spent) or it ends (UPLOAD_LINK_MINUTES).
import crypto from 'node:crypto';

const ROUTES = { art: '/api/art', sound: '/api/audio', font: '/api/fonts' };
export const UPLOAD_KINDS = Object.keys(ROUTES);
const MINUTES = 15;

export function createUploadLinks({ secret } = {}) {
  const key = secret || crypto.randomBytes(32).toString('hex'); // (without SESSION_SECRET: links end when the server restarts)
  const b64u = (b) => Buffer.from(b).toString('base64url');
  const mac = (body) => crypto.createHmac('sha256', key).update('upload\0' + body).digest();
  const spent = new Map(); // id → exp: links a file has gone in through (forgotten once they would have ended anyway)

  function make({ kind, name, show = '', who = '' }) {
    if (!ROUTES[kind]) throw Object.assign(new Error(`kind must be ${UPLOAD_KINDS.join(', ')}`), { status: 400 });
    const n = String(name || '').trim().slice(0, 80);
    if (!n) throw Object.assign(new Error('Give it a name.'), { status: 400 });
    const exp = Math.floor(Date.now() / 1000) + MINUTES * 60;
    const body = b64u(JSON.stringify({ id: b64u(crypto.randomBytes(12)), k: kind, n, ...(show ? { s: String(show).slice(0, 64) } : {}), who, exp }));
    return { path: `/api/upload/${body}.${b64u(mac(body))}`, expires: MINUTES * 60 };
  }

  function refuse(res, status, error) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ error }));
    return null;
  }

  function take(req, res, pathname) {
    if (req.method !== 'PUT' && req.method !== 'POST') return refuse(res, 405, 'Send the file with PUT or POST.');
    const [body, sig] = pathname.slice('/api/upload/'.length).split('.');
    const got = sig ? Buffer.from(sig, 'base64url') : Buffer.alloc(0), want = body ? mac(body) : Buffer.alloc(0);
    if (!body || got.length !== want.length || !crypto.timingSafeEqual(got, want)) return refuse(res, 403, 'That is not an upload link.');
    let t;
    try { t = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return refuse(res, 403, 'That is not an upload link.'); }
    const now = Date.now() / 1000;
    for (const [id, exp] of spent) if (exp < now) spent.delete(id);
    if (!(t.exp > now)) return refuse(res, 410, 'That upload link has ended: ask upload_asset for a new one.');
    if (spent.has(t.id)) return refuse(res, 410, 'That upload link has been used: ask upload_asset for a new one.');
    if (!ROUTES[t.k]) return refuse(res, 403, 'That is not an upload link.');
    res.on('finish', () => { if (res.statusCode < 300) spent.set(t.id, t.exp); }); // (a refused file leaves the link for another try)
    console.log(`[upload] ${t.k} "${t.n}" through a link${t.who ? ` for ${t.who}` : ''}`);
    req.method = 'POST';
    return `${ROUTES[t.k]}?name=${encodeURIComponent(t.n)}${t.s ? `&show=${encodeURIComponent(t.s)}` : ''}`;
  }

  return { make, take };
}
