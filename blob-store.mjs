// Azure Blob Storage as the lasting copy of what the server saves (shows, settings, art, audio, fonts, the voice cache,
// installed puppets). The folders beside the server stay the working copy: everything still reads and writes them,
// and each change is copied to the container in the background. At start, before anything reads them, the folders are
// filled from the container, so a deploy (which replaces the app's folder) loses nothing.
//
// No dependencies: the Blob REST API with Shared Key signing. Off (every call does nothing) unless
// STORAGE_ACCOUNT_NAME, STORAGE_ACCOUNT_KEY and STORAGE_CONTAINER_NAME are set.
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import crypto from 'node:crypto';

const VERSION = '2021-08-06';

/** Files that are only ever half-written work: never copied. */
const scratch = (name) => /(^|\/)\.(upload|install)-|\.tmp$/.test(name);

export function createBlobStore({ root, dirs, seed = dirs }) {
  const account = (process.env.STORAGE_ACCOUNT_NAME || '').trim();
  const key = (process.env.STORAGE_ACCOUNT_KEY || '').trim();
  const container = (process.env.STORAGE_CONTAINER_NAME || '').trim();
  const enabled = !!(account && key && container);
  const host = `${account}.blob.core.windows.net`;
  const keyBuf = enabled ? Buffer.from(key, 'base64') : null;

  /** The blob name for a path under root ('data/shows/My show.json'), or null if it is not in one of dirs. */
  const nameOf = (abs) => {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || scratch(rel)) return null;
    return dirs.some((d) => rel === d || rel.startsWith(d + '/')) ? rel : null;
  };
  const fileOf = (name) => path.join(root, ...name.split('/'));
  const blobPath = (name) => `/${container}/${name.split('/').map(encodeURIComponent).join('/')}`;

  /** One signed request. body: a Buffer, a readable stream (give length), or nothing. Resolves { status, headers, res } with the response unread. */
  function request(method, pathname, { query = {}, headers = {}, body, length = 0 } = {}) {
    const h = { 'x-ms-date': new Date().toUTCString(), 'x-ms-version': VERSION, ...headers };
    const qs = Object.keys(query).sort();
    const canonHeaders = Object.keys(h).filter((k) => k.startsWith('x-ms-')).sort().map((k) => `${k}:${h[k]}\n`).join('');
    const canonResource = `/${account}${pathname}` + qs.map((k) => `\n${k}:${query[k]}`).join('');
    const sign = [method, '', '', length ? String(length) : '', '', h['Content-Type'] || '', '', '', '', '', '', '', canonHeaders + canonResource].join('\n');
    h.Authorization = `SharedKey ${account}:${crypto.createHmac('sha256', keyBuf).update(sign, 'utf8').digest('base64')}`;
    if (length || method === 'PUT') h['Content-Length'] = length;
    const search = qs.length ? '?' + qs.map((k) => `${k}=${encodeURIComponent(query[k])}`).join('&') : '';
    return new Promise((resolve, reject) => {
      const req = https.request({ host, method, path: pathname + search, headers: h }, (res) => resolve({ status: res.statusCode, headers: res.headers, res }));
      req.on('error', reject);
      req.setTimeout(10 * 60 * 1000, () => req.destroy(new Error('blob request timed out')));
      if (body?.pipe) { body.on('error', (e) => req.destroy(e)); body.pipe(req); } else req.end(body);
    });
  }
  const text = (res) => new Promise((resolve, reject) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve(Buffer.concat(c).toString('utf8'))); res.on('error', reject); });
  const fail = async (what, r) => { const body = await text(r.res).catch(() => ''); return new Error(`${what}: HTTP ${r.status} ${(/<Message>([^<]*)/.exec(body)?.[1] || '').split('\n')[0]}`); };
  const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

  /** Every blob under a prefix: [{ name, size, modified (ms) }]. */
  async function list(prefix = '') {
    const out = [];
    let marker = '';
    do {
      const query = { comp: 'list', restype: 'container', ...(prefix && { prefix }), ...(marker && { marker }) };
      const r = await request('GET', `/${container}`, { query });
      if (r.status !== 200) throw await fail('list blobs', r);
      const xml = await text(r.res);
      for (const m of xml.matchAll(/<Blob>([\s\S]*?)<\/Blob>/g)) {
        out.push({
          name: unxml(/<Name>([^<]*)<\/Name>/.exec(m[1])[1]),
          size: +(/<Content-Length>(\d+)<\/Content-Length>/.exec(m[1])?.[1] || 0),
          modified: Date.parse(/<Last-Modified>([^<]*)<\/Last-Modified>/.exec(m[1])?.[1] || '') || Date.now(),
        });
      }
      marker = unxml(/<NextMarker>([^<]*)<\/NextMarker>/.exec(xml)?.[1] || '');
    } while (marker);
    return out;
  }

  async function upload(name) {
    const file = fileOf(name);
    let st;
    try { st = fs.statSync(file); } catch { return missing(name); }
    if (!st.isFile()) return;
    // What is in data/ (shows, settings) is read whole, at once, and closed again: streamed, it would be open for as long as the copy takes, and a save putting
    // a new file in its place meanwhile is what a network share answers with ENOENT, or by losing the file.
    const whole = name.startsWith('data/') ? fs.readFileSync(file) : st.size ? null : Buffer.alloc(0), length = whole ? whole.length : st.size;
    const r = await request('PUT', blobPath(name), { headers: { 'x-ms-blob-type': 'BlockBlob', 'Content-Type': 'application/octet-stream' }, body: whole || fs.createReadStream(file), length });
    if (r.status !== 201) throw await fail(`upload ${name}`, r);
    r.res.resume();
  }
  /** A file that should be here isn't, and nobody deleted it (drop()): the copy in the container may be the only one left, so it stays. */
  function missing(name) { console.warn(`[blob] ${name} is not here any more, though nothing deleted it: its stored copy is kept`); }
  async function remove(name) {
    const r = await request('DELETE', blobPath(name));
    r.res.resume();
    if (r.status !== 202 && r.status !== 404) throw await fail(`delete ${name}`, r);
  }
  /** Is the file here newer than the stored copy? Then it was saved a moment ago (by the server a deploy is replacing, which goes on answering until this one
   *  does) and its copy is still on its way up: it must not be replaced by the older one. (Only in seed folders: the app's own puppets are as new as the deploy.) */
  const newerHere = (name, modified) => {
    if (!seed.some((d) => name.startsWith(d + '/'))) return false;
    try { return fs.statSync(fileOf(name)).mtimeMs > modified; } catch { return false; } // (a file that came from the store has the stored time exactly)
  };
  /** Returns false if the file here turned out newer, and was left. */
  async function download({ name, modified }) {
    const file = fileOf(name), tmp = `${file}.${process.pid}.dl.tmp`;
    const r = await request('GET', blobPath(name));
    if (r.status !== 200) throw await fail(`download ${name}`, r);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await new Promise((resolve, reject) => { const out = fs.createWriteStream(tmp); r.res.pipe(out); out.on('finish', resolve); out.on('error', reject); r.res.on('error', reject); });
    const stored = Date.parse(r.headers['last-modified'] || '') || modified; // (it may have been saved again since the list was made)
    if (newerHere(name, stored)) { fs.unlinkSync(tmp); return false; } // (saved here while this was coming)
    fs.renameSync(tmp, file);
    const t = new Date(stored); fs.utimesSync(file, t, t); // so a later start sees it is current, and a show's "saved since" check has the saved time
    return true;
  }

  /** Run fn over items, a few at a time. */
  async function pool(items, n, fn) {
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
  }

  // ---- copying changes up: one job per blob at a time, in order; a change that comes while one waits is already covered by it ----
  const running = new Map(); // name → the promise of its job (the one running, then the one queued after it)
  const queued = new Set();
  const dropped = new Set(); // names deleted on purpose: only these are removed from the container
  function schedule(name) {
    if (queued.has(name)) return;
    queued.add(name);
    const after = running.get(name) || Promise.resolve();
    const job = after.then(async () => {
      queued.delete(name);
      for (let attempt = 1; ; attempt++) {
        try { return await (fs.existsSync(fileOf(name)) ? upload(name) : dropped.has(name) ? remove(name) : missing(name)); } catch (e) {
          if (attempt >= 4) return console.warn(`[blob] could not copy ${name}: ${e.message}`);
          await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
        }
      }
    }).finally(() => { if (running.get(name) === job) running.delete(name); });
    running.set(name, job);
  }

  return {
    enabled,
    where: enabled ? `${account}/${container}` : null,

    /**
     * Fill the folders from the container. The container wins, except over a file saved here since its copy was stored (newerHere), and in folders newer(blobs, read) names (['puppets/bob/', …]): what is
     * here stays, and its blobs are left as they are. read(name) resolves to a blob's text. Otherwise a file that is missing here, a different size, or more than a minute older (an upload finishes a little after the write) is downloaded.
     */
    async restore({ newer } = {}) {
      if (!enabled) return { downloaded: 0, blobs: 0, kept: [] };
      const blobs = (await Promise.all(dirs.map((d) => list(d + '/')))).flat().filter((b) => !scratch(b.name));
      const read = async (name) => { const r = await request('GET', blobPath(name)); if (r.status !== 200) throw await fail(`read ${name}`, r); return text(r.res); };
      const kept = newer ? await newer(blobs.map((b) => b.name), read) : [];
      const ahead = []; // files here that are newer than their stored copies: they go up instead
      const want = blobs.filter((b) => {
        if (kept.some((d) => b.name.startsWith(d))) return false;
        if (newerHere(b.name, b.modified)) { ahead.push(fileOf(b.name)); return false; }
        try { const st = fs.statSync(fileOf(b.name)); return st.size !== b.size || st.mtimeMs < b.modified - 60_000; } catch { return true; }
      });
      let failed = 0;
      await pool(want, 8, (b) => download(b).then((ok) => { if (!ok) ahead.push(fileOf(b.name)); }).catch((e) => { failed++; console.warn(`[blob] ${e.message}`); }));
      // then the other way: files here that the container doesn't have yet (saved before it was set up) go up.
      // Only in seed folders: the app's own puppets come with each deploy, and only ones installed from the page belong there.
      const there = new Set(blobs.map((b) => b.name)), up = [];
      const walk = (d) => { let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of ents) e.isDirectory() ? walk(path.join(d, e.name)) : up.push(path.join(d, e.name)); };
      for (const d of seed) walk(fileOf(d));
      const missing = up.filter((f) => { const n = nameOf(f); return n && !there.has(n); });
      this.sync(...missing, ...ahead);
      if (ahead.length) console.log(`[blob] newer here than stored, kept: ${ahead.map(nameOf).join(', ')}`);
      return { downloaded: want.length - failed, failed, blobs: blobs.length, uploading: missing.length + ahead.length, kept };
    },

    /** Copy the files at these paths up. Returns at once; the copy happens in the background. One that isn't there is left alone in the container: deleting is drop()'s. */
    sync(...files) {
      if (!enabled) return;
      for (const f of files) { const name = f && nameOf(f); if (name) { dropped.delete(name); schedule(name); } }
    },

    /** These files were deleted (or moved away) on purpose: remove them from the container too. (One that is there again by then is copied instead.) */
    drop(...files) {
      if (!enabled) return;
      for (const f of files) { const name = f && nameOf(f); if (name) { dropped.add(name); schedule(name); } }
    },

    /** sync() every file in a folder, and remove blobs under it that are no longer here (a puppet replaced or removed, the cache cleared). */
    syncDir(dir) {
      if (!enabled) return;
      const prefix = nameOf(dir);
      if (!prefix) return;
      const here = [];
      const walk = (d) => { let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of ents) e.isDirectory() ? walk(path.join(d, e.name)) : here.push(path.join(d, e.name)); };
      walk(dir);
      this.sync(...here);
      list(prefix + '/').then((blobs) => { for (const b of blobs) if (!fs.existsSync(fileOf(b.name))) this.drop(fileOf(b.name)); })
        .catch((e) => console.warn(`[blob] could not list ${prefix}: ${e.message}`));
    },

    /** Wait for every copy under way (on shutdown). */
    async flush() {
      while (running.size) await Promise.allSettled([...running.values()]);
    },
  };
}
