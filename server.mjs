// PuppetMaster's local server: serves the puppet page and proxies ElevenLabs TTS so the
// API key never reaches the browser.
//
//   node --watch server.mjs    (reads ./.env — see .env.example; --watch restarts it when server.mjs changes)
//
// Hot reload: GET /api/livereload is an event stream. When index.html, a .js or a .css file next to this one
// changes, open pages swap the stylesheet in place (CSS) or reload (everything else). LIVE_RELOAD=0 turns it off.
// In production (on Azure App Service, or RELOAD_PROMPT=1) pages don't reload by themselves: they show a toast
// offering to reload or ignore the update. RELOAD_PROMPT=0 brings back the automatic reload there.
//
// POST /api/tts        { text, voice?, model? } → { audio_base64, alignment, normalized_alignment }
// GET  /api/tts/status → { configured, voiceId, modelId }
// GET  /api/voices     → voices available to the key (for the picker): [{ id, name, category, preview, gender, age, accent, useCase, description }]
// GET  /api/voice-library?search=&gender=&page= → { voices, hasMore }: ElevenLabs' shared library    POST /api/voices/add { ownerId, voiceId, name } adds one to the account
// GET  /api/shows      → { shows: [{ path, comp, modified }], folders: ['Christmas', 'Christmas/2026', …] }: the compositions, one file each in data/shows/
//                          and trashed: the ids of the shows in data/shows/.trash
// GET /api/shows/versions?id=  a show's earlier versions (data/shows/.versions); &at= gives one of them
// PUT  /api/shows?path=Folder/Name[&overwrite=1][&base=<modified>] (a composition) saves it there (moving it if it was elsewhere; 409 { exists } if another show is;
//      409 { stale, modified } if its file was saved since base, by another page)
// PATCH /api/shows { id, patch[, path, base, force] } puts a change (shared/show-merge.mjs) into a show as its file is now, so changes to different scenes
//      from different places all stay → { path, modified[, comp: the whole show, if it had been saved since base] }; 409 { conflicts: [the items someone else changed too] }
// DELETE /api/shows?path= moves one to data/shows/.trash    GET /api/shows/trash lists those; POST /api/shows/restore { file } puts one back
// POST /api/shows/trash { shows, folders } deletes several, and folders with what is in them    POST /api/shows/move { items: [{ from, to, folder }] } moves or renames    GET /api/shows/folder lists the folders    GET /api/shows/thumbs, GET / PUT /api/shows/thumb?id=&key= the shows' pictures    POST /api/shows/folder { path } makes a folder
//   Each of these also sends open pages `event: shows` { id, path, deleted?, from } on /api/livereload, so an editor shows a change made
//   elsewhere (by Claude through the MCP tools, say) without a reload. from: the X-Page header of the page that made it (it ignores its own).
//   Likewise a change to the art, audio, fonts or custom effects library (any POST / PUT / DELETE under /api/art, /api/audio, /api/fonts,
//   /api/effects that succeeds) sends `event: library` { kind: art | audio | fonts | effects, from }: pages fetch that list again.
// GET  /api/store      → { settings, scripts, customVoices }   PUT / PATCH (merge keys) / DELETE /api/store/<key>  (files in data/)
// GET  /api/effects    → { effects: [definition…] }: custom layer effects, layer transitions, stage looks, stage events and scene transitions (shared/custom-effects.mjs)
//      PUT /api/effects[?overwrite=1] (a definition) checks and saves one → { effect } (422 { error } if it is wrong; 409 { exists } if its id is taken)
//      DELETE /api/effects/<id> takes one out of the library (shows that use it carry their own copy)
// GET  /api/audio       → [{ name, file, url }]         POST (raw sound file body, ?name=) adds    DELETE /api/audio/<file>
// GET  /api/art         → [{ name, file, kind, url, w, h }]   POST (raw SVG, image or video body, ?name=) adds   DELETE /api/art/<file>
//   Art is SVG, PNG, JPEG, WebP, GIF or a video (MP4, WebM, MOV): a stage background is just art at the back.
//      Art and sounds belong to shows (shared/asset-projects.mjs): each in these lists has shows: [show ids]. ?show=<id> on GET lists only that show's, on POST
//      adds the file to it, and on DELETE takes the file out of it, deleting the file only when no other show has it → { deleted } or { removed, keptFor }
// POST /api/assets/import { to, from?, art?: [file], audio?: [file] } → { art, audio }: puts files in the show `to` as well (from without lists: all that show has)
// POST /api/art/migrate-backgrounds → { "<old background name>": { name, file } }   moves backgrounds/ into art/ (also done at startup)
// GET  /api/tts/cache  → { entries, bytes, hits, misses, charsSaved }   DELETE clears it
//      ?list adds lines: [{ key, text, voiceId, modelId, created, bytes }]; DELETE /api/tts/cache/<key> removes one
// Puppet packages (see puppet-package.mjs and docs/PUPPET_PACKAGE.md): installed puppets are puppets/<id>/{puppet.json, puppet.svg, README.md?, preview.png?}
// GET  /api/puppets            → [{ id, name, about, rig, defaults, url, … }]
// POST /api/puppets[?replace=1] (a .puppet zip, JSON { manifest, svg, readme? }, or a .glb model with ?name=) installs one → { puppet, warnings }; 422 { error, problems, warnings }; 409 { exists }
//                                 drawings: { left: svg, … }: its other profiles. Sent without profiles, or without one's drawing, it keeps those of the installed puppet it replaces (from, or manifest.id)
// POST /api/puppets/check      (the same body) → { ok, manifest, problems, warnings }: checks a package without installing it
// POST /api/puppets/export     JSON { manifest, svg? } → a .puppet file: an installed puppet (by manifest.id) with the manifest's fields changed, or a drawing sent along (Edgar)
// GET  /api/puppets/<id>/export → its .puppet file    GET /api/puppets/starter → the starter puppet (docs/puppet-starter)    DELETE /api/puppets/<id>
//   Every synthesized line is kept in .tts-cache/, so replays cost no credits.
// POST /mcp            the MCP endpoint, for Claude (mcp/http.mjs; the tools are mcp/tools.mjs). With sign-in on it needs an OAuth token:
//                      /.well-known/oauth-*, /oauth/register, /oauth/authorize, /oauth/token (oauth.mjs). See docs/MCP.md.
//
// The folders named here (data/, art/, audio/, fonts/, .tts-cache/, puppets/) are in Azure Blob Storage on the deployed site, not in the app (blob-store.mjs).
//
// Uses ElevenLabs' /with-timestamps endpoint: along with the mp3 it returns the
// start/end time of every character, which drives frame-accurate lip sync.
// Defaults: model eleven_turbo_v2_5, mp3_44100_128, a per-request character cap,
// and one retry on a transient failure.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { unzip, checkPackage, createLibrary, newerPuppets, packFiles, profileFile, LIMIT as PUPPET_LIMIT } from './puppet-package.mjs';
import { createBlobStore, mtimeOf } from './blob-store.mjs';
import { createAuth } from './auth.mjs';
import { createOAuth } from './oauth.mjs';
import { createMcpHttp } from './mcp/http.mjs';
import { createUploadLinks } from './upload-links.mjs';
import { createJsonFiles, createVersions, writeSafe } from './safe-files.mjs';
import { applyShow } from './shared/show-merge.mjs';
import { ASSET_KINDS, createAssetProjects } from './shared/asset-projects.mjs';
import { checkEffect, MAX_EFFECTS } from './shared/custom-effects.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// ---- tiny .env loader (no dependencies) ----
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

// ---- where what people make and upload is kept: Azure Blob Storage (when STORAGE_* are set), never the app's folder (blob-store.mjs) ----
// Everything below reads and writes files under blob.root. Every change is made in blob.change(() => …), which names the files it wrote (blob.sync) and
// deleted (blob.drop), and is answered only when it has resolved: then it is stored. If it throws, nothing was changed.
const KEPT_DIRS = ['data', 'art', 'audio', 'fonts', '.tts-cache', 'puppets'];
const blob = createBlobStore({ app: ROOT, dirs: KEPT_DIRS, shipped: 'puppets', newer: (names, read) => newerPuppets(ROOT, names, read) }); // (a puppet updated by a deploy beats an older stored copy)
if (blob.enabled) {
  try { await blob.open(); } catch (e) { // (started without it, everything would look deleted, and be saved over)
    console.error(`[blob] not starting: ${blob.where} can't be used: ${e.message}`);
    await blob.close();
    process.exit(1);
  }
  let stopping = false;
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { if (stopping) return; stopping = true; blob.close().finally(() => setTimeout(() => process.exit(0), 100)); }); // (100 ms: for the last answers to leave)
} else if (process.env.WEBSITE_SITE_NAME) { // on Azure App Service
  console.error('[blob] not starting: STORAGE_ACCOUNT_NAME, STORAGE_ACCOUNT_KEY and STORAGE_CONTAINER_NAME must be set, or what people save would be kept in the app\'s own folder');
  process.exit(1);
}

// ---- sign-in with Google (when GOOGLE_CLIENT_ID is set): every page, file and call but the login page needs a session ----
const auth = createAuth();
const uploads = createUploadLinks({ secret: (process.env.SESSION_SECRET || '').trim() }); // (upload-links.mjs)
if (auth.enabled) console.log('[auth] sign-in with Google is on');

const PORT = +(process.env.PORT || 8123);
// ---- the MCP endpoint (/mcp) and, with sign-in on, OAuth for it ----
const oauth = createOAuth({ auth, readBody });
// The tools behind /mcp call this server's own API on a loopback-only listener of their own (opened below, beside the main one),
// so they work whatever PORT is (on Windows App Service it is a named pipe, not a port).
let internalPort = 0;
const mcpHttp = createMcpHttp({ auth, oauth, port: () => internalPort, readRaw });
const API_KEY = (process.env.ELEVENLABS_API_KEY || '').trim();
const VOICE = (process.env.ELEVENLABS_VOICE || '').trim();
const MODEL_OVERRIDE = (process.env.ELEVENLABS_MODEL || '').trim();

const API = process.env.ELEVENLABS_API_BASE || 'https://api.elevenlabs.io/v1'; // override only for testing
const DEFAULT_MODEL_ID = 'eleven_turbo_v2_5';
const OUTPUT_FORMAT = 'mp3_44100_128';
const MAX_TEXT_CHARS = 1500;
const ATTEMPT_DEADLINE_MS = 15000;
const CACHE_MAX = 100; // identical lines are not billed twice while the server runs

// ---- voice string: <voiceId>[-<model>][-<speed>_<stability>_<similarity>] ----
//   UgBBYS2sOqTuMpoF3BR0
//   UgBBYS2sOqTuMpoF3BR0-1.0_0.5_0.75                (speed_stability_similarity)
//   UgBBYS2sOqTuMpoF3BR0-turbo_v2_5-0.95_0.65_0.8
const SETTINGS_SUFFIX = /(?:^|[-_])(\d+(?:\.\d+)?)_(\d+(?:\.\d+)?)_(\d+(?:\.\d+)?)$/;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
function parseVoice(raw) {
  const value = (raw || '').trim();
  const dash = value.indexOf('-');
  if (dash < 0) return { voiceId: value, modelId: null, settings: {} };
  const voiceId = value.slice(0, dash);
  let tail = value.slice(dash + 1);
  const settings = {};
  const m = tail.match(SETTINGS_SUFFIX);
  if (m) {
    settings.speed = clamp(parseFloat(m[1]), 0.7, 1.2);
    settings.stability = clamp(parseFloat(m[2]), 0, 1);
    settings.similarity_boost = clamp(parseFloat(m[3]), 0, 1);
    tail = tail.slice(0, tail.length - m[0].length);
  }
  const model = tail.replace(/^[-_]+|[-_]+$/g, '');
  return { voiceId, modelId: model ? (model.startsWith('eleven_') ? model : `eleven_${model}`) : null, settings };
}

const cache = new Map();

// ---- disk cache: a line is paid for once, then replayed from .tts-cache/ forever ----
// Keyed by voice + model + settings + exact text, so a different voice or model is a new line.
// The folder starts with a dot, so the static server never serves it.
const CACHE_DIR = process.env.TTS_CACHE_DIR || path.join(blob.root, '.tts-cache');
const stats = { hits: 0, misses: 0, charsSaved: 0 };
const cacheFile = (key) => path.join(CACHE_DIR, key + '.json');
function diskGet(key) {
  try { return JSON.parse(fs.readFileSync(cacheFile(key), 'utf8')); } catch { return null; }
}
function diskPut(key, entry) {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const tmp = cacheFile(key) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(entry));
    fs.renameSync(tmp, cacheFile(key)); // never leave a half-written entry
    blob.sync(cacheFile(key));
  } catch (e) { console.warn('[tts] could not write cache:', e.message); }
}
function cacheInfo() {
  let entries = 0, bytes = 0;
  try {
    for (const f of fs.readdirSync(CACHE_DIR)) {
      if (!f.endsWith('.json')) continue;
      entries++;
      bytes += fs.statSync(path.join(CACHE_DIR, f)).size;
    }
  } catch { /* no cache yet */ }
  return { entries, bytes, ...stats };
}
/** Every cached line, newest first, without its audio: what the View → Audio cache list shows. */
function cacheList() {
  const out = [];
  try {
    for (const f of fs.readdirSync(CACHE_DIR)) {
      if (!f.endsWith('.json')) continue;
      const file = path.join(CACHE_DIR, f);
      const st = fs.statSync(file);
      let e = {};
      try { e = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* unreadable: still listed, so it can be deleted */ }
      out.push({ key: f.slice(0, -5), text: e.text || '', voiceId: e.voiceId || '', modelId: e.modelId || '', created: e.created || st.mtime.toISOString(), bytes: st.size });
    }
  } catch { /* no cache yet */ }
  return out.sort((a, b) => (a.created < b.created ? 1 : -1));
}

async function synthesize(text, voiceStr, modelStr) {
  const voice = parseVoice(voiceStr || VOICE);
  if (!API_KEY || !voice.voiceId) {
    const err = new Error('ElevenLabs is not configured: set ELEVENLABS_API_KEY and ELEVENLABS_VOICE in .env');
    err.status = 503;
    throw err;
  }
  const spoken = String(text || '').trim().slice(0, MAX_TEXT_CHARS);
  if (!spoken) { const e = new Error('text is required'); e.status = 400; throw e; }
  const modelId = modelStr || MODEL_OVERRIDE || voice.modelId || DEFAULT_MODEL_ID;
  const body = {
    text: spoken,
    model_id: modelId,
    ...(Object.keys(voice.settings).length ? { voice_settings: voice.settings } : {}),
  };

  const key = crypto.createHash('sha1').update(JSON.stringify([voice.voiceId, body])).digest('hex');
  const hit = cache.get(key) || diskGet(key);
  if (hit) {
    cache.set(key, hit);
    stats.hits++; stats.charsSaved += spoken.length;
    console.log(`[tts] cache hit (${spoken.length} chars, no credits)`);
    return { ...hit, cached: true };
  }
  stats.misses++;

  const attempt = async () => {
    const res = await fetch(`${API}/text-to-speech/${encodeURIComponent(voice.voiceId)}/with-timestamps?output_format=${OUTPUT_FORMAT}`, {
      method: 'POST',
      headers: { 'xi-api-key': API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ATTEMPT_DEADLINE_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const e = new Error(`ElevenLabs ${res.status}: ${detail.slice(0, 300)}`);
      e.status = res.status;
      throw e;
    }
    return res.json();
  };

  let data;
  try {
    data = await attempt();
  } catch (e) {
    // retry once on a stall / network failure / 5xx; a 4xx is our request or key
    if (typeof e.status === 'number' && e.status < 500) throw e;
    console.warn(`[tts] attempt failed (${e.status ?? e.name}); retrying once`);
    data = await attempt();
  }
  const out = { audio_base64: data.audio_base64, alignment: data.alignment, normalized_alignment: data.normalized_alignment };
  cache.set(key, out);
  diskPut(key, { ...out, text: spoken, voiceId: voice.voiceId, modelId, created: new Date().toISOString() });
  console.log(`[tts] synthesized ${spoken.length} chars with ElevenLabs (cached for replays)`);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return out;
}

// ---- static files ----
const TYPES = { '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.md': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf' };
function serveStatic(req, res) {
  const { pathname, searchParams } = new URL(req.url, 'http://x');
  const url = decodeURIComponent(pathname);
  const rel = path.relative(ROOT, path.normalize(path.join(ROOT, url === '/' ? 'index.html' : url)));
  const file = path.join(KEPT_DIRS.includes(rel.split(path.sep)[0]) ? blob.root : ROOT, rel);
  if (rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).some((p) => p.startsWith('.')) || rel.split(path.sep)[0] === 'data') { // data/ only via /api/store
    res.writeHead(404).end('Not found');
    return;
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404).end('Not found'); return; }
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    // Art and sounds are listed with their version in the address (?v=<when it changed>): such an answer never changes, so the browser keeps it. The rest
    // (the app itself, puppets, fonts) is kept too, but checked each time: 304 with no body while it is the same. private: signing in guards it all.
    const etag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`, modified = new Date(Math.floor(st.mtimeMs / 1000) * 1000);
    const versioned = ['art', 'audio'].includes(rel.split(path.sep)[0]) && searchParams.get('v') === String(Math.round(st.mtimeMs));
    const caching = { 'Cache-Control': versioned ? 'private, max-age=31536000, immutable' : 'private, no-cache', ETag: etag, 'Last-Modified': modified.toUTCString() };
    const known = req.headers['if-none-match'], since = Date.parse(req.headers['if-modified-since'] || '');
    if (known ? known.split(',').some((x) => ['*', etag].includes(x.trim().replace(/^W\//, ''))) : since >= modified.getTime()) { res.writeHead(304, caching).end(); return; }
    const ifRange = req.headers['if-range']; // (part of a file that has changed since: all of it instead)
    const range = !ifRange || ifRange === etag || ifRange === caching['Last-Modified'] ? /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '') : null;
    if (range && (range[1] || range[2])) { // partial content, used by <video> to stream, loop and seek
      let start = range[1] ? +range[1] : Math.max(0, st.size - +range[2]);
      let end = range[1] && range[2] ? Math.min(+range[2], st.size - 1) : st.size - 1;
      if (start >= st.size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end(); return; }
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, ...caching });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
    // uploaded SVG art: never run anything in it, even when opened directly
    const inArt = ['art', 'puppets', 'fonts'].includes(rel.split(path.sep)[0]); // (puppets can be imported from anywhere too)
    const lock = inArt ? { 'X-Content-Type-Options': 'nosniff', ...(path.extname(file).toLowerCase() === '.svg' ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:" } : {}) } : {};
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', ...caching, ...lock });
    fs.createReadStream(file).pipe(res);
  });
}

const eleven = (p, init = {}) =>
  fetch(`${API}${p}`, { ...init, headers: { 'xi-api-key': API_KEY, ...(init.headers || {}) }, signal: AbortSignal.timeout(ATTEMPT_DEADLINE_MS) });
const elevenError = async (r) => {
  const body = await r.json().catch(() => ({}));
  const d = body.detail;
  return `ElevenLabs ${r.status}: ${typeof d === 'string' ? d : d?.message || d?.status || r.statusText}`;
};
async function readBody(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 20000) break; }
  return raw;
}
// ---- fonts for text on the stage, kept in fonts/ (fonts/fonts.json lists them) ----
// A font from Google Fonts is downloaded here once (its latin and latin-ext files, regular / bold / italic where it has them), so
// shows work offline and the page never asks Google for anything. Uploaded font files (TTF, OTF, WOFF, WOFF2) go in the same list.
// fonts.json = [{ family, source: 'google' | 'upload', category?, faces: [{ file, weight, style, range? }] }]
const FONT_DIR = path.join(blob.root, 'fonts'), FONT_LIST = path.join(FONT_DIR, 'fonts.json');
const FONT_MAX = 15 * 1024 * 1024;
const GOOGLE_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'; // (Google sends woff2 to a modern browser)
const fontFamilyOk = (f) => typeof f === 'string' && /^[A-Za-z0-9][A-Za-z0-9 \-]{0,60}$/.test(f);
/** The list as saved. Throws if it is there but can't be read, so that nobody saves over it. */
const readFonts = () => { let t; try { t = fs.readFileSync(FONT_LIST, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } const l = JSON.parse(t); return Array.isArray(l) ? l : []; };
const listFonts = () => { try { return readFonts(); } catch (e) { console.error(`[fonts] ${e.message}`); return []; } };
const saveFonts = (l) => { writeSafe(FONT_LIST, JSON.stringify(l, null, 2)); blob.sync(FONT_LIST); };
/** What kind of font file this is, by its first bytes (null: not a font). */
function sniffFont(b) {
  const tag = b.subarray(0, 4).toString('latin1');
  if (tag === 'wOF2') return '.woff2';
  if (tag === 'wOFF') return '.woff';
  if (tag === 'OTTO') return '.otf';
  if (tag === '\x00\x01\x00\x00' || tag === 'true') return '.ttf';
  return null;
}
let googleCatalog = null; // [{ family, category, popularity, styles: ['400', '700i', …] }], fetched once
async function googleFonts() {
  if (googleCatalog) return googleCatalog;
  const r = await fetch('https://fonts.google.com/metadata/fonts', { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Object.assign(new Error(`Google Fonts answered ${r.status}`), { status: 502 });
  const t = await r.text(), d = JSON.parse(t.slice(t.indexOf('{')));
  googleCatalog = (d.familyMetadataList || []).filter((f) => fontFamilyOk(f.family) && (f.subsets || []).includes('latin'))
    .map((f) => ({ family: f.family, category: f.category, popularity: f.popularity, styles: Object.keys(f.fonts || {}) }))
    .sort((a, b) => a.popularity - b.popularity);
  return googleCatalog;
}
const googleCss = async (query) => {
  const r = await fetch('https://fonts.googleapis.com/css2?' + query, { headers: { 'User-Agent': GOOGLE_UA }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Object.assign(new Error(`Google Fonts answered ${r.status}`), { status: 502 });
  return r.text();
};
const fromGstatic = async (url) => {
  if (!/^https:\/\/fonts\.gstatic\.com\//.test(url)) throw Object.assign(new Error('Unexpected font address'), { status: 502 });
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw Object.assign(new Error(`Google Fonts answered ${r.status}`), { status: 502 });
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > FONT_MAX || !sniffFont(buf)) throw Object.assign(new Error('Google Fonts sent something that is not a font'), { status: 502 });
  return buf;
};
/** Download a Google font family into fonts/. */
async function addGoogleFont(family) {
  const f = (await googleFonts()).find((x) => x.family === family);
  if (!f) throw Object.assign(new Error(`There is no Google font called "${family}"`), { status: 404 });
  const want = ['400', '700', '400i', '700i'].filter((s) => f.styles.includes(s));
  if (!want.length) want.push(f.styles.includes('400') ? '400' : f.styles[0]);
  const spec = want.map((s) => `${s.endsWith('i') ? 1 : 0},${parseInt(s, 10)}`).sort().join(';');
  const css = await googleCss(`family=${encodeURIComponent(family).replace(/%20/g, '+')}:ital,wght@${spec}&display=swap`);
  const faces = [], data = new Map(), slug = fileSlug(family);
  for (const m of css.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*{([^}]*)}/g)) {
    if (!['latin', 'latin-ext'].includes(m[1])) continue;
    const body = m[2], url = /url\((https:[^)]+)\)/.exec(body)?.[1];
    if (!url) continue;
    const weight = +(/font-weight:\s*(\d+)/.exec(body)?.[1] || 400), style = /font-style:\s*italic/.test(body) ? 'italic' : 'normal';
    const file = `${slug}-${weight}${style === 'italic' ? 'i' : ''}-${m[1]}.woff2`;
    data.set(path.join(FONT_DIR, file), await fromGstatic(url));
    faces.push({ file, weight, style, range: /unicode-range:\s*([^;]+);/.exec(body)?.[1].trim() });
  }
  if (!faces.length) throw Object.assign(new Error(`Google Fonts has no files for "${family}"`), { status: 502 });
  const entry = { family, source: 'google', category: f.category, faces };
  await blob.change(() => {
    for (const [file, buf] of data) { writeSafe(file, buf); blob.sync(file); }
    saveFonts([...readFonts().filter((x) => x.family !== family), entry]);
  });
  console.log(`[fonts] added ${family} from Google Fonts (${faces.length} files)`);
  return entry;
}
const previews = new Map(); // family → woff2 bytes of just its own name, for the font browser
async function fontPreview(family) {
  if (previews.has(family)) return previews.get(family);
  if (!(await googleFonts()).some((x) => x.family === family)) throw Object.assign(new Error('No such font'), { status: 404 });
  const css = await googleCss(`family=${encodeURIComponent(family).replace(/%20/g, '+')}&text=${encodeURIComponent(family + ' AaBbCc123')}`);
  const url = /url\((https:[^)]+)\)/.exec(css)?.[1];
  if (!url) throw Object.assign(new Error('No preview'), { status: 502 });
  const buf = await fromGstatic(url);
  if (previews.size > 400) previews.delete(previews.keys().next().value);
  previews.set(family, buf);
  return buf;
}

// ---- scene art: drawings, photos and videos placed on the stage, kept in art/ ----
const ART_DIR = path.join(blob.root, 'art');
const ART_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' };
const ART_VIDEO_EXT = new Set(['.mp4', '.webm', '.mov']);
const ART_MODEL_EXT = new Set(['.glb', '.gltf']); // 3D models (glTF): drawn by three.js in the editor
const ART_EXT = new Set(['.svg', '.jpeg', ...Object.values(ART_TYPES), ...ART_MODEL_EXT]);
const ART_MAX_MODEL = 100 * 1024 * 1024;
const ART_MAX_SVG = 10 * 1024 * 1024;
const ART_MAX_IMAGE = 20 * 1024 * 1024;
const ART_MAX_VIDEO = 300 * 1024 * 1024;
/** "My Beach (2).JPG" → "my-beach-2": the name of a file in the libraries (and what [show …] / [hide …] call art) */
const fileSlug = (name) => path.basename(String(name || ''), path.extname(String(name || ''))).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'file';
/** Width and height an SVG declares (viewBox, else width/height), so the page can keep its proportions. */
function svgSize(text) {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0] || '';
  const vb = /viewBox\s*=\s*["']\s*([-\d.e]+)[\s,]+([-\d.e]+)[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i.exec(tag);
  if (vb) return { w: +vb[3], h: +vb[4] };
  const num = (a) => parseFloat(new RegExp(`\\b${a}\\s*=\\s*["']?([\\d.]+)`, 'i').exec(tag)?.[1]);
  const w = num('width'), h = num('height');
  return w && h ? { w, h } : null;
}
/** Refuse SVGs that could run code or pull things in from elsewhere (they're shown on the stage and served from here). */
function svgProblem(text) {
  if (!/<svg\b/i.test(text)) return 'That file is not an SVG drawing.';
  if (/<script\b|<foreignObject\b|<iframe\b|<embed\b|<object\b/i.test(text)) return 'That SVG contains scripts or embedded content, which art can\'t have.';
  if (/\son[a-z]+\s*=/i.test(text)) return 'That SVG contains event handlers (onclick, onload…), which art can\'t have.';
  if (/javascript:/i.test(text)) return 'That SVG contains a javascript: link, which art can\'t have.';
  if (/(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/)/i.test(text)) return 'That SVG links to files on the internet; embed them in the drawing instead.';
  return null;
}
function listArt() {
  let files = [];
  try { files = fs.readdirSync(ART_DIR); } catch { return []; }
  return files
    .filter((f) => ART_EXT.has(path.extname(f).toLowerCase()) && !f.startsWith('.'))
    .map((f) => {
      const ext = path.extname(f).toLowerCase(), st = fs.statSync(path.join(ART_DIR, f));
      let size = null;
      if (ext === '.svg') try { size = svgSize(fs.readFileSync(path.join(ART_DIR, f), 'utf8').slice(0, 4000)); } catch { /* unreadable */ }
      return { name: fileSlug(f), file: f, kind: ART_VIDEO_EXT.has(ext) ? 'video' : ART_MODEL_EXT.has(ext) ? 'model' : 'image', url: `/art/${encodeURIComponent(f)}?v=${Math.round(st.mtimeMs)}`, w: size?.w || null, h: size?.h || null, bytes: st.size, added: st.mtimeMs };
    })
    .sort((a, b) => a.added - b.added);
}
/** A name for a new file in art/: the slug, or slug-2, slug-3… when it is taken. */
function freeArtName(base) {
  const taken = new Set(listArt().map((a) => a.name));
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}-${i}`;
  return name;
}

const naming = new Set(); // names being given to uploads right now
/** Keep an uploaded file (tmp) in dir, under a name that is free there: base, or base-2, base-3… taken(): the names in use. Returns its file name. */
async function keepUpload(dir, taken, base, ext, tmp) {
  for (let n = 0; n < 20; n++) {
    const used = taken(), at = (name) => path.join(dir, name);
    let name = base;
    for (let i = 2; used.has(name) || naming.has(at(name)); i++) name = `${base}-${i}`;
    naming.add(at(name));
    try { if (await blob.create(at(name + ext), tmp)) return name + ext; } finally { naming.delete(at(name)); } // (false: another server has just used it)
  }
  throw Object.assign(new Error('That was not saved: no free name was found for it. Try another name.'), { status: 409 });
}

// ---- backgrounds used to have a library of their own (backgrounds/): they are art now, and move into art/ ----
// Copied first and checked, and only then is the original removed. art/.bg-moved.json remembers { old name: { name, file } },
// which is how the page turns the [bg old-name] actions in a show into art.
const BG_DIR = path.join(ROOT, 'backgrounds');
const BG_MOVED = path.join(ART_DIR, '.bg-moved.json');
async function migrateBackgrounds() {
  let gone = [];
  const moved = await blob.change(() => {
    let moved = {};
    gone = [];
    try { moved = JSON.parse(fs.readFileSync(BG_MOVED, 'utf8')) || {}; } catch { /* none yet */ }
    let files = [];
    try { files = fs.readdirSync(BG_DIR); } catch { return moved; }
    files = files.filter((f) => ART_EXT.has(path.extname(f).toLowerCase()) && !f.startsWith('.'));
    if (!files.length) return moved;
    fs.mkdirSync(ART_DIR, { recursive: true });
    for (const f of files) {
      try {
        const src = path.join(BG_DIR, f), ext = path.extname(f).toLowerCase();
        const old = fileSlug(f), name = freeArtName(old), dest = path.join(ART_DIR, name + ext);
        fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
        if (fs.statSync(dest).size !== fs.statSync(src).size) { fs.unlinkSync(dest); throw new Error('the copy is not the same size'); }
        moved[old] = { name, file: name + ext };
        writeSafe(BG_MOVED, JSON.stringify(moved, null, 1));
        blob.sync(dest, BG_MOVED);
        gone.push({ src, to: name + ext });
      } catch (e) { console.warn(`[art] could not move background ${f}: ${e.message}`); }
    }
    return moved;
  });
  for (const { src, to } of gone) try { fs.unlinkSync(src); console.log(`[art] moved background ${path.basename(src)} into art/${to}`); } catch (e) { console.warn(`[art] ${src} was moved, but is still there: ${e.message}`); } // (only now: the copy is stored)
  return moved;
}
await migrateBackgrounds().catch((e) => console.warn(`[art] backgrounds not moved: ${e.message}`));
async function readBinary(req, max) {
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > max) { const e = new Error(`That is too large (max ${Math.round(max / 1048576)} MB)`); e.status = 413; throw e; }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
/** Check the bytes really are the image type claimed (magic numbers), so nothing else gets saved and served. */
function sniffImage(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length > 6 && buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  if (buf.length > 12 && buf.toString('ascii', 4, 8) === 'ftyp') { // a QuickTime or MP4 video (not a HEIC / AVIF still, which share the box)
    const brand = buf.toString('ascii', 8, 12);
    return /^(heic|heix|hevc|hevx|mif1|msf1|avif|avis)$/.test(brand) ? null : brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  if (buf.length > 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'video/webm';
  return null;
}

// ---- audio for composition tracks: uploaded sound files live in audio/ (served as static files) ----
const AUDIO_DIR = path.join(blob.root, 'audio');
const AUDIO_EXT = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac']);
const AUDIO_MAX = 100 * 1024 * 1024;
function listAudio() {
  let files = [];
  try { files = fs.readdirSync(AUDIO_DIR); } catch { return []; }
  return files
    .filter((f) => AUDIO_EXT.has(path.extname(f).toLowerCase()) && !f.startsWith('.'))
    .map((f) => {
      const st = fs.statSync(path.join(AUDIO_DIR, f));
      return { name: fileSlug(f), file: f, url: `/audio/${encodeURIComponent(f)}?v=${Math.round(st.mtimeMs)}`, bytes: st.size, added: st.mtimeMs };
    })
    .sort((a, b) => a.added - b.added);
}
/** What kind of sound file the bytes really are (magic numbers), or null. */
function sniffAudio(buf) {
  if (buf.length > 3 && buf.toString('ascii', 0, 3) === 'ID3') return '.mp3';
  if (buf.length > 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return (buf[1] & 0x06) === 0 ? '.aac' : '.mp3'; // MPEG / ADTS frame sync
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') return '.wav';
  if (buf.length > 4 && buf.toString('ascii', 0, 4) === 'OggS') return '.ogg';
  if (buf.length > 12 && buf.toString('ascii', 4, 8) === 'ftyp') return '.m4a';
  return null;
}

// ---- saved configuration (settings, scripts, pasted voice IDs) in data/*.json, shared by every browser ----
const DATA_DIR = path.join(blob.root, 'data');
const STORE_KEYS = new Set(['settings', 'scripts', 'customVoices']); // (compositions are files of their own: see shows, below)
const storeFile = (key) => path.join(DATA_DIR, key + '.json');
const jsonFiles = createJsonFiles(); // (safe-files.mjs)
/** What is saved under a key; null: nothing. Throws if it is there but can't be read, so that nobody saves over it. */
const storeRead = (key) => jsonFiles.read(storeFile(key));
function storeWrite(key, value) {
  jsonFiles.write(storeFile(key), value);
  blob.sync(storeFile(key));
}

// which show each art and sound file belongs to: data/assets.json (shared/asset-projects.mjs)
const assetShows = createAssetProjects({ read: () => { try { return storeRead('assets'); } catch (e) { console.error(`[save] assets.json: ${e.message}`); return null; } }, // (read once, as the server starts: it starts all the same)
  write: (v) => storeWrite('assets', v) });
/** The art or sound list with the shows each file is in; show: only that show's. */
const withShows = (kind, list, show = null) => list.map((f) => ({ ...f, shows: assetShows.showsOf(kind, f.file) })).filter((f) => !show || f.shows.includes(show));
/** DELETE of an art or sound file from one show: takes it out of it. Returns the other shows that have it (then the file stays). */
function leaveShow(kind, file, show) {
  assetShows.remove(kind, file, show);
  scanShows(); // (which shows there are now, and what any put there by hand use)
  return assetShows.showsOf(kind, file).filter((id) => showsIndex.has(id));
}

/** The custom effects in the library (data/effects.json). */
function readEffects() { const v = storeRead('effects'); return Array.isArray(v?.effects) ? v.effects : []; }

// ---- shows: each composition is a file of its own, data/shows/<folders…>/<name>.json, in folders the user makes ----
// A page names one by its path without .json, with / between folders: 'Christmas/2026/The big night'.
const SHOWS_DIR = path.join(DATA_DIR, 'shows');
const SHOWS_TRASH = path.join(SHOWS_DIR, '.trash'); // deleted or replaced shows go here, not away
const showsIndex = new Map(); // composition id → its path (kept by scanning and by writing)
const versions = createVersions(path.join(SHOWS_DIR, '.versions')); // each show as it was earlier (safe-files.mjs)
/** A path from a page, cleaned: folders and a name, none empty, none starting with a dot, no characters a file name can't have. null if it won't do. */
function showRel(p) {
  const parts = String(p ?? '').replace(/\\/g, '/').split('/').map((x) => x.trim()).filter(Boolean);
  if (!parts.length || parts.some((x) => x.startsWith('.') || /[<>:"|?*\x00-\x1f]/.test(x) || x.length > 120)) return null;
  return parts.join('/');
}
const showFile = (rel) => path.join(SHOWS_DIR, ...rel.split('/')) + '.json';
const showName = (name) => String(name || '').replace(/[\/\\<>:"|?*\x00-\x1f]+/g, '-').replace(/^[.\s]+/, '').trim().slice(0, 100) || 'Untitled show';
/** A path in a folder that no show has yet: the name, or "name (2)", … */
function freeShow(folder, name) {
  const base = showName(name), at = (n) => (folder ? folder + '/' : '') + n;
  for (let i = 1; ; i++) { const rel = at(i === 1 ? base : `${base} (${i})`); if (!fs.existsSync(showFile(rel))) return rel; }
}
function scanShows() {
  const shows = [], folders = [];
  showsIndex.clear();
  const walk = (dir, rel) => {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith('.')) continue;
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { folders.push(r); walk(path.join(dir, e.name), r); continue; }
      if (!e.isFile() || !e.name.toLowerCase().endsWith('.json')) continue;
      try {
        const comp = JSON.parse(fs.readFileSync(path.join(dir, e.name), 'utf8'));
        if (!comp || typeof comp !== 'object' || !Array.isArray(comp.scenes)) continue;
        const p = r.slice(0, -5);
        const modified = mtimeOf(path.join(dir, e.name));
        shows.push({ path: p, comp, modified });
        if (comp.id) { showsIndex.set(comp.id, p); if (!assetShows.has(comp.id)) assetShows.note(comp); } // (a show from before assets belonged to shows, or put there by hand: what it uses is its own)
      } catch (err) { console.warn(`[shows] ${r} is not a show:`, err.message); }
    }
  };
  walk(SHOWS_DIR, '');
  return { shows, folders, trashed: trashedIds() };
}
/** The ids of the shows in the trash: a page doesn't bring one of those back from its browser's copy. */
const trashSeen = new Map(); // file name → id (the files never change once there)
function trashedIds() {
  let names = [];
  try { names = fs.readdirSync(SHOWS_TRASH).filter((n) => n.toLowerCase().endsWith('.json')); } catch { return []; }
  const ids = new Set();
  for (const n of names) {
    if (!trashSeen.has(n)) { let id = null; try { id = JSON.parse(fs.readFileSync(path.join(SHOWS_TRASH, n), 'utf8'))?.id ?? null; } catch { /* not a show */ } trashSeen.set(n, id); }
    if (trashSeen.get(n)) ids.add(trashSeen.get(n));
  }
  return [...ids];
}
/** Where each show in the trash was (its file there → its path), kept beside them. patch: { file: path, or null to forget it }. */
function trashWhere(patch = null) {
  const file = path.join(SHOWS_TRASH, 'where.json');
  let all = {};
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { /* none yet */ }
  if (!patch) return all;
  for (const [k, v] of Object.entries(patch)) if (v === null) delete all[k]; else all[k] = v;
  try { writeSafe(file, JSON.stringify(all, null, 2)); blob.sync(file); } catch (e) { console.warn('[shows] where a deleted show was could not be kept:', e.message); }
  return all;
}
const toTrash = (rel) => {
  const to = path.join(SHOWS_TRASH, `${new Date().toISOString().replace(/[:.]/g, '-')} ${rel.replace(/\//g, ' - ').slice(-150)}.json`);
  try { fs.mkdirSync(SHOWS_TRASH, { recursive: true }); fs.renameSync(showFile(rel), to); blob.sync(to); } catch { /* already gone */ }
  if (fs.existsSync(showFile(rel))) throw new Error(`${rel} could not be moved to the trash`);
  blob.drop(showFile(rel));
  if (!fs.existsSync(to)) return null;
  trashWhere({ [path.basename(to)]: rel });
  return path.basename(to);
};
/** The shows in the trash, last deleted first: [{ file, name, scenes, deleted }]. */
function trashList() {
  let names = [];
  try { names = fs.readdirSync(SHOWS_TRASH); } catch { return []; }
  const out = [];
  for (const file of names) {
    const m = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z (.+)\.json$/i.exec(file);
    if (!m) continue;
    try { const c = JSON.parse(fs.readFileSync(path.join(SHOWS_TRASH, file), 'utf8')); if (Array.isArray(c?.scenes)) out.push({ file, name: c.name || m[6], scenes: c.scenes.length, deleted: Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) }); } catch { /* not a show */ }
  }
  return out.sort((a, b) => b.deleted - a.deleted);
}
/** Put a show in the trash back: in the folder it was in (made again if it is gone), under a name that is free. Returns { path, id }, or null if it isn't in the trash. */
function restoreTrashed(file) {
  if (!trashList().some((x) => x.file === file)) return null;
  const from = path.join(SHOWS_TRASH, file), comp = JSON.parse(fs.readFileSync(from, 'utf8')), folders = scanShows().folders;
  let rel = showRel(trashWhere()[file]);
  if (!rel) { // (deleted before that was kept: its name in the trash is the time, then its path with / as ' - ')
    const was = file.slice(25, -5);
    const folder = folders.filter((f) => was.startsWith(f.replace(/\//g, ' - ') + ' - ')).sort((a, b) => b.length - a.length)[0] || '';
    rel = folder ? `${folder}/${was.slice(folder.replace(/\//g, ' - ').length + 3)}` : was;
  }
  if (!comp.id || showsIndex.has(comp.id)) comp.id = crypto.randomBytes(8).toString('hex'); // (it is among the shows again already: this one is another)
  const { path: at } = writeShow(freeShow(relFolder(rel), relBase(rel)), comp);
  fs.unlinkSync(from);
  blob.drop(from);
  trashWhere({ [file]: null });
  return { path: at, id: comp.id };
}

// ---- each show's picture (a JPEG of its first scene, drawn by the start screen: editor/thumbs.mjs): data/shows/.thumbs/<id>.<key>.jpg ----
const THUMBS_DIR = path.join(SHOWS_DIR, '.thumbs');
const thumbOk = (id, key) => /^[\w-]{1,80}$/.test(id || '') && /^[0-9a-f]{16}$/.test(key || '');
/** { show id: the key of its picture } (the key says what it was drawn from) */
function thumbs() {
  let names = [];
  try { names = fs.readdirSync(THUMBS_DIR); } catch { /* none yet */ }
  return Object.fromEntries(names.map((f) => /^([\w-]{1,80})\.([0-9a-f]{16})\.jpg$/.exec(f)).filter(Boolean).map((m) => [m[1], m[2]]));
}

// ---- folders of shows: moving, renaming and deleting (the start screen's file browser) ----
const relFolder = (rel) => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '');
const relBase = (rel) => rel.slice(rel.lastIndexOf('/') + 1);
const showDir = (rel) => path.join(SHOWS_DIR, ...rel.split('/'));
const isDir = (rel) => { try { return fs.statSync(showDir(rel)).isDirectory(); } catch { return false; } };
/** Make a folder, or keep one that may be empty now. (Blob storage has no empty folders: a .keep file keeps it there.) */
function keepFolder(rel) {
  if (!rel) return;
  fs.mkdirSync(showDir(rel), { recursive: true });
  const keep = path.join(showDir(rel), '.keep');
  if (!fs.existsSync(keep)) fs.writeFileSync(keep, '');
  blob.sync(keep);
}
/** Every folder, by path (without reading the shows). */
function listFolders(rel = '') {
  let ents = [];
  try { ents = fs.readdirSync(rel ? showDir(rel) : SHOWS_DIR, { withFileTypes: true }); } catch { return []; }
  return ents.filter((e) => e.isDirectory() && !e.name.startsWith('.')).flatMap((e) => { const r = rel ? `${rel}/${e.name}` : e.name; return [r, ...listFolders(r)]; });
}
function filesUnder(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => { const p = path.join(dir, e.name); return e.isDirectory() ? filesUnder(p) : [p]; }); }
/** What the server knows of a show or folder's place, when it moves: at(path) is its new path, or null if it isn't one that moved. */
function replaced(at) {
  for (const [id, p] of showsIndex) { const n = at(p); if (n) showsIndex.set(id, n); }
}
/** Move or rename a show's file (the file itself is untouched, so its time stays). A name taken there: "name (2)". Returns its new path. */
function moveShowFile(from, to) {
  if (!fs.existsSync(showFile(from))) throw new Error(`"${relBase(from)}" is not there any more`);
  if (from === to) return to;
  const dest = from.toLowerCase() === to.toLowerCase() ? to : freeShow(relFolder(to), relBase(to));
  fs.mkdirSync(path.dirname(showFile(dest)), { recursive: true });
  fs.renameSync(showFile(from), showFile(dest));
  blob.sync(showFile(dest));
  blob.drop(showFile(from));
  replaced((p) => (p === from ? dest : null));
  keepFolder(relFolder(from));
  return dest;
}
/** Move or rename a folder, with all that is in it. A name taken there: "name (2)". Returns its new path. */
function moveFolder(from, to) {
  if (!isDir(from)) throw new Error(`The folder "${relBase(from)}" is not there any more`);
  if (from === to) return to;
  if (to.toLowerCase().startsWith(from.toLowerCase() + '/')) throw new Error(`The folder "${relBase(from)}" can't go inside itself`);
  let dest = to;
  if (from.toLowerCase() !== to.toLowerCase()) for (let i = 2; fs.existsSync(showDir(dest)); i++) dest = `${to} (${i})`;
  const files = filesUnder(showDir(from)).map((f) => path.relative(showDir(from), f));
  fs.mkdirSync(path.dirname(showDir(dest)), { recursive: true });
  fs.renameSync(showDir(from), showDir(dest));
  blob.sync(...files.map((f) => path.join(showDir(dest), f)));
  blob.drop(...files.map((f) => path.join(showDir(from), f)));
  replaced((p) => (p.startsWith(from + '/') ? dest + p.slice(from.length) : null));
  keepFolder(dest);
  keepFolder(relFolder(from));
  return dest;
}
/** Delete a folder: its shows go to the trash, then it and the folders in it go. One holding some other file (put there by hand) stays. Returns { files, folders }: to put it all back with. */
function trashFolder(rel) {
  if (!isDir(rel)) throw new Error(`The folder "${relBase(rel)}" is not there any more`);
  const under = (p) => p.startsWith(rel + '/');
  const files = scanShows().shows.filter((x) => under(x.path)).map((x) => toTrash(x.path)).filter(Boolean);
  const folders = [rel, ...listFolders(rel)];
  for (const f of [...folders].reverse()) {
    if (fs.readdirSync(showDir(f)).some((n) => n !== '.keep' && n !== '.DS_Store')) continue;
    for (const n of ['.keep', '.DS_Store']) { const p = path.join(showDir(f), n); if (fs.existsSync(p)) { fs.unlinkSync(p); blob.drop(p); } }
    fs.rmdirSync(showDir(f));
  }
  return { files, folders };
}
/** Write a show at a path. A show saved somewhere new (its id was elsewhere) moves there. Another show at that path: { conflict } unless overwrite (then that one goes to the trash).
 *  base: the time of the file the page loaded or last saved; if the file has been saved since (by another page), { stale, modified } and nothing is written. */
function writeShow(rel, comp, { overwrite = false, base = 0 } = {}) {
  const file = showFile(rel);
  if (base > 0) { // (the file it was loaded from: where it is now, if it moved)
    const was = showsIndex.get(comp.id), cur = was && fs.existsSync(showFile(was)) ? showFile(was) : fs.existsSync(file) ? file : null;
    const m = cur ? mtimeOf(cur) : 0;
    if (m > base + 1) return { stale: true, modified: m };
  }
  let there = null;
  try { there = JSON.parse(fs.readFileSync(file, 'utf8'))?.id ?? '?'; } catch { /* nothing there */ }
  const was = showsIndex.get(comp.id);
  if (there && there !== comp.id && was?.toLowerCase() !== rel.toLowerCase()) { // (a name differing only in capitals is the same file on a Mac)
    if (!overwrite) return { conflict: true };
    toTrash(rel);
    for (const [id, p] of showsIndex) if (p === rel) showsIndex.delete(id);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (was && was !== rel && fs.existsSync(showFile(was))) fs.renameSync(showFile(was), file); // moved or renamed: the same file, somewhere else
  if (fs.existsSync(file)) { // (its last version is kept, now and then)
    try { const v = versions.keep(comp.id, file); blob.sync(...v.made); blob.drop(...v.dropped); } catch (e) { console.warn(`[shows] no earlier version of ${rel} kept: ${e.message}`); }
  }
  writeSafe(file, JSON.stringify(comp, null, 2));
  blob.sync(file);
  if (was && was !== rel) blob.drop(showFile(was));
  showsIndex.set(comp.id, rel);
  assetShows.note(comp);
  return { path: rel, modified: mtimeOf(file) };
}
/** A show by its id, as its file is now: { rel, comp, modified }, or null if there is none. */
function readShow(id) {
  const read = () => {
    const rel = showsIndex.get(id);
    if (!rel) return null;
    try {
      const comp = JSON.parse(fs.readFileSync(showFile(rel), 'utf8'));
      if (comp?.id === id && Array.isArray(comp.scenes)) return { rel, comp, modified: mtimeOf(showFile(rel)) };
    } catch { /* moved by hand */ }
    return null;
  };
  const got = read();
  if (got) return got;
  const x = scanShows().shows.find((s) => s.comp.id === id); // (looks everywhere)
  return x ? { rel: x.path, comp: x.comp, modified: x.modified } : null;
}
/** Put a change into a show as its file is now (shared/show-merge.mjs). All of it in one go, nothing else runs in between: that is what keeps two savers
 *  from losing each other's changes. to: a new path for it. base: the time of the file the sender knows; force: the items to save over someone else's change.
 *  Returns { path, modified[, comp] }, { conflicts } (nothing saved), { conflict } (another show is at that path) or null (no such show). */
function patchShow(id, patch, { to = null, base = null, force = false } = {}) {
  const now = readShow(id);
  if (!now) return null;
  const { comp, conflicts } = applyShow(now.comp, patch, { force });
  if (!comp) return { conflicts };
  comp.id = id; comp.updated = Date.now();
  const out = writeShow(to || now.rel, comp);
  return out.conflict ? out : { ...out, ...(base == null || base === now.modified ? {} : { comp }) };
}
// once: the shows that were all in data/compositions.json become files (that file is kept, renamed, as a backup)
await blob.change(function moveToShows() {
  const old = storeFile('compositions');
  if (!fs.existsSync(old)) return;
  let list = null;
  try { list = JSON.parse(fs.readFileSync(old, 'utf8')); } catch { return; }
  scanShows();
  let n = 0;
  for (const c of Array.isArray(list) ? list : []) if (c && Array.isArray(c.scenes) && c.id && !showsIndex.has(c.id)) { writeShow(freeShow('', c.name), c); n++; }
  fs.renameSync(old, old + '.moved-to-shows');
  blob.sync(old + '.moved-to-shows');
  blob.drop(old);
  console.log(`[shows] ${n} composition(s) moved from data/compositions.json to data/shows/ (the old file is data/compositions.json.moved-to-shows)`);
}).catch((e) => console.error(`[shows] data/compositions.json was not moved: ${e.message}`));

scanShows(); // (so every show's files are known to be its own before any is deleted)

// files changed under us: another server stored newer ones (outside), or a change was taken back because it could not be stored
blob.onChange = (names, outside) => {
  jsonFiles.forget();
  assetShows.reload();
  scanShows();
  if (!outside) return;
  const at = (re) => names.some((n) => re.test(n));
  if (at(/^data\/shows\/(?!\.)/)) tellPages('shows', { id: null, from: null });
  for (const [kind, re] of [['art', /^art\//], ['audio', /^audio\//], ['fonts', /^fonts\//], ['effects', /^data\/effects\.json$/]]) if (at(re)) tellPages('library', { kind, from: null });
};
const tellPages = (event, data) => { for (const c of liveClients) c.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };

// ---- hot reload: watch the page's files and tell open pages ----
let puppetsQuiet = 0; // until then, changes in puppets/ are the server's own (an import), not edits to reload for
const BOOT_ID = crypto.randomBytes(6).toString('hex'); // pages reload when this changes, i.e. the server restarted
const liveClients = new Set();
const RELOAD_PROMPT = process.env.RELOAD_PROMPT ? process.env.RELOAD_PROMPT !== '0' : !!process.env.WEBSITE_SITE_NAME; // production: ask before reloading
if (process.env.LIVE_RELOAD !== '0') {
  const timers = new Map();
  try {
    const onChange = (dir) => (_evt, base) => {
      const name = base && (dir ? `${dir}/${base}` : base);
      if (!name || !/\.(html|m?js|css|svg)$/i.test(name) || base.startsWith('.')) return;
      clearTimeout(timers.get(name)); // editors fire several events per save
      timers.set(name, setTimeout(() => {
        timers.delete(name);
        if (!fs.existsSync(path.join(ROOT, name))) return; // mid-rename; the final name fires too
        console.log(`[live] ${name} changed → ${liveClients.size} page(s)`);
        for (const c of liveClients) c.write(`event: change\ndata: ${JSON.stringify({ file: name })}\n\n`);
      }, 120));
    };
    fs.watch(ROOT, onChange(''));
    for (const dir of ['shared', 'editor']) fs.watch(path.join(ROOT, dir), onChange(dir)); // modules the page imports
    if (fs.existsSync(path.join(ROOT, 'puppets'))) fs.watch(path.join(ROOT, 'puppets'), { recursive: true }, (evt, base) => { if (Date.now() > puppetsQuiet) onChange('puppets')(evt, base); }); // puppet drawings (not while one is being installed: the page loads it itself)
  } catch (e) { console.warn('[live] file watching unavailable:', e.message); }
  setInterval(() => { for (const c of liveClients) c.write(': ping\n\n'); }, 25000).unref();
}

/** Tell open pages a show changed on the server (saved, deleted, a folder made): they fetch the shows again (editor/history.mjs syncShows). */
function notifyShows(req, info) {
  const data = JSON.stringify({ ...info, from: String(req.headers['x-page'] || '').slice(0, 40) || null });
  for (const c of liveClients) c.write(`event: shows\ndata: ${data}\n\n`);
}

/** Tell open pages the art, audio, fonts or custom effects library changed (an upload through Claude's link, say): they fetch it again (app.js). */
function notifyLibrary(req, kind) {
  const data = JSON.stringify({ kind, from: String(req.headers['x-page'] || '').slice(0, 40) || null });
  for (const c of liveClients) c.write(`event: library\ndata: ${data}\n\n`);
}

const json = (res, status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

// ---- puppet packages ----
const PUPPETS_DIR = path.join(blob.root, 'puppets');
const puppetLib = createLibrary(PUPPETS_DIR);
async function readRaw(req, max) {
  const parts = [];
  let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error(`That is too large (max ${Math.round(max / 1048576)} MB).`), { status: 413 }); parts.push(c); }
  return Buffer.concat(parts);
}
/** A package from a request body: a zip (.puppet), or JSON { manifest, svg, readme? } (the files of a folder, picked one by one). */
function packageFrom(buf, req) {
  if (buf.toString('latin1', 0, 4) === 'glTF') { // a 3D model alone (?name=): a puppet of its own, its manifest made up
    const name = (new URL(req.url, 'http://x').searchParams.get('name') || 'New puppet').replace(/[^\p{L}\p{N} .'-]+/gu, ' ').trim().slice(0, 40) || 'New puppet';
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 32);
    return new Map([['puppet.json', Buffer.from(JSON.stringify({ format: 'edgar-puppet', formatVersion: 1, id: id.length > 1 ? id : 'new-puppet', name, rig: 'model', about: '3D puppet' }))], ['puppet.glb', buf]]);
  }
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) return unzip(buf);
  let body;
  try { body = JSON.parse(buf.toString('utf8')); } catch { throw Object.assign(new Error('That is not a puppet package: send a .puppet (zip) file, or puppet.json and puppet.svg.'), { status: 415 }); }
  const files = new Map();
  if (body.manifest != null) files.set('puppet.json', Buffer.from(typeof body.manifest === 'string' ? body.manifest : JSON.stringify(body.manifest)));
  if (typeof body.svg === 'string') files.set('puppet.svg', Buffer.from(body.svg));
  for (const [n, svg] of Object.entries(body.drawings || {})) if (typeof svg === 'string') files.set(profileFile(n), Buffer.from(svg));
  keepProfiles(files, body.from);
  if (typeof body.readme === 'string') files.set('README.md', Buffer.from(body.readme));
  return files;
}
/** A drawing sent by itself (the puppet editor's, install_puppet's) is the front: the other profiles of the installed puppet it came from, or replaces, stay with it unless the manifest says otherwise. */
function keepProfiles(files, from) {
  let m, old;
  try { m = JSON.parse(files.get('puppet.json').toString('utf8')); old = puppetLib.files(String(from || m.id)); } catch { return; } // (a new puppet, or no manifest: the check says so)
  const had = JSON.parse(old.get('puppet.json').toString('utf8')).profiles;
  if (!had || typeof m !== 'object') return;
  if (m.profiles === undefined) { m.profiles = had; files.set('puppet.json', Buffer.from(JSON.stringify(m))); }
  for (const n of Object.keys(m.profiles || {})) { const f = profileFile(n); if (n !== 'front' && !m.profiles[n]?.mirror && !files.has(f) && old.has(f)) files.set(f, old.get(f)); }
}
function sendPackage(res, files, id) {
  const zipped = packFiles(files);
  res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${id}.puppet"`, 'Content-Length': zipped.length });
  res.end(zipped);
}

const appServer = http.createServer(async (req, res) => {
  try {
    let { pathname, searchParams } = new URL(req.url, 'http://x');
    if (await oauth.handle(req, res, pathname, searchParams)) return; // (before the gate: Claude has no cookie; authorize signs people in itself)
    if (pathname === '/mcp') return await mcpHttp(req, res);
    if (pathname.startsWith('/api/upload/')) { // an upload link (upload-links.mjs): the link is the sign-in; on to the upload it was made for
      const to = uploads.take(req, res, pathname);
      if (!to) return;
      req.url = to;
      ({ pathname, searchParams } = new URL(req.url, 'http://x'));
    } else if (auth.gate(req, res, pathname)) return;
    const libKind = req.method !== 'GET' && /^\/api\/(art|audio|fonts|effects)(?:\/|$)/.exec(pathname)?.[1];
    if (libKind) res.on('finish', () => { if (res.statusCode < 300) notifyLibrary(req, libKind); }); // added, changed or deleted: open pages fetch that list again
    if (pathname.startsWith('/api/auth/') && await auth.handle(req, res, pathname, readBody, json)) return;
    if (pathname === '/login' && req.method === 'GET') { req.url = '/login.html'; return serveStatic(req, res); }
    if (pathname === '/api/tts/status') {
      const v = parseVoice(VOICE);
      return json(res, 200, { configured: !!(API_KEY && v.voiceId), voiceId: v.voiceId || null, modelId: MODEL_OVERRIDE || v.modelId || DEFAULT_MODEL_ID });
    }
    if (pathname === '/api/voices' && req.method === 'GET') {
      if (!API_KEY) return json(res, 503, { error: 'ELEVENLABS_API_KEY is not set' });
      const r = await eleven('/voices');
      if (!r.ok) return json(res, r.status, { error: await elevenError(r) });
      const { voices = [] } = await r.json();
      return json(res, 200, voices.map((v) => ({
        id: v.voice_id, name: v.name, category: v.category, preview: v.preview_url || null,
        gender: v.labels?.gender || '', age: v.labels?.age || '', accent: v.labels?.accent || '', useCase: v.labels?.use_case || '', language: v.labels?.language || v.verified_languages?.[0]?.language || '',
        description: v.labels?.descriptive || v.labels?.description || v.description || '',
      })));
    }
    // Search ElevenLabs' shared voice library (read-only, free).
    if (pathname === '/api/voice-library' && req.method === 'GET') {
      if (!API_KEY) return json(res, 503, { error: 'ELEVENLABS_API_KEY is not set' });
      const q = new URL(req.url, 'http://x').searchParams;
      const params = new URLSearchParams({ page_size: '20', page: q.get('page') || '0' });
      for (const k of ['search', 'gender', 'age', 'accent', 'language', 'use_cases', 'category', 'sort']) if (q.get(k)) params.set(k, q.get(k));
      const r = await eleven(`/shared-voices?${params}`);
      if (!r.ok) return json(res, r.status, { error: await elevenError(r) });
      const data = await r.json();
      return json(res, 200, {
        hasMore: !!data.has_more,
        voices: (data.voices || []).map((v) => ({
          ownerId: v.public_owner_id, id: v.voice_id, name: v.name,
          description: v.description || v.descriptive || '',
          gender: v.gender, age: v.age, accent: v.accent, language: v.language, useCase: v.use_case,
          preview: v.preview_url || null,
        })),
      });
    }
    // Add a shared-library voice to the account behind ELEVENLABS_API_KEY (uses a voice slot).
    if (pathname === '/api/voices/add' && req.method === 'POST') {
      if (!API_KEY) return json(res, 503, { error: 'ELEVENLABS_API_KEY is not set' });
      const { ownerId, voiceId, name } = JSON.parse((await readBody(req)) || '{}');
      if (!/^[A-Za-z0-9]+$/.test(ownerId || '') || !/^[A-Za-z0-9]+$/.test(voiceId || '')) return json(res, 400, { error: 'ownerId and voiceId are required' });
      const r = await eleven(`/voices/add/${ownerId}/${voiceId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_name: String(name || voiceId).slice(0, 100) }),
      });
      if (!r.ok) return json(res, r.status, { error: await elevenError(r) });
      const data = await r.json();
      console.log(`[voices] added ${name || voiceId} → ${data.voice_id}`);
      return json(res, 200, { id: data.voice_id, name });
    }
    if (pathname === '/api/livereload') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`retry: 1000\nevent: hello\ndata: ${JSON.stringify({ boot: BOOT_ID, enabled: process.env.LIVE_RELOAD !== '0', prompt: RELOAD_PROMPT })}\n\n`);
      liveClients.add(res);
      req.on('close', () => liveClients.delete(res));
      return;
    }
    if (pathname === '/api/store' && req.method === 'GET') {
      return json(res, 200, Object.fromEntries([...STORE_KEYS].map((k) => [k, storeRead(k)])));
    }
    if (pathname === '/api/effects' && req.method === 'GET') return json(res, 200, { effects: readEffects() });
    if (pathname === '/api/effects' && req.method === 'PUT') { // ?overwrite=1, a custom effect's definition as the body
      let def;
      try { def = checkEffect(JSON.parse((await readBinary(req, 512 * 1024)).toString('utf8') || 'null')); } catch (e) { return json(res, 422, { error: e.message }); }
      const [status, out] = await blob.change(() => {
        const list = readEffects(), i = list.findIndex((x) => x.id === def.id);
        if (i >= 0 && searchParams.get('overwrite') !== '1') return [409, { exists: def.id, error: `There is already an effect "${def.id}" (${list[i].kind}, "${list[i].name}"). Save it with overwrite to replace it, or give another id.` }];
        if (i < 0 && list.length >= MAX_EFFECTS) return [422, { error: `The library holds at most ${MAX_EFFECTS} custom effects: delete some first.` }];
        if (i >= 0) list[i] = def; else list.push(def);
        storeWrite('effects', { effects: list });
        return [200, { effect: def, replaced: i >= 0 }];
      });
      return json(res, status, out);
    }
    if (pathname.startsWith('/api/effects/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/effects/'.length));
      const found = await blob.change(() => {
        const list = readEffects(), next = list.filter((x) => x.id !== id);
        if (next.length === list.length) return false;
        storeWrite('effects', { effects: next });
        return true;
      });
      return found ? json(res, 200, { deleted: id }) : json(res, 404, { error: `There is no custom effect "${id}".` });
    }
    if (pathname === '/api/shows' && req.method === 'GET') return json(res, 200, scanShows());
    if (pathname === '/api/shows/versions' && req.method === 'GET') { // ?id=: a show's earlier versions, newest first; &at=: that one, whole
      const id = searchParams.get('id'), at = searchParams.get('at');
      if (!at) return json(res, 200, { versions: versions.list(id) });
      const file = versions.file(id, at);
      if (!file) return json(res, 404, { error: 'There is no such version' });
      return json(res, 200, { at, comp: JSON.parse(fs.readFileSync(file, 'utf8')) });
    }
    if (pathname === '/api/shows' && req.method === 'PUT') { // ?path=Folder/Name[&overwrite=1], the composition as the body
      const rel = showRel(searchParams.get('path'));
      if (!rel) return json(res, 400, { error: 'That is not a name a show can have' });
      const comp = JSON.parse((await readBinary(req, 20 * 1024 * 1024)).toString('utf8') || 'null');
      if (!comp || typeof comp !== 'object' || !comp.id || !Array.isArray(comp.scenes)) return json(res, 400, { error: 'Not a composition' });
      const out = await blob.change(() => {
        if (!showsIndex.has(comp.id)) scanShows(); // (a file put there by hand since: know where it is)
        return writeShow(rel, comp, { overwrite: searchParams.get('overwrite') === '1', base: +searchParams.get('base') || 0 });
      });
      if (!out.conflict && !out.stale) notifyShows(req, { id: comp.id, path: out.path });
      return json(res, out.conflict || out.stale ? 409 : 200, out.conflict ? { exists: rel } : out);
    }
    if (pathname === '/api/shows' && req.method === 'PATCH') { // { id, patch[, path, base, force] }: a change put into the show as it is now (patchShow)
      const ask = JSON.parse((await readBinary(req, 20 * 1024 * 1024)).toString('utf8') || 'null');
      if (!ask || typeof ask.id !== 'string' || !ask.patch || typeof ask.patch !== 'object') return json(res, 400, { error: 'Not a change to a show' });
      const to = ask.path ? showRel(ask.path) : null;
      if (ask.path && !to) return json(res, 400, { error: 'That is not a name a show can have' });
      const out = await blob.change(() => patchShow(ask.id, ask.patch, { to, base: ask.base ?? null, force: ask.force === true || (Array.isArray(ask.force) && ask.force) }));
      if (!out) return json(res, 404, { gone: true, error: 'That show is not there any more' });
      if (out.conflicts) return json(res, 409, out);
      if (out.conflict) return json(res, 409, { exists: to });
      notifyShows(req, { id: ask.id, path: out.path });
      return json(res, 200, out);
    }
    if (pathname === '/api/shows' && req.method === 'DELETE') { // ?path=: to data/shows/.trash
      const rel = showRel(searchParams.get('path'));
      if (!rel) return json(res, 400, { error: 'No such show' });
      const { file, gone } = await blob.change(() => {
        const file = toTrash(rel);
        let gone = null;
        for (const [id, p] of showsIndex) if (p === rel) { showsIndex.delete(id); gone = id; }
        return { file, gone };
      });
      notifyShows(req, { id: gone, path: rel, deleted: true });
      return json(res, 200, { deleted: rel, file }); // (file: its name in the trash, to put it back with)
    }
    if (pathname === '/api/shows/thumbs' && req.method === 'GET') return json(res, 200, { thumbs: thumbs() });
    if (pathname === '/api/shows/thumb' && ['GET', 'PUT'].includes(req.method)) { // ?id=&key=: a show's picture
      const id = searchParams.get('id'), key = searchParams.get('key');
      if (!thumbOk(id, key)) return json(res, 400, { error: 'No such picture' });
      const file = path.join(THUMBS_DIR, `${id}.${key}.jpg`);
      if (req.method === 'GET') {
        if (!fs.existsSync(file)) return json(res, 404, { error: 'No such picture' });
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
        return res.end(fs.readFileSync(file));
      }
      const pic = await readBinary(req, 512 * 1024);
      if (!(pic[0] === 0xff && pic[1] === 0xd8 && pic[2] === 0xff)) return json(res, 415, { error: 'Not a JPEG' });
      if (!showsIndex.has(id)) return json(res, 404, { error: 'No such show' });
      await blob.change(() => {
        const old = thumbs()[id];
        writeSafe(file, pic);
        blob.sync(file);
        if (old && old !== key) { const was = path.join(THUMBS_DIR, `${id}.${old}.jpg`); try { fs.unlinkSync(was); } catch { /* already gone */ } blob.drop(was); }
      });
      return json(res, 200, { id, key });
    }
    if (pathname === '/api/shows/trash' && req.method === 'GET') return json(res, 200, { shows: trashList() });
    if (pathname === '/api/shows/trash' && req.method === 'POST') { // { shows, folders }: paths, all to the trash. Answers { files, folders, errors }: the first two put them back (restore)
      const ask = JSON.parse((await readBody(req)) || '{}');
      const out = await blob.change(() => {
        const out = { files: [], folders: [], errors: [] };
        scanShows();
        for (const p of [ask.shows || []].flat()) try {
          const rel = showRel(p);
          if (!rel || !fs.existsSync(showFile(rel))) throw new Error(`"${relBase(String(p))}" is not there any more`);
          out.files.push(toTrash(rel));
          keepFolder(relFolder(rel));
        } catch (e) { out.errors.push(e.message); }
        for (const p of [ask.folders || []].flat()) try {
          const rel = showRel(p);
          if (!rel) throw new Error('That is not a folder');
          const got = trashFolder(rel);
          out.files.push(...got.files); out.folders.push(...got.folders);
          keepFolder(relFolder(rel));
        } catch (e) { out.errors.push(e.message); }
        scanShows();
        return out;
      });
      notifyShows(req, { id: null, deleted: true });
      return json(res, 200, out);
    }
    if (pathname === '/api/shows/restore' && req.method === 'POST') { // { file } or { files, folders }: shows in the trash go back among the shows (and empty folders are made again)
      const ask = JSON.parse((await readBody(req)) || '{}'), files = [ask.files || ask.file || []].flat().map(String);
      const back = await blob.change(() => {
        for (const f of [ask.folders || []].flat()) { const rel = showRel(f); if (rel) keepFolder(rel); }
        return files.map(restoreTrashed).filter(Boolean);
      });
      if (files.length && !back.length) return json(res, 404, { error: 'That show is not in the trash' });
      notifyShows(req, back[0] || { id: null, folder: true });
      return json(res, 200, { ...back[0], shows: back });
    }
    if (pathname === '/api/shows/move' && req.method === 'POST') { // { items: [{ from, to, folder }] }: whole paths, old and new. Answers { moved: the same, as they ended up, errors }
      const items = JSON.parse((await readBody(req)) || '{}').items;
      const out = await blob.change(() => {
        const out = { moved: [], errors: [] };
        scanShows();
        for (const it of Array.isArray(items) ? items : []) try {
          const from = showRel(it?.from), to = showRel(it?.to);
          if (!from || !to) throw new Error('That is not a name it can have');
          out.moved.push({ from, to: it.folder ? moveFolder(from, to) : moveShowFile(from, to), folder: !!it.folder });
        } catch (e) { out.errors.push(e.message); }
        return out;
      });
      if (out.moved.length) notifyShows(req, { id: null, moved: true });
      return json(res, 200, out);
    }
    if (pathname === '/api/shows/folder' && req.method === 'GET') return json(res, 200, { folders: listFolders() });
    if (pathname === '/api/shows/folder' && req.method === 'POST') { // { path }: a new folder (and any folders on the way to it)
      const rel = showRel(JSON.parse((await readBody(req)) || '{}').path);
      if (!rel) return json(res, 400, { error: 'That is not a name a folder can have' });
      await blob.change(() => keepFolder(rel));
      notifyShows(req, { id: null, path: rel, folder: true });
      return json(res, 200, { path: rel });
    }
    if (pathname === '/api/store/compositions' && req.method === 'PUT') { // (a page from before shows were files: each composition goes to its file)
      const list = JSON.parse((await readBinary(req, 20 * 1024 * 1024)).toString('utf8') || 'null');
      await blob.change(() => {
        if (!showsIndex.size) scanShows();
        for (const c of Array.isArray(list) ? list : []) if (c?.id && Array.isArray(c.scenes)) writeShow(showsIndex.get(c.id) || freeShow('', c.name), c, { overwrite: true });
      });
      return json(res, 200, { saved: 'compositions' });
    }
    if (pathname.startsWith('/api/store/')) {
      const key = pathname.slice('/api/store/'.length);
      if (!STORE_KEYS.has(key)) return json(res, 404, { error: 'Unknown store key' });
      if (req.method === 'PUT') {
        const value = JSON.parse((await readBinary(req, 5 * 1024 * 1024)).toString('utf8') || 'null');
        await blob.change(() => storeWrite(key, value));
        return json(res, 200, { saved: key });
      }
      if (req.method === 'PATCH') { // merge some keys into an object (pages save only what they changed)
        const patch = JSON.parse((await readBinary(req, 5 * 1024 * 1024)).toString('utf8') || '{}');
        await blob.change(() => {
          const cur = storeRead(key);
          const next = { ...(cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {}), ...patch };
          for (const [k, v] of Object.entries(patch)) if (v === null) delete next[k];
          storeWrite(key, next);
        });
        return json(res, 200, { saved: key });
      }
      if (req.method === 'DELETE') {
        await blob.change(() => { jsonFiles.remove(storeFile(key)); blob.drop(storeFile(key)); });
        return json(res, 200, { deleted: key });
      }
    }
    if (pathname === '/api/audio' && req.method === 'GET') return json(res, 200, withShows('audio', listAudio(), searchParams.get('show')));
    if (pathname === '/api/audio' && req.method === 'POST') {
      fs.mkdirSync(AUDIO_DIR, { recursive: true });
      const tmp = path.join(AUDIO_DIR, `.upload-${crypto.randomUUID()}`);
      let bytes = 0;
      try {
        await new Promise((resolve, reject) => {
          const out = fs.createWriteStream(tmp);
          req.on('data', (c) => {
            bytes += c.length;
            if (bytes > AUDIO_MAX) { req.destroy(); out.destroy(); reject(Object.assign(new Error('File is too large (max 100 MB)'), { status: 413 })); }
          });
          req.on('error', reject);
          out.on('error', reject);
          out.on('finish', resolve);
          req.pipe(out);
        });
        const head = Buffer.alloc(16);
        const fd = fs.openSync(tmp, 'r'); fs.readSync(fd, head, 0, 16, 0); fs.closeSync(fd);
        const ext = sniffAudio(head);
        if (!ext) throw Object.assign(new Error('Use an MP3, WAV, OGG, M4A or AAC sound file.'), { status: 415 });
        const file = await keepUpload(AUDIO_DIR, () => new Set(listAudio().map((a) => a.name)), fileSlug(new URL(req.url, 'http://x').searchParams.get('name')), ext, tmp);
        console.log(`[audio] added ${file} (${Math.round(bytes / 1024)} KB)`);
        await blob.change(() => assetShows.add(searchParams.get('show'), { audio: [file] }));
        return json(res, 200, withShows('audio', listAudio().filter((a) => a.file === file))[0]);
      } catch (e) {
        try { fs.unlinkSync(tmp); } catch { /* not written */ }
        throw e;
      }
    }
    if (pathname.startsWith('/api/audio/') && req.method === 'DELETE') {
      const file = path.basename(decodeURIComponent(pathname.slice('/api/audio/'.length)));
      if (!AUDIO_EXT.has(path.extname(file).toLowerCase()) || file.startsWith('.')) return json(res, 400, { error: 'Not an audio file' });
      const others = await blob.change(() => {
        if (!fs.existsSync(path.join(AUDIO_DIR, file))) return null;
        const others = searchParams.get('show') ? leaveShow('audio', file, searchParams.get('show')) : [];
        if (others.length) return others;
        fs.unlinkSync(path.join(AUDIO_DIR, file));
        assetShows.remove('audio', file);
        blob.drop(path.join(AUDIO_DIR, file));
        return others;
      });
      if (!others) return json(res, 404, { error: 'No such audio file' });
      if (others.length) return json(res, 200, { removed: file, keptFor: others });
      console.log(`[audio] deleted ${file}`);
      return json(res, 200, { deleted: file });
    }
    if (pathname === '/api/puppets' && req.method === 'GET') return json(res, 200, puppetLib.list());
    if ((pathname === '/api/puppets' || pathname === '/api/puppets/check') && req.method === 'POST') {
      const pkg = checkPackage(packageFrom(await readRaw(req, PUPPET_LIMIT.zip), req));
      if (pathname.endsWith('/check')) return json(res, 200, { ok: !pkg.problems.length, manifest: pkg.manifest, problems: pkg.problems, warnings: pkg.warnings });
      if (pkg.problems.length) return json(res, 422, { error: `That puppet can't be installed: ${pkg.problems.length} problem${pkg.problems.length > 1 ? 's' : ''}.`, problems: pkg.problems, warnings: pkg.warnings });
      try {
        puppetsQuiet = Date.now() + 2000;
        const puppet = await blob.change(() => {
          const p = puppetLib.install(pkg, { replace: new URL(req.url, 'http://x').searchParams.get('replace') === '1' });
          blob.syncDir(path.join(PUPPETS_DIR, p.id));
          return p;
        });
        console.log(`[puppets] installed ${puppet.id} (${puppet.name})`);
        return json(res, 200, { puppet, warnings: pkg.warnings });
      } catch (e) { if (e.exists) return json(res, 409, { error: e.message, exists: e.exists }); throw e; }
    }
    if (pathname === '/api/puppets/export' && req.method === 'POST') {
      const body = JSON.parse((await readRaw(req, 15 * 1024 * 1024)).toString('utf8') || '{}');
      const id = String(body.from || body.manifest?.id || ''); // from: the installed puppet it is made from (it may get a new id)
      const files = typeof body.svg === 'string' ? new Map([['puppet.svg', Buffer.from(body.svg)]]) : puppetLib.files(id);
      const installed = files.has('puppet.json') ? JSON.parse(files.get('puppet.json').toString('utf8')) : {};
      files.set('puppet.json', Buffer.from(JSON.stringify({ ...installed, ...body.manifest, defaults: { ...installed.defaults, ...body.manifest?.defaults } })));
      if (typeof body.svg === 'string') keepProfiles(files, body.from);
      const pkg = checkPackage(files);
      if (pkg.problems.length) return json(res, 422, { error: 'That puppet can\'t be packed.', problems: pkg.problems });
      pkg.files.set('puppet.json', Buffer.from(JSON.stringify(pkg.manifest, null, 2) + '\n'));
      return sendPackage(res, pkg.files, pkg.manifest.id);
    }
    if (pathname === '/api/puppets/starter' && req.method === 'GET') {
      const dir = path.join(ROOT, 'docs', 'puppet-starter'), files = new Map();
      for (const k of ['puppet.json', 'puppet.svg', 'README.md']) if (fs.existsSync(path.join(dir, k))) files.set(k, fs.readFileSync(path.join(dir, k)));
      return sendPackage(res, files, 'starter');
    }
    const pm = /^\/api\/puppets\/([a-z][a-z0-9-]{1,31})(\/export)?$/.exec(pathname);
    if (pm && pm[2] && req.method === 'GET') return sendPackage(res, puppetLib.files(pm[1]), pm[1]);
    if (pm && !pm[2] && req.method === 'DELETE') { puppetsQuiet = Date.now() + 2000; await blob.change(() => { puppetLib.remove(pm[1]); blob.syncDir(path.join(PUPPETS_DIR, pm[1])); }); console.log(`[puppets] removed ${pm[1]}`); return json(res, 200, { ok: true }); }
    if (pathname === '/api/fonts' && req.method === 'GET') return json(res, 200, listFonts());
    if (pathname === '/api/fonts/google' && req.method === 'GET') {
      const q = new URL(req.url, 'http://x').searchParams, words = (q.get('search') || '').toLowerCase().split(/\s+/).filter(Boolean), cat = q.get('category') || '';
      const all = (await googleFonts()).filter((f) => (!cat || f.category === cat) && words.every((w) => f.family.toLowerCase().includes(w)));
      const page = Math.max(0, +q.get('page') || 0);
      return json(res, 200, { total: all.length, fonts: all.slice(page * 40, page * 40 + 40).map(({ family, category, styles }) => ({ family, category, styles })) });
    }
    if (pathname === '/api/fonts/google' && req.method === 'POST') {
      const { family } = JSON.parse((await readBody(req)) || '{}');
      if (!fontFamilyOk(family)) return json(res, 400, { error: 'Which font?' });
      return json(res, 200, await addGoogleFont(family));
    }
    if (pathname === '/api/fonts/preview' && req.method === 'GET') {
      const family = new URL(req.url, 'http://x').searchParams.get('family');
      if (!fontFamilyOk(family)) return json(res, 400, { error: 'Which font?' });
      const buf = await fontPreview(family);
      res.writeHead(200, { 'Content-Type': 'font/woff2', 'Content-Length': buf.length, 'Cache-Control': 'max-age=86400' });
      return res.end(buf);
    }
    if (pathname === '/api/fonts' && req.method === 'POST') { // an uploaded font file: ?name=<the family to call it>
      const chunks = []; let bytes = 0;
      for await (const c of req) { bytes += c.length; if (bytes > FONT_MAX) return json(res, 413, { error: 'That font file is too large (max 15 MB)' }); chunks.push(c); }
      const buf = Buffer.concat(chunks), ext = sniffFont(buf);
      if (!ext) return json(res, 415, { error: 'That is not a font file (TTF, OTF, WOFF or WOFF2).' });
      const q = new URL(req.url, 'http://x').searchParams;
      const family = String(q.get('name') || '').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/[^A-Za-z0-9 \-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'My font';
      if (!fontFamilyOk(family)) return json(res, 400, { error: 'Give the font a name with letters and numbers.' });
      const weight = /bold|black|heavy/i.test(q.get('name') || '') ? 700 : 400, style = /italic|oblique/i.test(q.get('name') || '') ? 'italic' : 'normal';
      const file = `${fileSlug(family)}-${weight}${style === 'italic' ? 'i' : ''}-${Date.now().toString(36)}${ext}`;
      const entry = await blob.change(() => {
        writeSafe(path.join(FONT_DIR, file), buf);
        blob.sync(path.join(FONT_DIR, file));
        const list = readFonts(), base = family.replace(/\s*\b(regular|bold|italic|oblique|black|heavy)\b/gi, '').trim() || family;
        let entry = list.find((x) => x.family === base && x.source === 'upload');
        if (!entry) list.push((entry = { family: base, source: 'upload', faces: [] }));
        entry.faces = entry.faces.filter((f) => !(f.weight === weight && f.style === style)).concat({ file, weight, style });
        saveFonts(list);
        return entry;
      });
      console.log(`[fonts] uploaded ${file} as ${entry.family}`);
      return json(res, 200, entry);
    }
    if (pathname.startsWith('/api/fonts/') && req.method === 'DELETE') {
      const family = decodeURIComponent(pathname.slice('/api/fonts/'.length));
      const found = await blob.change(() => {
        const list = readFonts(), gone = list.find((x) => x.family === family);
        if (!gone) return false;
        for (const f of gone.faces) { try { fs.unlinkSync(path.join(FONT_DIR, path.basename(f.file))); } catch { /* already gone */ } blob.drop(path.join(FONT_DIR, path.basename(f.file))); }
        saveFonts(list.filter((x) => x !== gone));
        return true;
      });
      if (!found) return json(res, 404, { error: 'No such font' });
      console.log(`[fonts] removed ${family}`);
      return json(res, 200, { ok: true });
    }
    if (pathname === '/api/assets/import' && req.method === 'POST') { // files other shows have (or none): in this show too
      const { to, from, ...want } = JSON.parse((await readBinary(req, 1024 * 1024)).toString('utf8') || '{}');
      if (!assetShows.okId(to)) return json(res, 400, { error: 'Which show?' });
      const src = !want.art && !want.audio && from ? assetShows.filesOf(from) : want;
      const there = { art: new Set(listArt().map((f) => f.file)), audio: new Set(listAudio().map((f) => f.file)) };
      const files = Object.fromEntries(ASSET_KINDS.map((k) => [k, (Array.isArray(src[k]) ? src[k] : []).filter((f) => there[k].has(f))]));
      await blob.change(() => assetShows.add(to, files));
      for (const k of ASSET_KINDS) if (files[k].length) notifyLibrary(req, k);
      return json(res, 200, files);
    }
    if (pathname === '/api/upload-links' && req.method === 'POST') { // { kind: art | sound | font, name, show? } → { path, expires }
      const { kind, name, show } = JSON.parse((await readBody(req)) || '{}');
      return json(res, 200, uploads.make({ kind, name, show, who: auth.user(req, res)?.email || '' }));
    }
    if (pathname === '/api/art' && req.method === 'GET') return json(res, 200, withShows('art', listArt(), searchParams.get('show')));
    if (pathname === '/api/art' && req.method === 'POST') {
      // stream to a hidden temp file (videos can be large), then check what it really is
      fs.mkdirSync(ART_DIR, { recursive: true });
      const tmp = path.join(ART_DIR, `.upload-${crypto.randomUUID()}`);
      let bytes = 0;
      try {
        await new Promise((resolve, reject) => {
          const out = fs.createWriteStream(tmp);
          req.on('data', (c) => {
            bytes += c.length;
            if (bytes > ART_MAX_VIDEO) { req.destroy(); out.destroy(); reject(Object.assign(new Error('That file is too large (max 300 MB for a video)'), { status: 413 })); }
          });
          req.on('error', reject);
          out.on('error', reject);
          out.on('finish', resolve);
          req.pipe(out);
        });
        const head = Buffer.alloc(16);
        const fd = fs.openSync(tmp, 'r'); const got = fs.readSync(fd, head, 0, 16, 0); fs.closeSync(fd);
        const type = sniffImage(head.subarray(0, got));
        let ext;
        if (type) {
          if (type.startsWith('image/') && bytes > ART_MAX_IMAGE) throw Object.assign(new Error('That image is too large (max 20 MB)'), { status: 413 });
          ext = ART_TYPES[type];
        } else if (head.subarray(0, 4).toString('latin1') === 'glTF') { // a binary glTF model (.glb): everything in one file
          if (bytes > ART_MAX_MODEL) throw Object.assign(new Error('That model is too large (max 100 MB)'), { status: 413 });
          ext = '.glb';
        } else if (/\.gltf$/i.test(new URL(req.url, 'http://x').searchParams.get('name') || '')) { // a glTF model as JSON: only if it needs no other files
          if (bytes > ART_MAX_MODEL) throw Object.assign(new Error('That model is too large (max 100 MB)'), { status: 413 });
          let g;
          try { g = JSON.parse(fs.readFileSync(tmp, 'utf8')); } catch { throw Object.assign(new Error('That .gltf file is not valid glTF (JSON).'), { status: 415 }); }
          if (!g?.asset?.version) throw Object.assign(new Error('That .gltf file is not valid glTF.'), { status: 415 });
          if ([...(g.buffers || []), ...(g.images || [])].some((b) => b.uri && !/^data:/i.test(b.uri))) throw Object.assign(new Error('That .gltf file uses other files (textures or a .bin). Export it as one .glb file instead.'), { status: 415 });
          ext = '.gltf';
        } else { // not a picture or a video by its bytes: it has to be an SVG drawing
          if (bytes > ART_MAX_SVG) throw Object.assign(new Error('That drawing is too large (max 10 MB)'), { status: 413 });
          const why = svgProblem(fs.readFileSync(tmp, 'utf8'));
          if (why) throw Object.assign(new Error(why), { status: 415 });
          ext = '.svg';
        }
        const file = await keepUpload(ART_DIR, () => new Set(listArt().map((a) => a.name)), fileSlug(new URL(req.url, 'http://x').searchParams.get('name')), ext, tmp);
        console.log(`[art] added ${file} (${Math.round(bytes / 1024)} KB)`);
        await blob.change(() => assetShows.add(searchParams.get('show'), { art: [file] }));
        return json(res, 200, withShows('art', listArt().filter((a) => a.file === file))[0]);
      } catch (e) {
        try { fs.unlinkSync(tmp); } catch { /* not written */ }
        if (!e.status) e.status = 415;
        throw e;
      }
    }
    if (pathname === '/api/art/migrate-backgrounds' && req.method === 'POST') return json(res, 200, await migrateBackgrounds());
    if (pathname.startsWith('/api/art/') && req.method === 'DELETE') {
      const file = path.basename(decodeURIComponent(pathname.slice('/api/art/'.length)));
      if (!ART_EXT.has(path.extname(file).toLowerCase()) || file.startsWith('.')) return json(res, 400, { error: 'Not an art file' });
      const others = await blob.change(() => {
        if (!fs.existsSync(path.join(ART_DIR, file))) return null;
        const others = searchParams.get('show') ? leaveShow('art', file, searchParams.get('show')) : [];
        if (others.length) return others;
        fs.unlinkSync(path.join(ART_DIR, file));
        assetShows.remove('art', file);
        blob.drop(path.join(ART_DIR, file));
        return others;
      });
      if (!others) return json(res, 404, { error: 'No such art' });
      if (others.length) return json(res, 200, { removed: file, keptFor: others });
      console.log(`[art] deleted ${file}`);
      return json(res, 200, { deleted: file });
    }
    if (pathname === '/api/tts/cache' && req.method === 'GET') return json(res, 200, searchParams.has('list') ? { ...cacheInfo(), lines: cacheList() } : cacheInfo());
    if (pathname.startsWith('/api/tts/cache/') && req.method === 'DELETE') { // one line: the next play makes it again
      const key = pathname.slice('/api/tts/cache/'.length);
      if (!/^[0-9a-f]{40}$/.test(key)) return json(res, 400, { error: 'Not a cache key' });
      cache.delete(key);
      const found = await blob.change(() => { try { fs.unlinkSync(cacheFile(key)); } catch { return false; } blob.drop(cacheFile(key)); return true; });
      if (!found) return json(res, 404, { error: 'No such cached line' });
      return json(res, 200, { deleted: key });
    }
    if (pathname === '/api/tts/cache' && req.method === 'DELETE') {
      cache.clear();
      const removed = await blob.change(() => {
        let n = 0;
        try {
          for (const f of fs.readdirSync(CACHE_DIR)) if (f.endsWith('.json')) { fs.unlinkSync(path.join(CACHE_DIR, f)); n++; }
        } catch { /* nothing cached */ }
        blob.syncDir(CACHE_DIR);
        return n;
      });
      console.log(`[tts] cache cleared (${removed} lines)`);
      return json(res, 200, { removed });
    }
    if (pathname === '/api/tts' && req.method === 'POST') {
      const { text, voice, model } = JSON.parse((await readBody(req)) || '{}');
      return json(res, 200, await synthesize(text, voice, model));
    }
    if (req.method === 'GET') return serveStatic(req, res);
    res.writeHead(405).end();
  } catch (e) {
    json(res, e.status && e.status < 600 ? e.status : 500, { error: e.message });
  }
});
appServer.listen(PORT, () => {
  const v = parseVoice(VOICE);
  console.log(`PuppetMaster on http://localhost:${PORT}  ·  ElevenLabs ${API_KEY && v.voiceId ? `ready (voice ${v.voiceId})` : 'not configured (see .env.example)'}`);
});
// the loopback listener for the MCP tools' own calls (see internalPort above): the same handler, on 127.0.0.1 only
// (keepAliveTimeout 0: it never closes an idle connection, the calls' side does. Otherwise, when a slow disk holds the server up past the usual 5 s, it
// closes one just as a call is sent on it, and the call fails with ECONNRESET)
http.createServer({ keepAliveTimeout: 0 }, (req, res) => appServer.emit('request', req, res)).listen(0, '127.0.0.1', function () { internalPort = this.address().port; });
