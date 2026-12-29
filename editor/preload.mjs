// Getting a show ready to present: everything it needs is fetched before the first scene, so nothing is waited for between scenes.
// Files (art, videos, sounds) are kept as blobs for as long as the page is open, so playing never depends on the network or on what the
// browser's own cache has room for (long videos, say). Their addresses carry the file's version (?v=), so a replaced file is fetched anew.

import { artFile, loadTextFont } from './art.mjs';
import { actors } from './stage.mjs';
import { comp, soundFiles } from './state.mjs';
import { warm3d } from './world3d.mjs';
import { insideOf } from '../shared/nested.mjs';

const blobs = new Map(); // url → its blob: address
let pictures = []; // the show's pictures, held (decoded) while it is presented

/** The address to load a file from: the copy kept here if there is one, else the server's. */
export const assetSrc = (url) => blobs.get(url) || url;

async function keep(url, signal) {
  if (blobs.has(url)) return;
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const b = await r.blob();
  if (!blobs.has(url)) blobs.set(url, URL.createObjectURL(b));
}
async function keepPicture(url, signal) {
  await keep(url, signal);
  if (signal.aborted) return;
  const im = new Image();
  im.src = assetSrc(url);
  pictures.push(im);
  await im.decode().catch(() => {}); // (it is here; one that can't be decoded ahead is decoded when it is drawn)
}

/** What the show needs, the scenes from `from` on first: { files: [job], speech: [job] }, each job a function that gets one thing. */
function jobsFor(from, speech, signal) {
  const files = new Map(), lines = new Map(); // (by what they get, so each thing is fetched once)
  const add = (key, job) => { if (!files.has(key)) files.set(key, job); };
  const needs = (p) => {
    const f = p.file && artFile(p.file);
    if (f && f.kind !== 'model') add(f.url, () => (f.kind === 'video' ? keep(f.url, signal) : keepPicture(f.url, signal)));
    if (p.type === 'text') add(`font ${p.font} ${!!p.bold} ${!!p.italic} ${p.text}`, () => loadTextFont(p));
  };
  const shown = [...comp.scenes.slice(from), ...comp.scenes.slice(0, from)].filter((sc) => !sc.hidden); // (hidden ones are skipped in the show)
  for (const sc of shown) for (const inner of insideOf(comp.scenes, sc)) for (const p of inner.art || []) needs(p); // (but one that plays inside another is seen)
  for (const sc of shown) {
    for (const p of sc.art || []) needs(p);
    for (const [key, job] of warm3d(sc)) add(key, job);
    for (const l of sc.lanes || []) { const body = actors.get(l.who)?.body; if (body) add('body ' + l.who, () => body.ready); } // (a 3D puppet's model: it has been loading since the puppet was put on the stage)
    for (const s of speech(sc)) lines.set(JSON.stringify(s), () => window.EdgarPuppet.prepareSpeech(s.text, s));
  }
  for (const t of comp.tracks || []) {
    const f = soundFiles.find((x) => x.file === t.file);
    if (f) add(f.url, () => keep(f.url, signal));
  }
  return { files: [...files.values()], speech: [...lines.values()] };
}

/** Fetch everything the show needs. speech(scene) → its spoken lines, [{ text, voice, model }]. onProgress(done, total) after each.
 *  Resolves when all of it has been tried: what could not be fetched is loaded (or acted out silently) when its scene comes, as ever. */
export async function preloadShow(from, { speech, signal, onProgress }) {
  const { files, speech: lines } = jobsFor(from, speech, signal), total = files.length + lines.length;
  let done = 0;
  onProgress(0, total);
  const work = async (queue) => {
    for (let job; !signal.aborted && (job = queue.shift());) {
      try { await job(); } catch (e) { if (!signal.aborted) console.warn('[present] not loaded ahead:', e?.message || e); }
      if (!signal.aborted) onProgress(++done, total);
    }
  };
  // (few voice lines at a time: ElevenLabs refuses more at once than the account's plan allows)
  await Promise.all([...Array.from({ length: 6 }, () => work(files)), ...Array.from({ length: 2 }, () => work(lines))]);
}
/** The show is over: let go of the decoded pictures and the voice lines (the server keeps those). */
export function releaseShow() {
  pictures = [];
  window.EdgarPuppet.forgetSpeech();
}
