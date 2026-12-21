// The MCP endpoint over HTTP (the Streamable HTTP transport), inside server.mjs: POST /mcp with one JSON-RPC message, answered with JSON.
// Stateless: no sessions and no server-to-client stream (GET /mcp is 405), which the transport allows, so it survives restarts and
// scales like the rest of the app.
//
// Who is asking: with sign-in on, an OAuth access token (oauth.mjs), else a 401 that tells Claude where to sign in. With sign-in off
// (on your own computer) anyone who can reach the server may, like the rest of the app; then a browser page on another site is turned
// away by its Origin.
// The tools (mcp/tools.mjs) call this server's own API over 127.0.0.1 as that person, with the internal key (auth.mjs), so the API's
// checks, blob sync and the open editor pages all work as they do for the web app.

import { createHandler } from './protocol.mjs';
import { createApi } from './api.mjs';
import { createTools } from './tools.mjs';
import { canRender, installChromium, renderOffered } from './render.mjs';

const MAX_BODY = 12 * 1024 * 1024; // (a puppet's drawing can be up to 10 MB)

export function createMcpHttp({ auth, oauth, port, readRaw }) { // port(): the loopback port the tools call the API on
  const installing = installChromium(); // (on Azure App Service only: in the background; see render.mjs)
  console.log(`[mcp] /mcp is on${auth.enabled ? ' (OAuth)' : ' (no sign-in)'}; render_puppet and render_scene ${canRender() ? 'on' : installing ? 'on once a browser is installed' : 'off: no browser to draw with (see PUPPET_CHROME)'}`);
  const json = (res, status, obj, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };

  /** A page in a browser on another site may not use it (DNS rebinding, cross-site posts). Claude's servers send no Origin. */
  function originOk(req) {
    const o = req.headers.origin;
    if (!o) return true;
    try { return new URL(o).host === (req.headers['x-forwarded-host'] || req.headers.host); } catch { return false; }
  }

  return async function handle(req, res) {
    if (!originOk(req)) return json(res, 403, { error: 'Not from this site' });
    let who;
    if (auth.enabled) {
      who = oauth.bearer(req);
      if (!who) return oauth.challenge(req, res);
    } else who = { email: 'local', name: '' };
    if (req.method !== 'POST') return json(res, 405, { error: 'POST JSON-RPC messages here' }, { Allow: 'POST' });

    let msg;
    try { msg = JSON.parse((await readRaw(req, MAX_BODY)).toString('utf8')); } catch (e) {
      return json(res, e.status || 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: e.status ? e.message : 'Parse error' } });
    }
    const api = createApi({
      base: `http://127.0.0.1:${port()}`,
      headers: auth.enabled ? { 'X-Puppet-Internal': auth.internalKey, 'X-Puppet-As': who.email } : {},
    });
    const handleMsg = createHandler(createTools({ api, render: renderOffered(), site: oauth.base(req) })); // (not the internal address the tools call)
    const one = async (m) => {
      if (m?.method === 'tools/call') console.log(`[mcp] ${who.email} → ${m.params?.name}`);
      return handleMsg(m);
    };
    // (one message per request since 2025-06-18; a batch from an older client is answered as one)
    const out = Array.isArray(msg) ? (await Promise.all(msg.map(one))).filter(Boolean) : await one(msg);
    if (!out || (Array.isArray(out) && !out.length)) return json(res, 202, undefined); // notifications and responses: accepted, nothing to say
    json(res, 200, out);
  };
}
