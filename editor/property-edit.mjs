// Editing a property: a static value, or (once it has keyframes) a keyframe at the playhead.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { sceneBefore } from './scene-order.mjs';
import { XPROPS } from '../shared/catalog.mjs';
import { STAGE_MOVES } from './composition.mjs';
import { kindProfiles } from './model-actions.mjs';
import { $ } from './util.mjs';
import { PROP_LABEL, anchorOf, cleanVal, isAnimated, keysOf, propsFor, roundTo, scaleSplit, transformProps } from './animation.mjs';
import { openNested } from './nested.mjs';
import { boxOf, cornerFs, cornerOf, madeKind, polyStar, polyStarAspect, roundable } from './draw.mjs';
import { artShown, comp, scene } from './state.mjs';
import { ui } from './lightbox.mjs';
import { save } from './shows.mjs';
import { actors, actorsEl, homeOf, laneOver, stageEl } from './stage.mjs';
import { running } from './playback.mjs';
import { canEdit, laneOf, layerMenu, layerOf, menuAtPointer, renderTimeline, runLen, setPlayhead, tl } from './timeline.mjs';
import { syncProps } from './timeline-grid.mjs';
import { multiLayers, pickLayer, renderDetail, selectLayer, stageMarquee } from './timeline-select.mjs';
import { alignTo, setAlignKey } from './align.mjs';
import { artAt, artCornerEl, artCornerEls, artEdgeEls, artEls, artFile, artRotEl, artSizeEl, artWrapEl, defaultArtW } from './art.mjs';
import { CORNER_IN, cornerIndex, drawArtSel, layerBox, placeArt, selectedArt, selectedPuppet } from './svg-filters.mjs';
import {
  puppetProps, staticVal, valueAt, valuesAt,
} from '../app.js';
import { editPoints, renderArtProps } from './svg-import.mjs';
import { directEdit, directOn, rememberPenStyle } from './pen.mjs';
import { pick3d, render3dSoon, zOf } from './world3d.mjs';
import { is3dLayer } from './space3d.mjs';

// ---- editing a property: a static value, or (once it has keyframes) a keyframe at the playhead ----
export const KEY_EPS = 0.04; // a key this close to the playhead is the one there
export const keyAt = (item, prop, t) => keysOf(item, prop).find((k) => Math.abs(k.t - t) < KEY_EPS);
let artSaveT = 0;
export const saveSoon = () => { clearTimeout(artSaveT); artSaveT = setTimeout(save, 250); };
/** Set (or add) the key at t. Returns it. */
export function putKey(L, prop, t, val) {
  const arr = ((L.item.anim ||= {})[prop] ||= []);
  t = roundTo(Math.max(0, t), 3);
  let k = arr.find((q) => Math.abs(q.t - t) < KEY_EPS);
  const v = prop === 'pos' ? { x: val.x, y: val.y } : { v: val };
  if (k) Object.assign(k, v); else { k = { t, ...v, ease: 'inout' }; arr.push(k); arr.sort((a, b) => a.t - b.t); }
  return k;
}
/** The layer's own field for a property, when it has no keys. */
function setStatic(L, prop, v) {
  const it = L.item, d = XPROPS[prop];
  if (d) { if (d.fx) (it.fx ||= {})[prop] = v; else if (d.item !== undefined) { if (it.items?.[d.item]) it.items[d.item][d.field] = v; } else it[d.field] = v; return; }
  if (L.kind === 'art') {
    if (prop === 'pos') { it.x = v.x; it.y = v.y; } else if (prop === 'scale') it.w = v; else if (prop === 'rot') it.rot = v;
    else if (v >= 100) delete it.opacity; else it.opacity = v;
    return;
  }
  if (prop === 'pos') { it.x = v.x; it.y = v.y; delete it.spot; }
  else if (prop === 'scale') { if (Math.abs(v - (L.cast.home?.scale ?? 1)) < 0.005) delete it.scale; else it.scale = v; }
  else if (prop === 'rot') { if (v) it.rot = v; else delete it.rot; }
  else if (v >= 100) delete it.opacity; else it.opacity = v;
  const a = actors.get(L.cast.id);
  if (a) { a.over = laneOver(it); a.overOn = !!a.over; }
}
/** Put the layer on the stage as its properties say at the playhead. */
export function showLayerNow(L) {
  if (L.kind === 'art') { const el = artEls.get(L.art.id); if (el) placeArt(el, L.art, tl.t); return; }
  const a = actors.get(L.cast.id);
  if (!a) return;
  const h = homeOf(a);
  if (a.hidden) a.goHome(); else a.moveTo(h.spot, 'instant', { scale: h.scale }); // (its place in this scene, then what the keys make of it)
  a.setProps(puppetProps(L, tl.t));
  if (L.item.is3d) render3dSoon();
}
/** The properties changed (a value, or keys): draw it, keep every readout in step, save soon. keys: the keyframes changed too, so the timeline is drawn again. */
export function propChanged(L, { keys = false } = {}) {
  if (L.kind === 'art' && L.art.type === 'path') rememberPenStyle(L.art); // (the pen draws the next line like this one)
  showLayerNow(L);
  drawArtSel();
  syncProps();
  if (keys) renderTimeline();
  saveSoon();
}
/** Change a property of a layer: animated, it sets (or adds) the keyframe at the playhead; not animated, it is the layer's own value. */
export function setProp(L, prop, val) {
  if (!canEdit(L) || !scene) return;
  val = cleanVal(L, prop, val);
  let made = false;
  if ((prop === 'points' || prop === 'sides' || prop === 'callPoint') && Number.isFinite(+val)) val = Math.round(+val); // (whole points and sides, and data points)
  if (isAnimated(L.item, prop)) { made = !keyAt(L.item, prop, tl.t); putKey(L, prop, tl.t, val); }
  else {
    const p = L.item, was = (prop === 'points' || prop === 'sides') && polyStar(p) && p.shape === (prop === 'points' ? 'star' : 'polygon') ? valueAt(L, prop, tl.t) : null;
    setStatic(L, prop, val);
    if (was != null && p.aspect > 0 && !isAnimated(p, 'aspect')) p.aspect = +(p.aspect * polyStarAspect(p.shape, val) / polyStarAspect(p.shape, was)).toFixed(4); // (more points: still regular, or as stretched as it was)
  }
  propChanged(L, { keys: made });
}
/** The same layer in the scene that plays before this one, if it is there (a puppet that was on stage in the last scene). */
export function prevSceneLayer(L) {
  const prev = sceneBefore(comp.scenes, scene);
  return prev && L ? layerOf(prev, L.key) : null;
}
/** The spot the last stage move in a puppet layer's clips sent it to by time `end` ([teleport right], [walk left], [appear center]...), or null. */
const MOVE_TO = new Set(['appear', 'reappear', 'beamin']);
export function lastStageMove(P, end) {
  const out = Number.isFinite(P.item.out) ? Math.min(end, P.item.out) : end;
  const clips = [...(P.item.clips || [])].filter((c) => c.t <= out).sort((a, b) => a.t - b.t);
  let spot = null;
  for (const c of clips) {
    for (const m of String(c.text || '').matchAll(/\[([^\]]*)\]/g)) {
      for (const part of m[1].split('+')) {
        const [name, ...rest] = part.trim().split(/\s+/), n = (name || '').toLowerCase(), arg = rest.join(' ') || null;
        if (n === 'walk' && parseFloat(arg) > 0) continue; // ([walk 4]: on the spot)
        if (STAGE_MOVES[n]) spot = arg ?? 'center';
        else if (MOVE_TO.has(n) && arg) spot = arg;
      }
    }
  }
  return spot;
}
/** Which side of a puppet we see at time `end` of its scene: its last [turn …] by then, else how it started. */
export function lastProfile(P, end) {
  const out = Number.isFinite(P.item.out) ? Math.min(end, P.item.out) : end;
  let side = P.item.profile || P.cast.home?.profile || 'front';
  for (const c of [...(P.item.clips || [])].filter((x) => x.t <= out).sort((a, b) => a.t - b.t)) {
    for (const m of String(c.text || '').matchAll(/\[([^\]]*)\]/g)) for (const part of m[1].split('+')) {
      const [, n] = /^\s*(?:turn|profile)[\s:]+([\w-]+)\s*$/i.exec(part) || [];
      if (n && kindProfiles.get(P.cast.kind)?.includes(n.toLowerCase())) side = n.toLowerCase();
    }
  }
  return side;
}
/** Start this scene where the scene before left the layer: each of its properties (position, scale, rotation, opacity, 3D, the effects that
 *  were on) at the end of the scene before becomes its value at the start of this one. A property with keys here gets (or moves) its key at 0.
 *  A puppet moved by a stage direction in its clips ([teleport right]) and not keyframed starts where that move left it. */
export function matchPrevScene(L) {
  const P = prevSceneLayer(L);
  if (!P || !canEdit(L)) return;
  const end = runLen(sceneBefore(comp.scenes, scene));
  const props = [...new Set([...transformProps(L), ...propsFor(P)])].filter((k) => k !== 'scaleY' || scaleSplit(P.item) || scaleSplit(L.item));
  if (P.kind === 'puppet' && L.kind === 'puppet') { // (facing the way it was left)
    const side = lastProfile(P, end);
    if (side === (L.cast.home?.profile || 'front')) delete L.item.profile; else L.item.profile = side;
    const a = actors.get(L.cast.id);
    if (a) { a.over = laneOver(L.item); a.overOn = !!a.over; a.face(); }
  }
  const moved = P.kind === 'puppet' && !isAnimated(P.item, 'pos') ? lastStageMove(P, end) : null;
  for (const prop of props) {
    let v = prop === 'scaleY' && !scaleSplit(P.item) ? 100 * valueAt(P, 'scale', end) : valueAt(P, prop, end);
    if (prop === 'pos' && moved != null) v = actors.get(P.cast.id)?.centreOf(moved, valueAt(P, 'scale', end), anchorOf(P.item)) ?? v;
    if (v == null) continue;
    v = cleanVal(L, prop, v);
    if (isAnimated(L.item, prop)) putKey(L, prop, 0, v); else setStatic(L, prop, v);
  }
  propChanged(L, { keys: true });
}
/** The stopwatch is on: the key at the playhead, or a new one with the value there. */
function addKeyHere(L, prop) {
  if (!canEdit(L)) return;
  const had = keyAt(L.item, prop, tl.t);
  if (!had) putKey(L, prop, tl.t, cleanVal(L, prop, valueAt(L, prop, tl.t)));
  tl.open.add(L.key);
  propChanged(L, { keys: true });
}
/** Take keys out (a list of { L, prop, k }). Taking the last key of a property out makes its value at the playhead its static value. */
export function deleteKeys(entries) {
  entries = entries.filter((e) => canEdit(e.L));
  if (!entries.length) return;
  const baked = new Map(); // item → { prop: the value at the playhead before anything went }
  for (const e of entries) { const m = baked.get(e.L.item) || baked.set(e.L.item, {}).get(e.L.item); m[e.prop] ??= valueAt(e.L, e.prop, tl.t); }
  const layers = new Set();
  for (const e of entries) {
    const arr = keysOf(e.L.item, e.prop), i = arr.indexOf(e.k);
    tl.keys.delete(e.k);
    if (i < 0) continue;
    arr.splice(i, 1);
    layers.add(e.L);
    if (!arr.length) { delete e.L.item.anim[e.prop]; if (!Object.keys(e.L.item.anim).length) delete e.L.item.anim; setStatic(e.L, e.prop, cleanVal(e.L, e.prop, baked.get(e.L.item)[e.prop])); }
  }
  for (const L of layers) showLayerNow(L);
  drawArtSel(); syncProps(); renderTimeline(); saveSoon();
}
export const selectedKeys = () => [...tl.keys].map(([k, o]) => ({ k, ...o }));
/** The stopwatch: on, a key at the playhead; off, ask, then the keys go and the value at the playhead stays. */
export async function toggleAnimated(L, prop) {
  if (!canEdit(L)) return;
  if (!isAnimated(L.item, prop)) return addKeyHere(L, prop);
  const ks = keysOf(L.item, prop);
  if (!(await ui.confirm(`Stop animating ${PROP_LABEL[prop].toLowerCase()}? Its ${ks.length} keyframe${ks.length > 1 ? 's' : ''} will be removed, and the value at the playhead stays.`, { title: `${PROP_LABEL[prop]} keyframes`, ok: 'Remove keyframes', danger: true }))) return;
  deleteKeys(ks.map((k) => ({ L, prop, k })));
}
/** The diamond in a property row: a key at the playhead is taken out, otherwise one is added. */
export function toggleKeyHere(L, prop) {
  if (!canEdit(L)) return;
  const k = keyAt(L.item, prop, tl.t);
  if (k && keysOf(L.item, prop).length > 1) deleteKeys([{ L, prop, k }]); else if (!k) addKeyHere(L, prop);
}
/** Move the playhead to the previous (dir -1) or next (1) keyframe of a property. */
export function jumpKey(L, prop, dir) {
  const ks = keysOf(L.item, prop), k = dir < 0 ? [...ks].reverse().find((q) => q.t < tl.t - 0.005) : ks.find((q) => q.t > tl.t + 0.005);
  if (k) setPlayhead(Math.min(tl.cur.view, k.t), true);
}
/** What reset goes back to: upright, opaque, the piece's middle; a puppet's home place and size. */
function defaultVal(L, prop) {
  if (XPROPS[prop]) return XPROPS[prop].dflt;
  if (prop === 'rot') return 0;
  if (prop === 'opacity') return 100;
  if (L.kind === 'art') return prop === 'pos' ? { x: 0.5, y: 0.5 } : madeKind(L.art) ? ({ text: 0.5, chart: 0.45 }[L.art.type] || 0.22) : defaultArtW(artFile(L.art.file));
  const h = L.cast.home || {};
  return prop === 'scale' ? h.scale ?? 1 : actors.get(L.cast.id)?.centreOf(h.spot || 'center', h.scale ?? 1, anchorOf(L.item)) || { x: 0.5, y: 0.5 };
}
export const isDefault = (L, prop) => {
  const it = L.item;
  if (isAnimated(it, prop)) return false;
  if (XPROPS[prop]) return staticVal(L, prop) === XPROPS[prop].dflt;
  if (prop === 'rot') return !it.rot;
  if (prop === 'opacity') return it.opacity === undefined;
  if (L.kind === 'art') return prop === 'pos' ? it.x === 0.5 && it.y === 0.5 : false;
  return prop === 'pos' ? !(Number.isFinite(it.x) || it.spot) : !it.scale;
};
export function resetProp(L, prop) {
  if (!canEdit(L)) return;
  if (isAnimated(L.item, prop) || L.kind === 'art' || XPROPS[prop] || prop === 'rot' || prop === 'opacity') return setProp(L, prop, defaultVal(L, prop));
  const it = L.item; // a puppet's place and size are the cast's home again
  if (prop === 'pos') { delete it.x; delete it.y; delete it.spot; } else delete it.scale;
  const a = actors.get(L.cast.id);
  if (a) { a.over = laneOver(it); a.overOn = !!a.over; }
  propChanged(L);
}

// on the stage: drag to move, the corner handle resizes (about the centre), the round handle turns it. They write the layer's properties at the playhead.
function artDrag(e, mode, click) {
  const p = selectedArt(), s = p ? null : selectedPuppet(), L = p ? layerOf(scene, 'a:' + p.id) : s && layerOf(scene, tl.sel);
  if (!canEdit(L)) return; // (a locked layer can be selected, not dragged)
  e.preventDefault(); e.stopPropagation();
  const r = stageEl.getBoundingClientRect(), SW = r.width, SH = r.height, v0 = valuesAt(L, tl.t), y0 = valueAt(L, 'scaleY', tl.t), animPos = isAnimated(L.item, 'pos');
  const cx = r.left + v0.pos.x * SW, cy = r.top + v0.pos.y * SH, start = { x: e.clientX, y: e.clientY };
  const d0 = Math.hypot(e.clientX - cx, e.clientY - cy) || 1, a0 = Math.atan2(e.clientY - cy, e.clientX - cx);
  const target = e.target;
  try { target.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
  let moved = false;
  const move = (ev) => {
    if (!moved && click && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 3) return; // (still a click)
    if (!moved && mode === 'size' && L.kind === 'puppet' && !animPos) setProp(L, 'pos', v0.pos); // a puppet resizes about its middle, which stays where it is (its place becomes a free one)
    moved = true;
    if (mode === 'move') setProp(L, 'pos', { x: v0.pos.x + (ev.clientX - start.x) / SW, y: v0.pos.y + (ev.clientY - start.y) / SH });
    else if (mode === 'size') { // (split, both X and Y grow together, keeping their proportion)
      const k = Math.hypot(ev.clientX - cx, ev.clientY - cy) / d0;
      setProp(L, 'scale', v0.scale * k);
      if (scaleSplit(L.item)) setProp(L, 'scaleY', y0 * k);
    }
    else {
      let rot = v0.rot + ((((Math.atan2(ev.clientY - cy, ev.clientX - cx) - a0) * 180) / Math.PI + 540) % 360 - 180);
      if (!isAnimated(L.item, 'rot')) rot = ((rot % 360) + 540) % 360 - 180;
      const snap = Math.round(rot / 45) * 45; // snaps to upright, sideways and diagonals when close
      if (!ev.shiftKey && Math.abs(rot - snap) < 4) rot = snap;
      setProp(L, 'rot', Math.round(rot * 10) / 10);
    }
  };
  const up = (ev) => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); syncProps(); if (!moved && ev.type === 'pointerup') click?.(); };
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
}
/** A 2D shape selected on the stage (it has edge handles, and a rectangle a corner radius), with its layer: { p, L }, or null. */
function selectedShape() {
  const p = selectedArt(), L = p?.type === 'shape' && layerOf(scene, 'a:' + p.id);
  return L && !is3dLayer(L) && canEdit(L) ? { p, L } : null;
}
/** Where a shape is drawn, to drag its handles: on the screen (client px), upright from its top left. */
function shapeFrame(p) {
  const r = stageEl.getBoundingClientRect(), v = artAt(p, tl.t), A = anchorOf(p), th = (v.rot * Math.PI) / 180;
  const fx = (v.sx ?? 1) * (p.flip ? -1 : 1), fy = v.sy ?? 1, asp = p.aspect > 0 ? p.aspect : 0.6;
  return { r, v, c: Math.cos(th), s: Math.sin(th), fx, fy, asp, dw: v.w * r.width * Math.abs(fx), dh: v.w * r.width * asp * Math.abs(fy),
    ax: fx < 0 ? 1 - A.x : A.x, ay: fy < 0 ? 1 - A.y : A.y, P: { x: r.left + v.x * r.width, y: r.top + v.y * r.height } };
}
/** Follow a drag from a handle: move(ev) on each step, then the properties panel catches up. */
function dragWith(e, move) {
  e.preventDefault(); e.stopPropagation();
  const target = e.target;
  try { target.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
  const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); syncProps(); renderArtProps(); };
  target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
}
/**
 * A shape's bounding box, as in Illustrator: an edge handle changes its width or its height alone, the corner handle both (Shift: in proportion). The
 * opposite edge stays put (Alt: its middle does; with its position keyframed, its anchor point does). Its line width and corner radius stay as they
 * are on the stage, unless Scale is keyframed (then they grow and shrink with it, as they do between the keys). Width is its Scale, height its Height %.
 */
function shapeResize(e, edge) {
  const sel = selectedShape();
  if (!sel) return;
  const { p, L } = sel, F = shapeFrame(p), { c, s, dw, dh, ax, ay, asp } = F;
  if (p.shape === 'round' && p.corner === undefined && !isAnimated(p, 'corner')) p.corner = cornerOf(p);
  const sideX = /[ew]/.test(edge) ? (edge.includes('e') ? 1 : -1) : 0, sideY = /[ns]/.test(edge) ? (edge.includes('s') ? 1 : -1) : 0;
  const animPos = isAnimated(p, 'pos'), split = scaleSplit(p), x0 = valueAt(L, 'scale', tl.t), y0 = split ? valueAt(L, 'scaleY', tl.t) : 0;
  const keep = isAnimated(p, 'scale') ? [] : ['strokeW', 'corner'].map((k) => ({ k, f: XPROPS[k].field, lim: XPROPS[k].lim, keys: isAnimated(p, k) ? keysOf(p, k).map((q) => [q, q.v]) : null, v: p[XPROPS[k].field] }));
  /** Along one axis: the fraction of the box that stays put, and the new size, from the pointer at l (px from the box's start). */
  const axis = (side, l, size, a, alt) => {
    if (!side) return { g: a, n: size };
    const g = animPos ? a : alt ? 0.5 : side > 0 ? 0 : 1, at = g * size;
    return { g, n: Math.max(4, side > 0 ? (l - at) / Math.max(0.05, 1 - g) : (at - l) / Math.max(0.05, g)) };
  };
  dragWith(e, (ev) => {
    const ex = ev.clientX - F.P.x, ey = ev.clientY - F.P.y, lx = ax * dw + ex * c + ey * s, ly = ay * dh - ex * s + ey * c; // (the pointer, in the upright box)
    const X = axis(sideX, lx, dw, ax, ev.altKey), Y = axis(sideY, ly, dh, ay, ev.altKey);
    if (sideX && sideY && ev.shiftKey) { const k = Math.max(X.n / dw, Y.n / dh); X.n = dw * k; Y.n = dh * k; }
    // the width: its Scale (and Scale Y with it, when they are apart); the height: its Height %, so the shape itself is drawn that shape
    setProp(L, 'scale', x0 * (X.n / dw));
    if (split) setProp(L, 'scaleY', y0 * (X.n / dw));
    const kx = valueAt(L, 'scale', tl.t) / x0 || 1; // (as far as Scale goes)
    p.aspect = +Math.min(20, Math.max(0.02, (asp * (Y.n / dh)) / kx)).toFixed(5);
    for (const o of keep) { // (the line and the corners as they were on the stage)
      const fit = (v) => roundTo(Math.min(o.lim[1], Math.max(o.lim[0], v / kx)), 2);
      if (o.keys) for (const [q, v] of o.keys) q.v = fit(v); else if (o.v !== undefined) p[o.f] = fit(o.v);
    }
    const nw = dw * kx, nh = (dh * kx * p.aspect) / asp; // (as drawn now)
    const dlx = (X.g * dw - X.g * nw) + ax * nw - ax * dw, dly = (Y.g * dh - Y.g * nh) + ay * nh - ay * dh; // (how far its anchor point moved, upright)
    if (!animPos && (dlx || dly)) setProp(L, 'pos', { x: F.v.x + (dlx * c - dly * s) / F.r.width, y: F.v.y + (dlx * s + dly * c) / F.r.height });
    else propChanged(L);
    const f = $('#mk-aspect'); if (f) f.value = Math.round(p.aspect * 100);
  });
}
/** A rectangle's corner widgets (Illustrator's live corners): drag one into the shape to round the corners, out to square them. With the Select tool
 *  (i undefined) every corner keeps its share; with Direct selection, corner i (as drawn: top left, top right, bottom right, bottom left) alone. */
function cornerDrag(e, i) {
  const sel = selectedShape();
  if (!sel || !roundable(sel.p)) return;
  const { p, L } = sel, F = shapeFrame(p), max = Math.min(F.dw, F.dh) / 2, x = e.clientX, y = e.clientY;
  if (p.corner === undefined && !isAnimated(p, 'corner')) p.corner = cornerOf(p);
  const R0 = (cornerOf({ ...p, corner: valueAt(L, 'corner', tl.t) }) / 100) * F.dw, rs = cornerFs(p).map((f) => Math.min(max, R0 * f)); // (px, as drawn)
  const j = i === undefined ? -1 : cornerIndex(i, F.fx, F.fy), [ix, iy] = i === undefined ? [1, 1] : CORNER_IN[i];
  const r0 = j < 0 ? Math.min(max, R0) : rs[j];
  dragWith(e, (ev) => {
    const ex = ev.clientX - x, ey = ev.clientY - y, d = (ix * (ex * F.c + ey * F.s) + iy * (-ex * F.s + ey * F.c)) / 2; // (along the corner's diagonal, inwards)
    let r = Math.min(max, Math.max(0, r0 + d));
    if (r < 1) r = 0;
    if (j < 0) { setProp(L, 'corner', (r / F.dw) * 100); return; }
    const now = rs.slice(); now[j] = r;
    const top = Math.max(...now);
    if (top > 0 && now.some((v) => Math.abs(v - top) > 0.5)) p.cornerF = now.map((v) => roundTo(v / top, 4)); else delete p.cornerF;
    setProp(L, 'corner', (top / F.dw) * 100);
  });
}
/** Drag one of several selected layers on the stage: they all move by as much (not the locked ones). A click without a drag selects just that one. */
function manyDrag(e, key, click) {
  e.preventDefault(); e.stopPropagation();
  const r = stageEl.getBoundingClientRect(), SW = r.width, SH = r.height, x0 = e.clientX, y0 = e.clientY;
  const many = multiLayers().filter(canEdit).map((L) => ({ L, p: valueAt(L, 'pos', tl.t) }));
  let moved = false;
  const move = (ev) => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
    moved = true;
    const dx = (ev.clientX - x0) / SW, dy = (ev.clientY - y0) / SH;
    for (const { L, p } of many) setProp(L, 'pos', { x: p.x + dx, y: p.y + dy });
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    if (!moved && click) click();
    else if (!moved) { if (alignTo() === 'key') { setAlignKey(key); renderDetail(); drawArtSel(); } else selectLayer(key); } // (aligning to a key object: a click makes it the key)
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
/** What is under the pointer on the stage, front first: a piece of art, or a puppet (its drawn parts, not the empty box around it). */
export function stageHit(e) {
  const obj = pick3d(e.clientX, e.clientY); // (a 3D object is drawn on a canvas: found by a ray from the camera, and stacked as its canvas is)
  const hit3 = (o) => (o.puppet ? { puppet: o.puppet } : { art: o.id });
  for (const n of document.elementsFromPoint(e.clientX, e.clientY)) {
    const art = n.closest?.('.stage-art');
    if (art && !art.classList.contains('obj3d')) return obj && obj.z > zOf(art) ? hit3(obj) : { art: art.dataset.id };
    const who = n !== n.ownerSVGElement && n.ownerSVGElement ? [...actors.values()].find((a) => a.svg === n.ownerSVGElement && !a.body?.in3d) : null; // (a 3D puppet in 3D space: the ray finds it)
    if (who && laneOf(scene, who.cast.id)) return obj && obj.z > zOf(who.wrap) ? hit3(obj) : { puppet: who.cast.id };
  }
  if (obj) return hit3(obj);
  const s = selectedPuppet(), b = s?.a.box(), r = stageEl.getBoundingClientRect(); // inside the selected puppet's outline: it is still the one
  return b && Math.abs(e.clientX - r.left - b.cx) < b.w / 2 && Math.abs(e.clientY - r.top - b.cy) < b.h / 2 ? { puppet: s.cast.id } : null;
}
/** The selected layer (or one of several) whose outline the pointer is in, whatever is drawn in front of it: its key, or null. Not a locked one, nor one
 *  that fills the stage (a backdrop: everything is inside its outline, so nothing else could be picked up). */
function selectedUnder(e) {
  const r = stageEl.getBoundingClientRect(), SW = stageEl.clientWidth, SH = stageEl.clientHeight, k = r.width / (SW || 1);
  const x = (e.clientX - r.left) / k, y = (e.clientY - r.top) / k;
  for (const L of tl.sel ? [layerOf(scene, tl.sel)] : multiLayers()) {
    const b = L && canEdit(L) && !L.item.off && layerBox(L);
    if (!b || (b.w >= SW * 0.95 && b.h >= SH * 0.95)) continue;
    const th = (b.rot * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th), dx = x - b.cx, dy = y - b.cy; // (turned back upright)
    if (Math.abs(dx * c + dy * s) <= b.w / 2 && Math.abs(-dx * s + dy * c) <= b.h / 2) return L.key;
  }
  return null;
}
/** Make a text's box just wide enough for its longest line, so nothing wraps (the letters keep their size; it widens about its middle). */
export function fitTextBox(p, L) {
  const el = artEls.get(p.id), t = el?.querySelector('.st-text');
  if (!t || !canEdit(L)) return;
  t.style.width = 'max-content';
  const need = t.getBoundingClientRect().width / (el.getBoundingClientRect().width || 1); // (both turned the same way: the ratio holds)
  t.style.width = '';
  const box = Math.min(20, Math.max(0.05, boxOf(p) * (Math.abs(Math.cos((artAt(p, tl.t).rot * Math.PI) / 180)) > 0.2 ? need : 1) * 1.01));
  if (Math.abs(box - 1) < 0.005) delete p.box; else p.box = +box.toFixed(4);
  propChanged(L);
}

/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupPropertyEdit() {
  actorsEl.addEventListener('pointerdown', (e) => {
    if (running || e.button !== 0) return;
    const hit = stageHit(e), adding = e.shiftKey || e.metaKey || e.ctrlKey;
    const held = adding || directOn() ? null : selectedUnder(e);
    if (held && held !== (hit && (hit.art ? 'a:' + hit.art : 'p:' + hit.puppet))) { // the selection is behind something else: a drag moves it, a click picks what is in front
      const pick = () => { if (hit) selectLayer(hit.art ? 'a:' + hit.art : 'p:' + hit.puppet); };
      if (tl.multi.size) manyDrag(e, held, pick); else { if (tl.fx) selectLayer(held); artDrag(e, 'move', pick); }
      return;
    }
    if (!hit) { stageMarquee(e, null); return; } // empty stage: a click deselects, a drag selects what the box touches
    const key = hit.art ? 'a:' + hit.art : 'p:' + hit.puppet;
    if (layerOf(scene, key)?.item.locked) { stageMarquee(e, key); return; } // a locked layer: a click selects it, a drag draws a box as on the empty stage
    if (directOn() && directEdit(hit)) { e.preventDefault(); return; } // Direct selection: a line or shape opens its points
    if (adding && (tl.sel || tl.multi.size)) { e.preventDefault(); pickLayer({ metaKey: true }, key); return; } // adds it to the selection, or takes it out
    if (tl.multi.has(key)) { manyDrag(e, key); return; } // one of several selected: they all move
    if (tl.sel !== key || tl.fx) selectLayer(key); // (the explorer, the Script panel and the outline follow)
    artDrag(e, 'move');
  });
  actorsEl.addEventListener('contextmenu', (e) => { // a layer's menu, on the stage
    if (running) return;
    const hit = stageHit(e);
    if (!hit) return;
    e.preventDefault();
    const key = hit.art ? 'a:' + hit.art : 'p:' + hit.puppet;
    if (tl.sel !== key || tl.fx) selectLayer(key);
    menuAtPointer(e, (pin) => layerMenu(layerOf(scene, key), pin));
  });
  actorsEl.addEventListener('dblclick', (e) => { // a text: straight to its words
    if (running) return;
    const id = stageHit(e)?.art, p = id && artShown?.art?.find((q) => q.id === id);
    if (p?.type === 'text') { if (tl.sel !== 'a:' + id) selectLayer('a:' + id); setTimeout(() => $('#mk-text')?.focus(), 30); }
    if (p?.type === 'scene') openNested(p);
    if (p?.type === 'path' || p?.type === 'vector') editPoints(id);
  });
  artSizeEl.addEventListener('pointerdown', (e) => (selectedShape() ? shapeResize(e, 'se') : artDrag(e, 'size'))); // (a shape: its width and height apart)
  for (const h of artEdgeEls) h.addEventListener('pointerdown', (e) => shapeResize(e, h.dataset.edge));
  artCornerEl.addEventListener('pointerdown', (e) => cornerDrag(e));
  artCornerEls.forEach((h, i) => h.addEventListener('pointerdown', (e) => cornerDrag(e, i)));
  /** A text's right-edge handle: the box gets wider or narrower (the lines wrap again), the letters stay the size they are, and the left edge stays put
   *  (unless its position is keyframed: then it widens about its middle). */
  artWrapEl.addEventListener('pointerdown', (e) => {
    const p = selectedArt(), L = p && layerOf(scene, 'a:' + p.id);
    if (p?.type !== 'text' || !canEdit(L)) return;
    e.preventDefault(); e.stopPropagation();
    const r = stageEl.getBoundingClientRect(), SW = r.width, SH = r.height, v = artAt(p, tl.t), th = (v.rot * Math.PI) / 180, ax = { x: Math.cos(th), y: Math.sin(th) };
    const w0 = v.w * boxOf(p) * SW, cx = r.left + v.x * SW, cy = r.top + v.y * SH, keepLeft = !isAnimated(p, 'pos'), An = anchorOf(p).x; // (x, y: its anchor point)
    const left = { x: cx - ax.x * w0 * An, y: cy - ax.y * w0 * An };
    const target = e.target;
    try { target.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
    const move = (ev) => {
      const w = keepLeft ? (ev.clientX - left.x) * ax.x + (ev.clientY - left.y) * ax.y : ((ev.clientX - cx) * ax.x + (ev.clientY - cy) * ax.y) / Math.max(0.1, 1 - An);
      const box = Math.min(20, Math.max(0.05, Math.max(12, w) / (v.w * SW)));
      p.box = +box.toFixed(4);
      if (keepLeft) { const nw = v.w * box * SW; setProp(L, 'pos', { x: (left.x + ax.x * nw * An - r.left) / SW, y: (left.y + ax.y * nw * An - r.top) / SH }); }
      else propChanged(L);
      const f = $('#mk-box'); if (f) f.value = Math.round(box * 100);
    };
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); if (Math.abs(p.box - 1) < 0.005) delete p.box; saveSoon(); };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
  });
  artRotEl.addEventListener('pointerdown', (e) => artDrag(e, 'rot'));
}
