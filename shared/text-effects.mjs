// Text effects, as After Effects' text animators: they move, turn, fade and colour a text's letters, words or lines one after another.
// The library of them, a saved one checked, and what each does at a time. Plain data and functions (no DOM): the editor (editor/text-fx.mjs draws
// them) and the MCP tools both use this.
//
// A text layer (art of type 'text') may hold
//   tfx: [{ type, by, order, dur, delay, spread, repeat, gap, back?, amount?, color? }, …]   up to MAX_TEXT_FX of them, all at work at once
//     type    one of TEXT_FX
//     by      what moves as one piece: 'char' | 'word' | 'line' | 'all'
//     order   which goes first: 'forward' | 'back' | 'centre' | 'edges' | 'random'
//     dur     how long one run takes over the whole text, seconds
//     delay   when the first run starts, seconds after the text comes in
//     spread  0: every piece moves together; 100: one piece at a time (the next starts as the last one ends)
//     repeat  how many times it runs; 0: over and over (also while the scene waits at a click stop, and after its end)
//     gap     the intermission: how long the text rests between one run and the next, seconds
//     back    true: a text that came in goes out again (one that went comes back) the same way before the next run
//     amount  how strong, % (where the effect has a strength)    color  its colour (where it has one)

export const MAX_TEXT_FX = 6;
export const TEXT_BY = [['char', 'Letters'], ['word', 'Words'], ['line', 'Lines'], ['all', 'Whole text']];
export const TEXT_ORDER = [['forward', 'First to last'], ['back', 'Last to first'], ['centre', 'From the middle'], ['edges', 'From the ends'], ['random', 'Random']];
export const TEXT_GROUPS = [['in', 'Come in'], ['loop', 'While it is there'], ['out', 'Go out']];
export const TEXT_LIM = { dur: [0.1, 30], delay: [0, 600], spread: [0, 100], repeat: [0, 99], gap: [0, 60], amount: [10, 300] };

const T = (label, group, help, d = {}, more = {}) => ({ label, group, help, d: { by: 'char', order: 'forward', dur: 1.2, spread: 70, repeat: group === 'loop' ? 0 : 1, gap: 1, ...d }, ...more });
const AMT = { amount: true };
/** The library: { key: { label, group: in | loop | out, help, d: its usual settings, amount?: it has a strength, color?: its usual colour } } */
export const TEXT_FX = {
  typeIn: T('Typewriter', 'in', 'Typed out letter by letter, with a cursor', { dur: 1.8, spread: 100 }),
  fadeIn: T('Fade in', 'in', 'Each piece fades in after the one before'),
  riseIn: T('Rise', 'in', 'Rises into place from below, fading in', {}, AMT),
  dropIn: T('Drop and bounce', 'in', 'Falls in from above and bounces to a stop', { dur: 1.8, spread: 60 }, AMT),
  slideIn: T('Slide in', 'in', 'Slides in from the left', { by: 'word' }, AMT),
  popIn: T('Pop', 'in', 'Pops up from nothing, a little too big, then settles', { dur: 1.3 }),
  blurIn: T('Focus in', 'in', 'Comes into focus from a soft blur', { dur: 1.6 }, AMT),
  spinIn: T('Spin in', 'in', 'Spins up from nothing', { dur: 1.5 }, AMT),
  flipIn: T('Flip in', 'in', 'Flips open like a departure board', { dur: 1.4 }),
  trackIn: T('Draw together', 'in', 'The letters start far apart and close up into words', { dur: 1.4, spread: 0 }, AMT),
  decodeIn: T('Decode', 'in', 'Random characters that settle into the words', { dur: 1.8, spread: 60 }),
  gatherIn: T('Gather', 'in', 'Flies in from all over the place', { dur: 1.6, spread: 40, order: 'random' }, AMT),

  wave: T('Wave', 'loop', 'A wave runs through the letters', { dur: 1.6, spread: 60, gap: 0.5 }, AMT),
  bounce: T('Bounce', 'loop', 'Each piece hops, then hops again lower', { dur: 1.6, spread: 50 }, AMT),
  pulse: T('Pulse', 'loop', 'Swells and settles back', { by: 'all', dur: 0.8, gap: 0.6 }, AMT),
  shake: T('Shake', 'loop', 'Trembles', { dur: 0.7, spread: 0 }, AMT),
  swing: T('Swing', 'loop', 'Rocks from side to side and comes to rest', { by: 'word', dur: 1.6, spread: 30 }, AMT),
  jelly: T('Jelly', 'loop', 'Squashes and stretches, then settles', { dur: 1.4, spread: 40 }, AMT),
  turn: T('Turn over', 'loop', 'Each piece flips right over', { dur: 1.5, spread: 65 }),
  shine: T('Colour sweep', 'loop', 'A band of colour sweeps through the words', { dur: 1.4, spread: 75 }, { color: '#ffd23f' }),
  rainbow: T('Rainbow', 'loop', 'The letters run through all the colours', { dur: 3, spread: 0, gap: 0 }),
  glow: T('Glow', 'loop', 'Lights up and dims', { by: 'all', dur: 1.6, gap: 0.4 }, { ...AMT, color: '#ffd76a' }),
  highlight: T('Highlighter', 'loop', 'Marks one word after another, as a finger following the line', { by: 'word', dur: 2.4, spread: 90 }, { color: '#e8742f' }),
  neon: T('Neon flicker', 'loop', 'Stutters like a tired neon sign', { dur: 0.9, spread: 20, order: 'random', gap: 2 }, { ...AMT, color: '#ff5ad2' }),
  glitch: T('Glitch', 'loop', 'Jumps about in broken slices of colour', { dur: 0.5, spread: 0, gap: 2 }, AMT),
  blink: T('Blink', 'loop', 'Off and on again', { by: 'all', dur: 0.5, gap: 0.8 }),

  typeOut: T('Delete', 'out', 'Deleted letter by letter from the end', { dur: 1.2, spread: 100, order: 'back' }),
  fadeOut: T('Fade out', 'out', 'Each piece fades after the one before'),
  riseOut: T('Float away', 'out', 'Rises and fades away', {}, AMT),
  dropOut: T('Fall down', 'out', 'Loses its grip, tips over and falls', { dur: 1.6, order: 'random' }, AMT),
  slideOut: T('Slide out', 'out', 'Slides off to the right', { by: 'word', order: 'back' }, AMT),
  popOut: T('Shrink away', 'out', 'Swells a little, then shrinks to nothing'),
  blurOut: T('Blur out', 'out', 'Goes out of focus and is gone', { dur: 1.6 }, AMT),
  spinOut: T('Spin away', 'out', 'Spins away to nothing', { dur: 1.5 }, AMT),
  flipOut: T('Flip shut', 'out', 'Flips shut like a departure board', { dur: 1.4 }),
  trackOut: T('Drift apart', 'out', 'The letters spread out and fade', { dur: 1.4, spread: 0 }, AMT),
  decodeOut: T('Scramble', 'out', 'Breaks up into random characters, then is gone', { dur: 1.8, spread: 60 }),
  burstOut: T('Burst apart', 'out', 'Flies off in every direction', { dur: 1.2, spread: 10, order: 'random' }, AMT),
};

/** A new one of a type, with its usual settings. */
export function newTextFx(type) {
  const d = TEXT_FX[type];
  return cleanOne({ type, delay: 0, ...d.d, ...(d.amount ? { amount: 100 } : {}), ...(d.color ? { color: d.color } : {}) });
}
const oneOf = (list, v, d) => (list.some(([k]) => k === v) ? v : d);
function cleanOne(x) {
  const def = TEXT_FX[x?.type];
  if (!def) return null;
  const n = (k, d) => { const v = x[k], [lo, hi] = TEXT_LIM[k]; return v === null || v === '' || v === undefined || !Number.isFinite(+v) ? d : +Math.min(hi, Math.max(lo, +v)).toFixed(2); };
  return {
    type: x.type, by: oneOf(TEXT_BY, x.by, def.d.by), order: oneOf(TEXT_ORDER, x.order, def.d.order), dur: n('dur', def.d.dur), delay: n('delay', 0), spread: n('spread', def.d.spread),
    repeat: Math.round(n('repeat', def.d.repeat)), gap: n('gap', def.d.gap), ...(x.back === true && def.group !== 'loop' ? { back: true } : {}),
    ...(def.amount ? { amount: n('amount', 100) } : {}), ...(def.color ? { color: /^#[0-9a-f]{6}$/i.test(x.color || '') ? x.color : def.color } : {}),
  };
}
/** A layer's saved text effects checked (on load, and by the MCP tools). */
export function cleanTextFx(p) {
  if (p.tfx === undefined) return;
  const list = p.type === 'text' && Array.isArray(p.tfx) ? p.tfx.map(cleanOne).filter(Boolean).slice(0, MAX_TEXT_FX) : [];
  if (list.length) p.tfx = list; else delete p.tfx;
}
export const hasTextFx = (p) => p?.type === 'text' && Array.isArray(p.tfx) && p.tfx.length > 0;
/** Does it go on for ever? */
export const endless = (x) => x.repeat === 0;
/** One round, with the intermission after it: seconds. */
const roundLen = (x) => x.dur + x.gap + (x.back ? x.dur : 0);
/** How long after the text comes in an effect has finished (one that goes on for ever: its first run). */
export const textFxEnd = (x) => x.delay + (endless(x) ? 0 : (x.repeat - 1) * roundLen(x)) + x.dur;

/** Where an effect is t seconds after its text came in: { e: seconds into its run (0 to dur: 0 not begun, dur over), run: which one, on: is it running } */
export function runAt(x, t) {
  const u = t - x.delay;
  if (u < 0) return { e: 0, run: 0, on: false };
  const L = roundLen(x), run = endless(x) ? Math.floor(u / L + 1e-9) : Math.min(x.repeat - 1, Math.floor(u / L + 1e-9)), last = !endless(x) && run === x.repeat - 1, s = Math.max(0, u - run * L);
  if (s < x.dur) return { e: s, run, on: true };
  if (x.back && !last && s >= x.dur + x.gap) return { e: Math.max(0, 2 * x.dur + x.gap - s), run, on: true };
  return { e: x.dur, run, on: false };
}

/** How far through its own part each of n pieces is (0 to 1), e seconds into a run. */
export function piecesAt(x, n, e, seed = '') {
  const s = n > 1 ? x.spread / 100 : 0, own = x.dur * (1 - s * (1 - 1 / n)), room = x.dur - own, mid = (n - 1) / 2;
  const ranks = x.order === 'random' ? shuffled(n, seed) : null;
  return Array.from({ length: n }, (_, i) => {
    const f = n > 1 ? i / (n - 1) : 0, c = mid ? Math.abs(i - mid) / mid : 0;
    const at = x.order === 'back' ? 1 - f : x.order === 'centre' ? c : x.order === 'edges' ? 1 - c : ranks ? ranks[i] / Math.max(1, n - 1) : f;
    return e >= x.dur - 1e-9 ? 1 : Math.min(1, Math.max(0, (e - at * room) / own));
  });
}
/** 0 to n - 1 in a random order, the same one each time for the same seed. */
function shuffled(n, seed) {
  let h = 0;
  for (const ch of String(seed)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  const by = Array.from({ length: n }, (_, i) => i).sort((p, q) => rnd(p, h) - rnd(q, h)), ranks = [];
  by.forEach((i, k) => { ranks[i] = k; });
  return ranks;
}

const PI = Math.PI, out3 = (u) => 1 - (1 - u) ** 3, in3 = (u) => u ** 3;
const backOut = (u) => 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2; // (goes a little past 1, then settles)
const drop = (u) => { const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75; if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375; return n * (u -= 2.625 / d) * u + 0.984375; };
/** A random number (0 to 1) that is the same each time for the same numbers. */
const rnd = (a, b = 0, c = 0) => { let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 7, 668265263) ^ Math.imul(c + 13, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const GLYPHS = 'ABCDEFGHKLMNPRSTUVXYZ023456789#%&@$?!+=<>*';
const hue = (h) => { const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (0.6 - 0.4 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return '#' + f(0) + f(8) + f(4); };

/**
 * What a piece looks like, u (0 to 1) through its part of a run, or null where it is as it always is:
 *   { x, y (in letter heights), rot (degrees), sx, sy, op, blur (letter heights), glow (letter heights), glowColor, color, mix (0-1: how far to that colour), bg, bgOp, glyph, caret }
 * c: { i: which piece, mid: how many letters it is from the middle of its line, e: seconds into the run, run, smooth: runs back to back with no intermission }
 */
export function pieceLook(x, u, c) {
  const d = TEXT_FX[x.type], a = (x.amount ?? 100) / 100;
  if (d.group === 'loop') {
    if (u <= 0 || u >= 1) return null;
    const b = Math.sin(PI * u), fade = 1 - u, tick = Math.floor(c.e * 24);
    switch (x.type) {
      case 'wave': return { y: -0.45 * a * b * b };
      case 'bounce': return { y: -a * (u < 0.6 ? 0.6 * Math.sin((PI * u) / 0.6) : 0.2 * Math.sin((PI * (u - 0.6)) / 0.4)) };
      case 'pulse': { const s = 1 + 0.18 * a * b * b; return { sx: s, sy: s }; }
      case 'shake': return { x: 0.16 * a * b * (rnd(c.i, tick, 1) - 0.5), y: 0.16 * a * b * (rnd(c.i, tick, 2) - 0.5), rot: 9 * a * b * (rnd(c.i, tick, 3) - 0.5) };
      case 'swing': return { rot: 14 * a * Math.sin(4 * PI * u) * fade };
      case 'jelly': { const s = 0.3 * Math.min(2.5, a) * Math.sin(5 * PI * u) * fade * fade; return { sx: 1 + s, sy: 1 - s }; }
      case 'turn': return { sy: Math.cos(2 * PI * (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) ** 2)) };
      case 'shine': return { color: x.color, mix: b };
      case 'rainbow': return { color: hue((((c.i * 24 - u * 360) % 360) + 360) % 360), mix: c.smooth ? 1 : Math.min(1, 5 * b) };
      case 'glow': return { glow: 0.35 * a * b, glowColor: x.color };
      case 'highlight': return { bg: x.color, bgOp: Math.min(1, 4 * b) };
      case 'neon': { const off = rnd(c.i, Math.floor(c.e * 14), c.run + 5) < 0.45; return off ? { op: Math.max(0.05, 1 - 0.75 * a) } : { glow: 0.22 * a, glowColor: x.color }; }
      case 'glitch': { const k = Math.floor(c.e * 16), on = rnd(c.i, k, c.run) < 0.55; return on ? { x: 0.5 * a * (rnd(c.i, k, 21) - 0.5), y: 0.16 * a * (rnd(c.i, k, 22) - 0.5), sx: 1 + 0.4 * a * (rnd(c.i, k, 23) - 0.5), color: rnd(c.i, k, 24) < 0.5 ? '#ff2d6f' : '#21e6ff', mix: 0.85 } : null; }
      case 'blink': return { op: u > 0.15 && u < 0.85 ? 0 : 1 };
    }
    return null;
  }
  const comes = d.group === 'in', h = comes ? 1 - u : u; // (h: how far from being there: 1 is not there at all)
  if (h <= 0) return null;
  if (h >= 1) return { op: 0 };
  const far = comes ? 1 - out3(u) : in3(u), side = comes ? 1 : -1, op = 1 - h * h, r = (n) => rnd(c.i, n) * 2 - 1;
  switch (x.type.replace(/(In|Out)$/, '')) {
    case 'type': return { caret: true };
    case 'fade': return { op: 1 - h };
    case 'rise': return { y: 0.9 * a * far * side, op };
    case 'drop': return comes ? { y: -1.8 * a * (1 - drop(u)), op: Math.min(1, u * 5) } : { y: 3 * a * h * h, rot: 70 * a * r(1) * h, op: Math.min(1, 3 * (1 - h)) };
    case 'slide': return { x: -2 * a * far * side, op };
    case 'pop': { const s = Math.max(0, backOut(1 - h)); return { sx: s, sy: s, op: Math.min(1, 6 * (1 - h)) }; }
    case 'blur': return { blur: 0.4 * a * far, sx: 1 + 0.25 * far, sy: 1 + 0.25 * far, op };
    case 'spin': return { rot: -200 * a * far * side, sx: 1 - far, sy: 1 - far, op: Math.min(1, 4 * (1 - h)) };
    case 'flip': return { sy: Math.cos((PI / 2) * far), op: Math.min(1, 5 * (1 - h)) };
    case 'track': return { x: 0.6 * a * far * (c.mid ?? 0), op };
    case 'decode': return { glyph: GLYPHS[Math.floor(rnd(c.i, Math.floor(c.e * 18), c.run) * GLYPHS.length)], op: Math.min(1, 6 * (1 - h)) };
    case 'gather': case 'burst': return { x: 5 * a * far * r(1), y: 3.5 * a * far * r(2), rot: 200 * a * far * r(3), op: Math.min(1, 2 * (1 - h)) };
  }
  return { op: 1 - h };
}
