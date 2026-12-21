// Reading SVG path data and outlines (for Create shapes from vector layer).
// Moved out of app.js: plain functions and data, no DOM and no editor state, so they can be read and tested on their own.

import { pathPoly, polyAt } from './draw.mjs';

// ---- reading an SVG drawing into shapes (Create shapes from vector layer) ----
/** SVG path data as sub-paths of anchor points with handles ([{ pts, closed }]): lines, cubic and quadratic curves and arcs, absolute or relative. */
export function parsePathD(d) {
  const toks = String(d || '').match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g) || [];
  const subs = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cur = null, lc = null, lq = null;
  const isCmd = (t) => /^[A-Za-z]$/.test(t);
  const num = () => { const t = toks[i++]; return t === undefined || isCmd(t) ? NaN : +t; };
  const flag = () => { const t = toks[i]; if (t && t.length > 1 && /^[01]/.test(t)) { toks[i] = t.slice(1); return +t[0]; } i++; return +t; }; // ("a1 1 0 01 2 2": flags run together)
  const start = (nx, ny) => { cur = { pts: [{ x: nx, y: ny }], closed: false }; subs.push(cur); x = sx = nx; y = sy = ny; };
  const last = () => cur.pts[cur.pts.length - 1];
  const lineTo = (nx, ny) => { if (!cur) start(x, y); cur.pts.push({ x: nx, y: ny }); x = nx; y = ny; };
  const cubic = (x1, y1, x2, y2, nx, ny) => { if (!cur) start(x, y); Object.assign(last(), { ox: x1, oy: y1 }); cur.pts.push({ x: nx, y: ny, ix: x2, iy: y2 }); x = nx; y = ny; };
  const quad = (qx, qy, nx, ny) => cubic(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny);
  const arc = (rx, ry, phi, fa, fs, x2, y2) => { // (the SVG spec's endpoint-to-centre conversion, then a cubic for each quarter turn at most)
    const x1 = x, y1 = y;
    rx = Math.abs(rx); ry = Math.abs(ry);
    if (!rx || !ry || (x1 === x2 && y1 === y2)) { lineTo(x2, y2); return; }
    const t = (phi * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = c * dx + s * dy, yp = -s * dx + c * dy;
    const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    const sign = fa === fs ? -1 : 1, num2 = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp, den = rx * rx * yp * yp + ry * ry * xp * xp;
    const co = sign * Math.sqrt(Math.max(0, num2 / den)), cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
    const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
    const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const th1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
    let dth = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
    if (!fs && dth > 0) dth -= 2 * Math.PI; else if (fs && dth < 0) dth += 2 * Math.PI;
    const n = Math.ceil(Math.abs(dth) / (Math.PI / 2) - 1e-9), step = dth / n, k = (4 / 3) * Math.tan(step / 4);
    const P = (a) => [cx + rx * Math.cos(a) * c - ry * Math.sin(a) * s, cy + rx * Math.cos(a) * s + ry * Math.sin(a) * c];
    const D = (a) => [-rx * Math.sin(a) * c - ry * Math.cos(a) * s, -rx * Math.sin(a) * s + ry * Math.cos(a) * c];
    for (let j = 0; j < n; j++) {
      const a0 = th1 + j * step, a1 = a0 + step, [p0x, p0y] = P(a0), [p1x, p1y] = P(a1), [d0x, d0y] = D(a0), [d1x, d1y] = D(a1);
      cubic(p0x + k * d0x, p0y + k * d0y, p1x - k * d1x, p1y - k * d1y, j === n - 1 ? x2 : p1x, j === n - 1 ? y2 : p1y);
    }
  };
  let guard = 0;
  while (i < toks.length && guard++ < 1e6) {
    if (isCmd(toks[i])) cmd = toks[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    const at = i;
    switch (C) {
      case 'M': { const a = num() + ox, b = num() + oy; if (Number.isFinite(a + b)) start(a, b); cmd = rel ? 'l' : 'L'; lc = lq = null; break; }
      case 'L': { const a = num() + ox, b = num() + oy; if (Number.isFinite(a + b)) lineTo(a, b); lc = lq = null; break; }
      case 'H': { const a = num() + ox; if (Number.isFinite(a)) lineTo(a, y); lc = lq = null; break; }
      case 'V': { const b = num() + oy; if (Number.isFinite(b)) lineTo(x, b); lc = lq = null; break; }
      case 'C': { const v = [num() + ox, num() + oy, num() + ox, num() + oy, num() + ox, num() + oy]; if (v.every(Number.isFinite)) { cubic(...v); lc = [v[2], v[3]]; } lq = null; break; }
      case 'S': { const r = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y], v = [num() + ox, num() + oy, num() + ox, num() + oy]; if (v.every(Number.isFinite)) { cubic(r[0], r[1], ...v); lc = [v[0], v[1]]; } lq = null; break; }
      case 'Q': { const v = [num() + ox, num() + oy, num() + ox, num() + oy]; if (v.every(Number.isFinite)) { quad(...v); lq = [v[0], v[1]]; } lc = null; break; }
      case 'T': { const q = lq ? [2 * x - lq[0], 2 * y - lq[1]] : [x, y], v = [num() + ox, num() + oy]; if (v.every(Number.isFinite)) { quad(q[0], q[1], ...v); lq = q; } lc = null; break; }
      case 'A': { const rx = num(), ry = num(), phi = num(), fa = flag(), fs = flag(), a = num() + ox, b = num() + oy; if ([rx, ry, phi, fa, fs, a, b].every(Number.isFinite)) arc(rx, ry, phi, fa, fs, a, b); lc = lq = null; break; }
      case 'Z': {
        if (cur) {
          cur.closed = true;
          const f = cur.pts[0], l = last();
          if (cur.pts.length > 1 && Math.hypot(l.x - f.x, l.y - f.y) < 1e-6) { if (l.ix !== undefined) { f.ix = l.ix; f.iy = l.iy; } cur.pts.pop(); } // (the last point is the first: one point)
        }
        x = sx; y = sy; cur = null; cmd = ''; lc = lq = null; break;
      }
      default: i++;
    }
    if (i === at && C !== 'Z') i++; // (junk: move on)
  }
  return subs.filter((s) => s.pts.length > 1 || (s.pts.length === 1 && s.closed));
}
export const KAPPA = 0.5522847498;
/** An SVG element's outline as sub-paths, in its own units. */
export function elementSubs(el) {
  const n = (a) => el[a]?.baseVal?.value ?? (+el.getAttribute(a) || 0);
  const ellipse = (cx, cy, rx, ry) => {
    const kx = rx * KAPPA, ky = ry * KAPPA;
    return [{ closed: true, pts: [
      { x: cx + rx, y: cy, ix: cx + rx, iy: cy - ky, ox: cx + rx, oy: cy + ky, s: 1 }, { x: cx, y: cy + ry, ix: cx + kx, iy: cy + ry, ox: cx - kx, oy: cy + ry, s: 1 },
      { x: cx - rx, y: cy, ix: cx - rx, iy: cy + ky, ox: cx - rx, oy: cy - ky, s: 1 }, { x: cx, y: cy - ry, ix: cx - kx, iy: cy - ry, ox: cx + kx, oy: cy - ry, s: 1 }] }];
  };
  switch (el.localName) {
    case 'path': return parsePathD(el.getAttribute('d'));
    case 'circle': { const r = n('r'); return r > 0 ? ellipse(n('cx'), n('cy'), r, r) : []; }
    case 'ellipse': { const rx = n('rx'), ry = n('ry'); return rx > 0 && ry > 0 ? ellipse(n('cx'), n('cy'), rx, ry) : []; }
    case 'line': return [{ closed: false, pts: [{ x: n('x1'), y: n('y1') }, { x: n('x2'), y: n('y2') }] }];
    case 'polyline': case 'polygon': {
      const pts = [...(el.points || [])].map((q) => ({ x: q.x, y: q.y }));
      return pts.length > 1 ? [{ closed: el.localName === 'polygon', pts }] : [];
    }
    case 'rect': {
      const x = n('x'), y = n('y'), w = n('width'), h = n('height');
      if (!(w > 0 && h > 0)) return [];
      let rx = el.hasAttribute('rx') ? n('rx') : el.hasAttribute('ry') ? n('ry') : 0, ry = el.hasAttribute('ry') ? n('ry') : rx;
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      if (!(rx > 0 && ry > 0)) return [{ closed: true, pts: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] }];
      const kx = rx * KAPPA, ky = ry * KAPPA;
      return [{ closed: true, pts: [
        { x: x + rx, y, ix: x + rx - kx, iy: y }, { x: x + w - rx, y, ox: x + w - rx + kx, oy: y }, { x: x + w, y: y + ry, ix: x + w, iy: y + ry - ky }, { x: x + w, y: y + h - ry, ox: x + w, oy: y + h - ry + ky },
        { x: x + w - rx, y: y + h, ix: x + w - rx + kx, iy: y + h }, { x: x + rx, y: y + h, ox: x + rx - kx, oy: y + h }, { x, y: y + h - ry, ix: x, iy: y + h - ry + ky }, { x, y: y + ry, ox: x, oy: y + ry - ky }] }];
    }
  }
  return [];
}
/** The nearest point to (x, y) on a polyline (pathPoly's samples), and how far. */
export function nearOnPoly(poly, x, y) {
  let best = { d: Infinity, x, y };
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1], b = poly[i], dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    const u = L2 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / L2)) : 0, px = a.x + dx * u, py = a.y + dy * u, d = Math.hypot(x - px, y - py);
    if (d < best.d) best = { d, x: px, y: py };
  }
  return best;
}
/** Outlined strokes back into lines. A line that was turned into a filled shape (Illustrator's Outline Stroke, or an export that does it) is a closed
 *  outline round each side of where the line was: two contours, one inside the other, the same small distance apart all the way round. Each such pair
 *  in a filled shape becomes one line down the middle (the contour with fewer points, moved half way across), as wide as the band was, in its colour.
 *  shapes: readSvgShapes' (px). Returns how many lines it made. */
export function unOutline(shapes) {
  let made = 0;
  const out = [];
  for (const sh of shapes) {
    const n = sh.subs.length;
    if (!sh.fill || sh.stroke || n < 2 || n > 200) { out.push(sh); continue; }
    const info = sh.subs.map((sp) => {
      if (!sp.closed || sp.pts.length < 2) return null;
      const poly = pathPoly(sp.pts, true), xs = poly.map((q) => q.x), ys = poly.map((q) => q.y);
      return { poly, len: poly[poly.length - 1].l, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    });
    const samples = (P, k = 48) => Array.from({ length: k }, (_, i) => polyAt(P.poly, (P.len * (i + 0.5)) / k));
    /** How far apart two contours are all the way round, if they are a band (else null). */
    const band = (A, B) => { // (B inside A)
      const tol = Math.max(A.x1 - A.x0, A.y1 - A.y0) * 0.1;
      if (B.x0 < A.x0 - tol || B.x1 > A.x1 + tol || B.y0 < A.y0 - tol || B.y1 > A.y1 + tol) return null;
      const ds = [...samples(B).map((q) => nearOnPoly(A.poly, q.x, q.y).d), ...samples(A).map((q) => nearOnPoly(B.poly, q.x, q.y).d)].sort((a, b) => a - b);
      const med = ds[ds.length >> 1], size = Math.min(B.x1 - B.x0 || Infinity, B.y1 - B.y0 || Infinity, A.x1 - A.x0, A.y1 - A.y0);
      if (!(med > 0) || med > size * 0.15) return null; // (a thin band, not a ring round a hole)
      const spread = ds.filter((d) => d > med * 3 || d < med * 0.3).length; // (a corner's miter tip is further: a few may be)
      return spread <= ds.length * 0.12 ? med : null;
    };
    const taken = new Set(), lines = [];
    for (let i = 0; i < n; i++) {
      if (!info[i] || taken.has(i)) continue;
      for (let j = 0; j < n; j++) {
        if (j === i || !info[j] || taken.has(j)) continue;
        const [o, inn] = (info[i].x1 - info[i].x0) * (info[i].y1 - info[i].y0) >= (info[j].x1 - info[j].x0) * (info[j].y1 - info[j].y0) ? [i, j] : [j, i];
        const d = band(info[o], info[inn]);
        if (d === null) continue;
        taken.add(i); taken.add(j);
        const [base, other] = sh.subs[inn].pts.length <= sh.subs[o].pts.length ? [inn, o] : [o, inn]; // (the outer edge has extra points at the corners)
        const pts = sh.subs[base].pts.map((q) => {
          const m = nearOnPoly(info[other].poly, q.x, q.y), vx = (m.x - q.x) / 2, vy = (m.y - q.y) / 2, r = { ...q, x: q.x + vx, y: q.y + vy };
          if (q.ix !== undefined) { r.ix = q.ix + vx; r.iy = q.iy + vy; }
          if (q.ox !== undefined) { r.ox = q.ox + vx; r.oy = q.oy + vy; }
          return r;
        });
        lines.push({ sp: { pts, closed: true }, sw: d * 2 });
        break;
      }
    }
    if (!lines.length) { out.push(sh); continue; }
    const rest = sh.subs.filter((_, i) => !taken.has(i));
    if (rest.length) out.push({ ...sh, subs: rest });
    const sw = lines.reduce((a, l) => a + l.sw, 0) / lines.length;
    out.push({ subs: lines.map((l) => l.sp), stroke: sh.fill, so: sh.fo ?? 1, sw, cap: 'butt', join: 'miter', ...(sh.fillG ? { strokeG: sh.fillG } : {}) }); // (a gradient fill: now the line's)
    made += lines.length;
  }
  shapes.splice(0, shapes.length, ...out);
  return made;
}
// drop a drawing from the library onto the stage
export const ART_MIME = 'application/x-edgar-art';
/** Effects (any layer: a puppet or a piece of art): its In and Out transitions, + Add effect, each one's keyframed settings and ✕, and the blend mode. */
/** How a puppet behaves while it is on stage, per puppet and per scene (saved on its lane): blinking by itself, idle motion, eyes that follow the pointer. */
export const HABITS = [
  ['blink', 'Auto-blink', 'It blinks every few seconds by itself', true],
  ['idle', 'Idle motion', 'It breathes, sways a little and looks about when it isn\'t doing anything else', true],
  ['follow', 'Follow pointer', 'Its eyes follow the mouse pointer over the page', false],
];
export const habitOn = (lane, k) => { const d = HABITS.find((h) => h[0] === k)[3]; return lane?.[k] === undefined ? d : !!lane[k]; };
/** Give a puppet its lane's habits (no lane: the defaults). Only what changed is touched, so a [look …] in its actions isn't undone. */
export function applyHabits(a, lane) {
  const pp = a.puppet, follow = habitOn(lane, 'follow');
  pp.autoBlink = habitOn(lane, 'blink'); pp.idle = habitOn(lane, 'idle');
  if (!!a._follow !== follow) { a._follow = follow; pp.followPointer(follow); }
}
