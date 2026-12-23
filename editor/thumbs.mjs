// Each show's picture on the start screen: a frame of its first scene. Drawn there, in a hidden frame of the editor that can't change
// anything (thumb-boot.js), one show at a time, and kept by the server. So saving is as quick as ever, and a show changed elsewhere
// (by Claude, or before there were pictures) gets one too. A show whose first scene is as it was keeps its picture.

import { compositions } from './state.mjs';
import { showPaths } from './shows.mjs';

const WIDTH = 480;
const have = new Map(); // show id → the key of the picture the server has
const failed = new Set(); // id:key that could not be drawn: not tried again until the page is reloaded
let frame = null, run = 0, timer = 0;

/** What a show's picture depends on, as a short text: the first scene, the cast and the show's own settings (not its name, or the other scenes). v2: raised when a built-in drawing changes, so every picture is drawn again. */
function keyOf(c) {
  const { scenes, name, updated, created, tracks, ...rest } = c, s = 'v2' + JSON.stringify([rest, scenes?.[0] || null]);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const ch = s.charCodeAt(i); a = Math.imul(a ^ ch, 2654435761); b = Math.imul(b ^ ch, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [a, b].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
/** The address of a show's picture (the last one drawn, though the show may have changed since), or null. */
export const thumbUrl = (c) => (have.has(c.id) ? `/api/shows/thumb?id=${encodeURIComponent(c.id)}&key=${have.get(c.id)}` : null);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(ok, ms, live) { for (const end = Date.now() + ms; Date.now() < end && live(); await wait(100)) { const v = ok(); if (v) return v; } return null; }
const inTime = (p, ms) => Promise.race([p, wait(ms).then(() => { throw new Error('it took too long'); })]);

export function stopThumbs() { run++; clearTimeout(timer); frame?.remove(); frame = null; }
/** Draw the pictures that are missing or out of date, last changed first. onNew: one is ready. settle: writes what is waiting to be saved (the frame reads the server's copy). */
export function drawThumbs({ order, settle, onNew }) {
  if (window.PM_THUMBS) return;
  stopThumbs();
  const me = run, live = () => me === run;
  timer = setTimeout(async () => {
    try {
      const r = await fetch('/api/shows/thumbs');
      if (!r.ok || !live()) return;
      const got = Object.entries((await r.json()).thumbs), before = JSON.stringify([...have]);
      have.clear();
      for (const [id, key] of got) have.set(id, key);
      if (JSON.stringify([...have]) !== before) onNew();
      const due = () => order(compositions).filter((c) => c.scenes?.length && showPaths.get(c) && have.get(c.id) !== keyOf(c) && !failed.has(c.id + ':' + keyOf(c)));
      if (!due().length) return;
      await settle();
      const todo = due();
      if (!live() || !todo.length) return;
      frame = Object.assign(document.createElement('iframe'), { src: `/index.html?thumbs=${encodeURIComponent(todo[0].id)}`, className: 'thumb-frame', tabIndex: -1, inert: true });
      frame.setAttribute('aria-hidden', 'true');
      document.body.appendChild(frame);
      const draw = await until(() => frame?.contentWindow?.drawThumb, 40000, live);
      if (!draw) return;
      for (const c of todo) {
        const key = keyOf(c);
        try {
          const blob = await inTime(draw(c.id, WIDTH), 30000);
          if (!live()) return;
          const put = await fetch(`/api/shows/thumb?id=${encodeURIComponent(c.id)}&key=${key}`, { method: 'PUT', body: blob });
          if (!put.ok) throw new Error('the server said ' + put.status);
          have.set(c.id, key);
          if (live()) onNew();
        } catch (e) {
          if (!live()) return;
          failed.add(c.id + ':' + key); console.warn(`[thumbs] no picture of "${c.name}": ${e.message}`);
          if (/too long/.test(e.message)) return; // (it may still be at it)
        }
        await wait(150); // (the page stays quick to use)
        if (!live()) return;
      }
    } catch (e) { console.warn('[thumbs]', e.message); } finally { if (live()) { frame?.remove(); frame = null; } }
  }, 700);
}

/** In the hidden frame, once the editor is set up: window.drawThumb(id, width) → a JPEG of the show's first scene. */
export async function setupThumbFrame() {
  const [{ setPlayhead, runLen }, { stagePicture, FRAME_W }, { state3d }] = await Promise.all([import('./timeline.mjs'), import('./frame-export.mjs'), import('./world3d.mjs')]);
  const { theatre } = window, stage = document.getElementById('stage') || document.body;
  const painted = () => Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), wait(500)]);
  async function loaded(sc) { // the fonts, pictures, videos and 3D on the stage
    await Promise.race([document.fonts.ready, wait(3000)]);
    const end = Date.now() + 12000;
    const waiting = () => [...stage.querySelectorAll('img')].some((i) => !i.complete) || [...stage.querySelectorAll('video')].some((v) => v.readyState < 2) || state3d(sc) === 'loading';
    while (waiting() && Date.now() < end) await wait(80);
  }
  window.drawThumb = async (id, width) => {
    const c = theatre.compositions.find((x) => x.id === id);
    if (!c) throw new Error('the server does not have it');
    if (theatre.comp !== c) theatre.openComposition(c);
    const sc = c.scenes[0];
    theatre.selectScene(sc);
    await painted(); await loaded(sc);
    // a scene may start empty and end faded out: of a few moments, the one with most to see (the biggest file)
    let best = null;
    for (const at of [0.35, 0.6, 0.85]) {
      setPlayhead(Math.round(runLen(sc) * at * 10) / 10);
      await painted(); await loaded(sc); await painted();
      const blob = await stagePicture('image/jpeg', width / FRAME_W);
      if (!best || blob.size > best.size) best = blob;
    }
    return best;
  };
}
