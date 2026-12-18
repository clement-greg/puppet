// Pictures of a puppet, for a model to look at: a headless Chrome (or Edge, or Chromium) opens /render.html on the PuppetMaster
// server, draws a grid of posed copies (renderSheet in render.js) and this takes a PNG of it. Spoken to over the DevTools protocol
// with Node's own WebSocket, so nothing to install. The browser starts on the first picture and stops after a few idle minutes.
// On Azure App Service (Linux) there is no browser: installChromium() puts Debian's chromium in when the server starts (see below).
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

function findBrowser() {
  if (process.env.PUPPET_CHROME) return process.env.PUPPET_CHROME;
  const hit = (CANDIDATES[process.platform] || []).find((p) => p && fs.existsSync(p));
  if (!hit) throw new Error('No Chrome, Edge or Chromium was found to draw the puppet. Install one, or set PUPPET_CHROME to its program.');
  return hit;
}

/** Is there a browser to draw with? (PUPPET_RENDER=0 says no, whatever is installed.) */
export function canRender() {
  if (process.env.PUPPET_RENDER === '0') return false;
  try { findBrowser(); return true; } catch { return false; }
}

// ---- Azure App Service (Linux): install chromium when the server starts ----
// The app's container is rebuilt from the Node image on every restart (only /home lasts), so the package goes in each time the server
// starts, in the background: render_puppet appears once it is there (canRender is asked on every request). The downloaded packages are
// kept in /home, so after the first time only the package lists are fetched. Needs the container's root user, which App Service gives.
const onAppService = () => process.platform === 'linux' && !!process.env.WEBSITE_SITE_NAME && process.getuid?.() === 0;
let installing = null;
export function installChromium() {
  if (installing || process.env.PUPPET_RENDER === '0' || !onAppService() || canRender()) return installing;
  const cache = '/home/.puppet-apt-cache';
  fs.mkdirSync(path.join(cache, 'partial'), { recursive: true });
  const t0 = Date.now();
  console.log('[render] installing chromium (App Service has no browser); render_puppet will appear when it is done');
  const script = `apt-get update -qq && apt-get install -y -qq --no-install-recommends -o Dir::Cache::Archives=${cache} chromium fonts-dejavu-core`;
  installing = new Promise((resolve) => {
    const p = spawn('sh', ['-c', script], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' } });
    let err = '';
    p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    p.on('error', (e) => { console.error('[render] could not install chromium:', e.message); resolve(false); });
    p.on('exit', (code) => {
      const ok = code === 0 && canRender();
      if (ok) console.log(`[render] chromium is ready (${Math.round((Date.now() - t0) / 1000)} s): render_puppet is on`);
      else console.error(`[render] installing chromium failed (code ${code}): ${err.trim().split('\n').slice(-5).join(' | ')}`);
      resolve(ok);
    });
  });
  return installing;
}

let browser = null; // { proc, ws, send(method, params, sessionId), dir }
const IDLE = 5 * 60 * 1000; // ms: then the browser stops, to give its memory back
let idleTimer = null;

async function start() {
  const exe = findBrowser();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puppet-render-'));
  const flags = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--disable-extensions', '--disable-gpu'];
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
