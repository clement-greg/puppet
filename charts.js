// Charts on the stage: pie, doughnut, line, bar, stacked bar and gauge (gauge.js), flat (2D) or with depth (3D), drawn as SVG.
// The chart is drawn at a point of its growth, g from 0 (nothing yet) to 1 (all there), so the timeline's clock animates it:
// bars rise one after another, a line draws itself from left to right, a pie sweeps round from the top.
//
// A chart (a piece of scene art with type 'chart'):
//   { chart: 'pie' | 'doughnut' | 'line' | 'bar' | 'stacked', d3?: true, depth?: percent (3D only, 100 = the usual), title?, labels: ['Q1', …],
//     series: [{ name, values: [12, …], color? }], colors?: [per label, for pie and doughnut], values?: true (show the numbers),
//     legend?: false, axis?: false (bar, stacked, line: no numbers up the side and no labels along the bottom; the chart takes their room), grid?: false (no lines behind it, but for the one at zero), ink?: text colour, bg?: background colour (absent: none, transparent), bgAlpha?: its opacity (0–100, default 100),
//     round?: how rounded the ends of the bars are, and the rims of a 3D pie or doughnut (0–100), border?: border colour (absent: none), borderW?: its width in hundredths of the chart's width (default 1), aspect: height / width,
//     callPoint?: the data point called out (1 = the first label; absent or 0: none; between two, it passes from one to the next), callSeries?: only this
//     series' bar or point (1 = the first; absent: all of them), callAmount?: how far called out it is (0–100, default 100: keyframe it),
//     callPull?: how far its slice pulls out, callSize?: how much it grows, callDim?: how far the others fade back (each 0–100, default 50) }
// Pie and doughnut use the first series. Missing or unreadable values count as 0.

import { gaugeSvg, newGauge } from './gauge.js';

export const CHART_TYPES = [['bar', 'Bar'], ['stacked', 'Stacked bar'], ['line', 'Line'], ['pie', 'Pie'], ['doughnut', 'Doughnut'], ['gauge', 'Gauge']];
export const PALETTE = ['#e8742f', '#3b82c4', '#58a55c', '#e0b43a', '#9b5fc0', '#d9534f', '#3fb5a8', '#8c6d4f', '#e86fa8', '#6b7a8f'];

/** A new chart's settings and data, of a kind. */
export function newChart(kind = 'bar') {
  if (kind === 'gauge') return newGauge();
  const round = kind === 'pie' || kind === 'doughnut';
  return round
    ? { chart: kind, title: 'Favourite fruit', labels: ['Apples', 'Bananas', 'Cherries', 'Grapes'], series: [{ name: 'Votes', values: [42, 27, 18, 13] }], values: true, aspect: 0.7 }
    : { chart: kind, title: kind === 'line' ? 'Visitors' : 'Sales and costs', labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      series: kind === 'line' ? [{ name: 'This year', values: [120, 190, 160, 240] }, { name: 'Last year', values: [100, 130, 150, 170] }] : [{ name: 'Sales', values: [12, 19, 8, 15] }, { name: 'Costs', values: [7, 11, 5, 9] }], aspect: 0.62 };
}

const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[,\s%$£€]/g, '')); return Number.isFinite(n) ? n : 0; };
const clamp01 = (u) => Math.max(0, Math.min(1, u));
const easeOut = (u) => 1 - Math.pow(1 - clamp01(u), 3);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const okColour = (c) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : null);
/** A colour made lighter (f > 0) or darker (f < 0), for the faces of 3D shapes. */
function shade(c, f) {
  let h = (okColour(c) || '#888888').slice(1);
  if (h.length <= 4) h = [...h].map((x) => x + x).join('');
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return '#' + rgb.map((v) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f).toString(16).padStart(2, '0')).join('');
}
/** A colour w of the way (0..1) from one to another (both #rrggbb). */
const mix = (a, b, w) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - w) + parseInt(b.slice(i, i + 2), 16) * w).toString(16).padStart(2, '0')).join('');
/** A colour faded back: f of the way (0..1) to a grey as light as it is. */
function dull(c, f) {
  if (!(f > 0)) return c;
  let h = (okColour(c) || '#888888').slice(1);
  if (h.length <= 4) h = [...h].map((x) => x + x).join('');
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)), grey = (0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2]) * 0.6 + 60;
  return '#' + rgb.map((v) => Math.round(v + (grey - v) * f).toString(16).padStart(2, '0')).join('');
}
/** What a chart calls out: { any (0..1: how much of a call-out there is), on(j, i) (0..1: label j's, in series i), pull, size, back(j, i) (0..1: how far it fades back) }. */
function callOut(c, n, m) {
  const pct = (v, d) => clamp01((v == null || v === '' ? d : num(v)) / 100);
  const at = Math.max(0, Math.min(n, num(c.callPoint))), amount = pct(c.callAmount, 100), only = Math.round(num(c.callSeries)), one = only >= 1 && only <= m ? only - 1 : null;
  const label = (j) => Math.max(0, 1 - Math.abs(at - 1 - j)) * amount;
  const any = Math.min(1, at) * amount, on = (j, i = null) => (one !== null && i !== null && i !== one ? 0 : label(j)), dim = pct(c.callDim, 50);
  return { at, any, on, one, pull: pct(c.callPull, 50), size: pct(c.callSize, 50), back: (j, i = null) => Math.max(0, any - on(j, i)) * dim, dim };
}
const fmt = (v) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : String(+v.toFixed(2)));
/** Round numbers for an axis: { lo, hi, step } covering lo..hi in about 5 steps. */
function niceAxis(lo, hi) {
  if (hi === lo) hi = lo + 1;
  const raw = (hi - lo) / 5, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  return { lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step, step };
}
/** Points along an ellipse from angle a to b (radians, clockwise from 3 o'clock). */
function arcPts(cx, cy, rx, ry, a, b) {
  const n = Math.max(2, Math.ceil((Math.abs(b - a) / Math.PI) * 48)), out = [];
  for (let i = 0; i <= n; i++) { const t = a + ((b - a) * i) / n; out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]); }
  return out;
}
const pts = (list) => list.map(([x, y]) => `${+x.toFixed(2)},${+y.toFixed(2)}`).join(' ');

/**
 * The chart as SVG markup. g: how far it has grown (0..1). Its width is 160 units; its height 160 × aspect.
 */
export function chartSvg(c, g = 1) {
  const W = 160, H = Math.max(40, W * (c.aspect > 0 ? c.aspect : 0.62));
  const kind = CHART_TYPES.some(([k]) => k === c.chart) ? c.chart : 'bar', d3 = !!c.d3, deep = d3 ? Math.max(0, Math.min(4, (c.depth ?? 100) / 100)) : 0, round = kind === 'pie' || kind === 'doughnut';
  const labels = (c.labels || []).map((l) => String(l ?? ''));
  const series = (c.series || []).filter(Boolean).map((s, i) => ({ name: String(s.name ?? ''), color: okColour(s.color) || PALETTE[i % PALETTE.length], values: labels.map((_, j) => num(s.values?.[j])) }));
  const call = callOut(c, labels.length, round ? 0 : series.length);
  const ink = okColour(c.ink) || '#1d1a17', bg = okColour(c.bg);
  const out = [];
  const text = (x, y, s, { size = 5, anchor = 'middle', weight = 400, fill = ink, op = 1, base = 'middle' } = {}) =>
    op > 0 ? `<text x="${+x.toFixed(2)}" y="${+y.toFixed(2)}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" dominant-baseline="${base}" fill="${fill}"${op < 1 ? ` opacity="${+op.toFixed(3)}"` : ''}>${esc(s)}</text>` : '';
  const border = okColour(c.border), bw = border ? Math.max(0, Math.min(20, num(c.borderW ?? 1))) * 1.6 : 0, alpha = Math.max(0, Math.min(100, c.bgAlpha ?? 100)) / 100;
  if ((bg && alpha > 0) || bw > 0) out.push(`<rect x="${bw / 2}" y="${bw / 2}" width="${W - bw}" height="${+(H - bw).toFixed(2)}" rx="6" fill="${bg && alpha > 0 ? bg : 'none'}"${bg && alpha < 1 ? ` fill-opacity="${+alpha.toFixed(3)}"` : ''}${bw > 0 ? ` stroke="${border}" stroke-width="${+bw.toFixed(2)}"` : ''}/>`);
  if (kind === 'gauge') return `<svg viewBox="0 0 ${W} ${+H.toFixed(2)}" xmlns="http://www.w3.org/2000/svg" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif">${out.join('')}${gaugeSvg(c, g, W, H)}</svg>`;
  let top = 6, bottom = H - 5;
  const left = 6, right = W - 6;
  if (c.title) { out.push(text(W / 2, top + 4, c.title, { size: 7, weight: 700, op: easeOut(g * 4) })); top += 11; }
  // the legend: the slices (round charts) or the series (when there is more than one)
  const keys = round ? labels.map((l, i) => [l, okColour(c.colors?.[i]) || PALETTE[i % PALETTE.length]]) : series.length > 1 ? series.map((s) => [s.name, s.color]) : [];
  if (c.legend !== false && keys.length) {
    const size = 4.6, widths = keys.map(([l]) => 7 + l.length * size * 0.55 + 5), rows = [];
    let row = [], w = 0;
    keys.forEach((k, i) => { if (row.length && w + widths[i] > right - left) { rows.push([row, w]); row = []; w = 0; } row.push(i); w += widths[i]; });
    if (row.length) rows.push([row, w]);
    const lh = 7, y0 = bottom - rows.length * lh + lh / 2;
    rows.forEach(([idx, rw], r) => {
      let x = W / 2 - rw / 2;
      for (const i of idx) {
        const back = round ? call.back(i) : call.one !== null && i !== call.one ? call.any * call.dim : 0, on = easeOut(g * 3) * (1 - 0.6 * back);
        out.push(`<rect x="${+x.toFixed(2)}" y="${+(y0 + r * lh - 2).toFixed(2)}" width="4" height="4" rx="1" fill="${dull(keys[i][1], back)}" opacity="${+on.toFixed(3)}"/>`);
        out.push(text(x + 6, y0 + r * lh, keys[i][0], { size, anchor: 'start', op: on, weight: round && call.on(i) > 0.5 ? 700 : 400 }));
        x += widths[i];
      }
    });
    bottom -= rows.length * lh + 2;
  }
  if (round) out.push(...roundChart(c, kind, d3, deep, labels, series[0]?.values || [], keys, g, { left, right, top, bottom }, text, call, clamp01(num(c.round) / 100)));
  else out.push(...axisChart(kind, d3, deep, labels, series, g, { left, right, top, bottom }, text, ink, !!c.values, clamp01(num(c.round) / 100), call, { axis: c.axis !== false, grid: c.grid !== false }));
  return `<svg viewBox="0 0 ${W} ${+H.toFixed(2)}" xmlns="http://www.w3.org/2000/svg" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif">${out.join('')}</svg>`;
}

/**
 * A slice of a 3D pie or doughnut whose rims (the outer one, and the hole's) are rounded; a slice's cut sides stay square.
 * sl: the slice (its angles s to e, its colour); x0, y0: the middle of its top; h: its height; R, q: its outer radius and the hole's; tilt: how far
 * circles are flattened; fh, fe: how far the rounding goes down and in; cuts: draw the sides where it was cut from its neighbours.
 */
function roundSlice(sl, x0, y0, h, R, q, tilt, fh, fe, cuts, path) {
  const K = Math.max(6, Math.min(24, Math.ceil(fh * 4))), out = [], base = shade(sl.color, 0), turn = (j) => (Math.PI / 2) * (j / K);
  // the rounding at step j (0: the foot of it, on the wall; K: on the top): the radius (side 1: the outer rim, -1: the hole's) and the height
  const rad = (side, j) => (side > 0 ? R - fe * (1 - Math.cos(turn(j))) : q + fe * (1 - Math.cos(turn(j)))), yAt = (j) => y0 + fh * (1 - Math.sin(turn(j)));
  const at = (a, side, j) => [x0 + rad(side, j) * Math.cos(a), yAt(j) + rad(side, j) * tilt * Math.sin(a)];
  const halves = { back: [[-Math.PI / 2, 0], [Math.PI, Math.PI * 1.5]], front: [[0, Math.PI]] };
  const parts = (half) => halves[half].map(([a, b]) => [Math.max(sl.s, a), Math.min(sl.e, b)]).filter(([a, b]) => b > a);
  const wall = (rr, half, color) => { for (const [a, b] of parts(half)) out.push(`<path d="${path([...arcPts(x0, y0 + fh, rr, rr * tilt, a, b), ...arcPts(x0, y0 + h, rr, rr * tilt, b, a)])}" fill="${color}"/>`); };
  // a strip between two steps of a rim, from angle a to b (half a turn at most)
  const strip = (side, i, j, a, b, low) => {
    const p = (t, k, dy) => { const [x, y] = at(t, side, k); return `${+x.toFixed(2)},${+(y + dy).toFixed(2)}`; }, arc = (k, dir) => `A${+rad(side, k).toFixed(2)},${+(rad(side, k) * tilt).toFixed(2)} 0 0 ${dir}`;
    return `M${p(a, i, low)} ${arc(i, 1)} ${p(b, i, low)} L${p(b, j, 0)} ${arc(j, 0)} ${p(a, j, 0)} Z`;
  };
  // the rounding, in strips from the wall up: from the wall's colour to the top's, lighter where it faces away from us
  const strips = (side, half) => {
    const wallC = shade(sl.color, side > 0 ? -0.3 : -0.45), farC = shade(sl.color, 0.15), rr = rad(side, 0) * tilt;
    const list = parts(half);
    if (list.length) for (let j = 1; j <= K; j++) {
      const w = Math.sin(turn(j - 0.5)) ** 2, id = 'cg' + ++gradN, near = mix(wallC, base, w), far = mix(farC, base, w), up = Math.min(K, j + 1); // (each reaches under the next, so no seam shows)
      out.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${+(y0 - side * rr).toFixed(2)}" x2="0" y2="${+y0.toFixed(2)}"><stop offset="0" stop-color="${far}"/><stop offset="1" stop-color="${near}"/></linearGradient>`);
      out.push(`<path d="${list.map(([a, b]) => strip(side, j - 1, up, a, b, j === 1 ? Math.min(0.3, h - fh) : 0)).join(' ')}" fill="url(#${id})"/>`);
    }
  };
  // from the back to the front: what the cut sides hide, the cut sides, then what faces us
  if (q) { wall(q, 'back', shade(sl.color, -0.45)); strips(-1, 'back'); strips(-1, 'front'); }
  strips(1, 'back');
  const steps = Array.from({ length: K + 1 }, (_, j) => j);
  const face = (a) => {
    const foot = (rr) => [x0 + rr * Math.cos(a), y0 + h + rr * tilt * Math.sin(a)];
    out.push(`<path d="${path([foot(R), ...steps.map((j) => at(a, 1, j)), ...(q ? [...steps].reverse().map((j) => at(a, -1, j)) : [[x0, y0]]), foot(q)])}" fill="${shade(sl.color, -0.38)}"/>`);
  };
  if (cuts && Math.cos(sl.e) > 1e-6) face(sl.e);
  if (cuts && Math.cos(sl.s) < -1e-6) face(sl.s);
  wall(R, 'front', shade(sl.color, -0.3));
  strips(1, 'front');
  const Rt = rad(1, K), qt = rad(-1, K), rim = arcPts(x0, y0, Rt, Rt * tilt, sl.s, sl.e);
  out.push(`<path d="${path(q ? [...rim, ...arcPts(x0, y0, qt, qt * tilt, sl.e, sl.s)] : [[x0, y0], ...rim])}" fill="${base}" stroke="${base}" stroke-width="0.2" stroke-linejoin="round"/>`);
  // a light line along each cut, over the rounding as far as it can be seen
  if (sl.e - sl.s < Math.PI * 2 - 1e-3) for (const a of [sl.s, sl.e]) {
    const seen = (side) => { const away = -side * Math.sin(a) * fe * tilt, from = away > 0 ? Math.atan2(fh, away) : 0; return steps.filter((j) => turn(j) >= from - 1e-6).map((j) => at(a, side, j)); };
    const line = [...seen(1), ...(q ? seen(-1).reverse() : [[x0, y0]])];
    out.push(`<polyline points="${pts(line)}" fill="none" stroke="${shade(sl.color, 0.15)}" stroke-width="0.3" stroke-linejoin="round"/>`);
  }
  return out.join('');
}

/** Pie and doughnut: the slices sweep round clockwise from 12 o'clock as it grows. */
function roundChart(c, kind, d3, deep, labels, values, keys, g, box, text, call, soft) {
  const out = [], vals = values.map((v) => Math.max(0, v)), total = vals.reduce((a, b) => a + b, 0) || 1;
  const bw = box.right - box.left, bh = box.bottom - box.top, tilt = d3 ? 0.55 : 1, depthF = 0.16 * deep; // (deep: Depth, 1 = the usual)
  let r = Math.max(4, Math.min(bw / 2, bh / (2 * tilt + depthF * 2)));
  const cx = (box.left + box.right) / 2, cy = box.top + (bh - r * depthF) / 2;
  const hole = kind === 'doughnut' ? 0.55 : 0, sweep = Math.PI * 2 * easeOut(g), a0 = -Math.PI / 2;
  const slices = [];
  let a = a0;
  vals.forEach((v, i) => {
    const span = (v / total) * Math.PI * 2, s = Math.max(a0, a), e = Math.min(a + span, a0 + sweep);
    // (called out: it pulls out along its middle, reaches further out, and in 3D stands taller; all in radiuses. A slice that is the whole pie has nowhere to go)
    const on = call.on(i), mid = a + span / 2, out = v < total ? on * call.pull * 0.4 : 0;
    if (e > s + 1e-4) slices.push({ i, s, e, v, on, color: dull(keys[i][1], call.back(i)), mx: Math.cos(mid) * out, my: Math.sin(mid) * out, k: 1 + on * call.size * 0.24, up: on * call.size * 0.9 * depthF });
    a += span;
  });
  // keep what is called out inside the chart: the whole pie gives way to it, just enough
  let fit = 1;
  for (const sl of slices) if (sl.on > 0) for (const [ux, uy] of arcPts(0, 0, sl.k, sl.k, sl.s, sl.e)) {
    const x = Math.abs(ux + sl.mx) * r, y = (uy + sl.my) * tilt * r;
    fit = Math.min(fit, bw / 2 / Math.max(x, 1e-6), (cy - box.top + 1) / Math.max(sl.up * r - y, 1e-6), (box.bottom - cy) / Math.max(y + depthF * r, 1e-6));
  }
  r *= fit;
  const ry = r * tilt, depth = r * depthF;
  // from the back to the front, so a slice standing out covers what is behind it (in front is the bottom, 90°)
  const front = Math.PI / 2, away = (sl) => (sl.s <= front && sl.e >= front ? 0 : Math.min(Math.abs(sl.s - front), Math.abs(sl.e - front)));
  const path = (list) => `M${list.map(([x, y]) => `${+x.toFixed(2)},${+y.toFixed(2)}`).join(' L')} Z`;
  const fh = d3 ? depth * 0.9 * soft : 0, fe = Math.min(fh * 1.1, r * (1 - hole) * 0.45); // (the rims' rounding, in 3D: how far down and in it goes)
  const lone = slices.some((sl) => sl.on > 0);
  for (const sl of [...slices].sort((p, q) => away(q) - away(p))) {
    const x0 = cx + sl.mx * r, y1 = cy + sl.my * ry, y0 = y1 - sl.up * r, h = depth + sl.up * r, R = r * sl.k, Ry = ry * sl.k, q = r * hole, qy = ry * hole; // (y0: its top; y1: where its top would be, level with the others)
    if (fh > 0.05) { out.push(roundSlice(sl, x0, y0, h, R, q, tilt, fh, fe, lone || g < 1, path)); continue; }
    if (d3) {
      // the walls first (the top is drawn over them): the inner wall where it shows through the hole (the back half), where it was cut from its neighbours, the outer wall where it faces us (the front half)
      const wall = (rx2, ry2, from, to) => {
        const lo = Math.max(sl.s, from), hi = Math.min(sl.e, to);
        return hi > lo ? path([...arcPts(x0, y0, rx2, ry2, lo, hi), ...arcPts(x0, y0 + h, rx2, ry2, hi, lo)]) : '';
      };
      const face = (t) => { const p = [[x0 + q * Math.cos(t), y0 + qy * Math.sin(t)], [x0 + R * Math.cos(t), y0 + Ry * Math.sin(t)]]; return path([...p, ...p.map(([x, y]) => [x, y + h]).reverse()]); };
      // (every slice's angles are between -90° and 270°: the front half, facing us, is 0° to 180°; the back half is the rest)
      const inner = hole ? wall(q, qy, -Math.PI / 2, 0) + wall(q, qy, Math.PI, Math.PI * 1.5) : '', cut = lone ? (Math.cos(sl.e) > 1e-6 ? face(sl.e) : '') + (Math.cos(sl.s) < -1e-6 ? face(sl.s) : '') : '', outer = wall(R, Ry, 0, Math.PI);
      if (inner) out.push(`<path d="${inner}" fill="${shade(sl.color, -0.45)}"/>`);
      if (cut) out.push(`<path d="${cut}" fill="${shade(sl.color, -0.38)}"/>`);
      if (outer) out.push(`<path d="${outer}" fill="${shade(sl.color, -0.3)}"/>`);
    }
    const rim = arcPts(x0, y0, R, Ry, sl.s, sl.e); // the top (a wedge, or a piece of ring)
    out.push(`<path d="${path(hole ? [...rim, ...arcPts(x0, y0, q, qy, sl.e, sl.s)] : [[x0, y0], ...rim])}" fill="${sl.color}" stroke="${d3 ? shade(sl.color, 0.15) : '#ffffff'}" stroke-width="${d3 ? 0.3 : 0.6}" stroke-linejoin="round"/>`);
  }
  for (const sl of slices) { // the numbers, in the middle of each slice, once it is all there (the one called out shows its number even with Show values off)
    const mid = (sl.s + sl.e) / 2, rr = hole ? (sl.k + hole) / 2 : 0.62 * sl.k, op = clamp01((g - 0.75) * 4) * (c.values ? 1 - 0.4 * call.back(sl.i) : sl.on);
    if ((sl.e - sl.s) > 0.18 || sl.on > 0.5) out.push(text(cx + r * (sl.mx + rr * Math.cos(mid)), cy + ry * (sl.my + rr * Math.sin(mid)) - sl.up * r + (hole ? fe * tilt * 0.6 : 0), `${Math.round((sl.v / total) * 100)}%`, { size: +(5 * (1 + 0.9 * sl.on * call.size)).toFixed(2), weight: 700, fill: '#ffffff', op }));
  }
  return out;
}

/** Bar, stacked bar and line: an axis of values on the left, the labels along the bottom. */
let gradN = 0; // (gradient ids: every chart on the page shares one id space)
/** The outline of a rectangle whose top corners are rounded by rt and bottom corners by rb, as points. */
function roundRectPts(x, t, w, h, rt, rb) {
  const b = t + h, out = [], arc = (cx, cy, r, a0) => { for (let i = 0; i <= 6; i++) { const a = a0 + (Math.PI / 2) * (i / 6); out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
  arc(x + rt, t + rt, rt, Math.PI); arc(x + w - rt, t + rt, rt, Math.PI * 1.5); arc(x + w - rb, b - rb, rb, 0); arc(x + rb, b - rb, rb, Math.PI / 2);
  return out;
}
/** The convex hull of some points (two levels of a rounded bar: the outline of what lies between them). */
function hull(p) {
  p = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cross(lo.at(-2), lo.at(-1), q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length > 1 && cross(up.at(-2), up.at(-1), q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}
/**
 * A bar with depth and rounded edges: a solid whose upright edges are rounded (its footprint is a rounded rectangle) and whose end away from the
 * axis is too. x, w, t, b: its front; r: how far the end is rounded; end: 'top', 'bottom' or null (both ends flat: a bar within a stack).
 * Each surface is coloured by the way it faces, so one runs softly into the next: front the colour, right dark, top light.
 */
function roundBar(x, w, t, b, dx, dy, deep, round, r, end, color) {
  const flat = Math.min(1, deep), rx = (w / 2) * round * flat, rz = 0.5 * round; // (the upright edges' radius: across, and as a part of the depth; none across with no depth)
  const light = shade(color, 0.25), dark = shade(color, -0.3), N = 8;
  // the outline of the solid at height y, drawn in by k (0 to 1) of the end's rounding
  const level = (y, k) => {
    const ex = r * k, ez = rz * k, qx = Math.max(0, rx - ex), qz = rz - ez, p = [];
    for (const [cx, cz, a0] of [[x + w - ex - qx, 1 - ez - qz, 0], [x + ex + qx, 1 - ez - qz, 1], [x + ex + qx, ez + qz, 2], [x + w - ex - qx, ez + qz, 3]]) {
      for (let i = 0; i <= N; i++) { const a = (Math.PI / 2) * (a0 + i / N), z = cz + qz * Math.sin(a); p.push([cx + qx * Math.cos(a) + dx * z, y - dy * z]); }
    }
    return p;
  };
  // the upright surfaces: a gradient across, from the left edge (catching a little light) over the front to the right side
  const L = x + rx, R = x + w - rx, left = Math.atan2(rx, dx * rz), stops = [];
  for (let i = 4; i > 0; i--) { const a = (left * i) / 4; stops.push([L - rx * Math.sin(a) + dx * rz * (1 - Math.cos(a)), shade(color, 0.15 * flat * Math.sin(a) ** 2)]); }
  stops.push([L, color]);
  for (let i = 0; i <= 6; i++) { const a = (Math.PI / 2) * (i / 6); stops.push([R + rx * Math.sin(a) + dx * rz * (1 - Math.cos(a)), shade(color, -0.3 * Math.sin(a) ** 2)]); }
  const from = stops[0][0], span = Math.max(0.01, x + w + dx - from), id = 'cg' + ++gradN;
  let s = `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${+from.toFixed(2)}" y1="0" x2="${+(from + span).toFixed(2)}" y2="0">`
    + stops.map(([px, c]) => `<stop offset="${+clamp01((px - from) / span).toFixed(4)}" stop-color="${c}"/>`).join('') + '</linearGradient>';
  const band = (p, tint, op) => { const o = pts(hull(p)); s += `<polygon points="${o}" fill="url(#${id})"/>` + (op > 0.004 ? `<polygon points="${o}" fill="${tint}" fill-opacity="${+op.toFixed(3)}"/>` : ''); };
  // from the bottom up, each part over the one under it
  const K = r > 0.05 ? Math.max(4, Math.min(12, Math.ceil(r * 4))) : 0, turn = (i) => (Math.PI / 2) * (i / K), top = end === 'top' ? t + r : t, bot = end === 'bottom' ? b - r : b;
  if (K && end === 'bottom') for (let i = K; i > 0; i--) band([i, i - 1].flatMap((j) => level(bot + r * Math.sin(turn(j)), 1 - Math.cos(turn(j)))), dark, flat * Math.sin(turn(i - 0.5)) ** 2);
  band([...level(bot, 0), ...level(top, 0)], light, 0);
  if (K && end === 'top') for (let i = 1; i <= K; i++) band([i - 1, i].flatMap((j) => level(top - r * Math.sin(turn(j)), 1 - Math.cos(turn(j)))), light, flat * Math.sin(turn(i - 0.5)) ** 2);
  return s + `<polygon points="${pts(hull(K && end === 'top' ? level(t, 1) : level(top, 0)))}" fill="${light}"/>`;
}
function axisChart(kind, d3, deep, labels, series, g, box, text, ink, showValues, round, call, { axis = true, grid = true } = {}) {
  const out = [], n = Math.max(1, labels.length), stacked = kind === 'stacked';
  const dx = 5 * deep, dy = 4 * deep; // (deep: Depth, 1 = the usual, 0 flat)
  // the range of the values
  let lo = 0, hi = 0;
  if (stacked) labels.forEach((_, j) => { let p = 0, m = 0; for (const s of series) { const v = s.values[j]; if (v >= 0) p += v; else m += v; } hi = Math.max(hi, p); lo = Math.min(lo, m); });
  else for (const s of series) for (const v of s.values) { hi = Math.max(hi, v); lo = Math.min(lo, v); }
  if (kind === 'line' && lo >= 0) lo = 0;
  const ax = niceAxis(lo, hi);
  const ticks = [];
  for (let v = ax.lo; v <= ax.hi + ax.step / 2; v += ax.step) ticks.push(+v.toFixed(10));
  const labW = axis ? Math.max(...ticks.map((v) => fmt(v).length)) * 2.3 + 3 : 0;
  const x0 = box.left + labW, x1 = box.right - dx, y1 = box.bottom - (axis ? 7 : 0), y0 = box.top + dy + (showValues ? 5 : 1 + 4 * Math.min(1, call.at)) + 3 * call.any * call.size; // (room for the numbers over the bars, bigger over the one called out)
  const Y = (v) => y1 - ((v - ax.lo) / (ax.hi - ax.lo)) * (y1 - y0);
  const fade = easeOut(g * 3);
  // the grid (on the back wall, in 3D) and the axis numbers
  for (const v of ticks) {
    const y = Y(v);
    if (axis) out.push(text(x0 - 2, y, fmt(v), { size: 4.2, anchor: 'end', op: fade * 0.8 }));
    if (!grid && v !== 0) continue; // (the line at zero stays: the bars stand on it)
    out.push(`<line x1="${x0 + dx}" y1="${+(y - dy).toFixed(2)}" x2="${x1 + dx}" y2="${+(y - dy).toFixed(2)}" stroke="${ink}" stroke-opacity="${(v === 0 ? 0.45 : 0.14) * fade}" stroke-width="${v === 0 ? 0.5 : 0.35}"/>`);
    if (d3) out.push(`<line x1="${x0}" y1="${+y.toFixed(2)}" x2="${x0 + dx}" y2="${+(y - dy).toFixed(2)}" stroke="${ink}" stroke-opacity="${0.14 * fade}" stroke-width="0.35"/>`);
  }
  if (d3) { // the floor
    const yb = Y(Math.max(ax.lo, 0));
    out.push(`<polygon points="${pts([[x0, yb], [x1, yb], [x1 + dx, yb - dy], [x0 + dx, yb - dy]])}" fill="${ink}" fill-opacity="${0.06 * fade}"/>`);
  }
  const cw = (x1 - x0) / n;
  if (axis) labels.forEach((l, j) => out.push(text(x0 + cw * (j + 0.5), y1 + 4, l.length > 14 ? l.slice(0, 13) + '…' : l, { size: Math.min(4.6, (cw / Math.max(1, l.length)) * 1.9) * (1 + 0.3 * call.on(j) * call.size), weight: call.on(j) > 0.5 ? 700 : 400, op: fade * (1 - 0.6 * call.back(j)) })));
  const zero = Y(Math.min(Math.max(0, ax.lo), ax.hi));
  // a box with depth: front, then the right side and the top
  // (round: the end away from the axis, 'top' or 'bottom', is rounded by the chart's roundness; with depth, so are the upright edges)
  const box3 = (x, w, ya, yb, color, topFace = true, end = null) => {
    const t = Math.min(ya, yb), b = Math.max(ya, yb), h = b - t;
    if (h < 0.01) return '';
    const r = end && round > 0 ? Math.min(w / 2, h) * round : 0;
    if (deep > 0.01 && round > 0) return roundBar(x, w, t, b, dx, dy, deep, round, r, end, color);
    if (r > 0.05) return `<polygon points="${pts(roundRectPts(x, t, w, h, end === 'top' ? r : 0, end === 'bottom' ? r : 0))}" fill="${color}"/>`;
    let s = `<rect x="${+x.toFixed(2)}" y="${+t.toFixed(2)}" width="${+w.toFixed(2)}" height="${+h.toFixed(2)}" fill="${color}"/>`;
    if (d3) {
      s += `<polygon points="${pts([[x + w, t], [x + w + dx, t - dy], [x + w + dx, b - dy], [x + w, b]])}" fill="${shade(color, -0.3)}"/>`;
      if (topFace) s += `<polygon points="${pts([[x, t], [x + dx, t - dy], [x + w + dx, t - dy], [x + w, t]])}" fill="${shade(color, 0.25)}"/>`;
    }
    return s;
  };
  // a number over a bar or a point: the one called out bigger, and there even with Show values off
  const number = (x, y, s, j, i, op = 1) => { const on = call.on(j, i); return text(x, y, s, { size: +(4 * (1 + on * call.size)).toFixed(2), weight: on > 0.5 ? 700 : 400, op: op * (showValues ? 1 - 0.6 * call.back(j, i) : on) }); };
  const stagger = (j) => easeOut((g * (n + 2) - j) / 3); // each column grows in turn
  // called out, a bar gets wider (never taller: its height is its value), by no more than the room beside it
  if (kind === 'bar') {
    const m = Math.max(1, series.length), gw = cw * 0.72, bw = gw / m, wider = (j, i) => call.on(j, i) * call.size * (call.one === null && m > 1 ? 0.2 : 0.5);
    labels.forEach((_, j) => {
      const u = stagger(j);
      series.forEach((s, i) => {
        const v = s.values[j] * u, x = x0 + cw * j + (cw - gw) / 2 + bw * i + (d3 ? 0 : bw * 0.06), w = bw * (d3 ? 0.78 : 0.88), wide = w * wider(j, i);
        out.push(box3(x - wide / 2, w + wide, zero, Y(v), dull(s.color, call.back(j, i)), true, v >= 0 ? 'top' : 'bottom'));
        if (u > 0.98) out.push(number(x + bw * 0.42 + dx / 2, Math.min(zero, Y(v)) - dy - 2.5, fmt(s.values[j]), j, i, clamp01((u - 0.98) * 50)));
      });
    });
  } else if (kind === 'stacked') {
    const bw = cw * (d3 ? 0.5 : 0.6);
    labels.forEach((_, j) => {
      const u = stagger(j), wide = bw * 0.5 * call.on(j) * call.size, x = x0 + cw * j + (cw - bw - dx) / 2;
      let pos = 0, neg = 0;
      const parts = series.map((s) => { const v = s.values[j] * u, a = v >= 0 ? pos : neg; if (v >= 0) pos += v; else neg += v; return { s, a, b: a + v }; });
      const last = parts.map((p, i) => (p.b > p.a ? i : -1)).filter((i) => i >= 0).pop();
      const lastNeg = parts.map((p, i) => (p.b < p.a ? i : -1)).filter((i) => i >= 0).pop();
      // (from the lowest up: the top of each is covered by the one on it)
      parts.map((p, i) => [p, i]).sort(([p], [q]) => Math.min(p.a, p.b) - Math.min(q.a, q.b)).forEach(([p, i]) => out.push(box3(x - wide / 2, bw + wide, Y(p.a), Y(p.b), dull(p.s.color, call.back(j, i)), i === last || p.b < p.a, i === last ? 'top' : i === lastNeg ? 'bottom' : null)));
      if (u > 0.98 && (showValues || call.on(j) > 0)) {
        const total = series.reduce((a, s) => a + s.values[j], 0);
        out.push(text(x + bw / 2 + dx / 2, Y(Math.max(pos, 0)) - dy - 2.5, fmt(total), { size: +(4 * (1 + call.on(j) * call.size)).toFixed(2), weight: 700, op: clamp01((u - 0.98) * 50) * (showValues ? 1 - 0.6 * call.back(j) : call.on(j)) }));
      }
    });
  } else { // line: drawn from left to right as it grows
    const X = (j) => x0 + cw * (j + 0.5), reach = g * (n - 1 + 0.001);
    [...series].map((s, i) => [s, i]).reverse().forEach(([s, i]) => {
      const line0 = dull(s.color, call.any * call.dim * (call.one === null || i === call.one ? 0.4 : 1)); // (the lines fade back a little, those of the other series more)
      const full = s.values.map((v, j) => [X(j), Y(v)]);
      const k = Math.floor(reach), f = reach - k, line = full.slice(0, k + 1);
      if (k + 1 < full.length && f > 0) line.push([full[k][0] + (full[k + 1][0] - full[k][0]) * f, full[k][1] + (full[k + 1][1] - full[k][1]) * f]);
      if (!line.length || g <= 0) return;
      if (d3) { // a ribbon with depth under the line
        for (let i = 0; i + 1 < line.length; i++) {
          const [a, b] = [line[i], line[i + 1]];
          out.push(`<polygon points="${pts([a, b, [b[0] + dx, b[1] - dy], [a[0] + dx, a[1] - dy]])}" fill="${shade(line0, 0.35)}" stroke="${shade(line0, 0.35)}" stroke-width="0.3" stroke-linejoin="round"/>`);
        }
      }
      if (line.length > 1) out.push(`<polyline points="${pts(line)}" fill="none" stroke="${line0}" stroke-width="${d3 ? 0.8 : 1.4}" stroke-linejoin="round" stroke-linecap="round"/>`);
      line.forEach(([x, y], j) => {
        if (j >= full.length || (j === line.length - 1 && f > 0 && k + 1 < full.length)) return; // (a point appears as the line reaches it)
        const on = call.on(j, i), r = 1.5 * (1 + 1.8 * on * call.size);
        if (on > 0) out.push(`<circle cx="${+x.toFixed(2)}" cy="${+y.toFixed(2)}" r="${+(r + 4 * on * call.size).toFixed(2)}" fill="${s.color}" opacity="${+(0.28 * on).toFixed(3)}"/>`);
        out.push(`<circle cx="${+x.toFixed(2)}" cy="${+y.toFixed(2)}" r="${+r.toFixed(2)}" fill="${dull(s.color, call.back(j, i))}" stroke="#ffffff" stroke-width="0.5"/>`);
        out.push(number(x, y - 2.5 - r - 3 * on * call.size, fmt(s.values[j]), j, i));
      });
    });
  }
  return out;
}
