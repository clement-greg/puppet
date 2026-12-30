// Where everything people make or upload is kept (shows, settings, art, audio, fonts, the voice cache, installed puppets).
//
// With STORAGE_ACCOUNT_NAME, STORAGE_ACCOUNT_KEY and STORAGE_CONTAINER_NAME set, that is Azure Blob Storage, and nothing is kept in the app's folder:
//
//   - A save counts once the container has it. change(fn) runs fn, which reads and writes files under `root` and names them with sync() and drop(); then
//     they go to the container, and only then does change() resolve. If they can't, the files here go back to what they were and it throws (503).
//   - `root` is a copy of the container on this machine's own disk (a temporary folder, new each time the server starts, thrown away when it stops). It is what
//     makes reading quick; losing it loses nothing.
//   - A deploy has two servers running for a while, each with its own copy. So every write says which version of the blob it was made from (If-Match). If
//     the other server has changed it since, the write is refused; this one fetches what changed and runs fn again on that. refresh() also looks now and then.
//   - A server that can't fill its copy, or can't write to the container, does not start: it would answer as if things were gone, and save over them.
//
// Without those settings (on a developer's own machine) `root` is the folder the app is in, and change(fn) is just fn().
//
// No dependencies: the Blob REST API with Shared Key signing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';

const VERSION = '2021-08-06';
/** In the container once what an earlier version of the app kept in its own folder has been copied from there: that folder is not looked at again. */
const MOVED = 'data/.moved-from-app-folder.json';

/** Files that are only ever half-written work: never copied. */
const scratch = (name) => /(^|\/)\.(upload|install|check)-|\.tmp$|(^|\/)\.DS_Store$/.test(name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inode = (f) => { try { const s = fs.statSync(f); return s.isFile() ? s.ino : null; } catch { return null; } };
/** When a file was changed, in whole milliseconds (which is what the container keeps, so it is the same on every server). */
export const mtimeOf = (f) => Math.round(fs.statSync(f).mtimeMs);
const setTime = (f, ms) => fs.utimesSync(f, ms / 1000, ms / 1000);
function walk(dir, out = []) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) if (e.isDirectory()) walk(path.join(dir, e.name), out); else if (e.isFile()) out.push(path.join(dir, e.name));
  return out;
}

/**
 * app: the app's folder. dirs: the folders kept, by name ('data', 'art'…). shipped: the one of them that also comes with the app ('puppets').
 * newer(names, read): of the shipped things, the folders where the app's own copy beats the stored one (['puppets/bob/', …]).
 */
export function createBlobStore({ app, dirs, shipped = null, newer = null, retryMs = 500 }) {
  const account = (process.env.STORAGE_ACCOUNT_NAME || '').trim();
  const key = (process.env.STORAGE_ACCOUNT_KEY || '').trim();
  const container = (process.env.STORAGE_CONTAINER_NAME || '').trim();
  const enabled = !!(account && key && container);
  if (!enabled) {
    return {
      enabled, root: app, where: null, onChange: null,
      open: async () => {}, change: async (fn) => fn(), sync() {}, drop() {}, syncDir() {}, refresh: async () => {}, close: async () => {},
      async create(file, tmp) { if (fs.existsSync(file)) return false; fs.renameSync(tmp, file); return true; },
    };
  }

  // STORAGE_ENDPOINT: only for testing (a stand-in for Azure, with the account as the first part of the path)
  const endpoint = new URL((process.env.STORAGE_ENDPOINT || '').trim() || `https://${account}.blob.core.windows.net`);
  const prefix = endpoint.pathname.replace(/\/$/, '');
  const keyBuf = Buffer.from(key, 'base64');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'puppetmaster-'));
  const root = path.join(base, 'files'); // the copy the server works in
  const storedDir = path.join(base, 'stored'); // the same files, as the container has them (hard links): what a failed change goes back to
  const holdDir = path.join(base, 'hold'); // files on their way up or down
  for (const d of [root, storedDir, holdDir, ...dirs.map((d) => path.join(root, d))]) fs.mkdirSync(d, { recursive: true });

  const nameOf = (abs) => {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || scratch(rel)) return null;
    return dirs.some((d) => rel === d || rel.startsWith(d + '/')) ? rel : null;
  };
  const inDirs = (name) => !scratch(name) && !name.split('/').includes('..') && dirs.some((d) => name.startsWith(d + '/'));
  const at = (dir, name) => path.join(dir, ...name.split('/'));
  const fileOf = (name) => at(root, name), storedOf = (name) => at(storedDir, name);
  let seq = 0;
  const hold = () => path.join(holdDir, String(++seq));

  // ---- the REST API ----
  const blobPath = (name) => `${prefix}/${container}/${name.split('/').map(encodeURIComponent).join('/')}`;
  /** One signed request. body: a Buffer or a function that opens a stream (give length), or nothing. Resolves { status, headers, res } with the response unread. */
  function request(method, pathname, { query = {}, headers = {}, body, length = 0 } = {}) {
    const h = { 'x-ms-date': new Date().toUTCString(), 'x-ms-version': VERSION, ...headers };
    const qs = Object.keys(query).sort();
    const canonHeaders = Object.keys(h).filter((k) => k.startsWith('x-ms-')).sort().map((k) => `${k}:${h[k]}\n`).join('');
    const canonResource = `/${account}${pathname}` + qs.map((k) => `\n${k}:${query[k]}`).join('');
    // the order is Azure's: …, Content-Length, Content-MD5, Content-Type, Date, If-Modified-Since, If-Match, If-None-Match, If-Unmodified-Since, Range
    const sign = [method, '', '', length ? String(length) : '', '', h['Content-Type'] || '', '', '', h['If-Match'] || '', h['If-None-Match'] || '', '', '', canonHeaders + canonResource].join('\n');
    h.Authorization = `SharedKey ${account}:${crypto.createHmac('sha256', keyBuf).update(sign, 'utf8').digest('base64')}`;
    if (length || method === 'PUT') h['Content-Length'] = length;
    const search = qs.length ? '?' + qs.map((k) => `${k}=${encodeURIComponent(query[k])}`).join('&') : '';
    return new Promise((resolve, reject) => {
      const req = (endpoint.protocol === 'http:' ? http : https).request({ hostname: endpoint.hostname, port: endpoint.port || undefined, method, path: pathname + search, headers: h },
        (res) => resolve({ status: res.statusCode, headers: res.headers, res }));
      req.on('error', reject);
      req.setTimeout(30_000, () => req.destroy(new Error('the storage did not answer in time'))); // (30 s with nothing moving)
      if (typeof body === 'function') { const s = body(); s.on('error', (e) => req.destroy(e)); s.pipe(req); } else req.end(body);
    });
  }
  const text = async (res) => { const c = []; for await (const d of res) c.push(d); return Buffer.concat(c).toString('utf8'); };
  const fail = async (what, r) => { const b = await text(r.res).catch(() => ''); return Object.assign(new Error(`${what}: HTTP ${r.status} ${(/<Message>([^<]*)/.exec(b)?.[1] || '').split('\n')[0]}`.trim()), { http: r.status }); };
  /** Run fn, again if the network or the storage failed (not if it answered no). */
  async function retry(fn, tries = 4) {
    for (let n = 1; ; n++) {
      try { return await fn(n); } catch (e) {
        if (n >= tries || e.conflict || (e.http && e.http < 500 && ![408, 429].includes(e.http))) throw e;
        await sleep(retryMs * 2 ** (n - 1));
      }
    }
  }
  const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const bare = (etag) => String(etag || '').replace(/^"|"$/g, '');
  const conflict = (name) => Object.assign(new Error(`${name} was changed by another server`), { conflict: true });

  /** Every blob that is ours: name → { etag, size, md5, modified (ms) }. */
  async function list() {
    const out = new Map();
    let marker = '';
    do {
      const xml = await retry(async () => {
        const r = await request('GET', `${prefix}/${container}`, { query: { comp: 'list', restype: 'container', include: 'metadata', ...(marker && { marker }) } });
        if (r.status !== 200) throw await fail('list', r);
        return text(r.res);
      });
      if (!xml.includes('</EnumerationResults>')) throw new Error('list: the answer was cut short'); // (what is missing from it would be taken for deleted)
      for (const [, b] of xml.matchAll(/<Blob>([\s\S]*?)<\/Blob>/g)) {
        const get = (tag) => new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i').exec(b)?.[1] || '';
        const name = unxml(get('Name'));
        if (inDirs(name)) out.set(name, { etag: bare(unxml(get('Etag'))), size: +get('Content-Length'), md5: get('Content-MD5'), modified: +get('mtime') || Date.parse(get('Last-Modified')) || Date.now(), stored: Date.parse(get('Last-Modified')) || 0 });
      }
      marker = unxml(/<NextMarker>([^<]*)<\/NextMarker>/.exec(xml)?.[1] || '');
    } while (marker);
    return out;
  }
  /** Store a file, if the blob is still the one we know (etag; null: there is none). Returns its new etag. */
  function put(name, file, etag) {
    const write = crypto.randomUUID(), length = fs.statSync(file).size, mtime = mtimeOf(file);
    return retry(async (n) => {
      const r = await request('PUT', blobPath(name), {
        headers: { 'x-ms-blob-type': 'BlockBlob', 'Content-Type': 'application/octet-stream', 'x-ms-meta-mtime': String(mtime), 'x-ms-meta-write': write, ...(etag ? { 'If-Match': `"${etag}"` } : { 'If-None-Match': '*' }) },
        body: length ? () => fs.createReadStream(file) : undefined, length,
      });
      if (r.status === 201) { r.res.resume(); return bare(r.headers.etag); }
      if (r.status !== 412 && r.status !== 409) throw await fail(`save ${name}`, r);
      r.res.resume();
      if (n > 1) { // (the try before may have got there, and only its answer been lost)
        const h = await request('HEAD', blobPath(name));
        h.res.resume();
        if (h.status === 200 && h.headers['x-ms-meta-write'] === write) return bare(h.headers.etag);
      }
      throw conflict(name);
    });
  }
  const remove = (name, etag) => retry(async () => {
    const r = await request('DELETE', blobPath(name), { headers: { 'If-Match': `"${etag}"` } });
    if (r.status === 412) { r.res.resume(); throw conflict(name); }
    if (r.status !== 202 && r.status !== 404) throw await fail(`delete ${name}`, r);
    r.res.resume();
  });
  /** Fetch a blob into a file. Returns { file, etag }, or null if it has gone. */
  const fetchBlob = (name, listed) => retry(async () => {
    const r = await request('GET', blobPath(name));
    if (r.status === 404) { r.res.resume(); return null; }
    if (r.status !== 200) throw await fail(`read ${name}`, r);
    const file = hold();
    await pipeline(r.res, fs.createWriteStream(file));
    if (r.headers['content-length'] && fs.statSync(file).size !== +r.headers['content-length']) throw new Error(`read ${name}: cut short`);
    setTime(file, +r.headers['x-ms-meta-mtime'] || Date.parse(r.headers['last-modified'] || '') || listed.modified);
    return { file, etag: bare(r.headers.etag) };
  });
  const readBlob = (name) => retry(async () => { const r = await request('GET', blobPath(name)); if (r.status !== 200) throw await fail(`read ${name}`, r); return text(r.res); });

  /** Run fn over items, a few at a time. All of them finish, then the first error (if any) is thrown. */
  async function pool(items, fn, n = 8) {
    let i = 0;
    const errors = [];
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const it = items[i++]; try { await fn(it); } catch (e) { errors.push(e); } } }));
    if (errors.length) throw errors.find((e) => !e.conflict) || errors[0];
  }

  // ---- the copy here ----
  // name → { etag (null: not in the container), here (in stored/ too), shipped (what is here came with the app), at (when we learned it) }
  const known = new Map();
  const know = (name, v) => known.set(name, { etag: null, here: true, shipped: false, ...v, at: Date.now() });
  /** The working file becomes the stored one again. */
  function relink(name) {
    const s = storedOf(name), w = fileOf(name);
    if (inode(s) === inode(w)) return;
    const tmp = `${w}.${++seq}.tmp`;
    fs.mkdirSync(path.dirname(w), { recursive: true });
    fs.linkSync(s, tmp);
    fs.renameSync(tmp, w);
  }
  /** What is in a hold file is now what the container has. */
  function keepStored(name, file) {
    fs.mkdirSync(path.dirname(storedOf(name)), { recursive: true });
    fs.renameSync(file, storedOf(name));
    fs.rmSync(file, { force: true }); // (renaming one link of a file onto another does nothing)
  }
  function forget(name) { known.delete(name); fs.rmSync(storedOf(name), { force: true }); }
  /** Empty folders under a folder, removed (one that is meant to be empty has a .keep). */
  function prune(dir, top = true) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) prune(path.join(dir, e.name), false);
    if (!top && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
  }
  /** Everything here goes back to how it is stored (but for what is still waiting to be). */
  function realign() {
    for (const [name, k] of known) if (k.here && !pending.has(name)) relink(name);
    for (const f of walk(root)) { const n = nameOf(f); if (n && !known.get(n)?.here && !pending.has(n)) fs.rmSync(f, { force: true }); }
    for (const d of dirs) prune(path.join(root, d));
  }

  // ---- changes: one at a time ----
  let last = Promise.resolve();
  const lock = (fn) => { const p = last.then(fn); last = p.catch(() => {}); return p; };
  let current = null; // the change whose fn is running: { names, dropped }
  let unsure = false; // a change was half stored and could not be taken back: look at the container before the next
  const pending = new Map(); // saved outside change(): name → was it dropped. Stored soon after.
  let timer = null;

  async function push(t) {
    const puts = [], drops = [], done = [];
    for (const name of t.names) {
      const k = known.get(name), ino = inode(fileOf(name));
      if (ino) {
        if (k?.etag && k.here && !k.shipped && ino === inode(storedOf(name))) continue; // (as it was)
        const file = hold();
        fs.linkSync(fileOf(name), file);
        puts.push({ name, file, etag: k?.etag || null });
      } else if (!t.dropped.has(name)) console.warn(`[blob] ${name} is not here, though nothing deleted it: its stored copy is kept`);
      else if (k) drops.push({ name, etag: k.etag });
    }
    try {
      await pool(puts, async (p) => { p.now = await put(p.name, p.file, p.etag); done.push(p); });
      await pool(drops, async (d) => { if (d.etag) { await remove(d.name, d.etag); done.push(d); } }); // (last: a moved file is in both places for a moment, never in neither)
    } catch (e) {
      await pool(done, async (p) => { // take back what did get there
        const k = known.get(p.name);
        if (k?.etag && k.here && !k.shipped) know(p.name, { etag: await put(p.name, storedOf(p.name), p.now || null) });
        else if (p.now) { await remove(p.name, p.now); if (k) k.etag = null; }
        else if (k) k.etag = null;
      }).catch(() => { unsure = true; });
      for (const p of puts) fs.rmSync(p.file, { force: true });
      throw e;
    }
    for (const p of puts) { keepStored(p.name, p.file); know(p.name, { etag: p.now }); }
    for (const d of drops) forget(d.name);
  }

  /** Fetch what has changed in the container since we last knew. Returns the names. (In the lock.) */
  async function pull() {
    const began = Date.now(), blobs = await list(), got = [], changed = [];
    await pool([...blobs].filter(([n, b]) => !pending.has(n) && known.get(n)?.etag !== b.etag), async ([name, b]) => { const f = await fetchBlob(name, b); if (f) got.push({ name, ...f }); });
    for (const { name, file, etag } of got) {
      if (pending.has(name)) { fs.rmSync(file, { force: true }); continue; }
      keepStored(name, file); know(name, { etag }); relink(name); changed.push(name);
    }
    for (const [name, k] of known) {
      if (!k.etag || blobs.has(name) || k.at >= began || pending.has(name)) continue;
      if (k.shipped) { k.etag = null; continue; }
      forget(name); fs.rmSync(fileOf(name), { force: true }); changed.push(name);
    }
    if (changed.length) for (const d of dirs) prune(path.join(root, d));
    unsure = false;
    return changed;
  }
  const tell = (names, outside) => { try { store.onChange?.(names, outside); } catch (e) { console.error(`[blob] ${e.stack}`); } };

  const run = (fn, background = false) => lock(async () => {
    for (let n = 1; ; n++) {
      const t = { names: new Set(), dropped: new Set() };
      let out;
      try {
        if (unsure) tell(await pull(), true);
        current = t;
        out = fn();
        current = null;
        if (typeof out?.then === 'function') throw new Error('change() takes a function that does not wait for anything');
        if (!t.names.size) return out;
        await push(t);
        return out;
      } catch (e) {
        const running = !!current;
        current = null;
        if (background && !e.conflict) throw e;
        realign();
        tell([...t.names], false);
        if (running) throw e; // (fn's own error)
        if (e.conflict && n < 6) { tell(await pull().catch((e2) => { throw notSaved(e2); }), true); continue; }
        throw notSaved(e);
      }
    }
  });
  const notSaved = (e) => { console.error(`[blob] not saved: ${e.message}`); return Object.assign(new Error('That was not saved: the storage can\'t be reached or refused it. Nothing has changed; try again in a moment.'), { status: 503 }); };

  /** Store what was saved outside change(), and keep at it. */
  function later(ms = 0) {
    timer ||= setTimeout(() => {
      timer = null;
      storePending().catch((e) => { console.warn(`[blob] ${pending.size} file(s) not stored yet, trying again in 30 s: ${e.message}`); later(30_000); });
    }, ms);
    if (ms) timer.unref?.();
  }
  async function storePending() {
    let batch = new Map();
    try {
      await run(() => { for (const [n, gone] of pending) batch.set(n, gone); pending.clear(); for (const [n, gone] of batch) { current.names.add(n); if (gone) current.dropped.add(n); } }, true);
    } catch (e) { for (const [n, gone] of batch) if (!pending.has(n)) pending.set(n, gone); throw e; }
  }
  function note(file, gone) {
    const name = file && nameOf(file);
    if (!name) return;
    if (current) { current.names.add(name); if (gone) current.dropped.add(name); else current.dropped.delete(name); } else { pending.set(name, gone); later(); }
  }

  /** Can we write there, on the terms we rely on? */
  async function check() {
    const name = `data/.check-${crypto.randomUUID()}`, file = hold();
    fs.writeFileSync(file, 'ok');
    const first = await put(name, file, null), second = await put(name, file, first);
    let refused = false;
    try { await put(name, file, first); } catch (e) { if (!e.conflict) throw e; refused = true; }
    await remove(name, second);
    fs.rmSync(file, { force: true });
    if (!refused) throw new Error('the storage does not refuse an outdated write');
  }
  /** Once: files an earlier version of the app kept in its own folder that the container doesn't have, or has an older copy of. */
  async function moveFromApp(blobs) {
    const todo = [];
    for (const d of dirs.filter((x) => x !== shipped)) for (const f of walk(path.join(app, d))) {
      const name = path.relative(app, f).split(path.sep).join('/'), b = blobs.get(name);
      if (!inDirs(name)) continue;
      if (b) { // its copy is made after the file: an older copy with other contents is one that never got there
        if (mtimeOf(f) <= b.stored + 1000 || !b.md5 || crypto.createHash('md5').update(fs.readFileSync(f)).digest('base64') === b.md5) continue;
      }
      todo.push({ name, f, etag: b?.etag || null });
    }
    await pool(todo, async ({ name, f, etag }) => {
      const file = hold(), time = mtimeOf(f);
      fs.copyFileSync(f, file); setTime(file, time);
      try { await put(name, file, etag); } catch (e) { if (!e.conflict) throw e; } // (the server being replaced has just stored it)
      fs.rmSync(file, { force: true });
    });
    const mark = hold();
    fs.writeFileSync(mark, JSON.stringify({ moved: new Date().toISOString(), files: todo.map((x) => x.name) }, null, 2));
    try { await put(MOVED, mark, null); } catch (e) { if (!e.conflict) throw e; }
    fs.rmSync(mark, { force: true });
    return todo.length;
  }

  let poll = null, closed = false; // closed: the copy is about to go, so nothing may be read from it to save again
  const open = () => { if (closed) throw Object.assign(new Error('The server is restarting. That was not saved: try again in a moment.'), { status: 503 }); };
  const store = {
    enabled, root,
    where: `${account}/${container}`,
    /** Called with (names, outside) when files here changed other than by the change being made: fetched from the container (outside), or put back after a change failed. */
    onChange: null,

    /** Fill the copy from the container. Throws if it can't, all of it: then the server must not start. */
    async open() {
      const t = Date.now();
      await check();
      let blobs = await list(), moved = 0;
      if (!blobs.has(MOVED)) { moved = await moveFromApp(blobs); blobs = await list(); }
      const kept = newer ? await newer([...blobs.keys()], readBlob) : [];
      const isKept = (n) => kept.some((d) => n.startsWith(d));
      if (shipped) {
        const ids = new Set([...blobs.keys()].filter((n) => n.startsWith(shipped + '/') && !isKept(n)).map((n) => n.split('/')[1])); // (these come from the container, whole)
        for (const f of walk(path.join(app, shipped))) {
          const name = path.relative(app, f).split(path.sep).join('/');
          if (!inDirs(name) || ids.has(name.split('/')[1])) continue;
          const file = hold(), time = mtimeOf(f);
          fs.copyFileSync(f, file); setTime(file, time);
          keepStored(name, file); know(name, { etag: blobs.get(name)?.etag || null, shipped: true }); relink(name);
        }
        for (const [n, b] of blobs) if (isKept(n) && !known.has(n)) know(n, { etag: b.etag, here: false }); // (in the older stored copy only)
      }
      const files = (await pull()).length;
      console.log(`[blob] ${store.where}: ${files} files, in ${root}${moved ? `; ${moved} moved there from the app's folder` : ''}${kept.length ? `; newer in the app: ${kept.join(' ')}` : ''} (${Date.now() - t} ms)`);
      // a deploy's old server goes on answering for a while after this one starts: look often at first
      const again = () => { if (closed) return; poll = setTimeout(() => store.refresh().catch((e) => console.warn(`[blob] could not look for changes: ${e.message}`)).finally(again), Date.now() - t < 5 * 60_000 ? 3000 : 60_000); poll.unref(); };
      again();
    },

    /** Make a change: fn (which must not wait for anything) changes files under root and names them with sync() and drop(). Resolves to what fn returned, once the container has
     *  it all. fn runs again, on the newer files, if another server changed one of them; so it must read what it needs itself. */
    change: async (fn) => { open(); return run(fn); },

    /** Look for what other servers changed. */
    refresh: () => lock(async () => { const names = await pull(); if (names.length) tell(names, true); }),

    /** These files were written (sync), or deleted or moved away (drop). In change(): part of it. Outside: stored soon after, in the background. */
    sync(...files) { for (const f of files) note(f, false); },
    drop(...files) { for (const f of files) note(f, true); },
    /** sync() every file in a folder, and drop() those that were in it. */
    syncDir(dir) {
      const under = path.relative(root, dir).split(path.sep).join('/') + '/';
      for (const n of [...known.keys(), ...pending.keys()]) if (n.startsWith(under) && !inode(fileOf(n))) note(fileOf(n), true);
      for (const f of walk(dir)) note(f, false);
    },

    /** Add an uploaded file (tmp, somewhere under root) as a new file: to the container first, then here. Holds up no other change, however large it is. false: that name is taken. */
    async create(file, tmp) {
      open();
      const name = nameOf(file);
      if (!name) throw new Error(`${file} is not somewhere files are kept`);
      if (inode(file)) return false;
      setTime(tmp, Date.now());
      let etag;
      try { etag = await put(name, tmp, null); } catch (e) { if (e.conflict) { await store.refresh(); return false; } throw notSaved(e); }
      const held = hold();
      fs.renameSync(tmp, held);
      keepStored(name, held); know(name, { etag }); relink(name);
      return true;
    },

    /** Finish what is under way, then throw the copy away. */
    async close() {
      closed = true;
      clearTimeout(poll); clearTimeout(timer);
      await last;
      if (pending.size) await storePending().catch((e) => console.error(`[blob] not stored: ${[...pending.keys()].join(', ')}: ${e.message}`));
      fs.rmSync(base, { recursive: true, force: true });
    },
  };
  return store;
}
