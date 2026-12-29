// Masks: a layer shown only where another layer of the scene is (Illustrator's clipping mask, After Effects' track matte).
// item.mask = { by: 'a:<art id>' | 'p:<cast id>', type?: 'luma', invert?: true, feather?: px on a 1000 px wide stage }
//   by: the layer that masks it. That one isn't drawn itself (its eye on or off makes no difference). It can mask several layers, and be masked too.
//   type: by how opaque the mask is (the default), or 'luma': by how bright it is.
// On the stage each masked layer, and each mask, sits in a .mask-group: a box as big as the stage, so the two move apart from each other. The masked
// one's has a CSS mask, an SVG <mask> that draws the other layer again as it is at the moment: a <use> of its live drawing (a shape, a chart, a
// puppet as it moves), an <image>, or its words as <text>.

import { $, esc } from './util.mjs';
import { artShown, scene } from './state.mjs';
import { actors, actorsEl, stageEl } from './stage.mjs';
import { artEls, artFile, sceneLayers } from './art.mjs';
import { madeKind } from './draw.mjs';
import { is3dKind, isRig3d } from './space3d.mjs';
import { running } from './playback.mjs';
import { canEdit, layerName, layerOf, renderTimeline, tl } from './timeline.mjs';
import { drawArtSel, showArt } from './svg-filters.mjs';
import { renderDetail, selectLayer } from './timeline-select.mjs';
import { save } from './shows.mjs';
import { toast } from './scenes-panel.mjs';
import { svgOf } from './frame-export.mjs';
import { isNarrator } from '../shared/catalog.mjs';

const SVGNS = 'http://www.w3.org/2000/svg';
const n = (v) => +(+v).toFixed(3);

// ---- which layers mask which ----
/** Why a layer can't be a mask, or '' if it can. */
export function whyNotMask(L) {
  if (isNarrator(L.cast)) return 'A narrator is only a voice.';
  if (L.kind === 'puppet') return actors.get(L.cast.id)?.body ? 'A 3D puppet can\'t be a mask.' : L.item.is3d ? 'A layer in 3D space can\'t be a mask: turn its 3D switch off.' : '';
  if (is3dKind(L.art)) return 'A 3D object, camera or light can\'t be a mask.';
  if (L.art.type === 'scene') return 'A scene inside this one can\'t be a mask (it can be masked).';
  if (L.art.is3d) return 'A layer in 3D space can\'t be a mask: turn its 3D switch off.';
  return !madeKind(L.art) && artFile(L.art.file)?.kind === 'video' ? 'A video can\'t be a mask.' : '';
}
/** The layer that masks L (byKey: the scene's layers by key), or null: none, not there any more, or one that L itself masks (a loop). */
function maskOf(L, byKey) {
  const src = L && byKey.get(L.item.mask?.by);
  if (!src || src === L || (L.kind === 'art' && isRig3d(L.art)) || whyNotMask(src)) return null;
  for (let at = src, i = 0; at && i <= byKey.size; at = byKey.get(at.item.mask?.by), i++) if (at === L) return null;
  return src;
}
const keyed = (sc) => new Map(sceneLayers(sc).map((L) => [L.key, L]));
/** The scene's masks: Map masked layer's key → the layer that masks it. */
export function masksIn(sc) {
  const out = new Map();
  if (![...(sc?.art || []), ...(sc?.lanes || [])].some((it) => it.mask)) return out;
  const byKey = keyed(sc);
  for (const L of byKey.values()) { const m = maskOf(L, byKey); if (m) out.set(L.key, m); }
  return out;
}

// ---- drawing them ----
const groups = new Map(); // layer key → its .mask-group
const defs = new Map();   // mask settings (sigOf) → { id, el, html }
let defsEl = null, ids = 0, soon = false, raf = 0;

/** Bring the masks up to date before the next paint (after whatever is being changed now). */
export function masksSoon() {
  if (soon) return;
  soon = true;
  queueMicrotask(() => { soon = false; syncMasks(); });
}
/** What a layer is on the stage: its element (its card, in 3D space), and the canvas a 3D one is drawn on. */
function outersOf(L) {
  const el = L.kind === 'art' ? artEls.get(L.art.id) : actors.get(L.cast.id)?.wrap;
  const out = !el || (L.kind === 'art' && is3dKind(L.art)) ? [] : [el.closest('.space3d') || el];
  for (const c of actorsEl.querySelectorAll('canvas[data-ids]')) if (c.dataset.ids === L.key) out.push(c);
  return out;
}
/** Move an element, keeping what it is doing (a video goes on playing). */
function move(el, to) {
  const plays = el.matches('video') ? (el.paused ? [] : [el]) : [...el.querySelectorAll('video')].filter((v) => !v.paused);
  to.appendChild(el);
  for (const v of plays) v.play().catch(() => {});
}
/** An element back among the others (or gone, if it was only fading out from the scene before). */
function letGo(c) {
  if (c.matches('.stage-art') && artEls.get(c.dataset.id) !== c) c.remove();
  else move(c, actorsEl);
}
const setS = (el, k, v) => { if (el.style[k] !== v) el.style[k] = v; };

/** Put the layers in their groups and draw the masks as they are now. */
export function syncMasks() {
  const on = masksIn(artShown);
  if (!on.size && !groups.size) return;
  const byKey = on.size ? keyed(artShown) : new Map(), srcs = new Set([...on.values()].map((L) => L.key)), want = new Set([...on.keys(), ...srcs]);
  for (const [k, g] of groups) if (!want.has(k)) { [...g.children].forEach(letGo); g.remove(); groups.delete(k); }
  for (const k of want) {
    const L = byKey.get(k), outs = outersOf(L);
    let g = groups.get(k);
    if (!g) { g = document.createElement('div'); g.className = 'mask-group'; actorsEl.appendChild(g); groups.set(k, g); }
    for (const c of [...g.children]) if (!outs.includes(c)) letGo(c);
    for (const o of outs) if (o.parentNode !== g) move(o, g);
    if (outs[0]) setS(g, 'zIndex', outs[0].style.zIndex);
    setS(g, 'mixBlendMode', L.item.blend || ''); // (in here its own blend mode has nothing behind it to mix with)
    g.classList.toggle('source', srcs.has(k));
    g.classList.toggle('sel', !running && (tl.sel === k || tl.multi.has(k)));
  }
  const used = new Set();
  for (const [k, src] of on) {
    const g = groups.get(k), d = drawMask(byKey.get(k).item.mask, src, on, byKey, used);
    g._mask = { ...d, src: groups.get(src.key) };
    if (g._url !== d.id) { g._url = d.id; g.style.mask = `url("#${d.id}")`; }
  }
  for (const [k, g] of groups) if (!on.has(k) && g._mask) { g._mask = g._url = null; g.style.mask = ''; }
  for (const [s, d] of defs) if (!used.has(s)) { d.el.remove(); defs.delete(s); }
const moving = running || [...srcs].some((k) => [...(groups.get(k)?.children || [])].some((c) => c.getAnimations().length)); // (walks, glides and fades are CSS transitions: the mask follows them)
  if (moving && groups.size && !raf) raf = requestAnimationFrame(() => { raf = 0; syncMasks(); });
}
/** The <mask> for these settings, drawn now: { id, type, filter }. */
function drawMask(m, src, on, byKey, used) {
  const type = m.type === 'luma' ? 'luma' : 'alpha', feather = +m.feather > 0 ? +m.feather : 0, sig = [src.key, type, !!m.invert, feather].join('|');
  let d = defs.get(sig);
  if (!d) {
    if (!defsEl) { defsEl = document.createElementNS(SVGNS, 'svg'); defsEl.setAttribute('class', 'mask-defs'); defsEl.setAttribute('aria-hidden', 'true'); }
    d = { id: `lmask${++ids}`, type, filter: m.invert || feather ? `lmaskf${ids}` : '', el: defsEl.appendChild(document.createElementNS(SVGNS, 'g')), html: '' };
    defs.set(sig, d);
  }
  if (defsEl.parentNode !== actorsEl) actorsEl.appendChild(defsEl);
  if (used.has(sig)) return d;
  used.add(sig);
  const W = stageEl.clientWidth, H = stageEl.clientHeight, sd = (feather * W) / 1000, pad = Math.ceil(sd * 3);
  let art = pictureOf(src);
  const over = on.get(src.key); // (the mask is masked itself)
  if (over) art = `<g mask="url(#${drawMask(src.item.mask, over, on, byKey, used).id})">${art}</g>`;
  const flt = !d.filter ? '' : `<filter id="${d.filter}" filterUnits="userSpaceOnUse" x="${-pad}" y="${-pad}" width="${W + 2 * pad}" height="${H + 2 * pad}" color-interpolation-filters="sRGB">${
    sd ? `<feGaussianBlur stdDeviation="${n(sd)}" result="soft"/>` : ''}${
    !m.invert ? '' : type === 'alpha' ? '<feComponentTransfer><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>'
      : `<feFlood flood-color="#000" result="k"/><feMerge><feMergeNode in="k"/><feMergeNode in="${sd ? 'soft' : 'SourceGraphic'}"/></feMerge><feComponentTransfer>${['R', 'G', 'B'].map((c) => `<feFunc${c} type="table" tableValues="1 0"/>`).join('')}</feComponentTransfer>`}</filter>`;
  const html = `${flt}<mask id="${d.id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}" style="mask-type:${type === 'luma' ? 'luminance' : 'alpha'}"><g${
    d.filter ? ` filter="url(#${d.filter})"` : ''}><rect x="${-pad}" y="${-pad}" width="${W + 2 * pad}" height="${H + 2 * pad}" fill="#000" fill-opacity="0"/>${art}</g></mask>`; // (the clear rectangle: so an inverted mask with nothing in it is still drawn)
  if (d.html !== html) { d.html = html; d.el.innerHTML = html; }
  return d;
}

/** An element's place in its parent, its CSS transform included (one a CSS transition is moving: where it is right now). */
function matrixOf(cs) {
  const [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat);
  return new DOMMatrix().translate((parseFloat(cs.left) || 0) + ox, (parseFloat(cs.top) || 0) + oy).multiply(new DOMMatrix(cs.transform === 'none' ? '' : cs.transform)).translate(-ox, -oy);
}
const matAttr = (m) => `transform="matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map((v) => +v.toFixed(5)).join(' ')})"`;
/** The filter and clip its effects, opacity and transition give an element, for the copy of it in the mask. */
const looks = (el) => { const s = [el.style.filter ? `filter:${el.style.filter}` : '', el.style.clipPath ? `clip-path:${el.style.clipPath}` : ''].filter(Boolean).join(';'); return s ? ` style="${esc(s)}"` : ''; };
const useOf = (svg, w, h) => { svg.id ||= `lmasks${++ids}`; return `<use href="#${svg.id}" width="${n(w)}" height="${n(h)}"/>`; };

/** A layer as it is drawn on the stage now, as SVG in the stage's px ('' when it isn't in the scene at the moment). */
function pictureOf(L) {
  if (L.kind === 'puppet') {
    const a = actors.get(L.cast.id);
    if (!a || (!running && !a.here)) return '';
    const w = getComputedStyle(a.wrap), h = getComputedStyle(a.holder), op = +w.opacity * +h.opacity;
    return op <= 0 ? '' : `<g ${matAttr(matrixOf(w).multiply(matrixOf(h)))} opacity="${n(op)}"><g${looks(a.holder)}>${useOf(a.svg, parseFloat(w.width), parseFloat(w.height))}</g></g>`;
  }
  const el = artEls.get(L.art.id);
  if (!el || el.hidden || el.classList.contains('ghost')) return '';
  const cs = getComputedStyle(el), op = +cs.opacity, m = matrixOf(cs);
  if (op <= 0) return '';
  let body = '';
  if (el.matches('img')) body = `<image href="${esc(el.currentSrc || el.src)}" width="${n(parseFloat(cs.width))}" height="${n(parseFloat(cs.height))}" preserveAspectRatio="none"/>`;
  else {
    const svg = el.querySelector(':scope > svg');
    if (svg) { const s = getComputedStyle(svg); body = useOf(svg, parseFloat(s.width), parseFloat(s.height)); }
    else body = wordsOf(el, m);
  }
  return `<g ${matAttr(m)} opacity="${n(op)}"><g${looks(el)}>${body}</g></g>`;
}
/** A text layer's words, laid out as they are on the stage. Worked out again only when it changes (it is ready just after: see svgOf). */
function wordsOf(el, m) {
  const t = el.querySelector('.st-text');
  if (!t) return '';
  const sig = `${el._sig}|${el._tfx?.frame || ''}|${el.offsetWidth}|${el.offsetHeight}|${document.fonts.size}|${document.fonts.status}`;
  if (el._words?.sig !== sig) {
    const was = el._words?.html || '', w = (el._words = { sig, html: was });
    const r = stageEl.getBoundingClientRect(), k = r.width / (stageEl.offsetWidth || 1);
    const at = new DOMMatrix().translate(r.left, r.top).scale(k).translate(stageEl.clientLeft, stageEl.clientTop).multiply(m);
    svgOf(t, at).then((html) => { if (el._words !== w) return; w.html = html; masksSoon(); }, (e) => console.warn('[masks]', e));
  }
  return el._words.html;
}
/** A copy of the stage (a scene transition's still) gets masks of its own, as the stage goes on to the next scene's. */
export function ownMasks(copy) {
  const d = copy.querySelector('.mask-defs');
  if (!d) return;
  const tail = `-s${++ids}`, map = new Map();
  for (const x of d.querySelectorAll('[id]')) map.set(x.id, x.id + tail);
  for (const u of d.querySelectorAll('use')) { const id = u.getAttribute('href').slice(1); if (!map.has(id) && copy.querySelector('#' + CSS.escape(id))) map.set(id, id + tail); }
  const fix = (v) => v.replace(/url\((["']?)#([^)"']+)\1\)/g, (all, q, id) => (map.has(id) ? `url(${q}#${map.get(id)}${q})` : all));
  for (const x of d.querySelectorAll('*')) for (const a of [...x.attributes]) {
    if (a.name === 'href' && map.has(a.value.slice(1))) x.setAttribute('href', '#' + map.get(a.value.slice(1)));
    else if (a.value.includes('url(')) x.setAttribute(a.name, fix(a.value));
  }
  for (const [id, to] of map) for (const x of copy.querySelectorAll('#' + CSS.escape(id))) x.id = to;
  for (const g of copy.querySelectorAll('.mask-group')) if (g.style.mask) g.style.mask = fix(g.style.mask);
}

// ---- setting them ----
const changed = () => { save(); showArt(scene); renderTimeline(); renderDetail(); drawArtSel(); };
/** Mask these layers with the layer src (or with nothing: null). Keeps the settings of one that has a mask already. */
export function setMask(Ls, src) {
  if (running || !scene) return;
  const go = Ls.filter((L) => L !== src && L.key !== src?.key && canEdit(L));
  if (!go.length) return;
  for (const L of go) if (src) L.item.mask = { ...L.item.mask, by: src.key }; else delete L.item.mask;
  if (src?.item.mask && !maskOf(src, keyed(scene))) delete src.item.mask; // (it was masked by one of these: a loop)
  changed();
}
/** Make clipping mask, as in Illustrator: the front one of these layers masks the others. */
export function makeMask(Ls) {
  const order = sceneLayers(scene).map((L) => L.key), all = [...Ls].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)), top = all.pop();
  const why = top && whyNotMask(top), rest = all.filter((L) => !isNarrator(L.cast) && !(L.kind === 'art' && isRig3d(L.art)));
  if (!top || !rest.length) return;
  if (why) { toast(`The front layer is the mask. ${why}`); return; }
  setMask(rest, top);
  toast(`${layerName(top)} now masks ${rest.length === 1 ? layerName(rest[0]) : `${rest.length} layers`}.`);
}
/** The layers a layer masks. */
export const maskedBy = (L, on = masksIn(scene)) => [...on].filter(([, src]) => src.key === L.key).map(([k]) => layerOf(scene, k));
/** Release: take the masks off these layers, and off whatever they mask. */
export function releaseMask(Ls) {
  const on = masksIn(scene);
  setMask([...new Map(Ls.flatMap((L) => [...(L.item.mask ? [L] : []), ...maskedBy(L, on)]).map((L) => [L.key, L])).values()], null);
}
/** The Mask box in the Properties panel. */
export function maskBox(L) {
  const det = document.createElement('details'), on = masksIn(scene), cur = on.get(L.key), m = L.item.mask || {}, mine = maskedBy(L, on);
  det.className = 'props-box mask-box'; det.open = !!cur || !!mine.length || maskBox.open === true;
  det.ontoggle = () => { maskBox.open = det.open; };
  det.innerHTML = `<summary title="Show this layer only where another layer is, like a clipping mask in Illustrator or a track matte in After Effects">Mask</summary>
    <div class="mk-src" hidden></div>
    <div class="fx-foot"><label title="The layer whose shape this one shows through. That layer isn't drawn itself">Masked by <select class="mk-by"><option value="">Nothing</option></select></label></div>
    <div class="fx-foot mk-set"${cur ? '' : ' hidden'}>
      <label title="Shape: shows where the mask is solid. Brightness: shows where it is light, and hides where it is dark">Using its <select class="mk-type"><option value="">shape</option><option value="luma">brightness</option></select></label>
      <label class="check" title="Show it everywhere the mask isn't: a hole in the shape of the mask"><input type="checkbox" class="mk-inv"> Invert</label>
      <label title="Soften the mask's edge">Feather <input type="number" class="mk-feather" min="0" max="200" step="1"></label>
      <button type="button" class="small mk-go" title="Select the layer that masks this one, to move or change it">Select mask</button></div>`;
  if (mine.length) {
    const s = $('.mk-src', det);
    s.hidden = false;
    s.innerHTML = '<p class="hint"></p><button type="button" class="small">Release</button>';
    $('p', s).textContent = `This layer is the mask for ${mine.map(layerName).join(', ')}, so it isn't drawn itself.`;
    $('button', s).onclick = () => setMask(mine, null);
  }
  const by = $('.mk-by', det);
  for (const x of sceneLayers(scene).reverse()) if (x.key !== L.key && !whyNotMask(x) && (x === cur || on.get(x.key)?.key !== L.key)) by.add(new Option(layerName(x), x.key, false, x.key === cur?.key));
  by.onchange = () => { if (!canEdit(L)) { by.value = cur?.key || ''; return; } setMask([L], layerOf(scene, by.value) || null); };
  const set = (k, v) => { if (!canEdit(L) || !L.item.mask) return; if (v) L.item.mask[k] = v; else delete L.item.mask[k]; save(); masksSoon(); };
  const type = $('.mk-type', det), inv = $('.mk-inv', det), fe = $('.mk-feather', det);
  type.value = m.type || ''; inv.checked = !!m.invert; fe.value = m.feather || 0;
  type.onchange = () => set('type', type.value);
  inv.onchange = () => set('invert', inv.checked);
  fe.oninput = () => set('feather', Math.min(200, Math.max(0, +fe.value || 0)));
  $('.mk-go', det).onclick = () => { if (cur) selectLayer(cur.key); };
  return det;
}
