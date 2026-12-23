// Drawing the art the editor makes itself: text boxes, shapes, drawn lines and vector shapes, as SVG.
// Moved out of app.js: plain functions and data, no DOM and no editor state, so they can be read and tested on their own.

import { isAnimated } from './animation.mjs';
import { CHART_TYPES } from '../charts.js';
import { SHAPES, XPROPS, gradOf } from '../shared/catalog.mjs';
import { colour } from './util.mjs';

// ---- text and shapes: art the editor draws itself (no file), placed, layered and animated like any other piece ----
// scene.art may also hold
//   { id, type: 'text', text, font, size, color, bold?, italic?, align, outline?, bg?, name?, …the usual x, y, w, rot, in, out, anim… }
//       size: the letters' height as a percent of the box's width, so the text grows and shrinks with the box (scale)
//   { id, type: 'shape', shape, aspect, fill?, stroke?, strokeW, name?, … }
//       fillGrad? / strokeGrad? ('linear' | 'radial'), fill2 / stroke2 (where the gradient ends), fillAngle / strokeAngle (degrees, linear),
//       fillStops? / strokeStops? ([{ at, color }]: more colours between the two, at percents of the way)
//       aspect: height / width; strokeW: the line's width in hundredths of the shape's; corner: a rectangle's corner radius, the same units; no fill / stroke = none
// name: what [show …] / [hide …] call it (without one: the first line of the text, or the shape's name).
/** A text's box width, as a multiple of its scale: where its lines wrap, without changing how big the letters are (p.box, absent = 1). */
export const boxOf = (p) => (p?.type === 'text' && p.box > 0 ? Math.min(20, Math.max(0.05, +p.box)) : 1);
export const madeKind = (p) => (['text', 'shape', 'chart', 'path', 'vector'].includes(p?.type) ? p.type : null);
/** Does a chart grow in by itself when it comes on (while the scene plays)? (Not when its Grow is keyframed: then the keys say.) */
export const growsIn = (p) => p?.type === 'chart' && (p.build ?? 1.5) > 0 && !isAnimated(p, 'grow');
export const madeLabel = (p) => (p.type === 'vector' ? 'Shapes' : p.type === 'path' ? (p.closed ? 'Drawn shape' : 'Line') : p.type === 'chart' ? p.title || `${CHART_TYPES.find(([k]) => k === p.chart)?.[1] || 'Bar'} chart` : p.type === 'text' ? String(p.text || '').split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 32) || 'Text' : SHAPES.find(([k]) => k === p.shape)?.[1] || 'Shape');
/** Does a shape have corners that round (a rectangle; Corner radius)? */
export const roundable = (p) => p?.type === 'shape' && (!p.shape || p.shape === 'rect' || p.shape === 'round');
/** A rectangle's corner radius in hundredths of its width (its line's middle), before it is kept to half its shorter side. A rounded rectangle
 *  made before Corner radius had its own: 18% of its shorter side. */
export const cornerOf = (p) => (p.corner != null && Number.isFinite(+p.corner) ? Math.max(0, +p.corner) : p.shape === 'round' ? +(Math.min(100, 100 * (p.aspect > 0 ? p.aspect : 0.6)) * 0.18).toFixed(2) : 0);
/** Each corner's share of Corner radius, top left, top right, bottom right, bottom left (p.cornerF; absent: all of it). The Direct selection tool
 *  rounds one corner: the largest is then Corner radius, the others a fraction of it, so keyframing Corner radius rounds them all in proportion. */
export const cornerFs = (p) => (Array.isArray(p?.cornerF) && p.cornerF.length === 4 ? p.cornerF.map((f) => Math.min(1, Math.max(0, +f || 0))) : [1, 1, 1, 1]);
/** A fill's or a line's paint (k: 'fill' or 'stroke') in a drawing W × H units: its colour, or a gradient from it to p[k + '2'] (p.fillGrad /
 *  p.strokeGrad: linear, at p[k + 'Angle'] degrees, 0 left to right, 90 top to bottom; or radial, out from the middle). { paint, defs }: paint is
 *  '' for none; defs, the gradient to put in the drawing. Gradients span the drawing's box (x0, y0: its top left), not the line's own, so an open
 *  line works too. p may be a vector layer's shape (one of its items): the same fields, not keyframed. */
let gradN = 0;
/** A gradient's colours between its first (p[k]) and its last (p[k + '2']): p.fillStops / p.strokeStops, [{ at (0-100, percent of the way), color }],
 *  checked and in order. Not keyframed (the first and last colours are). */
export const gradStops = (p, k) => (Array.isArray(p?.[k + 'Stops']) ? p[k + 'Stops'] : [])
  .filter((q) => q && Number.isFinite(+q.at) && colour(q.color)).map((q) => ({ at: Math.min(100, Math.max(0, +q.at)), color: colour(q.color) })).sort((a, b) => a.at - b.at).slice(0, 16);
export function gradPaint(p, k, W, H, x0 = 0, y0 = 0) {
  const c = colour(p[k]), kind = gradOf(p, k);
  if (!c || !kind) return { paint: c || '', defs: '' };
  const c2 = colour(p[k + '2'], XPROPS[k + '2'].dflt), id = `pmg${++gradN}`, f = (v) => +v.toFixed(2);
  const stops = [{ at: 0, color: c }, ...gradStops(p, k), { at: 100, color: c2 }].map((q) => `<stop offset="${+(q.at / 100).toFixed(4)}" stop-color="${q.color}"/>`).join('');
  if (kind === 'radial') return { paint: `url(#${id})`, defs: `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f(x0 + W / 2)}" cy="${f(y0 + H / 2)}" r="${f(Math.max(W, H) / 2)}">${stops}</radialGradient>` };
  const a = ((+(p[k + 'Angle'] ?? XPROPS[k + 'Angle'].dflt) || 0) * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a), L = (Math.abs(W * dx) + Math.abs(H * dy)) / 2;
  return { paint: `url(#${id})`, defs: `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x0 + W / 2 - dx * L)}" y1="${f(y0 + H / 2 - dy * L)}" x2="${f(x0 + W / 2 + dx * L)}" y2="${f(y0 + H / 2 + dy * L)}">${stops}</linearGradient>` };
}
const defsOf = (...ps) => { const d = ps.map((x) => x.defs).join(''); return d ? `<defs>${d}</defs>` : ''; };
/** Does a shape have points or sides to count (a star or a polygon, drawn like Illustrator's Star and Polygon tools)? */
export const polyStar = (p) => p?.type === 'shape' && (p.shape === 'star' || p.shape === 'polygon');
/** A star's or polygon's corners about its middle, at a radius of 1 for its tips (y down): a star has a tip at the top, a polygon a flat bottom
 *  edge, as Illustrator draws them. n: points or sides; inner: a star's inner radius as a share of its outer one. */
export function polyStarPts(shape, n, inner) {
  n = Math.min(100, Math.max(3, Math.round(+n || (shape === 'star' ? 5 : 6))));
  if (shape === 'star') { const r = Math.min(1, Math.max(0.01, inner)); return Array.from({ length: 2 * n }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / n, q = i % 2 ? r : 1; return [q * Math.cos(a), q * Math.sin(a)]; }); }
  return Array.from({ length: n }, (_, i) => { const a = Math.PI / 2 + Math.PI / n + (2 * Math.PI * i) / n; return [Math.cos(a), Math.sin(a)]; });
}
const polyCount = (p) => (p.shape === 'star' ? p.points ?? 5 : p.sides ?? 6);
/** The box round a star's tips or a polygon's corners (its inner points don't move it, so animating Inner radius doesn't either), at a radius of 1:
 *  { x0, y0, w, h }. Its middle is at 0, 0. */
export function polyStarBox(shape, n) {
  const pts = polyStarPts(shape, n, 1).filter((_, i) => shape !== 'star' || i % 2 === 0), xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { x0, y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}
/** The height ÷ width of a star or polygon that isn't stretched. */
export const polyStarAspect = (shape, n) => { const b = polyStarBox(shape, n); return b.h / b.w; };
/** A shape's drawing: an SVG as wide as its box (100 units), as tall as its aspect says. */
export function shapeSvg(p) {
  const W = 100, H = Math.max(2, 100 * (p.aspect > 0 ? p.aspect : 0.6)), gs = gradPaint(p, 'stroke', W, H), gf = gradPaint(p, 'fill', W, H), stroke = gs.paint, fill = gf.paint;
  const sw = stroke ? Math.min(20, Math.max(0, +p.strokeW || 0)) : 0, s = sw / 2;
  const X = (u) => +(s + u * (W - 2 * s)).toFixed(2), Y = (v) => +(s + v * (H - 2 * s)).toFixed(2), P = (u, v) => `${X(u)} ${Y(v)}`;
  const poly = (a) => `<polygon points="${a.map(([u, v]) => X(u) + ',' + Y(v)).join(' ')}"/>`;
  let body;
  switch (p.shape) {
    case 'ellipse': body = `<ellipse cx="${W / 2}" cy="${H / 2}" rx="${W / 2 - s}" ry="${H / 2 - s}"/>`; break;
    case 'triangle': body = poly([[0.5, 0], [1, 1], [0, 1]]); break;
    case 'arrow': body = poly([[0, 0.3], [0.6, 0.3], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.7], [0, 0.7]]); break;
    case 'star': case 'polygon': { // (fitted to the box round its tips: a box as tall as polyStarAspect draws it regular)
      const n = polyCount(p), b = polyStarBox(p.shape, n);
      body = poly(polyStarPts(p.shape, n, (p.inner ?? 40) / 100).map(([x, y]) => [(x - b.x0) / b.w, (y - b.y0) / b.h]));
      break;
    }
    case 'heart': body = `<path d="M${P(0.5, 0.27)} C${P(0.5, 0)} ${P(0, 0)} ${P(0, 0.32)} C${P(0, 0.62)} ${P(0.4, 0.78)} ${P(0.5, 1)} C${P(0.6, 0.78)} ${P(1, 0.62)} ${P(1, 0.32)} C${P(1, 0)} ${P(0.5, 0)} ${P(0.5, 0.27)} Z"/>`; break;
    case 'bubble': {
      const b = 0.76, r = Math.min(W, H * b) * 0.22, ru = r / (W - 2 * s), rv = r / (H - 2 * s);
      body = `<path d="M${P(ru, 0)} L${P(1 - ru, 0)} Q${P(1, 0)} ${P(1, rv)} L${P(1, b - rv)} Q${P(1, b)} ${P(1 - ru, b)} L${P(0.42, b)} L${P(0.2, 1)} L${P(0.27, b)} L${P(ru, b)} Q${P(0, b)} ${P(0, b - rv)} L${P(0, rv)} Q${P(0, 0)} ${P(ru, 0)} Z"/>`;
      break;
    }
    default: {
      const max = (Math.min(W, H) - sw) / 2, R = cornerOf(p), [a, b, c, d] = cornerFs(p).map((f) => +Math.min(R * f, max).toFixed(2));
      if (a === b && b === c && c === d) { body = `<rect x="${s}" y="${s}" width="${+(W - sw).toFixed(2)}" height="${+(H - sw).toFixed(2)}" rx="${a}"/>`; break; }
      const x0 = s, y0 = s, x1 = +(W - s).toFixed(2), y1 = +(H - s).toFixed(2), arc = (r, x, y) => (r > 0 ? ` A${r} ${r} 0 0 1 ${+x.toFixed(2)} ${+y.toFixed(2)}` : ` L${+x.toFixed(2)} ${+y.toFixed(2)}`);
      body = `<path d="M${+(x0 + a).toFixed(2)} ${y0} L${+(x1 - b).toFixed(2)} ${y0}${arc(b, x1, y0 + b)} L${x1} ${+(y1 - c).toFixed(2)}${arc(c, x1 - c, y1)} L${+(x0 + d).toFixed(2)} ${y1}${arc(d, x0, y1 - d)} L${x0} ${+(y0 + a).toFixed(2)}${arc(a, x0 + a, y0)} Z"/>`;
    }
  }
  return `<svg viewBox="0 0 ${W} ${+H.toFixed(2)}" xmlns="http://www.w3.org/2000/svg" fill="${fill || 'none'}" stroke="${stroke || 'none'}" stroke-width="${sw}" stroke-linejoin="round">${defsOf(gf, gs)}${body}</svg>`;
}

// ---- drawn lines (the pen tool): art the editor draws from points, like a shape ----
//   { id, type: 'path', pts: [{ x, y, ix?, iy?, ox?, oy?, s? }], closed?, aspect, stroke?, strokeW, fill?, dash?, cap?, join?, arrowS?, arrowE?,
//     trimStart?, trimEnd?, trimOffset?, dashOffset?, …the usual x, y, w, rot, in, out, anim… }
//   pts: the anchor points in the drawing's box, in widths of the box (x 0 to 1, y 0 to aspect); ix, iy / ox, oy: the handle into and out of a
//   point (absent: none, a corner); s: a smooth point (dragging one handle turns the other with it). strokeW: px on a 1000 px wide stage, whatever
//   the drawing's scale. dash: [dash, gap, …] in line widths (absent: solid). cap: butt | round | square; join: miter | round | bevel;
//   arrowS / arrowE: what the start and the end of the (trimmed) line wear: arrow | tri | dot | bar. Trim start / end / offset: percent of its length.
export const DASHES = [['solid', 'Solid', null], ['dash', 'Dashed', [4, 2]], ['long', 'Long dash', [9, 3]], ['dot', 'Dotted', [0, 2]], ['dashdot', 'Dash-dot', [6, 2, 0, 2]]];
export const CAPS = [['round', 'Round'], ['butt', 'Flat'], ['square', 'Square']];
export const JOINS = [['round', 'Round'], ['miter', 'Sharp'], ['bevel', 'Bevel']];
export const ENDS = [['', 'None'], ['arrow', 'Arrow'], ['tri', 'Triangle'], ['dot', 'Dot'], ['bar', 'Bar']];
export const dashKind = (p) => (!Array.isArray(p.dash) || !p.dash.length ? 'solid' : DASHES.find(([, , d]) => d && d.length === p.dash.length && d.every((v, i) => v === p.dash[i]))?.[0] || 'custom');
/** The segments of a path: [{ i, j, a, b, c, d }] (a cubic from point i to point j; b, c its handles, the anchors themselves where there are none). */
export function pathSegs(pts, closed) {
  const out = [], n = pts?.length || 0;
  for (let i = 0; i < n - 1 + (closed && n > 2 ? 1 : 0); i++) {
    const j = (i + 1) % n, P = pts[i], Q = pts[j];
    out.push({ i, j, a: [P.x, P.y], b: [P.ox ?? P.x, P.oy ?? P.y], c: [Q.ix ?? Q.x, Q.iy ?? Q.y], d: [Q.x, Q.y], line: P.ox === undefined && Q.ix === undefined });
  }
  return out;
}
export const bez = (s, t) => { const u = 1 - t, A = u * u * u, B = 3 * u * u * t, C = 3 * u * t * t, D = t * t * t; return [A * s.a[0] + B * s.b[0] + C * s.c[0] + D * s.d[0], A * s.a[1] + B * s.b[1] + C * s.c[1] + D * s.d[1]]; };
/** The SVG path data, k units to a width of the box. */
export function pathD(pts, closed, k = 100) {
  if (!pts?.length) return '';
  const f = (v) => +(v * k).toFixed(3), segs = pathSegs(pts, closed);
  return `M${f(pts[0].x)} ${f(pts[0].y)}` + segs.map((s) => (s.line ? ` L${f(s.d[0])} ${f(s.d[1])}` : ` C${f(s.b[0])} ${f(s.b[1])} ${f(s.c[0])} ${f(s.c[1])} ${f(s.d[0])} ${f(s.d[1])}`)).join('') + (closed && pts.length > 2 ? ' Z' : '');
}
/** The path as a line of short straight pieces: [{ x, y, l (length so far), seg, t }]. Lengths in widths of the box. */
export function pathPoly(pts, closed) {
  const out = [];
  if (!pts?.length) return out;
  out.push({ x: pts[0].x, y: pts[0].y, l: 0, seg: 0, t: 0 });
  pathSegs(pts, closed).forEach((s, si) => {
    const N = s.line ? 1 : 32;
    for (let k = 1; k <= N; k++) { const [x, y] = bez(s, k / N), q = out[out.length - 1]; out.push({ x, y, l: q.l + Math.hypot(x - q.x, y - q.y), seg: si, t: k / N }); }
  });
  return out;
}
/** Where the line is at a length along it, and which way it goes there (radians). */
export function polyAt(poly, l) {
  let i = 1;
  while (i < poly.length - 1 && poly[i].l < l) i++;
  const a = poly[i - 1], b = poly[i], u = b.l > a.l ? Math.min(1, Math.max(0, (l - a.l) / (b.l - a.l))) : 0;
  let k = i; while (k < poly.length - 1 && Math.hypot(poly[k].x - poly[k - 1].x, poly[k].y - poly[k - 1].y) < 1e-9) k++; // (a direction even at a cusp)
  const p = poly[k - 1], q = poly[k];
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, ang: Math.atan2(q.y - p.y, q.x - p.x) };
}
/** The visible stretches of a line of length L after trimming: [[from, to], …] in path order, and the length where the visible part starts and ends. */
export function trimSpans(L, p) {
  let s = Math.min(100, Math.max(0, p.trimStart ?? 0)), e = Math.min(100, Math.max(0, p.trimEnd ?? 100));
  if (s > e) [s, e] = [e, s];
  if (e - s >= 100 - 1e-6) return { spans: [[0, L]], from: 0, to: L, full: true };
  if (e - s <= 1e-6 || L <= 0) return { spans: [], full: false };
  const a = ((((s + (p.trimOffset || 0)) / 100) % 1) + 1) % 1 * L, b = a + ((e - s) / 100) * L;
  return b <= L + 1e-9 ? { spans: [[a, Math.min(L, b)]], from: a, to: Math.min(L, b) } : { spans: [[0, b - L], [a, L]], from: a, to: b - L };
}
/** One stroked sub-path, trimmed, dashed and with its ends: SVG markup in box units (100 to the box's width). o: { stroke, sw (units), cap, join,
 *  dash (line widths), dashOffset (line widths), trimStart, trimEnd, trimOffset, arrowS, arrowE, so (opacity) }. */
export function strokeSvg(pts, closed, o) {
  const { stroke, sw } = o, cap = CAPS.some(([k]) => k === o.cap) ? o.cap : 'round', join = JOINS.some(([k]) => k === o.join) ? o.join : 'round';
  if (!stroke || !(sw > 0) || !(pts?.length > 1)) return '';
  const d = pathD(pts, closed), op = o.so < 1 ? ` stroke-opacity="${+o.so.toFixed(3)}"` : '';
  const poly = pathPoly(pts.map((q) => ({ ...q, x: q.x * 100, y: q.y * 100, ...(q.ix !== undefined ? { ix: q.ix * 100, iy: q.iy * 100 } : {}), ...(q.ox !== undefined ? { ox: q.ox * 100, oy: q.oy * 100 } : {}) })), closed);
  const L = poly[poly.length - 1].l, tr = trimSpans(L, o);
  // the dashes, in units, as on stretches of the line ([from, to]), and what of them the trim leaves
  let pat = Array.isArray(o.dash) && o.dash.length && o.dash.some((v) => v > 0) ? o.dash.map((v) => Math.max(0, +v || 0) * sw) : null;
  if (pat && cap === 'butt') pat = pat.map((v, i) => (i % 2 === 0 && v === 0 ? sw : v)); // (a dot is a dash with no length: it needs a round or square end to show)
  let on = tr.spans;
  if (pat && tr.spans.length) {
    const per = pat.reduce((a, b) => a + b, 0) * (pat.length % 2 ? 2 : 1), seq = pat.length % 2 ? [...pat, ...pat] : pat;
    const dashes = [];
    let x = -((((o.dashOffset || 0) * sw) % per) + per) % per;
    for (let n = 0; x <= L && n < 20000; n++) { for (let i = 0; i < seq.length; i += 2) { dashes.push([x, x + seq[i]]); x += seq[i] + seq[i + 1]; } }
    on = [];
    for (const [a, b] of tr.spans) for (const [c, e] of dashes) { const lo = Math.max(a, c), hi = Math.min(b, e); if (hi > lo || (c === e && c >= a && c <= b)) on.push([lo, hi]); }
    on.sort((m, n) => m[0] - n[0]);
  }
  let da = '';
  if (!tr.full || pat) {
    if (on.length) { const arr = []; on.forEach(([a, b], i) => arr.push(b - a, (on[i + 1]?.[0] ?? a + 2 * L + 10) - b)); da = ` stroke-dasharray="${arr.map((v) => +v.toFixed(3)).join(' ')}" stroke-dashoffset="${+(-on[0][0]).toFixed(3)}"`; }
    else return ''; // (trimmed away)
  }
  let out = `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${+sw.toFixed(3)}" stroke-linecap="${cap}" stroke-linejoin="${join}"${op}${da}/>`;
  // the ends: an arrow, a triangle, a dot or a bar where the visible part starts and ends
  const end = (kind, at, back) => {
    if (!kind || !ENDS.some(([k]) => k === kind)) return '';
    const q = polyAt(poly, at), ang = q.ang + (back ? Math.PI : 0), z = sw * 3.2, c = Math.cos(ang), s = Math.sin(ang);
    const P = (u, v) => `${+(q.x + u * c - v * s).toFixed(3)},${+(q.y + u * s + v * c).toFixed(3)}`;
    if (kind === 'arrow') return `<polyline points="${P(-z, -z * 0.75)} ${P(0, 0)} ${P(-z, z * 0.75)}" fill="none" stroke="${stroke}" stroke-width="${+sw.toFixed(3)}" stroke-linecap="${cap}" stroke-linejoin="${join}"${op}/>`;
    if (kind === 'tri') return `<polygon points="${P(sw * 0.6, 0)} ${P(-z * 1.1, -z * 0.6)} ${P(-z * 1.1, z * 0.6)}" fill="${stroke}" stroke="${stroke}" stroke-width="${+(sw * 0.4).toFixed(3)}" stroke-linejoin="round"${op}/>`;
    if (kind === 'dot') return `<circle cx="${+q.x.toFixed(3)}" cy="${+q.y.toFixed(3)}" r="${+(sw * 1.6).toFixed(3)}" fill="${stroke}"${op}/>`;
    return `<polyline points="${P(0, -z * 0.8)} ${P(0, z * 0.8)}" fill="none" stroke="${stroke}" stroke-width="${+sw.toFixed(3)}" stroke-linecap="${cap}"${op}/>`;
  };
  if (tr.spans.length) out += end(o.arrowS, tr.from, true) + end(o.arrowE, tr.to, false);
  return out;
}
export const hitW = (w) => (14 * 0.1) / Math.max(1e-4, Math.abs(w) || 1); // (14 px on a 1000 px stage, in box units)
/** A line's drawing: an SVG as wide as its box (100 units), as tall as its aspect says. w: the box's width now, as a fraction of the stage (so the
 *  line is the same thickness at any scale); sw: the line's width in box units instead (thumbnails). */
export function pathSvg(p, { w = p.w, sw: swU, hit = true } = {}) {
  const A = Math.max(0.001, +p.aspect || 0.5), H = 100 * A, gf = gradPaint(p, 'fill', 100, H), gs = gradPaint(p, 'stroke', 100, H), fill = gf.paint, d = pathD(p.pts, p.closed);
  const sw = swU ?? (Math.max(0, +p.strokeW || 0) * 0.1) / Math.max(1e-4, Math.abs(w) || 1);
  let body = defsOf(gf, gs) + (fill ? `<path d="${d}" fill="${fill}" stroke="none"${hit ? ' pointer-events="visibleFill"' : ''}/>` : '');
  body += strokeSvg(p.pts, p.closed, { ...p, stroke: gs.paint, sw });
  if (hit) body += `<path d="${d}" fill="none" stroke="transparent" stroke-width="${+Math.max(sw, hitW(w)).toFixed(3)}" pointer-events="stroke"/>`; // (a line is picked by its line, not its box)
  return `<svg viewBox="0 0 100 ${+H.toFixed(3)}" xmlns="http://www.w3.org/2000/svg" pointer-events="none">${body}</svg>`;
}

// ---- shapes made from a vector layer (an SVG drawing): one layer, many shapes, like an After Effects shape layer made from an Illustrator file ----
//   { id, type: 'vector', pts: [[points], …] (one list per sub-path, as a line's pts), cl: [closed?, …], items: [{ subs: [sub-path indices], fill?,
//     fo? (fill opacity), rule? ('evenodd'), stroke?, so?, sw (line width in box units: 100 = the box's width; it scales with the layer), cap?, join?,
//     dash? (line widths), and a fill's or a line's gradient as a shape's or a line's has (fillGrad, fill2, fillAngle, fillStops; strokeGrad…:
//     spanning that shape's own box, not keyframed) }, …] back to front, aspect, trimStart?, trimEnd?, trimOffset?, dashOffset?, …the usual x, y, w, rot, in, out, anim… }
//   Its Path property (anim.pts) keys a whole set of sub-paths; trim applies to every stroked sub-path at once.
/** A line's or a group's points as a list of sub-paths [{ pts, closed }]. v: a value of its Path property (the shape at some time). */
export const subsOf = (p, v = p.pts) => (p.type === 'vector' ? (v || []).map((pts, i) => ({ pts, closed: !!p.cl?.[i] })) : [{ pts: v || [], closed: !!p.closed }]);
export const fromSubs = (p, subs) => (p.type === 'vector' ? subs.map((s) => s.pts) : subs[0].pts);
/** The box a vector layer's shape's gradients span: round its own sub-paths, in box units (only worked out when it has a gradient). */
function gradBox(it, ss) {
  if (!gradOf(it, 'fill') && !gradOf(it, 'stroke')) return { x: 0, y: 0, w: 0, h: 0 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of ss) for (const q of pathPoly(s.pts, s.closed)) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
  return { x: x0 * 100, y: y0 * 100, w: Math.max(0.01, (x1 - x0) * 100), h: Math.max(0.01, (y1 - y0) * 100) };
}
export function vectorSvg(p, { w = p.w, hit = true, thumb = false } = {}) {
  const A = Math.max(0.001, +p.aspect || 0.5), H = 100 * A, subs = subsOf(p);
  let body = '';
  for (const it of p.items || []) {
    const ss = (it.subs || []).map((i) => subs[i]).filter((s) => s?.pts.length);
    if (!ss.length) continue;
    const d = ss.map((s) => pathD(s.pts, s.closed)).join(' '), bb = gradBox(it, ss), gf = gradPaint(it, 'fill', bb.w, bb.h, bb.x, bb.y), gs = gradPaint(it, 'stroke', bb.w, bb.h, bb.x, bb.y), fill = gf.paint, stroke = gs.paint;
    body += defsOf(gf, gs);
    if (fill) body += `<path d="${d}" fill="${fill}" fill-rule="${it.rule === 'evenodd' ? 'evenodd' : 'nonzero'}"${it.fo < 1 ? ` fill-opacity="${+it.fo.toFixed(3)}"` : ''} stroke="none"${hit ? ' pointer-events="visibleFill"' : ''}/>`;
    if (stroke && it.sw > 0) for (const s of ss) body += strokeSvg(s.pts, s.closed, { ...(thumb ? {} : p), stroke, sw: thumb ? Math.max(it.sw, 3) : it.sw, cap: it.cap || 'butt', join: it.join || 'miter', dash: thumb ? null : it.dash, so: it.so });
    if (hit) body += `<path d="${d}" fill="none" stroke="transparent" stroke-width="${+Math.max(it.sw || 0, hitW(w)).toFixed(3)}" pointer-events="stroke"/>`;
  }
  return `<svg viewBox="0 0 100 ${+H.toFixed(3)}" xmlns="http://www.w3.org/2000/svg" pointer-events="none">${body}</svg>`;
}

// ---- fonts: the six built in, and the ones in fonts/ (added from Google Fonts, or uploaded). A text's font is a built-in key or 'f:<family>'.
export const FONT_FALLBACK = { Serif: 'Georgia, serif', Handwriting: 'cursive', Monospace: 'monospace' };
/** Width (a fraction of the stage's) that makes a picture of this proportion cover the stage (aspect: its width / height), centred and upright. */
export const coverWidth = (size, aspect = 16 / 9) => +Math.max(1, (size ? size.w / size.h : 16 / 9) / aspect).toFixed(4);
