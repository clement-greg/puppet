// Sign-in with Google. The login page (login.html) shows Google's button; Google hands it an ID token, which the
// server checks (signature against Google's published keys, issuer, audience, expiry, verified email) and turns into
// a session: a signed, HttpOnly cookie, so it goes with every request, the <img>, <audio> and <video> ones included.
// A session lasts 30 days and slides forward while it is used.
//
// On only when GOOGLE_CLIENT_ID is set. ALLOWED_EMAILS (optional, comma-separated; an entry starting with @ is a whole
// domain) limits who may sign in; empty lets any Google account in. SESSION_SECRET signs the cookies: set it where
// the server restarts (else everyone signs in again after each restart).
import crypto from 'node:crypto';

const COOKIE = 'pm_session';
const MAX_AGE = 30 * 24 * 3600; // seconds
const RENEW_AFTER = 24 * 3600; // re-issue a session at most once a day while it is used
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const fromB64u = (s) => Buffer.from(s, 'base64url');

export function createAuth() {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const enabled = !!clientId;
  const allowed = (process.env.ALLOWED_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  let secret = (process.env.SESSION_SECRET || '').trim();
  if (enabled && !secret) {
    secret = crypto.randomBytes(32).toString('hex');
    console.warn('[auth] SESSION_SECRET is not set: sessions end when the server restarts');
  }
  const mac = (s) => crypto.createHmac('sha256', secret).update(s).digest();

  // ---- the MCP endpoint's tools call this server's own API over 127.0.0.1, as the person who signed in to Claude: with this key ----
  const internalKey = crypto.randomBytes(32).toString('hex'); // (new each start; never leaves this process but to its own headless browser)
  const loopback = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  function internalUser(req) {
    const k = String(req.headers['x-puppet-internal'] || '');
    if (!k || k.length !== internalKey.length || !loopback(req) || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(internalKey))) return null;
    const email = String(req.headers['x-puppet-as'] || '').toLowerCase();
    return email && mayEnter(email) ? { email, name: '', internal: true } : null;
  }

  // ---- signed tokens for OAuth (see oauth.mjs): base64url(JSON).base64url(HMAC of kind + body); exp in seconds, if any ----
  function sign(kind, obj) {
    const body = b64u(JSON.stringify(obj));
    return `${body}.${b64u(crypto.createHmac('sha256', secret).update(kind + '\0' + body).digest())}`;
  }
  function verify(kind, token) {
    const [body, sig] = String(token || '').split('.');
    if (!body || !sig || !secret) return null;
    const want = crypto.createHmac('sha256', secret).update(kind + '\0' + body).digest(), got = fromB64u(sig);
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
    try {
      const o = JSON.parse(fromB64u(body));
      return o.exp && o.exp < Date.now() / 1000 ? null : o;
    } catch { return null; }
  }

  // ---- Google's signing keys, kept as long as Google says they may be ----
  let keys = null, keysUntil = 0;
  async function googleKey(kid) {
    if (!keys || Date.now() > keysUntil || !keys.has(kid)) {
      const r = await fetch('https://www.googleapis.com/oauth2/v3/certs');
      if (!r.ok) throw new Error(`Google keys: HTTP ${r.status}`);
      const { keys: list = [] } = await r.json();
      keys = new Map(list.map((k) => [k.kid, crypto.createPublicKey({ key: k, format: 'jwk' })]));
      keysUntil = Date.now() + 1000 * (+/max-age=(\d+)/.exec(r.headers.get('cache-control') || '')?.[1] || 3600);
    }
    return keys.get(kid);
  }

  /** The person a Google ID token is for, or throws. */
  async function verifyGoogle(credential) {
    const parts = String(credential || '').split('.');
    if (parts.length !== 3) throw new Error('not a token');
    const head = JSON.parse(fromB64u(parts[0]));
    const claims = JSON.parse(fromB64u(parts[1]));
    if (head.alg !== 'RS256') throw new Error('unexpected algorithm');
    const key = await googleKey(head.kid);
    if (!key) throw new Error('unknown signing key');
    if (!crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, fromB64u(parts[2]))) throw new Error('bad signature');
    const now = Date.now() / 1000;
    if (!ISSUERS.has(claims.iss)) throw new Error('wrong issuer');
    if (claims.aud !== clientId) throw new Error('token is for another app');
    if (!(claims.exp > now - 60)) throw new Error('token expired');
    if (!claims.email || claims.email_verified === false || claims.email_verified === 'false') throw new Error('email not verified');
    return { email: String(claims.email).toLowerCase(), name: claims.name || '', picture: claims.picture || '' };
  }

  const mayEnter = (email) => !allowed.length || allowed.some((a) => (a.startsWith('@') ? email.endsWith(a) : email === a));

  // ---- the session cookie: base64url(JSON).base64url(HMAC) ----
  function issue(user) {
    const body = b64u(JSON.stringify({ ...user, iat: Math.floor(Date.now() / 1000) }));
    return `${body}.${b64u(mac(body))}`;
  }
  function read(value) {
    const [body, sig] = String(value || '').split('.');
    if (!body || !sig) return null;
    const want = mac(body), got = fromB64u(sig);
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
    try {
      const s = JSON.parse(fromB64u(body));
      if (!(s.iat > Date.now() / 1000 - MAX_AGE) || !mayEnter(s.email)) return null;
      return s;
    } catch { return null; }
  }
  const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, v.join('=')]));
  const secure = (req) => req.socket.encrypted || String(req.headers['x-forwarded-proto'] || '').startsWith('https') || !!req.headers['x-arr-ssl'];
  const cookieFor = (req, value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure(req) ? '; Secure' : ''}`;

  /** The signed-in person for a request (renewing their cookie when due), or null. Always someone when sign-in is off. */
  function user(req, res) {
    if (!enabled) return { email: '', name: '', local: true };
    const inside = internalUser(req);
    if (inside) return inside;
    const s = read(cookies(req)[COOKIE]);
    if (s && s.iat < Date.now() / 1000 - RENEW_AFTER) res.setHeader('Set-Cookie', cookieFor(req, issue({ email: s.email, name: s.name, picture: s.picture }), MAX_AGE));
    return s;
  }

  /** The pages and calls anyone may reach: the login page and the sign-in calls. */
  const isPublic = (pathname) => pathname === '/login' || pathname === '/login.html' || pathname === '/favicon.svg' || pathname.startsWith('/api/auth/');

  /** Handle /api/auth/*. Returns true if it answered. */
  async function handle(req, res, pathname, readBody, json) {
    if (pathname === '/api/auth/config' && req.method === 'GET') return json(res, 200, { enabled, clientId }), true;
    if (pathname === '/api/auth/me' && req.method === 'GET') {
      const u = user(req, res);
      return json(res, u ? 200 : 401, u ? { email: u.email, name: u.name, picture: u.picture, enabled } : { error: 'Not signed in' }), true;
    }
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      if (!enabled) return json(res, 404, { error: 'Sign-in is not set up' }), true;
      let who;
      try { who = await verifyGoogle(JSON.parse((await readBody(req)) || '{}').credential); } catch (e) {
        console.warn(`[auth] sign-in refused: ${e.message}`);
        return json(res, 401, { error: 'That Google sign-in could not be checked. Try again.' }), true;
      }
      if (!mayEnter(who.email)) {
        console.warn(`[auth] ${who.email} is not on ALLOWED_EMAILS`);
        return json(res, 403, { error: `${who.email} is not allowed to use this PuppetMaster.` }), true;
      }
      res.setHeader('Set-Cookie', cookieFor(req, issue(who), MAX_AGE));
      console.log(`[auth] ${who.email} signed in`);
      return json(res, 200, who), true;
    }
    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      res.setHeader('Set-Cookie', cookieFor(req, '', 0));
      return json(res, 200, { ok: true }), true;
    }
    return false;
  }

  /** Turn away a request from someone not signed in: pages go to the login page, everything else gets 401. Returns true if it did. */
  function gate(req, res, pathname) {
    if (!enabled || isPublic(pathname) || user(req, res)) return false;
    const page = req.method === 'GET' && (pathname === '/' || pathname.endsWith('.html') || /text\/html/.test(req.headers.accept || ''));
    if (page) {
      res.writeHead(302, { Location: '/login?next=' + encodeURIComponent(req.url), 'Cache-Control': 'no-store' }).end();
    } else {
      res.writeHead(401, { 'Content-Type': 'application/json', 'X-Auth-Required': '1' }).end(JSON.stringify({ error: 'Sign in first' }));
    }
    return true;
  }

  return { enabled, gate, handle, user, mayEnter, secure, sign, verify, internalKey };
}
