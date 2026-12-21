// The pen tool (P) and direct selection (A): drawing lines and curves, and editing their points.
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { $, uid } from './util.mjs';
import { anchorOf, isAnimated, isNested, keysOf, ptCount } from './animation.mjs';
import { fromSubs, pathPoly, pathSegs, subsOf } from './draw.mjs';
import { artSel, artShown, pen, scene, setPen } from './state.mjs';
import { save } from './shows.mjs';
import { stageEl } from './stage.mjs';
import { running } from './playback.mjs';
import { canEdit, layerOf, renderTimeline, tl } from './timeline.mjs';
import { placeLayer } from './layers.mjs';
import { toast } from './scenes-panel.mjs';
import { artAt, penEl } from './art.mjs';
import { selectArt, selectedArt, showArt } from './svg-filters.mjs';
import { propChanged } from './property-edit.mjs';
import { pv, pvReady } from './preview-zoom.mjs';
import { drawPen, editPoints, editedPath, endEditPoints, workPts } from './svg-import.mjs';
import { shapeToolShown } from './shape-tools.mjs';

// ---- the pen tool (P): click for corner points, click and drag for smooth curves, like Illustrator. Click the first point to close the
// shape; Enter, Esc or a double-click ends an open line. Shift keeps a segment or a handle to 45°. Backspace takes the last point back.
// Editing points (the Direct selection tool, the Pen on a selected line, double-click, or Edit points in the layer menu): drag a point or a handle (Alt-drag a handle to break a smooth point),
// Alt-click a point to make it a corner or smooth, click the line to add a point, Delete takes the selected point out; Enter or Esc is done.
const PEN_STYLE = 'puppetmaster.penStyle';
const penStyle = () => { try { return { stroke: '#1d1a17', strokeW: 6, cap: 'round', join: 'round', ...JSON.parse(localStorage.getItem(PEN_STYLE) || '{}') }; } catch { return { stroke: '#1d1a17', strokeW: 6, cap: 'round', join: 'round' }; } };
/** A drawn line's look becomes the pen's: the next line is drawn like it. */
export function rememberPenStyle(p) {
  const st = { strokeW: p.strokeW, cap: p.cap, join: p.join };
  for (const k of ['stroke', 'fill', 'dash', 'arrowS', 'arrowE']) if (p[k] !== undefined) st[k] = p[k];
  try { localStorage.setItem(PEN_STYLE, JSON.stringify(st)); } catch { /* full */ }
}
/** Where the pointer is on the stage, in widths of the stage (so x and y are the same scale). */
export const stagePt = (e) => { const r = stageEl.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.width }; };
/** b kept to a multiple of 45° from a. */
export const snap45 = (a, b) => { const d = Math.hypot(b.x - a.x, b.y - a.y), g = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4); return { x: a.x + d * Math.cos(g), y: a.y + d * Math.sin(g) }; };
export function penTool(on = !penActive()) {
  if (pen?.mode === 'edit') endEditPoints();
  if (on && (!scene || running)) { toast(running ? 'Stop the show to draw.' : 'Select a scene first.'); on = false; }
  if (pen?.mode === 'draw' && !on) finishPen();
  setPen(on ? penFresh() : null);
  if (on && artSel && pen.mode === 'draw') selectArt(null);
  penShown();
}
/** The Pen is out: drawing, or on a selected line or shape (its points: click the line to add one, a point to take it away). */
const penActive = () => pen?.mode === 'draw' || pen?.tool === 'pen';
export const penDraw = () => ({ mode: 'draw', pts: [], closed: false, hover: null, drag: false });
/** The Pen as it starts: on the selected line or shape (one that may be changed) if there is one, else drawing a new one. */
export function penFresh() {
  const p = selectedArt(), L = p && layerOf(scene, 'a:' + p.id);
  return ['path', 'vector'].includes(p?.type) && canEdit(L) ? { mode: 'edit', id: p.id, sel: null, tool: 'pen' } : penDraw();
}
/** Under the Pen, on the shape it is on: a point ({ kind: 'pt', s, i }), the line between two ({ kind: 'seg' }), or nothing. */
export function penEditHit(e) {
  const p = editedPath();
  if (!p) return null;
  const subs = subsOf(p, workPts(p)), xf = pathXf(p), r = stageEl.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top;
  let hit = null;
  subs.forEach((sp, si) => sp.pts.forEach((q, i) => { const a = xf.to(q.x, q.y), dd = Math.hypot(a.x - X, a.y - Y); if (dd < 7 && (!hit || dd < hit.dd)) hit = { kind: 'pt', s: si, i, dd }; }));
  if (hit) return hit;
  for (const sp of subs) for (const q of pathPoly(sp.pts, sp.closed)) { const a = xf.to(q.x, q.y); if (Math.hypot(a.x - X, a.y - Y) < 8 && q.t > 0 && q.t < 1) return { kind: 'seg' }; }
  return null;
}
/** Take point i of sub-path si out of the line being edited (and out of every Path keyframe). */
export function removePoint(si, i) {
  const p = editedPath(), sp = p && subsOf(p)[si];
  if (!sp) return;
  if (sp.pts.length <= 2) { toast('A path needs two points at least.'); return; }
  restructure(p, inSub(p, si, (pts) => pts.filter((_, j) => j !== i)));
  pen.sel = null;
  propChanged(layerOf(scene, 'a:' + p.id), { keys: true });
}
export function penShown() {
  penEl.toggleAttribute('hidden', !pen); // (an <svg> has no .hidden)
  const penOut = penActive();
  document.body.classList.toggle('pen-on', penOut);
  $('#btn-pen')?.classList.toggle('on', penOut);
  if (penOut) document.body.classList.remove('hand-on', 'direct-on'); // (one tool at a time)
  const hand = document.body.classList.contains('hand-on'), direct = document.body.classList.contains('direct-on'), shapeOut = shapeToolShown(penOut || hand || direct);
  $('#tool-hand')?.classList.toggle('on', hand);
  $('#tool-direct')?.classList.toggle('on', direct);
  $('#tool-select')?.classList.toggle('on', !penOut && !hand && !direct && !shapeOut);
  drawPen();
}
/** The line being drawn becomes a piece of art (two points at least), and the pen goes on to the next one. */
export function finishPen() {
  if (pen?.mode !== 'draw') return;
  const P = pen.pts, closed = pen.closed;
  pen.pts = []; pen.closed = false;
  if (P.length < 2 || !scene) { drawPen(); return; }
  const SW = stageEl.clientWidth || 1, SH = stageEl.clientHeight || 1;
  const p = { id: uid(), type: 'path', ...penStyle(), pts: P.map((q) => ({ ...q })), x: 0.5, y: 0.5, w: 1, aspect: SH / SW, rot: 0, flip: false };
  if (closed) p.closed = true;
  normPath(p);
  scene.art = [...(scene.art || []), p];
  placeLayer(scene, 'a:' + p.id);
  save();
  showArt(scene);
  renderTimeline();
  selectArt(p.id);
  if (pen?.mode === 'draw') { setPen({ mode: 'edit', id: p.id, sel: null, tool: 'pen' }); penShown(); return; } // (the Pen stays on it: its points can be added to or taken away; a click off it starts the next)
  drawPen();
}
/** From the drawing's box (widths of the box) to the stage (px) and back, as it is drawn at the playhead. */
export function pathXf(p) {
  const SW = stageEl.clientWidth || 1, SH = stageEl.clientHeight || 1, v = artAt(p, tl.t), BW = v.w * SW, A = p.aspect || 0.5;
  const th = (v.rot * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th), sx = ((v.sx ?? 1) || 1e-3) * (p.flip ? -1 : 1), sy = (v.sy ?? 1) || 1e-3, cx = v.x * SW, cy = v.y * SH;
  const an = anchorOf(p), ay = an.y * A; // (x, y is where its anchor point is, in the box: an.x across, ay down in widths of the box)
  return {
    to: (u, w) => { const dx = (u - an.x) * BW * sx, dy = (w - ay) * BW * sy; return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c }; },
    from: (X, Y) => { const ex = X - cx, ey = Y - cy; return { x: (ex * c + ey * s) / (BW * sx) + an.x, y: (-ex * s + ey * c) / (BW * sy) + ay }; },
    move: (u, w) => { const dx = u * BW * sx, dy = w * BW * sy; return { x: (dx * c - dy * s) / SW, y: (dx * s + dy * c) / SH }; }, // (a step in the box, as a step on the stage)
  };
}
/** Fit the drawing's box to its line again (after drawing or editing points), so the outline, the handles and turning are about the line itself.
 *  Not while its place, size or turn is keyframed: then the box stays as it is, so nothing jumps. */
export function normPath(p) {
  if (['pos', 'scale', 'scaleY', 'rot'].some((k) => isAnimated(p, k)) || !ptCount(p.pts)) return;
  const keys = keysOf(p, 'pts');
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const v of keys.length ? keys.map((k) => k.v) : [p.pts]) for (const sp of subsOf(p, v)) for (const q of pathPoly(sp.pts, sp.closed)) { // (keyed: the box holds every shape)
    if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
  }
  if (!Number.isFinite(x0 + x1 + y0 + y1)) return;
  const MIN = 0.004 / (p.w || 1); // (a straight line still has a box to pick it by)
  if (x1 - x0 < MIN) { const m = (x0 + x1) / 2; x0 = m - MIN / 2; x1 = m + MIN / 2; }
  if (y1 - y0 < MIN) { const m = (y0 + y1) / 2; y0 = m - MIN / 2; y1 = m + MIN / 2; }
  const an = anchorOf(p), nW = x1 - x0, A = p.aspect || 0.5, xf = pathXf(p), d = xf.move(x0 + nW * an.x - an.x, y0 + (y1 - y0) * an.y - A * an.y); // (the anchor stays at the same place in the new box)
  const R = (v) => +v.toFixed(5);
  p.x = R(p.x + d.x); p.y = R(p.y + d.y); p.w = R(p.w * nW); p.aspect = R((y1 - y0) / nW);
  const fitPts = (pts) => pts.map((q) => {
    const o = { x: R((q.x - x0) / nW), y: R((q.y - y0) / nW) };
    if (q.ix !== undefined) { o.ix = R((q.ix - x0) / nW); o.iy = R((q.iy - y0) / nW); }
    if (q.ox !== undefined) { o.ox = R((q.ox - x0) / nW); o.oy = R((q.oy - y0) / nW); }
    if (q.s) o.s = 1;
    return o;
  });
  const fit = (v) => (isNested(v) ? v.map(fitPts) : fitPts(v));
  p.pts = fit(p.pts);
  for (const k of keys) k.v = fit(k.v);
  if (p.type === 'vector') for (const it of p.items || []) if (it.sw) it.sw = +(it.sw / nW).toFixed(5); // (a group's line widths are in widths of its box)
}
/** A point added on segment seg at t (0 to 1) along it, the curve keeping its shape. Returns a new list. */
export function splitPts(pts, closed, seg, t) {
  const sg = pathSegs(pts, closed)[seg];
  if (!sg) return pts;
  const out = pts.map((q) => ({ ...q })), lerp = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  let np;
  if (sg.line) np = { x: sg.a[0] + (sg.d[0] - sg.a[0]) * t, y: sg.a[1] + (sg.d[1] - sg.a[1]) * t };
  else {
    const ab = lerp(sg.a, sg.b), bc = lerp(sg.b, sg.c), cd = lerp(sg.c, sg.d), abc = lerp(ab, bc), bcd = lerp(bc, cd), m = lerp(abc, bcd);
    Object.assign(out[sg.i], { ox: ab[0], oy: ab[1] }); Object.assign(out[sg.j], { ix: cd[0], iy: cd[1] });
    np = { x: m[0], y: m[1], ix: abc[0], iy: abc[1], ox: bcd[0], oy: bcd[1], s: 1 };
  }
  out.splice(sg.i + 1, 0, np);
  return out;
}
/** Add or take out a point in every shape a line has (its own, and each Path keyframe's), so they all keep the same points to morph between. */
export function restructure(p, fn) {
  const sig = (v) => (isNested(v) ? v.map((a) => a.length).join() : String(v.length)), n = sig(p.pts);
  p.pts = fn(p.pts);
  for (const k of keysOf(p, 'pts')) if (sig(k.v) === n) k.v = fn(k.v);
}
/** The same change to one sub-path (s) of a Path value: fn(points) gives its new points. */
export const inSub = (p, s, fn) => (v) => { const subs = subsOf(p, v); subs[s] = { ...subs[s], pts: fn(subs[s].pts, subs[s].closed) }; return fromSubs(p, subs); };

// ---- Direct selection (A): like Illustrator's white arrow. A click on a line or shape opens its points (Edit points) at once;
// while editing, a click on another one moves to its points, on empty stage ends it. Anything else is picked and moved as with Select.
export function directOn() { return document.body.classList.contains('direct-on'); }
export function setDirect(on) {
  if (on) { if (penActive()) penTool(false); document.body.classList.remove('hand-on'); pvReady(pv.space); }
  else if (directOn() && pen?.mode === 'edit') endEditPoints();
  document.body.classList.toggle('direct-on', on);
  penShown();
}
/** Direct selection on a hit: a line or shape (that may be changed) opens its points. False: not one, so it is picked as with Select. */
export function directEdit(hit) {
  const p = hit?.art && artShown?.art?.find((q) => q.id === hit.art);
  if (!['path', 'vector'].includes(p?.type)) return false;
  if (!(pen?.mode === 'edit' && pen.id === p.id)) editPoints(p.id);
  return true;
}

