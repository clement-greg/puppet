// Pictures of a puppet, for a model to look at: a headless Chrome (or Edge, or Chromium) opens /render.html on the PuppetMaster
// server, draws a grid of posed copies (renderSheet in render.js) and this takes a PNG of it. Spoken to over the DevTools protocol
// with Node's own WebSocket, so nothing to install. The browser starts on the first picture and stops after a few idle minutes.
// On Azure App Service (Linux) there is no browser: installChromium() fetches Chrome for Testing's headless shell when the server starts (see below).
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
// into /home, which lasts across restarts, and apt-gets only the libraries it needs, which don't: the container is rebuilt from the
// image on every restart. All in the background: render_puppet appears once the browser is there and starts (canRender is asked on
// every request). Needs the container's root user, which App Service gives.
const onAppService = () => process.platform === 'linux' && !!process.env.WEBSITE_SITE_NAME && process.getuid?.() === 0;
const CFT = 'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json';
const HOME = '/home/.puppet-chrome'; // <version>/chrome-headless-shell-linux64/chrome-headless-shell
const APT_CACHE = '/home/.puppet-apt-cache';
// what chrome-headless-shell links against. Ubuntu 24.04 renamed some (libasound2 → libasound2t64, ...) and apt won't take the old
// name for them, so each is installed as <name>t64 where that exists (see aptNames).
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
/** The packages to install: each as <name>t64 if apt has that, else as itself. */
async function aptNames() {
  const out = await sh(`for p in ${LIBS.join(' ')}; do if apt-cache policy "\${p}t64" 2>/dev/null | grep -q 'Candidate: [^(]'; then echo "\${p}t64"; else echo "$p"; fi; done`);
  return out.split('\n').map((l) => l.trim()).filter(Boolean);
}
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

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

async function fetchShell() {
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
  await sh(`unzip -q ${q(zip)} -d ${q(dir)}`);
  fs.rmSync(zip, { force: true });
  for (const v of fs.readdirSync(HOME)) if (v !== stable.version) fs.rmSync(path.join(HOME, v), { recursive: true, force: true }); // older ones
  return path.join(dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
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
  console.log('[render] installing a browser (App Service has none); render_puppet will appear when it is done');
  installing = (async () => {
    fs.mkdirSync(path.join(APT_CACHE, 'partial'), { recursive: true });
    await sh('apt-get update -qq');
    await sh(`apt-get install -y -qq --no-install-recommends -o Dir::Cache::Archives=${APT_CACHE} ${(await aptNames()).join(' ')}`,
      { DEBIAN_FRONTEND: 'noninteractive' });
    const exe = keptShell() || await fetchShell();
    const missing = (await sh(`ldd ${q(exe)} || true`)).split('\n').filter((l) => /not found/.test(l)).map((l) => l.trim().split(' ')[0]);
    if (missing.length) throw new Error(`the headless shell needs libraries that aren't there: ${missing.join(', ')}`);
    installed = exe;
    try { await renderCheck(); } catch (e) { installed = null; throw new Error(`the headless shell does not start: ${e.message}`); }
    console.log(`[render] the browser is ready (${Math.round((Date.now() - t0) / 1000)} s): render_puppet is on`);
    return true;
  })().catch((e) => { installed = null; installError = e.message; console.error(`[render] installing a browser failed: ${e.message}`); return false; });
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
  const flags = [/chrome-headless-shell$/.test(exe) ? '--headless' : '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--disable-extensions', '--disable-gpu'];
  // in a container: as root Chromium won't start without --no-sandbox, and /dev/shm is tiny. (It only ever opens this server's own pages.)
  if (process.platform === 'linux') flags.push('--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []));
  const proc = spawn(exe, [...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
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
  return { proc, ws, send, dir };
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

/** A PNG (base64) of renderSheet(opts) on /render.html, and what it reported: { png, width, height, problems }.
 *  api (see api.mjs) says where the server is, and the headers the browser's requests to it carry. */
export function renderSheet(opts, api) {
  if (installing && !canRender()) {
    return Promise.reject(new Error(installError
      ? `There is no browser to draw with: installing one on this server failed: ${installError}`
      : 'The browser to draw with is still being installed (it takes a minute or two after the server starts): try again shortly.'));
  }
  clearTimeout(idleTimer);
  const job = queue.then(() => draw(opts, api));
  queue = job.catch(() => {});
  job.finally(() => { clearTimeout(idleTimer); idleTimer = setTimeout(stop, IDLE); idleTimer.unref?.(); }).catch(() => {});
  return job;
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
