// A stand-in for Azure Blob Storage, for the tests: the calls blob-store.mjs makes, with signatures checked and If-Match / If-None-Match kept to.
import http from 'node:http';
import crypto from 'node:crypto';

export const ACCOUNT = 'testaccount', KEY = Buffer.from('a key only for tests').toString('base64'), CONTAINER = 'files';

export async function fakeAzure({ pageSize = 5000 } = {}) {
  const blobs = new Map(); // name → { body, etag, meta, modified }
  let n = 0;
  const az = {
    blobs, log: [],
    fault: null, // (method, name) => 'down' (503) | 'lost' (does it, but the answer never comes) | 'forbidden' | a number of ms to wait | null
    set(name, body, { modified = Date.now(), meta = {} } = {}) { const etag = `0x8D${(++n).toString(16).toUpperCase()}`; blobs.set(name, { body: Buffer.from(body), etag, meta, modified }); return etag; },
    text: (name) => blobs.get(name)?.body.toString('utf8'),
    json: (name) => JSON.parse(az.text(name)),
    names: (prefix = '') => [...blobs.keys()].filter((x) => x.startsWith(prefix)).sort(),
  };
  const signed = (req, url) => {
    const h = req.headers, xms = Object.keys(h).filter((k) => k.startsWith('x-ms-')).sort().map((k) => `${k}:${h[k]}\n`).join('');
    const query = [...url.searchParams].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `\n${k}:${v}`).join('');
    const length = h['content-length'] && h['content-length'] !== '0' ? h['content-length'] : '';
    const s = `${req.method}\n${h['content-encoding'] || ''}\n${h['content-language'] || ''}\n${length}\n${h['content-md5'] || ''}\n${h['content-type'] || ''}\n${h.date || ''}\n${h['if-modified-since'] || ''}\n${h['if-match'] || ''}\n${h['if-none-match'] || ''}\n${h['if-unmodified-since'] || ''}\n${h.range || ''}\n${xms}/${ACCOUNT}${url.pathname}${query}`;
    return h.authorization === `SharedKey ${ACCOUNT}:${crypto.createHmac('sha256', Buffer.from(KEY, 'base64')).update(s, 'utf8').digest('base64')}`;
  };
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    try { for await (const c of req) chunks.push(c); } catch { return; }
    const url = new URL(req.url, 'http://x'), parts = url.pathname.split('/').slice(1).map(decodeURIComponent), name = parts.slice(2).join('/'), body = Buffer.concat(chunks);
    const answer = (status, headers = {}, data = '') => { res.writeHead(status, headers); res.end(req.method === 'HEAD' ? undefined : data); };
    if (!signed(req, url)) return answer(403, {}, '<Error><Message>Signature did not match</Message></Error>');
    az.log.push(`${req.method} ${name}`);
    const fault = az.fault?.(req.method, name);
    if (fault === 'down') return answer(503);
    if (fault === 'forbidden') return answer(403);
    if (typeof fault === 'number') await new Promise((r) => setTimeout(r, fault));
    const done = (...a) => (fault === 'lost' ? req.socket.destroy() : answer(...a));
    const b = blobs.get(name), headers = (x) => ({ ETag: `"${x.etag}"`, 'Last-Modified': new Date(x.modified).toUTCString(), 'Content-Length': x.body.length, ...Object.fromEntries(Object.entries(x.meta).map(([k, v]) => [`x-ms-meta-${k}`, v])) });
    if (!name) {
      const all = az.names(), from = +(url.searchParams.get('marker') || 0), page = all.slice(from, from + pageSize), next = from + pageSize < all.length ? from + pageSize : '';
      return done(200, {}, `<?xml version="1.0"?><EnumerationResults><Blobs>${page.map((x) => { const v = blobs.get(x); return `<Blob><Name>${esc(x)}</Name><Properties><Last-Modified>${new Date(v.modified).toUTCString()}</Last-Modified><Etag>${v.etag}</Etag><Content-Length>${v.body.length}</Content-Length><Content-MD5>${crypto.createHash('md5').update(v.body).digest('base64')}</Content-MD5></Properties><Metadata>${Object.entries(v.meta).map(([k, m]) => `<${k}>${esc(m)}</${k}>`).join('')}</Metadata></Blob>`; }).join('')}</Blobs><NextMarker>${next}</NextMarker></EnumerationResults>`);
    }
    if (req.method === 'GET' || req.method === 'HEAD') return b ? done(200, headers(b), b.body) : done(404);
    if (req.headers['if-none-match'] === '*' && b) return done(409, {}, '<Error><Message>The specified blob already exists.</Message></Error>');
    if (req.headers['if-match'] && req.headers['if-match'] !== `"${b?.etag}"`) return done(b || req.method === 'PUT' ? 412 : 404);
    if (req.method === 'PUT') {
      const etag = az.set(name, body, { meta: Object.fromEntries(Object.entries(req.headers).filter(([k]) => k.startsWith('x-ms-meta-')).map(([k, v]) => [k.slice(10), v])) });
      return done(201, { ETag: `"${etag}"` });
    }
    if (req.method === 'DELETE') { if (!b) return done(404); blobs.delete(name); return done(202); }
    answer(400);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  az.env = { STORAGE_ACCOUNT_NAME: ACCOUNT, STORAGE_ACCOUNT_KEY: KEY, STORAGE_CONTAINER_NAME: CONTAINER, STORAGE_ENDPOINT: `http://127.0.0.1:${server.address().port}/${ACCOUNT}` };
  az.stop = () => { server.closeAllConnections(); server.close(); };
  return az;
}
