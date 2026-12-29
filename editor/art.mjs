// Art in a scene: drawings, photos and videos, shapes made from a vector layer, and fonts.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { chartSvg, newChart } from '../charts.js';
import { bounceAt, bounceOf, needleAt, turnGauge } from '../gauge.js';
import { heldSince, heldTime, overTime } from './playback.mjs';
import { FONTS, SHAPES, VX_MAX, VX_PROPS, XPROPS, onType, vxKey } from '../shared/catalog.mjs';
import { $, $$, colour, uid } from './util.mjs';
import { isAnimated, loopTime, loopsKeys, transLook } from './animation.mjs';
import { FONT_FALLBACK, boxOf, growsIn, madeKind, madeLabel, pathSvg, shapeSvg, vectorSvg } from './draw.mjs';
import { artFiles, comp, compositions, scene } from './state.mjs';
import { drawNested, nestAt, nestScene } from './nested.mjs';
import { ui } from './lightbox.mjs';
import { save } from './shows.mjs';
import { stageEl } from './stage.mjs';
import { running } from './playback.mjs';
import { laneOf, renderTimeline, spanIn } from './timeline.mjs';
import { placeLayer } from './layers.mjs';
import { toast } from './scenes-panel.mjs';
import {
  editorLook, fxAt, scaleAt, transNow, valueAt,
} from '../app.js';
import { renderArtProps } from './svg-import.mjs';
import { drawArtSel, selectArt, showArt } from './svg-filters.mjs';
import { DEFAULT_ZOOM, is3dKind } from './space3d.mjs';
import { label3d } from './world3d.mjs';
import { hasTextFx } from '../shared/text-effects.mjs';
import { buildTextFx, frameTextFx } from './text-fx.mjs';

// ---- scene art: drawings, photos and videos placed on the stage, layered with the puppets -----------------------
// scene.art    = [{ id, file, x, y, w, rot, flip, hidden?, in?, out? }]  x, y: centre as a fraction of the stage; w: width as a fraction of it
//                A background is just a piece of art at the back that fills the stage. A video plays muted and looped while it is shown.
// scene.layers = ['p:<cast id>' | 'a:<art id>', …] back to front. Puppets or art missing from it go in front.
//                A puppet is a layer only when the scene has a lane for it.
export const penEl = $('#pen-layer'); // its overlay on the stage
export const artShownAt = new Map(); // art id → when [show …] brought it in, on the scene's clock with its waits (while scenes play; for text effects)
export const artEls = new Map();     // art id → <img> (or <video>) on the stage
export const artSelEl = $('#art-sel'), artSizeEl = $('#art-size'), artRotEl = $('#art-rot'), artWrapEl = $('#art-wrap'), artAnchorEl = $('#art-anchor'), artCornerEl = $('#art-corner'), artCornerEls = $$('.art-corner.each'), artEdgeEls = $$('.art-edge'); // the outline, and its two handles (laid over the stage, kept inside it)
export const artFile = (file) => artFiles.find((f) => f.file === file);
export const artName = (p) => p.name || artDefaultName(p);
/** What a piece of art is called when it has no name of its own: a text's words, the kind of shape or chart, a picture's file. */
export const artDefaultName = (p) => (p.type === 'scene' ? nestScene(p)?.name || 'Deleted scene' : madeKind(p) ? madeLabel(p) : is3dKind(p) && p.type !== 'model' ? label3d(p) : artFile(p.file)?.name || String(p.file || 'art').replace(/\.[^.]+$/, ''));


// ---- shapes made from a vector layer (an SVG drawing): one layer, many shapes, like an After Effects shape layer made from an Illustrator file ----
/** A text's outline, size percent of its letters' size thick: copies of the letters in its colour under them, in a ring. A thick one is several rings,
 *  one inside the other and with more copies, so that no gap shows between it and thin letters and its edge stays round. */
function outlineShadow(col, size) {
  const r = Math.max(0, Math.min(XPROPS.outlineW.lim[1], +size || 0)) / 100, rings = Math.ceil(r / 0.05 - 1e-9), out = [];
  for (let i = 1; i <= rings; i++) {
    const at = (r * i) / rings, n = at <= 0.0501 ? 8 : at <= 0.1501 ? 16 : 24;
    for (let j = 0; j < n; j++) { const a = (j / n) * 2 * Math.PI; out.push(`${+(at * Math.cos(a)).toFixed(4)}em ${+(at * Math.sin(a)).toFixed(4)}em 0 ${col}`); }
  }
  return out.join(', ');
}
/** Draw a text or a shape into its element on the stage (again, after a change). */
export function drawMade(el, p) {
  if (p.type === 'scene') { drawNested(el, p); return; }
  const sig = p.type === 'chart' ? JSON.stringify({ ...p, anim: 0, x: 0, y: 0, w: 0, rot: 0, fx: 0, trans: 0, blend: 0, in: 0, out: 0, name: 0, locked: 0, hidden: 0 }) : JSON.stringify([p.type, p.text, p.font, p.align, p.bold, p.italic, p.shape, p.aspect, p.cornerF, p.box, p.fillGrad, p.strokeGrad, p.fillStops, p.strokeStops, p.tfxAt && p.tfx, ...Object.values(XPROPS).filter((d) => onType(d, p.type)).map((d) => p[d.field])]);
  if (p.type === 'vector') {
    const ps = JSON.stringify([p.pts, p.cl, p.items, p.aspect, p.trimStart, p.trimEnd, p.trimOffset, p.dashOffset, +(p._w ?? p.w).toFixed(4)]);
    if (el._sig !== ps) { el._sig = ps; el.innerHTML = vectorSvg(p, { w: p._w ?? p.w }); }
    return;
  }
  if (p.type === 'path') { // (its line's thickness depends on how big it is drawn)
    const ps = JSON.stringify([p.pts, p.closed, p.aspect, p.dash, p.cap, p.join, p.arrowS, p.arrowE, p.fillGrad, p.strokeGrad, p.fillStops, p.strokeStops, +(p._w ?? p.w).toFixed(4), ...Object.values(XPROPS).filter((d) => onType(d, 'path')).map((d) => p[d.field])]);
    if (el._sig !== ps) { el._sig = ps; el.innerHTML = pathSvg(p, { w: p._w ?? p.w }); }
    return;
  }
  const moving = !!p.tfxAt && hasTextFx(p); // (a text with text effects: its letters move from frame to frame)
  if (el._sig === sig) { if (moving) frameTextFx(el, p); return; } // (unchanged: nothing to redraw, as most frames)
  el._sig = sig;
  if (p.type === 'shape') { el.innerHTML = shapeSvg(p); return; }
  if (p.type === 'chart') {
    const g = Math.max(0, Math.min(100, p.grow ?? 100)) / 100;
    if (p.chart === 'gauge') { // (only its needle moves from frame to frame: the dial stays as it is drawn)
      const { value, needle, shake, grow, _w, ...dial } = JSON.parse(sig), ds = JSON.stringify(dial);
      if (el._dial === ds && el.querySelector('.gg-turn')) { turnGauge(el, p, g); return; }
      el._dial = ds; el._ggDigits = null;
    } else el._dial = null;
    el.innerHTML = chartSvg(p, g);
    return;
  }
  let t = el.firstChild;
  if (!t || t.className !== 'st-text') { el.replaceChildren(); t = el.appendChild(Object.assign(document.createElement('div'), { className: 'st-text' })); }
  const words = p.text || ' ', chars = [...words], rev = p.reveal ?? 100;
  if (moving) buildTextFx(el, t, p, rev >= 100 ? Infinity : Math.round((chars.length * Math.max(0, rev)) / 100));
  else if (rev >= 100) t.textContent = words;
  else { const n = Math.round((chars.length * Math.max(0, rev)) / 100); t.replaceChildren(chars.slice(0, n).join(''), Object.assign(document.createElement('span'), { className: 'st-rest', textContent: chars.slice(n).join('') })); } // (the rest is there, unseen, so the box keeps its size)
  t.style.letterSpacing = p.spacing ? p.spacing / 100 + 'em' : '';
  const o = colour(p.outline), bg = colour(p.bg);
  Object.assign(t.style, {
    fontFamily: fontStack(p.font), fontSize: (p.size > 0 ? p.size : 12) / boxOf(p) + 'cqw', color: colour(p.color, '#ffffff'),
    fontWeight: p.bold ? '700' : '400', fontStyle: p.italic ? 'italic' : 'normal', textAlign: ['left', 'right'].includes(p.align) ? p.align : 'center',
    textShadow: o ? outlineShadow(o, p.outlineW ?? XPROPS.outlineW.dflt) : '',
    background: bg, padding: bg ? '0.25em 0.45em' : '0', borderRadius: bg ? '0.35em' : '0',
  });
  if (moving) frameTextFx(el, p); else { el._tfx = null; t.style.opacity = t.style.direction = ''; }
}
/** Put a new text or shape in the scene, in front, and select it. */
export function addMade(type, shape = 'round') {
  if (!scene) return;
  const p = type === 'chart' ? { id: uid(), type, ...(shape === 'gauge' ? {} : { bg: '#ffffff', build: 1.5 }), ...newChart(shape), x: 0.5, y: 0.45, w: shape === 'gauge' ? 0.32 : 0.45, rot: 0, flip: false }
    : type === 'text'
    ? { id: uid(), type, text: 'Your text here', font: 'rounded', size: 12, color: '#ffffff', bold: true, align: 'center', outline: '#1d1a17', x: 0.5, y: 0.2, w: 0.5, rot: 0, flip: false }
    : { id: uid(), type, shape, aspect: SHAPES.find(([k]) => k === shape)?.[2] ?? 0.6, fill: shape === 'bubble' ? '#ffffff' : '#e8742f', stroke: '#1d1a17', strokeW: 2, x: 0.5, y: 0.5, w: 0.22, rot: 0, flip: false };
  scene.art = [...(scene.art || []), p];
  placeLayer(scene, 'a:' + p.id);
  save();
  showArt(scene, { fade: 200 });
  renderTimeline();
  selectArt(p.id);
  if (type === 'text') setTimeout(() => $('#mk-text')?.select(), 50);
}

// ---- 3D: objects, the camera and lights (see editor/space3d.mjs and editor/world3d.mjs) ----
const OBJ_COLOURS = ['#e8742f', '#3d8fd1', '#58a55c', '#d4a72c', '#b55bc4', '#d1495b'];
/**
 * Put a new 3D layer in the scene and select it: a primitive (opts.shape), 3D text, a model (opts.file), the camera, or a light (opts.light).
 * Objects are turned a little, so they look solid at once; the floor lies flat. A new camera starts where the default view is, so nothing jumps.
 */
export function add3d(type, opts = {}) {
  if (!scene) return;
  const n = (scene.art || []).filter((p) => is3dKind(p)).length, base = { id: uid(), type, x: 0.5, y: 0.5, rot: 0, flip: false };
  let p;
  if (type === 'prim') {
    const shape = opts.shape || 'cube', floor = shape === 'plane';
    p = { ...base, shape, color: OBJ_COLOURS[n % OBJ_COLOURS.length], metal: 10, rough: 45, w: floor ? 0.9 : 0.2, y: floor ? 0.85 : 0.5, ...(floor ? { rotX: 90, color: '#cdbfa8', rough: 90, z: 10 } : shape === 'sphere' ? {} : { rotX: -20, rotY: 35 }) };
  } else if (type === 'text3d') p = { ...base, text: '3D Text', font: 'helvetiker', bold: true, color: '#e8742f', metal: 30, rough: 35, depth: 30, bevel: 4, y: 0.35, w: 0.55, rotY: -15 };
  else if (type === 'model') p = { ...base, file: opts.file, y: 0.55, w: 0.3 };
  else if (type === 'camera') p = { ...base, name: `Camera ${(scene.art || []).filter((q) => q.type === 'camera').length + 1}`, z: -DEFAULT_ZOOM, zoom: DEFAULT_ZOOM, tx: 50, ty: 50, tz: 0, w: 0.04 };
  else if (type === 'light') {
    const light = opts.light || 'spot';
    p = { ...base, light, color: '#ffffff', w: 0.04, intensity: light === 'ambient' ? 30 : 100, tx: 50, ty: 60, tz: 0,
      ...(light === 'spot' ? { x: 0.3, y: -0.1, z: -60, cone: 60, feather: 40, shadows: true, shadowDark: 60 } : light === 'parallel' ? { x: 0.2, y: -0.4, z: -80, shadows: true, shadowDark: 50 } : light === 'point' ? { x: 0.5, y: 0.15, z: -40 } : {}) };
  } else return;
  if (Number.isFinite(opts.x)) p.x = opts.x;
  if (Number.isFinite(opts.y)) p.y = opts.y;
  if (opts.t > 0.04) p.in = Math.round(opts.t * 10) / 10;
  scene.art = [...(scene.art || []), p];
  placeLayer(scene, 'a:' + p.id, opts.pos);
  save();
  showArt(scene, { fade: 200 });
  renderTimeline();
  selectArt(p.id);
}

// ---- fonts: the six built in, and the ones in fonts/ (added from Google Fonts, or uploaded). A text's font is a built-in key or 'f:<family>'.
let fontList = []; // [{ family, source, category?, faces: [{ file, weight, style, range? }] }] from /api/fonts
function fontStack(key) {
  if (!key?.startsWith('f:')) return (FONTS.find(([k]) => k === key) || FONTS[0])[2];
  const fam = key.slice(2).replace(/["\\]/g, ''), f = fontList.find((x) => x.family === fam);
  return `"${fam}", ${FONT_FALLBACK[f?.category] || 'system-ui, sans-serif'}`;
}
export const fontOptions = () => [...FONTS.map(([k, l]) => [k, l]), ...fontList.map((f) => ['f:' + f.family, f.family])];
/** Load a font now (it loads by itself when text uses it; this redraws the outline once it has). */
export const useFont = (key) => { if (key?.startsWith('f:')) document.fonts.load(`16px "${key.slice(2)}"`).then(() => drawArtSel(), () => {}); };
/** The font files a text layer needs, loaded (only the parts of the font its letters are in). */
export const loadTextFont = (p) => document.fonts.load(`${p.italic ? 'italic ' : ''}${p.bold ? 700 : 400} 16px ${fontStack(p.font)}`, p.text || ' ');
async function loadFonts() {
  try { const r = await fetch('/api/fonts'); fontList = r.ok ? await r.json() : []; } catch { fontList = []; }
  const fmt = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' };
  let style = $('#font-faces');
  if (!style) style = document.head.appendChild(Object.assign(document.createElement('style'), { id: 'font-faces' }));
  style.textContent = fontList.flatMap((f) => f.faces.map((x) => `@font-face { font-family: "${f.family.replace(/["\\]/g, '')}"; src: url("/fonts/${encodeURIComponent(x.file)}") format("${fmt[x.file.split('.').pop()] || 'woff2'}"); font-weight: ${+x.weight || 400}; font-style: ${x.style === 'italic' ? 'italic' : 'normal'}; font-display: swap;${x.range && /^[U+0-9A-Fa-f\-, ?]+$/.test(x.range) ? ` unicode-range: ${x.range};` : ''} }`)).join('\n');
}
/** The font browser: your fonts, Google Fonts to add (they are downloaded to fonts/, then work offline), and uploading font files. onPick(key) uses one. */
export function openFonts(onPick) {
  const dlg = document.createElement('dialog');
  dlg.className = 'lightbox font-box';
  dlg.innerHTML = `<h2>Fonts</h2>
    <div class="fb-sec">Your fonts</div><ul class="fb-list fb-mine"></ul>
    <div class="fb-sec">Google Fonts <span class="hint">free fonts, downloaded to this computer when you add one</span></div>
    <div class="fb-search"><input type="search" placeholder="Search Google Fonts…" spellcheck="false">
      <select title="Kind of font"><option value="">All kinds</option><option>Sans Serif</option><option>Serif</option><option>Display</option><option>Handwriting</option><option>Monospace</option></select></div>
    <ul class="fb-list fb-google"></ul><button type="button" class="small fb-more" hidden>More</button>
    <div class="row lb-buttons"><button type="button" class="fb-upload" title="TTF, OTF, WOFF or WOFF2. The file's name names the font; Bold or Italic in it makes it the bold or italic of that family">Upload font files…</button>
      <input type="file" accept=".ttf,.otf,.woff,.woff2,font/*" multiple hidden><span class="spacer"></span><button type="button" class="primary fb-done">Done</button></div>`;
  document.body.appendChild(dlg);
  const mine = $('.fb-mine', dlg), list = $('.fb-google', dlg), q = $('input[type=search]', dlg), cat = $('select', dlg), more = $('.fb-more', dlg), file = $('input[type=file]', dlg);
  const close = () => { if (dlg.open) dlg.close(); };
  const pick = (key) => { close(); onPick?.(key); };
  const row = (family, sample, meta, buttons) => {
    const li = document.createElement('li');
    li.innerHTML = '<span class="fb-sample"></span><span class="fb-meta"></span><span class="fb-acts"></span>';
    $('.fb-sample', li).textContent = family; $('.fb-sample', li).style.fontFamily = sample;
    $('.fb-meta', li).textContent = meta;
    for (const [text, title, run, cls] of buttons) $('.fb-acts', li).appendChild(Object.assign(document.createElement('button'), { type: 'button', className: 'small ' + (cls || ''), textContent: text, title, onclick: run }));
    return li;
  };
  const drawMine = () => {
    mine.replaceChildren();
    if (!fontList.length) mine.appendChild(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'None yet: add one from Google Fonts below, or upload a font file.' }));
    for (const f of fontList) mine.appendChild(row(f.family, fontStack('f:' + f.family), f.source === 'google' ? `Google Fonts · ${f.category || ''}` : 'Uploaded', [
      ...(onPick ? [['Use', 'Use this font for the text', () => pick('f:' + f.family), 'primary']] : []),
      ['✕', 'Remove this font from this computer', async () => {
        const uses = compositions.flatMap((c) => c.scenes).flatMap((sc) => sc.art || []).filter((p) => p.font === 'f:' + f.family).length;
        if (!(await ui.confirm(`Remove the font "${f.family}"?${uses ? ` ${uses} text${uses > 1 ? 's use' : ' uses'} it; ${uses > 1 ? 'they' : 'it'} will show in a standard font instead.` : ''}`, { title: 'Remove font', ok: 'Remove', danger: true }))) return;
        await fetch('/api/fonts/' + encodeURIComponent(f.family), { method: 'DELETE' });
        await loadFonts(); drawMine(); search(); renderArtProps();
      }, 'del'],
    ]));
  };
  const previewed = new Set();
  const preview = (family) => {
    const name = 'pv ' + family;
    if (!previewed.has(family)) { previewed.add(family); const ff = new FontFace(name, `url("/api/fonts/preview?family=${encodeURIComponent(family)}")`); document.fonts.add(ff); ff.load().catch(() => {}); }
    return `"${name}", system-ui`;
  };
  let page = 0, seq = 0, timer = 0;
  const search = async (next = false) => {
    page = next ? page + 1 : 0;
    const my = ++seq, params = new URLSearchParams({ page });
    if (q.value.trim()) params.set('search', q.value.trim());
    if (cat.value) params.set('category', cat.value);
    if (!next) { list.replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'Loading…' })); more.hidden = true; }
    let d;
    try { const r = await fetch('/api/fonts/google?' + params); d = await r.json(); if (!r.ok) throw new Error(d.error); } catch (e) { if (my === seq) list.replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: `Couldn't reach Google Fonts${e.message ? ` (${e.message})` : ''}. You can still upload font files.` })); return; }
    if (my !== seq) return;
    if (!next) list.replaceChildren();
    if (!d.fonts.length && !next) list.appendChild(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'No Google font matches.' }));
    for (const f of d.fonts) {
      const have = fontList.some((x) => x.family === f.family);
      const li = row(f.family, preview(f.family), `${f.category} · ${f.styles.length} style${f.styles.length > 1 ? 's' : ''}`, [[have ? (onPick ? 'Use' : 'Added ✓') : 'Add', have ? 'It is on this computer' : 'Download it to this computer (then it works offline)', async (e) => {
        if (have) { if (onPick) pick('f:' + f.family); return; }
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Adding…';
        const r = await fetch('/api/fonts/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ family: f.family }) });
        if (!r.ok) { b.disabled = false; b.textContent = 'Add'; return ui.alert((await r.json().catch(() => ({}))).error || 'Could not add it.', 'Add font'); }
        await loadFonts(); toast(`Added ${f.family}.`);
        if (onPick) pick('f:' + f.family); else { drawMine(); search(); }
      }, have ? '' : 'primary']]);
      list.appendChild(li);
    }
    more.hidden = (page + 1) * 40 >= d.total;
  };
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => search(), 300); };
  cat.onchange = () => search();
  more.onclick = () => search(true);
  $('.fb-upload', dlg).onclick = () => file.click();
  file.onchange = async () => {
    const files = [...file.files]; file.value = '';
    const bad = []; let last = null;
    for (const f of files) {
      const r = await fetch('/api/fonts?name=' + encodeURIComponent(f.name), { method: 'POST', body: f });
      const d = await r.json().catch(() => ({}));
      if (r.ok) last = d; else bad.push(`${f.name}: ${d.error || 'not added'}`);
    }
    await loadFonts(); drawMine();
    if (bad.length) ui.alert(bad.join('\n'), 'Some fonts were not added');
    else if (last) { toast(`Added ${last.family}.`); if (onPick && files.length) pick('f:' + last.family); }
  };
  $('.fb-done', dlg).onclick = close;
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => dlg.remove());
  drawMine(); search();
  dlg.showModal();
  q.focus();
}
export const artSizes = new Map();   // file → { w, h }: the natural size of pictures and videos the server couldn't read (found by loading them)
/** The natural size of a piece of art (null if it won't load), so it can keep its proportions. */
export function artSize(f) {
  if (!f) return Promise.resolve(null);
  if (f.w && f.h) return Promise.resolve({ w: f.w, h: f.h });
  if (artSizes.get(f.file) instanceof Promise) return artSizes.get(f.file);
  if (artSizes.has(f.file)) return Promise.resolve(artSizes.get(f.file));
  const video = f.kind === 'video', probe = document.createElement(video ? 'video' : 'img');
  const got = new Promise((resolve) => {
    const done = () => {
      const w = video ? probe.videoWidth : probe.naturalWidth, h = video ? probe.videoHeight : probe.naturalHeight;
      probe.removeAttribute('src'); if (video) probe.load();
      if (w && h) { artSizes.set(f.file, { w, h }); f.w = w; f.h = h; resolve({ w, h }); } else { artSizes.delete(f.file); resolve(null); }
    };
    probe.addEventListener(video ? 'loadedmetadata' : 'load', done, { once: true });
    probe.addEventListener('error', done, { once: true });
    setTimeout(done, 8000);
    if (video) probe.preload = 'metadata';
    probe.src = f.url;
  });
  artSizes.set(f.file, got);
  return got;
}
/** A new piece's width: a quarter of the stage, or less for a tall drawing so it fits in half the height. */
export function defaultArtW(size) {
  const SW = stageEl.clientWidth || 16, SH = stageEl.clientHeight || 9;
  return +Math.min(0.25, size?.w && size?.h ? (0.5 * SH * (size.w / size.h)) / SW : 0.25).toFixed(4);
}

/** A scene's layers, back to front: [{ key, kind: 'art' | 'puppet', art?, cast?, item }] (item: the piece of art, or the puppet's lane) */
export function sceneLayers(sc) {
  const art = sc?.art || [];
  const known = new Map([...comp.cast.filter((c) => laneOf(sc, c.id)).map((c) => ['p:' + c.id, { kind: 'puppet', cast: c, item: laneOf(sc, c.id) }]), ...art.map((p) => ['a:' + p.id, { kind: 'art', art: p, item: p }])]);
  const order = (sc?.layers || []).filter((k, i, all) => known.has(k) && all.indexOf(k) === i);
  for (const k of known.keys()) if (!order.includes(k)) order.push(k);
  return order.map((key) => ({ key, ...known.get(key) }));
}
/** What a piece of art is like at time t: { x, y, w, rot, opacity } (see valueAt). k: the time its keyframes are at (they can loop: loopKeys).
 *  inner: the scene it is in, when that one plays inside another (nested.mjs): t is then that scene's own time, which waits for nothing. */
export function artAt(p, t, inner = null) {
  const L = { kind: 'art', art: p, item: p }, k = loopsKeys(p) ? loopTime(p, t, running && !inner ? heldSince(p.loopKeys.at) : 0) : t, pos = valueAt(L, 'pos', k), fx = fxAt(L, k), look = {};
  for (const [n, d] of Object.entries(XPROPS)) if (onType(d, p.type) && d.item === undefined) look[d.field] = isAnimated(p, n) ? valueAt(L, n, k) : p[d.field]; // (an optional colour that is off stays off)
  if (p.type === 'vector' && p.anim) { // (a shape's own fill, line and line width, where keyed)
    let items = null;
    (p.items || []).slice(0, VX_MAX).forEach((it, n) => {
      for (const v of VX_PROPS) if (isAnimated(p, vxKey(v, n))) { items ||= p.items.slice(); items[n] = { ...items[n], [v]: valueAt(L, vxKey(v, n), k) }; }
    });
    if (items) look.items = items;
  }
  if (p.type === 'scene') look.at = nestAt(p, t, !!inner);
  if (hasTextFx(p)) { // (its text effects count from when it comes in; one shown by [show …], from then)
    const shown = running && !inner && p.hidden ? artShownAt.get(p.id) : undefined, from = spanIn(p);
    look.tfxAt = shown !== undefined ? { t: t + heldTime() - shown, held: 0, live: true } : { t: t - from, held: running && !inner && t >= from ? heldSince(from) : 0, live: running || !!inner };
  }
  if ((running || inner) && growsIn(p) && p.chart !== 'gauge') look.grow = Math.min(p.grow ?? 100, (100 * Math.max(0, t - spanIn(p))) / (p.build ?? 1.5)); // (in the editor it is drawn whole, to work on)
  if (p.type === 'chart' && p.chart === 'gauge') { // (the needle has weight: it follows the value, and swings past it before it settles)
    const lo = Math.min(+p.min || 0, +(p.max ?? 100)), rises = (running || inner) && growsIn(p), from = spanIn(p), keyed = isAnimated(p, 'value'), grown = isAnimated(p, 'grow');
    const target = (u) => lo + ((keyed ? valueAt(L, 'value', u) : p.value ?? lo) - lo) * (rises ? (u < from ? 0 : 1) : grown ? valueAt(L, 'grow', u) / 100 : (p.grow ?? 100) / 100);
    if (rises || keyed || grown) look.needle = +needleAt(p, (u) => target(Math.min(u, t)), t + (running && !inner ? overTime() : 0)).toFixed(4); // (still settling when the scene is over: it goes on to its value)
    if (running && bounceOf(p)) look.shake = +bounceAt(p, t + (inner ? 0 : heldTime()), p.id, look.needle ?? target(t)).toFixed(4); // (it goes on while the scene waits at a click stop, and when it is over)
  }
  const sc = scaleAt(L, k); // (w: the width it is laid out at; sx, sy: Scale X and Y apart, or flipped, drawn about its middle)
  return { x: pos.x, y: pos.y, w: sc.size, sx: sc.fx, sy: sc.fy, rot: valueAt(L, 'rot', k), opacity: valueAt(L, 'opacity', k), fx, look, tr: editorLook(transLook(transNow(p, t, inner || undefined))) };
}
/** The CSS filter for a piece's effects and opacity (drop-shadow and glow follow its outline: a picture's, a shape's, the letters'). */

/** Fetch the added fonts again (the server said they changed): new ones can be picked, and text using them draws in them. */
export async function reloadFonts() { await loadFonts(); drawArtSel(); }

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupArt() {
  document.fonts.addEventListener('loadingdone', () => drawArtSel());
  loadFonts();
}
