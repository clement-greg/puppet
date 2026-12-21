// Pathfinder, as in Illustrator: several selected shapes (shapes, drawn lines and shapes, vector shape layers) made into one by Unite, Minus Front,
// Intersect or Exclude. The result is a new vector shape layer where the front-most of them was; the originals are taken out of the scene.
// The geometry is paper.js's (vendor/paper), loaded the first time it is needed; curves stay curves.

import { uid } from './util.mjs';
import { isAnimated } from './animation.mjs';
import { shapeSvg } from './draw.mjs';
import { elementSubs } from './svg-paths.mjs';
import { scene, setArtSel } from './state.mjs';
import { save } from './shows.mjs';
import { stageEl } from './stage.mjs';
import { running } from './playback.mjs';
import { canEdit, renderTimeline, tl } from './timeline.mjs';
import { multiLayers, renderDetail } from './timeline-select.mjs';
import { placeLayer } from './layers.mjs';
import { sceneLayers } from './art.mjs';
import { boxPoint, drawArtSel, layerBox, selectArt, showArt } from './svg-filters.mjs';
import { is3dLayer } from './space3d.mjs';
import { toast } from './scenes-panel.mjs';
import { normPath } from './pen.mjs';
import { valueAt } from '../app.js';

/** The four shape modes: [key, label, help]. */
export const PATHFINDER = [
  ['unite', 'Unite', 'Unite: join the shapes into one outline'],
  ['minus', 'Minus Front', 'Minus Front: cut the shapes in front out of the one at the back'],
  ['intersect', 'Intersect', 'Intersect: keep only where all the shapes overlap'],
  ['exclude', 'Exclude', 'Exclude: keep where the shapes don\'t overlap, cutting out where they do'],
];
/** Small pictures of the four, as Illustrator draws them: two overlapping squares, the kept part filled. */
export const PATHFINDER_ICONS = {
  unite: '<svg viewBox="0 0 20 20"><path d="M2 2h10v6h6v10H8v-6H2z" fill="currentColor"/></svg>',
  minus: '<svg viewBox="0 0 20 20"><path d="M2 2h10v6H8v4H2z" fill="currentColor"/><rect x="8.5" y="8.5" width="9" height="9" fill="none" stroke="currentColor"/></svg>',
  intersect: '<svg viewBox="0 0 20 20"><rect x="2.5" y="2.5" width="9" height="9" fill="none" stroke="currentColor"/><rect x="8.5" y="8.5" width="9" height="9" fill="none" stroke="currentColor"/><rect x="8" y="8" width="4" height="4" fill="currentColor"/></svg>',
  exclude: '<svg viewBox="0 0 20 20"><path d="M2 2h10v6H8v4H2zM12 8h6v10H8v-6h4z" fill="currentColor"/></svg>',
};

const KINDS = ['shape', 'path', 'vector'];
/** Which of the selected layers Pathfinder works on (back to front), or why it can't: { layers, why }. */
export function pathfinderLayers(many = multiLayers()) {
  if (!scene) return { layers: [], why: '' };
  const keys = new Set(many.map((L) => L.key)), order = sceneLayers(scene).filter((L) => keys.has(L.key));
  const layers = order.filter((L) => L.kind === 'art' && KINDS.includes(L.art.type));
  if (layers.length < 2) return { layers, why: 'Select two or more shapes, drawn lines or vector shape layers.' };
  if (layers.length < order.length) return { layers, why: 'Only shapes, drawn lines and vector shape layers can be combined: select just those.' };
  if (layers.some(is3dLayer)) return { layers, why: 'Layers in 3D can\'t be combined.' };
  if (layers.some((L) => !canEdit(L))) return { layers, why: 'Some of them are locked: unlock them first (L).' };
  if (layers.some((L) => L.art.off)) return { layers, why: 'Some of them are hidden: show them first.' };
  return { layers, why: '' };
}

let paperP = null;
/** paper.js, loaded once (a classic script: it sets window.paper). */
function loadPaper() {
  return (paperP ||= new Promise((res, rej) => {
    if (window.paper) return res(window.paper);
    const s = Object.assign(document.createElement('script'), { src: new URL('../vendor/paper/paper-core.min.js', import.meta.url).href });
    s.onload = () => { const P = window.paper; P.setup(new P.Size(1, 1)); res(P); };
    s.onerror = () => { paperP = null; rej(new Error('The shape tools couldn\'t be loaded.')); };
    document.head.appendChild(s);
  }));
}

/** A fill's and a line's gradient settings (fillGrad, fill2, fillAngle, fillStops; stroke…), copied, so the result keeps them. */
const GRAD_KEYS = ['fill', 'stroke'].flatMap((k) => [k + 'Grad', k + '2', k + 'Angle', k + 'Stops']);
const gradsOf = (o) => Object.fromEntries(GRAD_KEYS.filter((k) => o[k] !== undefined).map((k) => [k, structuredClone(o[k])]));
/** A layer's outline as sub-paths in its box's own units (u, v: 0 to 1 across and down the box), and its look: { subs, rule, style }. */
function layerOutline(L, b, SW) {
  const p = L.art, W0 = b.W0 * Math.abs(b.sx);
  if (p.type === 'shape') {
    const svg = new DOMParser().parseFromString(shapeSvg(p), 'image/svg+xml').documentElement, H = svg.viewBox.baseVal.height || 100 * (p.aspect || 0.6);
    const subs = [...svg.children].flatMap((el) => elementSubs(el)).map((s) => ({ closed: true, pts: s.pts.map((q) => scalePt(q, 1 / 100, 1 / H)) }));
    return { subs, style: { ...gradsOf(p), fill: p.fill, stroke: p.stroke, swPx: p.stroke ? ((+p.strokeW || 0) / 100) * W0 : 0 } };
  }
  const L2 = { kind: 'art', art: p, item: p }, v = isAnimated(p, 'pts') ? valueAt(L2, 'pts', tl.t) : p.pts, A = Math.max(0.001, +p.aspect || 0.5);
  if (p.type === 'path') {
    return { subs: [{ closed: true, pts: v.map((q) => scalePt(q, 1, 1 / A)) }],
      style: { ...gradsOf(p), fill: p.fill, stroke: p.stroke, swPx: p.stroke ? ((+p.strokeW || 0) * SW) / 1000 : 0, cap: p.cap, join: p.join, dash: p.dash } };
  }
  // a vector layer: each of its shapes, kept apart (they're united first), the front one's look
  const groups = (p.items || []).map((it) => ({ rule: it.rule, subs: (it.subs || []).map((i) => v[i] && { closed: true, pts: v[i].map((q) => scalePt(q, 1, 1 / A)) }).filter((s) => s?.pts.length > 1) })).filter((g) => g.subs.length);
  const top = [...(p.items || [])].reverse().find((it) => it.fill || it.stroke) || {};
  return { groups, style: { ...gradsOf(top), fill: top.fill, fo: top.fo, stroke: top.stroke, so: top.so, swPx: top.stroke ? ((+top.sw || 0) / 100) * W0 : 0, cap: top.cap, join: top.join, dash: top.dash } };
}
function scalePt(q, kx, ky) {
  const o = { x: q.x * kx, y: q.y * ky };
  if (q.ix !== undefined) { o.ix = q.ix * kx; o.iy = q.iy * ky; }
  if (q.ox !== undefined) { o.ox = q.ox * kx; o.oy = q.oy * ky; }
  return o;
}
/** Sub-paths in box units as a paper.js path on the stage (px), placed as the layer is drawn now. */
function toPaper(P, subs, b, rule) {
  const at = (u, v) => { const s = boxPoint(b, u, v); return new P.Point(s.x, s.y); };
  const paths = subs.filter((s) => s.pts.length > 1).map((s) => {
    const segs = s.pts.map((q) => {
      const pt = at(q.x, q.y);
      return new P.Segment(pt, q.ix !== undefined ? at(q.ix, q.iy).subtract(pt) : null, q.ox !== undefined ? at(q.ox, q.oy).subtract(pt) : null);
    });
    return new P.Path({ segments: segs, closed: true, insert: false });
  });
  return paths.length ? new P.CompoundPath({ children: paths, insert: false, fillRule: rule === 'evenodd' ? 'evenodd' : 'nonzero' }) : null; // (the boolean works out its holes by its fill rule)
}

/** Combine the selected shapes. op: unite | minus | intersect | exclude. */
export async function pathfind(op) {
  if (running || !scene) return;
  const { layers, why } = pathfinderLayers();
  if (why) return toast(why);
  const sc = scene, SW = stageEl.clientWidth, SH = stageEl.clientHeight;
  let P;
  try { P = await loadPaper(); } catch (e) { return toast(e.message); }
  if (scene !== sc) return;
  const parts = [];
  for (const L of layers) {
    const b = layerBox(L);
    if (!b) return toast(`${L.art.name || 'A layer'} isn't on the stage at the playhead: move the playhead to where they all show.`);
    const o = layerOutline(L, b, SW);
    let path;
    if (o.groups) path = o.groups.map((g) => toPaper(P, g.subs, b, g.rule)).filter(Boolean).reduce((a, c) => (a ? a.unite(c, { insert: false }) : c), null);
    else path = toPaper(P, o.subs, b);
    if (path) parts.push({ L, path, style: o.style });
  }
  if (parts.length < 2) return toast('Select two or more shapes to combine.');
  const back = parts[0], front = parts[parts.length - 1];
  let res;
  if (op === 'minus') res = parts.slice(1).reduce((a, c) => a.subtract(c.path, { insert: false }), back.path);
  else res = parts.slice(1).reduce((a, c) => a[op](c.path, { insert: false }), back.path);
  const look = op === 'minus' ? back : front; // (Illustrator: the result wears the front shape's look; Minus Front, the back one's)
  const kids = (res.children ? [...res.children] : [res]).filter((c) => c.segments?.length > 1 && Math.abs(c.area) > 0.5);
  if (!kids.length) return toast(op === 'intersect' ? 'They don\'t all overlap: nothing would be left.' : 'Nothing would be left.');
  const bb = res.bounds;
  if (!(bb.width > 0.5 && bb.height > 0.5)) return toast('Nothing would be left.');
  const R = (v) => +v.toFixed(5), X = (x) => R((x - bb.x) / bb.width), Y = (y) => R((y - bb.y) / bb.width);
  const pts = kids.map((c) => c.segments.map((s) => {
    const q = { x: X(s.point.x), y: Y(s.point.y) };
    if (!s.handleIn.isZero()) { q.ix = X(s.point.x + s.handleIn.x); q.iy = Y(s.point.y + s.handleIn.y); }
    if (!s.handleOut.isZero()) { q.ox = X(s.point.x + s.handleOut.x); q.oy = Y(s.point.y + s.handleOut.y); }
    if (!s.handleIn.isZero() && !s.handleOut.isZero() && Math.abs(s.handleIn.normalize().dot(s.handleOut.normalize()) + 1) < 1e-3) q.s = 1;
    return q;
  }));
  const st = look.style, it = { subs: pts.map((_, i) => i), rule: 'evenodd' };
  if (st.fill) { it.fill = st.fill; if (st.fo < 1) it.fo = st.fo; for (const k of GRAD_KEYS) if (k.startsWith('fill') && st[k] !== undefined) it[k] = st[k]; }
  if (st.stroke && st.swPx > 0) {
    it.stroke = st.stroke; it.sw = R((st.swPx / bb.width) * 100);
    if (st.so < 1) it.so = st.so;
    it.cap = st.cap || 'round'; it.join = st.join || 'round';
    if (st.dash) it.dash = st.dash;
    for (const k of GRAD_KEYS) if (k.startsWith('stroke') && st[k] !== undefined) it[k] = st[k];
  } else it.sw = 0;
  if (!it.fill && !it.stroke) it.fill = '#888888';
  const src = look.L.art, label = { unite: 'Unite', minus: 'Minus Front', intersect: 'Intersect', exclude: 'Exclude' }[op];
  const p = { id: uid(), type: 'vector', name: `${label} shape`, pts, cl: pts.map(() => true), items: [it], aspect: R(bb.height / bb.width),
    x: R(bb.center.x / SW), y: R(bb.center.y / SH), w: R(bb.width / SW), rot: 0 };
  for (const k of ['in', 'out', 'opacity', 'blend']) if (src[k] !== undefined && !isAnimated(src, k)) p[k] = structuredClone(src[k]);
  if (src.fx) p.fx = structuredClone(src.fx);
  normPath(p);
  // in where the front-most one was; the originals go
  const keys = new Set(parts.map((x) => x.L.key));
  sc.art = [...sc.art, p];
  placeLayer(sc, 'a:' + p.id, { key: front.L.key, before: true });
  sc.art = sc.art.filter((q) => !keys.has('a:' + q.id));
  sc.layers = (sc.layers || []).filter((k) => !keys.has(k));
  tl.multi.clear(); tl.sel = null; setArtSel(null);
  save(); showArt(sc); renderTimeline(); selectArt(p.id); renderDetail(); drawArtSel();
  toast(`${label}: ${parts.length} shapes made into one (⌘/Ctrl-Z to undo).`);
}
