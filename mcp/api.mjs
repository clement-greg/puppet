// The PuppetMaster server's HTTP API, as the MCP tools use it. Everything goes through the running server (never its files),
// so its checks, its blob sync and the open editor pages all see the same thing.
//
// createApi({ base, headers }) → api(path, { method, body, raw })
//   Over stdio (mcp/server.mjs) base is PUPPET_URL and headers carry PUPPET_COOKIE; inside server.mjs (the remote /mcp endpoint)
//   base is the server itself on 127.0.0.1 and headers carry its internal key and who is asking (see auth.mjs).

export function createApi({ base, headers = {} }) {
  base = String(base).replace(/\/+$/, '');
  async function api(path, { method = 'GET', body, raw = false } = {}) {
    const h = { 'X-Page': 'mcp', ...headers }; // (the server tells open editors a change came from here: they say "Claude added …")
    const bytes = body instanceof Uint8Array; // (a file's bytes, e.g. an upload: sent as they are)
    if (body !== undefined) h['Content-Type'] = bytes ? 'application/octet-stream' : 'application/json';
    let r;
    try {
      r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : bytes || typeof body === 'string' ? body : JSON.stringify(body) });
    } catch (e) {
      throw new Error(`The PuppetMaster server at ${base} is not answering (${e.cause?.code || e.message}). Start it with "node server.mjs" in the project folder, or set PUPPET_URL.`);
    }
    if (r.status === 401) throw new Error(`The server at ${base} needs a signed-in user. Sign in in a browser, then set PUPPET_COOKIE to its pm_session cookie.`);
    if (raw) return r;
    const text = await r.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!r.ok && ![409, 422].includes(r.status)) throw new Error(data?.error || `HTTP ${r.status} from ${path}`);
    return { status: r.status, data };
  }
  api.base = base;
  api.headers = headers;
  return api;
}
