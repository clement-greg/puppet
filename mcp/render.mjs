// Pictures of a puppet, for a model to look at: a headless Chrome (or Edge, or Chromium) opens /render.html on the PuppetMaster
// server, draws a grid of posed copies (renderSheet in render.js) and this takes a PNG of it. Spoken to over the DevTools protocol
// with Node's own WebSocket, so nothing to install. The browser starts on the first picture and stops after a few idle minutes.
// On Azure App Service (Linux) there is no browser: installChromium() fetches Chrome for Testing's headless shell and the libraries it needs
// into /home when the server first starts, and reuses them on later starts (see below).
//
// PUPPET_CHROME  the browser to use, if it isn't in the usual place
// PUPPET_RENDER  0: no pictures, whatever is installed (and nothing is installed)

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { log } from './protocol.mjs';

const CANDIDATES = {
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'],
  linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge'],
  win32: [`${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env['PROGRAMFILES(X86)']}\\Microsoft\\Edge\\Application\\msedge.exe`],
};

/** A file that only says "install the snap" (Ubuntu's chromium-browser and chromium packages): there, but it can't draw. */
function isSnapStub(p) {
  try {
    const fd = fs.openSync(p, 'r');
    const head = Buffer.alloc(4096);
    const n = fs.readSync(fd, head, 0, head.length, 0);
    fs.closeSync(fd);
    const text = head.toString('latin1', 0, n);
    return text.startsWith('#!') && /\bsnap\b/.test(text);
  } catch { return false; }
}

let installed = null; // the browser installChromium() put in, once it has checked that it runs

function findBrowser() {
  if (process.env.PUPPET_CHROME) return process.env.PUPPET_CHROME;
  if (installed) return installed;
  const hit = (CANDIDATES[process.platform] || []).find((p) => p && fs.existsSync(p) && !isSnapStub(p));
  if (!hit) throw new Error('No Chrome, Edge or Chromium was found to draw the puppet. Install one, or set PUPPET_CHROME to its program.');
  return hit;
}

/** Is there a browser to draw with? (PUPPET_RENDER=0 says no, whatever is installed.) */
export function canRender() {
  if (process.env.PUPPET_RENDER === '0') return false;
  try { findBrowser(); return true; } catch { return false; }
}

// ---- Azure App Service (Linux): install a browser when the server starts ----
// The app's image has no browser, and its distribution's chromium package can't be used: on Ubuntu it is only a stub for the snap,
// and snaps don't run in a container. So this fetches Chrome for Testing's headless shell (Google's build for automation, a zip)
// into /home, which lasts across restarts. The libraries it needs are not installed into the container (that is rebuilt from the
// image on every restart, so apt-getting them took 3 to 7 minutes after every deploy): their packages are unpacked once into
// /home too, one folder per OS release, and the browser is pointed at them (LD_LIBRARY_PATH). So the first start takes a few
// minutes and later ones a few seconds. If the kept libraries stop working (a new image), they are unpacked again, once.
// All in the background: render_puppet waits a little for it, and says it is still being installed after that.
// Needs the container's root user, which App Service gives.
const onAppService = () => process.platform === 'linux' && !!process.env.WEBSITE_SITE_NAME && process.getuid?.() === 0;
const CFT = 'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json';
const HOME = '/home/.puppet-chrome'; // <version>/chrome-headless-shell-linux64/chrome-headless-shell
const LIBS_HOME = '/home/.puppet-chrome-libs'; // <os>-<release>/ : the unpacked packages (usr/lib/..., usr/share/fonts, ...)
const OLD_APT_CACHE = '/home/.puppet-apt-cache'; // (where the packages used to be kept: removed)
// what chrome-headless-shell links against. Ubuntu 24.04 renamed some (libasound2 → libasound2t64, ...) and apt won't take the old
// name for them, so each is asked for as <name>t64 where that exists (see aptNames).
const LIBS = ['libnss3', 'libnspr4', 'libdbus-1-3', 'libatk1.0-0', 'libatk-bridge2.0-0', 'libcups2', 'libdrm2', 'libxkbcommon0',
  'libxcomposite1', 'libxdamage1', 'libxfixes3', 'libxrandr2', 'libgbm1', 'libasound2', 'libpango-1.0-0', 'libcairo2', 'libexpat1',
  'fonts-dejavu-core', 'fontconfig', 'unzip', 'ca-certificates'];

/** Run a shell command; resolves to its stdout, or rejects with the end of its stderr. */
function sh(script, env = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn('sh', ['-c', script], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out = (out + d).slice(-20000); });
    p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    p.on('error', reject);
    p.on('exit', (code) => code === 0 ? resolve(out) : reject(new Error(`code ${code}: ${err.trim().split('\n').slice(-5).join(' | ')}`)));
  });
}
/** The packages to ask for: each as <name>t64 if apt has that, else as itself. */
async function aptNames() {
  const out = await sh(`for p in ${LIBS.join(' ')}; do if apt-cache policy "\${p}t64" 2>/dev/null | grep -q 'Candidate: [^(]'; then echo "\${p}t64"; else echo "$p"; fi; done`);
  return out.split('\n').map((l) => l.trim()).filter(Boolean);
}
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/** This container's OS release ("ubuntu-24.04"): the kept libraries are for it only. */
function osRelease() {
  try {
    const t = fs.readFileSync('/etc/os-release', 'utf8');
    const v = (k) => (new RegExp(`^${k}="?([^"\\n]*)`, 'm').exec(t) || [])[1] || 'unknown';
    return `${v('ID')}-${v('VERSION_ID')}`.replace(/[^\w.-]/g, '_');
  } catch { return 'unknown'; }
}
const libsDir = () => path.join(LIBS_HOME, osRelease());

/** What the browser (and ldd, and unzip) must be run with to find the kept libraries and fonts. */
function libsEnv(dir) {
  const multiarch = process.arch === 'arm64' ? 'aarch64-linux-gnu' : 'x86_64-linux-gnu';
  const libPaths = [`usr/lib/${multiarch}`, `lib/${multiarch}`, 'usr/lib', 'lib'].map((d) => path.join(dir, d)).filter((d) => fs.existsSync(d));
  const env = { LD_LIBRARY_PATH: [...libPaths, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') };
  const fontsConf = path.join(dir, 'puppet-fonts.conf');
  if (fs.existsSync(fontsConf)) env.FONTCONFIG_FILE = fontsConf;
  return env;
}
let browserEnv = {}; // added to the browser's environment: libsEnv() once installChromium() has the kept libraries working

/** Download the packages the headless shell needs that this image hasn't got, and unpack them (not install them) into libsDir(). */
async function unpackLibs() {
  const dir = libsDir();
  const stage = `${dir}.part`, debs = `${dir}.debs`;
  for (const d of [dir, stage, debs]) fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  fs.mkdirSync(debs, { recursive: true });
  await sh('apt-get update -qq');
  // which packages (the ones asked for and what they need) this image is missing: what apt would install
  const plan = await sh(`apt-get install -s --no-install-recommends ${(await aptNames()).join(' ')}`, { DEBIAN_FRONTEND: 'noninteractive' });
  const pkgs = [...plan.matchAll(/^Inst (\S+)/gm)].map((m) => m[1]);
  if (pkgs.length) {
    await sh(`cd ${q(debs)} && apt-get download -qq ${pkgs.map(q).join(' ')}`);
    await sh(`for f in ${q(debs)}/*.deb; do dpkg -x "$f" ${q(stage)} || exit 1; done`);
  }
  // fonts: the image's own and the unpacked ones, with a cache in /tmp (the unpacked fontconfig's own config points at /etc)
  fs.writeFileSync(path.join(stage, 'puppet-fonts.conf'), `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>/usr/share/fonts</dir>
  <dir>${path.join(stage.replace(/\.part$/, ''), 'usr/share/fonts')}</dir>
  <cachedir>/tmp/puppet-fontconfig</cachedir>
</fontconfig>
`);
  fs.rmSync(debs, { recursive: true, force: true });
  fs.renameSync(stage, dir); // only a finished folder is ever kept
  console.log(`[render] unpacked ${pkgs.length} packages into ${dir}`);
  return dir;
}

/** The headless shell kept in /home from an earlier start, if any (the newest). */
function keptShell() {
  try {
    const versions = fs.readdirSync(HOME).filter((v) => /^\d+(\.\d+)+$/.test(v))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const v of versions) {
      const exe = path.join(HOME, v, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(exe)) return exe;
    }
  } catch { /* none yet */ }
  return null;
}

async function fetchShell(env) {
  const res = await fetch(CFT);
  if (!res.ok) throw new Error(`${CFT}: ${res.status}`);
  const stable = (await res.json()).channels?.Stable;
  const url = stable?.downloads?.['chrome-headless-shell']?.find((d) => d.platform === 'linux64')?.url;
  if (!url) throw new Error('Chrome for Testing lists no linux64 headless shell.');
  const dir = path.join(HOME, stable.version);
  const zip = path.join(HOME, `${stable.version}.zip`);
  fs.mkdirSync(HOME, { recursive: true });
  const dl = await fetch(url);
  if (!dl.ok) throw new Error(`${url}: ${dl.status}`);
  fs.writeFileSync(zip, Buffer.from(await dl.arrayBuffer()));
  fs.rmSync(dir, { recursive: true, force: true });
  // unzip is in the image, or else among the unpacked packages
  const unzip = ['/usr/bin/unzip', path.join(libsDir(), 'usr/bin/unzip')].find((p) => fs.existsSync(p)) || 'unzip';
  await sh(`${q(unzip)} -q ${q(zip)} -d ${q(dir)}`, env);
  fs.rmSync(zip, { force: true });
  for (const v of fs.readdirSync(HOME)) if (v !== stable.version) fs.rmSync(path.join(HOME, v), { recursive: true, force: true }); // older ones
  return path.join(dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
}

/** Does the headless shell start, with the libraries in dir? Throws why not. */
async function tryShell(exe, dir) {
  const env = libsEnv(dir);
  const missing = (await sh(`ldd ${q(exe)} || true`, env)).split('\n').filter((l) => /not found/.test(l)).map((l) => l.trim().split(' ')[0]);
  if (missing.length) throw new Error(`the headless shell needs libraries that aren't there: ${missing.join(', ')}`);
  installed = exe;
  browserEnv = env;
  try { await renderCheck(); } catch (e) { installed = null; browserEnv = {}; throw new Error(`the headless shell does not start: ${e.message}`); }
}

let installing = null;
let installError = null; // why installChromium() failed, for render_puppet to say

/** Should render_puppet be offered? When a browser is there, or one is being (or failed to be) installed: then render_puppet says
 *  which, rather than vanishing without a word. */
export function renderOffered() {
  return canRender() || (!!installing && process.env.PUPPET_RENDER !== '0');
}

export function installChromium() {
  if (installing || process.env.PUPPET_RENDER === '0' || !onAppService() || canRender()) return installing;
  const t0 = Date.now();
  const took = () => `${Math.round((Date.now() - t0) / 1000)} s`;
  console.log('[render] installing a browser (App Service has none); render_puppet will appear when it is done');
  fs.rmSync(OLD_APT_CACHE, { recursive: true, force: true });
  installing = (async () => {
    // quick: the shell and the libraries kept from an earlier start
    const kept = keptShell();
    if (kept && fs.existsSync(libsDir())) {
      try {
        await tryShell(kept, libsDir());
        console.log(`[render] the browser is ready (${took()}, kept in /home): render_puppet is on`);
        return true;
      } catch (e) { console.log(`[render] the kept browser does not work here (${e.message}): unpacking its libraries again`); }
    }
    // slow, once: unpack the libraries, fetch the shell if need be
    const dir = await unpackLibs();
    const exe = kept || await fetchShell(libsEnv(dir));
    await tryShell(exe, dir);
    console.log(`[render] the browser is ready (${took()}): render_puppet is on`);
    return true;
  })().catch((e) => { installed = null; browserEnv = {}; installError = e.message; console.error(`[render] installing a browser failed: ${e.message}`); return false; });
  return installing;
}

/** Start the browser once and stop it: proof that it runs here. */
async function renderCheck() {
  const b = await start();
  try { await b.send('Browser.getVersion'); } finally { browser = b; stop(); }
}

let browser = null; // { proc, ws, send(method, params, sessionId), dir }
const IDLE = 5 * 60 * 1000; // ms: then the browser stops, to give its memory back
let idleTimer = null;

async function start() {
  const exe = findBrowser();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puppet-render-'));
  const flags = [/chrome-headless-shell$/.test(exe) ? '--headless' : '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--disable-extensions',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader']; // (WebGL in software, for 3D layers: a server has no graphics card. It only opens this server's own pages)
  // in a container: as root Chromium won't start without --no-sandbox, and /dev/shm is tiny. (It only ever opens this server's own pages.)
  if (process.platform === 'linux') flags.push('--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []));
  const proc = spawn(exe, [...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...browserEnv } });
  const wsUrl = await new Promise((resolve, reject) => {
    let err = '';
    const t = setTimeout(() => reject(new Error('The browser did not start in time.\n' + err.slice(-500))), 20000);
    proc.stderr.on('data', (d) => {
      err += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
      if (m) { clearTimeout(t); resolve(m[1]); }
    });
    proc.on('exit', (code) => { clearTimeout(t); reject(new Error(`The browser stopped (code ${code}).\n${err.slice(-500)}`)); });
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('Could not connect to the browser.')); });
  let next = 1;
  const waiting = new Map();
  const listeners = new Set(); // (msg) => void: the browser's events (a method, no id), e.g. Fetch.requestPaused
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method && !msg.id) { for (const fn of listeners) try { fn(msg); } catch (e) { log(`render: ${e.message}`); } return; }
    const w = msg.id && waiting.get(msg.id);
    if (!w) return;
    waiting.delete(msg.id);
    if (msg.error) w.reject(new Error(msg.error.message)); else w.resolve(msg.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = next++;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  proc.on('exit', () => { browser = null; for (const w of waiting.values()) w.reject(new Error('The browser stopped.')); waiting.clear(); });
  log(`browser started: ${path.basename(exe)}`);
  const on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
  return { proc, ws, send, on, dir };
}

function stop() {
  if (!browser) return;
  try { browser.proc.kill(); } catch { /* gone */ }
  try { fs.rmSync(browser.dir, { recursive: true, force: true }); } catch { /* still in use: the OS cleans tmp */ }
  browser = null;
}
process.on('exit', stop);
// on a signal: stop the browser; exit only if nothing else handles it (server.mjs saves to blob storage first, then exits itself)
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { stop(); if (!process.listenerCount(sig)) process.exit(0); });

let queue = Promise.resolve(); // one picture at a time
const INSTALL_WAIT = 45 * 1000; // ms: how long a picture asked for during the install waits for it (just after a start the kept browser is usually seconds away)

/** A PNG (base64) of renderSheet(opts) on /render.html, and what it reported: { png, width, height, problems }.
 *  api (see api.mjs) says where the server is, and the headers the browser's requests to it carry. */
export async function renderSheet(opts, api) {
  return inQueue(() => draw(opts, api));
}

/** Wait (a little) for the browser to be installed, then run job() when the pictures before it are done. */
async function inQueue(job) {
  if (installing && !canRender()) {
    if (!installError) await Promise.race([installing, new Promise((r) => setTimeout(r, INSTALL_WAIT).unref?.())]);
    if (!canRender()) {
      throw new Error(installError
        ? `There is no browser to draw with: installing one on this server failed: ${installError}`
        : 'The browser to draw with is still being installed (a few minutes the first time on a server, seconds after that): try again shortly.');
    }
  }
  clearTimeout(idleTimer);
  const p = queue.then(job);
  queue = p.catch(() => {});
  p.finally(() => { clearTimeout(idleTimer); idleTimer = setTimeout(stop, IDLE); idleTimer.unref?.(); }).catch(() => {});
  return p;
}

async function draw(opts, { base, headers = {} }) {
  browser ||= await start();
  const { send } = browser;
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  try {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    await s('Page.enable');
    await s('Runtime.enable');
    if (Object.keys(headers).length) { // (the cookie, or the server's internal key: only ever sent to the server itself)
      await s('Network.enable');
      await s('Network.setExtraHTTPHeaders', { headers });
    }
    await s('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1200, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `${base}/render.html` });
    // wait for the page's script (renderSheet) to be there
    for (let i = 0; ; i++) {
      const { result } = await s('Runtime.evaluate', { expression: 'typeof window.renderSheet', returnByValue: true });
      if (result.value === 'function') break;
      if (i > 100) throw new Error(`${base}/render.html did not load (is the server up to date? render.html and render.js must be next to server.mjs).`);
      await new Promise((r) => setTimeout(r, 100));
    }
    const ev = await s('Runtime.evaluate', { expression: `window.renderSheet(${JSON.stringify(opts)})`, awaitPromise: true, returnByValue: true, timeout: 30000 });
    if (ev.exceptionDetails) throw new Error('Drawing failed: ' + (ev.exceptionDetails.exception?.description || ev.exceptionDetails.text).split('\n')[0]);
    const { width, height, problems } = ev.result.value;
    await s('Emulation.setDeviceMetricsOverride', { width: Math.max(width, 100), height: Math.max(height, 100), deviceScaleFactor: 1, mobile: false });
    const { data } = await s('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } });
    return { png: data, width, height, problems };
  } finally {
    send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

// ---- a scene at given times: the editor itself, read-only --------------------------------------------------------------
// The editor (index.html) is opened on the show and scene, its playhead set to each time, and the frame taken with its own
// File › Export frame (stagePicture in editor/frame-export.mjs): the stage as the editor draws it, without the editor's furniture
// (selection handles, ghosts of layers outside their in / out). So layer effects, custom timed effects and their art, stage
// looks and events, the puppets' places and properties at that moment and backdrops are all drawn by the same code as the editor's.
// The page can't change anything: every request it makes but a GET (or HEAD) is refused by the browser (Fetch.requestPaused
// below), and the server's headers (the cookie, or its internal key) go only to the server itself, never to another site.
const OPEN_SHOW = 'puppetmaster.openShow'; // (editor/shows.mjs: the show this tab opens at load)

/** PNGs of a scene: renderScene({ showId, sceneId, times: [s…], width }, api) → { frames: [{ t, png, width, height }], length, problems }. */
export async function renderScene(opts, api) {
  return inQueue(() => drawScene(opts, api));
}

async function drawScene({ showId, sceneId, times, width = 960 }, { base, headers = {} }) {
  browser ||= await start();
  const { send, on } = browser;
  const origin = new URL(base).origin;
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const problems = [];
  let off = () => {};
  try {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    off = on((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Fetch.requestPaused') {
        const { requestId, request } = msg.params;
        if (!['GET', 'HEAD'].includes(request.method)) { s('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {}); return; }
        let same = false;
        try { same = new URL(request.url).origin === origin; } catch { /* not a URL */ }
        const add = same ? headers : {};
        const h = Object.entries(request.headers || {}).filter(([k]) => !Object.keys(add).some((a) => a.toLowerCase() === k.toLowerCase()));
        s('Fetch.continueRequest', { requestId, ...(same && Object.keys(add).length ? { headers: [...h, ...Object.entries(add)].map(([name, value]) => ({ name, value: String(value) })) } : {}) }).catch(() => {});
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        problems.push(String(d.exception?.description || d.text).split('\n')[0]);
      }
    });
    await s('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
    await s('Page.enable');
    await s('Runtime.enable');
    // the show to open at load, and nothing kept from an earlier picture (this browser's copy of the shows, its settings)
    await s('Page.addScriptToEvaluateOnNewDocument', { source: `try { if (location.origin === ${JSON.stringify(origin)}) { localStorage.clear(); sessionStorage.setItem(${JSON.stringify(OPEN_SHOW)}, ${JSON.stringify(showId)}); } } catch {}` });
    await s('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
    await s('Page.navigate', { url: `${base}/index.html` });
    // wait for the editor to be set up (app.js ends with window.theatre and takes the loading screen away)
    for (let i = 0; ; i++) {
      const { result } = await s('Runtime.evaluate', { expression: `!!(window.theatre && window.theatre.comp && window.theatre.comp.id === ${JSON.stringify(showId)})`, returnByValue: true });
      if (result.value === true) break;
      if (i > 300) throw new Error(`The editor (${base}/index.html) did not open the show in time.${problems.length ? ` Errors on the page: ${problems.slice(0, 3).join('; ')}` : ''}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    const ev = await s('Runtime.evaluate', { expression: `(${pageScene})(${JSON.stringify({ sceneId, times, width })})`, awaitPromise: true, returnByValue: true, timeout: 120000 });
    if (ev.exceptionDetails) throw new Error('Drawing failed: ' + (ev.exceptionDetails.exception?.description || ev.exceptionDetails.text).split('\n')[0]);
    const r = ev.result.value;
    return { ...r, problems: [...new Set([...problems, ...r.problems])] };
  } finally {
    off();
    send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

/** Runs in the editor's page (so it is written as plain browser code, and sent as text). */
async function pageScene({ sceneId, times, width }) {
  const { theatre } = window;
  const { setPlayhead, runLen } = await import('/editor/timeline.mjs');
  const { stagePicture, FRAME_W } = await import('/editor/frame-export.mjs');
  const { state3d } = await import('/editor/world3d.mjs');
  const sc = theatre.comp.scenes.find((x) => x.id === sceneId);
  if (!sc) throw new Error('The scene is not in the show the editor opened.');
  theatre.selectScene(sc);
  const problems = [];
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  /** Until the pictures, videos and fonts on the stage are in (at most a few seconds). */
  async function loaded() {
    const stage = document.getElementById('stage') || document.body;
    const until = Date.now() + 8000;
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 3000))]);
    for (;;) {
      const waiting = [...stage.querySelectorAll('img')].filter((i) => !i.complete).length + [...stage.querySelectorAll('video')].filter((v) => v.readyState < 2).length;
      if (!waiting || Date.now() > until) { if (waiting) problems.push(`${waiting} picture(s) or video(s) on the stage did not load in time.`); break; }
      await new Promise((r) => setTimeout(r, 100));
    }
    // three.js, and the models and 3D text's fonts
    const until3d = Date.now() + 20000;
    while (state3d(sc) === 'loading' && Date.now() < until3d) await new Promise((r) => setTimeout(r, 100));
    const s3 = state3d(sc);
    if (s3) problems.push(s3 === 'failed' ? 'The 3D objects are not in the picture: this browser could not start WebGL.' : 'Some 3D objects did not load in time.');
  }
  await frame();
  await loaded();
  const end = runLen(sc);
  const scale = Math.min(1, Math.max(0.1, width / FRAME_W));
  const toB64 = (blob) => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).replace(/^data:[^,]*,/, '')); f.onerror = rej; f.readAsDataURL(blob); });
  const frames = [];
  for (const t0 of times) {
    const t = Math.max(0, +t0 || 0);
    setPlayhead(t);
    await frame();
    await loaded();
    await frame();
    const blob = await stagePicture('image/png', scale);
    const bmp = await createImageBitmap(blob);
    frames.push({ t, png: await toB64(blob), width: bmp.width, height: bmp.height });
    bmp.close();
  }
  return { frames, length: end, problems: [...new Set(problems)] };
}
