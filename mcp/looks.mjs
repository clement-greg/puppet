// How layers and scenes can look, from shared/catalog.mjs, the same definitions the editor (app.js) uses, so the MCP tools never drift from it:
// the keyframable properties and layer effects (XPROPS), blend modes (BLENDS), stage looks (SPROPS), shapes (SHAPES), built-in fonts (FONTS),
// the layer transitions' usual lengths (TRANS_DUR), the position limits (LIMITS), the eases and the stage events. Here they lose their labels and help.

import * as shared from '../shared/catalog.mjs';
import { TEXT_FX, TEXT_GROUPS } from '../shared/text-effects.mjs';
import { onCustomEffects } from '../shared/custom-effects.mjs';

const strip = (o) => Object.fromEntries(Object.entries(o).map(([k, { help, label, sub, step, ...d }]) => [k, d]));

/** { prop: { type: 'num' | 'color' | 'pts', field?, fx?, dflt, lim?, on?, optional?, d3?, dim? } } */
export const XPROPS = strip(shared.XPROPS);
/** { prop: { g, dflt, lim?, type? } } */
export const SPROPS = strip(shared.SPROPS);
export const KINDS_3D = shared.KINDS_3D;
export const PRIMS = shared.PRIMS.map(([k]) => k);
export const LIGHT_TYPES = shared.LIGHT_TYPES.map(([k]) => k);
export const FONTS_3D = shared.FONTS_3D.map(([k]) => k);
export const propOn = shared.propOn;
export const label3d = shared.label3d;
export const BLENDS = shared.BLENDS.map(([k]) => k).filter(Boolean);
export const SHAPES = Object.fromEntries(shared.SHAPES.map(([k, , aspect]) => [k, aspect]));
export const FONTS = shared.FONTS.map(([k]) => k);
export const TRANS_DUR = shared.TRANS_DUR;
export const LIMITS = shared.LIMITS;
export const EASES = Object.keys(shared.EASES);
/** { type: { label, dur, props: { setting: { dflt, lim?, type? } } } } (shared STAGE_EVENTS) */
export const STAGE_EVENTS = Object.fromEntries(Object.entries(shared.STAGE_EVENTS).map(([k, { label, dur, props }]) => [k, { label, dur, props: strip(props) }]));

/** Effect groups: { shadow: ['shadowColor', 'shadowAlpha', …], … } */
export const FX_GROUPS = Object.entries(XPROPS).reduce((o, [k, d]) => { if (d.fx) (o[d.fx] ||= []).push(k); return o; }, {});
/** Stage look groups: { film: [...], tv: [...], rays: [...] } */
export const LOOK_GROUPS = Object.entries(SPROPS).reduce((o, [k, d]) => { (o[d.g] ||= []).push(k); return o; }, {});
/** Custom effects (shared/custom-effects.mjs) come and go: keep the copies above in step with the shared tables they are made from. */
function syncCustom() {
  for (const [mine, theirs] of [[XPROPS, shared.XPROPS], [SPROPS, shared.SPROPS]]) {
    for (const k of Object.keys(mine)) if (mine[k].custom) delete mine[k];
    Object.assign(mine, strip(Object.fromEntries(Object.entries(theirs).filter(([, d]) => d.custom))));
  }
  for (const k of Object.keys(STAGE_EVENTS)) if (STAGE_EVENTS[k].custom) delete STAGE_EVENTS[k];
  for (const [k, { label, dur, props, custom }] of Object.entries(shared.STAGE_EVENTS)) if (custom) STAGE_EVENTS[k] = { label, dur, props: strip(props), custom };
  for (const [groups, key] of [[FX_GROUPS, 'fx'], [LOOK_GROUPS, 'g']]) {
    for (const g of Object.keys(groups)) if (g.startsWith('my-')) delete groups[g];
    for (const [k, d] of Object.entries(key === 'fx' ? XPROPS : SPROPS)) if (d.custom) (groups[d[key]] ||= []).push(k);
  }
}
onCustomEffects({ add: syncCustom, remove: syncCustom });
/** Does a look property belong to this kind of art? */
export const { onType } = shared;

/** For get_catalog: every effect with its settings (default and range), the looks, blends, shapes and fonts. */
export const looksCatalog = {
  effects: {
    note: 'update_layer / add_art effects: { group: true (its defaults) | false (off) | { setting: value } }. Any puppet or art layer. Settings can be keyframed (set_keyframes with the setting\'s name as prop).',
    groups: Object.fromEntries(Object.entries(FX_GROUPS).map(([g, keys]) => [g, Object.fromEntries(keys.map((k) => [k, XPROPS[k].type === 'color' ? XPROPS[k].dflt : { default: XPROPS[k].dflt, range: XPROPS[k].lim }]))])),
  },
  textEffects: {
    note: 'add_art / update_layer text_effects, on a text: [{ type, by, order, duration, delay, one_by_one, repeat, intermission, reverse, strength, color }], all but type optional. They move its letters, words or lines one after another. Below: what each does, its usual settings, and whether it takes a strength (%) or a color.',
    ...Object.fromEntries(TEXT_GROUPS.map(([g]) => [{ in: 'comeIn', loop: 'whileThere', out: 'goOut' }[g], Object.fromEntries(Object.entries(TEXT_FX).filter(([, d]) => d.group === g).map(([k, { help, d, amount, color }]) => [k, { help, by: d.by, duration: d.dur, repeat: d.repeat || 'forever', intermission: d.gap, ...(amount ? { strength: 100 } : {}), ...(color ? { color } : {}) }]))])),
  },
  blends: BLENDS,
  stageEvents: {
    note: 'update_scene events: [{ t (seconds), type, dur?, setting: value… }], replacing them all. Moments that happen to the whole stage at a time (a marker on the scene\'s timeline). Or [shake] / [lightning] / [flash] / [zoomPunch] / [iris] / [blackout] / [glitch] / [dizzy] / [heartbeat] / [impact] / [flashback] / [roll] / [spotlight] / [tilt] / [trippy] in a clip, on its word.',
    types: Object.fromEntries(Object.entries(STAGE_EVENTS).map(([k, d]) => [k, { dur: d.dur, settings: Object.fromEntries(Object.entries(d.props).map(([q, p]) => [q, p.type === 'color' ? p.dflt : p.type === 'text' ? { text: p.dflt } : { default: p.dflt, range: p.lim }])) }])),
  },
  stageLooks: {
    note: `update_scene looks: { ${Object.keys(LOOK_GROUPS).join(' | ')}: true | false | { setting: value } }. Over the whole stage, for the scene; not keyframed.`,
    groups: Object.fromEntries(Object.entries(LOOK_GROUPS).map(([g, keys]) => [g, Object.fromEntries(keys.map((k) => [k, SPROPS[k].type === 'color' ? SPROPS[k].dflt : { default: SPROPS[k].dflt, range: SPROPS[k].lim }]))])),
  },
  keyframes: {
    note: 'set_keyframes: props pos ({ x, y } per key), scale, scaleY (%), rot (degrees), opacity (0-100) on any layer; an effect setting on any layer; and on art the look props of its type below. Each key { t, value, ease }.',
    eases: EASES,
    props3d: 'A 3D layer (object3d, or a puppet / art with is3d): z (-2000..2000, % of the stage width, away from the camera), rotX, rotY (degrees); a 3D object also scaleZ (its depth, % of its scale, 100 in proportion). A light: z only; a camera: pos, rot and z, rotX, rotY.',
    artProps: Object.fromEntries(['text', 'shape', 'path', 'vector', 'chart', 'prim', 'text3d', 'model', 'camera', 'light'].map((t) => [t, Object.entries(XPROPS).filter(([, d]) => d.on && onType(d, t) && !(d.item > 0)).map(([k, d]) => (d.type === 'color' ? `${k} (#rrggbb)` : d.type === 'pts' ? `${k} (points)` : `${k} ${d.lim[0]}..${d.lim[1]}`) + (d.item === 0 ? ' (one shape\'s own: .0 is the first, .1 the second…)' : '') + (d.d3 ? ' (3D charts)' : '') + (d.gauge ? ' (gauges)' : '') + (d.grad ? ` (with a ${d.grad} gradient)` : ''))])),
  },
  shapes: Object.keys(SHAPES),
  fonts: { builtIn: FONTS, note: 'Or the family of an added font (list_library fonts; upload_asset adds one).' },
};
