// SVG filters: layer effects that work on the pixels (graphs of filter primitives), for what CSS filters can't do.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { EASES, LIMITS, XPROPS } from '../shared/catalog.mjs';
import { CUSTOM, customFxValues, filterAttr, paramsFrom, strengthOf, timedAt } from '../shared/custom-effects.mjs';
import { colour, seeded, uid } from './util.mjs';
import { anchorOf, clampR, cleanAnchor, fxProps, hex2, isAnimated, keysOf, mixColour, roundTo, transClip } from './animation.mjs';
import { boxOf, cornerFs, cornerOf, coverWidth, madeKind, roundable } from './draw.mjs';
import { artSel, artShown, comp, pen, scene, setArtSel, setArtShown } from './state.mjs';
import { stageOf } from '../shared/stage-size.mjs';
import { save } from './shows.mjs';
import { actors, actorsEl, stageEl, syncOver } from './stage.mjs';
import { artLive, running, sceneTok } from './playback.mjs';
import { applyOff, canEdit, isLocked, laneOf, layerOf, playT, r1, renderTimeline, spanIn, tl } from './timeline.mjs';
import { syncProps } from './timeline-grid.mjs';
import { drawMultiSel, renderDetail, selectLayer } from './timeline-select.mjs';
import { applyPresence, placeLayer } from './layers.mjs';
import { add3d, artAnchorEl, artAt, artEls, artFile, artName, artRotEl, artSelEl, artSize, artSizeEl, artWrapEl, artCornerEl, artCornerEls, artEdgeEls, defaultArtW, drawMade, sceneLayers } from './art.mjs';
import {
  transFilter, valueAt,
} from '../app.js';
import { applyStageFx } from './stage-looks.mjs';
import { drawPen } from './svg-import.mjs';
import { propChanged, setProp } from './property-edit.mjs';
import { is3dKind, is3dLayer, isRig3d } from './space3d.mjs';
import { masksSoon } from './masks.mjs';
import { assetSrc } from './preload.mjs';
import { box3d, render3d, render3dSoon } from './world3d.mjs';

// ---- SVG filters: effects that work on the pixels (a graph of filter primitives), for what the CSS filter functions can't do ----
// A shared filter serves everything with the same look (its id spells the look out). An element's own filter has numbers that change as they
// animate (a spotlight that moves, a dissolve), so they are changed in place rather than making a filter per value: useFilter gives an element
// its own when it is named, else a shared one. A filter whose element has left the page is taken away. Some filters move by themselves
// (boiling lines, ripples, a hologram's flicker, film grain): animate() runs them about 60 times a second while they are on the page.
export const SVGNS = 'http://www.w3.org/2000/svg';
const svgFx = { defs: null, shared: new Map(), own: new WeakMap(), owned: new Set(), anims: new Map(), timer: 0, n: 0, swept: 0 };
const BOIL_FRAMES = 3; // (animators loop three tracings)
const R10 = { x: '-10%', y: '-10%', width: '120%', height: '120%' };
const LUM = '0.2126 0.7152 0.0722 0 0';
const LUM_MATRIX = `${LUM}  ${LUM}  ${LUM}  0 0 0 1 0`;
const rgb01 = (c, dflt) => hex2(colour(c, dflt)).map((v) => v / 255);
export const fxUrl = (id) => `url(#${id})`;
function makeFilter(id, region, inner) {
  if (!svgFx.defs) {
    svgFx.defs = document.createElementNS(SVGNS, 'svg');
    svgFx.defs.setAttribute('aria-hidden', 'true');
    svgFx.defs.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    document.body.appendChild(svgFx.defs);
  }
  const f = document.createElementNS(SVGNS, 'filter');
  f.id = id;
  for (const [a, v] of Object.entries({ x: '0', y: '0', width: '1', height: '1', ...region, 'color-interpolation-filters': 'sRGB' })) f.setAttribute(a, v);
  f.innerHTML = inner;
  svgFx.defs.appendChild(f);
  return f;
}
/** A filter of its own for a moment (a scene transition's): take it away with .remove() when it is done. */
export const tempFilter = (inner, region = {}) => makeFilter(`fx-tmp-${++svgFx.n}`, region, inner);
function sharedFilter(id, region, inner) {
  id = id.replace(/[^\w-]/g, '_');
  if (!svgFx.shared.has(id)) svgFx.shared.set(id, makeFilter(id, region, inner));
  fxTimer();
  return id;
}
/** el's own filter of this kind: inner made once, then set(filter, vals) whenever vals change. */
function ownFilter(el, kind, region, inner, set, vals) {
  let m = svgFx.own.get(el);
  if (!m) svgFx.own.set(el, (m = {}));
  let o = m[kind];
  if (!o || !o.f.isConnected) {
    o = m[kind] = { id: `fx-${kind}-${++svgFx.n}`, key: '' };
    o.f = makeFilter(o.id, region, inner);
    svgFx.owned.add({ el, f: o.f });
    fxTimer();
  }
  const key = JSON.stringify(vals);
  if (key !== o.key) { o.key = key; o.f._v = vals; set(o.f, vals); }
  return o.id;
}
/** el's own filter (its numbers animate in place), or with no el one shared by everything with these values. */
function useFilter(el, kind, region, inner, set, vals) {
  if (el) return ownFilter(el, kind, region, inner, set, vals);
  const id = sharedFilter(`${kind}-${Object.values(vals).join('-')}`, region, inner), f = svgFx.shared.get(id);
  if (!f._v) { f._v = vals; set(f, vals); }
  return id;
}
/** Run fn(now) about 60 times a second while el is on the page. */
export function animate(el, fn) { svgFx.anims.set(el, fn); fxTimer(); }
const fxTimer = () => { if (!svgFx.timer) svgFx.timer = setInterval(fxTick, 1000 / 60); };
function fxTick() {
  const now = performance.now();
  for (const [el, fn] of svgFx.anims) { if (!el.isConnected) { svgFx.anims.delete(el); continue; } fn(now); }
  if (now - svgFx.swept > 2000) { // (sweep up the filters of elements that are gone)
    svgFx.swept = now;
    for (const o of svgFx.owned) if (!o.el.isConnected) { o.f.remove(); svgFx.owned.delete(o); }
    if (svgFx.shared.size > 200) for (const [id, f] of svgFx.shared) if (!document.querySelector(`[style*="#${id}"]`)) { f.remove(); svgFx.shared.delete(id); }
  }
  if (!svgFx.anims.size && !svgFx.owned.size) { clearInterval(svgFx.timer); svgFx.timer = 0; }
}
/** Boiling line: fractal noise pushes the pixels about, like a hand-drawn line traced again each frame. */
function boilFilter(amount, size, rate) {
  const id = sharedFilter(`boil-${amount}-${size}-${rate}`, R10,
    `<feTurbulence type="fractalNoise" baseFrequency="${(1 / size).toFixed(4)}" numOctaves="2" seed="1" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="${(amount * 2).toFixed(2)}" xChannelSelector="R" yChannelSelector="G"/>`);
  const f = svgFx.shared.get(id);
  if (!svgFx.anims.has(f)) {
    const turb = f.firstElementChild;
    let last = -1;
    animate(f, (now) => { const fr = Math.floor((now / 1000) * rate) % BOIL_FRAMES; if (fr !== last) { last = fr; turb.setAttribute('seed', String(fr * 17 + 1)); } });
  }
  return id;
}
/** Ripple / heat haze: like the boiling line, but the noise flows smoothly from one pattern into the next. */
function rippleFilter(amount, size, speed) {
  const bf = (1 / size).toFixed(4);
  const id = sharedFilter(`ripple-${amount}-${size}-${speed}`, R10,
    `<feTurbulence type="fractalNoise" baseFrequency="${bf}" numOctaves="2" seed="1" result="a"/>
    <feTurbulence type="fractalNoise" baseFrequency="${bf}" numOctaves="2" seed="2" result="b"/>
    <feComposite in="a" in2="b" operator="arithmetic" k1="0" k2="1" k3="0" k4="0" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="${(amount * 2).toFixed(2)}" xChannelSelector="R" yChannelSelector="G"/>`);
  const f = svgFx.shared.get(id);
  if (!svgFx.anims.has(f)) {
    const [ta, tb] = f.querySelectorAll('feTurbulence'), mix = f.querySelector('feComposite');
    let seg = -1;
    animate(f, (now) => {
      const ph = (now / 1000) * speed * 0.8, i = Math.floor(ph), u = ph - i, e = u * u * (3 - 2 * u);
      if (i !== seg) { seg = i; ta.setAttribute('seed', String((i % 997) + 1)); tb.setAttribute('seed', String(((i + 1) % 997) + 1)); }
      mix.setAttribute('k2', (1 - e).toFixed(3)); mix.setAttribute('k3', e.toFixed(3));
    });
  }
  return id;
}
/** Sticker outline: the shape grown by r px, rounded, filled with a colour and laid under it. */
function stickerFilter(color, r) {
  return sharedFilter(`sticker-${color}-${r}`, { x: '-15%', y: '-15%', width: '130%', height: '130%' },
    `<feMorphology in="SourceAlpha" operator="dilate" radius="${(r * 0.6).toFixed(2)}" result="d"/>
    <feGaussianBlur in="d" stdDeviation="${(r * 0.4).toFixed(2)}" result="b"/>
    <feComponentTransfer in="b" result="m"><feFuncA type="linear" slope="3" intercept="-0.5"/></feComponentTransfer>
    <feFlood flood-color="${color}"/><feComposite in2="m" operator="in" result="o"/>
    <feMerge><feMergeNode in="o"/><feMergeNode in="SourceGraphic"/></feMerge>`);
}
/** Spotlight on el: a pool of light at (x, y) % of it, radius size % of its width, soft 0 (hard edge) to 100, dark 0 to 100 (outside the pool). */
function spotFilter(el, fx) {
  const w = el.offsetWidth || 1, h = el.offsetHeight || 1;
  const vals = { x: (fx.spotX ?? 50) / 100 * w, y: (fx.spotY ?? 45) / 100 * h, R: Math.max(1, (fx.spotSize ?? 25) / 100 * w), soft: (fx.spotSoft ?? 50) / 100, dark: (fx.spotDark ?? 70) / 100, color: colour(fx.spotColor, '#fff4dc') };
  return ownFilter(el, 'spot', {}, `<feDiffuseLighting in="SourceAlpha" surfaceScale="0" diffuseConstant="1" result="L"><feSpotLight pointsAtZ="0"/></feDiffuseLighting>
    <feComponentTransfer in="L" result="A"><feFuncR type="linear"/><feFuncG type="linear"/><feFuncB type="linear"/></feComponentTransfer>
    <feComposite in="SourceGraphic" in2="A" operator="arithmetic" k1="1" k2="0" k3="0" k4="0"/>`, (f, v) => {
    // Straight down from height z: the light is cos^(n+1) of the angle off its axis, so it is at half strength at the pool's edge (R) when z is this.
    const n = 1 + 79 * (1 - v.soft) ** 2, c = 0.5 ** (1 / (n + 1)), z = (v.R * c) / Math.sqrt(1 - c * c), amb = 1 - v.dark;
    f.firstElementChild.setAttribute('lighting-color', v.color);
    const s = f.querySelector('feSpotLight');
    for (const [a, x] of Object.entries({ x: v.x, y: v.y, z, pointsAtX: v.x, pointsAtY: v.y, specularExponent: n })) s.setAttribute(a, x.toFixed(2));
    for (const fn of f.querySelectorAll('feComponentTransfer > *')) { fn.setAttribute('slope', (1 - amb).toFixed(3)); fn.setAttribute('intercept', amb.toFixed(3)); }
  }, vals);
}
/** Felt or paper: a bumpy grain, lit from the top left, pressed into the colours. */
function textureFilter(s, size) {
  return useFilter(null, 'texture', {}, `<feTurbulence type="fractalNoise" numOctaves="4" seed="3" result="n"/>
    <feColorMatrix in="n" type="luminanceToAlpha" result="h"/>
    <feDiffuseLighting in="h" surfaceScale="3" diffuseConstant="1.2" lighting-color="#fff" result="l"><feDistantLight azimuth="225" elevation="55"/></feDiffuseLighting>
    <feBlend in="SourceGraphic" in2="l" mode="multiply" result="b"/>
    <feComposite in="b" in2="SourceGraphic" operator="arithmetic" k1="0" k4="0" result="m"/>
    <feComposite in="m" in2="SourceAlpha" operator="in"/>`, (f, v) => {
    f.querySelector('feTurbulence').setAttribute('baseFrequency', (1 / v.size).toFixed(4));
    const c = f.querySelectorAll('feComposite')[0];
    c.setAttribute('k2', v.s); c.setAttribute('k3', +(1 - v.s).toFixed(3));
  }, { s: +s.toFixed(2), size: +Math.max(0.5, size).toFixed(1) });
}
/** Silhouette: the shape filled with one colour, a amount of the way. */
function silFilter(el, a, color) {
  return useFilter(el, 'sil', {}, `<feFlood result="c"/><feComposite in="c" in2="SourceAlpha" operator="in" result="s"/>
    <feComposite in="s" in2="SourceGraphic" operator="arithmetic" k1="0" k4="0"/>`, (f, v) => {
    f.querySelector('feFlood').setAttribute('flood-color', v.c);
    const c = f.querySelectorAll('feComposite')[1];
    c.setAttribute('k2', v.a); c.setAttribute('k3', +(1 - v.a).toFixed(3));
  }, { a: +a.toFixed(3), c: color });
}
/** Rim light: a bright edge on the side the light comes from (angle: 0 from above, 90 from the right). */
function rimFilter(el, w, angle, color) {
  return useFilter(el, 'rim', R10, `<feOffset in="SourceAlpha" result="o"/>
    <feComposite in="SourceAlpha" in2="o" operator="out" result="e"/><feGaussianBlur in="e" result="eb"/>
    <feComposite in="eb" in2="SourceAlpha" operator="in" result="e2"/><feFlood/><feComposite in2="e2" operator="in" result="rim"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="rim"/></feMerge>`, (f, v) => {
    const a = (v.angle * Math.PI) / 180, o = f.querySelector('feOffset');
    o.setAttribute('dx', (-Math.sin(a) * v.w).toFixed(2)); o.setAttribute('dy', (Math.cos(a) * v.w).toFixed(2));
    f.querySelector('feGaussianBlur').setAttribute('stdDeviation', (v.w * 0.3).toFixed(2));
    f.querySelector('feFlood').setAttribute('flood-color', v.c);
  }, { w: +w.toFixed(2), angle: +angle.toFixed(1), c: color });
}
/** Toon: each colour cut down to a few flat steps. */
function toonFilter(levels) {
  const n = Math.max(2, Math.round(levels)), tv = Array.from({ length: n }, (_, i) => +(i / (n - 1)).toFixed(3)).join(' ');
  return sharedFilter(`toon-${n}`, {}, `<feComponentTransfer><feFuncR type="discrete" tableValues="${tv}"/><feFuncG type="discrete" tableValues="${tv}"/><feFuncB type="discrete" tableValues="${tv}"/></feComponentTransfer>`);
}
/** Duotone: the lights and darks mapped onto two colours. */
function duoFilter(el, a, dark, light) {
  return useFilter(el, 'duo', {}, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="g"/>
    <feComponentTransfer in="g" result="d"><feFuncR type="table"/><feFuncG type="table"/><feFuncB type="table"/></feComponentTransfer>
    <feComposite in="d" in2="SourceGraphic" operator="arithmetic" k1="0" k4="0"/>`, (f, v) => {
    const d = rgb01(v.dark, '#000000'), l = rgb01(v.light, '#ffffff');
    [...f.querySelectorAll('feComponentTransfer > *')].forEach((fn, i) => fn.setAttribute('tableValues', `${d[i].toFixed(3)} ${l[i].toFixed(3)}`));
    const c = f.querySelector('feComposite');
    c.setAttribute('k2', v.a); c.setAttribute('k3', +(1 - v.a).toFixed(3));
  }, { a: +a.toFixed(3), dark, light });
}
/** Emboss / bevel: the edges rounded up and lit from one side, like clay or a carved cut-out. */
function bevelFilter(el, depth, angle) {
  return useFilter(el, 'bevel', {}, `<feGaussianBlur in="SourceAlpha" result="b"/>
    <feDiffuseLighting in="b" diffuseConstant="1" lighting-color="#fff" result="dl"><feDistantLight elevation="45"/></feDiffuseLighting>
    <feComposite in="SourceGraphic" in2="dl" operator="arithmetic" k1="1.414" k2="0" k3="0" k4="0" result="sh"/>
    <feSpecularLighting in="b" specularConstant="0.9" specularExponent="18" lighting-color="#fff" result="sp"><feDistantLight elevation="45"/></feSpecularLighting>
    <feComposite in="sp" in2="SourceAlpha" operator="in" result="spi"/>
    <feComposite in="sh" in2="spi" operator="arithmetic" k1="0" k2="1" k3="0.7" k4="0" result="lit"/>
    <feComposite in="lit" in2="SourceAlpha" operator="in"/>`, (f, v) => {
    f.querySelector('feGaussianBlur').setAttribute('stdDeviation', (v.d / 2).toFixed(2));
    for (const l of f.querySelectorAll('feDiffuseLighting, feSpecularLighting')) l.setAttribute('surfaceScale', (v.d * 1.5).toFixed(2));
    for (const l of f.querySelectorAll('feDistantLight')) l.setAttribute('azimuth', (v.angle - 90).toFixed(1));
  }, { d: +Math.max(0.5, depth).toFixed(2), angle: +angle.toFixed(1) });
}
/** Pixelate: one colour per b × b block (a pixel picked from each block, grown to fill it). */
export function pixelFilter(b) {
  b = Math.max(2, Math.round(b));
  return sharedFilter(`pixel-${b}`, {}, `<feFlood x="${Math.floor(b / 2)}" y="${Math.floor(b / 2)}" width="1" height="1" flood-color="#000"/>
    <feComposite width="${b}" height="${b}"/><feTile result="dots"/>
    <feComposite in="SourceGraphic" in2="dots" operator="in"/><feMorphology operator="dilate" radius="${(b / 2).toFixed(1)}"/>`);
}
/** Halftone: printed dots on a grid of cell s px, bigger where it is darker, in its own colours on a pale paper. */
function halftoneFilter(s) {
  s = Math.max(3, Math.round(s));
  const cell = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><radialGradient id="g" r="0.71"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient><rect width="${s}" height="${s}" fill="url(#g)"/></svg>`)}`;
  const inv = '-0.2126 -0.7152 -0.0722 0 1';
  return sharedFilter(`halftone-${s}`, {}, `<feImage href="${cell}" x="0" y="0" width="${s}" height="${s}" preserveAspectRatio="none" result="cell"/>
    <feTile in="cell" result="grid"/>
    <feColorMatrix in="SourceGraphic" type="matrix" values="${inv}  ${inv}  ${inv}  0 0 0 0 1" result="dark"/>
    <feComposite in="dark" in2="grid" operator="arithmetic" k1="0" k2="1" k3="1" k4="-1" result="diff"/>
    <feColorMatrix in="diff" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  6 0 0 0 0" result="m"/>
    <feComposite in="SourceGraphic" in2="m" operator="in" result="ink"/>
    <feFlood flood-color="#fff" result="w"/>
    <feComposite in="SourceGraphic" in2="w" operator="arithmetic" k1="0" k2="0.3" k3="0.7" k4="0" result="pt"/>
    <feComposite in="pt" in2="SourceAlpha" operator="in" result="paper"/>
    <feMerge><feMergeNode in="paper"/><feMergeNode in="ink"/></feMerge>`);
}
/** Hologram: tinted one colour, its red and blue pulled apart, in scanlines that flicker. */
function holoFilter(s, color) {
  const c = rgb01(color, '#5ff2ff'), tv = (i) => `0 ${c[i].toFixed(3)} 1`;
  const lines = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="2" fill="#fff"/><rect y="2" width="4" height="1" fill="#fff" fill-opacity="0.2"/></svg>')}`;
  const id = sharedFilter(`holo-${s}-${color}`, R10, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="g"/>
    <feComponentTransfer in="g" result="t"><feFuncR type="table" tableValues="${tv(0)}"/><feFuncG type="table" tableValues="${tv(1)}"/><feFuncB type="table" tableValues="${tv(2)}"/></feComponentTransfer>
    <feOffset in="t" dx="-2" result="tl"/><feOffset in="t" dx="2" result="tr"/>
    <feColorMatrix in="tl" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/>
    <feColorMatrix in="t" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="gg"/>
    <feColorMatrix in="tr" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b"/>
    <feBlend in="r" in2="gg" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen" result="rgb"/>
    <feImage href="${lines}" x="0" y="0" width="4" height="3" result="cell"/><feTile in="cell" result="lines"/>
    <feComposite in="rgb" in2="lines" operator="in" result="sl"/>
    <feComponentTransfer in="sl" result="fl"><feFuncA type="linear" slope="0.85"/></feComponentTransfer>
    <feComposite in="fl" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${s}" k3="${+(1 - s).toFixed(3)}" k4="0"/>`);
  const f = svgFx.shared.get(id);
  if (!svgFx.anims.has(f)) {
    const a = f.querySelector('feFuncA'), [ol, or] = f.querySelectorAll('feOffset');
    let last = 0;
    animate(f, (now) => {
      if (now - last < 50) return;
      last = now;
      const glitch = Math.random() < 0.04, d = glitch ? 3 + Math.random() * 6 : 2;
      a.setAttribute('slope', (glitch ? 0.45 : 0.78 + Math.random() * 0.14).toFixed(3));
      ol.setAttribute('dx', (-d).toFixed(1)); or.setAttribute('dx', d.toFixed(1));
    });
  }
  return id;
}
/** Motion blur: copies smeared len px along a line (angle: 0 is across, 90 is up and down). */
const MB_TAPS = 9;
export function mblurFilter(el, len, angle, kind = 'mblur') {
  let inner = '', acc = 'o0';
  for (let i = 0; i < MB_TAPS; i++) inner += `<feOffset in="SourceGraphic" result="o${i}"/>`;
  for (let i = 1; i < MB_TAPS; i++) { inner += `<feComposite in="${acc}" in2="o${i}" operator="arithmetic" k1="0" k2="${(i / (i + 1)).toFixed(4)}" k3="${(1 / (i + 1)).toFixed(4)}" k4="0" result="a${i}"/>`; acc = `a${i}`; }
  inner += `<feGaussianBlur in="${acc}"/>`;
  return useFilter(el, kind, { x: '-25%', y: '-25%', width: '150%', height: '150%' }, inner, (f, v) => {
    const a = (v.angle * Math.PI) / 180, cs = Math.cos(a), sn = -Math.sin(a);
    f.querySelectorAll('feOffset').forEach((o, i) => { const d = (i / (MB_TAPS - 1) - 0.5) * v.len; o.setAttribute('dx', (d * cs).toFixed(2)); o.setAttribute('dy', (d * sn).toFixed(2)); });
    f.querySelector('feGaussianBlur').setAttribute('stdDeviation', (v.len / MB_TAPS / 2).toFixed(2));
  }, { len: +len.toFixed(1), angle: +angle.toFixed(1) });
}
/** A displacement map (as a data URL) of a ring of radius r px, rw px wide, round (cx, cy) (fractions of W × H), pushing outwards. */
const shockMaps = new Map();
function shockMap(cx, cy, r, rw, W, H) {
  const key = [cx, cy, r, rw, W, H].map((v) => v.toFixed(2)).join(',');
  if (shockMaps.has(key)) return shockMaps.get(key);
  const N = 128, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const dx = ((i + 0.5) / N) * W - cx * W, dy = ((j + 0.5) / N) * H - cy * H, d = Math.hypot(dx, dy), q = (d - r) / rw;
    const v = Math.abs(q) < 1 ? Math.sin(Math.PI * q) * (1 - q * q) : 0, o = (j * N + i) * 4;
    img.data[o] = 128 + 127 * v * (d ? dx / d : 0); img.data[o + 1] = 128 + 127 * v * (d ? dy / d : 0); img.data[o + 2] = 128; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const url = cv.toDataURL();
  if (shockMaps.size > 80) shockMaps.delete(shockMaps.keys().next().value);
  shockMaps.set(key, url);
  return url;
}
/** Shockwave: a ring that bends what is under it, spreading out from (x, y) % as progress goes from 0 to 100, and fading as it goes. */
function shockFilter(el, fx, k) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1;
  const vals = { p: +Math.min(1, Math.max(0, (fx.shock ?? 40) / 100)).toFixed(3), x: fx.shockX ?? 50, y: fx.shockY ?? 50, size: fx.shockSize ?? 60, s: +((fx.shockStrength ?? 20) * k).toFixed(1), W, H };
  return ownFilter(el, 'shock', {}, `<feImage preserveAspectRatio="none" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" xChannelSelector="R" yChannelSelector="G"/>`, (f, v) => {
    const big = Math.max(v.W, v.H), R = (v.p * v.size / 100) * big, rw = Math.max(4, (0.12 * v.size / 100) * big), img = f.querySelector('feImage');
    img.setAttribute('href', shockMap(v.x / 100, v.y / 100, R, rw, v.W, v.H));
    for (const [a, x] of Object.entries({ x: 0, y: 0, width: v.W, height: v.H })) img.setAttribute(a, x);
    f.querySelector('feDisplacementMap').setAttribute('scale', (v.s * 2 * (1 - v.p)).toFixed(2));
  }, vals);
}
/** Dissolve on el: have (0 to 1) of it shows, broken up by ragged noise with a glowing ember edge. */
export function dissolveFilter(el, have) {
  const w = el.offsetWidth || 1, h = el.offsetHeight || 1, E = 0.07, S = 40, t = 0.18 - E + have * (0.84 - 0.18 + E);
  const m = (th) => `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${-S} 0 0 0 ${(S * th).toFixed(3)}`;
  return ownFilter(el, 'dissolve', { x: '-5%', y: '-5%', width: '110%', height: '110%' }, `<feTurbulence type="fractalNoise" numOctaves="3" seed="7" result="n"/>
    <feColorMatrix in="n" type="matrix" result="m"/><feColorMatrix in="n" type="matrix" result="m2"/>
    <feComposite in="SourceGraphic" in2="m" operator="in" result="keep"/>
    <feComposite in="m2" in2="m" operator="out" result="band"/><feComposite in="band" in2="SourceAlpha" operator="in" result="band2"/>
    <feFlood flood-color="#ff7a1a"/><feComposite in2="band2" operator="in" result="ember"/><feGaussianBlur in="ember" stdDeviation="2" result="eg"/>
    <feMerge><feMergeNode in="eg"/><feMergeNode in="ember"/><feMergeNode in="keep"/></feMerge>`, (f, v) => {
    f.querySelector('feTurbulence').setAttribute('baseFrequency', (6 / Math.max(v.w, v.h, 1)).toFixed(5));
    const [a, b] = f.querySelectorAll('feColorMatrix');
    a.setAttribute('values', m(v.t)); b.setAttribute('values', m(v.t + E));
  }, { w, h, t: +t.toFixed(4) });
}
/** Melt on el: m (0 solid to 1 gone) of the way to dripping down in uneven columns. */
export function meltFilter(el, m) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1;
  return ownFilter(el, 'melt', { x: '-5%', y: '-10%', width: '110%', height: '170%' }, `<feTurbulence type="fractalNoise" numOctaves="2" seed="4" result="n"/>
    <feComponentTransfer in="n" result="d"><feFuncR type="linear" slope="0" intercept="0.5"/><feFuncG type="linear" slope="1.5" intercept="-0.6"/></feComponentTransfer>
    <feDisplacementMap in="SourceGraphic" in2="d" xChannelSelector="R" yChannelSelector="G"/>`, (f, v) => {
    f.querySelector('feTurbulence').setAttribute('baseFrequency', `${(8 / v.W).toFixed(5)} ${(0.4 / v.H).toFixed(5)}`);
    f.querySelector('feDisplacementMap').setAttribute('scale', (v.m * v.H * 0.9).toFixed(1));
  }, { W, H, m: +m.toFixed(3) });
}
/** Pixel burst on el: have (0 to 1) of its blocks show, the blocks shrinking to nothing as it arrives. */
export function pixelsFilter(el, have) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1, big = Math.max(W, H);
  const B = Math.max(2, Math.round((0.012 + 0.1 * (1 - have) ** 1.5) * big)), S = 30, t = 0.18 + have * (0.84 - 0.18);
  return ownFilter(el, 'pixels', {}, `<feTurbulence type="fractalNoise" numOctaves="2" seed="9" result="n"/>
    <feColorMatrix in="n" type="matrix" result="m"/>
    <feComposite in="SourceGraphic" in2="m" operator="in" result="k"/>
    <feFlood width="1" height="1" flood-color="#000"/><feComposite width="1" height="1"/><feTile result="dots"/>
    <feComposite in="k" in2="dots" operator="in"/><feMorphology operator="dilate"/>`, (f, v) => {
    f.querySelector('feTurbulence').setAttribute('baseFrequency', (6 / v.big).toFixed(5));
    f.querySelector('feColorMatrix').setAttribute('values', `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${-S} 0 0 0 ${(S * v.t).toFixed(3)}`);
    const fl = f.querySelector('feFlood');
    fl.setAttribute('x', Math.floor(v.B / 2)); fl.setAttribute('y', Math.floor(v.B / 2));
    const c = f.querySelectorAll('feComposite')[1];
    c.setAttribute('width', v.B); c.setAttribute('height', v.B);
    f.querySelector('feMorphology').setAttribute('radius', (v.B / 2).toFixed(1));
  }, { big, B, t: +t.toFixed(4) });
}
/** Burn, ink blot or brush stroke on el: have (0 to 1) of it shows. A ragged front sweeps across it (burn: from the bottom up; ink: out from its
 *  middle; brush: from the left, streaked like bristles), with a charred edge and glowing embers (burn), a rim of ink (ink) or a faint dry edge (brush) beyond it. */
export function threshFilter(el, kind, have) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1, E = 0.045, S = 40, t = -0.1 + have * 1.12;
  const grad = kind === 'burn'
    ? '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>'
    : kind === 'brush' ? '<linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>'
    : '<radialGradient id="g" r="0.71"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient>';
  const img = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 1 1" preserveAspectRatio="none">${grad}<rect width="1" height="1" fill="url(#g)"/></svg>`)}`;
  const m = (th) => `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${-S} 0 0 0 ${(S * th).toFixed(3)}`;
  const [c1, c2, o1, o2] = kind === 'burn' ? ['#1c0f08', '#ff7a1a', 1, 1] : kind === 'brush' ? ['#000000', '#000000', 0.22, 0] : ['#0d0b14', '#2a2440', 1, 1];
  const nk = kind === 'brush' ? 0.3 : 0.4; // (how ragged the front is)
  return ownFilter(el, kind, { x: '-5%', y: '-5%', width: '110%', height: '110%' }, `<feTurbulence type="fractalNoise" numOctaves="3" seed="${kind === 'burn' ? 5 : kind === 'brush' ? 21 : 13}" result="n"/>
    <feImage href="${img}" preserveAspectRatio="none" result="gr"/>
    <feComposite in="n" in2="gr" operator="arithmetic" k1="0" k2="${nk}" k3="${1 - nk}" k4="0" result="v"/>
    <feColorMatrix in="v" type="matrix" result="m"/><feColorMatrix in="v" type="matrix" result="m2"/><feColorMatrix in="v" type="matrix" result="m3"/>
    <feComposite in="SourceGraphic" in2="m" operator="in" result="keep"/>
    <feComposite in="m2" in2="m" operator="out" result="b1"/><feComposite in="b1" in2="SourceAlpha" operator="in" result="b1s"/>
    <feComposite in="m3" in2="m2" operator="out" result="b2"/><feComposite in="b2" in2="SourceAlpha" operator="in" result="b2s"/>
    <feFlood flood-color="${c1}" flood-opacity="${o1}"/><feComposite in2="b1s" operator="in" result="e1"/>
    <feFlood flood-color="${c2}" flood-opacity="${o2}"/><feComposite in2="b2s" operator="in" result="e2"/><feGaussianBlur in="e2" stdDeviation="${kind === 'burn' ? 2.5 : 0.6}" result="e2g"/>
    <feMerge><feMergeNode in="e2g"/><feMergeNode in="e2"/><feMergeNode in="e1"/><feMergeNode in="keep"/></feMerge>`, (f, v) => {
    f.querySelector('feTurbulence').setAttribute('baseFrequency', kind === 'brush' ? `${(1.5 / v.W).toFixed(5)} ${(22 / v.H).toFixed(5)}` : (5 / Math.max(v.W, v.H, 1)).toFixed(5)); // (a brush: long streaks along the stroke)
    const im = f.querySelector('feImage');
    for (const [a, x] of Object.entries({ x: 0, y: 0, width: v.W, height: v.H })) im.setAttribute(a, x);
    const [a, b, c] = f.querySelectorAll('feColorMatrix');
    a.setAttribute('values', m(v.t)); b.setAttribute('values', m(v.t + E)); c.setAttribute('values', m(v.t + 2 * E));
  }, { W, H, t: +t.toFixed(4) });
}
/**
 * A displacement map (with its own mask) as a data URL: fn(x, y) → [dx, dy, shown] for each point of a W × H box (dx, dy: where, from x, y, to take
 * what is drawn there, in px, at most S; shown 0 to 1). Kept for reuse (a transition comes back to the same moments as it is scrubbed).
 */
const dispMaps = new Map();
function dispMap(key, W, H, S, fn, N = 160) {
  if (dispMaps.has(key)) return dispMaps.get(key);
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const [dx, dy, a] = fn(((i + 0.5) / N) * W, ((j + 0.5) / N) * H), o = (j * N + i) * 4;
    img.data[o] = 128 + 127 * Math.max(-1, Math.min(1, dx / S)); img.data[o + 1] = 128 + 127 * Math.max(-1, Math.min(1, dy / S)); img.data[o + 2] = 255 * a; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const url = cv.toDataURL();
  if (dispMaps.size > 160) dispMaps.delete(dispMaps.keys().next().value);
  dispMaps.set(key, url);
  return url;
}
/** el's own filter that moves its pixels by a dispMap (the map's blue is what shows). */
function mapFilter(el, kind, url, W, H, S) {
  return ownFilter(el, kind, {}, `<feImage preserveAspectRatio="none" result="m"/>
    <feDisplacementMap in="SourceGraphic" in2="m" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feColorMatrix in="m" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1.25 0 -0.25" result="a"/>
    <feComposite in="d" in2="a" operator="in"/>`, (f, v) => { // (the map's blue isn't quite 0 where nothing shows: the -0.25 keeps a ghost of it from showing there)
    const im = f.querySelector('feImage');
    im.setAttribute('href', v.url);
    for (const [a, x] of Object.entries({ x: 0, y: 0, width: v.W, height: v.H })) im.setAttribute(a, x);
    f.querySelector('feDisplacementMap').setAttribute('scale', (v.S * 2).toFixed(1));
  }, { url, W, H, S });
}
/** Folded up like a sheet of paper, p from 0 (flat) to 1: its bottom half folds up over its top (to 0.5), then its left half over its right. The back
 *  of a fold shows the picture through it, mirrored. */
export function foldFilter(el, p) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1, q = Math.round(p * 48) / 48, S = Math.max(W, H);
  const url = dispMap(`fold-${q}-${Math.round(W)}x${Math.round(H)}`, W, H, S, (x, y) => {
    const a = Math.min(1, q * 2), b = Math.max(0, q * 2 - 1);
    let sx = x, sy = y;
    if (b > 0) { // the left half, turning about the middle line
      const c = Math.cos(b * Math.PI), m = W / 2;
      if (c >= 0) { if (x < m - c * m) return [0, 0, 0]; if (x < m) sx = m - (m - x) / Math.max(c, 0.02); }
      else { const cc = -c; if (x < m) return [0, 0, 0]; if (x <= m + cc * m) sx = m - (x - m) / Math.max(cc, 0.02); }
    }
    const c = Math.cos(a * Math.PI), m = H / 2; // the bottom half, turning about the crease across the middle
    if (c >= 0) { if (y > m + c * m) return [0, 0, 0]; if (y > m) sy = m + (y - m) / Math.max(c, 0.02); }
    else { const cc = -c; if (y > m) return [0, 0, 0]; if (y >= m - cc * m) sy = m + (m - y) / Math.max(cc, 0.02); }
    return [sx - x, sy - y, 1];
  });
  return mapFilter(el, 'fold', url, W, H, S);
}
/** A transition's ice (0 to 1): the Frozen look, pale blue with frost at its edges. */
export const iceFilter = (i, k) => frozenFilter(+i.toFixed(2), 0.5, +(3 * k).toFixed(1), '#bfe6ff', +k.toFixed(2));
/** Swirl on el: s (0 none to 1 a whirlpool) of a twist about its middle, strongest at the middle. */
export function swirlFilter(el, s) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1, q = Math.round(s * 60) / 60, R = Math.hypot(W, H) / 2, S = R * 2, cx = W / 2, cy = H / 2;
  const url = dispMap(`swirl-${q}-${Math.round(W)}x${Math.round(H)}`, W, H, S, (x, y) => {
    const px = x - cx, py = y - cy, r = Math.hypot(px, py) / R;
    if (r >= 1) return [0, 0, 1];
    const th = -q * 5 * Math.PI * (1 - r) ** 2, c = Math.cos(th), sn = Math.sin(th);
    return [cx + px * c - py * sn - x, cy + px * sn + py * c - y, 1];
  });
  return mapFilter(el, 'swirl', url, W, H, S);
}
/** Shards: the same for every layer (seeded), cut as cells round 20 points, each flying off its own way. */
const SHARDS = (() => {
  const r = seeded('shatter'), pts = [];
  for (let i = 0; i < 20; i++) pts.push({ x: 0.08 + r() * 0.84, y: 0.06 + r() * 0.88, sp: 0.25 + r() * 0.6, spin: (r() * 2 - 1) * 2.4, wob: r() * 2 - 1 });
  return pts;
})();
/** Shatter on el: s (0 whole to 1 scattered) of the way to flying apart in shards and falling. */
export function shatterFilter(el, s) {
  const W = el.offsetWidth || 1, H = el.offsetHeight || 1, q = Math.round(s * 50) / 50, big = Math.max(W, H), S = big * 1.4, n = SHARDS.length, G = 64;
  const url = dispMap(`shatter-${q}-${Math.round(W)}x${Math.round(H)}`, W, H, S, (() => {
    // which shard each point of the whole picture belongs to, and how far inside it (for the cracks)
    const cell = new Int8Array(G * G), edge = new Float32Array(G * G);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x = (i + 0.5) / G, y = (j + 0.5) / G;
      let a = 1e9, b = 1e9, k = 0;
      SHARDS.forEach((p, m) => { const d = Math.hypot((x - p.x) * W, (y - p.y) * H); if (d < a) { b = a; a = d; k = m; } else if (d < b) b = d; });
      cell[j * G + i] = k; edge[j * G + i] = (b - a) / 2;
    }
    const moves = SHARDS.map((p) => {
      const ang = Math.atan2(p.y - 0.55, p.x - 0.5) + p.wob * 0.4, d = p.sp * q * big;
      return { cx: p.x * W, cy: p.y * H, dx: Math.cos(ang) * d, dy: Math.sin(ang) * d + q * q * 0.5 * H, th: p.spin * q };
    });
    const gap = 1 + q * 0.02 * big;
    return (x, y) => {
      for (let m = 0; m < n; m++) {
        const v = moves[m], c = Math.cos(-v.th), sn = Math.sin(-v.th), ux = x - v.cx - v.dx, uy = y - v.cy - v.dy;
        const sx = v.cx + ux * c - uy * sn, sy = v.cy + ux * sn + uy * c; // where this point was before shard m moved
        if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
        const g = Math.floor((sy / H) * G) * G + Math.floor((sx / W) * G);
        if (cell[g] === m && edge[g] > gap) return [sx - x, sy - y, 1];
      }
      return [0, 0, 0];
    };
  })());
  return mapFilter(el, 'shatter', url, W, H, S);
}
/** RGB split: the red pulled d px one way and the blue the other (angle: 0 is across, 90 up and down), screened back over the green. */
export function rgbFilter(d, angle) {
  const a = (angle * Math.PI) / 180, dx = (Math.cos(a) * d).toFixed(2), dy = (-Math.sin(a) * d).toFixed(2);
  return sharedFilter(`rgb-${dx}-${dy}`, R10, `<feOffset in="SourceGraphic" dx="${-dx}" dy="${-dy}" result="a"/><feOffset in="SourceGraphic" dx="${dx}" dy="${dy}" result="b"/>
    <feColorMatrix in="a" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/>
    <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g"/>
    <feColorMatrix in="b" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="bb"/>
    <feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="bb" mode="screen"/>`);
}
/** Colour overlay: a gradient from c1 to c2 (angle: 0 bottom to top, 90 left to right) laid over the shape, a of the way, keeping shade of its shading. */
function overlayFilter(a, c1, c2, angle, shade) {
  const grad = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" preserveAspectRatio="none"><linearGradient id="g" x1="50" y1="100" x2="50" y2="0" gradientUnits="userSpaceOnUse" gradientTransform="rotate(${angle} 50 50)"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient><rect x="-50" y="-50" width="200" height="200" fill="url(#g)"/></svg>`)}`;
  return sharedFilter(`overlay-${a}-${c1}-${c2}-${angle}-${shade}`, { primitiveUnits: 'objectBoundingBox' }, `<feImage href="${grad}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="c"/>
    <feComposite in="c" in2="SourceAlpha" operator="in" result="ci"/>
    <feBlend in="ci" in2="SourceGraphic" mode="color" result="tint"/>
    <feComposite in="tint" in2="ci" operator="arithmetic" k1="0" k2="${shade}" k3="${+(1 - shade).toFixed(3)}" k4="0" result="t2"/>
    <feComposite in="t2" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** Unit vector of a direction in degrees: 0 is up, 90 right, 180 down (screen y grows down). */
const dirVec = (deg) => { const a = (deg * Math.PI) / 180; return [Math.sin(a), -Math.cos(a)]; };
/** Long shadow: the shape's outline swept len px towards angle, filled with a colour, under it. */
const LONG_TAPS = 24;
function longFilter(el, len, angle, color, alpha) {
  let inner = '';
  for (let i = 0; i < LONG_TAPS; i++) inner += `<feOffset in="SourceAlpha" result="o${i}"/>`;
  inner += `<feMerge result="m">${Array.from({ length: LONG_TAPS }, (_, i) => `<feMergeNode in="o${i}"/>`).join('')}</feMerge>
    <feComponentTransfer in="m" result="m2"><feFuncA type="linear" slope="4"/></feComponentTransfer>
    <feFlood/><feComposite in2="m2" operator="in" result="s"/>
    <feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge>`;
  return useFilter(el, 'long', { x: '-60%', y: '-60%', width: '220%', height: '220%' }, inner, (f, v) => {
    const [ux, uy] = dirVec(v.angle);
    f.querySelectorAll('feOffset').forEach((o, i) => { const d = ((i + 1) / LONG_TAPS) * v.len; o.setAttribute('dx', (ux * d).toFixed(2)); o.setAttribute('dy', (uy * d).toFixed(2)); });
    const fl = f.querySelector('feFlood');
    fl.setAttribute('flood-color', v.c); fl.setAttribute('flood-opacity', v.a);
  }, { len: +len.toFixed(1), angle: +angle.toFixed(1), c: color, a: +alpha.toFixed(3) });
}
/** Echo trail: n ghost copies gap px apart towards angle, each fade fainter than the one in front, behind it. */
function echoFilter(el, n, gap, angle, fade) {
  n = Math.max(1, Math.min(10, Math.round(n)));
  let inner = '';
  for (let i = n; i >= 1; i--) inner += `<feOffset in="SourceGraphic" result="o${i}"/><feComponentTransfer in="o${i}" result="e${i}"><feFuncA type="linear"/></feComponentTransfer>`;
  inner += `<feMerge>${Array.from({ length: n }, (_, k) => `<feMergeNode in="e${n - k}"/>`).join('')}<feMergeNode in="SourceGraphic"/></feMerge>`;
  return useFilter(el, `echo${n}`, { x: '-150%', y: '-150%', width: '400%', height: '400%' }, inner, (f, v) => {
    const [ux, uy] = dirVec(v.angle);
    for (let i = 1; i <= n; i++) {
      const o = f.querySelector(`feOffset[result="o${i}"]`);
      o.setAttribute('dx', (ux * v.gap * i).toFixed(2)); o.setAttribute('dy', (uy * v.gap * i).toFixed(2));
      f.querySelector(`feComponentTransfer[result="e${i}"] feFuncA`).setAttribute('slope', ((1 - v.fade) ** i * 0.85).toFixed(3));
    }
  }, { gap: +gap.toFixed(1), angle: +angle.toFixed(1), fade: +fade.toFixed(3) });
}
/** A number from -1 to 1 that is the same for the same i and salt. */
export const hashN = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
/** Jitter: the whole layer jumps up to a px about, rate times a second. */
function jitterFilter(a, rate) {
  const id = sharedFilter(`jitter-${a}-${rate}`, { x: '-20%', y: '-20%', width: '140%', height: '140%' }, '<feOffset in="SourceGraphic"/>');
  const f = svgFx.shared.get(id);
  if (!svgFx.anims.has(f)) {
    const o = f.firstElementChild;
    let last = -1;
    animate(f, (now) => { const fr = Math.floor((now / 1000) * rate); if (fr !== last) { last = fr; o.setAttribute('dx', (hashN(fr, 1) * a).toFixed(2)); o.setAttribute('dy', (hashN(fr, 2) * a).toFixed(2)); } });
  }
  return id;
}
/** Ink sketch: the edges of its lights and darks (and its outline) inked in one colour on pale paper, a of the way. */
function sketchFilter(a, line, ink) {
  const g = (2 + line * 0.14).toFixed(2), K = '-1 -1 -1 -1 8 -1 -1 -1 -1', NK = '1 1 1 1 -8 1 1 1 1';
  return sharedFilter(`sketch-${a}-${line}-${ink}`, {}, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="g"/>
    <feConvolveMatrix in="g" order="3" kernelMatrix="${K}" preserveAlpha="true" result="e1"/>
    <feConvolveMatrix in="g" order="3" kernelMatrix="${NK}" preserveAlpha="true" result="e2"/>
    <feComposite in="e1" in2="e2" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="e"/>
    <feColorMatrix in="e" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${g} 0 0 0 0" result="ea"/>
    <feComposite in="ea" in2="SourceAlpha" operator="in" result="lines"/>
    <feFlood flood-color="${ink}"/><feComposite in2="lines" operator="in" result="inked"/>
    <feFlood flood-color="#fbf7ee" result="w"/>
    <feComposite in="SourceGraphic" in2="w" operator="arithmetic" k1="0" k2="0.18" k3="0.82" k4="0" result="pt"/>
    <feComposite in="pt" in2="SourceAlpha" operator="in" result="paper"/>
    <feMerge result="sk"><feMergeNode in="paper"/><feMergeNode in="inked"/></feMerge>
    <feComposite in="sk" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** Glitch (a layer effect): now and then (rate, 0 to 1 of the time) bands of it jump up to a px sideways and its red and blue split apart. */
function glitchFxFilter(a, rate) {
  const id = sharedFilter(`glitchfx-${a}-${rate}`, { x: '-15%', y: '-5%', width: '130%', height: '110%' },
    `<feTurbulence type="fractalNoise" baseFrequency="0 0.035" numOctaves="1" seed="1" result="n"/>
    <feComponentTransfer in="n" result="q"><feFuncR type="discrete" tableValues="0.5 0.5 0.1 0.5 0.5 0.9 0.5 0.3 0.5 0.5 0.75 0.5"/><feFuncG type="discrete" tableValues="0.5"/></feComponentTransfer>
    <feDisplacementMap in="SourceGraphic" in2="q" scale="0" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feOffset in="d" result="a"/><feOffset in="d" result="b"/>
    <feColorMatrix in="a" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/>
    <feColorMatrix in="d" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g"/>
    <feColorMatrix in="b" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="bb"/>
    <feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="bb" mode="screen"/>`);
  const f = svgFx.shared.get(id);
  if (!svgFx.anims.has(f)) {
    const turb = f.querySelector('feTurbulence'), dm = f.querySelector('feDisplacementMap'), [oa, ob] = f.querySelectorAll('feOffset');
    let last = -1;
    animate(f, (now) => {
      const fr = Math.floor(now / 60);
      if (fr === last) return;
      last = fr;
      const on = (hashN(fr, 3) + 1) / 2 < rate, s = on ? 0.35 + 0.65 * Math.abs(hashN(fr, 4)) : 0;
      dm.setAttribute('scale', (a * 2 * s).toFixed(2));
      if (on) { turb.setAttribute('seed', String((fr % 997) + 1)); turb.setAttribute('baseFrequency', `0 ${(0.012 + 0.05 * Math.abs(hashN(fr, 5))).toFixed(4)}`); }
      const d = on ? a * 0.35 * (0.5 + 0.5 * Math.abs(hashN(fr, 6))) : 0;
      oa.setAttribute('dx', (-d).toFixed(2)); ob.setAttribute('dx', d.toFixed(2));
    });
  }
  return id;
}
/** Neon tube: a bright tube of light w px wide round its edge, glowing glow px in a colour; fill (0 to 1) of the picture inside still shows; flicker 0 to 1. */
function neonFilter(w, glow, color, fill, flicker) {
  const id = sharedFilter(`neon-${w}-${glow}-${color}-${fill}-${flicker}`, { x: '-40%', y: '-40%', width: '180%', height: '180%' },
    `<feMorphology in="SourceAlpha" operator="erode" radius="${w.toFixed(2)}" result="er"/>
    <feComposite in="SourceAlpha" in2="er" operator="out" result="edge"/>
    <feGaussianBlur in="edge" stdDeviation="${(w * 0.3).toFixed(2)}" result="es"/>
    <feFlood flood-color="${color}"/><feComposite in2="es" operator="in" result="tube"/>
    <feGaussianBlur in="tube" stdDeviation="${(glow * 0.3).toFixed(2)}" result="g1"/><feGaussianBlur in="tube" stdDeviation="${glow.toFixed(2)}" result="g2"/>
    <feMerge result="gl"><feMergeNode in="g2"/><feMergeNode in="g1"/><feMergeNode in="g1"/></feMerge>
    <feComponentTransfer in="gl" result="glf"><feFuncA type="linear" slope="1"/></feComponentTransfer>
    <feMorphology in="edge" operator="erode" radius="${(w * 0.3).toFixed(2)}" result="ce"/><feGaussianBlur in="ce" stdDeviation="${(w * 0.2).toFixed(2)}" result="cs"/>
    <feFlood flood-color="#ffffff" flood-opacity="0.85"/><feComposite in2="cs" operator="in" result="core"/>
    <feComponentTransfer in="SourceGraphic" result="dim"><feFuncR type="linear" slope="${fill}"/><feFuncG type="linear" slope="${fill}"/><feFuncB type="linear" slope="${fill}"/></feComponentTransfer>
    <feMerge><feMergeNode in="dim"/><feMergeNode in="glf"/><feMergeNode in="tube"/><feMergeNode in="core"/></feMerge>`);
  const f = svgFx.shared.get(id);
  if (flicker > 0 && !svgFx.anims.has(f)) {
    const fa = f.querySelector('feComponentTransfer[result="glf"] feFuncA');
    let last = -1;
    animate(f, (now) => { // (mostly steady, with a dip now and then: more often and deeper as flicker goes up)
      const fr = Math.floor(now / 70);
      if (fr === last) return;
      last = fr;
      const dip = (hashN(fr, 8) + 1) / 2 < flicker * 0.35;
      fa.setAttribute('slope', (dip ? 1 - flicker * (0.5 + 0.5 * Math.abs(hashN(fr, 9))) : 1 - 0.08 * flicker * Math.abs(hashN(fr, 10))).toFixed(3));
    });
  }
  return id;
}
/** Watercolour: the paint runs bleed px past its lines, pools darker at its edges (edge 0 to 1) and dries paler in a paper grain, a of the way. */
function wcolorFilter(a, bleed, edge) {
  return sharedFilter(`wcolor-${a}-${bleed}-${edge}`, { x: '-10%', y: '-10%', width: '120%', height: '120%' },
    `<feTurbulence type="fractalNoise" baseFrequency="${(1 / (bleed * 5)).toFixed(4)}" numOctaves="3" seed="4" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="${(bleed * 1.6).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feGaussianBlur in="d" stdDeviation="${(bleed * 0.18).toFixed(2)}" result="s"/>
    <feGaussianBlur in="s" stdDeviation="${(bleed * 0.7).toFixed(2)}" result="sb"/>
    <feComposite in="s" in2="sb" operator="arithmetic" k1="0" k2="${(1 + 1.2 * edge).toFixed(3)}" k3="${(-1.2 * edge).toFixed(3)}" k4="0" result="w"/>
    <feComponentTransfer in="w" result="p"><feFuncR type="linear" slope="0.84" intercept="0.14"/><feFuncG type="linear" slope="0.84" intercept="0.14"/><feFuncB type="linear" slope="0.84" intercept="0.14"/></feComponentTransfer>
    <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="3" seed="9" result="pn"/>
    <feColorMatrix in="pn" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.7 0 0 0 0.55" result="pm"/>
    <feComposite in="p" in2="pm" operator="in" result="pg"/>
    <feComposite in="pg" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** A data URL of an SVG w × h with svg inside it (for an feImage). */
export const svgUrl = (w, h, inner, attrs = '') => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"${attrs}>${inner}</svg>`)}`;
/** Flag wave on el: waves amp px high and len px long run along it towards angle (90: to the right), speed × about once a second.
 *  The side they come from is held still, like a flag on its pole. */
function waveFilter(el, amp, len, speed, angle) {
  const W = el ? el.offsetWidth || 1 : 1000, H = el ? el.offsetHeight || 1 : 1000;
  const id = useFilter(el, 'wave', { x: '-12%', y: '-12%', width: '124%', height: '124%' }, `<feImage preserveAspectRatio="none" result="wv"/>
    <feImage preserveAspectRatio="none" result="ramp"/>
    <feComposite in="wv" in2="ramp" operator="arithmetic" k1="1" k2="0" k3="-0.5" k4="0.5" result="m"/>
    <feDisplacementMap in="SourceGraphic" in2="m" xChannelSelector="R" yChannelSelector="G"/>`, (f, v) => {
    const [ux, uy] = dirVec(v.angle), [px, py] = [-uy, ux], L = v.len, cx = v.W / 2, cy = v.H / 2, N = 16;
    const IW = Math.ceil(v.W * 1.24 + 2 * L), IH = Math.ceil(v.H * 1.24 + 2 * L), ox = IW / 2, oy = IH / 2;
    let stops = '';
    for (let i = 0; i <= N; i++) { const sn = Math.sin((i / N) * Math.PI * 2), c = (q) => Math.round(255 * (0.5 + 0.5 * sn * q)); stops += `<stop offset="${(i / N).toFixed(4)}" stop-color="rgb(${c(px)},${c(py)},128)"/>`; }
    const [wv, rp] = f.querySelectorAll('feImage');
    wv.setAttribute('href', svgUrl(IW, IH, `<linearGradient id="g" gradientUnits="userSpaceOnUse" spreadMethod="repeat" x1="${ox}" y1="${oy}" x2="${(ox + ux * L).toFixed(2)}" y2="${(oy + uy * L).toFixed(2)}">${stops}</linearGradient><rect width="${IW}" height="${IH}" fill="url(#g)"/>`));
    for (const [k, x] of Object.entries({ width: IW, height: IH })) wv.setAttribute(k, x);
    wv._o = { x: cx - ox, y: cy - oy, ux, uy, L, sp: v.speed };
    // the ramp: no wave on the side they come from (the pole), all of it from 0.1 of the way past the middle; it covers the whole region, opaque
    const P = (q) => [(ox + ux * q * v.W).toFixed(1), (oy + uy * q * v.H).toFixed(1)], [x1, y1] = P(-0.5), [x2, y2] = P(0.1);
    rp.setAttribute('href', svgUrl(IW, IH, `<linearGradient id="r" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient><rect width="${IW}" height="${IH}" fill="url(#r)"/>`));
    for (const [k, x] of Object.entries({ x: (cx - ox).toFixed(1), y: (cy - oy).toFixed(1), width: IW, height: IH })) rp.setAttribute(k, x);
    f.querySelector('feDisplacementMap').setAttribute('scale', (v.amp * 2).toFixed(2));
    wv.setAttribute('x', wv._o.x.toFixed(1)); wv.setAttribute('y', wv._o.y.toFixed(1));
  }, { W: Math.round(W), H: Math.round(H), amp: +amp.toFixed(1), len: Math.round(len), speed: +speed.toFixed(2), angle: Math.round(angle) });
  const f = document.getElementById(id);
  if (f && !svgFx.anims.has(f)) {
    const wv = f.querySelector('feImage');
    animate(f, (now) => { const o = wv._o; if (!o || !o.sp) return; const ph = ((now / 1000) * o.sp * o.L) % o.L; wv.setAttribute('x', (o.x - o.ux * ph).toFixed(1)); wv.setAttribute('y', (o.y - o.uy * ph).toFixed(1)); });
  }
  return id;
}
/** Chalk / crayon on el: streaky grain (grain px, strokes towards angle) breaks up the colour so the paper shows through, chalky and pale, a of the way. */
function chalkFilter(el, a, grain, angle) {
  const W = el ? el.offsetWidth || 1 : 1000, H = el ? el.offsetHeight || 1 : 1000;
  return useFilter(el, 'chalk', { x: '-3%', y: '-3%', width: '106%', height: '106%' }, `<feImage x="0" y="0" preserveAspectRatio="none" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  3.4 0 0 0 -1.05" result="holes"/>
    <feDisplacementMap in="SourceGraphic" in2="n" xChannelSelector="R" yChannelSelector="G" result="rough"/>
    <feComposite in="rough" in2="holes" operator="in" result="c"/>
    <feComponentTransfer in="c" result="pastel"><feFuncR type="linear" slope="0.8" intercept="0.2"/><feFuncG type="linear" slope="0.8" intercept="0.2"/><feFuncB type="linear" slope="0.8" intercept="0.2"/></feComponentTransfer>
    <feComposite in="pastel" in2="SourceGraphic" operator="arithmetic" k1="0" k3="0" k4="0"/>`, (f, v) => {
    const D = Math.max(v.W, v.H), im = f.querySelector('feImage');
    im.setAttribute('href', svgUrl(v.W, v.H, `<filter id="f" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${(1 / (v.g * 7)).toFixed(4)} ${(1 / v.g).toFixed(4)}" numOctaves="3" seed="7"/><feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0 1"/></filter><rect x="${-D}" y="${-D}" width="${v.W + 2 * D}" height="${v.H + 2 * D}" filter="url(#f)" transform="rotate(${v.angle} ${v.W / 2} ${v.H / 2})"/>`));
    im.setAttribute('width', v.W); im.setAttribute('height', v.H);
    f.querySelector('feDisplacementMap').setAttribute('scale', (v.g * 1.2).toFixed(2));
    const last = f.lastElementChild;
    last.setAttribute('k2', v.a); last.setAttribute('k3', +(1 - v.a).toFixed(3));
  }, { W: Math.round(W), H: Math.round(H), a: +a.toFixed(2), g: +grain.toFixed(2), angle: Math.round(angle) });
}
/** Shine sweep: a band of light width % of it wide, leaning angle degrees, sweeps across it every every seconds, at strength s (0 to 1). */
function shineFilter(s, width, every, angle, color) {
  const band = svgUrl(100, 100, `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${(50 - width / 2).toFixed(2)}" y1="50" x2="${(50 + width / 2).toFixed(2)}" y2="50" gradientTransform="rotate(${angle} 50 50)"><stop offset="0" stop-color="${color}" stop-opacity="0"/><stop offset="0.3" stop-color="${color}" stop-opacity="${+(s * 0.55).toFixed(3)}"/><stop offset="0.5" stop-color="${color}" stop-opacity="${s}"/><stop offset="0.7" stop-color="${color}" stop-opacity="${+(s * 0.55).toFixed(3)}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient><rect x="-50" y="-50" width="200" height="200" fill="url(#g)"/>`, ' preserveAspectRatio="none"');
  const id = sharedFilter(`shine-${s}-${width}-${every}-${angle}-${color}`, { primitiveUnits: 'objectBoundingBox' }, `<feImage href="${band}" x="-1" y="0" width="1" height="1" preserveAspectRatio="none" result="b"/>
    <feComposite in="b" in2="SourceAlpha" operator="in" result="bi"/>
    <feComposite in="bi" in2="SourceGraphic" operator="arithmetic" k1="0" k2="1" k3="1" k4="0"/>`); // (added: a glint, not a tint)
  const f = svgFx.shared.get(id);
  if (!svgFx.anims.has(f)) {
    const im = f.querySelector('feImage'), sd = Math.min(0.8, every * 0.8);
    animate(f, (now) => { const ph = (now / 1000) % every; im.setAttribute('x', (ph < sd ? -1 + 2 * EASES.inout(ph / sd) : -1).toFixed(4)); });
  }
  return id;
}
/** Thermal vision: its brightness mapped onto a heat camera's colours (cold blue to white hot), heat (-0.6 to 0.6) warmer or colder, a of the way. */
function thermalFilter(a, heat) {
  const T = { r: '0 0.12 0.55 0.92 1 1 1', g: '0 0 0 0.12 0.48 0.86 1', b: '0.12 0.58 0.72 0.3 0 0.12 1' };
  return sharedFilter(`thermal-${a}-${heat}`, {}, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="l"/>
    <feComponentTransfer in="l" result="h"><feFuncR type="linear" slope="1" intercept="${heat}"/><feFuncG type="linear" slope="1" intercept="${heat}"/><feFuncB type="linear" slope="1" intercept="${heat}"/></feComponentTransfer>
    <feComponentTransfer in="h" result="t"><feFuncR type="table" tableValues="${T.r}"/><feFuncG type="table" tableValues="${T.g}"/><feFuncB type="table" tableValues="${T.b}"/></feComponentTransfer>
    <feComposite in="t" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** Frosted glass: blurred blur px, scattered grain px and milky (tint 0 to 1 of colour), inside its own sharp outline. */
function frostFilter(blur, grain, tint, color) {
  return sharedFilter(`frost-${blur}-${grain}-${tint}-${color}`, {}, `<feTurbulence type="fractalNoise" baseFrequency="${grain > 0 ? (0.9 / Math.max(1, grain)).toFixed(4) : 0.5}" numOctaves="2" seed="17" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="${(grain * 2.2).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feGaussianBlur in="d" stdDeviation="${(blur * 0.5).toFixed(2)}" edgeMode="duplicate" result="b"/>
    <feFlood flood-color="${color}" result="c"/>
    <feComposite in="c" in2="b" operator="arithmetic" k1="0" k2="${tint}" k3="${+(1 - tint * 0.85).toFixed(3)}" k4="0" result="m"/>
    <feComposite in="m" in2="SourceAlpha" operator="in"/>`);
}
/** Rippled glass on el: ribs size px wide, running angle degrees from upright, each bending what is behind it amt px (a sawtooth, like a row of
 *  lenses), made wavy by wob px of noise, with a glint along one side of each rib (shine 0 to 1). The rib map is drawn as a picture (R, G: the bend
 *  across the ribs; B: the glint), bigger than the layer so the wobble never pulls in its empty edge. */
function rglassFilter(el, amt, size, wob, angle, shine) {
  const W = el ? el.offsetWidth || 1 : 1000, H = el ? el.offsetHeight || 1 : 1000;
  return useFilter(el, 'rglass', {}, `<feImage preserveAspectRatio="none" result="rib"/>
    <feTurbulence type="fractalNoise" numOctaves="2" seed="5" result="n"/>
    <feDisplacementMap in="rib" in2="n" xChannelSelector="R" yChannelSelector="G" result="m"/>
    <feDisplacementMap in="SourceGraphic" in2="m" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feColorMatrix in="m" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 1 0 0" result="hl"/>
    <feComponentTransfer in="hl" result="hl2"><feFuncA type="linear"/></feComponentTransfer>
    <feMerge result="g"><feMergeNode in="d"/><feMergeNode in="hl2"/></feMerge>
    <feComposite in="g" in2="SourceAlpha" operator="in"/>`, (f, v) => {
    const [ux, uy] = dirVec(v.angle + 90), P = Math.ceil(v.wob * 2 + v.size), IW = v.W + 2 * P, IH = v.H + 2 * P, N = 16;
    let stops = '';
    for (let i = 0; i <= N; i++) {
      const t = i / N, g = 2 * t - 1, c = (q) => Math.round(255 * (0.5 + 0.5 * g * q)), hl = Math.round(255 * Math.max(0, 1 - Math.abs(t - 0.82) / 0.12) ** 2);
      stops += `<stop offset="${t.toFixed(4)}" stop-color="rgb(${c(ux)},${c(uy)},${hl})"/>`;
    }
    const im = f.querySelector('feImage');
    im.setAttribute('href', svgUrl(IW, IH, `<linearGradient id="g" gradientUnits="userSpaceOnUse" spreadMethod="repeat" x1="${IW / 2}" y1="${IH / 2}" x2="${(IW / 2 + ux * v.size).toFixed(2)}" y2="${(IH / 2 + uy * v.size).toFixed(2)}">${stops}</linearGradient><rect width="${IW}" height="${IH}" fill="url(#g)"/>`));
    for (const [k, x] of Object.entries({ x: -P, y: -P, width: IW, height: IH })) im.setAttribute(k, x);
    f.querySelector('feTurbulence').setAttribute('baseFrequency', (1 / Math.max(8, v.size * 4)).toFixed(4));
    const [dm, dp] = f.querySelectorAll('feDisplacementMap');
    dm.setAttribute('scale', (v.wob * 2).toFixed(2)); dp.setAttribute('scale', (v.amt * 2).toFixed(2));
    f.querySelector('feFuncA').setAttribute('slope', (v.shine * 0.8).toFixed(3));
  }, { W: Math.round(W), H: Math.round(H), amt: +amt.toFixed(1), size: +Math.max(2, size).toFixed(1), wob: +wob.toFixed(1), angle: Math.round(angle), shine: +shine.toFixed(2) });
}
/** Liquid glass: a slab of thick glass. Its outline, blurred edge px wide, is a height map: the picture is pulled in from its rounded edges by up to
 *  bend px (the slope of the height, read off by shifting it each way), brightened a touch, lit from the top left (and faintly the bottom right),
 *  only on its rounded rim (where the blurred outline is below full), and its middle is clear (0 to 1) see-through. */
function lglassFilter(bend, edge, shine, clear) {
  const d = Math.max(1, edge / 4).toFixed(2), sat = 1.2;
  const slope = (a, b, res) => `<feComposite in="${a}" in2="${b}" operator="arithmetic" k1="0" k2="1.6" k3="-1.6" k4="0.5" result="${res}"/>`;
  return sharedFilter(`lglass-${bend}-${edge}-${shine}-${clear}`, R10, `<feGaussianBlur in="SourceAlpha" stdDeviation="${(edge / 2).toFixed(2)}" result="b"/>
    <feColorMatrix in="b" type="matrix" values="0 0 0 1 0  0 0 0 1 0  0 0 0 1 0  0 0 0 0 1" result="h"/>
    <feOffset in="h" dx="-${d}" result="hl"/><feOffset in="h" dx="${d}" result="hr"/><feOffset in="h" dy="-${d}" result="hu"/><feOffset in="h" dy="${d}" result="hd"/>
    ${slope('hl', 'hr', 'gx')}${slope('hu', 'hd', 'gy')}
    <feColorMatrix in="gx" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0 1" result="rx"/>
    <feColorMatrix in="gy" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 0 1" result="ry"/>
    <feComposite in="rx" in2="ry" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="map"/>
    <feDisplacementMap in="SourceGraphic" in2="map" scale="${(bend * 2).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="dp"/>
    <feColorMatrix in="dp" type="saturate" values="${sat}" result="ds"/>
    <feComponentTransfer in="ds" result="db"><feFuncR type="linear" slope="1.06" intercept="0.03"/><feFuncG type="linear" slope="1.06" intercept="0.03"/><feFuncB type="linear" slope="1.06" intercept="0.03"/><feFuncA type="linear" slope="${(1 - clear).toFixed(3)}"/></feComponentTransfer>
    <feComposite in="db" in2="SourceAlpha" operator="in" result="body"/>
    <feSpecularLighting in="b" surfaceScale="${(edge * 0.35).toFixed(2)}" specularConstant="1.8" specularExponent="18" lighting-color="#fff" result="s1"><feDistantLight azimuth="225" elevation="38"/></feSpecularLighting>
    <feSpecularLighting in="b" surfaceScale="${(edge * 0.35).toFixed(2)}" specularConstant="1" specularExponent="22" lighting-color="#dfe9ff" result="s2"><feDistantLight azimuth="45" elevation="30"/></feSpecularLighting>
    <feMerge result="s"><feMergeNode in="s1"/><feMergeNode in="s2"/></feMerge>
    <feComposite in="SourceAlpha" in2="b" operator="arithmetic" k1="0" k2="4" k3="-4" k4="0" result="rim"/>
    <feComposite in="s" in2="rim" operator="in" result="si"/>
    <feComponentTransfer in="si" result="hi"><feFuncA type="linear" slope="${shine.toFixed(3)}"/></feComponentTransfer>
    <feMerge><feMergeNode in="body"/><feMergeNode in="hi"/></feMerge>`);
}
/** Glass blocks: a grid of blocks size px square, each bending its piece of the picture across and down by up to amt px (a sawtooth each way),
 *  a little blurred, with the joins between them and a sheen on each (lines 0 to 1). */
function gblockFilter(amt, size, lines) {
  const s = Math.max(4, Math.round(size)), w = Math.max(1, s * 0.05).toFixed(2);
  const ramp = (x2, y2, c) => svgUrl(s, s, `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="${c}"/></linearGradient><rect width="${s}" height="${s}" fill="url(#g)"/>`);
  const sheen = svgUrl(s, s, `<linearGradient id="h" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${(0.45 * lines).toFixed(3)}"/><stop offset="0.45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${(0.18 * lines).toFixed(3)}"/></linearGradient><rect width="${s}" height="${s}" fill="url(#h)"/><rect x="${w / 2}" y="${w / 2}" width="${s - w}" height="${s - w}" fill="none" stroke="#2a3138" stroke-opacity="${(0.5 * lines).toFixed(3)}" stroke-width="${w}"/>`);
  return sharedFilter(`gblock-${amt}-${s}-${lines}`, {}, `<feImage href="${ramp(s, 0, '#f00')}" x="0" y="0" width="${s}" height="${s}" result="tx"/><feTile in="tx" result="mx"/>
    <feImage href="${ramp(0, s, '#0f0')}" x="0" y="0" width="${s}" height="${s}" result="ty"/><feTile in="ty" result="my"/>
    <feComposite in="mx" in2="my" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="m"/>
    <feDisplacementMap in="SourceGraphic" in2="m" scale="${(amt * 2).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="dp"/>
    <feGaussianBlur in="dp" stdDeviation="${(0.06 * amt + 0.3).toFixed(2)}" result="db"/>
    <feImage href="${sheen}" x="0" y="0" width="${s}" height="${s}" result="ts"/><feTile in="ts" result="sh"/>
    <feMerge result="g"><feMergeNode in="db"/><feMergeNode in="sh"/></feMerge>
    <feComposite in="g" in2="SourceAlpha" operator="in"/>`);
}
/** Stained glass: its colours flattened into a few rich steps and lit up, mottled like old glass, cut into pieces about size px across (a lattice of
 *  squares and diagonals, bent by noise so no two are alike) and along its own colour edges by lead lines lead px wide in leadColor; a of the way. */
function stainedFilter(a, size, lead, leadColor) {
  const K = '-1 -1 -1 -1 8 -1 -1 -1 -1', NK = '1 1 1 1 -8 1 1 1 1', poster = 'discrete" tableValues="0.08 0.4 0.72 1', s = Math.max(6, Math.round(size)), T = 2 * s;
  const lattice = svgUrl(T, T, `<path d="M0 0H${T}M0 ${s}H${T}M0 0V${T}M${s} 0V${T}M0 0L${s} ${s}M${T} 0L${s} ${s}M0 ${T}L${s} ${s}M${T} ${T}L${s} ${s}" stroke="#000" stroke-width="${Math.max(0.5, lead * 1.4).toFixed(2)}" stroke-linecap="square" fill="none"/>`);
  const leadLines = lead > 0 ? `<feImage href="${lattice}" x="0" y="0" width="${T}" height="${T}" result="lt"/><feTile in="lt" result="lg"/>
    <feTurbulence type="fractalNoise" baseFrequency="${(0.7 / s).toFixed(4)}" numOctaves="2" seed="9" result="n"/>
    <feDisplacementMap in="lg" in2="n" scale="${(s * 0.55).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="pa"/>
    <feConvolveMatrix in="pv" order="3" kernelMatrix="${K}" preserveAlpha="true" result="ce1"/>
    <feConvolveMatrix in="pv" order="3" kernelMatrix="${NK}" preserveAlpha="true" result="ce2"/>
    <feComposite in="ce1" in2="ce2" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="ce"/>
    <feColorMatrix in="ce" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.2 1.2 1.2 0 0" result="ca"/>
    <feMorphology in="ca" operator="dilate" radius="${(lead / 2).toFixed(2)}" result="cw"/>
    <feComponentTransfer in="cw" result="cm"><feFuncA type="linear" slope="2.5" intercept="-0.2"/></feComponentTransfer>
    <feMerge result="la"><feMergeNode in="pa"/><feMergeNode in="cm"/></feMerge>
    <feFlood flood-color="${leadColor}"/><feComposite in2="la" operator="in" result="lines"/>` : '';
  return sharedFilter(`stained-${a}-${s}-${lead}-${leadColor}`, {}, `<feComponentTransfer in="SourceGraphic" result="ps"><feFuncR type="${poster}"/><feFuncG type="${poster}"/><feFuncB type="${poster}"/></feComponentTransfer>
    <feColorMatrix in="ps" type="saturate" values="1.5" result="pv"/>
    <feTurbulence type="fractalNoise" baseFrequency="${(3 / s).toFixed(4)}" numOctaves="2" seed="4" result="mt"/>
    <feColorMatrix in="mt" type="matrix" values="1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1" result="mg"/>
    <feComposite in="pv" in2="mg" operator="arithmetic" k1="0.55" k2="0.85" k3="0" k4="0.02" result="glass"/>
    ${leadLines}
    <feMerge result="sg"><feMergeNode in="glass"/>${lead > 0 ? '<feMergeNode in="lines"/>' : ''}</feMerge>
    <feComposite in="sg" in2="SourceAlpha" operator="in" result="si"/>
    <feComposite in="si" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** Engraving: shaded with diagonal lines size px apart in ink (thicker where it is darker), crossed the other way in its darkest parts, on a pale print of its colours; a of the way. */
function engraveFilter(a, size, ink) {
  const s = Math.max(4, Math.round(size * 2.83)), [r, g, b] = rgb01(ink, '#1f1a14').map((v) => v.toFixed(3));
  const tile = (x1, y1, x2, y2) => svgUrl(s, s, `<linearGradient id="g" gradientUnits="userSpaceOnUse" spreadMethod="reflect" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient><rect width="${s}" height="${s}" fill="url(#g)"/>`);
  const inkOf = (th, res) => `<feComponentTransfer result="${res}t"><feFuncR type="linear" slope="14" intercept="${(-14 * th).toFixed(2)}"/></feComponentTransfer>
    <feColorMatrix in="${res}t" type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  1 0 0 0 0" result="${res}"/>`;
  return sharedFilter(`engrave-${a}-${s}-${ink}`, {}, `<feColorMatrix in="SourceGraphic" type="matrix" values="-0.2126 -0.7152 -0.0722 0 1  -0.2126 -0.7152 -0.0722 0 1  -0.2126 -0.7152 -0.0722 0 1  0 0 0 0 1" result="dk"/>
    <feImage href="${tile(0, 0, s / 4, s / 4)}" x="0" y="0" width="${s}" height="${s}" result="t1"/><feTile in="t1" result="l1"/>
    <feImage href="${tile(0, s, s / 4, (3 * s) / 4)}" x="0" y="0" width="${s}" height="${s}" result="t2"/><feTile in="t2" result="l2"/>
    <feComposite in="l1" in2="dk" operator="arithmetic" k1="0" k2="0.5" k3="0.5" k4="0"/>${inkOf(0.57, 'i1')}
    <feComposite in="l2" in2="dk" operator="arithmetic" k1="0" k2="0.5" k3="0.5" k4="0"/>${inkOf(0.78, 'i2')}
    <feComponentTransfer in="SourceGraphic" result="pale"><feFuncR type="linear" slope="0.22" intercept="0.76"/><feFuncG type="linear" slope="0.22" intercept="0.74"/><feFuncB type="linear" slope="0.22" intercept="0.68"/></feComponentTransfer>
    <feMerge result="e"><feMergeNode in="pale"/><feMergeNode in="i1"/><feMergeNode in="i2"/></feMerge>
    <feComposite in="e" in2="SourceAlpha" operator="in" result="ec"/>
    <feComposite in="ec" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** CRT screen: scanlines lines px apart, red and blue split a little, light bleeding glow (0 to 1) round it and a faint flicker, at strength s (0 to 1). */
function crtFilter(s, lines, glow, k) {
  const L = Math.max(1.5, lines), dark = Math.round(255 * (1 - 0.6 * s)), sp = (0.9 * k * (0.4 + s)).toFixed(2);
  const tile = svgUrl(8, L, `<rect width="8" height="${L}" fill="#fff"/><rect y="${(L * 0.55).toFixed(2)}" width="8" height="${(L * 0.45).toFixed(2)}" fill="rgb(${dark},${dark},${dark})"/>`, ' preserveAspectRatio="none"');
  const id = sharedFilter(`crt-${s}-${L}-${glow}-${sp}`, { x: '-15%', y: '-15%', width: '130%', height: '130%' }, `<feOffset in="SourceGraphic" dx="${-sp}" result="ra"/><feOffset in="SourceGraphic" dx="${sp}" result="ba"/>
    <feColorMatrix in="ra" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/>
    <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g"/>
    <feColorMatrix in="ba" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="bb"/>
    <feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="bb" mode="screen" result="split"/>
    <feComponentTransfer in="split" result="hot"><feFuncR type="linear" slope="${(1 + 0.25 * s).toFixed(3)}"/><feFuncG type="linear" slope="${(1 + 0.25 * s).toFixed(3)}"/><feFuncB type="linear" slope="${(1 + 0.25 * s).toFixed(3)}"/></feComponentTransfer>
    <feImage href="${tile}" x="0" y="0" width="8" height="${L}" preserveAspectRatio="none" result="t"/><feTile in="t" result="lines"/>
    <feBlend in="hot" in2="lines" mode="multiply" result="sl"/>
    <feComposite in="sl" in2="SourceAlpha" operator="in" result="pic"/>
    <feGaussianBlur in="split" stdDeviation="${(6 * k * (0.3 + glow)).toFixed(2)}" result="gb"/>
    <feComponentTransfer in="gb" result="gl"><feFuncA type="linear" slope="${(0.9 * glow).toFixed(3)}"/></feComponentTransfer>
    <feMerge result="m"><feMergeNode in="gl"/><feMergeNode in="pic"/></feMerge>
    <feComponentTransfer in="m"><feFuncR type="linear" slope="1"/><feFuncG type="linear" slope="1"/><feFuncB type="linear" slope="1"/></feComponentTransfer>`);
  const f = svgFx.shared.get(id);
  if (s > 0 && !svgFx.anims.has(f)) {
    const fs = [...f.lastElementChild.children];
    let last = -1;
    animate(f, (now) => { // (a faint, fast flicker)
      const fr = Math.floor(now / 50);
      if (fr === last) return;
      last = fr;
      const b = (1 - 0.07 * s * Math.abs(hashN(fr, 31))).toFixed(3);
      for (const x of fs) x.setAttribute('slope', b);
    });
  }
  return id;
}
/** Rainbow shimmer: bands of rainbow colour, each size (fraction of its width) wide and leaning angle degrees, run across it at speed ×, at strength s (0 to 1). */
function rainbowFilter(s, size, speed, angle) {
  const p = Math.max(0.1, size), a = (angle * Math.PI) / 180, W = 100 * (1 + 2 * p), L = 100 * p * Math.cos(a); // (one band repeats every p of its width across, whatever its slant)
  const hues = ['#ff3b3b', '#ff9a2e', '#ffe83a', '#4dff6a', '#3be3ff', '#4a6bff', '#c04bff', '#ff3b3b'];
  const img = svgUrl(W, 100, `<linearGradient id="g" gradientUnits="userSpaceOnUse" spreadMethod="repeat" x1="0" y1="50" x2="${(L * Math.cos(a)).toFixed(3)}" y2="${(50 + L * Math.sin(a)).toFixed(3)}">${hues.map((c, i) => `<stop offset="${(i / (hues.length - 1)).toFixed(3)}" stop-color="${c}"/>`).join('')}</linearGradient><rect width="${W}" height="100" fill="url(#g)"/>`, ' preserveAspectRatio="none"');
  const id = sharedFilter(`rainbow-${s}-${p}-${speed}-${angle}`, { primitiveUnits: 'objectBoundingBox' }, `<feImage href="${img}" x="${-p}" y="0" width="${1 + 2 * p}" height="1" preserveAspectRatio="none" result="rb"/>
    <feBlend in="rb" in2="SourceGraphic" mode="color" result="c"/>
    <feComposite in="c" in2="SourceAlpha" operator="in" result="ci"/>
    <feComposite in="ci" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${s}" k3="${+(1 - s).toFixed(3)}" k4="0"/>`);
  const f = svgFx.shared.get(id);
  if (speed > 0 && !svgFx.anims.has(f)) {
    const im = f.querySelector('feImage');
    animate(f, (now) => { const ph = (((now / 1000) * 0.25 * speed) / p) % 1; im.setAttribute('x', (-p * (1 - ph)).toFixed(4)); });
  }
  return id;
}
/** Blueprint: its edges drawn in ink on paper, with a faint grid grid px apart (0: none) and its light parts a shade paler; a of the way. */
function blueprintFilter(a, grid, paper, ink) {
  const K = '-1 -1 -1 -1 8 -1 -1 -1 -1', NK = '1 1 1 1 -8 1 1 1 1', G = Math.round(grid);
  const gridImg = G >= 3 ? svgUrl(G, G, `<path d="M0 0.5H${G}M0.5 0V${G}" stroke="${ink}" stroke-opacity="0.28" stroke-width="1"/>`) : '';
  return sharedFilter(`blueprint-${a}-${G}-${paper}-${ink}`, {}, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="g"/>
    <feConvolveMatrix in="g" order="3" kernelMatrix="${K}" preserveAlpha="true" result="e1"/>
    <feConvolveMatrix in="g" order="3" kernelMatrix="${NK}" preserveAlpha="true" result="e2"/>
    <feComposite in="e1" in2="e2" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="e"/>
    <feColorMatrix in="e" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  4 0 0 0 0" result="ea"/>
    <feMorphology in="ea" operator="dilate" radius="0.5" result="eb"/>
    <feFlood flood-color="${ink}"/><feComposite in2="eb" operator="in" result="lines"/>
    <feFlood flood-color="${ink}"/><feComposite in2="g" operator="in" result="ig"/>
    <feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.22 0 0 0 0" result="sa"/>
    <feFlood flood-color="${ink}"/><feComposite in2="sa" operator="in" result="shade"/>
    <feFlood flood-color="${paper}" result="p"/>
    ${gridImg ? `<feImage href="${gridImg}" x="0" y="0" width="${G}" height="${G}" result="gt"/><feTile in="gt" result="grid"/>` : ''}
    <feMerge result="bp"><feMergeNode in="p"/>${gridImg ? '<feMergeNode in="grid"/>' : ''}<feMergeNode in="shade"/><feMergeNode in="lines"/></feMerge>
    <feComposite in="bp" in2="SourceAlpha" operator="in" result="bpc"/>
    <feComposite in="bpc" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** Dither: two colours only (dark, light), shaded by an ordered pattern of dots size px; a of the way. */
function ditherFilter(a, size, dark, light) {
  const s = Math.max(1, Math.round(size)), B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const tile = svgUrl(4 * s, 4 * s, B.map((v, i) => { const g = Math.round(255 * (1 - (v + 0.5) / 16)); return `<rect x="${(i % 4) * s}" y="${Math.floor(i / 4) * s}" width="${s}" height="${s}" fill="rgb(${g},${g},${g})"/>`; }).join(''), ' shape-rendering="crispEdges"');
  const d = rgb01(dark, '#0f380f'), l = rgb01(light, '#9bbc0f'), row = (i) => `${(l[i] - d[i]).toFixed(3)} 0 0 0 ${d[i].toFixed(3)}`;
  return sharedFilter(`dither-${a}-${s}-${dark}-${light}`, {}, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="l"/>
    <feImage href="${tile}" x="0" y="0" width="${4 * s}" height="${4 * s}" result="t"/><feTile in="t" result="bay"/>
    <feComposite in="l" in2="bay" operator="arithmetic" k1="0" k2="0.5" k3="0.5" k4="0" result="d"/>
    <feComponentTransfer in="d" result="m"><feFuncR type="discrete" tableValues="0 1"/></feComponentTransfer>
    <feColorMatrix in="m" type="matrix" values="${row(0)}  ${row(1)}  ${row(2)}  0 0 0 0 1" result="c"/>
    <feComposite in="c" in2="SourceAlpha" operator="in" result="ci"/>
    <feComposite in="ci" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** Night vision: brightened by gain (0 to 1), fizzing with grain (0 to 1), in a phosphor green; a of the way. */
function nightFilter(a, gain, grain) {
  const amp = (0.85 + 0.6 * gain).toFixed(3), ex = (1.1 - 0.4 * gain).toFixed(3), fn = (c) => `<feFunc${c} type="gamma" amplitude="${amp}" exponent="${ex}" offset="0.02"/>`;
  const id = sharedFilter(`night-${a}-${gain}-${grain}`, {}, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="l"/>
    <feComponentTransfer in="l" result="b">${fn('R')}${fn('G')}${fn('B')}</feComponentTransfer>
    <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="1" seed="1" result="n"/>
    <feColorMatrix in="n" type="matrix" values="1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1" result="ng"/>
    <feComposite in="b" in2="ng" operator="arithmetic" k1="0" k2="1" k3="${(2.6 * grain).toFixed(3)}" k4="${(-1.3 * grain).toFixed(3)}" result="bn"/>
    <feColorMatrix in="bn" type="matrix" values="0.3 0 0 0 0  0 0.95 0 0 0.03  0 0 0.32 0 0  0 0 0 1 0" result="gr"/>
    <feComposite in="gr" in2="SourceAlpha" operator="in" result="gi"/>
    <feComposite in="gi" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
  const f = svgFx.shared.get(id);
  if (grain > 0 && !svgFx.anims.has(f)) {
    const turb = f.querySelector('feTurbulence');
    let last = -1;
    animate(f, (now) => { const fr = Math.floor(now / 60); if (fr !== last) { last = fr; turb.setAttribute('seed', String((fr % 50) + 1)); } });
  }
  return id;
}
/** On fire on el: flames height px high licking up off it, tongues size px wide rising at speed ×, in a colour (paler at their hearts, deeper at
 *  their edges); over (0 to 1) of them burn over it as well as behind. Its outline is smeared upwards and torn into tongues by noise that scrolls
 *  up: the noise is drawn as a picture (a tile that repeats top to bottom, drawn twice) so it can slide without a seam. */
function fireFilter(el, height, size, speed, color, over) {
  const W = el ? el.offsetWidth || 1 : 1000, H = el ? el.offsetHeight || 1 : 1000;
  return useFilter(el, 'fire', {}, '', (f, v) => {
    const padX = v.size * 1.6, padTop = v.h + v.size * 2, padBot = v.size, T = Math.ceil(v.H + padTop + padBot), IW = Math.ceil(v.W + 2 * padX);
    for (const [k, x] of Object.entries({ x: -padX / v.W, y: -padTop / v.H, width: 1 + (2 * padX) / v.W, height: 1 + (padTop + padBot) / v.H })) f.setAttribute(k, x.toFixed(4));
    const noise = svgUrl(IW, 2 * T, `<filter id="n" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency="${(1 / v.size).toFixed(4)} ${(1 / (v.size * 2.2)).toFixed(4)}" numOctaves="3" seed="3" stitchTiles="stitch"/><feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0 1"/></filter><g id="a"><rect width="${IW}" height="${T}" filter="url(#n)"/></g><use href="#a" y="${T}"/>`);
    const deep = mixColour(v.color, '#5a0000', 0.45), core = mixColour(v.color, '#fff6cf', 0.8), a = (res, s, b) => `<feComponentTransfer in="heat" result="${res}"><feFuncA type="linear" slope="${s}" intercept="${b}"/></feComponentTransfer>`;
    f.innerHTML = `<feImage href="${noise}" x="${-padX}" y="${-padTop}" width="${IW}" height="${2 * T}" preserveAspectRatio="none" result="nz"/>
      <feGaussianBlur in="SourceAlpha" stdDeviation="${(v.size * 0.2).toFixed(2)}" result="b"/>
      <feGaussianBlur in="SourceAlpha" stdDeviation="${(v.size * 0.3).toFixed(2)} ${(v.h * 0.45).toFixed(2)}" result="tall"/>
      <feOffset in="tall" dy="${(-v.h * 0.5).toFixed(2)}" result="up"/>
      <feMerge result="base"><feMergeNode in="up"/><feMergeNode in="b"/></feMerge>
      <feDisplacementMap in="base" in2="nz" scale="${(v.size * 1.6).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="fl"/>
      <feColorMatrix in="nz" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 2.4 0 -0.7" result="na"/>
      <feComposite in="fl" in2="na" operator="arithmetic" k1="2.2" k2="0.1" k3="0" k4="0" result="heat"/>
      ${a('h1', 1.5, -0.05)}<feFlood flood-color="${deep}"/><feComposite in2="h1" operator="in" result="c1"/>
      ${a('h2', 2.2, -0.9)}<feFlood flood-color="${v.color}"/><feComposite in2="h2" operator="in" result="c2"/>
      ${a('h3', 3, -2.1)}<feFlood flood-color="${core}"/><feComposite in2="h3" operator="in" result="c3"/>
      <feMerge result="fire"><feMergeNode in="c1"/><feMergeNode in="c2"/><feMergeNode in="c3"/></feMerge>
      <feMerge result="fw"><feMergeNode in="c1"/><feMergeNode in="c2"/></feMerge>
      <feMorphology in="SourceAlpha" operator="erode" radius="${(v.size * 0.3).toFixed(2)}" result="er"/>
      <feGaussianBlur in="er" stdDeviation="${(v.size * 0.25).toFixed(2)}" result="erb"/>
      <feComposite in="fw" in2="SourceAlpha" operator="in" result="fi"/>
      <feComposite in="fi" in2="erb" operator="out" result="fin"/>
      <feComponentTransfer in="fin" result="fo"><feFuncA type="linear" slope="${v.over}"/></feComponentTransfer>
      <feMerge><feMergeNode in="fire"/><feMergeNode in="SourceGraphic"/><feMergeNode in="fo"/></feMerge>`;
    f._fire = { im: f.querySelector('feImage'), top: -padTop, T, rate: v.size * 5 * v.speed };
    if (!svgFx.anims.has(f)) animate(f, (now) => { const o = f._fire; if (o.rate) o.im.setAttribute('y', (o.top - (((now / 1000) * o.rate) % o.T)).toFixed(1)); });
  }, { W: Math.round(W), H: Math.round(H), h: +Math.max(1, height).toFixed(1), size: +Math.max(3, size).toFixed(1), speed: +speed.toFixed(1), color, over: +over.toFixed(2) });
}
/** Electric: arcs reach px round it (and fainter over it), twisting at size px, jumping to a new place rate times a second, glowing in a colour
 *  with white cores. The arcs are the thin contour lines where fractal noise crosses one half, kept near its outline. */
function electricFilter(reach, size, rate, color) {
  const spike = Array.from({ length: 23 }, (_, i) => (i === 11 ? 1 : 0)).join(' ');
  const id = sharedFilter(`electric-${reach}-${size}-${rate}-${color}`, { x: '-40%', y: '-40%', width: '180%', height: '180%' },
    `<feTurbulence type="fractalNoise" baseFrequency="${(1 / size).toFixed(4)}" numOctaves="3" seed="1" result="n"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0" result="na"/>
    <feComponentTransfer in="na" result="ln"><feFuncA type="table" tableValues="${spike}"/></feComponentTransfer>
    <feMorphology in="SourceAlpha" operator="dilate" radius="${(reach * 0.5).toFixed(2)}" result="dl"/>
    <feGaussianBlur in="dl" stdDeviation="${(reach * 0.4).toFixed(2)}" result="hb"/>
    <feComponentTransfer in="hb" result="halo"><feFuncA type="linear" slope="1.8"/></feComponentTransfer>
    <feComposite in="ln" in2="halo" operator="in" result="arcs"/>
    <feComposite in="arcs" in2="SourceAlpha" operator="out" result="ao"/>
    <feComposite in="arcs" in2="SourceAlpha" operator="in" result="ai"/>
    <feComponentTransfer in="ai" result="ai2"><feFuncA type="linear" slope="0.4"/></feComponentTransfer>
    <feMerge result="arc"><feMergeNode in="ao"/><feMergeNode in="ai2"/></feMerge>
    <feFlood flood-color="${color}"/><feComposite in2="arc" operator="in" result="ca"/>
    <feGaussianBlur in="ca" stdDeviation="${(1 + reach * 0.08).toFixed(2)}" result="g1"/>
    <feGaussianBlur in="ca" stdDeviation="${(reach * 0.3).toFixed(2)}" result="g2"/>
    <feGaussianBlur in="SourceAlpha" stdDeviation="${(reach * 0.35).toFixed(2)}" result="eg"/>
    <feFlood flood-color="${color}" flood-opacity="0.45"/><feComposite in2="eg" operator="in" result="edge"/>
    <feMerge result="gl"><feMergeNode in="edge"/><feMergeNode in="g2"/><feMergeNode in="g1"/><feMergeNode in="g1"/></feMerge>
    <feComponentTransfer in="gl" result="glf"><feFuncA type="linear" slope="1"/></feComponentTransfer>
    <feFlood flood-color="#ffffff"/><feComposite in2="arc" operator="in" result="core"/>
    <feMerge><feMergeNode in="glf"/><feMergeNode in="SourceGraphic"/><feMergeNode in="ca"/><feMergeNode in="core"/></feMerge>`);
  const f = svgFx.shared.get(id);
  if (rate > 0 && !svgFx.anims.has(f)) {
    const turb = f.querySelector('feTurbulence'), fa = f.querySelector('feComponentTransfer[result="glf"] feFuncA');
    let last = -1;
    animate(f, (now) => {
      const fr = Math.floor((now / 1000) * rate);
      if (fr === last) return;
      last = fr;
      turb.setAttribute('seed', String((fr % 997) + 1));
      fa.setAttribute('slope', (0.65 + 0.35 * Math.abs(hashN(fr, 12))).toFixed(3));
    });
  }
  return id;
}
/** Metallic: its brightness mapped onto bands of reflected light and dark (bands of them: 1 is soft, more is mirror-like), tinted a metal colour,
 *  its rounded edges lit from the top left (shine 0 to 1); a of the way. k: px per px on a 1000 px stage. */
function metallicFilter(a, color, bands, shine, k) {
  const tv = [0.12];
  for (let i = 1; i <= 2 * bands; i++) tv.push(i % 2 ? +(0.88 + 0.12 * (i / (2 * bands))).toFixed(3) : +(0.28 + 0.1 * Math.abs(hashN(i, 7))).toFixed(3));
  tv.push(1);
  const fn = (c) => `<feFunc${c} type="table" tableValues="${tv.join(' ')}"/>`, e = Math.max(1, 3 * k).toFixed(2);
  return sharedFilter(`metallic-${a}-${color}-${bands}-${shine}-${k}`, {}, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="l"/>
    <feComponentTransfer in="l" result="bd">${fn('R')}${fn('G')}${fn('B')}</feComponentTransfer>
    <feComposite in="bd" in2="l" operator="arithmetic" k1="0" k2="0.75" k3="0.3" k4="0" result="mx"/>
    <feFlood flood-color="${color}" result="c"/>
    <feComposite in="mx" in2="c" operator="arithmetic" k1="1.15" k2="0.15" k3="0" k4="0" result="tn"/>
    <feComposite in="tn" in2="SourceAlpha" operator="in" result="mt"/>
    <feGaussianBlur in="SourceAlpha" stdDeviation="${e}" result="bl"/>
    <feSpecularLighting in="bl" surfaceScale="${(4 * k + 1).toFixed(2)}" specularConstant="1.1" specularExponent="22" lighting-color="#fff" result="sp"><feDistantLight azimuth="225" elevation="48"/></feSpecularLighting>
    <feComposite in="sp" in2="SourceAlpha" operator="in" result="spi"/>
    <feComposite in="mt" in2="spi" operator="arithmetic" k1="0" k2="1" k3="${shine}" k4="0" result="lit"/>
    <feComposite in="lit" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** Frozen: its brightness mapped onto shades of an ice colour (keeping a little of its own colours), cracked with thin white lines (cracks 0 to 1),
 *  white frost frost px in from its edge, a cold halo round it; a of the way. k: px per px on a 1000 px stage. */
function frozenFilter(a, cracks, frost, color, k) {
  const [r, g, b] = rgb01(color, '#9fdcff'), ch = (c) => [c * 0.18 + 0.03, c * 0.6, c, c + (1 - c) * 0.7, 1].map((x) => x.toFixed(3)).join(' ');
  const spike = Array.from({ length: 31 }, (_, i) => (i === 15 ? 1 : 0)).join(' ');
  const frostPart = frost > 0 ? `<feGaussianBlur in="SourceAlpha" stdDeviation="${(frost * 0.5).toFixed(2)}" result="fb"/>
    <feComposite in="SourceAlpha" in2="fb" operator="arithmetic" k1="0" k2="3" k3="-3" k4="0" result="rim"/>
    <feTurbulence type="fractalNoise" baseFrequency="${(0.45 / Math.max(0.6, k)).toFixed(4)}" numOctaves="2" seed="11" result="fn"/>
    <feColorMatrix in="fn" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  2.2 0 0 0 -0.75" result="fw"/>
    <feComposite in="fw" in2="rim" operator="in" result="frost"/>` : '';
  return sharedFilter(`frozen-${a}-${cracks}-${frost}-${color}-${k}`, R10, `<feColorMatrix in="SourceGraphic" type="matrix" values="${LUM_MATRIX}" result="l"/>
    <feComponentTransfer in="l" result="ice"><feFuncR type="table" tableValues="${ch(r)}"/><feFuncG type="table" tableValues="${ch(g)}"/><feFuncB type="table" tableValues="${ch(b)}"/></feComponentTransfer>
    <feComposite in="ice" in2="SourceGraphic" operator="arithmetic" k1="0" k2="0.85" k3="0.15" k4="0" result="ic"/>
    <feTurbulence type="fractalNoise" baseFrequency="${(1 / (70 * k)).toFixed(4)}" numOctaves="3" seed="21" result="cn"/>
    <feColorMatrix in="cn" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1 0 0 0 0" result="cw"/>
    <feComponentTransfer in="cw" result="cl"><feFuncA type="table" tableValues="${spike}"/></feComponentTransfer>
    <feComponentTransfer in="cl" result="cr"><feFuncA type="linear" slope="${(cracks * 0.9).toFixed(3)}"/></feComponentTransfer>
    ${frostPart}
    <feGaussianBlur in="SourceAlpha" stdDeviation="${(2.5 * k).toFixed(2)}" result="bl"/>
    <feSpecularLighting in="bl" surfaceScale="${(3 * k + 1).toFixed(2)}" specularConstant="0.9" specularExponent="30" lighting-color="#fff" result="sp"><feDistantLight azimuth="225" elevation="50"/></feSpecularLighting>
    <feComposite in="sp" in2="SourceAlpha" operator="in" result="spi"/>
    <feMerge result="fz"><feMergeNode in="ic"/><feMergeNode in="cr"/>${frost > 0 ? '<feMergeNode in="frost"/>' : ''}</feMerge>
    <feComposite in="fz" in2="spi" operator="arithmetic" k1="0" k2="1" k3="0.6" k4="0" result="fl"/>
    <feComposite in="fl" in2="SourceAlpha" operator="in" result="fi"/>
    <feGaussianBlur in="SourceAlpha" stdDeviation="${(5 * k).toFixed(2)}" result="hb"/>
    <feFlood flood-color="${mixColour(color, '#ffffff', 0.4)}" flood-opacity="${(0.55 * a).toFixed(3)}"/><feComposite in2="hb" operator="in" result="halo"/>
    <feComposite in="fi" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0" result="mixd"/>
    <feMerge><feMergeNode in="halo"/><feMergeNode in="mixd"/></feMerge>`);
}
/** Mosaic tiles: one colour per s × s tile (picked from its middle), each a shade lighter or darker (vary 0 to 1), with a sheen and grout px of
 *  grout between them in a colour. */
function mosaicFilter(s, grout, color, vary) {
  s = Math.max(3, Math.round(s));
  const dots = (src, res) => `<feComposite in="${src}" in2="dots" operator="in"/><feMorphology operator="dilate" radius="${(s / 2).toFixed(1)}" result="${res}"/>`;
  const g = Math.min(grout, s / 2);
  const tile = svgUrl(s, s, `<linearGradient id="h" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.28"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.16"/></linearGradient><rect width="${s}" height="${s}" fill="url(#h)"/>${g > 0 ? `<rect x="${g / 2}" y="${g / 2}" width="${s - g}" height="${s - g}" fill="none" stroke="${color}" stroke-width="${g}"/>` : ''}`);
  return sharedFilter(`mosaic-${s}-${grout}-${color}-${vary}`, {}, `<feFlood x="${Math.floor(s / 2)}" y="${Math.floor(s / 2)}" width="1" height="1" flood-color="#000"/>
    <feComposite width="${s}" height="${s}"/><feTile result="dots"/>
    ${dots('SourceGraphic', 'px')}
    <feTurbulence type="fractalNoise" baseFrequency="0.37" numOctaves="1" seed="8" result="n"/>
    <feColorMatrix in="n" type="matrix" values="1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1" result="ng"/>
    ${dots('ng', 'tn')}
    <feComposite in="px" in2="tn" operator="arithmetic" k1="${(2 * vary).toFixed(3)}" k2="${(1 - vary).toFixed(3)}" k3="0" k4="0" result="sh"/>
    <feImage href="${tile}" x="0" y="0" width="${s}" height="${s}" result="ti"/><feTile in="ti" result="tt"/>
    <feMerge result="m"><feMergeNode in="sh"/><feMergeNode in="tt"/></feMerge>
    <feComposite in="m" in2="px" operator="in"/>`);
}
/** X-ray: its darks turned to a glowing colour (dense parts bright), its lights faint and see-through, with a glow (0 to 1); a of the way.
 *  k: px per px on a 1000 px stage. */
function xrayFilter(a, color, glow, k) {
  const inv = '-0.2126 -0.7152 -0.0722 0 1';
  return sharedFilter(`xray-${a}-${color}-${glow}-${k}`, R10, `<feColorMatrix in="SourceGraphic" type="matrix" values="${inv}  ${inv}  ${inv}  0 0 0 1 0" result="iv"/>
    <feComponentTransfer in="iv" result="gm"><feFuncR type="gamma" exponent="1.3"/><feFuncG type="gamma" exponent="1.3"/><feFuncB type="gamma" exponent="1.3"/></feComponentTransfer>
    <feFlood flood-color="${color}" result="c"/>
    <feComposite in="gm" in2="c" operator="arithmetic" k1="1.1" k2="0.18" k3="0.04" k4="0" result="tn"/>
    <feColorMatrix in="gm" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.75 0 0 0 0.25" result="al"/>
    <feComposite in="tn" in2="al" operator="in" result="ta"/>
    <feComposite in="ta" in2="SourceAlpha" operator="in" result="x"/>
    <feGaussianBlur in="x" stdDeviation="${(4 * k).toFixed(2)}" result="g1"/>
    <feGaussianBlur in="SourceAlpha" stdDeviation="${(6 * k).toFixed(2)}" result="hb"/>
    <feFlood flood-color="${color}" flood-opacity="${(0.35 * glow).toFixed(3)}"/><feComposite in2="hb" operator="in" result="halo"/>
    <feComposite in="x" in2="g1" operator="arithmetic" k1="0" k2="1" k3="${(glow * 0.9).toFixed(3)}" k4="0" result="xg"/>
    <feMerge result="xr"><feMergeNode in="halo"/><feMergeNode in="xg"/></feMerge>
    <feComposite in="xr" in2="SourceGraphic" operator="arithmetic" k1="0" k2="${a}" k3="${+(1 - a).toFixed(3)}" k4="0"/>`);
}
/** The -webkit-box-reflect of a layer's Reflection (fx), or ''. k: px per px on a 1000 px stage; below: px of empty box under the drawn part. */
/**
 * A custom layer effect's SVG filter (its definition's primitives, checked against an allowlist in shared/custom-effects.mjs): built with
 * createElementNS and setAttribute, never markup. Attributes that use t are set again about 60 times a second. s < 1 mixes it with the original.
 */
function customFilter(el, c, env, k, s) {
  const reg = { x: -25, y: -25, width: 150, height: 150, ...(c.filter.region || {}) };
  const region = Object.fromEntries(Object.entries(reg).map(([a, v]) => [a, v + '%']));
  return useFilter(el, `c-${c.def.id}`, region, '', (f, vals) => buildCustomFilter(f, c, vals), { ...env, k: +k.toFixed(3), s: +s.toFixed(3) });
}
function buildCustomFilter(f, c, vals) {
  f.replaceChildren();
  const live = [], env = { ...vals, t: performance.now() / 1000 };
  const make = (p, parent) => {
    const n = document.createElementNS(SVGNS, p.type);
    for (const a of p.attrs) {
      if (a.fixed !== undefined) n.setAttribute(a.k, a.fixed);
      else { n.setAttribute(a.k, filterAttr(a, env)); if (a.live) live.push([n, a]); }
    }
    for (const ch of p.children) make(ch, n);
    parent.appendChild(n);
    return n;
  };
  const nodes = c.filter.prims.map((p) => make(p, f));
  if (vals.s < 1) { // (part of the way: the effect's result mixed with the original)
    const last = nodes[nodes.length - 1];
    if (!last.getAttribute('result')) last.setAttribute('result', 'cfx-out');
    const mix = document.createElementNS(SVGNS, 'feComposite');
    for (const [a, v] of Object.entries({ in: last.getAttribute('result'), in2: 'SourceGraphic', operator: 'arithmetic', k1: 0, k2: vals.s, k3: 1 - vals.s, k4: 0 })) mix.setAttribute(a, String(v));
    f.appendChild(mix);
  }
  if (live.length) animate(f, (now) => { const e = { ...f._v, t: now / 1000 }; for (const [n, a] of live) n.setAttribute(a.k, filterAttr(a, e)); });
  else svgFx.anims.delete(f);
}
export function fxReflect(fx = {}, kk = null, below = 0) {
  if (!fxProps('reflect').some((q) => fx[q] !== undefined)) return '';
  const k = kk ?? (stageEl.clientWidth || 1000) / 1000, s = (fx.reflect ?? 40) / 100, len = fx.reflectLen ?? 45;
  if (s <= 0) return '';
  return `below ${((fx.reflectGap ?? 0) * k - 2 * below).toFixed(1)}px linear-gradient(to bottom, transparent ${(100 - len).toFixed(1)}%, rgba(0, 0, 0, ${s.toFixed(3)}))`;
}
export function fxFilter(fx = {}, opacity = 100, el = null, kk = null, clock = null) { // (el: the element it is for, which some need; kk: px per px on a 1000 px stage; clock: the time a timed custom effect is at, default the stage's)
  const k = kk ?? (stageEl.clientWidth || 1000) / 1000, f = [], px = (v) => +(v * k).toFixed(2) + 'px';
  const on = (g) => fxProps(g).some((q) => fx[q] !== undefined), v = (q) => fx[q] ?? XPROPS[q].dflt;
  // distortions first (so the looks and outlines below follow the bent shape), then looks, then lighting and outlines, then the CSS ones
  if (on('jitter') && v('jitter') > 0) f.push(fxUrl(jitterFilter(+(v('jitter') * k).toFixed(1), Math.round(v('jitterRate')))));
  if (fx.boil > 0) f.push(fxUrl(boilFilter(+(fx.boil * k).toFixed(1), +((fx.boilSize ?? 30) * k).toFixed(0), Math.round(fx.boilRate ?? 8))));
  if (on('ripple') && v('ripple') > 0) f.push(fxUrl(rippleFilter(+(v('ripple') * k).toFixed(1), +Math.max(2, v('rippleSize') * k).toFixed(0), +v('rippleSpeed').toFixed(1))));
  if (on('wave') && v('wave') > 0) f.push(fxUrl(waveFilter(el, v('wave') * k, Math.max(8, v('waveLen') * k), v('waveSpeed'), v('waveAngle'))));
  if (on('glitchfx') && v('glitchfx') > 0 && v('glitchRate') > 0) f.push(fxUrl(glitchFxFilter(+(v('glitchfx') * k).toFixed(1), +(v('glitchRate') / 100).toFixed(2))));
  if (el && on('shock')) f.push(fxUrl(shockFilter(el, fx, k)));
  if (on('mblur') && v('mblur') > 0) f.push(fxUrl(mblurFilter(el, v('mblur') * k, v('mblurAngle'))));
  if (on('toon')) f.push(fxUrl(toonFilter(v('toon'))));
  if (on('pixel')) f.push(fxUrl(pixelFilter(v('pixel') * k)));
  if (on('halftone')) f.push(fxUrl(halftoneFilter(v('halftone') * k)));
  if (on('duo')) f.push(fxUrl(duoFilter(el, v('duo') / 100, colour(fx.duoDark, XPROPS.duoDark.dflt), colour(fx.duoLight, XPROPS.duoLight.dflt))));
  if (on('holo')) f.push(fxUrl(holoFilter(+(v('holo') / 100).toFixed(2), colour(fx.holoColor, XPROPS.holoColor.dflt))));
  if (on('sketch') && v('sketch') > 0) f.push(fxUrl(sketchFilter(+(v('sketch') / 100).toFixed(2), Math.round(v('sketchLine')), colour(fx.sketchInk, XPROPS.sketchInk.dflt))));
  if (on('wcolor') && v('wcolor') > 0) f.push(fxUrl(wcolorFilter(+(v('wcolor') / 100).toFixed(2), +Math.max(0.5, v('wcolorBleed') * k).toFixed(1), +(v('wcolorEdge') / 100).toFixed(2))));
  if (on('thermal') && v('thermal') > 0) f.push(fxUrl(thermalFilter(+(v('thermal') / 100).toFixed(2), +(v('thermalHeat') / 100).toFixed(2))));
  if (on('engrave') && v('engrave') > 0) f.push(fxUrl(engraveFilter(+(v('engrave') / 100).toFixed(2), Math.max(1.5, v('engraveSize') * k), colour(fx.engraveInk, XPROPS.engraveInk.dflt))));
  if (on('rainbow') && v('rainbow') > 0) f.push(fxUrl(rainbowFilter(+(v('rainbow') / 100).toFixed(2), +(v('rainbowSize') / 100).toFixed(2), +v('rainbowSpeed').toFixed(1), Math.round(v('rainbowAngle')))));
  if (on('frost') && (v('frost') > 0 || v('frostGrain') > 0 || v('frostTint') > 0)) f.push(fxUrl(frostFilter(+(v('frost') * k).toFixed(1), +(v('frostGrain') * k).toFixed(1), +(v('frostTint') / 100).toFixed(2), colour(fx.frostColor, XPROPS.frostColor.dflt))));
  if (on('rglass') && (v('rglass') > 0 || v('rglassShine') > 0)) f.push(fxUrl(rglassFilter(el, v('rglass') * k, Math.max(2, v('rglassSize') * k), v('rglassWobble') * k, v('rglassAngle'), v('rglassShine') / 100)));
  if (on('gblock') && v('gblock') >= 0) f.push(fxUrl(gblockFilter(+(v('gblock') * k).toFixed(1), Math.max(4, v('gblockSize') * k), +(v('gblockLines') / 100).toFixed(2))));
  if (on('stained') && v('stained') > 0) f.push(fxUrl(stainedFilter(+(v('stained') / 100).toFixed(2), Math.round(Math.max(6, v('stainedSize') * k)), +(v('stainedLead') * k).toFixed(1), colour(fx.stainedColor, XPROPS.stainedColor.dflt))));
  if (on('lglass')) f.push(fxUrl(lglassFilter(+(v('lglass') * k).toFixed(1), +Math.max(1, v('lglassEdge') * k).toFixed(1), +(v('lglassShine') / 100).toFixed(2), +(v('lglassClear') / 100).toFixed(2))));
  if (on('crt') && v('crt') > 0) f.push(fxUrl(crtFilter(+(v('crt') / 100).toFixed(2), +Math.max(1.5, v('crtLines') * k).toFixed(1), +(v('crtGlow') / 100).toFixed(2), +k.toFixed(2))));
  if (on('blueprint') && v('blueprint') > 0) f.push(fxUrl(blueprintFilter(+(v('blueprint') / 100).toFixed(2), v('blueprintGrid') * k, colour(fx.blueprintPaper, XPROPS.blueprintPaper.dflt), colour(fx.blueprintInk, XPROPS.blueprintInk.dflt))));
  if (on('dither') && v('dither') > 0) f.push(fxUrl(ditherFilter(+(v('dither') / 100).toFixed(2), Math.max(1, v('ditherSize') * k), colour(fx.ditherDark, XPROPS.ditherDark.dflt), colour(fx.ditherLight, XPROPS.ditherLight.dflt))));
  if (on('night') && v('night') > 0) f.push(fxUrl(nightFilter(+(v('night') / 100).toFixed(2), +(v('nightGain') / 100).toFixed(2), +(v('nightGrain') / 100).toFixed(2))));
  if (on('metallic') && v('metallic') > 0) f.push(fxUrl(metallicFilter(+(v('metallic') / 100).toFixed(2), colour(fx.metallicColor, XPROPS.metallicColor.dflt), Math.round(v('metallicBands')), +(v('metallicShine') / 100).toFixed(2), +k.toFixed(2))));
  if (on('frozen') && v('frozen') > 0) f.push(fxUrl(frozenFilter(+(v('frozen') / 100).toFixed(2), +(v('frozenCracks') / 100).toFixed(2), +(v('frozenFrost') * k).toFixed(1), colour(fx.frozenColor, XPROPS.frozenColor.dflt), +k.toFixed(2))));
  if (on('xray') && v('xray') > 0) f.push(fxUrl(xrayFilter(+(v('xray') / 100).toFixed(2), colour(fx.xrayColor, XPROPS.xrayColor.dflt), +(v('xrayGlow') / 100).toFixed(2), +k.toFixed(2))));
  if (on('mosaic')) f.push(fxUrl(mosaicFilter(v('mosaic') * k, +(v('mosaicGrout') * k).toFixed(1), colour(fx.mosaicColor, XPROPS.mosaicColor.dflt), +(v('mosaicVary') / 100).toFixed(2))));
  if (on('chalk') && v('chalk') > 0) f.push(fxUrl(chalkFilter(el, v('chalk') / 100, Math.max(0.4, v('chalkGrain') * k), v('chalkAngle'))));
  if (on('overlay') && v('overlay') > 0) f.push(fxUrl(overlayFilter(+(v('overlay') / 100).toFixed(2), colour(fx.overlayColor, XPROPS.overlayColor.dflt), colour(fx.overlayColor2, XPROPS.overlayColor2.dflt), Math.round(v('overlayAngle')), +(v('overlayShade') / 100).toFixed(2))));
  if (on('rgb') && v('rgb') > 0) f.push(fxUrl(rgbFilter(v('rgb') * k, v('rgbAngle'))));
  if (on('silhouette')) f.push(fxUrl(silFilter(el, v('silhouette') / 100, colour(fx.silColor, XPROPS.silColor.dflt))));
  if (on('texture') && v('texture') > 0) f.push(fxUrl(textureFilter(v('texture') / 100, v('textureSize') * k)));
  if (on('bevel') && v('bevel') > 0) f.push(fxUrl(bevelFilter(el, v('bevel') * k, v('bevelAngle'))));
  if (on('shine') && v('shine') > 0) f.push(fxUrl(shineFilter(+(v('shine') / 100).toFixed(2), Math.round(v('shineWidth')), +v('shineEvery').toFixed(1), Math.round(v('shineAngle')), colour(fx.shineColor, XPROPS.shineColor.dflt))));
  if (on('neon')) f.push(fxUrl(neonFilter(+Math.max(0.3, v('neon') * k).toFixed(1), +(v('neonGlow') * k).toFixed(1), colour(fx.neonColor, XPROPS.neonColor.dflt), +(v('neonFill') / 100).toFixed(2), +(v('neonFlicker') / 100).toFixed(2))));
  if (on('electric') && v('electric') > 0) f.push(fxUrl(electricFilter(+(v('electric') * k).toFixed(1), +Math.max(3, v('electricSize') * k).toFixed(1), Math.round(v('electricRate')), colour(fx.electricColor, XPROPS.electricColor.dflt))));
  if (on('fire') && v('fire') > 0) f.push(fxUrl(fireFilter(el, v('fire') * k, Math.max(3, v('fireSize') * k), v('fireSpeed'), colour(fx.fireColor, XPROPS.fireColor.dflt), v('fireOver') / 100)));
  if (on('rim') && v('rim') > 0) f.push(fxUrl(rimFilter(el, v('rim') * k, v('rimAngle'), colour(fx.rimColor, XPROPS.rimColor.dflt))));
  if (on('sticker')) { const r = +(v('sticker') * k).toFixed(1); if (r > 0) f.push(fxUrl(stickerFilter(colour(fx.stickerColor, '#ffffff'), r))); }
  if (el && on('spot')) f.push(fxUrl(spotFilter(el, fx)));
  if (on('long') && v('long') > 0 && v('longAlpha') > 0) f.push(fxUrl(longFilter(el, v('long') * k, v('longAngle'), colour(fx.longColor, XPROPS.longColor.dflt), v('longAlpha') / 100)));
  if (on('echo') && v('echoGap') > 0) f.push(fxUrl(echoFilter(el, v('echo'), v('echoGap') * k, v('echoAngle'), v('echoFade') / 100)));
  for (const c of CUSTOM.values()) { // custom layer effects (shared/custom-effects.mjs): their own filter, then the built-in effects they drive
    if (c.def.kind !== 'layer' || !on(c.def.id)) continue;
    const tm = timedAt(c, fx, clock ?? stageT()); // (a timed one is off before its start and after it is over)
    if (!tm) continue;
    const env = { ...paramsFrom(c, fx), ...tm }, s = strengthOf(c, fx);
    if (s <= 0) continue;
    if (c.filter) f.push(fxUrl(customFilter(el, c, env, k, s)));
    if (c.fx) { const inner = fxFilter(customFxValues(c, env), 100, null, k); if (inner) f.push(inner); }
  }
  const rgba = (c, a) => { const [r, g, b] = hex2(colour(c, '#000000')); return `rgba(${r}, ${g}, ${b}, ${+(a / 100).toFixed(3)})`; };
  if (fx.blur > 0) f.push(`blur(${px(fx.blur)})`);
  for (const n of ['brightness', 'contrast']) if (fx[n] !== undefined) f.push(`${n}(${fx[n]}%)`);
  if (fx.saturate !== undefined) f.push(`saturate(${fx.saturate}%)`);
  if (fx.hue !== undefined) f.push(`hue-rotate(${fx.hue}deg)`);
  for (const n of ['grayscale', 'sepia', 'invert']) if (fx[n] !== undefined) f.push(`${n}(${fx[n]}%)`);
  if (fx.shadowColor !== undefined || fx.shadowBlur !== undefined) f.push(`drop-shadow(${px(fx.shadowX ?? 8)} ${px(fx.shadowY ?? 10)} ${px(fx.shadowBlur ?? 12)} ${rgba(fx.shadowColor, fx.shadowAlpha ?? 55)})`);
  if ((fx.glow ?? 0) > 0 || fx.glowColor !== undefined) { const g = fx.glow ?? 18; f.push(`drop-shadow(0 0 ${px(g / 2)} ${rgba(fx.glowColor || '#ffd76a', 100)})`, `drop-shadow(0 0 ${px(g)} ${rgba(fx.glowColor || '#ffd76a', 80)})`); }
  if (opacity < 100) f.push(`opacity(${opacity / 100})`);
  return f.join(' ');
}
/** The time the art on the stage is drawn at: the playhead, or the clock of the scene that plays (once it is over, its last moment: the stage
 *  holds there until the next scene). Opacity is a filter, so it composes with the fades of [show] / [hide]. */
export const stageT = () => {
  if (!running) return tl.t;
  if (sceneTok.sc !== artShown || !sceneTok.now) return 0;
  const t = sceneTok.end ?? sceneTok.now(), len = +sceneTok.sc.duration || 0;
  return len > 0 ? Math.min(t, len) : t;
};
export function placeArt(el, p, t = stageT(), v = artAt(p, t)) {
  el._v = v; // (where it is drawn: the next scene glides from here)
  if (is3dKind(p)) { render3dSoon(); return; } // (3D objects, the camera and lights: editor/world3d.mjs draws them)
  if (p.is3d) render3dSoon(); // (a card: laid out as in 2D, then put in 3D space round it)
  const tr = v.tr || {}, A = anchorOf(p); // (its anchor point is put at x, y, and it turns and scales about it)
  Object.assign(el.style, {
    left: v.x * 100 + '%', top: v.y * 100 + '%', width: v.w * boxOf(p) * 100 + '%',
    transformOrigin: A.x === 0.5 && A.y === 0.5 ? '' : `${A.x * 100}% ${A.y * 100}%`,
    transform: `translate(${-A.x * 100}%, ${-A.y * 100}%)${tr.dx || tr.dy ? ` translate(${((tr.dx || 0) * stageEl.clientWidth).toFixed(2)}px, ${((tr.dy || 0) * stageEl.clientHeight).toFixed(2)}px)` : ''}${tr.sink ? ` translate(0, ${(tr.sink * el.offsetHeight).toFixed(2)}px)` : ''} rotate(${(v.rot + (tr.rot || 0)).toFixed(2)}deg)${tr.scale !== undefined ? ` scale(${tr.scale.toFixed(4)})` : ''}${(tr.sx ?? 1) !== 1 || (tr.sy ?? 1) !== 1 ? ` scale(${(tr.sx ?? 1).toFixed(4)}, ${(tr.sy ?? 1).toFixed(4)})` : ''}${(v.sx ?? 1) !== 1 || (v.sy ?? 1) !== 1 ? ` scale(${v.sx.toFixed(4)}, ${v.sy.toFixed(4)})` : ''}${p.flip ? ' scaleX(-1)' : ''}`,
    filter: [fxFilter(v.fx, v.opacity * (tr.op ?? 1), el), transFilter(tr, el)].filter(Boolean).join(' '),
    clipPath: transClip(tr, undefined, el.offsetWidth, el.offsetHeight),
    mixBlendMode: p.blend || '',
    webkitBoxReflect: fxReflect(v.fx),
  });
  if (madeKind(p)) drawMade(el, { ...p, ...(v.look || {}), _w: v.w });
  masksSoon();
}
/** Put a scene's art on the stage (and stack the puppets as it says). fade: ms for art coming and going. */
export function showArt(sc, { fade = 0, live = false, jump = false } = {}) { // jump: straight to the new scene, no glides or fades (a scene transition covers the change)
  setArtShown(sc);
  applyStageFx(sc);
  syncOver(sc);
  applyOff(sc);
  if (live) { artLive.clear(); for (const p of sc?.art || []) artLive.set(p.id, !p.hidden && !(spanIn(p) > 0)); } // a scene starts: as it's set (art that comes in later waits)
  const keep = new Set();
  sceneLayers(sc).forEach((L, i) => {
    const z = String(i + 1);
    if (L.kind === 'puppet') { const a = actors.get(L.cast.id); if (a) a.wrap.style.zIndex = z; return; }
    const p = L.art, made = madeKind(p), k3 = is3dKind(p), f = made || (k3 && p.type !== 'model') ? null : artFile(p.file);
    keep.add(p.id);
    let el = artEls.get(p.id);
    const fresh = !el;
    if (el && (made || f || k3) && el.dataset.kind !== (made || (k3 ? p.type : f.kind))) { el.remove(); artEls.delete(p.id); el = null; } // (it was made before the list came, as a picture)
    if (!el && k3) { // a 3D object's stand-in (world3d.mjs draws it on a canvas), or the camera's or a light's badge
      el = Object.assign(document.createElement('div'), { className: 'stage-art ' + (isRig3d(p) ? 'rig3d' : 'obj3d') });
      el.dataset.id = p.id; el.dataset.kind = p.type;
      if (isRig3d(p)) { el.dataset.rig = p.type === 'camera' ? 'camera' : p.light || 'spot'; el.title = p.type === 'camera' ? 'Camera: select it to set where it is and what it looks at' : 'Light: select it to set where it is, where it shines and how bright'; }
      actorsEl.appendChild(el);
      artEls.set(p.id, el);
    }
    if (!el && made) {
      el = Object.assign(document.createElement('div'), { className: 'stage-art stage-made' });
      el.dataset.id = p.id; el.dataset.kind = made;
      actorsEl.appendChild(el);
      artEls.set(p.id, el);
      if (fade) { el.style.opacity = '0'; requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = `opacity ${fade}ms ease`; el.style.opacity = ''; })); }
    }
    if (!el) {
      const video = f?.kind === 'video';
      el = Object.assign(document.createElement(video ? 'video' : 'img'), { className: 'stage-art', draggable: false });
      if (video) { Object.assign(el, { muted: true, loop: true, playsInline: true, preload: 'auto' }); el.setAttribute('muted', ''); } else el.alt = '';
      el.dataset.id = p.id; el.dataset.kind = f?.kind || 'image';
      el.addEventListener(video ? 'loadedmetadata' : 'load', () => { if (artSel === el.dataset.id) drawArtSel(); });
      actorsEl.appendChild(el);
      artEls.set(p.id, el);
      if (fade) { el.style.opacity = '0'; requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = `opacity ${fade}ms ease`; el.style.opacity = ''; })); }
    }
    if (f && !k3 && el.dataset.src !== f.url) { el.src = assetSrc(f.url); el.dataset.src = f.url; }
    el.hidden = !f && !made && !(k3 && (p.type !== 'model' || artFile(p.file))); // its file was deleted
    el.style.zIndex = z;
    if (live && !fresh) { el.style.transition = ''; el._prev = el._v; } // (a piece that animated in the scene before had its glide switched off; it glides on from where it was)
    if (jump) { el.style.transition = 'none'; el._prev = null; }
    artLook(el, p);
    placeArt(el, p, live ? 0 : stageT());
  });
  for (const [id, el] of artEls) {
    if (keep.has(id)) continue;
    artEls.delete(id);
    if (!fade) { el.pause?.(); el.remove(); continue; }
    el.style.transition = `opacity ${fade}ms ease`; el.style.opacity = '0';
    setTimeout(() => { el.pause?.(); el.remove(); }, fade + 50);
  }
  if (jump) for (const n of actorsEl.querySelectorAll('.stage-art')) if (!keep.has(n.dataset.id)) n.remove(); // (still fading out from before)
  if (artSel && !keep.has(artSel)) setArtSel(null);
  masksSoon();
  render3d(sc, live ? 0 : stageT()); // (3D: the camera, lights and objects, cards, and the stacking of runs of 3D layers)
  drawArtSel();
  applyPresence(sc); // who is in the scene (editor only)
}
/** Shown, hidden ([hide …] or out, while playing) or a see-through ghost (starts hidden, or outside its in / out at the playhead, in the editor). */
export function artLook(el, p) {
  const live = artLive.get(p.id), gone = live === undefined && !(tl.t >= spanIn(p) - 1e-6 && (!(p.out > 0) || tl.t < p.out));
  el.classList.toggle('off', live === false);
  el.classList.toggle('layer-off', !!p.off);
  el.classList.toggle('ghost', live === undefined && (!!p.hidden || gone));
  el.title = live !== undefined ? '' : p.hidden ? `${artName(p)}: starts hidden; [show ${artName(p)}] brings it in` : gone ? `${artName(p)}: not in the scene at this time` : '';
  if (el.tagName === 'VIDEO') videoPlays(el, live !== undefined ? live : !(p.hidden || gone));
}
/** A video plays while it is shown, and stops (once it has faded out) when it is hidden. */
function videoPlays(v, on) {
  clearTimeout(v._stop);
  if (on) v.play().catch(() => {});
  else if (!v.paused) v._stop = setTimeout(() => v.pause(), 500);
}
/** [show name] / [hide name]: fade every piece of that art in the scene on stage in or out. */
export function setArtVisible(name, on) {
  const want = String(name || '').toLowerCase();
  const hits = (artShown?.art || []).filter((p) => artName(p).toLowerCase() === want);
  if (!hits.length) { console.warn(`[${on ? 'show' : 'hide'}] no art called "${name}" in this scene`); return; }
  for (const p of hits) setArtLive(p, on);
}
export function setArtLive(p, on) {
  artLive.set(p.id, on);
  const el = artEls.get(p.id);
  if (!el) return;
  if (p.trans?.[on ? 'in' : 'out']) el.style.transition = 'none'; // (its transition brings it in or takes it away, not the CSS fade)
  artLook(el, p);
}
export const selectedArt = () => artShown?.art?.find((p) => p.id === artSel) || null;
/** The selected puppet on the stage: { a: its actor, lane } (not while a show runs, or if it is off stage). */
export function selectedPuppet() {
  const L = tl.sel && scene && !running ? layerOf(scene, tl.sel) : null;
  if (L?.kind !== 'puppet') return null;
  const a = actors.get(L.cast.id), lane = laneOf(scene, L.cast.id);
  return a && lane && !a.hidden ? { a, lane, cast: L.cast } : null;
}
/** Outline the selected piece of art or puppet, with its handles: resize at the bottom right, and turn above the top. They follow the properties at the
 *  playhead. The handles are kept inside the stage, so a piece that fills it (or spills over) can still be grabbed. */
export function drawArtSel() {
  if (pen) drawPen();
  drawMultiSel();
  masksSoon(); // (a mask can be picked on the stage only while it is selected)
  const SW = stageEl.clientWidth, SH = stageEl.clientHeight, p = selectedArt(), s = p ? null : selectedPuppet();
  const b = p ? layerBox({ kind: 'art', art: p, item: p }) : s ? layerBox({ kind: 'puppet', cast: s.cast, item: s.lane }) : null;
  const lock = isLocked(tl.sel && scene ? layerOf(scene, tl.sel) : null);
  const shape = !!b && !lock && p?.type === 'shape' && !is3dLayer({ kind: 'art', art: p, item: p }); // (a shape: its width and height apart, on the handles on its edges; a rectangle's corners)
  artSelEl.hidden = !b; artSizeEl.hidden = artRotEl.hidden = artAnchorEl.hidden = !b || lock; artWrapEl.hidden = !b || lock || p?.type !== 'text'; artSelEl.classList.toggle('locked', lock); // (locked: the outline only, greyed, no handles)
  for (const h of artEdgeEls) h.hidden = !shape;
  artCornerEl.hidden = !shape || !roundable(p);
  for (const h of artCornerEls) h.hidden = artCornerEl.hidden;
  if (!b) return;
  Object.assign(artSelEl.style, { left: b.cx + 'px', top: b.cy + 'px', width: b.w + 'px', height: b.h + 'px', transform: `translate(-50%, -50%) rotate(${b.rot}deg)` });
  const th = (b.rot * Math.PI) / 180, sin = Math.sin(th), cos = Math.cos(th), M = 12;
  const at = (el, dx, dy) => { el.style.left = Math.min(SW - M, Math.max(M, b.cx + dx * cos - dy * sin)) + 'px'; el.style.top = Math.min(SH - M, Math.max(M, b.cy + dx * sin + dy * cos)) + 'px'; };
  at(artSizeEl, b.w / 2, b.h / 2);
  at(artRotEl, 0, -b.h / 2 - 30);
  at(artWrapEl, b.w / 2, 0);
  if (shape) {
    for (const h of artEdgeEls) { const e = h.dataset.edge; at(h, e === 'e' ? b.w / 2 : e === 'w' ? -b.w / 2 : 0, e === 's' ? b.h / 2 : e === 'n' ? -b.h / 2 : 0); }
    if (roundable(p)) { // the corner widgets: inside a corner, at the middle of its curve (a little way in while it is square)
      const half = Math.min(b.w, b.h) / 2, R = (cornerAt(p) / 100) * b.w, fs = cornerFs(p);
      const place = (el, i, r) => { const d = Math.min(half, Math.max(Math.min(half, r), 14)), [ix, iy] = CORNER_IN[i]; at(el, ix * (d - b.w / 2), iy * (d - b.h / 2)); };
      place(artCornerEl, 0, R); // (Select: one, top left, for all four)
      artCornerEls.forEach((el, i) => place(el, i, R * fs[cornerIndex(i, b.sx, b.sy)])); // (Direct selection: one each)
    }
  }
  at(artAnchorEl, (b.px - b.cx) * cos + (b.py - b.cy) * sin, -(b.px - b.cx) * sin + (b.py - b.cy) * cos); // (the anchor point, where it turns and scales about)
}
/** Which way is into the shape from each corner as drawn (top left, top right, bottom right, bottom left): -1 is left / up. */
export const CORNER_IN = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
/** The corner of the drawing (its cornerF index) that is drawn at corner i, when it is flipped (sx, sy < 0). */
export const cornerIndex = (i, sx = 1, sy = 1) => { let j = i; if (sx < 0) j = [1, 0, 3, 2][j]; if (sy < 0) j = [3, 2, 1, 0][j]; return j; };
/** A rectangle's corner radius at the playhead (hundredths of its width). */
export const cornerAt = (p) => cornerOf({ ...p, corner: artAt(p, playT()).look?.corner ?? p.corner });
/**
 * Where a layer is drawn on the stage (px) at the playhead, or null when it isn't: { cx, cy (the middle of what is drawn), w, h (its size as drawn),
 * rot, px, py (its anchor point), W0, H0 (its box, upright and before Scale X / Y apart or flips), sx, sy (those, signed), ax, ay (its anchor) }.
 */
export function layerBox(L) {
  const SW = stageEl.clientWidth, SH = stageEl.clientHeight;
  if (is3dLayer(L)) return L.kind === 'art' && L.art.off ? null : box3d(L); // (as the camera sees it: an outline round it, upright)
  let o;
  if (L.kind === 'art') {
    const p = L.art, el = artEls.get(p.id);
    if (!el || el.hidden || p.off) return null;
    const v = artAt(p, playT()), A = anchorOf(p);
    o = { px: v.x * SW, py: v.y * SH, W0: v.w * boxOf(p) * SW, H0: el.offsetHeight, rot: v.rot, sx: (v.sx ?? 1) * (p.flip ? -1 : 1), sy: v.sy ?? 1, ax: A.x, ay: A.y };
  } else {
    const a = actors.get(L.cast.id);
    if (!a || a.hidden) return null;
    const bx = a.box(), d = a.drive;
    o = { px: bx.px, py: bx.py, W0: bx.w, H0: bx.h, rot: d.rot || 0, sx: d.sx ?? 1, sy: d.sy ?? 1, ax: bx.ax, ay: bx.ay };
  }
  const th = (o.rot * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th), dx = (0.5 - o.ax) * o.W0 * o.sx, dy = (0.5 - o.ay) * o.H0 * o.sy;
  return { ...o, cx: o.px + dx * c - dy * s, cy: o.py + dx * s + dy * c, w: o.W0 * Math.abs(o.sx), h: o.H0 * Math.abs(o.sy) };
}
/** A point of a layer's box (u, v: fractions of it) on the stage (px), as it is drawn now (b: its layerBox). */
export function boxPoint(b, u, v) {
  const th = (b.rot * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th), dx = (u - 0.5) * b.W0 * b.sx, dy = (v - 0.5) * b.H0 * b.sy;
  return { x: b.cx + dx * c - dy * s, y: b.cy + dx * s + dy * c };
}
/**
 * Move a layer's anchor point to { x, y } (fractions of its box) and leave it where it is on the stage: its position moves to where the new anchor is
 * (keyframed, every position key moves the same way, as worked out at the playhead).
 */
export function setAnchor(L, a) {
  if (!canEdit(L) || !scene) return;
  const it = L.item, b = layerBox(L), old = valueAt(L, 'pos', tl.t);
  it.anchor = { x: a.x, y: a.y }; cleanAnchor(it);
  const A = anchorOf(it);
  if (!b) { propChanged(L); return; }
  const q = boxPoint(b, A.x, A.y), to = { x: q.x / stageEl.clientWidth, y: q.y / stageEl.clientHeight };
  if (isAnimated(it, 'pos')) {
    const dx = to.x - old.x, dy = to.y - old.y;
    for (const k of keysOf(it, 'pos')) { k.x = roundTo(clampR(k.x + dx, LIMITS.x), 4); k.y = roundTo(clampR(k.y + dy, LIMITS.y), 4); }
    propChanged(L, { keys: true });
  } else setProp(L, 'pos', to);
}
export function selectArt(id) { // on the stage: the explorer follows
  setArtSel(id);
  drawArtSel();
  if (id) selectLayer('a:' + id);
  else if (tl.sel?.startsWith('a:') || tl.multi.size) selectLayer(null);
}
/**
 * Put a piece of art in the scene. at: { x, y } where it was dropped on the stage, { pos, t } where on the timeline (the layer, and
 * the time it comes in), or backdrop: true to make it fill the stage, at the back. A photo or a video that is about the shape of the stage
 * and is not dropped anywhere in particular (a click, or empty space in the timeline) does that by itself: it is a backdrop.
 */
export async function addArt(file, at = {}) {
  if (!scene) return;
  if (String(file).startsWith('3d:')) { // a built-in 3D layer from the Assets panel's 3D list: 3d:prim:<shape>, 3d:text3d, 3d:camera, 3d:light:<kind>
    const [, type, sub] = String(file).split(':');
    return add3d(type, { shape: type === 'prim' ? sub : undefined, light: type === 'light' ? sub : undefined, x: at.x, y: at.y, t: at.t, pos: at.pos });
  }
  const f = artFile(file), sc = scene;
  if (!f) return;
  if (f.kind === 'model') return add3d('model', { file, x: at.x, y: at.y, t: at.t, pos: at.pos }); // (a 3D model: an object in the camera's space)
  const size = await artSize(f);
  if (scene !== sc) return; // (the scene was changed while it loaded)
  const w = defaultArtW(size);
  const photo = /^\.(jpe?g)$|^\.(mp4|webm|mov)$/i.test(file.match(/\.\w+$/)?.[0] || '');
  const backdrop = at.backdrop || (photo && size && !at.pos && at.x === undefined && Math.abs(size.w / size.h / (16 / 9) - 1) < 0.06);
  const p = { id: uid(), file, x: at.x ?? 0.5, y: at.y ?? 0.5, w, rot: 0, flip: false };
  if (backdrop) Object.assign(p, { x: 0.5, y: 0.5, w: coverWidth(size, stageOf(comp).aspect) });
  if (at.t > 0.04) p.in = r1(at.t);
  scene.art = [...(scene.art || []), p];
  const back = sceneLayers(scene).find((L) => L.key !== 'a:' + p.id); // the one at the very back now
  placeLayer(scene, 'a:' + p.id, backdrop ? back && { key: back.key, before: false } : at.pos); // in front, unless it was dropped between layers (or is a backdrop)
  save();
  showArt(scene, { fade: 200 });
  renderTimeline();
  selectArt(p.id);
}
export function removeArt(id, sc = artShown) {
  if (!sc?.art || sc.art.find((p) => p.id === id)?.locked) return;
  sc.art = sc.art.filter((p) => p.id !== id);
  sc.layers = (sc.layers || []).filter((k) => k !== 'a:' + id);
  if (artSel === id) { setArtSel(null); if (tl.sel === 'a:' + id) tl.sel = null; }
  save();
  if (sc === artShown) { showArt(sc); renderTimeline(); renderDetail(); }
}
/** dir +1: one layer nearer the front; -1: one further back; 'front' / 'back': all the way. */
export function moveLayer(key, dir) {
  if (!scene || !canEdit(layerOf(scene, key))) return;
  const order = sceneLayers(scene).map((L) => L.key);
  const i = order.indexOf(key);
  if (i < 0) return;
  order.splice(i, 1);
  const j = dir === 'front' ? order.length : dir === 'back' ? 0 : Math.max(0, Math.min(order.length, i + dir));
  order.splice(j, 0, key);
  scene.layers = order;
  save();
  showArt(scene);
  renderTimeline();
}


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupSvgFilters() {
  // the anchor point on the stage: drag it to move it (the layer stays put); it snaps to the corners, the middles of the edges and the middle (Alt: no snap)
  artAnchorEl.addEventListener('pointerdown', (e) => {
    const p = selectedArt(), s = p ? null : selectedPuppet(), L = p ? layerOf(scene, 'a:' + p.id) : s && layerOf(scene, tl.sel);
    if (!canEdit(L)) return;
    e.preventDefault(); e.stopPropagation();
    const b = layerBox(L);
    if (!b) return;
    const r = stageEl.getBoundingClientRect(), k = r.width / (stageEl.clientWidth || 1), target = e.target;
    try { target.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
    const th = (b.rot * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
    const move = (ev) => {
      const ex = (ev.clientX - r.left) / k - b.cx, ey = (ev.clientY - r.top) / k - b.cy;
      let u = (ex * c + ey * sn) / (b.W0 * b.sx || 1) + 0.5, v = (-ex * sn + ey * c) / (b.H0 * b.sy || 1) + 0.5;
      if (!ev.altKey) { // (within 8 px on screen of a corner, an edge's middle or the middle)
        const snap = (w, size) => { const g = Math.round(w * 2) / 2; return g >= 0 && g <= 1 && Math.abs(w - g) * size * k < 8 ? g : w; };
        u = snap(u, b.W0 * Math.abs(b.sx)); v = snap(v, b.H0 * Math.abs(b.sy));
      }
      setAnchor(L, { x: u, y: v }); // (b holds: the layer doesn't move, only its anchor point does)
    };
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); syncProps(); };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
  });
}
