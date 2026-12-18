// The PuppetMaster server's HTTP API, as the MCP server uses it. Everything goes through the running server (never its files),
// so its checks, its blob sync and the open editor pages all see the same thing.
//
// PUPPET_URL     where the server is (default http://localhost:8123)
// PUPPET_COOKIE  only when the server has Google sign-in on: the pm_session cookie of a signed-in browser ("pm_session=…")

export const BASE = (process.env.PUPPET_URL || 'http://localhost:8123').replace(/\/+$/, '');
export const COOKIE = (process.env.PUPPET_COOKIE || '').trim();

export async function api(path, { method = 'GET', body, raw = false } = {}) {
  const headers = {};
  if (COOKIE) headers.Cookie = COOKIE.includes('=') ? COOKIE : `pm_session=${COOKIE}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  } catch (e) {
    throw new Error(`The PuppetMaster server at ${BASE} is not answering (${e.cause?.code || e.message}). Start it with "node server.mjs" in the project folder, or set PUPPET_URL.`);
  }
  if (r.status === 401) throw new Error(`The server at ${BASE} needs a signed-in user. Sign in in a browser, then set PUPPET_COOKIE to its pm_session cookie.`);
  if (raw) return r;
  const text = await r.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok && ![409, 422].includes(r.status)) throw new Error(data?.error || `HTTP ${r.status} from ${path}`);
  return { status: r.status, data };
}
