// The gauge: a round dial under glass, as in a car, drawn as SVG (charts.js calls this for a chart of the kind 'gauge').
// What it keeps, beside a chart's own title, ink, bg and border:
//   { chart: 'gauge', min, max, value (keyframe it), unit?, step?: between the numbers (absent: a round one), zones: [{ from, to, color, label? }],
//     digital?: true (the number on a display too), decimals?: on the display (0-3), digitalColor?, face?: dial colour, needleColor?,
//     build: seconds the needle takes to settle (0: it goes there at once), swing?: how far it overshoots (0-100, default 50),
//     bounce?: how much it quivers while the value stays put (0-100, default 30) }
// The needle has weight: needleAt() follows the value like a damped spring, worked out from the timeline's clock alone, so scrubbing, playing and
// exporting a frame all show the same thing.

export const GAUGE_FIELDS = ['min', 'max', 'value', 'unit', 'step', 'zones', 'digital', 'decimals', 'digitalColor', 'face', 'needleColor', 'swing', 'bounce'];
export const GAUGE_LOOK = { ink: '#f2f5f8', face: '#14181f', needleColor: '#ff4b2b', digitalColor: '#6fe3ff' };
export const newGauge = () => ({
  chart: 'gauge', title: 'Speed', unit: 'mph', min: 0, max: 160, value: 95, digital: true, ink: GAUGE_LOOK.ink, aspect: 1, build: 2.2,
  zones: [{ from: 0, to: 80, color: '#2fae66', label: 'Cruise' }, { from: 80, to: 120, color: '#e9b22e', label: 'Fast' }, { from: 120, to: 160, color: '#db3b34', label: 'Danger' }],
});

const START = 135, SWEEP = 270, PEG = 0.02; // degrees, clockwise from 3 o'clock; how far past its ends the needle can go, of the range
const RAD = Math.PI / 180;
const n2 = (v) => +v.toFixed(2);
const fin = (v, d) => (v !== null && v !== '' && Number.isFinite(+v) ? +v : d);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : /^#[0-9a-f]{3}$/i.test(c || '') ? '#' + [...c.slice(1)].map((x) => x + x).join('') : d);
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (c, to, f) => '#' + rgb(c).map((v, i) => Math.round(v + (rgb(to)[i] - v) * f).toString(16).padStart(2, '0')).join('');
const light = (c) => { const [r, g, b] = rgb(c); return (0.3 * r + 0.59 * g + 0.11 * b) / 255; };

/** A gauge's ends, the right way round and apart. */
export function gaugeRange(c) {
  let lo = fin(c.min, 0), hi = fin(c.max, 100);
  if (hi < lo) [lo, hi] = [hi, lo];
  return hi === lo ? [lo, lo + 1] : [lo, hi];
}
/** Where the numbers go: the step between them (its own, or a round one giving about 8), never so many that they run together. */
function gaugeStep(c, lo, hi) {
  const own = fin(c.step, 0), raw = (hi - lo) / 8, mag = 10 ** Math.floor(Math.log10(raw));
  return own > 0 && (hi - lo) / own <= 24 ? own : [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw * 0.999);
}

/**
 * Where the needle is at time t, as a value: it is pulled to target(t) like a weight on a damped spring, so it lags, overshoots and settles.
 * It only looks back as far as it still matters. The steps are at fixed moments, so it moves smoothly from frame to frame.
 */
export function needleAt(c, target, t) {
  const T = fin(c.build, 1.5);
  if (!(T > 0.05)) return target(t);
  const over = Math.max(0, Math.min(100, fin(c.swing, 50))) / 500; // (100: a fifth of the way past)
  const ln = over > 0.0005 ? Math.log(over) : 0, z = ln ? -ln / Math.hypot(Math.PI, ln) : 1, w = (ln ? 4 / z : 5.8) / T;
  const dt = Math.min(1 / 60, T / 240), k1 = Math.floor(t / dt), k0 = k1 - Math.ceil((2.5 * T) / dt);
  let x = target(k0 * dt), v = 0;
  const step = (at, h) => { v = (v + w * w * (target(at) - x) * h) / (1 + 2 * z * w * h); x += v * h; };
  for (let k = k0; k < k1; k++) step((k + 1) * dt, dt);
  if (t - k1 * dt > 1e-6) step(t, t - k1 * dt);
  return x;
}

/** How much a gauge's needle quivers (0..1). */
export const bounceOf = (c) => Math.max(0, Math.min(100, fin(c.bounce, 30))) / 100;
/**
 * How far the needle is knocked off its value at time t, as a value: small jolts at irregular moments, each ringing and dying away, over a
 * faint tremble. The same t gives the same answer; seed (the gauge's id) keeps two gauges from moving together. x: where the needle is
 * without it: at rest at the lower end it stays still.
 */
export function bounceAt(c, t, seed, x) {
  const b = bounceOf(c), [lo, hi] = gaugeRange(c), awake = Math.max(0, Math.min(1, (x - lo) / (hi - lo) / 0.05));
  if (!b || !awake) return 0;
  let s = 2166136261;
  for (const ch of String(seed)) s = Math.imul(s ^ ch.charCodeAt(0), 16777619);
  const rnd = (k, n) => { let h = Math.imul(s ^ Math.imul(k + 7919 * n, 374761393), 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const CELL = 0.7, k1 = Math.floor(t / CELL), ph = rnd(0, 9) * 6.28;
  let sum = 0.05 * Math.sin(t * 23 + ph) * (0.6 + 0.4 * Math.sin(t * 1.7 + ph));
  for (let k = k1 - 3; k <= k1; k++) { // (a jolt a cell at most, somewhere in it; about a third have none, and only a few are big)
    const u = t - (k + rnd(k, 1)) * CELL, r = rnd(k, 2);
    if (u <= 0 || r < 0.33) continue;
    sum += (rnd(k, 3) < 0.6 ? -1 : 1) * (0.25 + 0.75 * ((r - 0.33) / 0.67) ** 2) * Math.exp(-3.2 * u) * Math.sin(u * (13 + 5 * rnd(k, 4)));
  }
  return sum * b * awake * 0.055 * (hi - lo);
}

// ---- the number on the display: seven segments a digit, the unlit ones just showing ----
const SEGS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
const bar = (x0, y0, x1, y1, w = 0.085) => (y0 === y1
  ? `M${x0},${y0}L${x0 + w},${y0 - w}L${x1 - w},${y0 - w}L${x1},${y0}L${x1 - w},${y0 + w}L${x0 + w},${y0 + w}Z`
  : `M${x0},${y0}L${x0 + w},${y0 + w}L${x0 + w},${y1 - w}L${x0},${y1}L${x0 - w},${y1 - w}L${x0 - w},${y0 + w}Z`).replace(/-?\d+\.\d+/g, (v) => +(+v).toFixed(3));
const L = 0.12, R = 0.88, T0 = 0.1, M = 0.85, B = 1.6, G = 0.025;
const SEG = { a: bar(L + G, T0, R - G, T0), b: bar(R, T0 + G, R, M - G), c: bar(R, M + G, R, B - G), d: bar(L + G, B, R - G, B), e: bar(L, M + G, L, B - G), f: bar(L, T0 + G, L, M - G), g: bar(L + G, M, R - G, M) };
const DIGIT = 1.24; // (from one digit to the next, in digit widths; a digit is 1.7 high)
const decimalsOf = (c) => Math.round(Math.max(0, Math.min(3, fin(c.decimals, 0))));
const shown = (v, d) => { const s = v.toFixed(d); return +s === 0 ? s.replace('-', '') : s; };
const cells = (c) => { const [lo, hi] = gaugeRange(c), d = decimalsOf(c); return Math.max(shown(lo, d).replace('.', '').length, shown(hi, d).replace('.', '').length); };
function digits(c, v) {
  const [lo, hi] = gaugeRange(c), d = decimalsOf(c), n = cells(c), chars = shown(Math.max(lo, Math.min(hi, v)), d).replace('.', '').padStart(n, ' ').slice(-n);
  let on = '', off = '';
  [...chars].forEach((ch, i) => {
    const lit = SEGS[ch] ?? '', at = `transform="translate(${n2(i * DIGIT)} 0)"`, part = (keep) => Object.keys(SEG).filter((k) => lit.includes(k) === keep).map((k) => SEG[k]).join('');
    on += lit ? `<path ${at} d="${part(true)}"/>` : '';
    off += lit.length < 7 ? `<path ${at} d="${part(false)}"/>` : '';
    if (d && i === n - 1 - d) on += `<circle cx="${n2(i * DIGIT + 1.12)}" cy="1.62" r="0.1"/>`;
  });
  const col = hex(c.digitalColor, GAUGE_LOOK.digitalColor);
  return `<g fill="${col}" fill-opacity="0.07">${off}</g><g fill="${col}" stroke="${col}" stroke-opacity="0.22" stroke-width="0.16" stroke-linejoin="round">${on}</g><g fill="${mix(col, '#ffffff', 0.35)}">${on}</g>`;
}

/** What moves: { value, turn (degrees), digits (markup, or '') } of a gauge as it is (c.needle: where its needle is now; absent, its value, g of the way there). */
function moving(c, g) {
  const [lo, hi] = gaugeRange(c), v = Number.isFinite(c.needle) ? c.needle : lo + (fin(c.value, lo) - lo) * g;
  const u = Math.max(-PEG, Math.min(1 + PEG, (v + (c.shake || 0) - lo) / (hi - lo))); // (the display doesn't quiver: only the needle does)
  return { turn: n2(START + SWEEP * u), digits: c.digital ? digits(c, v) : '' };
}
/** Move the needle (and the number) of a gauge already drawn in el, leaving the rest of it as it is. */
export function turnGauge(el, c, g = 1) {
  const m = moving(c, g);
  for (const n of el.querySelectorAll('.gg-turn')) n.setAttribute('transform', `rotate(${m.turn})`);
  const d = el.querySelector('.gg-digits');
  if (d && el._ggDigits !== m.digits) d.innerHTML = el._ggDigits = m.digits;
}

let ids = 0; // (every drawing on the page shares one id space)
/** The gauge as SVG markup, in a box w × h. */
export function gaugeSvg(c, g, w, h) {
  const id = 'gg' + ++ids, [lo, hi] = gaugeRange(c), O = Math.min(w, h) / 2 - 2, F = O * 0.885; // (O: the outside of the rim, F: the dial)
  const ink = hex(c.ink, GAUGE_LOOK.ink), face = hex(c.face, GAUGE_LOOK.face), red = hex(c.needleColor, GAUGE_LOOK.needleColor);
  const m = moving(c, g), defs = [], out = [];
  const ang = (v) => START + (SWEEP * (v - lo)) / (hi - lo);
  const at = (deg, r) => `${n2(r * Math.cos(deg * RAD))},${n2(r * Math.sin(deg * RAD))}`;
  const arc = (r, a, b) => `A${n2(r)},${n2(r)} 0 ${Math.abs(b - a) > 180 ? 1 : 0} ${b > a ? 1 : 0} ${at(b, r)}`;
  const ring = (r1, r2, a, b) => `M${at(a, r1)}${arc(r1, a, b)}L${at(b, r2)}${arc(r2, b, a)}Z`;
  const stops = (list) => list.map(([o, col, op]) => `<stop offset="${o}" stop-color="${col}"${op === undefined ? '' : ` stop-opacity="${op}"`}/>`).join('');
  const linear = (k, x1, y1, x2, y2, list) => { defs.push(`<linearGradient id="${id}${k}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops(list)}</linearGradient>`); return `url(#${id}${k})`; };
  const radial = (k, list, { cx = 0.5, cy = 0.5, r = 0.5 } = {}) => { defs.push(`<radialGradient id="${id}${k}" cx="${cx}" cy="${cy}" r="${r}">${stops(list)}</radialGradient>`); return `url(#${id}${k})`; };
  const disc = (r, fill, y = 0, more = '') => out.push(`<circle cy="${n2(y)}" r="${n2(r)}" fill="${fill}"${more}/>`);
  const text = (x, y, s, size, more = '') => `<text x="${n2(x)}" y="${n2(y)}" font-size="${n2(size)}" text-anchor="middle" dominant-baseline="central" fill="${ink}"${more}>${esc(s)}</text>`;

  // the rim: polished metal, lit from the top left, with a groove and a dark lip down to the dial
  disc(O * 1.015, '#000000', O * 0.012, ' fill-opacity="0.35"');
  disc(O, linear('a', 0.15, 0, 0.85, 1, [[0, '#fbfcfd'], [0.18, '#b4bac2'], [0.38, '#5b626c'], [0.52, '#30353c'], [0.66, '#6d757f'], [0.84, '#d5dae0'], [1, '#7b838d']]));
  disc(O * 0.968, linear('b', 0.15, 0, 0.85, 1, [[0, '#6a717a'], [0.25, '#e6eaee'], [0.45, '#8f97a1'], [0.62, '#23272d'], [0.85, '#59606a'], [1, '#c9cfd6']]));
  disc(O * 0.93, linear('c', 0.2, 0, 0.8, 1, [[0, '#07080a'], [0.5, '#1b1f25'], [1, '#5d6570']]));
  disc(F, face);
  disc(F, radial('d', [[0, mix(face, '#ffffff', 0.2)], [0.45, mix(face, '#ffffff', 0.07)], [0.8, face], [1, mix(face, '#000000', 0.45)]], { cy: 0.42, r: 0.6 }));

  // the coloured regions, on a faint track all the way round, each lit along its outer edge
  const r1 = F * 0.965, r2 = F * 0.865;
  out.push(`<path d="${ring(r1, r2, START, START + SWEEP)}" fill="${ink}" fill-opacity="0.07"/>`);
  const sheen = radial('e', [[0.88, '#000000', 0.32], [0.93, '#000000', 0], [0.95, '#ffffff', 0.05], [0.985, '#ffffff', 0.42], [1, '#ffffff', 0.1]]);
  const labels = [];
  (Array.isArray(c.zones) ? c.zones : []).forEach((z, i) => {
    const from = Math.max(lo, Math.min(fin(z?.from, lo), fin(z?.to, hi))), to = Math.min(hi, Math.max(fin(z?.from, lo), fin(z?.to, hi)));
    if (!(to > from)) return;
    const gap = 0.35, a = ang(from) + (from > lo ? gap : 0), b = Math.max(a + 0.1, ang(to) - (to < hi ? gap : 0)), col = hex(z.color, '#888888');
    out.push(`<path d="${ring(r1, r2, a, b)}" fill="${col}"/>`);
    const s = String(z.label ?? '').trim();
    if (!s) return;
    // its label runs along the band, the other way round where it would be upside down, and only as big as fits
    const mid = (a + b) / 2, flip = mid < 170 || mid > 370, rt = (r1 + r2) / 2, size = Math.min(F * 0.072, ((b - a) * RAD * rt * 0.9) / (s.length * 0.68));
    if (size < F * 0.03) return;
    const r = rt + (flip ? size * 0.35 : -size * 0.35);
    defs.push(`<path id="${id}z${i}" d="${flip ? `M${at(b, r)}${arc(r, b, a)}` : `M${at(a, r)}${arc(r, a, b)}`}"/>`);
    labels.push(`<text font-size="${n2(size)}" font-weight="700" letter-spacing="${n2(size * 0.06)}" text-anchor="middle" fill="${light(col) > 0.55 ? '#14171b' : '#ffffff'}"><textPath href="#${id}z${i}" startOffset="50%">${esc(s)}</textPath></text>`);
  });
  out.push(`<g clip-path="url(#${id}t)"><circle r="${n2(r1)}" fill="${sheen}"/></g>`, ...labels);
  defs.push(`<clipPath id="${id}t"><path d="${ring(r1, r2, START, START + SWEEP)}"/></clipPath>`);

  // the marks and their numbers
  const step = gaugeStep(c, lo, hi), first = Math.ceil(lo / step - 1e-6), marks = [[], []], nums = [], dec = Math.min(4, (String(+step.toPrecision(6)).split('.')[1] || '').length);
  const mark = (v, big) => marks[big ? 1 : 0].push(`M${at(ang(v), F * 0.84)}L${at(ang(v), F * (big ? 0.755 : 0.8))}`);
  const count = Math.floor((hi - lo) / step) + 1, size = F * Math.min(0.125, 1.25 / Math.max(6, count));
  for (let i = first - 1; i * step <= hi + step * 1e-6; i++) {
    for (let j = 1; j < 5; j++) { const v = (i + j / 5) * step; if (v > lo && v < hi) mark(v, false); }
    if (i < first) continue;
    const v = i * step, a = ang(v) * RAD, s = Math.abs(v) >= 10000 ? `${+(v / 1000).toFixed(1)}k` : shown(v, dec), rn = F * 0.755 - size * (0.55 + 0.27 * Math.abs(Math.cos(a)) * s.length);
    mark(v, true);
    nums.push(text(rn * Math.cos(a), rn * Math.sin(a), s, size, ' font-weight="600"'));
  }
  out.push(`<path d="${marks[0].join('')}" stroke="${ink}" stroke-opacity="0.6" stroke-width="${n2(F * 0.009)}"/>`, `<path d="${marks[1].join('')}" stroke="${ink}" stroke-width="${n2(F * 0.02)}"/>`, ...nums);
  if (c.title) out.push(text(0, -F * 0.34, c.title, F * Math.min(0.1, 1.1 / String(c.title).length), ' font-weight="600"'));
  if (c.unit) out.push(text(0, F * 0.29, c.unit, F * Math.min(0.08, 0.9 / String(c.unit).length), ' fill-opacity="0.65"'));

  // the display: a dark window let into the dial
  if (c.digital) {
    const n = cells(c), wide = n * DIGIT - (DIGIT - 1), k = Math.min(F * 0.122, (F * 0.46) / wide), dw = wide * k + F * 0.1, dh = 1.7 * k + F * 0.08, y = F * 0.62;
    const box = (grow, fill, more = '') => `<rect x="${n2(-dw / 2 - grow)}" y="${n2(y - dh / 2 - grow)}" width="${n2(dw + 2 * grow)}" height="${n2(dh + 2 * grow)}" rx="${n2(F * 0.035 + grow)}" fill="${fill}"${more}/>`;
    out.push(box(F * 0.016, linear('f', 0, 0, 0, 1, [[0, '#050608'], [0.5, '#2b3038'], [1, '#8a929c']])));
    out.push(box(0, linear('g', 0, 0, 0, 1, [[0, '#020304'], [0.35, '#0a0f14'], [1, '#121a21']])));
    out.push(`<g class="gg-digits" transform="translate(${n2((-wide * k) / 2 + k * 0.08)} ${n2(y - 0.85 * k)}) scale(${+k.toFixed(3)}) skewX(-5)">${m.digits}</g>`);
    out.push(`<rect x="${n2(-dw / 2)}" y="${n2(y - dh / 2)}" width="${n2(dw)}" height="${n2(dh * 0.42)}" rx="${n2(F * 0.03)}" fill="#ffffff" fill-opacity="0.05"/>`);
  }

  // the needle: its soft shadow on the dial, then two faces meeting at a ridge, on a domed hub
  const tip = F * 0.83, tail = -F * 0.2, wn = F * 0.03, blade = (k) => `M${n2(tail)},${n2(-wn * 0.75 * k)}L0,${n2(-wn * k)}L${n2(tip)},${n2(-F * 0.005 * k)}L${n2(tip)},${n2(F * 0.005 * k)}L0,${n2(wn * k)}L${n2(tail)},${n2(wn * 0.75 * k)}Z`;
  const turned = (inner) => `<g class="gg-turn" transform="rotate(${m.turn})">${inner}</g>`;
  out.push(`<g transform="translate(${n2(F * 0.012)} ${n2(F * 0.03)})" fill="#000000" fill-opacity="0.13">${turned([2.1, 1.6, 1.1].map((k) => `<path d="${blade(k)}" stroke="#000000" stroke-opacity="0.1" stroke-width="${n2(F * 0.008 * k)}" stroke-linejoin="round"/>`).join(''))}<circle r="${n2(F * 0.15)}"/><circle r="${n2(F * 0.135)}"/></g>`);
  out.push(turned(`<path d="${blade(1)}" fill="${mix(red, '#000000', 0.28)}"/><path d="M${n2(tail)},${n2(-wn * 0.75)}L0,${n2(-wn)}L${n2(tip)},${n2(-F * 0.005)}L${n2(tip)},0L${n2(tail)},0Z" fill="${mix(red, '#ffffff', 0.22)}"/>`));
  disc(F * 0.125, linear('h', 0.2, 0, 0.8, 1, [[0, '#d9dee4'], [0.45, '#59616b'], [1, '#14171b']]));
  disc(F * 0.108, radial('i', [[0, '#6b737e'], [0.45, '#333942'], [1, '#0d0f12']], { cx: 0.36, cy: 0.28, r: 0.8 }));

  // the glass: the rim's shade round its edge, the sky across its top, a glint, and the light coming back up at the bottom
  disc(F, radial('j', [[0.82, '#000000', 0], [0.95, '#000000', 0.22], [1, '#000000', 0.6]], { cy: 0.515, r: 0.505 }));
  defs.push(`<clipPath id="${id}q"><circle r="${n2(F * 0.985)}"/></clipPath>`);
  const sky = linear('k', 0.35, 0, 0.6, 1, [[0, '#ffffff', 0.42], [0.45, '#ffffff', 0.13], [1, '#ffffff', 0.02]]), glint = radial('l', [[0, '#ffffff', 0.55], [0.4, '#ffffff', 0.16], [1, '#ffffff', 0]]), low = linear('m', 0, 0, 0, 1, [[0, '#cfe6ff', 0], [0.86, '#cfe6ff', 0], [1, '#cfe6ff', 0.3]]);
  out.push(`<g clip-path="url(#${id}q)"><path d="M${n2(-F)},${n2(-F)}H${n2(F)}V${n2(-F * 0.3)}C${n2(F * 0.45)},${n2(-F * 0.02)} ${n2(-F * 0.4)},${n2(-F * 0.1)} ${n2(-F)},${n2(F * 0.22)}Z" fill="${sky}"/>`
    + `<ellipse cx="${n2(-F * 0.5)}" cy="${n2(-F * 0.66)}" rx="${n2(F * 0.42)}" ry="${n2(F * 0.13)}" transform="rotate(-37 ${n2(-F * 0.5)} ${n2(-F * 0.66)})" fill="${glint}"/></g>`
    + `<circle r="${n2(F * 0.975)}" fill="${low}"/><circle r="${n2(F * 0.99)}" fill="none" stroke="#ffffff" stroke-opacity="0.12" stroke-width="${n2(F * 0.008)}"/>`);
  return `<defs>${defs.join('')}</defs><g transform="translate(${n2(w / 2)} ${n2(h / 2)})">${out.join('')}</g>`;
}
