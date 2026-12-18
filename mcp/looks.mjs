// How layers and scenes can look, read from app.js itself so the MCP tools never drift from the editor: the keyframable properties and
// layer effects (XPROPS), blend modes (BLENDS), stage looks (SPROPS), shapes (SHAPES), built-in fonts (FONTS), the layer transitions'
// usual lengths (TRANS_DUR) and the position limits (LIMITS). Each is a plain literal in app.js: it is cut out and evaluated on its own.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './catalog.mjs';

const SRC = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

/** The literal after `<const|var> NAME =` in app.js, evaluated (strings, templates and comments are stepped over when matching brackets). */
function literal(name, scope = {}) {
  const m = new RegExp(`(?:const|var|let)\\s+${name}\\s*=\\s*`).exec(SRC);
  if (!m) throw new Error(`app.js has no ${name} (mcp/looks.mjs reads it)`);
  let i = m.index + m[0].length, depth = 0;
  const start = i;
  for (; i < SRC.length; i++) {
    const ch = SRC[i];
    if (ch === '"' || ch === "'" || ch === '`') { const q = ch; for (i++; i < SRC.length && SRC[i] !== q; i++) if (SRC[i] === '\\') i++; continue; }
    if (ch === '/' && SRC[i + 1] === '/') { i = SRC.indexOf('\n', i); continue; }
    if (ch === '/' && SRC[i + 1] === '*') { i = SRC.indexOf('*/', i) + 1; continue; }
    if (ch === '{' || ch === '[' || ch === '(') depth++;
    else if (ch === '}' || ch === ']' || ch === ')') { depth--; if (depth === 0) { i++; break; } }
  }
  return vm.runInNewContext(`(${SRC.slice(start, i)})`, { ...scope });
}

const strip = (o) => Object.fromEntries(Object.entries(o).map(([k, { help, label, step, ...d }]) => [k, d]));

/** { prop: { type: 'num' | 'color' | 'pts', field?, fx?, dflt, lim?, on?, optional?, d3?, dim? } } */
export const XPROPS = strip(literal('XPROPS', { PXH: '' }));
/** { prop: { g, dflt, lim?, type? } } */
export const SPROPS = strip(literal('SPROPS'));
export const BLENDS = literal('BLENDS').map(([k]) => k).filter(Boolean);
export const SHAPES = Object.fromEntries(literal('SHAPES').map(([k, , aspect]) => [k, aspect]));
export const FONTS = literal('FONTS').map(([k]) => k);
export const TRANS_DUR = literal('TRANS_DUR');
export const LIMITS = literal('LIMITS');
export const EASES = Object.keys(literal('EASES'));
/** { type: { label, dur, props: { setting: { dflt, lim?, type? } } } } (app.js STAGE_EVENTS) */
export const STAGE_EVENTS = Object.fromEntries(Object.entries(literal('STAGE_EVENTS')).map(([k, { label, dur, props }]) => [k, { label, dur, props: strip(props) }]));

/** Effect groups: { shadow: ['shadowColor', 'shadowAlpha', …], … } */
export const FX_GROUPS = Object.entries(XPROPS).reduce((o, [k, d]) => { if (d.fx) (o[d.fx] ||= []).push(k); return o; }, {});
/** Stage look groups: { film: [...], tv: [...], rays: [...] } */
export const LOOK_GROUPS = Object.entries(SPROPS).reduce((o, [k, d]) => { (o[d.g] ||= []).push(k); return o; }, {});
/** Does a look property belong to this kind of art? */
export const onType = (d, type) => (Array.isArray(d.on) ? d.on.includes(type) : d.on === type);

/** For get_catalog: every effect with its settings (default and range), the looks, blends, shapes and fonts. */
export const looksCatalog = {
  effects: {
    note: 'update_layer / add_art effects: { group: true (its defaults) | false (off) | { setting: value } }. Any puppet or art layer. Settings can be keyframed (set_keyframes with the setting\'s name as prop).',
    groups: Object.fromEntries(Object.entries(FX_GROUPS).map(([g, keys]) => [g, Object.fromEntries(keys.map((k) => [k, XPROPS[k].type === 'color' ? XPROPS[k].dflt : { default: XPROPS[k].dflt, range: XPROPS[k].lim }]))])),
  },
  blends: BLENDS,
  stageEvents: {
    note: 'update_scene events: [{ t (seconds), type, dur?, setting: value… }], replacing them all. Moments that happen to the whole stage at a time (a marker on the scene\'s timeline). Or [shake] / [lightning] / [flash] / [zoomPunch] in a clip, on its word.',
    types: Object.fromEntries(Object.entries(STAGE_EVENTS).map(([k, d]) => [k, { dur: d.dur, settings: Object.fromEntries(Object.entries(d.props).map(([q, p]) => [q, p.type === 'color' ? p.dflt : { default: p.dflt, range: p.lim }])) }])),
  },
  stageLooks: {
    note: `update_scene looks: { ${Object.keys(LOOK_GROUPS).join(' | ')}: true | false | { setting: value } }. Over the whole stage, for the scene; not keyframed.`,
    groups: Object.fromEntries(Object.entries(LOOK_GROUPS).map(([g, keys]) => [g, Object.fromEntries(keys.map((k) => [k, SPROPS[k].type === 'color' ? SPROPS[k].dflt : { default: SPROPS[k].dflt, range: SPROPS[k].lim }]))])),
  },
  keyframes: {
    note: 'set_keyframes: props pos ({ x, y } per key), scale, scaleY (%), rot (degrees), opacity (0-100) on any layer; an effect setting on any layer; and on art the look props of its type below. Each key { t, value, ease }.',
    eases: EASES,
    artProps: Object.fromEntries(['text', 'shape', 'path', 'vector', 'chart'].map((t) => [t, Object.entries(XPROPS).filter(([, d]) => d.on && onType(d, t)).map(([k, d]) => (d.type === 'color' ? `${k} (#rrggbb)` : d.type === 'pts' ? `${k} (points)` : `${k} ${d.lim[0]}..${d.lim[1]}`) + (d.d3 ? ' (3D charts)' : ''))])),
  },
  shapes: Object.keys(SHAPES),
  fonts: { builtIn: FONTS, note: 'Or the family of an added font (list_library fonts; upload_asset adds one).' },
};
