// Reading an SVG drawing into shapes (Create shapes from vector layer).
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { CHART_TYPES, PALETTE, newChart } from '../charts.js';
import { GAUGE_LOOK, gaugeRange } from '../gauge.js';
import { BLENDS, FONTS_3D, GRADS, LIGHT_TYPES, PRIMS, SHAPES, TRANSITIONS, TRANS_DUR, VX_MAX, VX_PROPS, XPROPS, callOn, gradOf, gradOn, onType, vxKey } from '../shared/catalog.mjs';
import { is3dKind, isObject3d, isRig3d } from './space3d.mjs';
import { modelClips, props3dOf } from './world3d.mjs';
import { $, $$, colour, esc, uid } from './util.mjs';
import { FX_GROUPS, TRANS_GROUPS, TRANS_HELP, cleanLoop, cleanTrans, cleanVector, fxOn, fxProps, hasAnim, isAnimated, isNested, keysOf, mixColour, ptCount, transEnd } from './animation.mjs';
import { nestSettings } from './nested.mjs';
import { reaches } from '../shared/nested.mjs';
import { CAPS, DASHES, ENDS, JOINS, boxOf, gradStops, cornerOf, polyStarAspect, coverWidth, dashKind, madeKind, pathD, pathPoly, pathSegs, roundable, subsOf } from './draw.mjs';
import { ART_MIME, HABITS, applyHabits, elementSubs, habitOn, unOutline } from './svg-paths.mjs';
import { artFiles, artSel, artShown, comp, compositions, laneEds, pen, scene, setArtFiles, setArtListed, setPen } from './state.mjs';
import { remember, settings } from './store.mjs';
import { menuAt, ui } from './lightbox.mjs';
import { save } from './shows.mjs';
import { actors, stageEl, stageFrame } from './stage.mjs';
import { run, running, timelineSpace, typing } from './playback.mjs';
import { canEdit, editorFlush, isLocked, layerOf, palette, r1, rawIn, renderTimeline, sceneIndex, setPlayhead, spanIn, tl, toggleLock } from './timeline.mjs';
import { deleteClip, propControl, propViews, refreshKeySel, selectClip } from './timeline-grid.mjs';
import { lockMany, multiLayers, propsBox, removeMany, renderDetail, selectLayer } from './timeline-select.mjs';
import { PUPPET_MIME, addPuppetToScene, applyPresence, placeLayer, removeLayer } from './layers.mjs';
import { assetEmpty, assetRow, filterAssets, toast } from './scenes-panel.mjs';
import { renderPuppetRows } from './voices.mjs';
import { fileDrag, importFiles, setupLibrary3, setupLibrary4, uploadFiles } from './library.mjs';
import { otherShowsWith, showArtFiles } from './project-assets.mjs';
import { artEls, artFile, artName, artSize, artSizes, fontOptions, openFonts, penEl, sceneLayers, useFont } from './art.mjs';
import { addArt, artLook, drawArtSel, moveLayer, removeArt, selectArt, selectedArt, selectedPuppet, showArt } from './svg-filters.mjs';
import { deleteKeys, fitTextBox, propChanged, saveSoon, selectedKeys, setProp, showLayerNow, stageHit } from './property-edit.mjs';
import { directEdit, directOn, finishPen, inSub, normPath, pathXf, penDraw, penEditHit, penFresh, penShown, penTool, rememberPenStyle, removePoint, restructure, snap45, splitPts, stagePt } from './pen.mjs';
import {
  valueAt,
} from '../app.js';
import { openEffectExplorer } from './effect-explorer.mjs';
import { maskBox } from './masks.mjs';
import { textFxBox } from './text-fx.mjs';
import { fxDropTarget, selectFx, transDropTarget } from './effects-panel.mjs';

// ---- reading an SVG drawing into shapes (Create shapes from vector layer) ----
/** A computed CSS colour, or an SVG paint, as { hex, alpha }, or null for none. url(#gradient): its first stop's colour, and grad: { kind, last, stops
 *  (the colours between, [{ at, color }]), angle } for a gradient of two or more colours. The gradient is made to span the shape: where the file's
 *  starts and ends inside it, a gradientTransform and the stops' opacity are not kept. */
function paintOf(v, root) {
  v = String(v || '').trim();
  if (!v || v === 'none' || v === 'transparent') return null;
  const url = v.match(/url\(\s*["']?#([^"')]+)["']?\s*\)/);
  if (url) {
    const g = root.querySelector('#' + CSS.escape(url[1]));
    if (!g) return null;
    let from = g; // (a gradient can take its stops from another)
    for (let i = 0; i < 8 && from && !from.querySelector('stop'); i++) { const ref = from.getAttribute('href') || from.getAttribute('xlink:href'); from = ref?.startsWith('#') ? root.querySelector('#' + CSS.escape(ref.slice(1))) : null; }
    const stops = from ? [...from.querySelectorAll('stop')].map((st) => {
      const cs = getComputedStyle(st), p = paintOf(cs.stopColor, root), so = parseFloat(cs.stopOpacity), o = String(st.getAttribute('offset') ?? '0').trim();
      return p && { ...p, alpha: p.alpha * (Number.isFinite(so) ? so : 1), at: Math.min(100, Math.max(0, o.endsWith('%') ? parseFloat(o) : parseFloat(o) * 100)) || 0 };
    }).filter(Boolean) : [];
    if (!stops.length) return null;
    const first = stops[0];
    if (stops.length < 2 || stops.every((q) => q.hex === first.hex)) return { hex: first.hex, alpha: first.alpha };
    const last = stops[stops.length - 1], span = last.at - first.at || 100, kind = g.localName === 'radialGradient' ? 'radial' : 'linear';
    const num = (a, d) => { const x = String(g.getAttribute(a) ?? '').trim(); if (!x) return d; return x.endsWith('%') ? parseFloat(x) / 100 : parseFloat(x); };
    const angle = kind === 'linear' ? Math.round((Math.atan2(num('y2', 0) - num('y1', 0), num('x2', 1) - num('x1', 0)) * 180) / Math.PI) || 0 : undefined;
    const grad = { kind, last: last.hex, angle, stops: stops.slice(1, -1).map((q) => ({ at: +(((q.at - first.at) / span) * 100).toFixed(1), color: q.hex })).filter((q) => q.at >= 0 && q.at <= 100).slice(0, 16) };
    return { hex: first.hex, alpha: first.alpha, grad };
  }
  const m = v.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const [r, g, b, a = 1] = m[1].split(/[\s,\/]+/).filter(Boolean).map((x, i) => (i < 3 ? Math.round(parseFloat(x)) : x.endsWith('%') ? parseFloat(x) / 100 : parseFloat(x)));
  if (!(a > 0)) return null;
  return { hex: '#' + [r, g, b].map((c) => Math.max(0, Math.min(255, c || 0)).toString(16).padStart(2, '0')).join(''), alpha: a };
}
/** Read an SVG file's shapes, in px of the drawing at its natural size (W × H). Returns { W, H, shapes: [{ subs, fill, fo, rule, stroke, so, sw, cap, join, dash }], skipped }. */
async function readSvgShapes(f) {
  const text = await (await fetch(f.url)).text();
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), src = doc.documentElement;
  if (src.localName !== 'svg' || doc.querySelector('parsererror')) throw new Error('This file couldn\'t be read as an SVG drawing.');
  for (const nd of src.querySelectorAll('script, foreignObject, iframe, audio, video')) nd.remove(); // (nothing that runs or plays; the server refuses such files anyway)
  for (const nd of [src, ...src.querySelectorAll('*')]) for (const a of [...nd.attributes]) if (/^on/i.test(a.name) || (/href$/i.test(a.name) && !a.value.trim().startsWith('#'))) nd.removeAttribute(a.name);
  const size = await artSize(f), vb = src.viewBox?.baseVal;
  const W = size?.w || vb?.width || 300, H = size?.h || vb?.height || 150;
  src.setAttribute('width', W); src.setAttribute('height', H);
  const host = document.createElement('div'); // in a shadow root, so the drawing's own <style> can't touch the page
  host.style.cssText = 'position:fixed;left:-200000px;top:0;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.appendChild(document.importNode(src, true));
  document.body.appendChild(host);
  try {
    const svg = shadow.firstElementChild, box = svg.getBoundingClientRect(), shapes = [];
    const toRoot = new DOMMatrix().translate(-box.left, -box.top); // (the drawing as it shows, W × H px: its viewBox fitted in as the browser fits it)
    let skipped = 0;
    for (const el of svg.querySelectorAll('*')) {
      if (el.closest('defs, clipPath, mask, symbol, pattern, marker, linearGradient, radialGradient, filter')) continue;
      if (['text', 'image', 'use'].includes(el.localName)) { skipped++; continue; }
      if (!['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'].includes(el.localName)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || !el.getClientRects().length) continue;
      const f1 = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : 1; };
      let op = 1;
      for (let a = el; a && a !== svg.parentNode; a = a.parentElement) op *= f1(getComputedStyle(a).opacity);
      if (!(op > 0)) continue;
      const m = toRoot.multiply(el.getScreenCTM()), k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
      const X = (px, py) => ({ x: m.a * px + m.c * py + m.e, y: m.b * px + m.d * py + m.f });
      const subs = elementSubs(el).map((sp) => ({ closed: sp.closed, pts: sp.pts.map((q) => {
        const o = X(q.x, q.y);
        if (q.ix !== undefined) { const h = X(q.ix, q.iy); o.ix = h.x; o.iy = h.y; }
        if (q.ox !== undefined) { const h = X(q.ox, q.oy); o.ox = h.x; o.oy = h.y; }
        if (q.s) o.s = 1;
        return o;
      }) }));
      if (!subs.length) continue;
      const fill = paintOf(cs.fill, svg), stroke = paintOf(cs.stroke, svg), sw = (parseFloat(cs.strokeWidth) || 0) * k;
      const sh = { subs, rule: cs.fillRule, cap: cs.strokeLinecap, join: cs.strokeLinejoin };
      if (fill) { sh.fill = fill.hex; sh.fo = fill.alpha * f1(cs.fillOpacity) * op; if (fill.grad) sh.fillG = fill.grad; }
      if (stroke && sw > 0) {
        sh.stroke = stroke.hex; sh.so = stroke.alpha * f1(cs.strokeOpacity) * op; sh.sw = sw; if (stroke.grad) sh.strokeG = stroke.grad;
        const da = cs.strokeDasharray && cs.strokeDasharray !== 'none' ? cs.strokeDasharray.split(/[\s,]+/).map(parseFloat).filter(Number.isFinite) : [];
        if (da.some((v) => v > 0)) sh.dash = da.map((v) => +((v * k) / sw).toFixed(3));
      }
      if (sh.fill || sh.stroke) shapes.push(sh);
    }
    return { W, H, shapes, skipped };
  } finally { host.remove(); }
}
/** After Effects' "Create Shapes from Vector Layer": a new layer of editable shapes, made from an SVG drawing in the scene, just in front of it, in the
 *  same place, size, turn and timing (its transform keyframes and effects come too). The drawing itself is kept, switched off (its eye). */
export async function shapesFromVector(id) {
  const sc = scene, orig = sc?.art?.find((q) => q.id === id), f = orig && artFile(orig.file);
  if (!orig || !f || !/\.svg$/i.test(orig.file || '')) return toast('Pick an SVG drawing: shapes are made from vector art.');
  if (running) return;
  let got;
  try { got = await readSvgShapes(f); } catch (e) { return ui.alert(e.message || 'The drawing couldn\'t be read.', 'Create shapes'); }
  if (scene !== sc) return;
  const relined = unOutline(got.shapes);
  if (!got.shapes.length) return ui.alert('No shapes were found in this drawing (only text, pictures or linked parts, which can\'t become shapes).', 'Create shapes');
  const { W, H } = got, R = (v) => +(v / W).toFixed(5), pts = [], cl = [];
  const items = got.shapes.map((sh) => {
    const it = { subs: [] };
    for (const sp of sh.subs) {
      it.subs.push(pts.length);
      cl.push(!!sp.closed);
      pts.push(sp.pts.map((q) => { const o = { x: R(q.x), y: R(q.y) }; if (q.ix !== undefined) { o.ix = R(q.ix); o.iy = R(q.iy); } if (q.ox !== undefined) { o.ox = R(q.ox); o.oy = R(q.oy); } if (q.s) o.s = 1; return o; }));
    }
    if (sh.fill) { it.fill = sh.fill; if (sh.fo < 0.999) it.fo = +sh.fo.toFixed(3); if (sh.rule === 'evenodd') it.rule = 'evenodd'; }
    for (const k of ['fill', 'stroke']) { const g = sh[k + 'G']; if (!g || !sh[k]) continue; it[k + 'Grad'] = g.kind; it[k + '2'] = g.last; if (g.angle !== undefined) it[k + 'Angle'] = g.angle; if (g.stops.length) it[k + 'Stops'] = g.stops; } // (the file's gradients)
    if (sh.stroke) { it.stroke = sh.stroke; it.sw = +((sh.sw / W) * 100).toFixed(4); if (sh.so < 0.999) it.so = +sh.so.toFixed(3); it.cap = sh.cap; it.join = sh.join; if (sh.dash) it.dash = sh.dash; } else it.sw = 0;
    return it;
  });
  const p = { id: uid(), type: 'vector', name: `${artName(orig)} shapes`, pts, cl, items, aspect: +(H / W).toFixed(5) };
  for (const k of ['x', 'y', 'w', 'rot', 'flip', 'opacity', 'scaleY', 'anchor', 'in', 'out', 'hidden', 'blend']) if (orig[k] !== undefined) p[k] = structuredClone(orig[k]);
  for (const k of ['fx', 'trans']) if (orig[k]) p[k] = structuredClone(orig[k]);
  if (orig.anim) { const a = {}; for (const [k, v] of Object.entries(orig.anim)) if (['pos', 'scale', 'scaleY', 'rot', 'opacity'].includes(k) || XPROPS[k]?.fx) a[k] = structuredClone(v); if (Object.keys(a).length) p.anim = a; }
  cleanVector(p);
  normPath(p);
  sc.art = [...sc.art, p];
  placeLayer(sc, 'a:' + p.id, { key: 'a:' + orig.id, before: true });
  orig.off = true;
  save(); showArt(sc); renderTimeline(); selectArt(p.id);
  const n = ptCount(p.pts);
  toast(`Made ${p.items.length} shape${p.items.length > 1 ? 's' : ''} (${n} points) from ${artName(orig)}, in front of it; the drawing is switched off (its eye).${relined ? ` ${relined} outlined stroke${relined > 1 ? 's were' : ' was'} turned back into ${relined > 1 ? 'lines' : 'a line'}.` : ''}${got.skipped ? ` ${got.skipped} part${got.skipped > 1 ? 's' : ''} (text, pictures, linked copies) couldn't become shapes.` : ''}${n > 3000 ? ' It has a lot of points: editing them may be slow.' : ''}`);
}
export const editedPath = () => (pen?.mode === 'edit' ? artShown?.art?.find((q) => q.id === pen.id) : null);
/** The points being edited: the shape at the playhead (kept while a drag is under way, so it can change them). */
export function workPts(p) {
  if (!pen.busy || !pen.work) pen.work = structuredClone(valueAt({ kind: 'art', art: p, item: p }, 'pts', tl.t));
  return pen.work;
}
export function editPoints(id) {
  if (pen?.mode === 'draw') penTool(false);
  const p = artShown?.art?.find((q) => q.id === id), L = p && layerOf(scene, 'a:' + id);
  if (!['path', 'vector'].includes(p?.type) || !canEdit(L)) return;
  if (tl.sel !== 'a:' + id) selectLayer('a:' + id);
  setPen({ mode: 'edit', id, sel: null });
  penShown();
  if (directOn() && editPoints.told) return; // (the Direct selection tool opens one after another: once is enough)
  editPoints.told = true;
  toast('Editing points: drag a point or a handle, click the line to add one, Alt-click a point to make it a corner or smooth. Enter when done.');
}
export function endEditPoints() {
  const p = editedPath();
  setPen(null);
  penShown();
  if (!p) return;
  normPath(p);
  const L = layerOf(scene, 'a:' + p.id);
  if (L) propChanged(L);
  renderArtProps();
}
/** Draw the pen's overlay: the line so far, its points and handles (drawing), or the points of the line being edited. */
export function drawPen() {
  if (!pen) { penEl.innerHTML = ''; return; }
  if (pen.tool === 'pen' && !running && scene && (!editedPath() || tl.sel !== 'a:' + pen.id)) { setPen(penFresh()); penShown(); renderArtProps(); return; } // (the Pen: on what is selected now)
  if (running || !scene || (pen.mode === 'edit' && (!editedPath() || tl.sel !== 'a:' + pen.id))) { const was = pen.mode; setPen(null); penShown(); if (was === 'edit') renderArtProps(); return; }
  const SW = stageEl.clientWidth, SH = stageEl.clientHeight, f = (v) => +v.toFixed(2);
  penEl.setAttribute('viewBox', `0 0 ${SW} ${SH}`);
  let g = '';
  const box = (q, cls) => `<rect class="${cls}" x="${f(q.x - 4)}" y="${f(q.y - 4)}" width="8" height="8"/>`;
  const handle = (a, h) => `<line class="pen-hl" x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(h.x)}" y2="${f(h.y)}"/><circle class="pen-h" cx="${f(h.x)}" cy="${f(h.y)}" r="3.5"/>`;
  if (pen.mode === 'draw') {
    const P = pen.pts, S = (q) => ({ x: q.x * SW, y: q.y * SW });
    if (P.length) g += `<path class="pen-line" d="${pathD(P, pen.closed, SW)}"/>`;
    if (P.length && pen.hover && !pen.drag) { // the next segment, following the pointer
      const a = P[P.length - 1], h = pen.hover;
      g += `<path class="pen-rubber" d="M${f(a.x * SW)} ${f(a.y * SW)} ${a.ox !== undefined ? `Q${f(a.ox * SW)} ${f(a.oy * SW)} ` : 'L'}${f(h.x * SW)} ${f(h.y * SW)}"/>`;
    }
    const last = P[P.length - 1];
    if (last?.ox !== undefined) g += handle(S(last), S({ x: last.ox, y: last.oy })) + (last.ix !== undefined ? handle(S(last), S({ x: last.ix, y: last.iy })) : '');
    P.forEach((q, i) => { g += box(S(q), 'pen-pt' + (i === P.length - 1 ? ' last' : '') + (i === 0 && P.length > 1 && pen.hover && Math.hypot(q.x - pen.hover.x, q.y - pen.hover.y) * SW < 9 ? ' close' : '')); });
  } else {
    const p = editedPath(), xf = pathXf(p), T = (x, y) => xf.to(x, y), subs = subsOf(p, workPts(p)), sel = pen.sel;
    const onStage = (pts) => pts.map((q) => { const a = T(q.x, q.y), o = { x: a.x, y: a.y }; if (q.ix !== undefined) { const h = T(q.ix, q.iy); o.ix = h.x; o.iy = h.y; } if (q.ox !== undefined) { const h = T(q.ox, q.oy); o.ox = h.x; o.oy = h.y; } return o; });
    g += `<path class="pen-line" d="${subs.map((sp) => pathD(onStage(sp.pts), sp.closed, 1)).join(' ')}"/>`;
    // the selected point's handles, and those of its neighbours that shape the segments either side of it
    if (sel && subs[sel.s]) {
      const { pts, closed } = subs[sel.s], n = pts.length, nb = (d) => { const i = sel.i + d; return closed ? (i + n) % n : i >= 0 && i < n ? i : -1; };
      pts.forEach((q, i) => {
        if (![sel.i, nb(1), nb(-1)].includes(i)) return;
        const a = T(q.x, q.y);
        if (q.ix !== undefined && (i === sel.i || i === nb(1))) g += handle(a, T(q.ix, q.iy));
        if (q.ox !== undefined && (i === sel.i || i === nb(-1))) g += handle(a, T(q.ox, q.oy));
      });
    }
    subs.forEach((sp, si) => sp.pts.forEach((q, i) => { g += box(T(q.x, q.y), 'pen-pt' + (sel?.s === si && sel.i === i ? ' sel' : '') + (q.s ? ' smooth' : '')); }));
  }
  penEl.innerHTML = g;
}

// the Assets list: the puppets and the art library (a scene's layers are in the timeline); a selected piece's properties are in the timeline's details
export function renderArtPanel() { renderPuppetRows(); renderArtGrid(); }
/** Make a piece cover the whole stage: centred, upright, as large as the stage needs for its proportions. */
async function fillStage(L) {
  if (!canEdit(L)) return;
  const size = ['shape', 'chart', 'path', 'vector'].includes(L.art.type) ? { w: 1, h: L.art.aspect || 0.6 } : await artSize(artFile(L.art.file));
  setProp(L, 'pos', { x: 0.5, y: 0.5 }); setProp(L, 'rot', 0); setProp(L, 'scale', coverWidth(size));
}
/** A text's or a shape's own settings, at the top of its Properties. They aren't keyframed: the four properties below are. */
/** Which data point a chart calls out: its label, and (bars and lines with several series) all its series or only one. In step with the playhead, as it can be keyframed. */
function callOutSettings(point, series, p, L, round, redraw) {
  const name = (s, n, what) => String(s || '').trim() || `${what} ${n}`, now = () => Math.round(isAnimated(p, 'callPoint') ? valueAt(L, 'callPoint', tl.t) : p.callPoint || 0);
  const add = (sel, list) => sel.replaceChildren(...list.map((text, value) => Object.assign(document.createElement('option'), { value, textContent: text })));
  const names = () => {
    add(point, ['(nothing)', ...(p.labels || []).map((l, i) => name(l, i + 1, 'Row'))]);
    add(series, ['in every series', ...(p.series || []).map((s, i) => `only ${name(s.name, i + 1, 'Series')}`)]);
  };
  const sync = () => { point.value = Math.min(now(), p.labels?.length || 0); series.value = p.callSeries <= p.series?.length ? p.callSeries : 0; series.hidden = round || p.chart === 'stacked' || !(p.series?.length > 1) || !(now() > 0); };
  names(); sync();
  point.onpointerdown = series.onpointerdown = () => { names(); sync(); }; // (the labels and names as they are now)
  point.onchange = () => { if (!canEdit(L)) { sync(); return; } setProp(L, 'callPoint', +point.value); renderArtProps(); renderTimeline(); };
  series.onchange = () => { if (!canEdit(L)) { sync(); return; } if (+series.value) p.callSeries = +series.value; else delete p.callSeries; redraw(); };
  propViews.add({ el: point, sync });
}
/** Row (or series) n of a chart is gone: what it calls out (key: callPoint or callSeries) stays the same one, or is nothing when that was it. */
function callOutWithout(p, key, n) {
  const fix = (v) => (v === n ? 0 : v > n ? v - 1 : v);
  if (p[key]) { p[key] = fix(p[key]); if (!p[key]) delete p[key]; }
  for (const k of p.anim?.[key] || []) k.v = fix(k.v);
}
/** A gauge's own settings: its ends, its coloured regions (a row each), the display, the colours, and how the needle moves. */
function gaugeSettings(slot, p, redraw, can) {
  const q = (id) => $('#' + id, slot);
  const number = (id, k, { min = -1e6, max = 1e6, dflt } = {}) => {
    const inp = q(id);
    inp.value = p[k] ?? dflt ?? '';
    inp.onchange = () => {
      if (!can()) { inp.value = p[k] ?? dflt ?? ''; return; }
      if (inp.value.trim() === '' || !Number.isFinite(+inp.value)) { if (dflt === undefined) delete p[k]; } else p[k] = Math.min(max, Math.max(min, +inp.value));
      inp.value = p[k] ?? dflt ?? '';
      redraw();
    };
  };
  number('mk-gmin', 'min', { dflt: 0 }); number('mk-gmax', 'max', { dflt: 100 }); number('mk-gstep', 'step', { min: 0 });
  number('mk-gdec', 'decimals', { min: 0, max: 3, dflt: 0 }); number('mk-gswing', 'swing', { min: 0, max: 100, dflt: 50 }); number('mk-gbounce', 'bounce', { min: 0, max: 100, dflt: 30 }); number('mk-build', 'build', { min: 0, max: 30, dflt: 1.5 });
  q('mk-gunit').value = p.unit || '';
  q('mk-gunit').oninput = (e) => { if (!can()) return; if (e.target.value.trim()) p.unit = e.target.value; else delete p.unit; redraw(); };
  q('mk-gdigital').onchange = (e) => { if (!can()) { e.target.checked = !e.target.checked; return; } if (e.target.checked) p.digital = true; else delete p.digital; redraw(); renderArtProps(); };
  for (const [id, k] of [['mk-ink', 'ink'], ['mk-gface', 'face'], ['mk-gneedle', 'needleColor'], ['mk-gdcol', 'digitalColor']]) {
    q(id).value = colour(p[k], GAUGE_LOOK[k]);
    q(id).oninput = (e) => { if (!can()) return; p[k] = e.target.value; redraw(); };
  }
  // the regions
  p.zones ||= [];
  const table = document.createElement('table'), head = table.createTHead().insertRow(), body = table.createTBody();
  for (const h of ['', 'From', 'To', 'Label', '']) head.insertCell().textContent = h;
  const box = (value, cls, title, onInput, type = 'text') => { const i = Object.assign(document.createElement('input'), { type, value, className: cls, title, spellcheck: false }); i.oninput = () => { if (can()) { onInput(i.value); redraw(); } }; return i; };
  const btn = (text, title, run, cls = '') => Object.assign(document.createElement('button'), { type: 'button', className: 'ch-btn ' + cls, textContent: text, title, onclick: () => { if (can()) { run(); redraw(); renderArtProps(); } } });
  p.zones.forEach((z, i) => {
    const tr = body.insertRow();
    tr.insertCell().append(box(colour(z.color, '#888888'), 'ch-sw', 'Its colour', (v) => (z.color = v), 'color'));
    for (const k of ['from', 'to']) tr.insertCell().append(box(z[k] ?? 0, 'ch-num', `Where it ${k === 'from' ? 'starts' : 'ends'}`, (v) => { if (v.trim() !== '' && Number.isFinite(+v)) z[k] = +v; }));
    tr.insertCell().append(box(z.label || '', 'ch-label', 'Written along it (empty: none)', (v) => { if (v.trim()) z.label = v; else delete z.label; }));
    tr.insertCell().append(btn('✕', 'Take this region out', () => p.zones.splice(i, 1), 'x'));
  });
  const foot = body.insertRow().insertCell();
  foot.colSpan = 5;
  if (p.zones.length < 20) foot.append(btn('+ Region', 'Add a coloured region, from where the last one ends', () => {
    const [lo, hi] = gaugeRange(p), from = Math.min(hi, Math.max(lo, ...p.zones.map((z) => +z.to || 0)));
    p.zones.push({ from: from < hi ? from : lo, to: hi, color: PALETTE[p.zones.length % PALETTE.length] });
  }));
  $('.ch-data', slot).append(table);
}
/** A chart's own settings, and its data: a small table (labels down the side, a column per series; pie and doughnut use the first). Paste
 *  cells from a spreadsheet into it. Every change redraws the chart at once. */
function chartSettings(slot, p, L) {
  const q = (id) => $('#' + id, slot);
  const redraw = () => { showLayerNow(L); drawArtSel(); saveSoon(); };
  const can = () => canEdit(L);
  q('mk-title').value = p.title || '';
  q('mk-title').oninput = (e) => { if (!can()) return; const v = e.target.value; if (v.trim()) p.title = v; else delete p.title; redraw(); };
  q('mk-title').onchange = () => { $('.art-name b', slot.closest('.art-props')).textContent = artName(p); renderTimeline(); };
  q('mk-chart').onchange = (e) => {
    if (!can()) return;
    const was = p.chart, kind = e.target.value;
    p.chart = kind;
    if (kind === 'gauge' && was !== 'gauge') { // (a dial is round and has its own card and colours; what the chart had is kept for changing back)
      const { title, ...fresh } = newChart('gauge');
      for (const [k, v] of Object.entries(fresh)) if (k === 'aspect' || k === 'ink' || p[k] === undefined) p[k] = v;
      delete p.bg;
    } else if (kind !== 'gauge' && was === 'gauge') {
      const fresh = newChart(kind);
      p.aspect = fresh.aspect; p.bg ||= '#ffffff'; delete p.ink;
      if (!p.labels?.length) { p.labels = fresh.labels; p.series = fresh.series; }
    }
    redraw(); renderArtProps(); renderTimeline();
  };
  if (p.chart === 'gauge') { gaugeSettings(slot, p, redraw, can); return; }
  for (const b of $$('.ch-seg button', slot)) { b.classList.toggle('on', !!b.dataset.d3 === !!p.d3); b.onclick = () => { if (!can()) return; if (b.dataset.d3) p.d3 = true; else delete p.d3; redraw(); renderArtProps(); }; }
  q('mk-values').onchange = (e) => { if (!can()) return; if (e.target.checked) p.values = true; else delete p.values; redraw(); };
  q('mk-legend').onchange = (e) => { if (!can()) return; if (e.target.checked) delete p.legend; else p.legend = false; redraw(); };
  for (const k of ['axis', 'grid']) if (q('mk-' + k)) q('mk-' + k).onchange = (e) => { if (!can()) return; if (e.target.checked) delete p[k]; else p[k] = false; redraw(); };
  q('mk-ink').value = colour(p.ink, '#1d1a17'); q('mk-ink').oninput = (e) => { if (!can()) return; p.ink = e.target.value; redraw(); };
  q('mk-aspect').value = Math.round((p.aspect || 0.62) * 100);
  q('mk-build').value = p.build ?? 1.5;
  q('mk-build').onchange = (e) => { if (!can()) return; p.build = Math.min(30, Math.max(0, +e.target.value || 0)); e.target.value = p.build; saveSoon(); };
  // the data
  const round = p.chart === 'pie' || p.chart === 'doughnut';
  callOutSettings(q('mk-call'), q('mk-call-series'), p, L, round, redraw);
  p.labels ||= []; p.series ||= [{ name: 'Series 1', values: [] }];
  const cols = round ? p.series.slice(0, 1) : p.series;
  const wrap = $('.ch-data', slot);
  const table = document.createElement('table');
  const cell = (value, onInput, cls = '', type = 'text') => { const i = Object.assign(document.createElement('input'), { value: value ?? '', className: cls, type, spellcheck: false }); i.oninput = () => { if (can()) { onInput(i.value); redraw(); } }; return i; };
  const swatch = (value, onInput) => { const i = Object.assign(document.createElement('input'), { type: 'color', className: 'ch-sw', value: colour(value, '#888888') }); i.oninput = () => { if (can()) { onInput(i.value); redraw(); } }; return i; };
  const btn = (text, title, run, cls = '') => Object.assign(document.createElement('button'), { type: 'button', className: 'ch-btn ' + cls, textContent: text, title, onclick: () => { if (can()) { run(); redraw(); renderArtProps(); } } });
  // the header: one column per series, its name and colour
  const head = table.createTHead().insertRow();
  head.insertCell().textContent = round ? '' : 'Label';
  cols.forEach((s, i) => {
    const th = head.insertCell();
    th.append(cell(s.name, (v) => (s.name = v), 'ch-name'));
    if (!round) th.append(swatch(s.color || PALETTE[i % PALETTE.length], (v) => (s.color = v)));
    if (!round && p.series.length > 1) th.append(btn('✕', 'Take this series out', () => { p.series.splice(i, 1); callOutWithout(p, 'callSeries', i + 1); }, 'x'));
  });
  if (!round && p.series.length < 40) head.insertCell().append(btn('+', 'Add a series (a column)', () => p.series.push({ name: `Series ${p.series.length + 1}`, values: p.labels.map(() => 0) })));
  const body = table.createTBody();
  p.labels.forEach((l, j) => {
    const tr = body.insertRow(), td = tr.insertCell();
    if (round) td.append(swatch(p.colors?.[j] || PALETTE[j % PALETTE.length], (v) => { p.colors ||= []; p.colors[j] = v; }));
    td.append(cell(l, (v) => (p.labels[j] = v), 'ch-label'));
    cols.forEach((s) => tr.insertCell().append(cell(s.values?.[j] ?? '', (v) => { s.values ||= []; s.values[j] = v.trim() === '' ? 0 : +v.replace(/[,\s%$£€]/g, '') || 0; }, 'ch-num', 'text')));
    tr.insertCell().append(btn('✕', 'Take this row out', () => { p.labels.splice(j, 1); for (const s of p.series) s.values?.splice(j, 1); p.colors?.splice(j, 1); callOutWithout(p, 'callPoint', j + 1); }, 'x'));
  });
  const foot = body.insertRow().insertCell();
  foot.colSpan = cols.length + 2;
  if (p.labels.length < 40) foot.append(btn('+ Row', 'Add a row (a label and its values)', () => { p.labels.push(round ? `Slice ${p.labels.length + 1}` : `Item ${p.labels.length + 1}`); for (const s of p.series) (s.values ||= []).push(0); }));
  foot.insertAdjacentHTML('beforeend', '<span class="hint ch-tip">Paste cells from a spreadsheet into any box.</span>');
  // pasting a block of cells (tabs between columns, a line per row) fills the table from the box it is pasted in, growing it as needed
  table.addEventListener('paste', (e) => {
    const txt = e.clipboardData?.getData('text/plain') || '';
    if (!/[\t\n]/.test(txt.trim()) || !can()) return;
    e.preventDefault();
    const grid = txt.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((r) => r.split('\t'));
    const td = e.target.closest('td'), tr = td?.parentElement, inHead = tr?.parentElement.tagName === 'THEAD';
    let r0 = inHead ? -1 : [...body.rows].indexOf(tr), c0 = [...tr.cells].indexOf(td) - 1; // c0: -1 is the label column
    grid.forEach((row, i) => row.forEach((v, k) => {
      const r = r0 + i, c = c0 + k;
      if (c >= (round ? 1 : 40) || r >= 40) return;
      while (c >= p.series.length) p.series.push({ name: `Series ${p.series.length + 1}`, values: p.labels.map(() => 0) });
      if (r < 0) { if (c >= 0) p.series[c].name = v.trim(); return; }
      while (r >= p.labels.length) { p.labels.push(''); for (const s of p.series) (s.values ||= []).push(0); }
      if (c < 0) p.labels[r] = v.trim(); else p.series[c].values[r] = +v.replace(/[,\s%$£€]/g, '') || 0;
    }));
    redraw(); renderArtProps();
  });
  wrap.append(table);
}
function madeProps(slot, p, L) {
  if (p.type === 'scene') { nestSettings(slot, p, L, () => { showLayerNow(L); drawArtSel(); save(); renderTimeline(); }); return; }
  const opt = (list, cur) => list.map(([k, label]) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(label)}</option>`).join('');
  slot.innerHTML = p.type === 'text' ? `
    <textarea id="mk-text" rows="2" spellcheck="true" title="The words. Enter starts a new line."></textarea>
    <div class="mk-row"><select id="mk-font" title="Font (More fonts… adds Google Fonts or your own font files)">${opt([...fontOptions(), ['+more', 'More fonts…']], p.font || 'sans')}</select>
      <select id="mk-align" title="Line up the lines">${opt([['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], p.align || 'center')}</select>
      <label class="check"><input type="checkbox" id="mk-bold"${p.bold ? ' checked' : ''}> Bold</label><label class="check"><input type="checkbox" id="mk-italic"${p.italic ? ' checked' : ''}> Italic</label></div>
    <div class="mk-row"><label title="How wide the box is (where the lines wrap), as a percent of its normal width; the letters stay the same size. On the stage, drag the handle on its right edge">Box width <input type="number" id="mk-box" min="5" max="2000" step="1"> %</label>
      <button type="button" class="small" id="mk-fit" title="Make the box just wide enough for the longest line, so nothing wraps">Fit to text</button></div>`
  : p.type === 'chart' && p.chart === 'gauge' ? `
    <div class="mk-row"><select id="mk-chart" title="Kind of chart">${opt(CHART_TYPES, 'gauge')}</select></div>
    <label class="mk-name">Title <input id="mk-title" spellcheck="true" placeholder="(none)"></label>
    <div class="mk-row"><label title="The lower end of the dial">From <input type="number" id="mk-gmin" step="any"></label>
      <label title="The upper end of the dial">to <input type="number" id="mk-gmax" step="any"></label>
      <label title="Written on the dial under the needle, e.g. mph">Unit <input type="text" id="mk-gunit" size="6" placeholder="(none)"></label></div>
    <div class="mk-row"><label title="How far apart the numbers on the dial are (empty: worked out for you)">Numbers every <input type="number" id="mk-gstep" min="0" step="any" placeholder="auto"></label></div>
    <div class="ch-data"></div>
    <div class="mk-row"><label class="check" title="Shows the number on a digital display in the dial as well"><input type="checkbox" id="mk-gdigital"${p.digital ? ' checked' : ''}> Digital display</label>
      <span class="mk-gdig"${p.digital ? '' : ' hidden'}><label title="Digits after the decimal point">Decimals <input type="number" id="mk-gdec" min="0" max="3" step="1"></label>
      <label class="mk-col" title="The colour of the display's digits"><input type="color" id="mk-gdcol"></label></span></div>
    <div class="mk-row"><label class="mk-col" title="The colour of the numbers, marks and words">Text <input type="color" id="mk-ink"></label>
      <label class="mk-col" title="The colour of the dial">Dial <input type="color" id="mk-gface"></label>
      <label class="mk-col" title="The colour of the needle">Needle <input type="color" id="mk-gneedle"></label></div>
    <div class="mk-row"><label title="How long the needle takes to come to rest, when the gauge comes on (it rises from the lower end) and whenever its value changes. 0: it goes there at once">Settles in <input type="number" id="mk-build" min="0" max="30" step="0.1"> s</label>
      <label title="How far the needle swings past the value before it settles: 0 not at all, 100 a lot">Overshoot <input type="number" id="mk-gswing" min="0" max="100" step="5"> %</label></div>
    <div class="mk-row"><label title="How much the needle quivers while the value stays the same, in small irregular jolts as on a road: 0 is perfectly still. You see it while the scene plays, and it goes on when the scene is over, as the puppets do">Bounce <input type="number" id="mk-gbounce" min="0" max="100" step="5"> %</label></div>`
  : p.type === 'chart' ? `
    <div class="mk-row"><select id="mk-chart" title="Kind of chart">${opt(CHART_TYPES, p.chart || 'bar')}</select>
      <span class="ch-seg" title="Flat, or with depth"><button type="button" data-d3="">2D</button><button type="button" data-d3="1">3D</button></span></div>
    <label class="mk-name">Title <input id="mk-title" spellcheck="true" placeholder="(none)"></label>
    <div class="ch-data"></div>
    <div class="mk-row"><label class="check"><input type="checkbox" id="mk-values"${p.values ? ' checked' : ''}> Show values</label>
      <label class="check"><input type="checkbox" id="mk-legend"${p.legend !== false ? ' checked' : ''}> Legend</label></div>${p.chart === 'pie' || p.chart === 'doughnut' ? '' : `
    <div class="mk-row"><label class="check" title="The numbers up the side and the labels along the bottom. Without them the chart fills their room"><input type="checkbox" id="mk-axis"${p.axis !== false ? ' checked' : ''}> Axis labels</label>
      <label class="check" title="The lines behind the chart. The line at zero stays"><input type="checkbox" id="mk-grid"${p.grid !== false ? ' checked' : ''}> Grid lines</label></div>`}
    <div class="mk-row"><label title="Emphasize one data point: its slice pulls out, its bar or point grows, and the others fade back. Set how much under Call-out amount, below: keyframe that from 0 to 100 to call it out at a time, or on a click (just after a click stop)">Call out <select id="mk-call"></select></label>
      <select id="mk-call-series" title="Call out this label in every series, or in only one"></select></div>
    <div class="mk-row"><label class="mk-col" title="The colour of the title, labels and numbers">Text <input type="color" id="mk-ink"></label>
      <label title="Its height, as a percent of its width">Height <input type="number" id="mk-aspect" min="20" max="200" step="1"> %</label></div>
    <div class="mk-row"><label title="When the scene plays, the chart grows in over this many seconds from when it comes on (0: it is there at once). Keyframing Grow, below, times it yourself instead">Grow in over <input type="number" id="mk-build" min="0" max="30" step="0.1"> s</label></div>`
  : p.type === 'vector' ? `
    <div class="mk-row hint" id="mk-vinfo"></div>
    <div class="vx-list props look"></div>`
  : p.type === 'path' ? `
    <div class="mk-row"><label class="check" title="Join the last point to the first"><input type="checkbox" id="mk-closed"${p.closed ? ' checked' : ''}> Closed</label>
</div>
    <div class="mk-row"><label title="Solid, or a pattern of dashes or dots">Style <select id="mk-dash">${opt([...DASHES.map(([k, l]) => [k, l]), ...(dashKind(p) === 'custom' ? [['custom', 'Custom']] : [])], dashKind(p))}</select></label>
      <span class="mk-dashlen"${dashKind(p) === 'solid' ? ' hidden' : ''}><label title="How long each dash is, in line widths (0 with round ends: dots)">Dash <input type="number" id="mk-dashA" min="0" max="200" step="0.5"></label>
      <label title="The gap between dashes, in line widths">Gap <input type="number" id="mk-dashB" min="0" max="200" step="0.5"></label></span></div>
    <div class="mk-row"><label title="How the ends of the line (and of each dash) are drawn">Ends <select id="mk-cap">${opt(CAPS, p.cap || 'round')}</select></label>
      <label title="How the line turns a corner">Corners <select id="mk-join">${opt(JOINS, p.join || 'round')}</select></label></div>
    <div class="mk-row"><label title="What the start of the line wears (it follows the trim)">Start <select id="mk-arrowS">${opt(ENDS, p.arrowS || '')}</select></label>
      <label title="What the end of the line wears (it follows the trim: an arrow that draws itself on)">End <select id="mk-arrowE">${opt(ENDS, p.arrowE || '')}</select></label></div>`
  : `
    <div class="mk-row"><select id="mk-shape" title="Shape">${opt(SHAPES, p.shape || 'rect')}</select>
      <label title="Its height, as a percent of its width. On the stage, drag the handles on its edges to change its width or height alone">Height <input type="number" id="mk-aspect" min="2" max="2000" step="1"> %</label>
      ${p.cornerF && roundable(p) ? '<button type="button" class="small" id="mk-corners" title="Its corners are rounded differently (Direct selection on a corner dot): make them all the Corner radius again">Same corners</button>' : ''}</div>`;
  const q = (id) => $('#' + id, slot);
  if (p.type === 'chart') chartSettings(slot, p, L);
  else if (p.type === 'text') {
    q('mk-text').value = p.text || '';
    q('mk-box').value = Math.round(boxOf(p) * 100);
    q('mk-box').onchange = (e) => { if (!canEdit(L)) return; const b = Math.min(20, Math.max(0.05, (+e.target.value || 100) / 100)); if (Math.abs(b - 1) < 0.005) delete p.box; else p.box = b; e.target.value = Math.round(b * 100); redraw(); };
    q('mk-fit').onclick = () => { fitTextBox(p, L); q('mk-box').value = Math.round(boxOf(p) * 100); };
  } else if (p.type === 'path') pathSettings(slot, p, L);
  else if (p.type === 'vector') vectorSettings(slot, p, L);
  else {
    q('mk-aspect').value = Math.round((p.aspect || 0.6) * 100);
    if (p.shape === 'round' && p.corner === undefined) p.corner = cornerOf(p);
    if (q('mk-corners')) q('mk-corners').onclick = () => { if (!canEdit(L)) return; delete p.cornerF; redraw(); renderArtProps(); }; // (a rounded rectangle from before Corner radius: its radius, to edit)
  }
  const redraw = () => { showLayerNow(L); drawArtSel(); saveSoon(); if (p.type === 'path') rememberPenStyle(p); };
  const relabel = () => { $('.art-name b', slot.closest('.art-props')).textContent = artName(p); renderTimeline(); };
  const set = (k, v) => { if (!canEdit(L)) return; if (v === '' || v === undefined) delete p[k]; else p[k] = v; redraw(); };
  for (const [id, key, read] of [['mk-text', 'text', (e) => e.value], ['mk-align', 'align', (e) => e.value], ['mk-bold', 'bold', (e) => e.checked || ''], ['mk-italic', 'italic', (e) => e.checked || ''],
    ['mk-shape', 'shape', (e) => e.value], ['mk-aspect', 'aspect', (e) => Math.min(20, Math.max(0.02, (+e.value || 60) / 100))]]) {
    const inp = q(id);
    if (!inp) continue;
    inp.addEventListener('input', () => {
      if (key === 'shape' && canEdit(L) && !isAnimated(p, 'corner')) { if (inp.value === 'round' && !(p.corner > 0)) p.corner = cornerOf({ ...p, corner: undefined, shape: 'round' }); else if (inp.value === 'rect' && p.shape === 'round') delete p.corner; }
      if (key === 'shape' && canEdit(L) && (inp.value === 'star' || inp.value === 'polygon')) { // (a star or polygon comes in regular, not stretched to the old box)
        p.aspect = +polyStarAspect(inp.value, inp.value === 'star' ? p.points ?? 5 : p.sides ?? 6).toFixed(4); q('mk-aspect').value = Math.round(p.aspect * 100);
      }
      set(key, read(inp));
    });
    inp.addEventListener('change', () => { relabel(); if (key === 'shape') renderArtProps(); });
  }
  if (q('mk-font')) q('mk-font').onchange = (e) => {
    if (e.target.value === '+more') { e.target.value = p.font || 'sans'; openFonts((fam) => { set('font', fam); renderArtProps(); }); return; }
    set('font', e.target.value); useFont(e.target.value);
  };
  // how it looks: keyframed like the four properties (an optional colour has a tick box: off is none)
  const look = document.createElement('div');
  look.className = 'props look';
  for (const [k, d] of Object.entries(XPROPS)) {
    if (!onType(d, p.type) || d.item !== undefined || (d.d3 && !p.d3) || (d.rect && !roundable(p)) || (d.star && p.shape !== 'star') || (d.poly && p.shape !== 'polygon') || !gradOn(d, p) || !callOn(d, p) || (d.outline && !colour(p.outline) && !isAnimated(p, 'outline') && !isAnimated(p, k))) continue; // (Outline size: while there is an outline; Depth: 3D charts only; Corner radius: rectangles; Points: stars; Sides: polygons; a gradient's colour and angle: while there is one)
    const row = document.createElement('div');
    row.className = 'prop-row' + (d.grad ? ' grad-sub' : '');
    const els = propControl(L, k, { reset: true });
    row.append(...els);
    if (k === 'fill' || k === 'stroke') { // Solid, or a gradient from this colour to a second one (its own rows, below)
      const kind = document.createElement('select');
      kind.className = 'pk-grad';
      kind.title = `${d.label}: one colour, or a gradient from it to a second colour (linear: across, at an angle; radial: out from the middle)`;
      kind.innerHTML = GRADS.map(([v, l]) => `<option value="${v}"${v === gradOf(p, k) ? ' selected' : ''}>${l}</option>`).join('');
      kind.disabled = !colour(p[d.field]) && !isAnimated(p, k);
      kind.onchange = () => {
        if (!canEdit(L)) { kind.value = gradOf(p, k); return; }
        if (kind.value) { p[k + 'Grad'] = kind.value; if (!colour(p[k + '2'])) p[k + '2'] = XPROPS[k + '2'].dflt; } else delete p[k + 'Grad'];
        redraw(); renderArtProps(); renderTimeline();
      };
      els[2].prepend(kind);
    }
    if (d.optional) {
      const on = colour(p[d.field]) || isAnimated(p, k), box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !!on, title: `${d.label}: on or off` });
      els[1].prepend(box);
      row.classList.toggle('off', !on);
      box.onchange = () => {
        if (!canEdit(L)) { box.checked = !box.checked; return; }
        if (box.checked) p[d.field] = d.dflt; else { delete p[d.field]; delete p[k + 'Grad']; if (p.anim) { delete p.anim[k]; if (!Object.keys(p.anim).length) delete p.anim; } }
        redraw(); renderArtProps(); renderTimeline();
      };
    }
    look.appendChild(row);
    if (d.grad && !d.linear) look.appendChild(gradStopsEditor(p, L, d.grad, redraw)); // (after its last colour: the colours between)
  }
  slot.appendChild(look);
}
/** A gradient's colours between its first and last: a bar showing the gradient, with a marker for each (drag it along; click the bar to add one
 *  there), and a row for each (its colour, where it is, remove). k: 'fill' or 'stroke'. */
function gradStopsEditor(p, L, k, redraw) {
  const box = document.createElement('div'), field = k + 'Stops';
  box.className = 'grad-stops';
  const ends = () => [colour(p[k], '#888888'), colour(p[k + '2'], XPROPS[k + '2'].dflt)];
  const all = () => { const [a, b] = ends(); return [{ at: 0, color: a }, ...gradStops(p, k), { at: 100, color: b }]; };
  const colourAt = (at) => { const s = all(), i = Math.max(1, s.findIndex((q) => q.at >= at)), A = s[i - 1], B = s[i]; return mixColour(A.color, B.color, B.at > A.at ? (at - A.at) / (B.at - A.at) : 0); };
  const store = (list) => { if (list.length) p[field] = list.map((q) => ({ at: +(+q.at).toFixed(1), color: q.color })); else delete p[field]; };
  const bar = document.createElement('div');
  bar.className = 'grad-bar';
  bar.title = 'The gradient, first colour to last. Click the bar to add a colour there; drag a marker to move it';
  const paintBar = () => { bar.style.background = `linear-gradient(to right, ${all().map((q) => `${q.color} ${q.at}%`).join(', ')})`; };
  paintBar();
  propViews.add({ el: bar, sync: paintBar }); // (the first or last colour changed)
  const atOf = (e) => { const r = bar.getBoundingClientRect(); return Math.min(100, Math.max(0, ((e.clientX - r.left) / Math.max(1, r.width)) * 100)); };
  bar.onclick = (e) => {
    if (e.target !== bar || !canEdit(L)) return;
    const at = atOf(e);
    store([...gradStops(p, k), { at, color: colourAt(at) }].slice(0, 16)); redraw(); renderArtProps();
  };
  gradStops(p, k).forEach((q, i) => {
    const mark = document.createElement('span');
    mark.className = 'grad-mark';
    Object.assign(mark.style, { left: q.at + '%', background: q.color });
    mark.title = `${q.color} at ${+q.at.toFixed(1)}%: drag to move it`;
    mark.onpointerdown = (e) => {
      if (e.button !== 0 || !canEdit(L)) return;
      e.preventDefault(); mark.setPointerCapture(e.pointerId);
      const list = gradStops(p, k);
      mark.onpointermove = (ev) => { list[i].at = atOf(ev); mark.style.left = list[i].at + '%'; store(list); paintBar(); redraw(); };
      mark.onpointerup = mark.onpointercancel = () => { mark.onpointermove = mark.onpointerup = mark.onpointercancel = null; renderArtProps(); };
    };
    bar.appendChild(mark);
  });
  box.appendChild(bar);
  gradStops(p, k).forEach((q, i) => {
    const row = document.createElement('div');
    row.className = 'grad-stop';
    row.innerHTML = `<input type="color" class="pk-colour" title="This colour"><label title="Where it is, as a percent of the way from the first colour to the last"><input type="number" min="0" max="100" step="1"> %</label><button type="button" class="small" title="Take this colour out">×</button>`;
    const [col, at] = row.querySelectorAll('input'), list = () => gradStops(p, k);
    col.value = q.color; at.value = +q.at.toFixed(1);
    col.oninput = () => { if (!canEdit(L)) return; const l = list(); l[i].color = col.value; store(l); paintBar(); redraw(); };
    col.onchange = () => renderArtProps();
    at.onchange = () => { if (!canEdit(L)) return; const l = list(); l[i].at = Math.min(100, Math.max(0, +at.value || 0)); store(l); redraw(); renderArtProps(); };
    row.querySelector('button').onclick = () => { if (!canEdit(L)) return; store(list().filter((_, j) => j !== i)); redraw(); renderArtProps(); };
    box.appendChild(row);
  });
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'small grad-add'; add.textContent = '+ Colour';
  add.title = 'Add a colour to the gradient, in the middle of its widest stretch (or click the bar where you want it)';
  add.onclick = () => {
    if (!canEdit(L)) return;
    const s = all(); let at = 50, gap = -1;
    for (let i = 1; i < s.length; i++) if (s[i].at - s[i - 1].at > gap) { gap = s[i].at - s[i - 1].at; at = (s[i].at + s[i - 1].at) / 2; }
    store([...gradStops(p, k), { at, color: colourAt(at) }].slice(0, 16)); redraw(); renderArtProps();
  };
  box.appendChild(add);
  return box;
}
/** A 3D layer's own settings: a primitive's shape, 3D text's words and font, a model's animation, the camera's kind, a light's kind and shadows,
 *  how an object takes light and shadows; then its keyframable looks (colour, metal, roughness, depth, bevel, zoom, intensity, cone…). */
function props3dPanel(slot, p, L) {
  const opt = (list, cur) => list.map(([k, label]) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const check = (id, on, label, title) => `<label class="check" title="${esc(title)}"><input type="checkbox" id="${id}"${on ? ' checked' : ''}> ${esc(label)}</label>`;
  const obj = isObject3d(p);
  slot.innerHTML = (p.type === 'prim' ? `<div class="mk-row"><label title="The kind of solid">Shape <select id="k3-shape">${opt(PRIMS, p.shape || 'cube')}</select></label></div>`
    : p.type === 'text3d' ? `<textarea id="k3-text" rows="2" spellcheck="true" title="The words. Enter starts a new line."></textarea>
      <div class="mk-row"><select id="k3-font" title="The typeface of the letters (3D text uses its own fonts)">${opt(FONTS_3D, p.font || 'helvetiker')}</select>${check('k3-bold', p.bold, 'Bold', 'Thicker letters')}</div>`
    : p.type === 'model' ? `<div class="mk-row"><label title="The animation in the model file to play, from when it comes into the scene (it loops)">Animation <select id="k3-clip"><option value="">Loading…</option></select></label>
      <label title="How fast it plays: 1 is as made, 2 twice as fast">Speed <input type="number" id="k3-speed" min="0" max="10" step="0.1"> ×</label></div>`
    : p.type === 'camera' ? `<div class="mk-row"><label title="Two-node: it always aims at its point of interest, so moving it orbits round what it looks at. One-node: it looks where it is turned (X, Y and Z rotation), like a hand-held camera">Kind <select id="k3-aim">${opt([['poi', 'Two-node (aims at a point)'], ['free', 'One-node (free)']], p.aim === 'free' ? 'free' : 'poi')}</select></label></div>
      <p class="hint">The scene is seen through the front-most camera that is in it at the time. Its point of interest at 50, 50, 0 and Position Z at minus its zoom is the stage seen square on.</p>`
    : `<div class="mk-row"><label title="Spot: a cone of light from a point. Point: shines every way from a point, like a bulb. Parallel: from far away in one direction, like the sun. Ambient: lights everything evenly, with no direction or shadows">Kind <select id="k3-light">${opt(LIGHT_TYPES, p.light || 'spot')}</select></label>
      ${(p.light || 'spot') === 'ambient' ? '' : check('k3-shadows', p.shadows, 'Casts shadows', '3D objects cast shadows from this light on each other (puppets and 2D art in 3D are lit, but don\'t cast shadows)')}</div>`)
    + (obj ? `<div class="mk-row">${check('k3-cast', p.castShadow !== false, 'Casts shadows', 'It casts shadows (from lights with Casts shadows on)')}${check('k3-accept', p.acceptShadow !== false, 'Accepts shadows', 'Shadows fall on it')}${check('k3-lit', !p.unlit, 'Accepts lights', 'Lit by the lights; off, it shows its colour flat, unlit')}</div>` : '');
  const q = (id) => $('#' + id, slot), can = () => canEdit(L);
  const redraw = () => { showLayerNow(L); drawArtSel(); saveSoon(); };
  const set = (k, v, again = false) => { if (!can()) return; if (v === undefined || v === '') delete p[k]; else p[k] = v; redraw(); if (again) { renderArtProps(); renderTimeline(); } };
  const relabel = () => { $('.art-name b', slot.closest('.art-props')).textContent = artName(p); renderTimeline(); };
  if (q('k3-shape')) q('k3-shape').onchange = (e) => { set('shape', e.target.value); relabel(); };
  if (q('k3-text')) { q('k3-text').value = p.text || ''; q('k3-text').oninput = (e) => set('text', e.target.value); q('k3-text').onchange = relabel; }
  if (q('k3-font')) q('k3-font').onchange = (e) => set('font', e.target.value);
  if (q('k3-bold')) q('k3-bold').onchange = (e) => set('bold', e.target.checked || undefined);
  if (q('k3-aim')) q('k3-aim').onchange = (e) => set('aim', e.target.value === 'free' ? 'free' : undefined, true);
  if (q('k3-light')) q('k3-light').onchange = (e) => { set('light', e.target.value, true); relabel(); };
  if (q('k3-shadows')) q('k3-shadows').onchange = (e) => set('shadows', e.target.checked || undefined);
  if (q('k3-cast')) q('k3-cast').onchange = (e) => set('castShadow', e.target.checked ? undefined : false);
  if (q('k3-accept')) q('k3-accept').onchange = (e) => set('acceptShadow', e.target.checked ? undefined : false);
  if (q('k3-lit')) q('k3-lit').onchange = (e) => set('unlit', e.target.checked ? undefined : true);
  if (q('k3-speed')) { q('k3-speed').value = p.clipSpeed ?? 1; q('k3-speed').onchange = (e) => { const v = Math.min(10, Math.max(0, +e.target.value || 0)); e.target.value = v; set('clipSpeed', v === 1 ? undefined : v); }; }
  if (q('k3-clip')) modelClips(p.file).then((names) => {
    const sel = q('k3-clip');
    if (!sel) return;
    sel.innerHTML = names.length ? opt([['', 'None (still)'], ...names.map((n, i) => [n, n || `Animation ${i + 1}`])], p.clip === '' ? '' : p.clip ?? names[0]) : '<option value="">None in this file</option>';
    sel.disabled = !names.length;
    sel.onchange = (e) => set('clip', e.target.value);
  });
  // how it looks, keyframed like the four properties
  const look = document.createElement('div');
  look.className = 'props look';
  for (const k of props3dOf(p).filter((k) => !['tx', 'ty', 'tz'].includes(k))) { // (the point of interest is with the transform, under Properties)
    const row = document.createElement('div');
    row.className = 'prop-row';
    row.append(...propControl(L, k, { reset: true }));
    look.appendChild(row);
  }
  if (look.childElementCount) slot.appendChild(look);
}
/** Take one shape out of a group, and the sub-paths only it drew (from its shape and every Path keyframe). */
function removeShape(L, n) {
  const p = L?.art;
  if (!canEdit(L) || !p?.items?.[n]) return;
  if (p.items.length < 2) return toast('This is its only shape: take the layer out of the scene instead.');
  p.items.splice(n, 1);
  if (p.anim) { // (its own keys go; the keys of the shapes after it move down one)
    for (const k of VX_PROPS) {
      delete p.anim[vxKey(k, n)];
      for (let i = n + 1; i <= VX_MAX; i++) { const a = p.anim[vxKey(k, i)]; delete p.anim[vxKey(k, i)]; if (a && i - 1 < VX_MAX) p.anim[vxKey(k, i - 1)] = a; }
    }
    if (!Object.keys(p.anim).length) delete p.anim;
  }
  const used = new Set(p.items.flatMap((it) => it.subs)), map = new Map();
  p.pts.forEach((_, i) => { if (used.has(i)) map.set(i, map.size); });
  const keep = (v) => (isNested(v) && v.length === p.cl.length ? v.filter((_, i) => used.has(i)) : v);
  for (const k of keysOf(p, 'pts')) k.v = keep(k.v);
  p.pts = keep(p.pts); p.cl = p.cl.filter((_, i) => used.has(i));
  for (const it of p.items) it.subs = it.subs.map((i) => map.get(i));
  if (pen?.mode === 'edit' && pen.id === p.id) { pen.sel = null; pen.work = null; }
  normPath(p);
  propChanged(L, { keys: true }); renderArtProps();
}
/** Show which shape a row of the list is, on the stage, while the pointer is over it. */
function flashShape(L, n, on) {
  const svg = artEls.get(L.art.id)?.querySelector('svg');
  if (!svg) return;
  svg.querySelector('.vx-flash')?.remove();
  const it = L.art.items[n];
  if (!on || !it) return;
  const subs = subsOf(L.art, valueAt(L, 'pts', tl.t)), d = it.subs.map((i) => subs[i] && pathD(subs[i].pts, subs[i].closed)).filter(Boolean).join(' ');
  svg.insertAdjacentHTML('beforeend', `<path class="vx-flash" d="${d}" fill="rgba(232,119,34,.25)" stroke="#e87722" stroke-width="2" vector-effect="non-scaling-stroke"/>`);
}
/** Shapes made from a vector layer: each shape's fill, line colour and line width, a row each with a stopwatch (keyframed like the rest), and
 *  its gradients. With more than one shape each has a heading with its number (hover it to see the shape on the stage). */
function vectorSettings(slot, p, L) {
  const q = (id) => $('#' + id, slot), can = () => canEdit(L);
  const redraw = () => { showLayerNow(L); saveSoon(); renderTimeline(); };
  q('mk-vinfo').textContent = `${p.items.length} shape${p.items.length === 1 ? '' : 's'} · ${ptCount(p.pts)} points. Trim and Path keyframes work on every line at once.`;
  const list = $('.vx-list', slot), many = p.items.length > 1;
  p.items.slice(0, VX_MAX).forEach((it, n) => {
    const group = document.createElement('div');
    group.className = 'vx-shape';
    if (many) {
      const head = document.createElement('div');
      head.className = 'fx-head vx-head';
      head.innerHTML = `<b>Shape ${n + 1}</b><button type="button" class="pk-reset fx-x" title="Delete this shape (its points too, in every Path keyframe)">✕</button>`;
      $('.fx-x', head).onclick = () => removeShape(L, n);
      group.appendChild(head);
    }
    for (const k of VX_PROPS) {
      const key = vxKey(k, n), d = XPROPS[key], row = document.createElement('div');
      row.className = 'prop-row';
      const els = propControl(L, key, { label: d.short });
      row.append(...els);
      if (k !== 'sw') {
        const on = !!colour(it[k]) || isAnimated(p, key);
        const kind = document.createElement('select'); // Solid, or a gradient from this colour to a second one (set below)
        kind.className = 'pk-grad';
        kind.title = `${d.short}: one colour, or a gradient from it to a second colour (linear: across, at an angle; radial: out from the middle)`;
        kind.innerHTML = GRADS.map(([v, l]) => `<option value="${v}"${v === gradOf(it, k) ? ' selected' : ''}>${l}</option>`).join('');
        kind.disabled = !on;
        kind.onchange = () => {
          if (!can()) { kind.value = gradOf(it, k); return; }
          if (kind.value) { it[k + 'Grad'] = kind.value; if (!colour(it[k + '2'])) it[k + '2'] = XPROPS[k + '2'].dflt; } else delete it[k + 'Grad'];
          redraw(); renderArtProps();
        };
        els[2].prepend(kind);
        const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: on, title: `${d.short}: on or off` });
        els[1].prepend(box);
        row.classList.toggle('off', !on);
        box.onchange = () => {
          if (!can()) { box.checked = !box.checked; return; }
          if (box.checked) {
            it[k] = k === 'fill' ? '#888888' : '#1d1a17';
            if (k === 'stroke' && !(it.sw > 0) && !isAnimated(p, vxKey('sw', n))) it.sw = 0.5;
          } else { delete it[k]; delete it[k + 'Grad']; if (p.anim) { delete p.anim[key]; if (!Object.keys(p.anim).length) delete p.anim; } }
          redraw(); renderArtProps();
        };
      }
      group.appendChild(row);
    }
    const grads = vxGradients(it, L, redraw);
    if (grads) group.appendChild(grads);
    group.onpointerenter = () => flashShape(L, n, true); group.onpointerleave = () => flashShape(L, n, false);
    list.appendChild(group);
  });
  if (p.items.length > VX_MAX) list.insertAdjacentHTML('beforeend', `<div class="hint">…and ${p.items.length - VX_MAX} more (only the first ${VX_MAX} are listed)</div>`);
}
/** A vector layer's shape's gradients, for its fill and its line where either is one (the kind is picked on its row): the last colour, the
 *  angle, and the colours between (the same editor as a shape's). Not keyframed. Null when it has none. */
function vxGradients(it, L, redraw) {
  const box = document.createElement('div');
  box.className = 'vx-grads';
  for (const [k, label] of [['fill', 'Fill'], ['stroke', 'Line']]) {
    const kind = gradOf(it, k);
    if (!kind || !colour(it[k])) continue;
    const row = document.createElement('div');
    row.className = 'vx-grow';
    row.innerHTML = `<b>${label}</b><label title="The gradient's last colour (the first is the ${label.toLowerCase()} colour above)">to <input type="color" class="pk-colour"></label>`
      + (kind === 'linear' ? `<label title="Which way it runs: 0 is left to right, 90 top to bottom">Angle <input type="number" min="-360" max="360" step="1"> °</label>` : '');
    const to = $('input[type=color]', row), ang = $('input[type=number]', row);
    to.value = colour(it[k + '2'], XPROPS[k + '2'].dflt); to.oninput = () => { if (!canEdit(L)) return; it[k + '2'] = to.value; redraw(); }; to.onchange = () => renderArtProps();
    if (ang) { ang.value = it[k + 'Angle'] ?? XPROPS[k + 'Angle'].dflt; ang.onchange = () => { if (!canEdit(L)) return; it[k + 'Angle'] = Math.min(3600, Math.max(-3600, +ang.value || 0)); redraw(); }; }
    box.appendChild(row);
    box.appendChild(gradStopsEditor(it, L, k, redraw));
  }
  return box.childElementCount ? box : null;
}
/** A drawn line's own settings: its points, closed or open, its dashes, ends, corners and arrowheads. What is set here is what the pen draws next. */
function pathSettings(slot, p, L) {
  const q = (id) => $('#' + id, slot);
  const redraw = () => { showLayerNow(L); drawArtSel(); saveSoon(); rememberPenStyle(p); };
  const can = () => canEdit(L);
  q('mk-closed').onchange = (e) => { if (!can()) return; if (e.target.checked) p.closed = true; else delete p.closed; normPath(p); redraw(); $('.art-name b', slot.closest('.art-props')).textContent = artName(p); renderTimeline(); };
  const dashFields = () => { const d = p.dash || []; q('mk-dashA').value = d[0] ?? 4; q('mk-dashB').value = d[1] ?? 2; $('.mk-dashlen', slot).hidden = !p.dash; };
  dashFields();
  q('mk-dash').onchange = (e) => { if (!can()) return; const d = DASHES.find(([k]) => k === e.target.value)?.[2]; if (d) p.dash = [...d]; else if (e.target.value === 'solid') delete p.dash; dashFields(); redraw(); };
  for (const [id, i] of [['mk-dashA', 0], ['mk-dashB', 1]]) q(id).oninput = (e) => {
    if (!can() || !p.dash) return;
    const v = Math.min(200, Math.max(0, +e.target.value || 0));
    p.dash[i] = v; if (p.dash.length === 4 && i === 1) p.dash[3] = v; // (dash-dot: both gaps)
    q('mk-dash').value = dashKind(p) === 'custom' ? q('mk-dash').value : dashKind(p);
    redraw();
  };
  for (const k of ['cap', 'join', 'arrowS', 'arrowE']) q('mk-' + k).onchange = (e) => { if (!can()) return; if (e.target.value) p[k] = e.target.value; else delete p[k]; redraw(); };
}
export function habitsBox(L) {
  const lane = L.item, det = document.createElement('details');
  det.className = 'props-box habits-box'; det.open = settings.habitsOpen !== false;
  det.innerHTML = `<summary title="How this puppet behaves in this scene. Each puppet in the scene has its own">Behaviour</summary><div class="habits"></div>`;
  det.ontoggle = () => { if (det.open !== (settings.habitsOpen !== false)) remember('habitsOpen', det.open); };
  for (const [k, label, help, dflt] of HABITS) {
    const lab = document.createElement('label');
    lab.className = 'check'; lab.title = help;
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: habitOn(lane, k) });
    box.onchange = () => {
      if (!canEdit(L)) { box.checked = habitOn(lane, k); return; }
      if (box.checked === dflt) delete lane[k]; else lane[k] = box.checked;
      save(); const a = actors.get(L.cast.id); if (a) applyHabits(a, lane);
    };
    lab.append(box, ' ' + label);
    $('.habits', det).appendChild(lab);
  }
  return det;
}

export function effectsBox(L) {
  const p = L.item, det = document.createElement('details');
  det.className = 'props-box fx-box'; det.open = settings.fxOpen !== false;
  det.innerHTML = `<summary title="Transitions in and out, drop shadow, glow, blur and colour changes. Each setting has a stopwatch, like the properties">Effects</summary>
    <div class="fx-trans"></div><div class="props fx-rows"></div>
    <div class="fx-foot"><button type="button" class="small fx-explore" title="Try every effect and transition on this layer, live, before adding one">✨ Explore…</button>
      <label title="How it mixes with what is behind it">Blend <select class="fx-blend">${BLENDS.map(([k, l]) => `<option value="${k}"${(p.blend || '') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>`;
  const rows = $('.fx-rows', det);
  const on = FX_GROUPS.filter(([g]) => fxOn(p, g));
  if (!on.length) rows.innerHTML = '<p class="hint fx-none fx-well-hint">No effects yet. Drag one here from the Effects panel, or onto the layer on the stage or in the timeline.</p>';
  for (const [g, label] of on) {
    const head = document.createElement('div');
    head.className = 'fx-head';
    head.innerHTML = `<b></b><button type="button" class="pk-reset fx-x" title="Take this effect off (and its keyframes)">✕</button>`;
    $('b', head).textContent = label;
    $('.fx-x', head).onclick = () => {
      if (!canEdit(L)) return;
      for (const k of fxProps(g)) { if (p.fx) delete p.fx[k]; if (p.anim) delete p.anim[k]; }
      if (p.fx && !Object.keys(p.fx).length) delete p.fx;
      if (p.anim && !Object.keys(p.anim).length) delete p.anim;
      fxChanged();
    };
    rows.appendChild(head);
    for (const k of fxProps(g)) {
      const row = document.createElement('div');
      row.className = 'prop-row';
      row.append(...propControl(L, k, { reset: true, label: XPROPS[k].label }));
      rows.appendChild(row);
    }
  }
  const fxChanged = () => { showLayerNow(L); drawArtSel(); saveSoon(); if (L.kind === 'art') renderArtProps(); else renderDetail(); renderTimeline(); };
  transRows($('.fx-trans', det), L);
  $('.fx-explore', det).onclick = () => openEffectExplorer({ L });
  if (L.kind === 'art' && (hasAnim(p) || p.loopKeys)) loopRow(det, L);
  fxDropTarget(det, L); // a layer effect dragged from the Effects panel can be dropped anywhere on this box
  $('.fx-blend', det).onchange = (e) => { if (!canEdit(L)) return; if (e.target.value) p.blend = e.target.value; else delete p.blend; showLayerNow(L); saveSoon(); };
  det.ontoggle = () => { if (det.open !== (settings.fxOpen !== false)) remember('fxOpen', det.open); };
  return det;
}
/** Loop its keyframes: from when, and how long one round is. They go on at click stops and after the end of the scene. */
function loopRow(det, L) {
  const p = L.item, row = document.createElement('div'), last = Math.max(0, ...Object.values(p.anim || {}).map((ks) => ks[ks.length - 1]?.t || 0)), first = Math.min(...Object.values(p.anim || {}).map((ks) => ks[0]?.t ?? Infinity));
  row.className = 'fx-foot loop-row';
  row.innerHTML = `<label title="Play its keyframes over and over. They go on while the scene waits at a click stop, and after its end"><input type="checkbox" class="loop-on"> Loop keyframes</label>
    <label title="Where the loop starts, in seconds from the start of the scene">from <input type="number" class="loop-at" min="0" step="0.1"> s</label>
    <label title="How long one round takes. Keyframes after it don't play">every <input type="number" class="loop-dur" min="0.1" step="0.1"> s</label>`;
  const on = $('.loop-on', row), at = $('.loop-at', row), dur = $('.loop-dur', row);
  const show = () => { on.checked = !!p.loopKeys; at.value = p.loopKeys?.at ?? ''; dur.value = p.loopKeys?.dur ?? ''; at.disabled = dur.disabled = !p.loopKeys; };
  const set = (v) => { if (canEdit(L)) { if (v) p.loopKeys = v; else delete p.loopKeys; cleanLoop(p); showLayerNow(L); saveSoon(); } show(); };
  on.onchange = () => { const a = Number.isFinite(first) ? first : 0; set(on.checked ? { at: a, dur: Math.max(0.1, last - a) || 1 } : null); };
  at.onchange = dur.onchange = () => set({ at: parseFloat(at.value) || 0, dur: Math.max(0.1, parseFloat(dur.value) || p.loopKeys.dur) });
  show();
  det.appendChild(row);
}
/** A layer's In and Out transitions, as two wells: drop a transition from the Effects panel on one; click one that is set for its settings. */
function transRows(box, L) {
  const p = L.item;
  box.replaceChildren();
  for (const dir of ['in', 'out']) {
    const x = p.trans?.[dir], well = document.createElement('div');
    well.className = 'fx-well' + (x ? ' set' : '');
    well.dataset.dir = dir;
    const end = dir === 'out' ? transEnd(p, scene) : null;
    well.title = dir === 'in' ? 'How it comes in: plays from its In. Drop a transition here from the Effects panel' : 'How it goes: plays up to its Out (or the end of a scene with a set length). Drop a transition here from the Effects panel';
    well.innerHTML = `<span class="fx-well-dir">${dir === 'in' ? 'In' : 'Out'}</span>${x
      ? `<button type="button" class="fx-well-name" title="Its settings, in this panel"></button><span class="fx-well-dur"></span><button type="button" class="small tr-play" title="See it: the playhead runs through it">▶</button><button type="button" class="pk-reset tr-x" title="Take this transition off">✕</button>`
      : '<span class="fx-well-empty">Drop a transition here</span>'}`;
    if (x) {
      $('.fx-well-name', well).textContent = TRANSITIONS.find(([q]) => q === x.type)[1];
      $('.fx-well-dur', well).textContent = `${x.dur} s`;
      $('.fx-well-name', well).onclick = () => selectFx({ kind: 'trans', key: L.key, dir });
      $('.tr-play', well).onclick = () => previewTrans(L, dir);
      $('.tr-x', well).onclick = () => { if (!canEdit(L) || !p.trans) return; delete p.trans[dir]; cleanTrans(p); showLayerNow(L); applyPresence(); saveSoon(); renderTimeline(); transRows(box, L); };
      if (dir === 'out' && end == null) well.insertAdjacentHTML('beforeend', '<span class="hint">Give it an Out time (or the scene a set length) to play this.</span>');
    }
    transDropTarget(well, L, dir);
    box.appendChild(well);
  }
}
/** Run the playhead through a layer's transition (and its smoke or beam), then back to where it was. */
export function previewTrans(L, dir) {
  const x = L.item.trans?.[dir];
  if (!x || running || !scene) return;
  const start = dir === 'in' ? spanIn(L.item) : (transEnd(L.item, scene) ?? NaN) - x.dur;
  if (!Number.isFinite(start)) return;
  const back = tl.t, len = x.dur + (x.type === 'smoke' ? 0.8 : x.type === 'beam' ? 0.9 : 0.3), t0 = performance.now(), my = (tl.previewing = {});
  const step = () => {
    if (tl.previewing !== my) return;
    const e = (performance.now() - t0) / 1000;
    if (e >= len) { tl.previewing = null; setPlayhead(back); return; }
    setPlayhead(Math.max(0, start - 0.05 + e));
    requestAnimationFrame(step);
  };
  step();
}
/** The selected piece of art, in the Properties panel: when it is in the scene, its properties, flip, front and back. */
export function renderArtProps() {
  const box = $('#art-props');
  const p = scene && artShown === scene && tl.sel === 'a:' + artSel ? selectedArt() : null;
  box.hidden = !p;
  if (!p) { box.innerHTML = ''; return; }
  const L = layerOf(scene, 'a:' + p.id), lock = isLocked(L);
  box.disabled = lock; // (a locked piece's controls are all disabled with it)
  box.innerHTML = `
    <div class="span3 art-name"><b></b></div>
    <div class="span3 lock-note" hidden>🔒 Locked: it can't be changed. Unlock it in the timeline (L).</div>
    <div class="span3 made-slot"></div>
    <label for="tl-in">In</label><input id="tl-in" type="number" step="0.1"><span>s</span>
    <label for="tl-out">Out</label><input id="tl-out" type="number" min="0" step="0.1" placeholder="end"><span>s</span>
    <div class="span3 art-props-slot"></div>
    <div class="span3"><label class="check"><input type="checkbox" id="art-flip"> Flip</label>
      <label class="check" title="Off stage when the scene starts, until a [show …] action brings it in"><input type="checkbox" id="art-hidden"> Starts hidden</label></div>
    <div class="span3">
      <button type="button" id="art-front">To front</button><button type="button" id="art-back">To back</button>
      <button type="button" id="art-fill" title="Cover the whole stage, centred and upright, like a backdrop (To back puts it behind everything)">Fill stage</button>
      <button type="button" id="art-copy" title="Put this piece, where it is, into every scene that doesn't have it">Copy to all scenes</button>
      <button type="button" id="art-shapes" title="Like After Effects' Create Shapes from Vector Layer: a new layer of editable shapes from this drawing, in front of it (this one is switched off, untouched). Then edit and animate its points, trim its lines, recolour it" hidden>Create shapes</button></div>`;
  $('.art-name b', box).textContent = artName(p);
  $('.lock-note', box).hidden = !lock;
  $('.art-props-slot', box).appendChild(propsBox(L));
  if (p.type === 'text') $('.art-props-slot', box).appendChild(textFxBox(L));
  $('.art-props-slot', box).appendChild(effectsBox(L));
  if (!isRig3d(p)) $('.art-props-slot', box).appendChild(maskBox(L));
  if (madeKind(p)) madeProps($('.made-slot', box), p, L); else if (is3dKind(p)) props3dPanel($('.made-slot', box), p, L); else $('.made-slot', box).remove();
  if (is3dKind(p)) { $('#art-flip').closest('label').hidden = isRig3d(p); $('#art-fill').hidden = true; $('#art-copy').hidden = false; }
  if (/\.svg$/i.test(p.file || '')) { $('#art-shapes').hidden = false; $('#art-shapes').onclick = () => shapesFromVector(p.id); }
  if (p.type === 'text' || p.type === 'chart') { $('#art-flip').closest('label').hidden = true; $('#art-fill').hidden = p.type === 'text'; }
  $('#art-flip').checked = !!p.flip;
  $('#tl-in').value = rawIn(p); $('#tl-out').value = p.out > 0 ? +p.out : '';
  const span = () => {
    if (!canEdit(L)) return;
    const a = parseFloat($('#tl-in').value) || 0, o = parseFloat($('#tl-out').value);
    if (a !== 0) p.in = r1(a); else delete p.in;
    if (o > a) p.out = r1(o); else delete p.out;
    save(); renderTimeline(); applyPresence();
  };
  $('#tl-in').onchange = span; $('#tl-out').onchange = span;
  $('#art-flip').onchange = (e) => { if (!canEdit(L)) return; p.flip = e.target.checked; showLayerNow(L); drawArtSel(); saveSoon(); };
  $('#art-hidden').checked = !!p.hidden;
  $('#art-hidden').onchange = (e) => { if (!canEdit(L)) return; if (e.target.checked) p.hidden = true; else delete p.hidden; const el = artEls.get(p.id); if (el) artLook(el, p); saveSoon(); renderTimeline(); };
  $('#art-front').onclick = () => moveLayer('a:' + p.id, 'front');
  $('#art-back').onclick = () => moveLayer('a:' + p.id, 'back');
  $('#art-fill').onclick = () => fillStage(L);
  $('#art-copy').onclick = () => {
    if (!canEdit(L)) return;
    let n = 0;
    for (const sc of comp.scenes) {
      if (sc === scene || (sc.art || []).some((q) => q.id === p.id)) continue;
      if (p.type === 'scene' && reaches(comp.scenes, p.ref, sc.id)) continue; // (it would be inside itself)
      const { in: _in, out: _out, ...rest } = p; // where it is in the scene's time belongs to this scene
      const copy = structuredClone(rest); // (its keyframes are its own in each scene)
      sc.art = [...(sc.art || []), copy]; // the same id: it stays put (or glides) from scene to scene
      const key = 'a:' + p.id, here = sceneLayers(scene).map((L) => L.key);
      sc.layers = sceneLayers(sc).map((L) => L.key).filter((k) => k !== key);
      // the same place in the stack as here: in front of whatever is just behind it in this scene
      const behind = here.slice(0, here.indexOf(key)).reverse().find((k) => sc.layers.includes(k));
      sc.layers.splice(behind ? sc.layers.indexOf(behind) + 1 : 0, 0, key);
      n++;
    }
    save();
    ui.alert(n ? `Added to ${n} more scene${n > 1 ? 's' : ''}. Changing it in one scene doesn't change the others.` : 'Every scene has it already.', 'Copy to all scenes');
  };
}
/** Line drawings for the 3D list (16 × 16, stroked in the text colour). */
const ICONS_3D = {
  cube: '<path d="M8 1.75l5.75 3v6.5L8 14.25l-5.75-3v-6.5z"/><path d="M2.25 4.75L8 7.75l5.75-3M8 7.75v6.5"/>',
  sphere: '<circle cx="8" cy="8" r="6.25"/><ellipse cx="8" cy="8" rx="6.25" ry="2.25"/><path d="M8 1.75c-2 2-2 10.5 0 12.5" opacity=".55"/>',
  cylinder: '<ellipse cx="8" cy="3.75" rx="5" ry="2"/><path d="M3 3.75v8.5c0 1.1 2.24 2 5 2s5-.9 5-2v-8.5"/>',
  cone: '<path d="M8 1.75L3 12.25M8 1.75l5 10.5"/><path d="M3 12.25c0 1.1 2.24 2 5 2s5-.9 5-2"/><path d="M3 12.25c0-1.1 2.24-2 5-2s5 .9 5 2" opacity=".45"/>',
  torus: '<ellipse cx="8" cy="8.5" rx="6.5" ry="4"/><path d="M5 8.25c1.5 1.3 4.5 1.3 6 0M5.75 8.9c1.2-.75 3.3-.75 4.5 0"/>',
  pyramid: '<path d="M8 1.75L1.75 12l4.75 2.25L14.25 11z"/><path d="M8 1.75l-1.5 12.5"/>',
  plane: '<path d="M1.5 11.5l4-5h9l-4 5z"/>',
  text3d: '<path d="M3 3h8v2.5M7 3v10M5 13h4"/><path d="M11 3l2 1.25v2.5M7 13l2 1.25h2" opacity=".55"/>',
  model: '<path d="M8 1.75l5.75 3v6.5L8 14.25l-5.75-3v-6.5z"/><path d="M2.25 4.75L8 7.75l5.75-3M8 7.75v6.5"/><circle cx="8" cy="8" r="1" fill="currentColor"/>',
  camera: '<rect x="1.5" y="4.5" width="9" height="7" rx="1"/><path d="M10.5 7l4-2v6l-4-2"/>',
  light: '<path d="M5.75 10.5a4 4 0 1 1 4.5 0V12h-4.5z"/><path d="M6 14h4"/>',
  ambient: '<circle cx="8" cy="8" r="2.75"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/>',
};
const icon3d = (k) => Object.assign(document.createElement('span'), { className: 'thumb-3d', innerHTML: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" stroke-linecap="round">${ICONS_3D[k]}</svg>` });
const LIGHT_HELP = { spot: 'a cone of light from a point, that casts shadows', point: 'shines every way from a point, like a bulb', parallel: 'from far away in one direction, like the sun', ambient: 'lights everything evenly, with no direction or shadows' };
/** The Assets panel's 3D list: the built-in solids, 3D text, the camera and lights, then this show's models. */
function render3dList() {
  const ul = $('#obj3d-list');
  if (!ul) return;
  ul.innerHTML = '';
  const tip = (what) => `${what}: click to add it to this scene, or drag it onto the stage or the timeline (where it lands on the time line is when it comes in)`;
  const row = (key, name, meta, ico, help) => ul.appendChild(assetRow({ thumb: icon3d(ico), name, meta, title: tip(help), drag: [ART_MIME, key], run: () => addArt(key) }));
  for (const [k, label] of PRIMS) row('3d:prim:' + k, label.replace(/ \(.*\)$/, ''), k === 'plane' ? 'Solid · a floor or wall' : 'Solid', k, `${label}, a solid`);
  row('3d:text3d', '3D text', 'Extruded letters', 'text3d', '3D text: letters with depth');
  row('3d:camera', 'Camera', 'Sees the scene from where it is', 'camera', 'A camera: the scene is seen through it; move it, aim it, zoom it');
  for (const [k, label] of LIGHT_TYPES) row('3d:light:' + k, `${label} light`, 'Light', k === 'ambient' ? 'ambient' : 'light', `${label} light: ${LIGHT_HELP[k]}`);
  const models = showArtFiles().filter((f) => f.kind === 'model');
  ul.appendChild(Object.assign(document.createElement('li'), { className: 'asset-sub', textContent: 'Models' }));
  if (!models.length) ul.appendChild(assetEmpty('No models yet: upload a .glb file (or a .gltf with everything in it).'));
  for (const f of models) ul.appendChild(assetRow({
    thumb: icon3d('model'), name: f.name, meta: `${(f.file.match(/\.(\w+)$/)?.[1] || '').toUpperCase()} · ${Math.max(1, Math.round((f.bytes || 0) / 1024))} KB`,
    title: tip(`${f.name}, a 3D model`) + '. Its animation plays from when it comes in.',
    drag: [ART_MIME, f.file], run: () => addArt(f.file),
    acts: [{ text: '✕', title: 'Delete from this show', cls: 'del', run: () => deleteArtFile(f, 'Delete model') }],
  }));
}
/** Delete a picture, video or model from this show, and take it out of every scene that uses it, after asking. (The file stays if another show has it.) */
async function deleteArtFile(f, title = 'Delete art') {
  const show = comp, uses = show.scenes.filter((s) => (s.art || []).some((p) => p.file === f.file)).length;
  if (show.scenes.some((s) => (s.art || []).some((p) => p.file === f.file && p.locked))) return ui.alert(`"${f.name}" is in a locked layer. Unlock it first (select it in the timeline and press L).`, title);
  const others = otherShowsWith('art', f.file);
  const msg = `Delete "${f.name}" from this show?` + (uses ? ` It's used in ${uses} scene${uses > 1 ? 's' : ''}; it will be taken out of ${uses > 1 ? 'them' : 'it'}.` : '') + (others.length ? ` It stays in ${others.join(', ')}.` : '');
  if (!(await ui.confirm(msg, { title, ok: 'Delete', danger: true }))) return;
  const r = await fetch('/api/art/' + encodeURIComponent(f.file) + '?show=' + encodeURIComponent(show.id), { method: 'DELETE' });
  if (!r.ok) return ui.alert((await r.json().catch(() => ({}))).error || 'Could not delete it.', title);
  for (const s of show.scenes) {
    const gone = (s.art || []).filter((p) => p.file === f.file).map((p) => 'a:' + p.id);
    if (!gone.length) continue;
    s.art = s.art.filter((p) => p.file !== f.file);
    s.layers = (s.layers || []).filter((k) => !gone.includes(k));
  }
  if (uses) save();
  await loadArt();
}
function renderArtGrid() {
  render3dList();
  const ul = $('#art-list');
  ul.innerHTML = '';
  const flat = showArtFiles().filter((f) => f.kind !== 'model'); // (models are in the 3D list)
  if (!flat.length) ul.appendChild(assetEmpty('No art yet: upload a drawing, a photo or a video.'));
  for (const f of flat) {
    const video = f.kind === 'video';
    const thumb = video ? Object.assign(document.createElement('video'), { src: f.url + '#t=0.1', muted: true, loop: true, playsInline: true, preload: 'metadata' }) : Object.assign(document.createElement('img'), { src: f.url, alt: '' });
    const li = assetRow({
      thumb, name: f.name,
      meta: `${(f.file.match(/\.(\w+)$/)?.[1] || '').toUpperCase()}${f.w && f.h ? ` · ${Math.round(f.w)}×${Math.round(f.h)}` : ''}`,
      title: `${f.name}: click to add it to this scene, or drag it onto the stage or the timeline (where it lands on the time line is when it comes in)${video ? '. Hover to see it play.' : ''}`,
      drag: [ART_MIME, f.file], run: () => addArt(f.file),
      acts: [{ text: '▣', title: 'Add to this scene as a backdrop: it fills the stage, at the back', run: () => addArt(f.file, { backdrop: true }) }, { text: '✕', title: 'Delete from this show', cls: 'del', run: () => deleteArtFile(f) }],
    });
    if (video) { // hover to play, like the old background videos
      li.addEventListener('mouseenter', () => thumb.play().catch(() => {}));
      li.addEventListener('mouseleave', () => { thumb.pause(); thumb.currentTime = 0.1; });
    }
    ul.appendChild(li);
  }
  filterAssets();
}
export async function loadArt() {
  try { const r = await fetch('/api/art'); setArtFiles(r.ok ? await r.json() : []); setArtListed(r.ok); } catch { setArtFiles([]); setArtListed(false); }
  for (const f of artFiles) { const d = artSizes.get(f.file); if (d && !(d instanceof Promise) && !f.w) Object.assign(f, d); }
  if (artShown) showArt(artShown);
  renderArtPanel(); renderTimeline();
  palette.render(); laneEds.forEach((x) => x.ed.refresh());
}


/** The wiring this part of the page needs (app.js calls it where this code used to be, so it runs in the same order). */
export function setupSvgImport() {
  penEl.addEventListener('pointermove', (e) => { // the Pen on a shape: + over its line, − over a point
    if (pen?.tool !== 'pen' || pen.mode !== 'edit' || pen.busy) { if (penEl.dataset.hover) penEl.dataset.hover = ''; return; }
    const hit = penEditHit(e);
    penEl.dataset.hover = hit?.kind === 'pt' ? 'remove' : hit ? 'add' : '';
  });
  penEl.addEventListener('pointermove', (e) => { if (pen?.mode === 'draw' && !pen.drag) { const h = stagePt(e), last = pen.pts[pen.pts.length - 1]; pen.hover = e.shiftKey && last ? snap45(last, h) : h; drawPen(); } });
  penEl.addEventListener('pointerleave', () => { if (pen?.mode === 'draw') { pen.hover = null; drawPen(); } });
  penEl.addEventListener('dblclick', (e) => { if (pen?.mode === 'draw') { e.preventDefault(); const P = pen.pts; if (P.length > 2 && Math.hypot(P[P.length - 1].x - P[P.length - 2].x, P[P.length - 1].y - P[P.length - 2].y) * stageEl.clientWidth < 4) P.pop(); finishPen(); } });
  penEl.addEventListener('pointerdown', (e) => {
    if (!pen || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    try { penEl.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ }
    const drag = (move, up) => {
      const mv = (ev) => move(ev), fin = (ev) => { pen && (pen.busy = false); penEl.removeEventListener('pointermove', mv); penEl.removeEventListener('pointerup', fin); penEl.removeEventListener('pointercancel', fin); up?.(ev); };
      penEl.addEventListener('pointermove', mv); penEl.addEventListener('pointerup', fin); penEl.addEventListener('pointercancel', fin);
    };
    const SW = stageEl.clientWidth;
    if (pen.tool === 'pen' && pen.mode === 'edit') { // the Pen on a shape: a point goes, the line gets one (below), anywhere else starts a new shape
      const hit = penEditHit(e), L = layerOf(scene, 'a:' + pen.id);
      if (hit?.kind === 'pt' && !e.altKey) { if (canEdit(L)) removePoint(hit.s, hit.i); penEl.dataset.hover = ''; return; } // (Alt-click: corner or smooth, below)
      if (!hit) { endEditPoints(); setPen(penDraw()); selectArt(null); penShown(); }
    }
    if (pen.mode === 'draw') {
      const P = pen.pts, at = stagePt(e);
      const closing = P.length >= 2 && Math.hypot(P[0].x - at.x, P[0].y - at.y) * SW < 9;
      const pt = closing ? P[0] : e.shiftKey && P.length ? snap45(P[P.length - 1], at) : at;
      if (!closing) P.push(pt);
      pen.drag = true; pen.hover = null;
      const x0 = e.clientX, y0 = e.clientY;
      drag((ev) => { // dragging pulls out the point's handles: out where the pointer is, in mirrored (closing: the first point's, the other way round)
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
        let h = stagePt(ev);
        if (ev.shiftKey) h = snap45(pt, h);
        const m = { x: 2 * pt.x - h.x, y: 2 * pt.y - h.y }, [o, i] = closing ? [m, h] : [h, m];
        Object.assign(pt, { ox: o.x, oy: o.y, ix: i.x, iy: i.y, s: 1 });
        drawPen();
      }, () => { pen.drag = false; if (closing) { pen.closed = true; finishPen(); } else drawPen(); });
      drawPen();
      return;
    }
    // editing points (a line's, or any of a group's sub-paths)
    const p = editedPath(), L = p && layerOf(scene, 'a:' + p.id);
    if (!p || !canEdit(L)) return endEditPoints();
    pen.busy = false;
    const work = workPts(p), subs = subsOf(p, work);
    pen.busy = true; // (until the pointer is let go: the drag changes these points)
    const xf = pathXf(p), r = stageEl.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top;
    const d2 = (q) => Math.hypot(q.x - X, q.y - Y);
    const changed = () => setProp(L, 'pts', work); // (its shape, or with the Path stopwatch on, the keyframe at the playhead)
    const local = (ev) => xf.from(ev.clientX - r.left, ev.clientY - r.top);
    // a handle of the selected point or its neighbours
    const sel = pen.sel && subs[pen.sel.s] ? pen.sel : null;
    if (sel) {
      const { pts, closed } = subs[sel.s], n = pts.length;
      for (const i of [sel.i, (sel.i + 1) % n, (sel.i - 1 + n) % n]) {
        const q = pts[i];
        if (!closed && ((i === 0 && sel.i === n - 1) || (i === n - 1 && sel.i === 0))) continue; // (an open line doesn't wrap round)
        for (const [hx, hy, ox, oy] of [['ix', 'iy', 'ox', 'oy'], ['ox', 'oy', 'ix', 'iy']]) {
          if (q[hx] === undefined || d2(xf.to(q[hx], q[hy])) > 7) continue;
          if (i !== sel.i && !((hx === 'ix' && i === (sel.i + 1) % n) || (hx === 'ox' && i === (sel.i - 1 + n) % n))) continue; // (only the handles that are shown)
          if (e.altKey) delete q.s; // (Alt: the handles go their own ways)
          drag((ev) => {
            const h = local(ev);
            q[hx] = h.x; q[hy] = h.y;
            if (q.s && q[ox] !== undefined) { const len = Math.hypot(q[ox] - q.x, q[oy] - q.y), dl = Math.hypot(h.x - q.x, h.y - q.y) || 1; q[ox] = q.x - ((h.x - q.x) / dl) * len; q[oy] = q.y - ((h.y - q.y) / dl) * len; }
            changed();
          });
          return;
        }
      }
    }
    // a point: select it and drag it (its handles come with it); Alt-click makes it a corner, or smooth
    let hit = null;
    subs.forEach((sp, si) => sp.pts.forEach((q, i) => { const dd = d2(xf.to(q.x, q.y)); if (dd < 7 && (!hit || dd < hit.dd)) hit = { s: si, i, dd }; }));
    if (hit) {
      pen.sel = { s: hit.s, i: hit.i }; drawPen();
      const { pts, closed } = subs[hit.s], n = pts.length, q = pts[hit.i], q0 = { ...q }, a = local(e);
      let moved = false;
      drag((ev) => {
        const b = local(ev), dx = b.x - a.x, dy = b.y - a.y;
        if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
        moved = true;
        q.x = q0.x + dx; q.y = q0.y + dy;
        if (q0.ix !== undefined) { q.ix = q0.ix + dx; q.iy = q0.iy + dy; }
        if (q0.ox !== undefined) { q.ox = q0.ox + dx; q.oy = q0.oy + dy; }
        changed();
      }, () => {
        if (moved || !e.altKey) return;
        if (q.ix !== undefined || q.ox !== undefined) { delete q.ix; delete q.iy; delete q.ox; delete q.oy; delete q.s; }
        else { // smooth: handles along the line through its neighbours, a third of the way to each
          const pv = pts[(hit.i - 1 + n) % n], nx = pts[(hit.i + 1) % n], hasP = closed || hit.i > 0, hasN = closed || hit.i < n - 1;
          const A = hasP ? pv : q, B = hasN ? nx : q, dl = Math.hypot(B.x - A.x, B.y - A.y) || 1, ux = (B.x - A.x) / dl, uy = (B.y - A.y) / dl;
          const li = hasP ? Math.hypot(q.x - pv.x, q.y - pv.y) / 3 : 0, lo = hasN ? Math.hypot(nx.x - q.x, nx.y - q.y) / 3 : 0;
          if (li) { q.ix = q.x - ux * li; q.iy = q.y - uy * li; }
          if (lo) { q.ox = q.x + ux * lo; q.oy = q.y + uy * lo; }
          q.s = 1;
        }
        changed();
      });
      return;
    }
    // the line itself: a new point there (the curve keeps its shape)
    pen.busy = false;
    let best = null;
    subs.forEach((sp, si) => { for (const q of pathPoly(sp.pts, sp.closed)) { const st = xf.to(q.x, q.y), dd = Math.hypot(st.x - X, st.y - Y); if (!best || dd < best.dd) best = { dd, q, si }; } });
    if (best && best.dd < 8 && best.q.t > 0 && best.q.t < 1) { // (in every Path keyframe too, at the same place along that segment)
      const { seg, t } = best.q, sp = subs[best.si];
      pen.sel = { s: best.si, i: pathSegs(sp.pts, sp.closed)[seg].i + 1 };
      restructure(p, inSub(p, best.si, (pts, closed) => splitPts(pts, closed, seg, t))); // (no new keyframe: splitting at the same place in every shape is exact in between, too)
      propChanged(L, { keys: true });
      return;
    }
    endEditPoints(); // (empty stage: done)
    if (directOn()) { // Direct selection: what is under the click instead (another line's points, or picked as with Select)
      const hit = stageHit(e);
      if (!hit) { selectLayer(null); return; }
      if (directEdit(hit)) return;
      selectLayer(hit.art ? 'a:' + hit.art : 'p:' + hit.puppet); // (picked: the overlay this press began on is gone, so a drag starts with the next press)
    }
  });
  document.addEventListener('keydown', (e) => { // the pen's keys come first while it is out
    if (typing(e) || e.metaKey || e.ctrlKey) return;
    if (!pen) {
      if ((e.key === 'p' || e.key === 'P') && !e.altKey && !running && scene && !document.body.classList.contains('presenting')) { e.preventDefault(); penTool(true); }
      return;
    }
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (pen.mode === 'draw') {
      if (e.key === 'Enter') { stop(); finishPen(); }
      else if (e.key === 'Escape') { stop(); if (pen.pts.length) finishPen(); else penTool(false); }
      else if (e.key === 'Backspace' || e.key === 'Delete') { stop(); pen.pts.pop(); drawPen(); }
      else if (e.key === 'p' || e.key === 'P' || e.key === 'v' || e.key === 'V') { stop(); penTool(false); }
      return;
    }
    if (pen.tool === 'pen') { // the Pen on a shape: Enter or Esc lets the shape go (the Pen stays out, to draw), P or V puts the Pen away
      if (e.key === 'Enter' || e.key === 'Escape') { stop(); endEditPoints(); selectArt(null); setPen(penDraw()); penShown(); return; }
      if ('pPvV'.includes(e.key) && e.key.length === 1) { stop(); penTool(false); return; }
    }
    if (e.key === 'Enter' || e.key === 'Escape') { stop(); endEditPoints(); }
    else if ((e.key === 'Backspace' || e.key === 'Delete') && pen.sel !== null) { stop(); removePoint(pen.sel.s, pen.sel.i); }
  }, true);
  $('#btn-pen').onclick = () => penTool();
  new ResizeObserver(() => drawArtSel()).observe(stageEl);
  document.addEventListener('keydown', (e) => {
    if (running || typing(e) || e.metaKey || e.ctrlKey) return;
    if (timelineSpace(e) && scene) { e.preventDefault(); editorFlush(); run(sceneIndex(), { only: true, loop: true }); return; }
    if (tl.keys.size && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); deleteKeys(selectedKeys()); return; } // selected keyframes first
    if (tl.clip && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); deleteClip(tl.clip); return; } // then the selected clip
    if (tl.clip && e.key === 'Escape') { selectClip(null); return; }
    if (tl.keys.size && e.key === 'Escape') { tl.keys.clear(); refreshKeySel(); return; }
    if ((e.key === 'l' || e.key === 'L') && !e.altKey && tl.sel && scene) { e.preventDefault(); toggleLock(layerOf(scene, tl.sel)); return; }
    if (tl.multi.size && scene) { // several layers: L locks or unlocks them, the arrows nudge them, Delete takes them out, Esc lets them go
      const many = multiLayers(), step = e.shiftKey ? 0.02 : 0.004;
      const nudge = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if ((e.key === 'l' || e.key === 'L') && !e.altKey) { e.preventDefault(); lockMany(many, !many.every(isLocked)); }
      else if (nudge) { e.preventDefault(); for (const L of many.filter(canEdit)) { const v = valueAt(L, 'pos', tl.t); setProp(L, 'pos', { x: v.x + nudge[0], y: v.y + nudge[1] }); } }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeMany(many); }
      else if (e.key === 'Escape') selectLayer(null);
      return;
    }
    const p = selectedArt(), pup = p ? null : selectedPuppet();
    if (!p && !pup) return;
    const step = e.shiftKey ? 0.02 : 0.004, L = layerOf(scene, tl.sel);
    const nudge = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!canEdit(L) && e.key !== 'Escape') return; // locked: only Esc (deselect) does anything
    if (nudge && L) { e.preventDefault(); const v = valueAt(L, 'pos', tl.t); setProp(L, 'pos', { x: v.x + nudge[0], y: v.y + nudge[1] }); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (p) removeArt(p.id); else removeLayer(layerOf(scene, tl.sel)); }
    else if (e.key === 'Escape') { if (p) selectArt(null); else selectLayer(null); }
  });
  stageFrame.addEventListener('dragover', (e) => { if (!running && [ART_MIME, PUPPET_MIME, 'Files'].some((m) => e.dataTransfer.types.includes(m))) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; stageFrame.classList.add('art-drop'); } });
  stageFrame.addEventListener('dragleave', (e) => { if (!stageFrame.contains(e.relatedTarget)) stageFrame.classList.remove('art-drop'); });
  stageFrame.addEventListener('drop', (e) => {
    stageFrame.classList.remove('art-drop');
    const file = e.dataTransfer.getData(ART_MIME), who = e.dataTransfer.getData(PUPPET_MIME);
    if (running) return;
    if (fileDrag(e)) { // files from the computer: into the libraries, and into the scene where they were dropped
      e.preventDefault();
      const r = stageEl.getBoundingClientRect();
      importFiles([...e.dataTransfer.files], { x: +((e.clientX - r.left) / r.width).toFixed(4), y: +((e.clientY - r.top) / r.height).toFixed(4) });
      return;
    }
    if (who) { e.preventDefault(); addPuppetToScene(who, { t: tl.t }); return; }
    if (!file) return;
    e.preventDefault();
    const r = stageEl.getBoundingClientRect();
    addArt(file, { x: +((e.clientX - r.left) / r.width).toFixed(4), y: +((e.clientY - r.top) / r.height).toFixed(4) });
  });
  $('#btn-art-upload').onclick = () => $('#art-file').click();
  $('#btn-model-upload').onclick = () => $('#model-file').click();
  $('#art-file').onchange = $('#model-file').onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    const { added, problems } = await uploadFiles(files, 'art');
    if (added.length === 1) addArt(added[0].file);
    if (problems.length) ui.alert(problems.join('\n'), 'Some files were not added');
  };
  setupLibrary3(); // library.mjs
  setupLibrary4(); // library.mjs
}
