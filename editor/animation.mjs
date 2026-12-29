// How layers change over time: keyframes and eases, effects, layer and scene transitions, stage events and looks, and cleaning what a show file holds.
// Moved out of app.js: plain functions and data, no DOM and no editor state, so they can be read and tested on their own.

import { BLENDS, DIR_TRANSITIONS, EASES, LIMITS, SCENE_DIRS, SCENE_TRANS_DUR, STAGE_EVENTS, TRANS_DUR, XPROPS, isNarrator, onType, propOn } from '../shared/catalog.mjs';
import { CUSTOM, addEffects, carriedEffects, customEventLook, customTransLook, isCustomId } from '../shared/custom-effects.mjs';
import { cleanTextFx } from '../shared/text-effects.mjs';
import { is3dLayer, isObject3d } from './space3d.mjs';
import { colour, seeded, uid } from './util.mjs';

// ---- properties and keyframes -------------------------------------------------------------------------------------------
// A layer (a puppet's lane or a piece of art) has four properties: position (its middle, as fractions of the stage), scale, rotation (degrees)
// and opacity (percent). Each is its static value (the fields the layer always had: art x, y, w, rot; lane x, y, spot, scale; and the new rot and
// opacity, absent = upright / 100) until it has keyframes: item.anim[prop] = [{ t, x, y | v, ease }] sorted by t (seconds from the scene's start).
// Before the first key it holds the first value, after the last it holds the last, between two it eases from the key the segment starts at.
// valueAt is the one place this is worked out: playback, scrubbing, the handles and every readout ask it.
export const PROPS = ['pos', 'scale', 'rot', 'opacity'];
export const GLIDE = 0.6; // seconds: art that is in the scene before glides to where the next scene starts it (the .6s of the CSS transition)
export const PROP_LABEL = { pos: 'Position', scale: 'Scale', rot: 'Rotation', opacity: 'Opacity' };
export const EASE_LABEL = { linear: 'Linear', in: 'Ease in', out: 'Ease out', inout: 'Ease in-out', hold: 'Hold' };
export const FX_GROUPS = [['shadow', 'Drop shadow'], ['glow', 'Glow'], ['blur', 'Blur'], ['brightness', 'Brightness'], ['contrast', 'Contrast'], ['saturate', 'Saturation'], ['hue', 'Hue shift'], ['grayscale', 'Greyscale'], ['sepia', 'Sepia'], ['invert', 'Invert'], ['boil', 'Boiling line'], ['sticker', 'Sticker outline'], ['spot', 'Spotlight'],
  ['texture', 'Felt / paper texture'], ['silhouette', 'Silhouette'], ['ripple', 'Ripple / heat haze'], ['rim', 'Rim light'], ['toon', 'Toon'], ['duo', 'Duotone'],
  ['bevel', 'Emboss / bevel'], ['pixel', 'Pixelate'], ['halftone', 'Halftone dots'], ['holo', 'Hologram'], ['mblur', 'Motion blur'], ['shock', 'Shockwave'],
  ['rgb', 'RGB split'], ['overlay', 'Colour overlay'], ['reflect', 'Reflection'], ['long', 'Long shadow'], ['echo', 'Echo trail'], ['jitter', 'Jitter'], ['sketch', 'Ink sketch'],
  ['glitchfx', 'Glitch'], ['neon', 'Neon tube'], ['wcolor', 'Watercolour'], ['wave', 'Flag wave'], ['chalk', 'Chalk / crayon'], ['shine', 'Shine sweep'],
  ['thermal', 'Thermal vision'], ['frost', 'Frosted glass'], ['rglass', 'Rippled glass'], ['lglass', 'Liquid glass'], ['gblock', 'Glass blocks'], ['stained', 'Stained glass'],
  ['engrave', 'Engraving'], ['crt', 'CRT screen'], ['rainbow', 'Rainbow shimmer'],
  ['blueprint', 'Blueprint'], ['dither', 'Dither (retro screen)'], ['night', 'Night vision'],
  ['fire', 'On fire'], ['electric', 'Electric'], ['metallic', 'Metallic'], ['frozen', 'Frozen'], ['mosaic', 'Mosaic tiles'], ['xray', 'X-ray']];
/** What each effect does, in a line (the effect explorer shows it). */
export const FX_GROUP_HELP = {
  shadow: 'A shadow under it, as if it stood in front of the stage', glow: 'A soft halo of light round its edge', blur: 'Out of focus',
  brightness: 'Lighter or darker', contrast: 'Flatter or punchier', saturate: 'Greyer or more vivid colours', hue: 'Every colour turned round the colour wheel',
  grayscale: 'Black and white', sepia: 'An old-photo brown tint', invert: 'A photo negative',
  boil: 'Lines that wobble as if traced again every frame: a hand-drawn look', sticker: 'A solid outline round the whole shape, like a die-cut sticker',
  spot: 'A pool of light, with the rest dimmed: best on art behind the action', texture: 'A paper or felt grain pressed into the colours: a handmade look',
  silhouette: 'Filled in with one colour: shadow puppets, mystery reveals, backlit entrances', ripple: 'A flowing waver: heat haze, underwater, a dream',
  rim: 'A bright edge on one side, as if lit from behind', toon: 'Colours cut into a few flat steps: a poster or cartoon look',
  duo: 'The lights and darks swapped for two colours: night, sunset or a flashback', bevel: 'Raised edges lit from one side, like clay or carved wood',
  pixel: 'Big square pixels: a retro game, or something censored', halftone: 'Printed dots, like a newspaper or an old comic',
  holo: 'A flickering, scanlined projection', mblur: 'Smeared along a line, as if moving fast', shock: 'A ring of bent space spreading out: an impact, a blast, a spell',
  rgb: 'Red and blue pulled apart, like a cheap lens or a glitching screen', overlay: 'Tinted with a colour or a gradient, keeping its shading',
  reflect: 'A fading mirror image underneath: a shiny floor, ice or water', long: 'A solid shadow stretched out to one side: flat design, or a low sun',
  echo: 'Ghost copies trailing behind: speed, a dash, a dream', jitter: 'A nervous shiver: cold, fear, rage, or a rattling machine',
  sketch: 'Inked edges on paper, like a pencil-and-ink drawing',
  glitchfx: 'Bands of it jump sideways and its colours split, now and then: a faulty screen, a hologram failing, a robot',
  neon: 'Its outline turned into a glowing neon tube: a sign, a night club, a hero powering up',
  wcolor: 'Soft, runny paint with darker wet edges, like a watercolour picture-book', wave: 'Waves running along it, like a flag or a banner in the wind',
  chalk: 'Grainy strokes with gaps where the paper shows through: chalk on a board, or crayon',
  shine: 'A glint of light sweeping across it every few seconds: polished, shiny, brand new',
  thermal: 'False colours of a heat camera, from cold blue to white hot: a spy, a predator\'s eye, a robot\'s view',
  frost: 'Seen through frosted glass: blurred, scattered and milky, with its outline kept sharp',
  rglass: 'Seen through ribbed, rippled glass: a shower door, a bathroom window, an old pub',
  lglass: 'A slab of thick, clear glass: its rounded edges bend the picture and catch the light',
  gblock: 'Seen through a wall of glass blocks: each one bends its own piece of the picture',
  stained: 'A stained-glass window: rich, glowing pieces of colour held in dark lead lines',
  engrave: 'Shaded with fine lines, crossed in the shadows, like an old banknote, a book plate or a wanted poster',
  crt: 'On an old screen: scanlines, colours split at the edges, a glow and a faint flicker',
  rainbow: 'Rainbow colours running across it, like a shiny foil card or a soap bubble',
  blueprint: 'Drawn as pale lines on blue paper with a grid, like an inventor\'s plan or the map for a heist',
  dither: 'Just two colours, shaded with a pattern of dots, like an old computer or a handheld game\'s screen',
  night: 'Seen through night-vision goggles: all in bright green, fizzing with grain',
  fire: 'Flames licking up off it: burning, a fire spirit, a hot new product, magic fire in any colour',
  electric: 'Crackling arcs of electricity round it: a shock, a power-up, a robot short-circuiting, a spell',
  metallic: 'Turned to polished metal, with bands of reflections and shining edges: gold, silver, chrome, bronze',
  frozen: 'Frozen solid in cracked blue ice, with frost creeping in from its edge',
  mosaic: 'Laid in small square tiles with grout between them, like a Roman floor or a pool wall',
  xray: 'Seen as an X-ray: pale and glowing where it is dense, see-through where it is not',
};
export const fxProps = (g) => Object.keys(XPROPS).filter((k) => XPROPS[k].fx === g);
export const keysOf = (item, prop) => item?.anim?.[prop] || [];
export const isAnimated = (item, prop) => keysOf(item, prop).length > 0;
export const hasAnim = (item) => Object.keys(item?.anim || {}).some((p) => isAnimated(item, p));
/** Is this effect on (it has a value, or keys)? */
export const fxOn = (item, g) => fxProps(g).some((k) => item?.fx?.[k] !== undefined || isAnimated(item, k));
/** The properties a layer has: the four, then (art) how a text or a shape looks, then the effects that are on (any layer, puppets too). */
export const propsFor = (L) => [...transformProps(L), ...Object.keys(XPROPS).filter((k) => { const d = XPROPS[k]; return d.dim || d.l3 || TRANSFORM.includes(k) ? false : d.on ? L.kind === 'art' && propOn(d, L.art) && (!d.d3 || !!L.art.d3) : fxOn(L.item, d.fx); })];
/**
 * A layer's anchor point (item.anchor = { x, y }, fractions of its box: 0, 0 the top left, 1, 1 the bottom right; absent, the middle). Like an
 * anchor point in a motion-graphics program: the layer's position is where its anchor sits on the stage, and it turns, scales and flips about it.
 * It may lie outside the box (-1 to 2), so a layer can swing round a point beside it. Not keyframed.
 */
export const ANCHOR_LIM = [-1, 2];
export const anchorOf = (item) => ({ x: Number.isFinite(item?.anchor?.x) ? item.anchor.x : 0.5, y: Number.isFinite(item?.anchor?.y) ? item.anchor.y : 0.5 });
/** Keep a layer's anchor in range and rounded; the middle is no anchor at all. */
export function cleanAnchor(item) {
  const a = item?.anchor;
  if (!a || typeof a !== 'object' || !Number.isFinite(+a.x) || !Number.isFinite(+a.y)) { if (item) delete item.anchor; return; }
  const R = (v) => +Math.max(ANCHOR_LIM[0], Math.min(ANCHOR_LIM[1], +v)).toFixed(4), x = R(a.x), y = R(a.y);
  if (x === 0.5 && y === 0.5) delete item.anchor; else item.anchor = { x, y };
}
/** Is a layer's scale split into X and Y (Scale Y has a value or keys)? Linked, Y is the same as X. */
export const scaleSplit = (item) => item?.scaleY !== undefined || isAnimated(item, 'scaleY');
/** The four properties, with Scale Y after Scale when the two are split. */
export const basicProps = (L) => (L?.art?.type === 'camera' ? ['pos', 'rot'] : L?.art?.type === 'light' ? ['pos'] : scaleSplit(L.item) ? ['pos', 'scale', 'scaleY', 'rot', 'opacity'] : PROPS); // (the camera: where it is and its roll; a light: where it is)
/** The 3D properties of a layer in 3D space (Position Z, X and Y rotation): the panel puts them after the four. */
export const props3d = (L) => (!is3dLayer(L) ? [] : L.art?.type === 'light' ? ['z'] : isObject3d(L.art) ? ['z', 'scaleZ', 'rotX', 'rotY'] : ['z', 'rotX', 'rotY']); // (Scale Z: solids, 3D text and models; cards are flat)
/** A layer's transform, in one order everywhere (as After Effects groups them): Position with its Z under it, Scale with its Y and Z, Rotation with X and Y under it, Opacity. */
const TRANSFORM = ['tx', 'ty', 'tz', 'pos', 'z', 'scale', 'scaleY', 'scaleZ', 'rot', 'rotX', 'rotY', 'opacity'];
/** Does this camera or light aim at a point of interest (a two-node camera; a spot or parallel light)? */
const aims = (p) => (p?.type === 'camera' ? p.aim !== 'free' : p?.type === 'light' && ['spot', 'parallel'].includes(p.light || 'spot'));
export const transformProps = (L) => { const has = [...basicProps(L), ...props3d(L), ...(aims(L.art) ? ['tx', 'ty', 'tz'] : [])]; return TRANSFORM.filter((k) => has.includes(k)); };
/** A camera's or light's options (as After Effects' Camera Options / Light Options): always rows of their own, after the transform. */
export const optionProps = (L) => (L.kind === 'art' && (L.art.type === 'camera' || L.art.type === 'light') ? Object.keys(XPROPS).filter((k) => XPROPS[k].on && !TRANSFORM.includes(k) && propOn(XPROPS[k], L.art)) : []);
/** Its rows in the timeline, unfolded: the four (and Scale Y), and any other property that has keys. */
export const rowProps = (L) => (isNarrator(L.cast) ? [] : propsFor(L)).filter((k) => transformProps(L).includes(k) || optionProps(L).includes(k) || isAnimated(L.item, k));
/** A scale value kept in range with its sign (negative flips). */
export const cleanScale = (v, [lo, hi]) => { v = Number.isFinite(+v) ? +v : 1; return roundTo((v < 0 ? -1 : 1) * clampR(Math.abs(v), [lo, hi]), 4); };

// ---- transitions: effects any layer (a puppet or a piece of art) can have as it comes in and as it goes ----
// item.trans = { in: { type, dur }, out: { type, dur } }. An In transition starts at the layer's In; an Out transition ends at its Out (or at the
// end of a scene with a set length). Like the properties they are worked out from the scene's clock, so the editor scrubs through them and a
// scene plays them the same every time. Puff of smoke and Transporter beam also draw on the stage around the layer (see drawTransFx).
/** The transitions in groups, for the pickers. */
export const TRANS_GROUPS = [['Simple', ['fade', 'pop', 'blur', 'rise', 'zoom']], ['Moves', ['fly-left', 'fly-right', 'fly-top', 'fly-bottom', 'drop', 'spin', 'flip', 'boing', 'slam', 'zip-left', 'zip-right', 'roll-left', 'roll-right', 'stretch', 'gust', 'float', 'hop']],
  ['Wipes', ['wipe', 'wipe-up', 'wipe-down', 'iris', 'ink', 'blinds', 'brush', 'curtain', 'diamond', 'checker']], ['Magic', ['smoke', 'beam', 'sparkle', 'glitch', 'dissolve', 'melt', 'pixels', 'neon', 'swirl', 'burn', 'shatter', 'tv']],
  ['Elements', ['disintegrate', 'lightning', 'freeze', 'splash']], ['Cartoon', ['squash', 'scribble', 'fold', 'stamp', 'spring']]];

// ---- scene transitions (like a slide show's): how a scene comes in from the one before it ----
// sc.transition = { type, dur (seconds), dir (where the new scene comes from: right, left, bottom, top) }. When the show moves on to a scene, a still
// copy of the stage as it was (stageSnapshot) is laid over or under it, and the two are animated: the old one fades, slides or is wiped away, or the
// new one slides, wipes or opens in. The new scene's clock starts once its transition has finished. Presenting, the first scene comes in from black.
export const SCENE_TRANS_ICON = { none: '⊘', fade: '◐', black: '●', push: '⇤', wipe: '▧', split: '⇹', reveal: '↤', cover: '↦', shape: '◯', bars: '☰', zoom: '⤢', clock: '◔', page: '❐', whip: '⇶', glitch: '▚', ink: '✺', pixelate: '▦', flip: '⇋', crosszoom: '◎', blinds: '≡', curtain: '⛫', checker: '▞', spin: '↻',
  dissolve: '░', burn: '🔥', shatter: '✶', swap: '⧉', iris: '◉', doors: '⊟', melt: '⩊', dream: '≋', flash: '✷',
  star: '★', heart: '♥', brush: '🖌', comic: '▥', venetian: '☷', smoke: '☁', ripple: '◌', kaleido: '❋', door: '🚪', origami: '⬙' };
export const SCENE_TRANS_HELP = {
  none: 'No transition: art that is in both scenes glides to its new place, the rest fades', fade: 'The new scene fades in over the old one',
  black: 'The old scene fades to black, then the new one fades up', push: 'The new scene pushes the old one off the stage',
  wipe: 'The new scene is wiped across the old one', split: 'The new scene opens out from the middle', reveal: 'The old scene slides away, uncovering the new one',
  cover: 'The new scene slides in over the old one', shape: 'The new scene opens in a circle from the middle', bars: 'The old scene breaks up in random bars',
  zoom: 'The old scene zooms towards you and fades as the new one settles in',
  clock: 'The new scene sweeps round like the hand of a clock', page: 'The old scene turns over like the page of a book',
  whip: 'A fast, blurred pan from the old scene to the new one', glitch: 'The old scene breaks up like a bad video signal',
  ink: 'The new scene spreads over the old one in blots of ink',
  pixelate: 'The old scene breaks into big pixels, and the new one sharpens out of them', flip: 'The stage turns over like a card, with the new scene on its back',
  crosszoom: 'A fast, blurred zoom into the old scene that lands in the new one', blinds: 'The new scene shows through slats that open like a Venetian blind',
  curtain: 'The theatre curtains close on the old scene and open again on the new one', checker: 'The new scene comes in square by square, like a chessboard',
  spin: 'The old scene spins away into the distance and the new one spins in',
  dissolve: 'The old scene breaks up into specks and scatters away', burn: 'Holes burn through the old scene, glowing at the edges, like film caught in a projector',
  shatter: 'The old scene cracks like glass and falls away in shards', swap: 'Like a hand of cards: the old scene slides round behind and the new one comes to the front',
  iris: 'A cartoon ending: a black circle closes in, waits a moment, then opens on the new scene', doors: 'The old scene swings open in two halves like a pair of barn doors',
  melt: 'The old scene runs down off the stage in drips', dream: 'Both scenes ripple in waves as the old one dissolves into the new: a dream, a memory, a flashback',
  flash: 'A burst of white light: the old scene blows out and the new one comes back out of the glare',
  star: 'The new scene opens out of the middle in a growing, turning star', heart: 'The new scene opens out of the middle in a beating heart',
  brush: 'The new scene is painted over the old one in broad brush strokes, back and forth',
  comic: 'The old scene breaks into comic-book panels that slide off the page one after another',
  venetian: 'The old scene splits into slats that turn edge-on as you zoom through them into the new one',
  smoke: 'A puff of smoke billows up over the old scene and clears on the new one, like a magic trick',
  ripple: 'A ripple spreads out from the middle like a stone dropped in a pond, carrying the new scene with it',
  kaleido: 'The old scene turns into a spinning kaleidoscope pattern that settles into the new one',
  door: 'A door in the old scene swings open on the new one, and you walk through it',
  origami: 'The old scene folds in half and in half again like a sheet of paper, and flies away',
};
export const transHasDir = (type) => DIR_TRANSITIONS.includes(type);

// ---- stage events: moments that happen to the whole stage, a shake, a flash of lightning, a punch of the camera ----
// sc.events = [{ id, t (seconds), type, dur, ...its settings }], placed on the scene's timeline (a marker on the ruler); or fired from a line by an
// [action] of the same name ([shake], [lightning 2]: a number is × its strength). Like the properties they are worked out from the scene's clock
// (eventLook), so the editor scrubs through them. They move the puppets and art (as a camera would), not the stage looks over them.
/** A new stage event of a type at t, with its usual settings (times mult for its strength). */
export function newStageEvent(type, t = 0, mult = 1) {
  const d = STAGE_EVENTS[type], ev = { id: uid(), t: Math.round(Math.max(0, t) * 10) / 10, type, dur: d.dur };
  for (const [k, p] of Object.entries(d.props)) ev[k] = p.dflt;
  if (mult !== 1) for (const k of ['strength', 'amount']) if (d.props[k]) ev[k] = Math.min(d.props[k].lim[1], Math.max(d.props[k].lim[0], Math.round(ev[k] * mult)));
  return ev;
}
/** A scene's stage events, checked and in time order. */
export function cleanEvents(sc) {
  const list = (Array.isArray(sc.events) ? sc.events : []).filter((x) => x && (STAGE_EVENTS[x.type] || isCustomId(x.type)) && Number.isFinite(+x.t) && +x.t >= 0).map((x) => {
    if (!STAGE_EVENTS[x.type]) return x; // (a custom event that isn't known here: kept as it is, so the show doesn't lose it)
    const d = STAGE_EVENTS[x.type], ev = { id: typeof x.id === 'string' && x.id ? x.id : uid(), t: Math.round(+x.t * 10) / 10, type: x.type,
      dur: Math.round(Math.min(10, Math.max(0.1, +x.dur > 0 ? +x.dur : d.dur)) * 100) / 100 };
    for (const [k, p] of Object.entries(d.props)) ev[k] = p.type === 'text' ? (typeof x[k] === 'string' ? x[k].slice(0, 200) : p.dflt) : p.type === 'color' ? (/^#[0-9a-f]{6}$/i.test(x[k] || '') ? x[k] : p.dflt) : Number.isFinite(+x[k]) ? Math.min(p.lim[1], Math.max(p.lim[0], +x[k])) : p.dflt;
    if (x.off === true) ev.off = true; // (switched off with its eye on the timeline: kept, but it doesn't play)
    return ev;
  }).sort((a, b) => a.t - b.t);
  if (list.length) sc.events = list; else delete sc.events;
  return list;
}
export const sceneEvents = (sc) => (Array.isArray(sc?.events) ? sc.events : []);
/**
 * What the stage events do at a moment: list [{ ev, at (seconds into it) }] → { dx, dy (px on a 1000 px stage), rot (degrees), scale, ox, oy (% of
 * the stage: where it zooms towards), flash: [{ color, a }] (lightened), dark: [{ color, a }] (covered), bolts: [{ ev, a }], iris: { x, y (%), r (% of the
 * stage's width), color } | null, glitch (0 to 1), frame (its jumps), blur (px on a 1000 px stage), vig: [{ color, a }] (round the edges), impact (0 to 1:
 * a stark negative), sepia (0 to 1: faded to an old photo), spot: { x, y (%), r (% of the stage's width), a } | null (dark but for a pool of light),
 * hue (degrees the colours are turned), trippy (0 to 1: colours made wilder) }, or null when none is playing.
 */
/** How far open an iris is when it isn't closing in: % of the stage's width, enough to clear the corners from anywhere on a wide stage. */
export const IRIS_OPEN = 125;
export function eventLook(list) {
  let out = null;
  list = [...list]; // (a custom event adds its built-in events to it as it goes)
  for (const { ev, at } of list) {
    if (!(at >= 0 && at < ev.dur)) continue;
    out ||= { dx: 0, dy: 0, rot: 0, scale: 1, ox: 50, oy: 50, flash: [], dark: [], vig: [], bolts: [], iris: null, glitch: 0, frame: 0, blur: 0, impact: 0, sepia: 0, spot: null, hue: 0, trippy: 0,
      parts: [], timeScale: 1, still: 0, cool: 0, vhs: 0, card: null, mblur: 0, sx: 1, sy: 1, gray: 0, censor: [] };
    const u = at / ev.dur, r = seeded(ev.id), p = Array.from({ length: 5 }, () => r() * Math.PI * 2);
    if (ev.type === 'shake') {
      const dec = (1 - u) ** 2, w = 2 * Math.PI * ev.speed * at;
      out.dx += ev.strength * dec * (0.65 * Math.sin(w + p[0]) + 0.35 * Math.sin(w * 1.73 + p[1]));
      out.dy += ev.strength * dec * (0.65 * Math.sin(w * 1.13 + p[2]) + 0.35 * Math.sin(w * 2.11 + p[3]));
      out.rot += ev.strength * 0.035 * dec * Math.sin(w * 0.9 + p[4]);
    } else if (ev.type === 'zoomPunch') {
      const e = u < 0.18 ? EASES.out(u / 0.18) : 1 - EASES.inout((u - 0.18) / 0.82);
      out.scale *= 1 + (ev.amount / 100) * e; out.ox = ev.x; out.oy = ev.y;
    } else if (ev.type === 'flash') {
      out.flash.push({ color: ev.color, a: (ev.strength / 100) * (at < 0.05 ? at / 0.05 : (1 - u) ** 1.6) });
    } else if (ev.type === 'lightning') {
      const a = lerpPts([[0, 0], [0.03, 1], [0.09, 0.12], [0.15, 0.95], [0.21, 0.3], [0.28, 0.8], [0.45, 0.25], [1, 0]], u);
      out.flash.push({ color: ev.color, a: a * (ev.strength / 100) * 0.85 });
      if (u < 0.42 && a > 0.45) out.bolts.push({ ev, a });
    } else if (ev.type === 'iris') { // closes in (eased), holds, opens again
      const c = u < 0.38 ? EASES.inout(u / 0.38) : u < 0.68 ? 1 : 1 - EASES.inout((u - 0.68) / 0.32);
      out.iris = { x: ev.x, y: ev.y, r: IRIS_OPEN + (ev.size - IRIS_OPEN) * c, color: ev.color };
    } else if (ev.type === 'blackout') { // the lights go, stay out, come back; with flicker they stutter on the way
      const go = ramp(u, 0, 0.22), back = ramp(u, 0.7, 1), base = Math.min(go, 1 - back), f = ev.flicker / 100;
      const stut = (x, salt) => (x > 0 && x < 1 ? (jumpy(x * 0.6, salt) > 0.1 ? 1 : 1 - f) : 1);
      const a = u < 0.22 ? go * stut(go, 7) : u > 0.7 ? base * stut(back, 8) : base;
      out.dark.push({ color: '#000000', a: Math.max(0, Math.min(1, a)) * (ev.strength / 100) });
    } else if (ev.type === 'glitch') { // jumps on and off a few times a frame-burst, fading at the end
      const fr = Math.floor(at * 24), on = jumpy(fr / 24, 11) > -0.35 || u < 0.08, g = (ev.strength / 100) * (on ? 1 : 0.15) * (1 - ramp(u, 0.75, 1));
      if (g > out.glitch) { out.glitch = g; out.frame = fr + (r() * 1000 | 0); }
      out.dx += jumpy(fr / 24, 12) * 40 * g; out.dy += jumpy(fr / 24, 13) * 6 * g;
    } else if (ev.type === 'dizzy') { // sways and swims, strongest in the middle
      const env = Math.sin(Math.PI * u) ** 0.8, s = ev.strength / 100, w = 2 * Math.PI * ev.speed * at;
      out.rot += 7 * s * env * Math.sin(w + p[0]); out.dx += 45 * s * env * Math.sin(w * 0.5 + p[1]); out.dy += 12 * s * env * Math.sin(w * 1.3 + p[2]);
      out.scale *= 1 + 0.05 * s * env; out.blur += 7 * s * env * (0.6 + 0.4 * Math.sin(w * 0.8 + p[3]));
    } else if (ev.type === 'heartbeat') { // lub-dub: two thumps a beat, fading in and out over the event
      const env = ramp(u, 0, 0.12) * (1 - ramp(u, 0.8, 1)), s = ev.strength / 100, ph = (at * ev.bpm / 60) % 1;
      const thump = Math.exp(-(((ph - 0.08) / 0.05) ** 2)) + 0.65 * Math.exp(-(((ph - 0.3) / 0.05) ** 2));
      out.scale *= 1 + 0.06 * s * env * thump; out.vig.push({ color: ev.color, a: Math.min(1, env * s * (0.35 + 0.65 * thump)) });
    } else if (ev.type === 'impact') { // stark negative frames, a jolt, then a quick settle
      const s = ev.strength / 100, fr = Math.floor(at * 24), on = u < 0.45 && fr % 3 !== 2;
      if (on) out.impact = Math.max(out.impact, s);
      const dec = (1 - u) ** 3;
      out.dx += 30 * s * dec * jumpy(at * 2, 21); out.dy += 22 * s * dec * jumpy(at * 2, 22); out.scale *= 1 + 0.08 * s * (1 - ramp(u, 0, 0.35));
    } else if (ev.type === 'flashback') { // fades in, holds, fades back
      const e = EASES.inout(ramp(u, 0, 0.25)) * (1 - EASES.inout(ramp(u, 0.75, 1))), s = ev.strength / 100;
      out.sepia = Math.max(out.sepia, e * s); out.blur += 2.5 * e * s; out.vig.push({ color: ev.color, a: 0.85 * e * s });
    } else if (ev.type === 'roll') { // right round, with a pull back in the middle of it
      const e = EASES.inout(u);
      out.rot += 360 * ev.turns * e; out.scale *= 1 - (ev.zoom / 100) * Math.sin(Math.PI * u);
    } else if (ev.type === 'spotlight') { // the lights go down round a pool of light, hold, and come back up
      const e = EASES.inout(ramp(u, 0, 0.2)) * (1 - EASES.inout(ramp(u, 0.8, 1))), a = (ev.strength / 100) * e;
      if (!out.spot || a > out.spot.a) out.spot = { x: ev.x, y: ev.y, r: ev.size, a };
    } else if (ev.type === 'tilt') { // leans over, holds, straightens
      const e = EASES.inout(ramp(u, 0, 0.25)) * (1 - EASES.inout(ramp(u, 0.75, 1)));
      out.rot += ev.angle * e; out.scale *= 1 + (ev.zoom / 100) * e;
    } else if (ev.type === 'trippy') { // the colours run round the rainbow, and the stage swims a little
      const env = Math.sin(Math.PI * u) ** 0.7, s = ev.strength / 100, w = 2 * Math.PI * 0.45 * at;
      out.hue += env * 360 * ev.speed * at; out.trippy = Math.max(out.trippy, s * env);
      out.rot += 2.5 * s * env * Math.sin(w + p[0]); out.scale *= 1 + 0.035 * s * env * (0.5 + 0.5 * Math.sin(w * 1.3 + p[1])); out.dx += 12 * s * env * Math.sin(w * 0.7 + p[2]);
    } else if (ev.type === 'explosion') { // a flash, a jolt that rumbles away; the fireball, smoke and bits are drawn (stage-event-art.mjs)
      const s = ev.strength / 100, dec = (1 - ramp(u, 0, 0.7)) ** 2, w = 2 * Math.PI * 14 * at;
      out.flash.push({ color: '#ffffff', a: s * (at < 0.03 ? at / 0.03 : 1 - ramp(at, 0.03, 0.22)) }, { color: ev.color, a: 0.45 * s * (1 - ramp(u, 0, 0.35)) });
      out.dx += 30 * s * dec * Math.sin(w + p[0]); out.dy += 24 * s * dec * Math.sin(w * 1.21 + p[1]); out.rot += 0.8 * s * dec * Math.sin(w * 0.8 + p[2]);
      out.parts.push({ ev, at, u });
    } else if (['cannon', 'hearts', 'sparkles', 'crack', 'splat', 'rewind'].includes(ev.type)) {
      out.parts.push({ ev, at, u });
      if (ev.type === 'crack') { const dec = (1 - ramp(at, 0, 0.35)) ** 2; out.dx += 14 * dec * Math.sin(at * 90 + p[0]); out.dy += 10 * dec * Math.sin(at * 77 + p[1]); }
      if (ev.type === 'rewind') { // jumpy picture, washed-out colours, in and out quickly
        const s = ev.strength / 100, env = ramp(u, 0, 0.08) * (1 - ramp(u, 0.9, 1)), fr = at * 24;
        out.vhs = Math.max(out.vhs, s * env); out.dx += 10 * s * env * jumpy(fr / 24, 31); out.dy += 4 * s * env * jumpy(fr / 24, 32);
      }
    } else if (ev.type === 'fireworks') {
      out.parts.push({ ev, at, u });
      const b = at - FW_RISE; if (b >= 0) out.flash.push({ color: ev.color, a: 0.22 * (1 - ramp(b, 0, 0.5)) });
    } else if (ev.type === 'freeze') { // snaps in and holds still (the puppets too), washed out; a flash as it freezes; eases out at the end
      const snap = EASES.out(ramp(at, 0, 0.12)), back = EASES.inout(ramp(u, 0.9, 1)), e = snap * (1 - back);
      out.scale *= 1 + (ev.zoom / 100) * e; out.still = Math.max(out.still, (ev.strength / 100) * e);
      out.flash.push({ color: '#ffffff', a: 0.7 * (at < 0.03 ? at / 0.03 : 1 - ramp(at, 0.03, 0.3)) });
      if (u < 0.92) out.timeScale = 0;
    } else if (ev.type === 'slowmo') { // everyone slows (the puppets' own clocks), the picture cools and softens, the camera creeps in
      const env = EASES.inout(ramp(u, 0, 0.15)) * (1 - EASES.inout(ramp(u, 0.85, 1)));
      out.timeScale = Math.min(out.timeScale, 1 + (ev.speed / 100 - 1) * env); out.cool = Math.max(out.cool, (ev.strength / 100) * env);
      out.scale *= 1 + 0.06 * env * EASES.inout(u);
    } else if (ev.type === 'timecard') {
      out.card = { text: ev.text, color: ev.color, ink: ev.ink, a: EASES.inout(ramp(u, 0, 0.18)) * (1 - EASES.inout(ramp(u, 0.82, 1))) };
    } else if (ev.type === 'whip') { // out to the side, accelerating, a moment off, then back, decelerating; blurred along the move
      const s = ev.strength / 100, side = ev.side < 0 ? -1 : 1, pos = (x) => (x < 0.4 ? EASES.in(x / 0.4) : x < 0.55 ? 1 : 1 - EASES.out((x - 0.55) / 0.45));
      out.dx += side * 900 * s * pos(u); out.mblur = Math.max(out.mblur, Math.abs(pos(Math.min(1, u + 0.02)) - pos(Math.max(0, u - 0.02))) * 300 * s);
    } else if (ev.type === 'rack') { // out of focus, then pulled sharp
      const e = 1 - EASES.inout(ramp(u, 0.1, 0.85));
      out.blur += ev.blur * e; out.scale *= 1 + 0.025 * e;
    } else if (ev.type === 'speedlines') {
      out.parts.push({ ev, at, u });
      const env = EASES.out(ramp(u, 0, 0.12)) * (1 - EASES.inout(ramp(u, 0.75, 1)));
      out.scale *= 1 + 0.07 * env; out.ox = ev.x; out.oy = ev.y;
    } else if (ev.type === 'push') { // slow push in, hold, ease back
      const e = EASES.inout(ramp(u, 0, 0.55)) * (1 - EASES.inout(ramp(u, 0.82, 1)));
      out.scale *= 1 + (ev.amount / 100) * e; out.ox = ev.x; out.oy = ev.y;
    } else if (ev.type === 'white') { // fades out to a colour, holds, fades back
      const a = EASES.inout(ramp(u, 0, 0.3)) * (1 - EASES.inout(ramp(u, 0.7, 1)));
      out.dark.push({ color: ev.color, a: a * (ev.strength / 100) });
    } else if (CUSTOM.get(ev.type)?.def.kind === 'event') { // a custom event: its channels, and its built-in events (shared/custom-effects.mjs)
      list.push(...customEventLook(CUSTOM.get(ev.type), ev, at, out));
    } else if (ev.type === 'paparazzi') { // each camera's pop lifts the whole stage a little too
      out.parts.push({ ev, at, u });
      const pops = papPops(ev);
      let a = 0;
      for (const q of pops) { const d = at - q.t; if (d >= 0 && d < 0.14) a += 0.3 * (1 - d / 0.14) ** 2; }
      if (a > 0) out.flash.push({ color: '#ffffff', a: Math.min(0.6, a) });
    } else if (ev.type === 'earthquake') { // a low, rolling shake that builds and dies away (zoomed in a little so the edges stay covered); dust falls (drawn)
      const env = EASES.inout(ramp(u, 0, 0.18)) * (1 - EASES.inout(ramp(u, 0.7, 1))), s = ev.strength, w = 2 * Math.PI * at;
      out.dx += s * env * (0.5 * Math.sin(w * 5.3 + p[0]) + 0.3 * Math.sin(w * 3.1 + p[1]) + 0.2 * jumpy(at * 3, 41));
      out.dy += s * env * (0.45 * Math.sin(w * 6.7 + p[2]) + 0.35 * Math.sin(w * 2.3 + p[3]) + 0.2 * jumpy(at * 3, 42));
      out.rot += 0.045 * s * env * Math.sin(w * 1.9 + p[4]); out.scale *= 1 + 0.0024 * s * env;
      out.parts.push({ ev, at, u });
    } else if (ev.type === 'stomp') { // drops, bounces back up and settles; dust puffs along the ground (drawn)
      const s = ev.strength / 100, d = Math.exp(-5 * at);
      out.dy += 46 * s * d * Math.sin(2 * Math.PI * 3.2 * at); out.dx += 6 * s * d * jumpy(at * 4, 43); out.scale *= 1 + 0.06 * s * d;
      out.parts.push({ ev, at, u });
    } else if (ev.type === 'shockwave') { // a flash where it starts, and the camera pushed back as the ring goes out
      const s = ev.strength / 100;
      out.flash.push({ color: ev.color, a: 0.45 * s * (at < 0.03 ? at / 0.03 : 1 - ramp(at, 0.03, 0.2)) });
      out.scale *= 1 - 0.03 * s * Math.sin(Math.PI * ramp(u, 0, 0.35)); out.ox = ev.x; out.oy = ev.y;
      out.parts.push({ ev, at, u });
    } else if (ev.type === 'pow') { // the stage jolts as it pops up
      out.scale *= 1 + 0.04 * (1 - ramp(at, 0, 0.25)) ** 2; out.dx += 8 * (1 - ramp(at, 0, 0.3)) * jumpy(at * 6, 44);
      out.parts.push({ ev, at, u });
    } else if (ev.type === 'wind') { // the camera leans with the gust; streaks and leaves (drawn)
      const s = ev.strength / 100, side = ev.side < 0 ? -1 : 1, env = Math.sin(Math.PI * u) ** 0.8;
      out.dx += side * 12 * s * env * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.9 * at + p[0])); out.rot += side * 0.7 * s * env * Math.sin(2 * Math.PI * 0.6 * at + p[1]);
      out.parts.push({ ev, at, u });
    } else if (ev.type === 'alarm') { // red light pulsing over the stage and round its edges
      const s = ev.strength / 100, env = ramp(u, 0, 0.05) * (1 - ramp(u, 0.88, 1)), pulse = (0.5 - 0.5 * Math.cos(2 * Math.PI * ev.speed * at)) ** 1.5;
      out.vig.push({ color: ev.color, a: Math.min(1, s * env * (0.35 + 0.65 * pulse)) }); out.dark.push({ color: ev.color, a: 0.3 * s * env * pulse });
    } else if (ev.type === 'tvoff') { // squashed to a line, then a dot (the camera, and black drawn round it); dark; and back on
      const v = tvOff(ev, u);
      out.sx *= v.sx; out.sy *= v.sy; out.ox = 50; out.oy = 50;
      if (v.flick > 0) out.flash.push({ color: '#ffffff', a: v.flick });
      out.parts.push({ ev, at, u });
    } else if (ev.type === 'drain') { // the colour drains away, holds, and comes back
      out.gray = Math.max(out.gray, (ev.strength / 100) * EASES.inout(ramp(u, 0, 0.3)) * (1 - EASES.inout(ramp(u, 0.75, 1))));
    } else if (ev.type === 'censor') { // a box over a spot, snapped on and off
      out.censor.push({ x: ev.x, y: ev.y, w: ev.width, h: ev.height, bar: ev.bar >= 0.5, a: ramp(at, 0, 0.04) * (1 - ramp(u, 0.94, 1)) });
    } else if (ev.type === 'glory') { // the light lifts the whole stage a little too
      const env = EASES.inout(ramp(u, 0, 0.25)) * (1 - EASES.inout(ramp(u, 0.75, 1)));
      out.flash.push({ color: ev.color, a: 0.18 * (ev.strength / 100) * env });
      out.parts.push({ ev, at, u });
    } else if (['money', 'balloons', 'meteor', 'rainbow', 'countdown', 'caption'].includes(ev.type)) {
      out.parts.push({ ev, at, u });
    }
  }
  return out;
}
/** TV switch-off at u (0 to 1 of it): { sx, sy } the picture is squashed to, glow (0 to 1: the bright line and dot), black (0 to 1: covered round it), flick (a flash as it comes back). */
export function tvOff(ev, u) {
  const hold = Math.max(0, Math.min(0.8, (ev.hold ?? 30) / 100)), on0 = 0.32 + hold * 0.5, L = 0.006, D = 0.004; // (off by 0.32 of it; back on from on0)
  if (u < 0.1) { const e = EASES.in(u / 0.1); return { sx: 1, sy: 1 - e * (1 - L), glow: e, black: 1, flick: 0 }; }
  if (u < 0.2) { const e = EASES.in((u - 0.1) / 0.1); return { sx: 1 - e * (1 - D), sy: L, glow: 1, black: 1, flick: 0 }; }
  if (u < 0.32) return { sx: D, sy: L, glow: 1 - ramp(u, 0.2, 0.32), black: 1, flick: 0 };
  if (u < on0) return { sx: 0.0005, sy: 0.0005, glow: 0, black: 1, flick: 0 };
  const a = on0 + (1 - on0) * 0.18, b = on0 + (1 - on0) * 0.42;
  if (u < a) { const e = EASES.out((u - on0) / (a - on0)); return { sx: Math.max(D, e), sy: L, glow: 1, black: 1, flick: 0 }; }
  if (u < b) { const e = EASES.out((u - a) / (b - a)); return { sx: 1, sy: L + e * (1 - L), glow: 1 - e, black: 1 - ramp(e, 0.9, 1), flick: 0.25 * e }; }
  return { sx: 1, sy: 1, glow: 0, black: 0, flick: 0.25 * (1 - ramp(u, b, 1)) };
}
/** Fireworks: seconds the rocket takes to climb before it bursts. */
export const FW_RISE = 0.45;
/** Paparazzi: when and where each camera flashes ([{ t (seconds into it), x, y (0 to 1 of the stage), s (size) }]), the same for the same event. */
export function papPops(ev) {
  const r = seeded('pap' + ev.id), n = Math.round(4 + 22 * (ev.amount / 100)), span = Math.max(0.2, ev.dur - 0.25);
  return Array.from({ length: n }, () => ({ t: r() * span, x: 0.04 + 0.92 * r(), y: 0.15 + 0.8 * r(), s: 0.6 + 0.8 * r() })).sort((a, b) => a.t - b.t);
}
/** Does this event go round and round once it has started (a custom one made with loop: true), on after its scene is over? */
export const eventLoops = (ev) => !ev.off && !!STAGE_EVENTS[ev.type]?.loop;
/** A scene's events playing at time t (and any fired by actions: live, [{ ev, at0 }] against now in seconds). held: how long its clock has stood still, which those that loop don't. */
export const eventsAt = (sc, t, live = [], now = 0, held = 0) => [...sceneEvents(sc).filter((ev) => !ev.off).map((ev) => ({ ev, at: eventLoops(ev) && t >= ev.t ? (t + held - ev.t) % ev.dur : t - ev.t })), ...live.map((x) => ({ ev: x.ev, at: now - x.at0 }))];
/** Events fired by [actions] while a scene plays: [{ ev, at0 (performance.now in seconds when it fired) }]. */
export const liveEvents = [];
/** When a scene's last stage event is over. */
export const eventsEnd = (sc) => Math.max(0, ...sceneEvents(sc).map((ev) => ev.t + ev.dur));
/** When a stage look is on in a scene: sc.lookTimes[g] = { in?, out?, fadeIn?, fadeOut?, off? } in seconds. With none it is on for the whole scene.
 *  off: switched off with its eye on the timeline (kept, with its settings and times, but not drawn in the editor or the show).
 *  A look that starts after 0 fades in over 1 s, and one that stops fades out over the 1 s before, unless its fades say otherwise. */
export const LOOK_FADE = 1;
export function lookSpan(sc, g) {
  const o = sc?.lookTimes?.[g] || {}, a = Math.max(0, +o.in || 0), b = +o.out > a ? +o.out : null;
  return { a, b, fi: Math.max(0, +(o.fadeIn ?? (a > 0 ? LOOK_FADE : 0)) || 0), fo: b == null ? 0 : Math.max(0, +(o.fadeOut ?? LOOK_FADE) || 0) };
}
/** How much of stage look g shows in scene sc at time t: 0 (off) to 1. */
export function lookLevel(sc, g, t) {
  if (sc?.lookTimes?.[g]?.off) return 0;
  const { a, b, fi, fo } = lookSpan(sc, g);
  let k = fi > 0 ? Math.min(1, Math.max(0, (t - a) / fi)) : t >= a - 1e-6 ? 1 : 0;
  if (b != null) k = Math.min(k, fo > 0 ? Math.min(1, Math.max(0, (b - t) / fo)) : t < b ? 1 : 0);
  return k;
}
export const hasLookTimes = (sc) => !!sc?.lookTimes && Object.keys(sc.lookTimes).length > 0;
/** A scene's look times, checked (looks that aren't on are left to the editor and the MCP, which take their times away with them). */
export function cleanLookTimes(sc) {
  const out = {}, num = (v, hi) => (v != null && Number.isFinite(+v) && +v >= 0 ? Math.round(Math.min(hi, +v) * 10) / 10 : null);
  for (const [g, o] of Object.entries(sc.lookTimes && typeof sc.lookTimes === 'object' ? sc.lookTimes : {})) {
    if (!o || typeof o !== 'object' || !/^[\w:-]+$/.test(g)) continue; // (a custom look's: my-name)
    const x = {}, i = num(o.in, 3600), u = num(o.out, 3600), fi = num(o.fadeIn, 30), fo = num(o.fadeOut, 30);
    if (i > 0) x.in = i;
    if (u > (x.in || 0)) x.out = u;
    if (fi != null) x.fadeIn = fi;
    if (fo != null) x.fadeOut = fo;
    if (o.off === true) x.off = true;
    if (x.in || x.out || x.fadeIn || x.fadeOut != null || x.off) out[g] = x;
  }
  if (Object.keys(out).length) sc.lookTimes = out; else delete sc.lookTimes;
}
/** Stage-look settings with keyframes: sc.lookAnim = { setting: [{ t, v (a number or '#rrggbb'), ease }] }, sorted. A setting with none has its value
 *  in sc.stageFx all through the scene (the value there is also kept for a keyframed one: it is what is left when its stopwatch is turned off). */
export const lookKeys = (sc, k) => sc?.lookAnim?.[k] || [];
export const hasLookAnim = (sc) => !!sc?.lookAnim && Object.keys(sc.lookAnim).length > 0;
export function cleanLookAnim(sc) {
  const out = {};
  for (const [k, ks] of Object.entries(sc.lookAnim && typeof sc.lookAnim === 'object' ? sc.lookAnim : {})) {
    if (!/^[\w:-]+$/.test(k) || !Array.isArray(ks)) continue; // (a custom look's setting: my-name:param)
    const byT = new Map();
    for (const x of ks) {
      if (!x || !Number.isFinite(+x.t) || +x.t < 0 || +x.t > 36000) continue;
      const v = typeof x.v === 'string' ? (/^#[0-9a-f]{6}$/i.test(x.v) ? x.v : null) : x.v != null && Number.isFinite(+x.v) ? Math.round(+x.v * 100) / 100 : null;
      if (v == null) continue;
      const t = Math.round(+x.t * 1000) / 1000;
      byT.set(t, { t, v, ease: EASES[x.ease] ? x.ease : 'inout' });
    }
    const list = [...byT.values()].sort((a, b) => a.t - b.t);
    if (list.length) out[k] = list;
  }
  if (Object.keys(out).length) sc.lookAnim = out; else delete sc.lookAnim;
}
/** A scene's stage-look settings at time t: its stageFx, with each keyframed setting (of a look that is on) at its value then. */
export function lookFxAt(sc, t) {
  const fx = sc?.stageFx;
  if (!fx || !hasLookAnim(sc)) return fx || {};
  const out = { ...fx };
  for (const [k, ks] of Object.entries(sc.lookAnim)) if (k in fx && ks.length) out[k] = sampleKeys(k, ks, t);
  return out;
}
export const lookAnimEnd = (sc) => Math.max(0, ...Object.values(sc?.lookAnim || {}).map((ks) => ks[ks.length - 1]?.t || 0));
/** When the last stage look that stops has stopped. */
export const lookTimesEnd = (sc) => Math.max(0, ...Object.values(sc?.lookTimes || {}).map((o) => +o.out || 0));
/** A scene's transition in, or null for none. */
export const sceneTrans = (sc) => (SCENE_TRANS_DUR[sc?.transition?.type] ? sc.transition : null);
export const TRANS_HELP = {
  fade: 'Fades in or out', smoke: 'Pops in or out behind a cloud of smoke', beam: 'Shimmers in or out in a transporter beam, with its sound',
  pop: 'Springs up from nothing, or shrinks away', blur: 'Comes into focus, or goes out of it', wipe: 'Revealed from the left, or wiped away to the right',
  rise: 'Drifts up into place as it fades in, or drifts up and fades away', zoom: 'Comes in from big (as if from in front of the stage) to its size, or swells and fades away',
  'fly-left': 'Flies in from off the left of the stage, or off to the left', 'fly-right': 'Flies in from off the right of the stage, or off to the right',
  'fly-top': 'Flies down from above the stage, or up and away', 'fly-bottom': 'Flies up from below the stage, or down and away',
  drop: 'Falls in from above and bounces to a stop, or hops and falls off the bottom', spin: 'Spins in from nothing, or spins away to nothing',
  flip: 'Turns round like a card to face you, or turns away edge-on', boing: 'Springs in with a squash and stretch, or squashes down and springs away',
  'wipe-up': 'Revealed from the bottom up, or wiped away from the bottom up', 'wipe-down': 'Revealed from the top down, or wiped away from the top down',
  iris: 'Opens out in a circle from its middle, or closes in to its middle', sparkle: 'Appears or vanishes in a burst of twinkling stars',
  glitch: 'Flickers in or out like a bad video signal: jumps, colour shifts and flashes',
  dissolve: 'Burns in or away through ragged holes with a glowing ember edge',
  melt: 'Drips down into a puddle and is gone, or drips back up into shape', pixels: 'Builds up from scattered big pixels, or breaks up into them',
  slam: 'Slams down from in front of the stage with a squash, or lifts off and flies at you', 'zip-left': 'Zips in from the left with speed lines, or zips off to the left',
  'zip-right': 'Zips in from the right with speed lines, or zips off to the right', neon: 'Flickers on like a neon sign warming up, or sputters out',
  swirl: 'Spins out of a whirlpool, or is sucked down into one', burn: 'Burns away from the bottom up with a charred, glowing edge, or un-burns into place',
  ink: 'Spreads out from its middle like an ink blot, or shrinks back into one', shatter: 'Flies together from shards, or shatters like glass and falls away',
  blinds: 'Shows through slats that open like a Venetian blind, or closes behind them', 'roll-left': 'Rolls in from the left like a wheel, or rolls off to the left',
  'roll-right': 'Rolls in from the right like a wheel, or rolls off to the right', stretch: 'Snaps in from a thin streak with an elastic wobble, or stretches up and away',
  brush: 'Painted on with a sweep of a broad brush, or brushed away',
  curtain: 'Opens out from a line down its middle, like curtains parting, or closes in to it', diamond: 'Opens out in a diamond from its middle, or closes in to it',
  checker: 'Comes in square by square, like a chessboard, or goes the same way', gust: 'Blown in from the left by a gust of wind, or blown away to the right',
  tv: 'Switches on like an old television, from a bright line, or switches off down to a dot', float: 'Floats up into place, swaying like a balloon, or floats away up and off the stage',
  hop: 'Hops in from the left in three bounces, or hops away to the right',
  disintegrate: 'Blows away as dust on the wind, or gathers out of a cloud of dust', lightning: 'Zapped in (or out) by a bolt of lightning, with a flash',
  freeze: 'Ices over and shatters, or flies together out of shards of ice and thaws', splash: 'Drops in from above and lands with a splash, or dives down into a splash',
  squash: 'Falls in stretched and lands with a squash, or squashes down and shoots up out of sight', scribble: 'Scribbled in by hand, stroke by stroke, or scribbled away',
  fold: 'Unfolds like a sheet of paper, or folds up in half and in half again and is gone', stamp: 'Thumps down like a rubber stamp, inky, or lifts off',
  spring: 'Springs up out of the ground and wobbles, or boings down into it',
};
/** Where a layer's Out transition ends: its Out, or the end of a scene with a set length (null: it has no known end). */
export const transEnd = (item, sc) => (item.out > 0 ? +item.out : sc?.duration > 0 ? +sc.duration : null);
export const ramp = (u, a, b) => Math.max(0, Math.min(1, (u - a) / (b - a)));
/** Piecewise-linear [[at, value], …] at u. */
export const lerpPts = (pts, u) => { for (let i = 1; i < pts.length; i++) if (u <= pts[i][0]) { const [a, x] = pts[i - 1], [b, y] = pts[i]; return x + (y - x) * ramp(u, a, b); } return pts[pts.length - 1][1]; };
/** Damped bounce: 0 to 1, landing three times (a ball dropped). */
export const bounceOut = (u) => { const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75; if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375; return n * (u -= 2.625 / d) * u + 0.984375; };
/** Springy: overshoots 1 and settles. */
export const elasticOut = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : 2 ** (-10 * u) * Math.sin((u * 10 - 0.75) * (2 * Math.PI / 3)) + 1);
/** Noise that jumps (for the glitch): -1 to 1, the same at the same u. */
export const jumpy = (u, salt) => { const x = Math.sin(Math.floor(u * 24) * 127.1 + salt * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
/** What a transition does to the layer at that moment: { op (times its opacity), scale (times its size), blur (px on a 1000 px stage), glow (0 to 1),
 *  wipe: [left, right, top, bottom] (fractions cut off), dx / dy (moved, in stage widths / heights), rot (degrees more), sx / sy (squashed or turned:
 *  times its width / height), iris (0 to 1: a circle from its middle, 1 shows it all), hue (degrees of colour shift) }. */
export function transLook(n) {
  if (!n) return null;
  const u = n.u, have = n.dir === 'in' ? u : 1 - u, comes = n.dir === 'in'; // how much of it is there
  const fly = (e) => (comes ? 1 - EASES.out(u) : EASES.in(u)) * e; // off-stage by e at the far end
  const cu = CUSTOM.get(n.type);
  if (cu) return cu.def.kind === 'transition' ? customTransLook(cu, n) : null; // (a custom transition: shared/custom-effects.mjs)
  switch (n.type) {
    case 'rise': { const e = EASES.out(have); return { op: e, dy: (comes ? 1 : -1) * 0.08 * (1 - e) }; }
    case 'zoom': { const e = EASES.out(have); return { op: e, scale: 1 + 1.6 * (1 - e) }; }
    case 'fly-left': return { dx: -fly(1.25) };
    case 'fly-right': return { dx: fly(1.25) };
    case 'fly-top': return { dy: -fly(1.25) };
    case 'fly-bottom': return { dy: fly(1.25) };
    case 'drop': return comes ? { dy: -1.25 * (1 - bounceOut(u)) } : { dy: u < 0.25 ? -0.06 * Math.sin((u / 0.25) * Math.PI / 2) : -0.06 + 1.35 * ((u - 0.25) / 0.75) ** 2 };
    case 'spin': { const e = EASES.out(have); return { op: ramp(have, 0, 0.3), scale: Math.max(0.001, e), rot: (comes ? -1 : 1) * 360 * (1 - e) }; }
    case 'flip': { const e = EASES.inout(have); return { sx: Math.max(0.001, e), op: ramp(have, 0, 0.15) }; }
    case 'boing': {
      if (comes) { const s = Math.max(0.001, elasticOut(u)), w = Math.sin(u * Math.PI * 3) * (1 - u) * 0.3; return { scale: s, sx: 1 + w, sy: 1 - w }; }
      const sq = ramp(u, 0, 0.35), go = ramp(u, 0.35, 1); // squash down, then spring up and away to nothing
      return go > 0 ? { sx: 1 - 0.2 * Math.sin(go * Math.PI), sy: 1 + 0.4 * Math.sin(go * Math.PI), scale: Math.max(0.001, 1 - EASES.in(go)), dy: -0.15 * EASES.out(go) }
        : { sx: 1 + 0.3 * sq, sy: 1 - 0.4 * sq };
    }
    case 'wipe-up': { const e = EASES.inout(u); return { wipe: comes ? [0, 0, 1 - e, 0] : [0, 0, 0, e] }; }
    case 'wipe-down': { const e = EASES.inout(u); return { wipe: comes ? [0, 0, 0, 1 - e] : [0, 0, e, 0] }; }
    case 'iris': return { iris: EASES.inout(have) };
    case 'sparkle': return { op: comes ? ramp(u, 0.25, 0.6) : 1 - ramp(u, 0.3, 0.65), glow: Math.sin(Math.PI * ramp(u, 0.15, 0.85)) * 0.8 };
    case 'glitch': {
      const left = 1 - have, on = have > 0.98 || (jumpy(u, 1) + 1) / 2 < have * 1.15; // flashes on more and more often
      return { op: on ? 1 : 0.08, dx: left > 0.01 ? jumpy(u, 2) * 0.05 * left : 0, hue: left > 0.01 ? jumpy(u, 3) * 140 * left : 0, sx: 1 + (left > 0.01 ? jumpy(u, 4) * 0.12 * left : 0) };
    }
    case 'dissolve': return { dissolve: EASES.inout(have) };
    case 'melt': { const m = 1 - EASES.inout(have); return { melt: m, op: 1 - ramp(m, 0.6, 1), sy: 1 - 0.25 * m * m, dy: 0.05 * m }; }
    case 'pixels': return { pixels: EASES.inout(have) };
    case 'slam': {
      if (comes) {
        if (u < 0.5) { const e = EASES.in(u / 0.5); return { op: ramp(u, 0, 0.15), scale: 3.2 - 2.2 * e, blur: 10 * (1 - e) }; }
        const d = (u - 0.5) / 0.5, w = Math.sin(d * Math.PI * 2) * (1 - d) * 0.22; // the squash at the landing, wobbling out
        return { sx: 1 + w, sy: 1 - w };
      }
      if (u < 0.3) { const q = Math.sin((u / 0.3) * Math.PI / 2); return { sx: 1 + 0.14 * q, sy: 1 - 0.14 * q }; }
      const g = EASES.in((u - 0.3) / 0.7);
      return { scale: 1 + 2.4 * g, op: 1 - ramp(g, 0.3, 1), blur: 14 * g };
    }
    case 'zip-left': case 'zip-right': {
      const s = n.type === 'zip-left' ? -1 : 1;
      if (comes) { const f = (1 - u) ** 3; return { dx: s * 1.3 * f, sx: 1 + 0.9 * f, sy: 1 - 0.25 * f, smear: 160 * f }; }
      if (u < 0.25) { const q = Math.sin((u / 0.25) * Math.PI / 2); return { dx: -s * 0.025 * q, sx: 1 - 0.08 * q }; } // a wind-up, then gone
      const f = ((u - 0.25) / 0.75) ** 2;
      return { dx: s * 1.3 * f, sx: 1 + 0.9 * Math.min(1, f * 3), sy: 1 - 0.25 * Math.min(1, f * 3), smear: 160 * Math.min(1, f * 3) };
    }
    case 'neon': {
      const on = lerpPts([[0, 0], [0.08, 0], [0.1, 0.85], [0.14, 0.05], [0.3, 0.05], [0.32, 0.95], [0.38, 0.15], [0.46, 0.15], [0.5, 1], [0.56, 0.4], [0.6, 1], [1, 1]], have);
      return { op: on, neon: on * lerpPts([[0, 1], [0.6, 1], [1, 0]], have) };
    }
    case 'swirl': { const e = EASES.inout(have); return { swirl: 1 - e, op: ramp(have, 0, 0.35), scale: Math.max(0.001, 0.35 + 0.65 * e), rot: (comes ? -1 : 1) * 120 * (1 - e) }; }
    case 'burn': return { burn: comes ? EASES.inout(u) : 1 - EASES.in(u) };
    case 'ink': return { ink: EASES.inout(have) };
    case 'brush': return { brush: EASES.inout(have) };
    case 'blinds': return { blinds: EASES.inout(have) };
    case 'curtain': { const e = EASES.inout(have); return { wipe: [(1 - e) / 2, (1 - e) / 2] }; }
    case 'diamond': return { diamond: EASES.inout(have) };
    case 'checker': return { checker: have };
    case 'gust': { // a gust blows it away to the right, tumbling up and out; or blows it in from the left and it settles with a sway
      if (comes) { const f = (1 - EASES.out(u)), sw = Math.sin(u * Math.PI * 2.5) * (1 - u) * 6; return { dx: -1.1 * f, dy: -0.12 * f, rot: -25 * f + sw, smear: 110 * f, op: ramp(u, 0, 0.3) }; }
      if (u < 0.2) { const q = Math.sin((u / 0.2) * Math.PI); return { rot: 4 * q, dx: -0.01 * q }; } // (it braces itself)
      const g = EASES.in((u - 0.2) / 0.8);
      return { dx: 1.1 * g, dy: -0.12 * g, rot: 25 * g, smear: 110 * Math.min(1, g * 3), op: 1 - ramp(g, 0.5, 1) };
    }
    case 'tv': { // an old television: a line of light that opens out; or squashed to a line, then to a dot that fades
      const L = 0.012;
      if (comes) {
        if (u < 0.35) return { sx: Math.max(0.001, EASES.out(u / 0.35)), sy: L, glow: 1, op: ramp(u, 0, 0.05) };
        const g = EASES.out((u - 0.35) / 0.65);
        return { sy: L + (1 - L) * g, glow: 1 - g };
      }
      if (u < 0.4) { const g = EASES.in(u / 0.4); return { sy: Math.max(L, 1 - g), glow: g }; }
      if (u < 0.8) { const g = EASES.inout((u - 0.4) / 0.4); return { sy: L, sx: Math.max(0.006, 1 - g), glow: 1 }; }
      return { sy: L, sx: 0.006, glow: 1, op: 1 - (u - 0.8) / 0.2 };
    }
    case 'float': { // a balloon: drifts up into its place, swaying; or lifts off and floats up and away
      if (comes) { const e = EASES.out(u), f = 1 - e; return { dy: 0.35 * f, dx: 0.03 * Math.sin(u * Math.PI * 2) * f, rot: 7 * Math.sin(u * Math.PI * 2.5) * (1 - u), op: ramp(u, 0, 0.3) }; }
      const g = EASES.in(u);
      return { dy: -1.3 * g, dx: 0.05 * Math.sin(u * Math.PI * 3) * u, rot: 8 * Math.sin(u * Math.PI * 3) * u, op: 1 - ramp(u, 0.75, 1) };
    }
    case 'hop': { // three hops, smaller as it arrives from the left, bigger as it goes off to the right; squashing as it lands and takes off
      const i = Math.min(2, Math.floor(u * 3)), f = u * 3 - i, h = comes ? [0.16, 0.11, 0.07][i] : [0.07, 0.11, 0.16][i], x = (i + EASES.inout(f)) / 3;
      const q = Math.max(0, 1 - Math.min(f, 1 - f) / 0.12) * Math.min(ramp(u, 0, 0.03), 1 - ramp(u, 0.97, 1));
      return { dx: comes ? -1.15 * (1 - x) : 1.15 * x, dy: -h * Math.sin(Math.PI * f), sx: 1 + 0.18 * q, sy: 1 - 0.18 * q };
    }
    case 'disintegrate': { // (editor/trans-art.mjs draws the dust)
      if (comes) { const d = ramp(u, 0.1, 0.95); return { dissolve: EASES.inout(d), dx: 0.04 * (1 - EASES.out(u)), dy: -0.01 * (1 - u) }; }
      const d = ramp(u, 0.05, 0.9);
      return { dissolve: 1 - EASES.inout(d), dx: 0.04 * EASES.in(u), dy: -0.01 * u };
    }
    case 'lightning': { // (the bolt and the flash are drawn by editor/trans-art.mjs; it strikes from 0.08 to 0.4)
      const shake = u > 0.08 && u < 0.4 ? jumpy(u, 5) * 0.006 : 0;
      if (comes) return { op: lerpPts([[0, 0], [0.16, 0], [0.17, 1], [0.2, 0.15], [0.22, 1], [0.27, 0.35], [0.3, 1], [1, 1]], u), glow: 1 - ramp(u, 0.3, 1), dx: shake };
      return { op: lerpPts([[0, 1], [0.3, 1], [0.32, 0.15], [0.35, 1], [0.38, 0], [0.4, 0.6], [0.42, 0], [1, 0]], u), glow: ramp(u, 0, 0.12), dx: shake };
    }
    case 'freeze': { // ices over, then shatters (or the shards fly together and it thaws)
      const sh = comes ? 1 - EASES.out(ramp(u, 0, 0.5)) : EASES.in(ramp(u, 0.5, 1)), ice = comes ? 1 - ramp(u, 0.55, 1) : EASES.out(ramp(u, 0, 0.4));
      return { ice, shatter: sh, op: 1 - ramp(sh, 0.65, 1) };
    }
    case 'splash': { // (the splash is drawn by editor/trans-art.mjs: it lands at 0.5, or goes under at 0.4)
      if (comes) {
        if (u < 0.5) { const f = EASES.in(u / 0.5); return { dy: -1.2 * (1 - f), sx: 1 - 0.1 * f, sy: 1 + 0.15 * f, op: ramp(u, 0, 0.05) }; }
        const d = (u - 0.5) / 0.5, w = Math.cos(d * Math.PI * 2.5) * (1 - d) ** 1.5 * 0.22;
        return { sx: 1 + w, sy: 1 - w };
      }
      if (u < 0.2) { const q = Math.sin((u / 0.2) * Math.PI / 2); return { sx: 1 + 0.1 * q, sy: 1 - 0.1 * q }; }
      if (u < 0.4) { const q = (u - 0.2) / 0.2; return { dy: -0.05 * Math.sin(q * Math.PI), sx: 1.1 - 0.15 * q, sy: 0.9 + 0.2 * q }; }
      const s = EASES.in(ramp(u, 0.4, 0.85));
      return { sink: s, wipe: [0, 0, 0, s], sx: 0.95, sy: 1.1, op: 1 - ramp(u, 0.9, 1) };
    }
    case 'squash': {
      if (comes) {
        if (u < 0.45) { const f = EASES.in(u / 0.45); return { dy: -1.1 * (1 - f), sx: 0.78, sy: 1.32, op: ramp(u, 0, 0.05) }; }
        const d = (u - 0.45) / 0.55, w = Math.cos(d * Math.PI * 3) * (1 - d) ** 2 * 0.38;
        return { sx: 1 + w, sy: 1 - w };
      }
      if (u < 0.35) { const q = EASES.out(u / 0.35); return { sx: 1 + 0.35 * q, sy: 1 - 0.35 * q }; }
      const g = (u - 0.35) / 0.65, st = EASES.out(ramp(g, 0, 0.2));
      return { sx: 1.35 - 0.65 * st, sy: 0.65 + 0.8 * st, dy: -1.25 * EASES.in(g), op: 1 - ramp(g, 0.85, 1) };
    }
    case 'scribble': return { scribble: comes ? ramp(u, 0, 0.97) : 1 - ramp(u, 0.03, 1) }; // (the pencil: editor/trans-art.mjs)
    case 'fold': {
      const fold = comes ? 1 - EASES.inout(ramp(u, 0.2, 1)) : EASES.inout(ramp(u, 0, 0.8)), sc = comes ? 0.4 + 0.6 * EASES.out(ramp(u, 0, 0.2)) : 1 - 0.6 * EASES.in(ramp(u, 0.8, 1));
      return { fold, scale: sc, shade: 0.22 * Math.abs(Math.sin(fold * 2 * Math.PI)), op: comes ? ramp(u, 0, 0.15) : 1 - ramp(u, 0.85, 1) };
    }
    case 'stamp': {
      if (comes) {
        if (u < 0.35) { const e = EASES.in(u / 0.35); return { scale: 1.9 - 0.9 * e, rot: -10 * (1 - e), op: ramp(u, 0, 0.12), blur: 6 * (1 - e), dissolve: 0.72 }; }
        const d = (u - 0.35) / 0.65, th = 1 - ramp(d, 0, 0.3);
        return { sx: 1 + 0.06 * th, sy: 1 - 0.06 * th, dissolve: 0.72 + 0.28 * ramp(d, 0.15, 0.9), dx: jumpy(u, 7) * 0.004 * (1 - ramp(d, 0, 0.4)) };
      }
      if (u < 0.2) { const q = Math.sin((u / 0.2) * Math.PI / 2); return { sx: 1 + 0.04 * q, sy: 1 - 0.04 * q }; }
      const g = (u - 0.2) / 0.8;
      return { scale: 1 + 0.7 * EASES.in(g), rot: 8 * g, op: 1 - ramp(g, 0.2, 0.9), blur: 6 * g };
    }
    case 'spring': { // up out of the ground (it is cut off at its feet while it is under)
      if (comes) {
        if (u < 0.6) { const x = u / 0.6 - 1, s = -(3.2 * x ** 3 + 2.2 * x * x); return { sink: s, wipe: [0, 0, 0, Math.max(0, s)] }; } // (up with an overshoot of about a sixth)
        const d = (u - 0.6) / 0.4, w = Math.sin(d * Math.PI * 3) * (1 - d) * 0.12;
        return { sx: 1 - w, sy: 1 + w };
      }
      if (u < 0.3) { const q = EASES.out(u / 0.3); return { sx: 1 + 0.15 * q, sy: 1 - 0.15 * q }; }
      if (u < 0.45) { const q = (u - 0.3) / 0.15; return { sink: -0.12 * Math.sin(q * Math.PI), sx: 1.15 - 0.2 * q, sy: 0.85 + 0.3 * q }; }
      const s = EASES.in(ramp(u, 0.45, 0.9));
      return { sink: s, wipe: [0, 0, 0, s], sx: 0.95, sy: 1.15, op: 1 - ramp(u, 0.95, 1) };
    }
    case 'roll-left': case 'roll-right': { // it rolls along the floor: as far as it turns, as if its width were a wheel's
      const dx = (n.type === 'roll-left' ? -1 : 1) * 1.2 * (comes ? 1 - EASES.out(u) : EASES.in(u));
      return { dx, rot: dx * 460 }; // (turning clockwise as it goes right, about as a thing a quarter of the stage wide would)
    }
    case 'stretch': {
      if (comes) { const x = elasticOut(u); return { sx: Math.max(0.001, x), sy: Math.max(0.001, 2 - x) * (u < 0.12 ? 0.4 + 0.6 * (u / 0.12) : 1), op: ramp(u, 0, 0.1) }; }
      if (u < 0.25) { const q = Math.sin((u / 0.25) * Math.PI / 2); return { sx: 1 + 0.25 * q, sy: 1 - 0.2 * q }; } // a crouch, then up and away as a streak
      const g = EASES.in((u - 0.25) / 0.75);
      return { sx: Math.max(0.001, 1 - 0.92 * g), sy: 1 + 2.5 * g, dy: -0.9 * g * g, op: 1 - ramp(g, 0.7, 1) };
    }
    case 'shatter': { const s = comes ? 1 - EASES.out(u) : EASES.in(u); return { shatter: s, op: 1 - ramp(s, 0.65, 1) }; }
    case 'fade': return { op: EASES.inout(have) };
    case 'pop': { const e = EASES.out(have); return { op: ramp(have, 0, 0.35), scale: Math.max(0.001, e + Math.sin(Math.PI * e) * 0.18) }; }
    case 'blur': return { op: EASES.out(have), blur: (1 - EASES.out(have)) * 40 };
    case 'wipe': { const e = EASES.inout(u); return { wipe: n.dir === 'in' ? [0, 1 - e] : [e, 0] }; }
    case 'smoke': return { op: n.dir === 'in' ? ramp(u, 0.38, 0.58) : 1 - ramp(u, 0.22, 0.38) };
    case 'beam': { // the column comes up, then the figure flickers (as the beam effect always did) and glows
      const s = ramp(u, 0.15, 0.85);
      return n.dir === 'out'
        ? { op: lerpPts([[0, 1], [0.3, 1], [0.5, 0.45], [0.58, 0.85], [0.72, 0.25], [0.8, 0.55], [1, 0]], s), glow: lerpPts([[0, 0], [0.3, 1], [1, 1]], s) }
        : { op: lerpPts([[0, 0], [0.25, 0.5], [0.35, 0.2], [0.5, 0.75], [0.6, 0.45], [0.75, 1], [1, 1]], s), glow: lerpPts([[0, 1], [0.75, 1], [1, 0]], s) };
    }
  }
  return null;
}
const SCRIBBLE_N = 7;
/** The middle of scribble stroke i at fx across (fractions of the figure: they slope a little, one way then the other). */
const scribbleY = (i, fx) => (i + 0.5) / SCRIBBLE_N + (i % 2 ? -1 : 1) * (fx - 0.5) * (0.5 / SCRIBBLE_N);
/** Where the pencil is at p of a scribble, in fractions of the figure: { x, y }, or null before it starts or once it's done. */
export function scribbleAt(p) {
  if (!(p > 0 && p < 0.999)) return null;
  const i = Math.min(SCRIBBLE_N - 1, Math.floor(p * SCRIBBLE_N)), e = p * SCRIBBLE_N - i, x = i % 2 ? 1.06 - e * 1.12 : -0.06 + e * 1.12;
  return { x, y: scribbleY(i, x) };
}
/** The clip-path of a transition's wipe or iris, for a box whose drawn part is the fractions f = { x0, x1, y0, y1 } of it (art: all of it), w × h px. */
export function transClip(tr, f = { x0: 0, x1: 1, y0: 0, y1: 1 }, w = 1, h = 1) {
  if (tr.iris !== undefined) {
    const cx = (f.x0 + f.x1) / 2 * w, cy = (f.y0 + f.y1) / 2 * h, r = tr.iris * 0.52 * Math.hypot((f.x1 - f.x0) * w, (f.y1 - f.y0) * h);
    return `circle(${r.toFixed(2)}px at ${cx.toFixed(2)}px ${cy.toFixed(2)}px)`;
  }
  if (tr.scribble !== undefined) { // strokes back and forth across it, top to bottom, each drawn along in turn
    const p = Math.max(0, Math.min(1, tr.scribble));
    if (p >= 0.999) return '';
    const x0 = f.x0 * w, y0 = f.y0 * h, W = (f.x1 - f.x0) * w, H = (f.y1 - f.y0) * h, bh = (H / SCRIBBLE_N) * 1.7, q = (v) => v.toFixed(1);
    let d = '';
    for (let i = 0; i < SCRIBBLE_N; i++) {
      const e = Math.max(0, Math.min(1, p * SCRIBBLE_N - i));
      if (e <= 0) break;
      const a = -0.06, b = 1.06, l = i % 2 ? b - e * (b - a) : a, r = i % 2 ? b : a + e * (b - a), top = [], bot = [];
      for (let j = 0; j <= 10; j++) {
        const fx = l + ((r - l) * j) / 10, c = scribbleY(i, fx) * H + y0, wob = Math.sin(fx * 23 + i * 1.7) * bh * 0.12;
        top.push(`${q(x0 + fx * W)} ${q(c - bh / 2 + wob)}`); bot.unshift(`${q(x0 + fx * W)} ${q(c + bh / 2 + wob)}`);
      }
      d += `M${top.join('L')}L${bot.join('L')}Z`;
    }
    return `path('${d || 'M0 0Z'}')`;
  }
  if (tr.blinds !== undefined) { // slats across it, each open b of its height from its middle
    const n = 9, x0 = f.x0 * w, x1 = f.x1 * w, y0 = f.y0 * h, sh = ((f.y1 - f.y0) * h) / n, b = Math.max(0, Math.min(1, tr.blinds));
    if (b >= 0.999) return '';
    let d = '';
    for (let i = 0; i < n; i++) { const m = y0 + (i + 0.5) * sh, hh = (b * sh) / 2 + (b > 0 ? 0.3 : 0); if (hh > 0) d += `M${x0.toFixed(1)} ${(m - hh).toFixed(1)}H${x1.toFixed(1)}V${(m + hh).toFixed(1)}H${x0.toFixed(1)}Z`; }
    return `path('${d || 'M0 0Z'}')`;
  }
  if (tr.diamond !== undefined) { // a diamond from its middle, through its corners when it is all there
    const d = Math.max(0, Math.min(1, tr.diamond));
    if (d >= 0.999) return '';
    const cx = (f.x0 + f.x1) / 2 * w, cy = (f.y0 + f.y1) / 2 * h, a = d * (f.x1 - f.x0) * w, b = d * (f.y1 - f.y0) * h, q = (v) => v.toFixed(1) + 'px';
    return `polygon(${q(cx)} ${q(cy - b)}, ${q(cx + a)} ${q(cy)}, ${q(cx)} ${q(cy + b)}, ${q(cx - a)} ${q(cy)})`;
  }
  if (tr.checker !== undefined) { // a grid of squares, each growing from its middle: the black squares first, then the white
    const c = Math.max(0, Math.min(1, tr.checker));
    if (c >= 0.999) return '';
    const x0 = f.x0 * w, y0 = f.y0 * h, W = (f.x1 - f.x0) * w, H = (f.y1 - f.y0) * h, nx = 6, ny = Math.max(2, Math.round((nx * H) / Math.max(1, W))), cw = W / nx, ch = H / ny;
    let d = '';
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const e = EASES.inout((i + j) % 2 ? ramp(c, 0.4, 1) : ramp(c, 0, 0.6)), hw = (e * cw) / 2 + (e > 0 ? 0.3 : 0), hh = (e * ch) / 2 + (e > 0 ? 0.3 : 0);
      if (hw <= 0) continue;
      const mx = x0 + (i + 0.5) * cw, my = y0 + (j + 0.5) * ch;
      d += `M${(mx - hw).toFixed(1)} ${(my - hh).toFixed(1)}H${(mx + hw).toFixed(1)}V${(my + hh).toFixed(1)}H${(mx - hw).toFixed(1)}Z`;
    }
    return `path('${d || 'M0 0Z'}')`;
  }
  if (!tr.wipe) return '';
  const [l = 0, r = 0, t = 0, b = 0] = tr.wipe, fw = f.x1 - f.x0, fh = f.y1 - f.y0, pc = (v) => (v * 100).toFixed(2) + '%';
  return `inset(${t ? pc(f.y0 + t * fh) : 0} ${r ? pc(1 - f.x1 + r * fw) : 0} ${b ? pc(1 - f.y1 + b * fh) : 0} ${l ? pc(f.x0 + l * fw) : 0})`; // (an edge not wiped isn't cut: hair or a hat may stick out of the figure's box)
}
/** A saved transition checked: { type, dur } or nothing. */
export function cleanTrans(item) {
  const tr = item.trans;
  if (!tr || typeof tr !== 'object') { delete item.trans; return; }
  for (const d of Object.keys(tr)) {
    const x = tr[d];
    if (!['in', 'out'].includes(d) || !x || !(TRANS_DUR[x.type] || isCustomId(x.type))) { delete tr[d]; continue; }
    if (!TRANS_DUR[x.type]) continue; // (a custom transition that isn't known here: kept as it is)
    tr[d] = { type: x.type, dur: roundTo(clampR(Number.isFinite(+x.dur) && +x.dur > 0 ? +x.dur : TRANS_DUR[x.type], [0.1, 10]), 2) };
  }
  if (!Object.keys(tr).length) delete item.trans;
}
/** A layer's saved effects checked (any layer). */
export function cleanFx(p) {
  if (p.fx && typeof p.fx === 'object') { for (const k of Object.keys(p.fx)) if (!XPROPS[k]?.fx) { if (!isCustomId(k.split(':')[0])) delete p.fx[k]; } else p.fx[k] = cleanVal({ kind: 'art', item: p }, k, p.fx[k]); if (!Object.keys(p.fx).length) delete p.fx; } else delete p.fx;
  if (p.blend && !BLENDS.some(([b]) => b === p.blend)) delete p.blend;
  cleanTrans(p);
}
export const hex2 = (c) => { c = c.slice(1); if (c.length <= 4) c = [...c].map((x) => x + x).join(''); return [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) || 0); };
export const mixColour = (a, b, e) => { const A = hex2(a), B = hex2(b); return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * e).toString(16).padStart(2, '0')).join(''); };
export const keyVal = (prop, k) => (prop === 'pos' ? { x: k.x, y: k.y } : k.v);
/** A drawn line's points part of the way (e, 0 to 1) from one shape to another. A missing handle is its point; shapes with a different number of
 *  points don't morph: the first holds until the second. */
export function morphPts(A, B, e) {
  if (isNested(A) || isNested(B)) return isNested(A) && isNested(B) && A.length === B.length ? A.map((a, i) => morphPts(a, B[i], e)) : e < 1 ? A : B; // (a group: each sub-path)
  if (!Array.isArray(B) || B.length !== A.length) return e < 1 ? A : B;
  const L = (a, b) => a + (b - a) * e;
  return A.map((p, i) => {
    const q = B[i], o = { x: L(p.x, q.x), y: L(p.y, q.y) };
    if (p.ix !== undefined || q.ix !== undefined) { o.ix = L(p.ix ?? p.x, q.ix ?? q.x); o.iy = L(p.iy ?? p.y, q.iy ?? q.y); }
    if (p.ox !== undefined || q.ox !== undefined) { o.ox = L(p.ox ?? p.x, q.ox ?? q.x); o.oy = L(p.oy ?? p.y, q.oy ?? q.y); }
    if (e < 0.5 ? p.s : q.s) o.s = 1;
    return o;
  });
}
/** A Path value checked and copied: a line's points, or a group's list of sub-paths. */
export function cleanShape(v) { return isNested(v) ? v.map(cleanPts) : cleanPts(v); }
/** Points checked and copied (each key has a list of its own). */
export function cleanPts(arr) {
  const num = (v) => Number.isFinite(+v) && Math.abs(+v) < 1e4, R = (v) => +(+v).toFixed(5);
  return (Array.isArray(arr) ? arr : []).filter((q) => q && num(q.x) && num(q.y)).slice(0, 2000).map((q) => {
    const o = { x: R(q.x), y: R(q.y) };
    if (num(q.ix) && num(q.iy)) { o.ix = R(q.ix); o.iy = R(q.iy); }
    if (num(q.ox) && num(q.oy)) { o.ox = R(q.ox); o.oy = R(q.oy); }
    if (q.s && (o.ix !== undefined || o.ox !== undefined)) o.s = 1;
    return o;
  });
}
/** The keyed value at time t, or null with no keys. */
export function sampleKeys(prop, keys, t) {
  if (!keys?.length) return null;
  const n = keys.length;
  if (t >= keys[n - 1].t) return keyVal(prop, keys[n - 1]);
  if (t <= keys[0].t) return keyVal(prop, keys[0]);
  const i = keys.findIndex((k) => k.t > t) - 1, a = keys[i], b = keys[i + 1];
  const e = (EASES[a.ease] || EASES.inout)((t - a.t) / (b.t - a.t));
  if (typeof a.v === 'string') return mixColour(a.v, typeof b.v === 'string' ? b.v : a.v, e);
  if (Array.isArray(a.v)) return morphPts(a.v, b.v, e);
  return prop === 'pos' ? { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e } : a.v + (b.v - a.v) * e;
}
/** Art whose keyframes go round and round: item.loopKeys = { at, dur } (seconds). Once the scene reaches `at`, the keyframes from there to `at + dur` play
 *  over and over. held: how long the scene's clock has stood still since then (at click stops, or at its end), which the loop doesn't. */
export const loopsKeys = (item) => item?.loopKeys?.dur > 0 && !item.off && hasAnim(item);
export const loopTime = (item, t, held = 0) => (loopsKeys(item) && t >= item.loopKeys.at ? item.loopKeys.at + ((t + held - item.loopKeys.at) % item.loopKeys.dur) : t);
export function cleanLoop(item) {
  const o = item.loopKeys;
  if (o === undefined) return;
  const at = roundTo(clampR(+o?.at || 0, [0, 36000]), 2), dur = roundTo(clampR(+o?.dur || 0, [0, 3600]), 2);
  if (dur >= 0.1) item.loopKeys = { at, dur }; else delete item.loopKeys;
}
/** Does this layer change over time by itself (keys, a transition)? */
export const moves = (item) => hasAnim(item) || !!item?.trans;
export const limitsOf = (L, prop) => (prop === 'scale' ? (L.kind === 'art' ? [0.02, 3] : [0.2, 3]) : LIMITS[prop]);
export const clampR = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
export const DP = { x: 4, y: 4, v: 4 };
export const roundTo = (v, dp) => +v.toFixed(dp);
/** A value in range, and rounded to what is worth saving. */
export function cleanVal(L, prop, v) {
  const d = XPROPS[prop];
  if (d?.type === 'pts') return cleanShape(v);
  if (d) return d.type === 'color' ? colour(v, d.dflt) : roundTo(clampR(Number.isFinite(+v) ? +v : d.dflt, d.lim), 2);
  if (prop === 'pos') return { x: roundTo(clampR(v.x, LIMITS.x), 4), y: roundTo(clampR(v.y, LIMITS.y), 4) };
  if (prop === 'scale') return cleanScale(v, limitsOf(L, prop));
  return roundTo(clampR(v, limitsOf(L, prop)), prop === 'rot' || prop === 'opacity' ? 2 : 4);
}
/** A saved anim object checked and tidied (on load and import): no junk, in range, sorted by time, one key to a moment. Returns the item. */
export function cleanAnim(item, kind) {
  const anim = item.anim;
  if (!anim || typeof anim !== 'object') { delete item.anim; return item; }
  const lim = (p) => (p === 'scale' ? (kind === 'art' ? [0.02, 3] : [0.2, 3]) : LIMITS[p]);
  for (const prop of Object.keys(anim)) {
    if (!XPROPS[prop] && isCustomId(prop.split(':')[0]) && Array.isArray(anim[prop])) continue; // (a custom effect's keys, not known here: kept)
    if (!(PROPS.includes(prop) || (XPROPS[prop] && (kind === 'art' || XPROPS[prop].fx || XPROPS[prop].dim || XPROPS[prop].l3))) || !Array.isArray(anim[prop])) { delete anim[prop]; continue; }
    const d = XPROPS[prop];
    const byT = new Map();
    for (const k of anim[prop]) {
      const t = k?.t;
      if (!Number.isFinite(t) || t < 0 || t > 36000) continue;
      const ease = EASES[k.ease] ? k.ease : 'inout', T = roundTo(t, 3);
      if (d?.type === 'color') { if (colour(k.v)) byT.set(T, { t: T, v: k.v, ease }); }
      else if (d?.type === 'pts') { const v = cleanShape(k.v); if (ptCount(v) >= 2) byT.set(T, { t: T, v, ease }); }
      else if (d) { if (Number.isFinite(k.v)) byT.set(T, { t: T, v: roundTo(clampR(k.v, d.lim), 2), ease }); }
      else if (prop === 'pos') { if (Number.isFinite(k.x) && Number.isFinite(k.y)) byT.set(T, { t: T, x: roundTo(clampR(k.x, LIMITS.x), 4), y: roundTo(clampR(k.y, LIMITS.y), 4), ease }); }
      else if (Number.isFinite(k.v)) byT.set(T, { t: T, v: prop === 'scale' ? cleanScale(k.v, lim(prop)) : roundTo(clampR(k.v, lim(prop)), 4), ease });
    }
    const list = [...byT.values()].sort((a, b) => a.t - b.t);
    if (list.length) anim[prop] = list; else delete anim[prop];
  }
  if (!Object.keys(anim).length) delete item.anim;
  return item;
}
/** A scene's click stops, checked and in time order: [{ id, t (seconds), key ('' for a click or → / Space / Enter / PageDown, or one key) }]. */
export function cleanStops(sc) {
  const list = (Array.isArray(sc.stops) ? sc.stops : []).filter((x) => x && Number.isFinite(+x.t) && +x.t >= 0)
    .map((x) => ({ id: typeof x.id === 'string' && x.id ? x.id : uid(), t: Math.round(+x.t * 10) / 10, // (not r1: this runs while the page loads, before it is set up)
      ...(typeof x.key === 'string' && x.key.length === 1 ? { key: x.key.toLowerCase() } : {}) }))
    .sort((a, b) => a.t - b.t).filter((x, i, all) => !i || x.t > all[i - 1].t); // (one stop at a time)
  if (list.length) sc.stops = list; else delete sc.stops;
  return list;
}
export const sceneStops = (sc) => (Array.isArray(sc.stops) ? sc.stops : []);
/** A layer's mask checked (see editor/masks.mjs): one by a layer that is in the scene, with settings that make sense. */
function cleanMask(it, sc, own) {
  const m = it.mask;
  if (m === undefined) return;
  const by = m?.by, there = typeof by === 'string' && by !== own && ((sc.art || []).some((p) => 'a:' + p.id === by) || (sc.lanes || []).some((l) => 'p:' + l.who === by));
  if (!there) { delete it.mask; return; }
  it.mask = { by, ...(m.type === 'luma' ? { type: 'luma' } : {}), ...(m.invert ? { invert: true } : {}), ...(+m.feather > 0 ? { feather: roundTo(clampR(+m.feather, [0, 200]), 1) } : {}) };
}
/** All the saved layers of a composition, checked. */
export function cleanComposition(c) {
  addEffects(carriedEffects(c)); // (the custom effects it carries that the library doesn't have: known before its effects are checked)
  for (const s of c.scenes) {
    cleanSceneTrans(s);
    cleanStops(s);
    cleanEvents(s);
    cleanLookTimes(s);
    cleanLookAnim(s);
    for (const l of s.lanes || []) { if (l.off !== true) delete l.off; cleanAnim(l, 'puppet'); cleanFx(l); if (l.scaleY !== undefined && !Number.isFinite(+l.scaleY)) delete l.scaleY; if (!Number.isFinite(l.rot)) delete l.rot; if (!(l.opacity >= 0 && l.opacity < 100)) delete l.opacity; cleanAnchor(l); }
    for (const l of s.lanes || []) cleanMask(l, s, 'p:' + l.who);
    for (const p of s.art || []) cleanMask(p, s, 'a:' + p.id);
    for (const p of s.art || []) {
      if (p.off !== true) delete p.off;
      cleanAnim(p, 'art'); cleanLoop(p); if (!(p.opacity >= 0 && p.opacity < 100)) delete p.opacity; cleanAnchor(p);
      cleanFx(p); cleanTextFx(p);
      if (p.type === 'path') cleanPath(p);
      if (p.type === 'scene') { p.ref = String(p.ref || ''); if (p.loop !== true) delete p.loop; if (p.loop && +p.loopFrom > 0) p.loopFrom = roundTo(+p.loopFrom, 2); else delete p.loopFrom; }
      if (p.type === 'vector') cleanVector(p);
      if (p.type === 'chart') { // (the data as the editor expects it)
        p.labels = (Array.isArray(p.labels) ? p.labels : []).slice(0, 40).map((l) => String(l ?? '').slice(0, 60));
        p.series = (Array.isArray(p.series) ? p.series : []).filter((x) => x && typeof x === 'object').slice(0, 10).map((x) => ({ ...x, name: String(x.name ?? '').slice(0, 60), values: p.labels.map((_, j) => (Number.isFinite(+x.values?.[j]) ? +x.values[j] : 0)) }));
        if (!p.series.length) p.series = [{ name: 'Series 1', values: p.labels.map(() => 0) }];
        if (p.chart === 'gauge') {
          for (const k of ['min', 'max', 'value', 'step', 'decimals', 'swing', 'bounce']) if (p[k] !== undefined && (p[k] === null || p[k] === '' || !Number.isFinite(+p[k]))) delete p[k]; else if (p[k] !== undefined) p[k] = +p[k];
          p.zones = (Array.isArray(p.zones) ? p.zones : []).filter((z) => z && typeof z === 'object').slice(0, 20).map((z) => ({ from: +z.from || 0, to: +z.to || 0, color: colour(z.color, '#888888'), ...(z.label ? { label: String(z.label).slice(0, 40) } : {}) }));
        }
        if (!(Number.isInteger(p.callSeries) && p.callSeries > 0)) delete p.callSeries;
        for (const k of ['callPoint', 'callAmount', 'callPull', 'callSize', 'callDim']) if (p[k] !== undefined) p[k] = cleanVal({ kind: 'art', item: p }, k, p[k]);
      }
    }
  }
}

// ============================================ the stage and its puppets ============================================
/** A saved scene transition checked. */
export function cleanSceneTrans(sc) {
  const x = sc.transition;
  if (x && !SCENE_TRANS_DUR[x.type] && isCustomId(x.type)) return; // (one of the user's own that isn't known here: kept as it is, as the show carries it)
  if (!x || !SCENE_TRANS_DUR[x.type]) { delete sc.transition; return; }
  sc.transition = { type: x.type, dur: roundTo(clampR(+x.dur > 0 ? +x.dur : SCENE_TRANS_DUR[x.type], [0.1, 10]), 2), ...(transHasDir(x.type) ? { dir: SCENE_DIRS.some(([d]) => d === x.dir) ? x.dir : 'right' } : {}) };
}

// ---- shapes made from a vector layer (an SVG drawing): one layer, many shapes, like an After Effects shape layer made from an Illustrator file ----
export function ptCount(v) { return Array.isArray(v?.[0]) ? v.reduce((n, a) => n + a.length, 0) : v?.length || 0; }
export function isNested(v) { return Array.isArray(v?.[0]); } // (function declarations: shows are checked as the page loads, before this point)
/** A group's shapes kept sensible (on load and import). */
export function cleanVector(p) {
  p.pts = (Array.isArray(p.pts) ? p.pts : []).slice(0, 5000).map(cleanPts);
  p.cl = p.pts.map((_, i) => !!p.cl?.[i]);
  const n = p.pts.length, num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
  p.items = (Array.isArray(p.items) ? p.items : []).filter((it) => it && typeof it === 'object').slice(0, 5000).map((it) => {
    const o = { subs: (Array.isArray(it.subs) ? it.subs : []).filter((i) => Number.isInteger(i) && i >= 0 && i < n) };
    if (colour(it.fill)) o.fill = it.fill;
    if (colour(it.stroke)) o.stroke = it.stroke;
    o.sw = num(it.sw, 0, 100, 0);
    if (it.fo !== undefined) o.fo = num(it.fo, 0, 1, 1);
    if (it.so !== undefined) o.so = num(it.so, 0, 1, 1);
    if (it.rule === 'evenodd') o.rule = 'evenodd';
    if (['butt', 'round', 'square'].includes(it.cap)) o.cap = it.cap;
    if (['miter', 'round', 'bevel'].includes(it.join)) o.join = it.join;
    if (Array.isArray(it.dash) && it.dash.length && it.dash.every((v) => Number.isFinite(+v) && +v >= 0)) o.dash = it.dash.slice(0, 8).map((v) => Math.min(200, +v));
    for (const k of ['fill', 'stroke']) { // its gradients (see editor/draw.mjs)
      if (!o[k] || !['linear', 'radial'].includes(it[k + 'Grad'])) continue;
      o[k + 'Grad'] = it[k + 'Grad']; o[k + '2'] = colour(it[k + '2'], XPROPS[k + '2'].dflt);
      if (Number.isFinite(+it[k + 'Angle'])) o[k + 'Angle'] = num(it[k + 'Angle'], -3600, 3600, 0);
      const st = (Array.isArray(it[k + 'Stops']) ? it[k + 'Stops'] : []).filter((q) => q && colour(q.color) && Number.isFinite(+q.at)).slice(0, 16).map((q) => ({ at: num(q.at, 0, 100, 0), color: q.color }));
      if (st.length) o[k + 'Stops'] = st;
    }
    return o;
  }).filter((it) => it.subs.length);
  if (!(p.aspect > 0)) p.aspect = 0.5;
}
/** A drawn line's points kept sensible (on load and import). */
export function cleanPath(p) {
  p.pts = cleanPts(p.pts);
  if (!(p.aspect > 0)) p.aspect = 0.5;
  if (!Array.isArray(p.dash) || !p.dash.every((v) => Number.isFinite(+v) && +v >= 0)) delete p.dash; else p.dash = p.dash.slice(0, 8).map((v) => Math.min(200, +v));
  if (p.closed !== true) delete p.closed;
}
