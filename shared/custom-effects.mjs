// Custom effects: layer effects, layer transitions, stage looks, stage events and scene transitions that are made, not built in (by an AI through the MCP
// tools, or by hand), kept in the theatre's library (data/effects.json, GET/PUT/DELETE /api/effects) and copied into each show that uses one
// (comp.effects), so a show still plays when it is moved or the library loses the effect.
//
// An effect is plain JSON, never code: numbers, colours and small expressions ("amount * k * (0.6 + 0.4 * sin(t * speed))") that are parsed
// here into a tree and evaluated against a fixed set of names and functions. Nothing in a definition can run script, load a file or reach
// the network: SVG filters are built from allowlisted primitives with setAttribute, and stage looks from gradients and particles we draw.
//
//   { id: 'my-…' (letters and hyphens), kind: 'layer' | 'transition' | 'look' | 'event' | 'scene', name, help?, icon?,
//     params?: { name: { type?: 'num' | 'color', default, min?, max?, unit?, label?, help? } }   (its settings: not for transitions)
//     layer:      fx?: { builtInSetting: expr }  filter?: { region?, primitives: [{ type: 'feGaussianBlur', in, stdDeviation: expr, result, … }] }
//                 dur? (a timed effect: it plays once, from its 'start' setting, and is off before and after), art?: [{ type, at, dur?, … }]
//     transition: dur, in: { channel: expr }, out?: { channel: expr }            (u: 0 → 1 through it, p: how much of the layer is there)
//     look:       grade?: { brightness: expr, … }, layers?: [{ gradient | color, blend, opacity }], particles?: [{ shape, count, … }]
//     event:      dur, look?: { channel: expr }, events?: [{ at, type: built-in event, dur?, setting: expr }]
//     scene:      dur, dirs?, order?: 'old' | 'new', backdrop?, old?: { channel: expr }, new?: { channel: expr }, cover?: { color, a }
//                 (a scene transition: what happens to the old scene and the new one; u: 0 → 1 through it, dirx / diry: where the new one comes from) }
//
// Registering one (registerCustomEffects) adds it to the shared catalog's tables (XPROPS, SPROPS, TRANSITIONS, TRANS_DUR, STAGE_EVENTS,
// EVENT_TAGS, SCENE_TRANS, SCENE_TRANS_DUR, DIR_TRANSITIONS), so everything that reads them (the pickers, the effect explorer, the cleaners, keyframes, the MCP checks) knows it.
// Code that keeps tables of its own (the editor's groups, the MCP's stripped copies) adds a hook with onCustomEffects.
// A layer effect's settings are XPROPS keys '<id>:<param>' (fx: id); a stage look's are SPROPS keys '<id>:<param>' (g: id); a stage event's
// settings are its params, as a built-in event's are. A transition (layer or scene) has none.

import { DIR_TRANSITIONS, EASES, EVENT_TAGS, SCENE_TRANS, SCENE_TRANS_DUR, SPROPS, STAGE_EVENTS, TRANSITIONS, TRANS_DUR, XPROPS } from './catalog.mjs';

export const ID_RE = /^my(-[a-z]+)+$/;
export const KINDS = ['layer', 'transition', 'look', 'event', 'scene'];
const PARAM_RE = /^[a-z][a-zA-Z0-9]{0,23}$/;
const MAX_EXPR = 400;
export const MAX_EFFECTS = 300;

// ---- expressions ------------------------------------------------------------------------------------------------------------------
// Numbers, #rrggbb colours ('#ff8800' or #ff8800), names, + - * / % ^ (power), comparisons, && || !, a ? b : c and calls of FUNCS.
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ramp = (u, a, b) => clamp01((u - a) / (b - a || 1e-9));
const hash = (i, s = 0) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };
const vnoise = (x, s = 0) => { const i = Math.floor(x), f = x - i, e = f * f * (3 - 2 * f); return (hash(i, s) * (1 - e) + hash(i + 1, s) * e) * 2 - 1; };
const bounceOut = (u) => { const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75; if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375; return n * (u -= 2.625 / d) * u + 0.984375; };
const elasticOut = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : 2 ** (-10 * u) * Math.sin((u * 10 - 0.75) * (2 * Math.PI / 3)) + 1);
export const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const hexRgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
function mixHex(a, b, u) {
  if (!isHex(a) || !isHex(b)) return NaN;
  const A = hexRgb(a), B = hexRgb(b), e = clamp01(u);
  return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * e).toString(16).padStart(2, '0')).join('');
}
/** The functions an expression can call: name → [fn, fewest args, most args, what it does]. */
export const FUNCS = {
  sin: [Math.sin, 1, 1, 'sine (radians)'], cos: [Math.cos, 1, 1, 'cosine'], tan: [Math.tan, 1, 1, 'tangent'], atan2: [Math.atan2, 2, 2, 'angle of y, x'],
  abs: [Math.abs, 1, 1], sign: [Math.sign, 1, 1], floor: [Math.floor, 1, 1], ceil: [Math.ceil, 1, 1], round: [Math.round, 1, 1], fract: [(x) => x - Math.floor(x), 1, 1, 'the part after the point'],
  sqrt: [Math.sqrt, 1, 1], pow: [Math.pow, 2, 2], exp: [Math.exp, 1, 1], log: [Math.log, 1, 1],
  min: [Math.min, 2, 8], max: [Math.max, 2, 8], clamp: [(x, a, b) => Math.max(a, Math.min(b, x)), 3, 3, 'x held between a and b'],
  lerp: [(a, b, u) => a + (b - a) * u, 3, 3, 'from a to b as u goes 0 to 1'], ramp: [ramp, 3, 3, 'ramp(u, a, b): 0 before a, 1 after b, a straight rise between'],
  smooth: [(u) => { u = clamp01(u); return u * u * (3 - 2 * u); }, 1, 1, '0 to 1, eased at both ends'],
  bump: [(u, a = 0, b = 1) => Math.sin(Math.PI * ramp(u, a, b)), 1, 3, 'bump(u, a, b): 0 at a, 1 halfway, 0 again at b'],
  easeIn: [(u) => EASES.in(clamp01(u)), 1, 1], easeOut: [(u) => EASES.out(clamp01(u)), 1, 1], easeInOut: [(u) => EASES.inout(clamp01(u)), 1, 1],
  bounce: [(u) => bounceOut(clamp01(u)), 1, 1, 'a ball dropping and bouncing to rest, 0 to 1'], elastic: [(u) => elasticOut(clamp01(u)), 1, 1, 'overshoots and wobbles to 1'],
  noise: [vnoise, 1, 2, 'noise(x, seed): smooth random wandering, -1 to 1'], rand: [(i, s = 0) => hash(Math.floor(i), s), 1, 2, 'rand(i, seed): a fixed random number 0 to 1 for each whole i'],
  mix: [mixHex, 3, 3, 'mix(colourA, colourB, u): the colour u of the way from A to B'],
};
const CONSTS = { pi: Math.PI, tau: Math.PI * 2 };
const OPS = {
  '||': [1, (a, b) => (a || b)], '&&': [2, (a, b) => (a && b)],
  '==': [3, (a, b) => +(a === b)], '!=': [3, (a, b) => +(a !== b)],
  '<': [4, (a, b) => +(a < b)], '>': [4, (a, b) => +(a > b)], '<=': [4, (a, b) => +(a <= b)], '>=': [4, (a, b) => +(a >= b)],
  '+': [5, (a, b) => a + b], '-': [5, (a, b) => a - b],
  '*': [6, (a, b) => a * b], '/': [6, (a, b) => a / b], '%': [6, (a, b) => a % b],
  '^': [8, (a, b) => a ** b],
};
function tokens(src) {
  const out = [], re = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|(#[0-9a-fA-F]{6}\b|'#[0-9a-fA-F]{6}'|"#[0-9a-fA-F]{6}")|([A-Za-z_]\w*)|(\|\||&&|==|!=|<=|>=|[-+*/%^()<>,?:!]))/y;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new Error(`can't read "${src.slice(i).trim().slice(0, 12)}"`);
    i = re.lastIndex;
    if (m[1] !== undefined) out.push({ k: 'n', v: +m[1] });
    else if (m[2] !== undefined) out.push({ k: 'c', v: m[2].replace(/['"]/g, '').toLowerCase() });
    else if (m[3] !== undefined) out.push({ k: 'id', v: m[3] });
    else out.push({ k: 'op', v: m[4] });
  }
  return out;
}
/**
 * An expression compiled: (env) → number or colour. names: the names it may use (its params and the variables of its context).
 * A number or a colour stands for itself. Throws with a message saying what is wrong.
 */
export function compileExpr(src, names) {
  if (typeof src === 'number') { if (!Number.isFinite(src)) throw new Error('is not a finite number'); return () => src; }
  if (typeof src !== 'string') throw new Error('is not a number, a colour or an expression');
  if (isHex(src.trim())) { const c = src.trim().toLowerCase(); return () => c; }
  if (src.length > MAX_EXPR) throw new Error(`is longer than ${MAX_EXPR} characters`);
  const ts = tokens(src);
  let i = 0, nodes = 0;
  const peek = () => ts[i], next = () => ts[i++];
  const expect = (v) => { const t = next(); if (!t || t.v !== v) throw new Error(`expected "${v}"${t ? ` but found "${t.v}"` : ' at the end'}`); };
  function primary() {
    if (++nodes > 200) throw new Error('is too long');
    const t = next();
    if (!t) throw new Error('ends too soon');
    if (t.k === 'n' || t.k === 'c') { const v = t.v; return () => v; }
    if (t.k === 'op' && t.v === '(') { const e = ternary(); expect(')'); return e; }
    if (t.k === 'op' && (t.v === '-' || t.v === '!' || t.v === '+')) {
      const a = binary(7);
      return t.v === '-' ? (env) => -a(env) : t.v === '!' ? (env) => +!a(env) : a;
    }
    if (t.k === 'id') {
      if (peek()?.v === '(') {
        const f = FUNCS[t.v];
        if (!f) throw new Error(`there is no function "${t.v}" (functions: ${Object.keys(FUNCS).join(', ')})`);
        next();
        const args = [];
        if (peek()?.v !== ')') { do args.push(ternary()); while (peek()?.v === ',' && next()); }
        expect(')');
        if (args.length < f[1] || args.length > f[2]) throw new Error(`${t.v}() takes ${f[1] === f[2] ? f[1] : `${f[1]} to ${f[2]}`} values, not ${args.length}`);
        const fn = f[0];
        return (env) => fn(...args.map((a) => a(env)));
      }
      if (t.v in CONSTS) { const v = CONSTS[t.v]; return () => v; }
      if (!names.includes(t.v)) throw new Error(`there is no "${t.v}" here (names: ${[...names, ...Object.keys(CONSTS)].join(', ')})`);
      const n = t.v;
      return (env) => env[n];
    }
    throw new Error(`"${t.v}" is out of place`);
  }
  function binary(min) {
    let a = primary();
    for (;;) {
      const t = peek(), op = t?.k === 'op' && OPS[t.v];
      if (!op || op[0] < min) return a;
      next();
      const b = binary(t.v === '^' ? op[0] : op[0] + 1), f = op[1], l = a;
      a = (env) => f(l(env), b(env));
    }
  }
  function ternary() {
    const c = binary(1);
    if (peek()?.v !== '?') return c;
    next();
    const a = ternary();
    expect(':');
    const b = ternary();
    return (env) => (c(env) ? a(env) : b(env));
  }
  const e = ternary();
  if (i < ts.length) throw new Error(`"${ts[i].v}" is out of place`);
  return e;
}
/** Compile with a path in the error ("look.dx: there is no "x" here"). */
const expr = (path, src, names) => { try { return compileExpr(src, names); } catch (e) { throw new Error(`${path}: ${e.message}`); } };

// ---- what each kind may hold ------------------------------------------------------------------------------------------------------
/** A transition's channels: what it does to the layer (the same as the built-in transitions'; see transLook in editor/animation.mjs). */
export const TRANS_CHANNELS = {
  op: 'opacity, 0 to 1 (times its own)', scale: 'size, times its own (1 as it is)', sx: 'width, times', sy: 'height, times', dx: 'moved right, in stage widths', dy: 'moved down, in stage heights',
  rot: 'turned, degrees', blur: 'blur, px on a 1000 px stage', glow: 'a white-blue glow, 0 to 1', hue: 'colours turned, degrees', shade: 'darkened, 0 to 1', neon: 'a neon flare, 0 to 1',
  iris: 'shown through a circle from its middle, 0 (none) to 1 (all)', dissolve: 'how much of it is there in specks, 0 to 1', pixels: 'how much of it is there in big pixels, 0 to 1',
  melt: 'melted, 0 to 1', swirl: 'swirled, 0 to 1', shatter: 'broken in shards, 0 to 1', smear: 'smeared sideways, px', sink: 'sunk into the ground, fractions of its height',
  blinds: 'shown through slats, 0 to 1', diamond: 'shown through a diamond, 0 to 1', checker: 'shown square by square, 0 to 1', burn: 'there but for burnt holes, 0 to 1',
  ink: 'there in ink blots, 0 to 1', brush: 'there in brush strokes, 0 to 1', fold: 'folded, 0 to 1',
  wipe: '[left, right, top, bottom]: fractions cut off each side',
};
/** A stage event's channels (see eventLook in editor/animation.mjs). */
export const EVENT_CHANNELS = {
  dx: 'the stage moved right, px on a 1000 px stage', dy: 'moved down, px', rot: 'turned, degrees', scale: 'zoomed, times (1 as it is)', ox: 'where it zooms towards, % across', oy: '% down',
  blur: 'blur, px', mblur: 'a sideways smear, px', hue: 'colours turned, degrees', glitch: 'a bad video signal, 0 to 1', trippy: 'wild colours, 0 to 1', sepia: 'an old photo, 0 to 1',
  impact: 'a stark negative, 0 to 1', still: 'washed out, 0 to 1', cool: 'soft and cool, 0 to 1', vhs: 'a worn tape, 0 to 1', timeScale: 'how fast the puppets move (1 normal, 0 frozen)',
  flash: '{ color, a }: lightened with a colour, a 0 to 1', dark: '{ color, a }: covered with a colour', vig: '{ color, a }: a colour round the edges',
  spot: '{ x, y (%), r (% of the width), a }: dark but for a pool of light', iris: '{ x, y (%), r (% of the width), color }: a circle, the rest covered',
};
/** A scene transition's channels, for the old scene and for the new one (see sceneSideCss). */
export const SCENE_CHANNELS = {
  op: 'opacity, 0 to 1', dx: 'moved right, in stage widths', dy: 'moved down, in stage heights', scale: 'size, times (1 as it is)', sx: 'width, times', sy: 'height, times',
  rot: 'turned, degrees', rotX: 'tipped back (in 3D), degrees', rotY: 'turned round (in 3D), degrees', ox: 'the point it turns and scales round, % across (50)', oy: '% down (50)',
  blur: 'blur, px on a 1000 px stage', brightness: 'times (1 as it is)', contrast: 'times (1)', saturate: 'times (1)', hue: 'colours turned, degrees',
  grayscale: '0 to 1', sepia: '0 to 1', invert: '0 to 1',
  iris: 'shown through a circle, its radius in stage diagonals (0 none, 0.5 all of it from the middle, 1 all of it from anywhere)', ix: 'the circle\'s middle, % across (50)', iy: '% down (50)',
  wipe: '[left, right, top, bottom]: fractions cut off each side (not with iris)',
};
const EVENT_OBJ = { flash: ['color', 'a'], dark: ['color', 'a'], vig: ['color', 'a'], spot: ['x', 'y', 'r', 'a'], iris: ['x', 'y', 'r', 'color'] };
/** A stage look's colour grade: name → [CSS filter, unit, as it is]. */
export const GRADES = { brightness: ['brightness', '%', 100], contrast: ['contrast', '%', 100], saturate: ['saturate', '%', 100], sepia: ['sepia', '%', 0], grayscale: ['grayscale', '%', 0], hue: ['hue-rotate', 'deg', 0], invert: ['invert', '%', 0], blur: ['blur', 'px', 0] };
export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'soft-light', 'hard-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
export const PARTICLE_SHAPES = ['dot', 'streak', 'flake', 'star', 'heart', 'spark', 'square', 'ring', 'leaf'];
export const PARTICLE_FROM = ['top', 'bottom', 'left', 'right', 'everywhere'];
/** A particle stream's settings: name → [default, min, max, what it is]. */
export const PARTICLE_PROPS = {
  count: [60, 0, 400, 'how many on the stage at once'], size: [6, 0.5, 200, 'px on a 1000 px stage'], sizeVary: [50, 0, 100, '% they differ in size'],
  speed: [80, 0, 2000, 'px a second'], angle: [90, 0, 360, 'which way they go, degrees: 90 down, 270 up, 0 right'], spread: [10, 0, 360, 'degrees they stray from it'],
  wobble: [10, 0, 200, 'px they sway from side to side'], spin: [0, 0, 1000, 'degrees a second they turn'], twinkle: [0, 0, 100, '% they blink'],
  opacity: [80, 0, 100, '%'], glow: [0, 0, 60, 'px of glow round each'],
};
/** What a timed layer effect can draw round its layer on the stage (editor/trans-art.mjs drawEffectArt): type → { setting: [default, min, max, what it is] }. */
export const LAYER_ART = {
  lightning: { help: 'Bolts of lightning striking down onto it from above the stage, each with a flash of the stage and a glow where it hits, and a crack of thunder',
    dur: [0.6, 0.1, 10, 'seconds the strikes take'], strikes: [3, 1, 8, 'how many bolts'], color: ['#bcd4ff', 'colour of the bolts\' glow'], flash: [55, 0, 100, '% the stage lights up as each strikes'], width: [100, 10, 400, '% thickness of the bolts'] },
  smoke: { help: 'Thin wisps of smoke curling up from the top of it, as if it were smouldering, fading as they rise',
    dur: [3, 0.2, 20, 'seconds it smokes'], amount: [6, 1, 30, 'how many wisps'], color: ['#7d7d7d', 'colour of the smoke'], rise: [180, 10, 800, 'how far they rise, px on a 1000 px stage'], spread: [60, 0, 100, '% of its width they come from'] },
  sparks: { help: 'A burst of hot sparks flying out of it and falling',
    dur: [0.9, 0.1, 10, 'seconds they fly'], amount: [24, 1, 120, 'how many sparks'], color: ['#ffe27a', 'colour of the sparks'], speed: [100, 10, 400, '% how fast they fly'] },
  laser: { help: 'A laser beam shooting out of it: out of a puppet\'s eye, the way its head faces, so it sweeps as the head turns ([headNod], or an action of its own); the eye flares up first, then the beam fires with a buzz. From anything but a puppet it leaves its middle, to the left',
    dur: [3, 0.3, 30, 'seconds from the eye lighting up to the beam going out'], color: ['#ff2418', 'colour of the beam\'s glow'], width: [100, 10, 500, '% thickness of the beam'], reach: [200, 5, 200, 'how far it goes, % of the stage\'s width (200: off the stage)'], angle: [0, -180, 180, 'degrees it is turned from straight ahead: + aims lower'] },
};
/** SVG filter primitives: type → { attributes: kind } (n: number(s), c: colour, e: [allowed words], r: a result name). Children for those that have them. */
const R = 'r', N = 'n', C = 'c';
const COMMON = { in: R, in2: R, result: R, x: N, y: N, width: N, height: N };
export const PRIMITIVES = {
  feBlend: { mode: ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'] },
  feColorMatrix: { type: ['matrix', 'saturate', 'hueRotate', 'luminanceToAlpha'], values: N },
  feComponentTransfer: { kids: ['feFuncR', 'feFuncG', 'feFuncB', 'feFuncA'] },
  feComposite: { operator: ['over', 'in', 'out', 'atop', 'xor', 'arithmetic', 'lighter'], k1: N, k2: N, k3: N, k4: N },
  feConvolveMatrix: { order: N, kernelMatrix: N, divisor: N, bias: N, targetX: N, targetY: N, edgeMode: ['duplicate', 'wrap', 'none'], preserveAlpha: ['true', 'false'] },
  feDiffuseLighting: { surfaceScale: N, diffuseConstant: N, 'lighting-color': C, kids: ['feDistantLight', 'fePointLight', 'feSpotLight'] },
  feDisplacementMap: { scale: N, xChannelSelector: ['R', 'G', 'B', 'A'], yChannelSelector: ['R', 'G', 'B', 'A'] },
  feDropShadow: { dx: N, dy: N, stdDeviation: N, 'flood-color': C, 'flood-opacity': N },
  feFlood: { 'flood-color': C, 'flood-opacity': N },
  feGaussianBlur: { stdDeviation: N, edgeMode: ['duplicate', 'wrap', 'none'] },
  feMerge: { kids: ['feMergeNode'] },
  feMorphology: { operator: ['erode', 'dilate'], radius: N },
  feOffset: { dx: N, dy: N },
  feSpecularLighting: { surfaceScale: N, specularConstant: N, specularExponent: N, 'lighting-color': C, kids: ['feDistantLight', 'fePointLight', 'feSpotLight'] },
  feTile: {},
  feTurbulence: { type: ['fractalNoise', 'turbulence'], baseFrequency: N, numOctaves: N, seed: N, stitchTiles: ['stitch', 'noStitch'] },
  // (children)
  feFuncR: { type: ['identity', 'table', 'discrete', 'linear', 'gamma'], tableValues: N, slope: N, intercept: N, amplitude: N, exponent: N, offset: N },
  feMergeNode: { in: R },
  feDistantLight: { azimuth: N, elevation: N },
  fePointLight: { x: N, y: N, z: N },
  feSpotLight: { x: N, y: N, z: N, pointsAtX: N, pointsAtY: N, pointsAtZ: N, specularExponent: N, limitingConeAngle: N },
};
PRIMITIVES.feFuncG = PRIMITIVES.feFuncB = PRIMITIVES.feFuncA = PRIMITIVES.feFuncR;
const CHILD_ONLY = ['feFuncR', 'feFuncG', 'feFuncB', 'feFuncA', 'feMergeNode', 'feDistantLight', 'fePointLight', 'feSpotLight'];
const NO_COMMON = CHILD_ONLY;
const RESULT_RE = /^[A-Za-z][\w-]{0,31}$/;
const camelToAttr = { floodColor: 'flood-color', floodOpacity: 'flood-opacity', lightingColor: 'lighting-color' };
/** A primitive's own type attribute (feTurbulence's fractalNoise, feFunc*'s linear…) is written kind, since type names the primitive. */
const attrName = (k) => (k === 'kind' ? 'type' : k);

// ---- checking a definition --------------------------------------------------------------------------------------------------------
const fail = (msg) => { throw new Error(msg); };
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const text = (v, max, path) => { if (v == null) return undefined; if (typeof v !== 'string') fail(`${path} must be text.`); const s = v.trim().slice(0, max); return s || undefined; };
const numIn = (v, lo, hi, path) => { if (!Number.isFinite(+v) || v === '' || v === null) fail(`${path} must be a number.`); const x = +v; if (x < lo || x > hi) fail(`${path} must be from ${lo} to ${hi}.`); return x; };
/** Turn a name into an id: "Pulse Glow" → "my-pulse-glow". */
export const effectId = (name) => 'my-' + String(name || '').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-').slice(0, 40);
/** The [action] name that fires a custom stage event: its id, letters only ("my-big-boom" → "mybigboom"). */
export const eventTag = (id) => id.replace(/[^a-z]/g, '');

/** Check params: returns { name: { type, default, min, max, unit, label, help } }. */
function cleanParams(ps, reserved) {
  if (ps == null) return {};
  if (!isObj(ps)) fail('params must be an object: { name: { default, min, max } }.');
  const out = {};
  const names = Object.keys(ps);
  if (names.length > 12) fail('An effect can have at most 12 params.');
  for (const n of names) {
    const p = ps[n], at = `params.${n}`;
    if (!PARAM_RE.test(n)) fail(`${at}: a param's name is a letter then letters or digits (camelCase), at most 24, like "amount" or "glowColor".`);
    if (reserved.includes(n) || n in FUNCS || n in CONSTS) fail(`${at}: "${n}" is taken (by a variable or a function); call it something else.`);
    if (!isObj(p)) fail(`${at} must be { default, min, max } (or { type: "color", default: "#rrggbb" }).`);
    const type = p.type ?? (isHex(p.default) ? 'color' : 'num');
    if (!['num', 'color'].includes(type)) fail(`${at}.type is "num" or "color".`);
    const q = { type, label: text(p.label, 40, `${at}.label`) || n.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()) };
    const help = text(p.help, 200, `${at}.help`); if (help) q.help = help;
    if (type === 'color') {
      if (!isHex(p.default)) fail(`${at}.default must be a #rrggbb colour.`);
      q.default = p.default.toLowerCase();
    } else {
      const min = numIn(p.min ?? 0, -100000, 100000, `${at}.min`), max = numIn(p.max ?? 100, -100000, 100000, `${at}.max`);
      if (!(max > min)) fail(`${at}: max must be more than min.`);
      q.min = min; q.max = max;
      q.default = numIn(p.default ?? min, min, max, `${at}.default`);
      const unit = text(p.unit, 8, `${at}.unit`); if (unit) q.unit = unit;
      if (p.step !== undefined) q.step = numIn(p.step, 0.001, max - min, `${at}.step`);
    }
    out[n] = q;
  }
  return out;
}
function checkExpr(v, path, names) { expr(path, v, names); return typeof v === 'string' ? v.trim() : v; }

function cleanFilter(f, names) {
  const list = Array.isArray(f) ? f : f?.primitives;
  if (!Array.isArray(list) || !list.length) fail('filter must be { primitives: [{ type: "feGaussianBlur", stdDeviation: 4, … }, …] } (or the list itself).');
  let count = 0;
  const prim = (x, path, allowed) => {
    if (++count > 60) fail('filter: at most 60 primitives (children included).');
    if (!isObj(x)) fail(`${path} must be an object like { type: "feGaussianBlur", stdDeviation: 4 }.`);
    const type = x.type;
    if (!allowed.includes(type)) fail(`${path}.type "${type}" is not allowed here. Use one of: ${allowed.join(', ')}.`);
    const spec = PRIMITIVES[type], out = { type };
    for (const [k0, v] of Object.entries(x)) {
      if (k0 === 'type' || k0 === 'children') continue;
      const k = camelToAttr[k0] || k0, kind = k === 'type' ? undefined : spec[attrName(k)] ?? (NO_COMMON.includes(type) ? undefined : COMMON[k]);
      if (kind === undefined || k === 'kids') fail(`${path}: ${type} has no "${k0}". It takes: ${[...Object.keys(spec).filter((a) => a !== 'kids').map((a) => (a === 'type' ? 'kind' : a)), ...(NO_COMMON.includes(type) ? [] : Object.keys(COMMON))].join(', ')}.`);
      const at = `${path}.${k0}`;
      if (kind === R) { if (typeof v !== 'string' || !RESULT_RE.test(v)) fail(`${at} is a result name (letters, digits, - and _) or SourceGraphic, SourceAlpha, BackgroundImage…`); out[k] = v; }
      else if (Array.isArray(kind)) { if (!kind.includes(String(v))) fail(`${at} is one of ${kind.join(', ')}.`); out[k] = String(v); }
      else if (kind === C) out[k] = checkExpr(v, at, names);
      else if (Array.isArray(v)) { if (!v.length || v.length > 400) fail(`${at}: a list of 1 to 400 numbers.`); out[k] = v.map((e, i) => checkExpr(e, `${at}[${i}]`, names)); }
      else out[k] = checkExpr(v, at, names);
    }
    if (x.children !== undefined) {
      if (!spec.kids) fail(`${path}: ${type} has no children.`);
      if (!Array.isArray(x.children)) fail(`${path}.children must be a list.`);
      out.children = x.children.map((c, i) => prim(c, `${path}.children[${i}]`, spec.kids));
    } else if (spec.kids && type !== 'feComponentTransfer') fail(`${path}: ${type} needs children (${spec.kids.join(', ')}).`);
    return out;
  };
  const top = Object.keys(PRIMITIVES).filter((k) => !CHILD_ONLY.includes(k));
  const out = { primitives: list.map((x, i) => prim(x, `filter.primitives[${i}]`, top)) };
  if (f.region !== undefined) {
    if (!isObj(f.region)) fail('filter.region is { x, y, width, height } in % of the layer\'s box (default -25, -25, 150, 150).');
    out.region = {};
    for (const k of ['x', 'y', 'width', 'height']) if (f.region[k] !== undefined) out.region[k] = numIn(f.region[k], k.length > 1 ? 1 : -200, 500, `filter.region.${k}`);
  }
  return out;
}

function cleanChannels(ch, path, names, allowed, objs = {}) {
  if (!isObj(ch)) fail(`${path} must be { channel: expression }. Channels: ${Object.keys(allowed).join(', ')}.`);
  const out = {};
  for (const [k, v] of Object.entries(ch)) {
    if (!(k in allowed)) fail(`${path} has no channel "${k}". Channels: ${Object.keys(allowed).join(', ')}.`);
    if (k === 'wipe') {
      if (!Array.isArray(v) || v.length < 1 || v.length > 4) fail(`${path}.wipe is [left, right, top, bottom]: fractions cut off each side.`);
      out.wipe = v.map((e, i) => checkExpr(e, `${path}.wipe[${i}]`, names));
    } else if (objs[k]) {
      if (!isObj(v)) fail(`${path}.${k} is { ${objs[k].join(', ')} }.`);
      out[k] = {};
      for (const [q, e] of Object.entries(v)) { if (!objs[k].includes(q)) fail(`${path}.${k} has no "${q}" (it has ${objs[k].join(', ')}).`); out[k][q] = checkExpr(e, `${path}.${k}.${q}`, names); }
      for (const q of objs[k]) if (out[k][q] === undefined) fail(`${path}.${k} needs ${q} too.`);
    } else out[k] = checkExpr(v, `${path}.${k}`, names);
  }
  return out;
}

const LAYER_VARS = ['k', 't'], TIMED_VARS = ['at', 'u'], TRANS_VARS = ['u', 'p', 'enter'], EVENT_VARS = ['u', 'at', 'dur', 'seed'], LOOK_VARS = ['t'], SCENE_VARS = ['u', 'dirx', 'diry', 'aspect', 'seed'];
/** What names each part of a definition may use (besides its params). */
export const VARIABLES = {
  layer: { fx: [], filter: LAYER_VARS, timed: TIMED_VARS, note: 'filter: k (px per stage px: multiply sizes by it), t (seconds, ever on). fx: the params only. A timed layer effect (with dur): fx, filter and art may also use at (seconds since it started) and u (0 → 1 through dur).' },
  transition: { channels: TRANS_VARS, note: 'u: 0 → 1 through the transition. p: how much of the layer is there (in: u, out: 1 - u). enter: 1 coming in, 0 going.' },
  look: { grade: [], particles: [], layers: LOOK_VARS, note: 'grade and particles: the params only. A layer\'s opacity may use t (seconds) to pulse or flicker.' },
  event: { channels: EVENT_VARS, note: 'u: 0 → 1 through it. at: seconds into it. dur: its length. seed: 0 to 1, the same every time for this event.' },
  scene: { channels: SCENE_VARS, note: 'u: 0 → 1 through it. dirx, diry: where the new scene comes from (right: dirx 1; left: -1; bottom: diry 1; top: -1; without dirs, as right). aspect: the stage\'s height / width. seed: 0 to 1, new each time it plays.' },
};

/** A definition checked and tidied (plain JSON, as stored), or an Error with what to fix. Every expression is compiled, then tried. */
export function checkEffect(def) {
  if (!isObj(def)) fail('An effect is an object: { id, kind, name, … }.');
  const kind = def.kind;
  if (!KINDS.includes(kind)) fail(`kind is one of ${KINDS.join(', ')}.`);
  const name = text(def.name, 40, 'name') || fail('Give the effect a name.');
  const id = def.id ? String(def.id) : effectId(name);
  if (!ID_RE.test(id)) fail(`id "${id}" must start "my-" and be lower-case letters and hyphens, like "my-pulse-glow".`);
  if (id.length > 40) fail('id is at most 40 characters.');
  const out = { id, kind, name };
  const help = text(def.help, 300, 'help'); if (help) out.help = help;
  const icon = text(def.icon, 4, 'icon'); if (icon) out.icon = icon;
  const reserved = [...new Set([...LAYER_VARS, ...TRANS_VARS, ...EVENT_VARS, ...LOOK_VARS, ...SCENE_VARS, ...(kind === 'layer' && def.dur !== undefined ? ['start'] : [])])];
  if ((kind === 'transition' || kind === 'scene') && def.params && Object.keys(def.params).length) fail('A transition has no params: put its numbers in its channels.');
  const params = cleanParams(def.params, reserved), pn = Object.keys(params);
  if (pn.length) out.params = params;
  const extra = Object.keys(def).filter((k) => !['id', 'kind', 'name', 'help', 'icon', 'params', ...{ layer: ['fx', 'filter', 'dur', 'art'], transition: ['dur', 'in', 'out'], look: ['grade', 'layers', 'particles'], event: ['dur', 'loop', 'look', 'events'], scene: ['dur', 'dirs', 'order', 'backdrop', 'old', 'new', 'cover'] }[kind]].includes(k));
  if (extra.length) fail(`A ${kind} effect has no ${extra.map((k) => `"${k}"`).join(', ')}.`);

  if (kind === 'layer') {
    if (def.dur !== undefined) out.dur = numIn(def.dur, 0.1, 30, 'dur');
    if (def.art !== undefined && !out.dur) fail('art is for a timed layer effect: give it dur (seconds) too.');
    if (!def.fx && !def.filter && !def.art) fail('A layer effect needs fx (built-in effects driven by its params), filter (an SVG filter) or, if timed, art, or a mix.');
    const tn = out.dur ? TIMED_VARS : [];
    if (def.fx !== undefined) {
      if (!isObj(def.fx)) fail('fx is { builtInSetting: expression }, e.g. { glow: "size", glowColor: "tint" } (get_catalog effects lists the settings).');
      out.fx = {};
      for (const [k, v] of Object.entries(def.fx)) {
        const d = XPROPS[k];
        if (!d?.fx || d.custom) fail(`fx: "${k}" is not a built-in effect setting (get_catalog effects lists them, e.g. glow, glowColor, blur, hue).`);
        out.fx[k] = checkExpr(v, `fx.${k}`, [...pn, ...tn]);
      }
    }
    if (def.filter !== undefined) out.filter = cleanFilter(def.filter, [...pn, ...LAYER_VARS, ...tn]);
    if (def.art !== undefined) {
      if (!Array.isArray(def.art) || !def.art.length || def.art.length > 8) fail('art is a list of 1 to 8 things drawn round the layer: [{ type, at (seconds into the effect), dur?, … }].');
      out.art = def.art.map((x, i) => {
        const at = `art[${i}]`, spec = LAYER_ART[x?.type];
        if (!spec) fail(`${at}.type is one of ${Object.keys(LAYER_ART).join(', ')}.`);
        const a = { type: x.type, at: numIn(x.at ?? 0, 0, out.dur, `${at}.at`) };
        for (const [k, v] of Object.entries(x)) {
          if (k === 'type' || k === 'at') continue;
          if (!spec[k] || k === 'help') fail(`${at}: ${x.type} has no "${k}" (it has at, ${Object.keys(spec).filter((q) => q !== 'help').join(', ')}).`);
          a[k] = k === 'dur' ? numIn(v, spec.dur[1], spec.dur[2], `${at}.dur`) : checkExpr(v, `${at}.${k}`, pn);
        }
        return a;
      });
    }
  } else if (kind === 'transition') {
    out.dur = numIn(def.dur ?? 0.8, 0.1, 10, 'dur');
    out.in = cleanChannels(def.in, 'in', TRANS_VARS, TRANS_CHANNELS);
    if (!Object.keys(out.in).length) fail('in needs at least one channel, e.g. { op: "p", scale: "lerp(0.5, 1, easeOut(p))" }.');
    if (def.out !== undefined) out.out = cleanChannels(def.out, 'out', TRANS_VARS, TRANS_CHANNELS);
  } else if (kind === 'look') {
    if (!def.grade && !def.layers && !def.particles) fail('A stage look needs grade (a colour grade), layers (colour or gradient overlays) or particles, or a mix.');
    if (def.grade !== undefined) {
      if (!isObj(def.grade)) fail(`grade is { ${Object.keys(GRADES).join(' | ')}: expression }.`);
      out.grade = {};
      for (const [k, v] of Object.entries(def.grade)) { if (!GRADES[k]) fail(`grade has no "${k}" (it has ${Object.keys(GRADES).join(', ')}).`); out.grade[k] = checkExpr(v, `grade.${k}`, pn); }
    }
    if (def.layers !== undefined) {
      if (!Array.isArray(def.layers) || def.layers.length > 8) fail('layers is a list of at most 8 overlays.');
      out.layers = def.layers.map((l, i) => cleanOverlay(l, `layers[${i}]`, pn));
    }
    if (def.particles !== undefined) {
      if (!Array.isArray(def.particles) || def.particles.length > 4) fail('particles is a list of at most 4 streams.');
      out.particles = def.particles.map((s, i) => cleanParticles(s, `particles[${i}]`, pn));
    }
  } else if (kind === 'event') {
    out.dur = numIn(def.dur ?? 1, 0.1, 10, 'dur');
    if (def.loop !== undefined) { if (typeof def.loop !== 'boolean') fail('loop is true (once it starts it goes round and round, on after the scene is over) or false.'); if (def.loop) out.loop = true; }
    if (!def.look && !def.events) fail('A stage event needs look (what happens to the stage over time) or events (built-in events at moments in it), or both.');
    const names = [...pn, ...EVENT_VARS];
    if (def.look !== undefined) out.look = cleanChannels(def.look, 'look', names, EVENT_CHANNELS, EVENT_OBJ);
    if (def.events !== undefined) {
      if (!Array.isArray(def.events) || def.events.length > 12) fail('events is a list of at most 12 built-in events: [{ at (seconds into this one), type, dur?, setting: value }].');
      out.events = def.events.map((x, i) => {
        const at = `events[${i}]`, d = STAGE_EVENTS[x?.type];
        if (!d || d.custom) fail(`${at}.type is a built-in stage event: ${Object.keys(STAGE_EVENTS).filter((k) => !STAGE_EVENTS[k].custom).join(', ')}.`);
        const e = { at: numIn(x.at ?? 0, 0, 10, `${at}.at`), type: x.type };
        if (x.dur !== undefined) e.dur = numIn(x.dur, 0.1, 10, `${at}.dur`);
        for (const [k, v] of Object.entries(x)) {
          if (['at', 'type', 'dur'].includes(k)) continue;
          if (!d.props[k]) fail(`${at}: ${x.type} has no "${k}" (it has ${Object.keys(d.props).join(', ') || 'no settings'}).`);
          e[k] = d.props[k].type === 'text' ? String(v).slice(0, 200) : checkExpr(v, `${at}.${k}`, pn);
        }
        return e;
      });
    }
  }
  if (kind === 'scene') {
    out.dur = numIn(def.dur ?? 1, 0.1, 10, 'dur');
    if (def.dirs !== undefined) { if (typeof def.dirs !== 'boolean') fail('dirs is true (it comes from a side: right, left, bottom, top, as dirx / diry) or false.'); if (def.dirs) out.dirs = true; }
    if (def.order !== undefined) { if (!['old', 'new'].includes(def.order)) fail('order is "old" (the old scene is drawn over the new one: the usual) or "new" (the new one over the old).'); if (def.order === 'new') out.order = 'new'; }
    if (def.backdrop !== undefined) { if (!isHex(def.backdrop)) fail('backdrop is a #rrggbb colour, behind both scenes (where neither covers the stage).'); out.backdrop = def.backdrop.toLowerCase(); }
    if (!def.old && !def.new) fail('A scene transition needs old (what happens to the old scene) or new (to the new one), or both, e.g. { old: { op: "1 - u" } }.');
    for (const side of ['old', 'new']) if (def[side] !== undefined) out[side] = cleanChannels(def[side], side, SCENE_VARS, SCENE_CHANNELS);
    if (def.cover !== undefined) {
      if (!isObj(def.cover)) fail('cover is { color, a }: a colour over both scenes, a (0 to 1) of the way, e.g. { color: "#000000", a: "1 - abs(u * 2 - 1)" }.');
      out.cover = { color: checkExpr(def.cover.color ?? '#000000', 'cover.color', SCENE_VARS), a: checkExpr(def.cover.a ?? 0, 'cover.a', SCENE_VARS) };
      for (const k of Object.keys(def.cover)) if (!['color', 'a'].includes(k)) fail(`cover has no "${k}" (it has color, a).`);
    }
  }
  const c = compileEffect(out); // (then try it, so an expression that only fails when run — a colour where a number goes — is caught now)
  tryEffect(c);
  return out;
}
function cleanOverlay(l, at, pn) {
  if (!isObj(l)) fail(`${at} is { color } or { gradient: { type, stops, … } }, with blend and opacity.`);
  const o = {};
  if (l.color !== undefined) o.color = checkExpr(l.color, `${at}.color`, pn);
  else if (isObj(l.gradient)) {
    const g = l.gradient, type = g.type ?? 'linear';
    if (!['linear', 'radial', 'conic'].includes(type)) fail(`${at}.gradient.type is linear, radial or conic.`);
    if (!Array.isArray(g.stops) || g.stops.length < 2 || g.stops.length > 12) fail(`${at}.gradient.stops: 2 to 12 stops, [{ color, at (%), alpha (0-1, optional) }].`);
    o.gradient = { type, stops: g.stops.map((s, i) => {
      const sp = `${at}.gradient.stops[${i}]`;
      if (!isObj(s)) fail(`${sp} is { color, at (%), alpha? }.`);
      const q = { color: checkExpr(s.color ?? '#000000', `${sp}.color`, pn), at: checkExpr(s.at ?? (i / (g.stops.length - 1)) * 100, `${sp}.at`, pn) };
      if (s.alpha !== undefined) q.alpha = checkExpr(s.alpha, `${sp}.alpha`, pn);
      return q;
    }) };
    for (const k of ['angle', 'x', 'y']) if (g[k] !== undefined) o.gradient[k] = checkExpr(g[k], `${at}.gradient.${k}`, pn);
    if (g.shape !== undefined) { if (!['circle', 'ellipse'].includes(g.shape)) fail(`${at}.gradient.shape is circle or ellipse.`); o.gradient.shape = g.shape; }
    if (g.repeat !== undefined) o.gradient.repeat = !!g.repeat;
  } else fail(`${at} needs color or gradient.`);
  if (l.blend !== undefined) { if (!BLEND_MODES.includes(l.blend)) fail(`${at}.blend is one of ${BLEND_MODES.join(', ')}.`); o.blend = l.blend; }
  if (l.opacity !== undefined) o.opacity = checkExpr(l.opacity, `${at}.opacity`, [...pn, ...LOOK_VARS]);
  for (const k of Object.keys(l)) if (!['color', 'gradient', 'blend', 'opacity'].includes(k)) fail(`${at} has no "${k}" (it has color or gradient, blend, opacity).`);
  return o;
}
function cleanParticles(s, at, pn) {
  if (!isObj(s)) fail(`${at} is { shape, count, size, speed, angle, color, … }.`);
  const o = { shape: s.shape ?? 'dot', from: s.from ?? 'top' };
  if (!PARTICLE_SHAPES.includes(o.shape)) fail(`${at}.shape is one of ${PARTICLE_SHAPES.join(', ')}.`);
  if (!PARTICLE_FROM.includes(o.from)) fail(`${at}.from is one of ${PARTICLE_FROM.join(', ')}.`);
  const colors = s.colors ?? (s.color !== undefined ? [s.color] : ['#ffffff']);
  if (!Array.isArray(colors) || !colors.length || colors.length > 8) fail(`${at}.colors is a list of 1 to 8 colours (or give color).`);
  o.colors = colors.map((c, i) => checkExpr(c, `${at}.colors[${i}]`, pn));
  for (const k of Object.keys(PARTICLE_PROPS)) if (s[k] !== undefined) o[k] = checkExpr(s[k], `${at}.${k}`, pn);
  if (s.blend !== undefined) { if (!BLEND_MODES.includes(s.blend)) fail(`${at}.blend is one of ${BLEND_MODES.join(', ')}.`); o.blend = s.blend; }
  for (const k of Object.keys(s)) if (!['shape', 'from', 'color', 'colors', 'blend', ...Object.keys(PARTICLE_PROPS)].includes(k)) fail(`${at} has no "${k}" (it has shape, from, color(s), blend, ${Object.keys(PARTICLE_PROPS).join(', ')}).`);
  return o;
}

// ---- compiled: ready to run -------------------------------------------------------------------------------------------------------
const mapVals = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v, k)]));
/** A checked definition compiled: { def, defaults, fx?, filter?, in?, out?, grade?, layers?, particles?, look?, events? } of functions. */
export function compileEffect(def) {
  const pn = Object.keys(def.params || {}), c = { def, defaults: mapVals(def.params || {}, (p) => p.default) };
  const ch = (o, names) => mapVals(o, (v, k) => (k === 'wipe' ? v.map((e, i) => expr(`wipe[${i}]`, e, names)) : isObj(v) ? mapVals(v, (e, q) => expr(`${k}.${q}`, e, names)) : expr(k, v, names)));
  const tn = def.kind === 'layer' && def.dur ? TIMED_VARS : [];
  if (def.fx) c.fx = mapVals(def.fx, (v, k) => expr(`fx.${k}`, v, [...pn, ...tn]));
  if (def.art) c.art = def.art.map((a) => ({ ...a, ...mapVals(Object.fromEntries(Object.entries(a).filter(([k]) => !['type', 'at', 'dur'].includes(k))), (v, k) => expr(`art.${k}`, v, pn)) }));
  if (def.filter) {
    const names = [...pn, ...LAYER_VARS, ...tn];
    const prim = (p) => ({ type: p.type, attrs: Object.entries(p).filter(([k]) => k !== 'type' && k !== 'children').map(([k, v]) => {
      const kind = PRIMITIVES[p.type][attrName(k)] ?? COMMON[k];
      if (kind === R || Array.isArray(kind)) return { k: attrName(k), fixed: v };
      const fs = (Array.isArray(v) ? v : [v]).map((e) => expr(`filter ${p.type}.${k}`, e, names));
      const uses = (Array.isArray(v) ? v : [v]).some((e) => typeof e === 'string' && /\bt\b/.test(e));
      return { k, fs, colour: kind === C, live: uses };
    }), children: (p.children || []).map(prim) });
    c.filter = { region: def.filter.region, prims: def.filter.primitives.map(prim) };
    const live = (p) => p.attrs.some((a) => a.live) || p.children.some(live);
    c.filterLive = c.filter.prims.some(live);
  }
  if (def.in) c.in = ch(def.in, TRANS_VARS);
  if (def.out) c.out = ch(def.out, TRANS_VARS);
  if (def.grade) c.grade = mapVals(def.grade, (v, k) => expr(`grade.${k}`, v, pn));
  if (def.layers) c.layers = def.layers.map((l) => ({
    ...l, color: l.color !== undefined ? expr('color', l.color, pn) : undefined,
    gradient: l.gradient && { ...l.gradient, stops: l.gradient.stops.map((s) => mapVals(s, (v, k) => expr(`stop.${k}`, v, pn))), ...mapVals(Object.fromEntries(['angle', 'x', 'y'].filter((k) => l.gradient[k] !== undefined).map((k) => [k, l.gradient[k]])), (v, k) => expr(k, v, pn)) },
    opacity: l.opacity !== undefined ? expr('opacity', l.opacity, [...pn, ...LOOK_VARS]) : undefined,
    liveOpacity: typeof l.opacity === 'string' && /\bt\b/.test(l.opacity),
  }));
  if (def.particles) c.particles = def.particles.map((s) => ({ ...s, colors: s.colors.map((e) => expr('color', e, pn)), ...mapVals(Object.fromEntries(Object.keys(PARTICLE_PROPS).filter((k) => s[k] !== undefined).map((k) => [k, s[k]])), (v, k) => expr(k, v, pn)) }));
  if (def.look) c.look = ch(def.look, [...pn, ...EVENT_VARS]);
  for (const side of ['old', 'new']) if (def.kind === 'scene' && def[side]) c[side] = ch(def[side], SCENE_VARS);
  if (def.cover) c.cover = { color: expr('cover.color', def.cover.color, SCENE_VARS), a: expr('cover.a', def.cover.a, SCENE_VARS) };
  if (def.events) c.events = def.events.map((e) => ({ ...e, ...mapVals(Object.fromEntries(Object.entries(e).filter(([k]) => !['at', 'type', 'dur'].includes(k) && STAGE_EVENTS[e.type].props[k]?.type !== 'text')), (v, k) => expr(k, v, pn)) }));
  return c;
}
const num = (v, at) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${at} gave ${typeof v === 'string' ? `the colour ${v}` : String(v)}, not a number`); return v; };
const col = (v, at) => { if (!isHex(v)) throw new Error(`${at} gave ${String(v)}, not a #rrggbb colour`); return v; };
/** Run every expression of a compiled effect at a few moments with its default params, so one that fails when run is found now. */
function tryEffect(c) {
  const d = c.def, env = { ...c.defaults, k: 1, t: 0.37, u: 0.5, p: 0.5, enter: 1, at: 0.4, dur: d.dur || 1, seed: 0.5, dirx: 1, diry: 0, aspect: 0.5625 };
  for (const u of [0, 0.5, 1]) {
    Object.assign(env, { u, p: u, at: u * (d.dur || 1), t: u * 3.1 });
    if (c.fx) for (const [k, f] of Object.entries(c.fx)) (XPROPS[k].type === 'color' ? col : num)(f(env), `fx.${k}`);
    if (c.art) c.art.forEach((a, i) => { for (const [k, f] of Object.entries(a)) if (typeof f === 'function') (LAYER_ART[a.type][k][0][0] === '#' ? col : num)(f(env), `art[${i}].${k}`); });
    if (c.filter) { const walk = (p) => { for (const a of p.attrs) if (a.fs) a.fs.forEach((f) => (a.colour ? col : num)(f(env), `filter ${p.type}.${a.k}`)); p.children.forEach(walk); }; c.filter.prims.forEach(walk); }
    if (d.kind === 'scene') {
      for (const side of ['old', 'new']) if (c[side]) for (const [k, f] of Object.entries(c[side])) (Array.isArray(f) ? f : [f]).forEach((g) => num(g(env), `${side}.${k}`));
      if (c.cover) { col(c.cover.color(env), 'cover.color'); num(c.cover.a(env), 'cover.a'); }
    } else for (const dir of ['in', 'out']) if (c[dir]) for (const [k, f] of Object.entries(c[dir])) (Array.isArray(f) ? f : [f]).forEach((g) => num(g(env), `${dir}.${k}`));
    if (c.grade) for (const [k, f] of Object.entries(c.grade)) num(f(env), `grade.${k}`);
    if (c.layers) c.layers.forEach((l, i) => {
      if (l.color) col(l.color(env), `layers[${i}].color`);
      if (l.gradient) { l.gradient.stops.forEach((s, j) => { col(s.color(env), `layers[${i}] stop ${j} color`); num(s.at(env), `layers[${i}] stop ${j} at`); if (s.alpha) num(s.alpha(env), `layers[${i}] stop ${j} alpha`); }); for (const k of ['angle', 'x', 'y']) if (l.gradient[k]) num(l.gradient[k](env), `layers[${i}].gradient.${k}`); }
      if (l.opacity) num(l.opacity(env), `layers[${i}].opacity`);
    });
    if (c.particles) c.particles.forEach((s, i) => { s.colors.forEach((f) => col(f(env), `particles[${i}] colour`)); for (const k of Object.keys(PARTICLE_PROPS)) if (s[k]) num(s[k](env), `particles[${i}].${k}`); });
    if (c.look) for (const [k, f] of Object.entries(c.look)) {
      if (typeof f === 'function') num(f(env), `look.${k}`);
      else for (const [q, g] of Object.entries(f)) (q === 'color' ? col : num)(g(env), `look.${k}.${q}`);
    }
    if (c.events) c.events.forEach((e, i) => { for (const [k, v] of Object.entries(e)) if (typeof v === 'function') (STAGE_EVENTS[e.type].props[k].type === 'color' ? col : num)(v(env), `events[${i}].${k}`); });
  }
}

// ---- the registry: what is known now, in the catalog's tables ---------------------------------------------------------------------
/** The custom effects registered: id → compiled (see compileEffect), with .from: 'library' | 'show'. */
export const CUSTOM = new Map();
const hooks = [];
/** Run add(def) as each effect is registered and remove(id) as it is taken away (for tables of one's own). */
export function onCustomEffects(hook) { hooks.push(hook); for (const c of CUSTOM.values()) hook.add(c.def); }
const settingKey = (id, p) => `${id}:${p}`;
/** A custom layer effect's or stage look's setting keys → param name: { 'my-x:amount': 'amount' }. */
export const settingKeys = (def) => Object.fromEntries(Object.keys(def.params || {}).map((p) => [settingKey(def.id, p), p]));

function addToTables(def) {
  const ps = def.params || {}, lim = (p) => [p.min, p.max];
  if (def.kind === 'layer') {
    for (const [p, q] of Object.entries(ps)) {
      XPROPS[settingKey(def.id, p)] = q.type === 'color'
        ? { label: q.label, type: 'color', fx: def.id, dflt: q.default, help: q.help || q.label, custom: true }
        : { label: q.label, type: 'num', fx: def.id, dflt: q.default, lim: lim(q), step: q.step ?? niceStep(q), unit: q.unit || '', help: q.help || q.label, custom: true };
    }
    if (!Object.keys(ps).length) XPROPS[settingKey(def.id, 'on')] = { label: 'On', type: 'num', fx: def.id, dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How much of the effect shows', custom: true };
    if (def.dur) XPROPS[settingKey(def.id, 'start')] = { label: 'Starts at', type: 'num', fx: def.id, dflt: 0, lim: [0, 3600], step: 0.1, unit: 's', help: `When it plays (for ${def.dur} s), in seconds from the start of the scene`, custom: true };
  } else if (def.kind === 'look') {
    for (const [p, q] of Object.entries(ps)) {
      SPROPS[settingKey(def.id, p)] = q.type === 'color' ? { g: def.id, label: q.label, type: 'color', dflt: q.default, help: q.help || q.label, custom: true }
        : { g: def.id, label: q.label, dflt: q.default, lim: lim(q), step: q.step ?? niceStep(q), unit: q.unit ?? '', help: q.help || q.label, custom: true };
    }
    if (!Object.keys(ps).length) SPROPS[settingKey(def.id, 'on')] = { g: def.id, label: 'Strength', dflt: 100, lim: [0, 100], help: 'How much of the look shows', custom: true };
  } else if (def.kind === 'transition') {
    if (!TRANSITIONS.some(([k]) => k === def.id)) TRANSITIONS.push([def.id, def.name]); else TRANSITIONS.find(([k]) => k === def.id)[1] = def.name;
    TRANS_DUR[def.id] = def.dur;
  } else if (def.kind === 'event') {
    STAGE_EVENTS[def.id] = { label: def.name, icon: def.icon || '✦', dur: def.dur, help: def.help || def.name, custom: true, ...(def.loop && { loop: true }),
      props: mapVals(ps, (q) => (q.type === 'color' ? { label: q.label, type: 'color', dflt: q.default, help: q.help || q.label } : { label: q.label, dflt: q.default, lim: lim(q), step: q.step, unit: q.unit ?? '', help: q.help || q.label })) };
    EVENT_TAGS[eventTag(def.id)] = def.id;
  } else if (def.kind === 'scene') {
    const st = SCENE_TRANS.find(([k]) => k === def.id);
    if (st) st[1] = def.name; else SCENE_TRANS.push([def.id, def.name]);
    SCENE_TRANS_DUR[def.id] = def.dur;
    if (def.dirs && !DIR_TRANSITIONS.includes(def.id)) DIR_TRANSITIONS.push(def.id);
  }
}
function removeFromTables(def) {
  for (const k of Object.keys(XPROPS)) if (XPROPS[k].custom && XPROPS[k].fx === def.id) delete XPROPS[k];
  for (const k of Object.keys(SPROPS)) if (SPROPS[k].custom && SPROPS[k].g === def.id) delete SPROPS[k];
  const i = TRANSITIONS.findIndex(([k]) => k === def.id);
  if (i >= 0 && def.kind === 'transition') { TRANSITIONS.splice(i, 1); delete TRANS_DUR[def.id]; }
  if (def.kind === 'scene') {
    const j = SCENE_TRANS.findIndex(([k]) => k === def.id); if (j >= 0) SCENE_TRANS.splice(j, 1);
    delete SCENE_TRANS_DUR[def.id];
    const d = DIR_TRANSITIONS.indexOf(def.id); if (d >= 0) DIR_TRANSITIONS.splice(d, 1);
  }
  if (STAGE_EVENTS[def.id]?.custom) { delete STAGE_EVENTS[def.id]; delete EVENT_TAGS[eventTag(def.id)]; }
}
const niceStep = (q) => { const r = q.max - q.min; return r <= 2 ? 0.01 : r <= 20 ? 0.1 : 1; };

/**
 * Make these effects the ones known: defs from the library, then any a show carries that the library hasn't (from: 'show').
 * Ones registered before and not in the list are taken away (a deleted effect). A def that fails its check is skipped (and reported).
 */
export function registerCustomEffects(library = [], shown = []) {
  const want = new Map(), bad = [];
  for (const [list, from] of [[library, 'library'], [shown, 'show']]) for (const d of list || []) {
    let def;
    try { def = checkEffect(d); } catch (e) { bad.push({ id: d?.id || d?.name, error: e.message }); continue; }
    if (!want.has(def.id)) want.set(def.id, { def, from });
  }
  for (const [id, c] of [...CUSTOM]) {
    const w = want.get(id);
    if (w && JSON.stringify(w.def) === JSON.stringify(c.def)) { c.from = w.from; want.delete(id); continue; }
    removeFromTables(c.def); CUSTOM.delete(id); for (const h of hooks) h.remove?.(id, c.def);
  }
  for (const [id, { def, from }] of want) {
    const c = compileEffect(def); c.from = from;
    CUSTOM.set(id, c); addToTables(def); for (const h of hooks) h.add?.(def);
  }
  return { known: [...CUSTOM.keys()], bad };
}
/** Register the effects a show carries that aren't known yet (from: 'show'), leaving the rest as they are. Returns the ids added. */
export function addEffects(list = [], from = 'show') {
  const added = [];
  for (const d of list || []) {
    if (!d?.id || CUSTOM.has(d.id)) continue;
    let def;
    try { def = checkEffect(d); } catch { continue; }
    const c = compileEffect(def); c.from = from;
    CUSTOM.set(def.id, c); addToTables(def); for (const h of hooks) h.add?.(def);
    added.push(def.id);
  }
  return added;
}
/** Is this a custom effect's id (registered or not)? */
export const isCustomId = (id) => typeof id === 'string' && ID_RE.test(id);

// ---- shows: which custom effects one uses, so it can carry them ------------------------------------------------------------------
/** The custom effect ids a composition uses: its layers' effects and transitions, its scenes' looks and events, and [actions] that fire one. */
export function usedEffectIds(comp) {
  const ids = new Set(), idOf = (k) => (typeof k === 'string' && k.startsWith('my-') ? k.split(':')[0] : null);
  const tags = new Map(Object.entries(EVENT_TAGS).filter(([, v]) => isCustomId(v)));
  const item = (it) => {
    if (!it || typeof it !== 'object') return;
    for (const k of Object.keys(it.fx || {})) { const id = idOf(k); if (id) ids.add(id); }
    for (const k of Object.keys(it.anim || {})) { const id = idOf(k); if (id) ids.add(id); }
    for (const d of ['in', 'out']) { const id = idOf(it.trans?.[d]?.type); if (id) ids.add(id); }
  };
  for (const sc of comp?.scenes || []) {
    for (const a of sc.art || []) item(a);
    for (const l of sc.lanes || []) { item(l); for (const cl of l.clips || []) for (const m of String(cl.text || '').matchAll(/\[([A-Za-z]+)/g)) { const id = tags.get(m[1].toLowerCase()); if (id) ids.add(id); } }
    for (const k of [...Object.keys(sc.stageFx || {}), ...Object.keys(sc.lookAnim || {}), ...Object.keys(sc.lookTimes || {})]) { const id = idOf(k); if (id) ids.add(id); }
    for (const ev of sc.events || []) { const id = idOf(ev?.type); if (id) ids.add(id); }
    const st = idOf(sc.transition?.type); if (st) ids.add(st);
  }
  return [...ids];
}
/** comp.effects set to the definitions of the custom effects it uses (those known now; one it carries but isn't known is kept). */
export function embedEffects(comp) {
  const had = comp.effects && typeof comp.effects === 'object' ? comp.effects : {}, out = {};
  for (const id of usedEffectIds(comp)) { const def = CUSTOM.get(id)?.def || had[id]; if (def) out[id] = def; }
  if (Object.keys(out).length) comp.effects = out; else delete comp.effects;
  return comp;
}
/** The definitions a composition carries, as a list. */
export const carriedEffects = (comp) => Object.values(comp?.effects && typeof comp.effects === 'object' ? comp.effects : {});

// ---- running them -----------------------------------------------------------------------------------------------------------------
/** A custom layer effect's or stage look's params from a layer's fx / a scene's stageFx (the settings keys '<id>:<param>'). */
export function paramsFrom(c, vals) {
  const out = { ...c.defaults };
  for (const p of Object.keys(out)) { const v = vals?.[settingKey(c.def.id, p)]; if (v !== undefined) out[p] = v; }
  return out;
}
/** How much of a param-less custom layer effect or look shows (its 'on' setting, 0 to 1). */
export const strengthOf = (c, vals) => (c.def.params && Object.keys(c.def.params).length ? 1 : (vals?.[settingKey(c.def.id, 'on')] ?? 100) / 100);
/** A timed layer effect at scene time t: { at (seconds since it started), u (0 → 1) } while it plays, else null (it is off). Not timed: {}. */
export function timedAt(c, vals, t) {
  if (!c.def.dur) return {};
  const at = t - (+vals?.[settingKey(c.def.id, 'start')] || 0), end = Math.max(c.def.dur, ...(c.def.art || []).map((a) => a.at + (a.dur ?? LAYER_ART[a.type].dur[0])));
  return at >= 0 && at <= end ? { at: +at.toFixed(3), u: Math.min(1, at / c.def.dur) } : null;
}
/** A timed layer effect's art worked out from its params: [{ type, at, dur, …settings }]. */
export function layerArt(c, env) {
  return (c.art || []).map((a) => {
    const spec = LAYER_ART[a.type], out = { type: a.type, at: a.at, dur: a.dur ?? spec.dur[0] };
    for (const [k, d] of Object.entries(spec)) {
      if (k === 'help' || k === 'dur') continue;
      const v = typeof a[k] === 'function' ? safe(a[k], env, d[0]) : d[0];
      out[k] = typeof d[0] === 'string' ? (isHex(v) ? v : d[0]) : typeof v === 'number' && Number.isFinite(v) ? Math.max(d[1], Math.min(d[2], v)) : d[0];
    }
    return out;
  });
}
const safe = (f, env, dflt) => { try { const v = f(env); return typeof v === 'number' ? (Number.isFinite(v) ? v : dflt) : v; } catch { return dflt; } };
/** A custom layer effect's built-in settings: { glow: 30, glowColor: '#ffcc00' }, from its params. */
export function customFxValues(c, env) {
  const out = {};
  for (const [k, f] of Object.entries(c.fx || {})) {
    const d = XPROPS[k], v = safe(f, env, d.dflt);
    out[k] = d.type === 'color' ? (isHex(v) ? v : d.dflt) : typeof v === 'number' ? Math.max(d.lim[0], Math.min(d.lim[1], v)) : d.dflt;
  }
  return out;
}
/** What a custom transition does at n = { type, dir, u } (as transLook gives for a built-in one). */
export function customTransLook(c, n) {
  const enter = n.dir === 'in', own = enter ? c.in : c.out;
  const u = own ? n.u : 1 - n.u, env = { u, p: enter ? n.u : 1 - n.u, enter: +enter };
  const ch = own || c.in, out = {};
  for (const [k, f] of Object.entries(ch)) {
    if (k === 'wipe') { const w = f.map((g) => clamp01(safe(g, env, 0))); while (w.length < 4) w.push(0); out.wipe = w; continue; }
    const v = safe(f, env, NaN);
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = ['scale', 'sx', 'sy'].includes(k) ? Math.max(0.001, v) : v;
  }
  return out;
}
/**
 * A custom scene transition at u (0 → 1), on a W × H stage, the new scene coming from dir: what to do to each scene as CSS (sceneSideCss),
 * and the colour over both: { old, new, cover: { color, a } | null }.
 */
export function customSceneLook(c, u, dir = 'right', W = 1000, H = 562, seed = 0.5) {
  const d = c.def.dirs ? { right: [1, 0], left: [-1, 0], bottom: [0, 1], top: [0, -1] }[dir] || [1, 0] : [1, 0];
  const env = { u, dirx: d[0], diry: d[1], aspect: H / (W || 1), seed };
  const side = (ch) => {
    const v = {};
    for (const [k, f] of Object.entries(ch || {})) {
      if (k === 'wipe') { const w = f.map((g) => clamp01(safe(g, env, 0))); while (w.length < 4) w.push(0); v.wipe = w; continue; }
      const x = safe(f, env, NaN);
      if (typeof x === 'number' && Number.isFinite(x)) v[k] = x;
    }
    return sceneSideCss(v, W, H);
  };
  let cover = null;
  if (c.cover) { const a = clamp01(safe(c.cover.a, env, 0)), color = safe(c.cover.color, env, '#000000'); if (a > 0) cover = { color: isHex(color) ? color : '#000000', a }; }
  return { old: side(c.old), new: side(c.new), cover };
}
/** A scene's channels (SCENE_CHANNELS) as CSS: { transform, transformOrigin, filter, opacity, clipPath } ('' where it is left alone). */
export function sceneSideCss(v, W, H) {
  const n = (k, d) => (v[k] ?? d), f = (x) => +x.toFixed(4), tr = [];
  if (v.rotX !== undefined || v.rotY !== undefined) tr.push('perspective(1800px)');
  if (v.dx || v.dy) tr.push(`translate(${f(n('dx', 0) * W)}px, ${f(n('dy', 0) * H)}px)`);
  if (v.rot) tr.push(`rotate(${f(v.rot)}deg)`);
  if (v.rotX) tr.push(`rotateX(${f(v.rotX)}deg)`);
  if (v.rotY) tr.push(`rotateY(${f(v.rotY)}deg)`);
  const s = Math.max(0, n('scale', 1)), sx = s * Math.max(0, n('sx', 1)), sy = s * Math.max(0, n('sy', 1));
  if (sx !== 1 || sy !== 1) tr.push(`scale(${f(sx)}, ${f(sy)})`);
  const fl = [];
  if (v.blur > 0) fl.push(`blur(${f((v.blur * W) / 1000)}px)`);
  for (const k of ['brightness', 'contrast', 'saturate']) if (v[k] !== undefined && v[k] !== 1) fl.push(`${k}(${f(Math.max(0, v[k]))})`);
  if (v.hue) fl.push(`hue-rotate(${f(v.hue)}deg)`);
  for (const k of ['grayscale', 'sepia', 'invert']) if (v[k] > 0) fl.push(`${k}(${f(clamp01(v[k]))})`);
  let clip = '';
  if (v.iris !== undefined) clip = `circle(${f(Math.max(0, v.iris) * Math.hypot(W, H))}px at ${f(n('ix', 50))}% ${f(n('iy', 50))}%)`;
  else if (v.wipe) { const [l, r, t, b] = v.wipe.map((x) => f(x * 100)); clip = `inset(${t}% ${r}% ${b}% ${l}%)`; }
  return { transform: tr.join(' '), transformOrigin: v.ox !== undefined || v.oy !== undefined ? `${f(n('ox', 50))}% ${f(n('oy', 50))}%` : '', filter: fl.join(' '),
    opacity: v.op !== undefined ? String(f(clamp01(v.op))) : '', clipPath: clip };
}
/**
 * Add what a custom stage event does, at seconds into it, to out (eventLook's look). Returns its built-in sub-events playing then:
 * [{ ev, at }] for eventLook to add in.
 */
export function customEventLook(c, ev, at, out) {
  const env = { ...c.defaults, ...Object.fromEntries(Object.keys(c.defaults).map((p) => [p, ev[p] ?? c.defaults[p]])), u: Math.min(1, at / ev.dur), at, dur: ev.dur, seed: hash(strHash(ev.id || ''), 3) };
  const n = (f, d = 0) => { const v = safe(f, env, d); return typeof v === 'number' && Number.isFinite(v) ? v : d; };
  const cl = (f, d) => { const v = safe(f, env, d); return isHex(v) ? v : d; };
  for (const [k, f] of Object.entries(c.look || {})) {
    if (['dx', 'dy', 'rot', 'hue', 'blur', 'mblur'].includes(k)) out[k] += n(f);
    else if (k === 'scale') out.scale *= Math.max(0.05, n(f, 1));
    else if (k === 'ox' || k === 'oy') out[k] = n(f, 50);
    else if (k === 'timeScale') out.timeScale = Math.min(out.timeScale, Math.max(0, n(f, 1)));
    else if (['glitch', 'trippy', 'sepia', 'impact', 'still', 'cool', 'vhs'].includes(k)) { const v = clamp01(n(f)); if (k === 'glitch' && v > out.glitch) out.frame = Math.floor(at * 24) + 1; out[k] = Math.max(out[k], v); }
    else if (k === 'flash' || k === 'dark' || k === 'vig') out[k].push({ color: cl(f.color, '#ffffff'), a: clamp01(n(f.a)) });
    else if (k === 'spot') { const a = clamp01(n(f.a)); if (!out.spot || a > out.spot.a) out.spot = { x: n(f.x, 50), y: n(f.y, 50), r: Math.max(0, n(f.r, 20)), a }; }
    else if (k === 'iris') out.iris = { x: n(f.x, 50), y: n(f.y, 50), r: Math.max(0, n(f.r, 125)), color: cl(f.color, '#000000') };
  }
  return subEventsOf(c, ev).filter((x) => at - x.at >= 0 && at - x.at < x.ev.dur).map((x) => ({ ev: x.ev, at: at - x.at }));
}
/** A custom stage event's built-in sub-events, with their settings worked out from its own: [{ at (seconds into it), ev }]. */
export function subEventsOf(c, ev) {
  if (!c.events) return [];
  const env = { ...c.defaults, ...Object.fromEntries(Object.keys(c.defaults).map((p) => [p, ev[p] ?? c.defaults[p]])), u: 0, at: 0, dur: ev.dur, seed: hash(strHash(ev.id || ''), 3) };
  return c.events.map((e, i) => {
    const d = STAGE_EVENTS[e.type], sub = { id: `${ev.id}~${i}`, t: 0, type: e.type, dur: e.dur ?? d.dur };
    Object.assign(env, { at: e.at, u: Math.min(1, e.at / ev.dur) });
    for (const [k, p] of Object.entries(d.props)) {
      const v = e[k], x = typeof v === 'function' ? safe(v, env, p.dflt) : v;
      sub[k] = x === undefined ? p.dflt : p.type === 'color' ? (isHex(x) ? x : p.dflt) : p.type === 'text' ? String(x) : typeof x === 'number' && Number.isFinite(x) ? Math.max(p.lim[0], Math.min(p.lim[1], x)) : p.dflt;
    }
    return { at: e.at, ev: sub };
  });
}
const strHash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };
/** A stage look's colour grade, as CSS filter functions (k: px per stage px). */
export function customGrade(c, env, k = 1, s = 1) {
  const f = [];
  for (const [g, fn] of Object.entries(c.grade || {})) {
    const [css, unit, dflt] = GRADES[g], v = safe(fn, env, dflt), x = dflt + ((typeof v === 'number' ? v : dflt) - dflt) * s;
    f.push(`${css}(${(unit === 'px' ? Math.max(0, x * k) : g === 'hue' ? x : Math.max(0, x)).toFixed(2)}${unit})`);
  }
  return f;
}
/** A look's overlay as CSS background (and its blend). */
export function overlayCss(l, env) {
  const cl = (f, d = '#000000') => { const v = safe(f, env, d); return isHex(v) ? v : d; }, n = (f, d) => { const v = f ? safe(f, env, d) : d; return typeof v === 'number' && Number.isFinite(v) ? v : d; };
  if (l.color) return cl(l.color);
  const g = l.gradient, rgba = (c, a) => { const [r, gg, b] = hexRgb(c); return `rgba(${r}, ${gg}, ${b}, ${clamp01(a).toFixed(3)})`; };
  const stops = g.stops.map((s) => `${rgba(cl(s.color), s.alpha ? n(s.alpha, 1) : 1)} ${n(s.at, 0).toFixed(2)}%`).join(', ');
  const at = `${n(g.x, 50).toFixed(2)}% ${n(g.y, 50).toFixed(2)}%`, rep = g.repeat ? 'repeating-' : '';
  if (g.type === 'radial') return `${rep}radial-gradient(${g.shape || 'ellipse'} at ${at}, ${stops})`;
  if (g.type === 'conic') return `${rep}conic-gradient(from ${n(g.angle, 0).toFixed(2)}deg at ${at}, ${stops})`;
  return `${rep}linear-gradient(${n(g.angle, 180).toFixed(2)}deg, ${stops})`;
}
/** A particle stream's settings worked out: { shape, from, colors, count, size, … }. */
export function particleSettings(s, env) {
  const out = { shape: s.shape, from: s.from, blend: s.blend };
  for (const [k, [d, lo, hi]] of Object.entries(PARTICLE_PROPS)) { const v = s[k] ? safe(s[k], env, d) : d; out[k] = typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; }
  out.colors = s.colors.map((f) => { const v = safe(f, env, '#ffffff'); return isHex(v) ? v : '#ffffff'; });
  return out;
}
/** Evaluate a filter attribute's expressions (a list joined with spaces). */
export function filterAttr(a, env) {
  const vs = a.fs.map((f) => safe(f, env, 0));
  if (a.colour) return isHex(vs[0]) ? vs[0] : '#000000';
  return vs.map((v) => (typeof v === 'number' && Number.isFinite(v) ? +v.toFixed(4) : 0)).join(' ');
}

// ---- for the MCP: what an AI needs to know to write one ---------------------------------------------------------------------------
export const FORMAT_GUIDE = {
  ids: 'id: "my-" then lower-case letters and hyphens ("my-pulse-glow"); left out, it is made from the name. Saving one with an id that is there already replaces it (overwrite: true).',
  params: 'params (not for transitions): { name: { default, min, max, unit?, label?, help? } } or { type: "color", default: "#rrggbb" }. They are the effect\'s settings in the editor and can be keyframed (layer effects: prop "<id>:<name>").',
  expressions: 'Any value can be a number, a "#rrggbb" colour, or an expression: + - * / % ^, comparisons, && || !, a ? b : c, pi, tau, and the functions below, over the params and the variables of where it is.',
  functions: Object.fromEntries(Object.entries(FUNCS).map(([k, [, a, b, h]]) => [k, `${a === b ? a : `${a}-${b}`} args${h ? ': ' + h : ''}`])),
  variables: VARIABLES,
  layer: { fx: 'Built-in layer effects driven by the params: { glow: "size * 2", glowColor: "tint" } (setting names: get_catalog effects).', filter: 'An SVG filter graph: { region?: { x, y, width, height } (% of the layer\'s box), primitives: [{ type, in, in2, result, …attributes }] }. A primitive\'s own type attribute is written kind: { type: "feTurbulence", kind: "fractalNoise" }, { type: "feFuncA", kind: "linear", slope: 2 }. A list attribute (values, tableValues, kernelMatrix, baseFrequency) takes a list of expressions. Sizes are px on the layer as drawn: multiply by k to keep them the same on any stage size. Anything using t animates by itself.', timed: 'dur (seconds) makes it a timed effect: it plays once, from its "start" setting (seconds into the scene: effects { "my-zap": { start: 5 } }), and is off before and after. Its fx, filter and art may use at (seconds since it started) and u (0 → 1 through dur), so it can flash, shake and fade back to normal.', art: { note: 'A timed effect only: [{ type, at (seconds into the effect), dur?, setting: value | expression of the params }]: drawn round the layer on the stage.', types: mapVals(LAYER_ART, (spec) => `${spec.help}. ${Object.entries(spec).filter(([k]) => k !== 'help').map(([k, [d, lo, hi, h]]) => (typeof d === 'string' ? `${k}: ${lo} (default ${d})` : `${k}: ${h} (${lo}-${hi}, default ${d})`)).join('; ')}`) }, primitives: Object.fromEntries(Object.entries(PRIMITIVES).map(([k, v]) => [k, Object.entries(v).map(([a, kind]) => (a === 'kids' ? `children: ${kind.join('|')}` : Array.isArray(kind) ? `${a === 'type' ? 'kind' : a}: ${kind.join('|')}` : kind === C ? `${a}: colour` : kind === R ? `${a}: name` : a)).join(', ')])), common: 'Every top-level primitive also takes in, in2, result, x, y, width, height. Not allowed: feImage (it loads files).' },
  transition: { channels: TRANS_CHANNELS, note: 'dur: its usual length (seconds). in: the channels as it comes in. out (optional): as it goes; left out, the In is played backwards. Channels it doesn\'t set are left alone.' },
  look: { grade: mapVals(GRADES, ([, unit, d]) => `${unit}, ${d} as it is`), layers: '[{ color: "#rrggbb" | gradient: { type: linear|radial|conic, angle?, x?, y? (%), shape?: circle|ellipse, repeat?, stops: [{ color, at (%), alpha? (0-1) }] }, blend?, opacity? (0-1, may use t) }]', particles: { note: '[{ shape, from, color | colors, blend?, …numbers }]: a stream of things drifting over the stage, wrapping round its edges.', shapes: PARTICLE_SHAPES, from: PARTICLE_FROM, numbers: mapVals(PARTICLE_PROPS, ([d, lo, hi, h]) => `${h} (${lo}-${hi}, default ${d})`) } },
  scene: { channels: SCENE_CHANNELS, note: 'A scene transition: dur, its usual length (seconds). old: what happens to the old scene over it, new: to the new one (both are there all through it; the new one under the old, or over it with order: "new"). dirs: true if it comes from a side (the scene panel then asks which: dirx / diry). backdrop: a colour behind both. cover: { color, a } a colour over both (a fade through black: a: "1 - abs(u * 2 - 1)"). Channels it doesn\'t set are left as they are.' },
  event: { channels: EVENT_CHANNELS, events: 'events: [{ at (seconds into this one), type (a built-in stage event), dur?, setting: value | expression of the params }]: built-in events it sets off, e.g. a flash and a shake at the moment of impact.', note: 'dur: its usual length (seconds). loop: true: on the timeline, once it starts it goes round every dur seconds for the rest of the scene, through click stops and after the scene is over, until the next one (a car\'s vibration, a ship\'s roll): make it end as it starts (whole numbers of waves in dur). It fires from a clip as [<its id without "my-" and hyphens>], e.g. my-big-boom → [mybigboom].' },
};
