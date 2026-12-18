// OAuth 2.1 for the MCP endpoint (/mcp), so Claude (claude.ai, Claude Desktop, Claude Code) can connect as someone who signed in here.
// The MCP authorization spec: this server is both the protected resource (/mcp) and its authorization server, and signing in is the
// app's own Google sign-in (auth.mjs). Only on when sign-in is (GOOGLE_CLIENT_ID); without it /mcp is open, like the rest of the app.
//
//   GET  /.well-known/oauth-protected-resource[/mcp]  where to get a token for /mcp (RFC 9728)
//   GET  /.well-known/oauth-authorization-server      this server's endpoints (RFC 8414)
//   POST /oauth/register    dynamic client registration (RFC 7591): public clients, PKCE, no secret
//   GET  /oauth/authorize   signs the person in (the login page) and asks them to allow the app; POST: their answer
//   POST /oauth/token       authorization_code (with the PKCE verifier) and refresh_token grants
//
// Nothing is stored: client ids, authorization codes, access tokens and refresh tokens are signed with SESSION_SECRET (auth.sign), so a
// restart doesn't disconnect anyone and any instance can answer. (A code is good for a minute, once per instance; PKCE makes it useless
// to anyone but the app that asked for it.) Changing SESSION_SECRET disconnects everyone; taking someone off
// ALLOWED_EMAILS shuts them out at once (every request checks). PUBLIC_URL (optional) is this site's address, if the Host header isn't it.

import crypto from 'node:crypto';

const ACCESS_TTL = 3600; // s
const REFRESH_TTL = 30 * 24 * 3600;
const CODE_TTL = 60; // s
const CONSENT_TTL = 10 * 60;
const SCOPE = 'puppetmaster';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shortHash = (s) => crypto.createHash('sha256').update(String(s)).digest('base64url').slice(0, 22);

/** May a client send people back here? https anywhere, or http only to this computer (Claude Code's local callback). */
function goodRedirect(u) {
  try {
    const x = new URL(u);
    if (x.hash) return false;
    if (x.protocol === 'https:') return true;
    return x.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname);
  } catch { return false; }
}

export function createOAuth({ auth, readBody }) {
  const used = new Map(); // a code's jti → when it expires: each code is taken once
  const sweep = () => { const now = Date.now() / 1000; for (const [k, exp] of used) if (exp < now) used.delete(k); };

  const base = (req) => (process.env.PUBLIC_URL || `${auth.secure(req) ? 'https' : 'http'}://${req.headers['x-forwarded-host'] || req.headers.host}`).replace(/\/+$/, '');
  const resourceOf = (req) => base(req) + '/mcp';
  const send = (res, status, obj, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(obj)); };
  const oauthError = (res, status, error, error_description) => send(res, status, { error, error_description });
  const page = (res, status, title, body) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'" });
    res.end(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} – PuppetMaster</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f7f7f5;color:#2b1d12;font:16px/1.45 system-ui,sans-serif}
main{background:#fff;border:1px solid #e2e2de;border-radius:12px;padding:28px 32px;max-width:440px;box-shadow:0 6px 24px #0001}
h1{font-size:20px;margin:0 0 12px}p{margin:0 0 12px}.muted{color:#8a7563;font-size:14px}.row{display:flex;gap:10px;justify-content:flex-end;margin-top:20px}
button{font:inherit;padding:8px 18px;border-radius:8px;border:1px solid #e2e2de;background:#fff;cursor:pointer}button.primary{background:#ec7c23;border-color:#ec7c23;color:#fff;font-weight:600}
code{background:#f4efe8;padding:1px 5px;border-radius:4px}</style></head><body><main>${body}</main></body></html>`);
  };

  /** The client an id stands for (its id is its own signed registration), or null. */
  const clientOf = (id) => { const c = auth.verify('client', id); return c && Array.isArray(c.r) ? c : null; };

  // ---- metadata ----
  function protectedResource(req, res) {
    send(res, 200, { resource: resourceOf(req), authorization_servers: [base(req)], bearer_methods_supported: ['header'], scopes_supported: [SCOPE], resource_name: 'PuppetMaster' }, { 'Access-Control-Allow-Origin': '*' });
  }
  function serverMetadata(req, res) {
    const b = base(req);
    send(res, 200, {
      issuer: b, authorization_endpoint: `${b}/oauth/authorize`, token_endpoint: `${b}/oauth/token`, registration_endpoint: `${b}/oauth/register`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'], scopes_supported: [SCOPE], service_documentation: `${b}/docs/MCP.md`,
    }, { 'Access-Control-Allow-Origin': '*' });
  }

  // ---- registration ----
  async function register(req, res) {
    let m;
    try { m = JSON.parse((await readBody(req)) || '{}'); } catch { return oauthError(res, 400, 'invalid_client_metadata', 'The body must be JSON.'); }
    const uris = Array.isArray(m.redirect_uris) ? m.redirect_uris.map(String) : [];
    if (!uris.length || uris.length > 10 || !uris.every(goodRedirect)) return oauthError(res, 400, 'invalid_redirect_uri', 'redirect_uris must be 1 to 10 https URLs (or http on localhost).');
    if (m.token_endpoint_auth_method && m.token_endpoint_auth_method !== 'none') return oauthError(res, 400, 'invalid_client_metadata', 'Only public clients (token_endpoint_auth_method "none", with PKCE) are supported.');
    const name = String(m.client_name || '').replace(/[\x00-\x1f]/g, '').slice(0, 80) || 'An MCP client';
    const iat = Math.floor(Date.now() / 1000);
    const client_id = auth.sign('client', { r: uris, n: name, iat });
    console.log(`[oauth] registered "${name}" → ${uris.map((u) => new URL(u).host).join(', ')}`);
    send(res, 201, { client_id, client_id_issued_at: iat, client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] });
  }

  // ---- authorize: sign in, then allow ----
  /** The request's parameters checked: { p, client } or { fail: [status, message] } (shown here, never sent to an unchecked redirect_uri). */
  function checkAuthorize(req, p) {
    const client = clientOf(p.client_id);
    if (!client) return { fail: [400, 'This app is not registered here (its client_id is unknown or was made with another key). Remove the connector and add it again.'] };
    if (!client.r.includes(p.redirect_uri)) return { fail: [400, 'This app asked to be sent back to an address it did not register.'] };
    return { client };
  }
  const back = (res, redirect, params) => {
    const u = new URL(redirect);
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v);
    res.writeHead(302, { Location: u.toString(), 'Cache-Control': 'no-store' }).end();
  };

  async function authorize(req, res, searchParams) {
    const post = req.method === 'POST';
    const p = post ? Object.fromEntries(new URLSearchParams(await readBody(req))) : Object.fromEntries(searchParams);
    const { client, fail } = checkAuthorize(req, p);
    if (fail) return page(res, fail[0], 'Can\'t connect', `<h1>Can't connect</h1><p>${esc(fail[1])}</p>`);
    const err = (error, desc) => back(res, p.redirect_uri, { error, error_description: desc, state: p.state, iss: base(req) });
    if (p.response_type !== 'code') return err('unsupported_response_type', 'Only response_type=code is supported.');
    if (!p.code_challenge || p.code_challenge_method !== 'S256') return err('invalid_request', 'PKCE with code_challenge_method S256 is required.');
    if (p.resource && p.resource.replace(/\/+$/, '') !== resourceOf(req) && p.resource.replace(/\/+$/, '') !== base(req)) return err('invalid_target', `This server only gives tokens for ${resourceOf(req)}.`);

    const who = auth.user(req, res);
    if (!who) { // to the login page, and back here once signed in
      if (post) return page(res, 401, 'Signed out', '<h1>You were signed out</h1><p>Go back to Claude and connect again.</p>');
      res.writeHead(302, { Location: '/login?next=' + encodeURIComponent(req.url), 'Cache-Control': 'no-store' }).end();
      return;
    }
    const ask = { cid: shortHash(p.client_id), red: p.redirect_uri, ch: p.code_challenge, st: p.state || '', email: who.email };
    if (!post) {
      const token = auth.sign('consent', { ...ask, exp: Math.floor(Date.now() / 1000) + CONSENT_TTL });
      const hidden = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource']
        .filter((k) => p[k] != null).map((k) => `<input type="hidden" name="${k}" value="${esc(p[k])}">`).join('');
      return page(res, 200, 'Connect', `<h1>Connect ${esc(client.n)} to PuppetMaster?</h1>
<p>It will be able to <strong>make and install puppets</strong> and <strong>read and change the shows</strong> here, as <code>${esc(who.email)}</code>.</p>
<p class="muted">You'll be sent back to <code>${esc(new URL(p.redirect_uri).host)}</code>. Only allow it if you just asked Claude to connect.</p>
<form method="post" action="/oauth/authorize">${hidden}<input type="hidden" name="consent" value="${esc(token)}">
<div class="row"><button name="answer" value="deny">Cancel</button><button class="primary" name="answer" value="allow" autofocus>Allow</button></div></form>`);
    }
    // the answer: the consent token must be the one shown to this person for exactly this request
    const c = auth.verify('consent', p.consent);
    if (!c || Object.keys(ask).some((k) => c[k] !== ask[k])) return page(res, 400, 'Try again', '<h1>That took too long</h1><p>Go back to Claude and connect again.</p>');
    if (p.answer !== 'allow') return err('access_denied', 'The person said no.');
    const code = auth.sign('code', { jti: b64u(crypto.randomBytes(12)), cid: shortHash(p.client_id), redirect: p.redirect_uri, challenge: p.code_challenge, email: who.email, name: who.name || '', resource: resourceOf(req), exp: Math.floor(Date.now() / 1000) + CODE_TTL });
    console.log(`[oauth] ${who.email} allowed "${client.n}"`);
    back(res, p.redirect_uri, { code, state: p.state, iss: base(req) });
  }

  // ---- token ----
  function tokens(req, { email, name, cid, resource }) {
    const now = Math.floor(Date.now() / 1000), c = shortHash(cid);
    return {
      access_token: auth.sign('access', { sub: email, name, cid: c, aud: resource, exp: now + ACCESS_TTL }),
      token_type: 'Bearer', expires_in: ACCESS_TTL, scope: SCOPE,
      refresh_token: auth.sign('refresh', { sub: email, name, cid: c, aud: resource, exp: now + REFRESH_TTL }),
    };
  }
  async function token(req, res) {
    const raw = await readBody(req);
    let p;
    try { p = /json/.test(req.headers['content-type'] || '') ? JSON.parse(raw || '{}') : Object.fromEntries(new URLSearchParams(raw)); } catch { return oauthError(res, 400, 'invalid_request', 'Unreadable body.'); }
    if (!clientOf(p.client_id)) return oauthError(res, 401, 'invalid_client', 'Unknown client_id: register again.');
    if (p.grant_type === 'authorization_code') {
      sweep();
      const c = auth.verify('code', p.code);
      if (!c || used.has(c.jti) || c.cid !== shortHash(p.client_id) || c.redirect !== p.redirect_uri) return oauthError(res, 400, 'invalid_grant', 'The code is wrong, used or expired.');
      used.set(c.jti, c.exp); // (once only, even if the verifier is wrong)
      const hash = b64u(crypto.createHash('sha256').update(String(p.code_verifier || '')).digest());
      if (hash !== c.challenge) return oauthError(res, 400, 'invalid_grant', 'The code_verifier does not match.');
      if (!auth.mayEnter(c.email)) return oauthError(res, 400, 'invalid_grant', 'That person may no longer sign in here.');
      return send(res, 200, tokens(req, { email: c.email, name: c.name, cid: p.client_id, resource: c.resource }));
    }
    if (p.grant_type === 'refresh_token') {
      const r = auth.verify('refresh', p.refresh_token);
      if (!r || r.cid !== shortHash(p.client_id)) return oauthError(res, 400, 'invalid_grant', 'The refresh token is wrong or expired: connect again.');
      if (!auth.mayEnter(r.sub)) return oauthError(res, 400, 'invalid_grant', 'That person may no longer sign in here.');
      return send(res, 200, tokens(req, { email: r.sub, name: r.name, cid: p.client_id, resource: r.aud }));
    }
    oauthError(res, 400, 'unsupported_grant_type', 'Use authorization_code or refresh_token.');
  }

  return {
    /** Answer an OAuth request. Returns true if it did. */
    async handle(req, res, pathname, searchParams) {
      if (!auth.enabled) return false;
      if (req.method === 'GET' && (pathname === '/.well-known/oauth-protected-resource' || pathname === '/.well-known/oauth-protected-resource/mcp')) return protectedResource(req, res), true;
      if (req.method === 'GET' && (pathname === '/.well-known/oauth-authorization-server' || pathname === '/.well-known/oauth-authorization-server/mcp')) return serverMetadata(req, res), true;
      if (req.method === 'POST' && pathname === '/oauth/register') return await register(req, res), true;
      if (pathname === '/oauth/authorize' && (req.method === 'GET' || req.method === 'POST')) return await authorize(req, res, searchParams), true;
      if (req.method === 'POST' && pathname === '/oauth/token') return await token(req, res), true;
      return false;
    },
    /** The person an access token on the request is for, or null. */
    bearer(req) {
      const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
      const t = m && auth.verify('access', m[1]);
      return t && t.aud === resourceOf(req) && auth.mayEnter(t.sub) ? { email: t.sub, name: t.name || '' } : null;
    },
    /** 401 for /mcp without a good token: says where to get one. */
    /** This site's address as people reach it (PUBLIC_URL, or from the request's host). */
    base,
    challenge(req, res) {
      res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'WWW-Authenticate': `Bearer resource_metadata="${base(req)}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"` });
      res.end(JSON.stringify({ error: 'invalid_token', error_description: 'Connect with OAuth: see the resource_metadata in WWW-Authenticate.' }));
    },
  };
}
