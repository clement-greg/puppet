// What a clip's [actions] can be, and the other names a show uses (spots, transitions), with a checker for a clip's text.
// The puppet's own lists (gestures, poses, expressions, mouth frames) are read from puppet.js itself, so they never drift.
// The spots, transitions and stage events come from shared/catalog.mjs (the editor's own). The stage verbs are copied from app.js's ACTION: keep them in step.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { PROFILES, STAGE_SPOTS, TRANSITIONS, SCENE_TRANS, SCENE_DIRS, DIR_TRANSITIONS as DIRS, STAGE_EVENTS, EVENT_TAGS } from '../shared/catalog.mjs';
import { onCustomEffects, eventTag } from '../shared/custom-effects.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const P = (() => {
  const window = {};
  const ctx = vm.createContext({ window, performance, requestAnimationFrame: () => 0, setTimeout, clearTimeout, console });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'puppet.js'), 'utf8'), ctx, { filename: 'puppet.js' });
  return window.EdgarPuppet;
})();

export const SPOTS = [...STAGE_SPOTS];
const SPOT_ALIASES = ['top', 'bottom', 'middle', 'home', 'centre', 'mid', 'upperLeft', 'upperRight', 'lowerLeft', 'lowerRight', 'centerLeft', 'leftCenter', 'centerRight', 'rightCenter', 'topMiddle', 'bottomMiddle'];
const GESTURES = Object.keys(P.GESTURES), POSES = Object.keys(P.POSES), EXPRESSIONS = Object.keys(P.EXPRESSIONS);
const EYES = ['open', 'half', 'closed', 'blink', 'wink'];
const GAZE = ['lookLeft', 'lookRight', 'lookUp', 'lookDown', 'lookCenter'];
const MOUTHS = [...P.FRAMES.map((f) => 'mouth' + f[0].toUpperCase() + f.slice(1)), 'mouthAuto'];
const MOVES = ['move', 'walk', 'glide', 'poof', 'fade', 'teleport', 'beam', 'transport', 'jumpTo', 'instant']; // + a spot
const APPEAR = ['appear', 'reappear', 'beamIn']; // + a spot, or none (where it was)
const STAGE_OTHER = ['vanish', 'disappear', 'beamOut', 'grow', 'bigger', 'shrink', 'smaller', 'resetScene', 'reset'];
// + a number, 0.2..3 (× its strength), optional: each event's own name, then its other [action] names (punch, irisOut, lightsOut, woozy)
const EVENTS = [...Object.keys(STAGE_EVENTS), ...Object.keys(EVENT_TAGS).filter((k) => !Object.keys(STAGE_EVENTS).some((t) => t.toLowerCase() === k))];
const SIZE = ['scale', 'size']; // + a number, 0.2..3
const ART = ['show', 'hide']; // + an art name in the scene
const TURN = ['turn', 'profile']; // + a profile the puppet has
export const PROFILE_NAMES = Object.keys(PROFILES);

export const LAYER_TRANSITIONS = TRANSITIONS.map(([k]) => k);
export const SCENE_TRANSITIONS = SCENE_TRANS.map(([k]) => k);
export const SCENE_TRANSITION_DIRS = SCENE_DIRS.map(([k]) => k); // push, wipe, reveal, cover, whip
export const DIR_TRANSITIONS = [...DIRS];
const TAKES_ARG = new Set(['pause', 'after', 'as', ...TURN]);
export const TRIGGERS = ['click', 'auto', 'delay'];
export const CHART_TYPES = ['bar', 'stacked', 'line', 'pie', 'doughnut', 'gauge']; // (charts.js's CHART_TYPES)
export const FRAMES = P.FRAMES;

export const catalog = {
  syntax: 'A clip\'s text is words with [actions] in square brackets. [wave] [shrug] one after another; [wave + kick] at the same time; an action after some words fires on its word. Names are case-insensitive. An unknown [thing] is spoken aloud, so use only these names.',
  gestures: { names: GESTURES, note: 'Movements that play once (about 1-2.5 s each).' },
  poses: { names: [...POSES, 'release'], note: 'Held until [release] or another pose.' },
  walk: { names: ['walk'], arg: 'seconds (optional)', example: '[walk 4]', note: 'Walks on the spot (for that long): for a puppet whose position is keyframed, or while the backdrop moves. [walk left], with a spot, walks there.' },
  turn: { names: TURN, arg: 'a profile the puppet has (list_library: profiles)', example: '[turn left]', note: `Turns it to be seen from another side: ${PROFILE_NAMES.join(', ')}. left: it faces the left of the stage. It stays so until it turns again. Each profile has its own list of actions; one that isn't in it does nothing there.` },
  expressions: { names: EXPRESSIONS, note: 'The face (mouth, brows, eyes) until another expression. [neutral] resets.' },
  eyes: { names: [...EYES, ...GAZE], note: '[open] / [half] / [closed] hold; [blink] / [wink] are once; look* moves the gaze, [lookCenter] frees it.' },
  mouths: { names: MOUTHS, note: 'Hold one mouth frame instead of lip sync; [mouthAuto] goes back to lip sync.' },
  stage: {
    move: { names: MOVES, arg: 'a spot (required)', example: '[move left]', note: 'move/walk/glide walk there; poof/fade/teleport/beam/jumpTo arrive with that effect.' },
    appear: { names: APPEAR, arg: 'a spot (optional: where it was)', example: '[appear right]' },
    other: { names: STAGE_OTHER, example: '[vanish]', note: '[resetScene] sends everyone home.' },
    size: { names: SIZE, arg: 'a number 0.2-3 (× normal)', example: '[scale 1.5]' },
    events: { names: EVENTS, arg: 'a number 0.2-3 (× its strength, optional)', example: '[shake 2]', note: 'Happen to the whole stage on that word: [shake] a camera shake, [lightning] a bolt, a flash and thunder, [flash] a white flash, [zoomPunch] the camera punches in and back, [iris] a black circle closes in on a spot and opens again, [blackout] the lights go out and come back, [glitch] the picture breaks up like a bad signal, [dizzy] the stage sways and blurs, [heartbeat] it thumps with red at the edges, [impact] a few stark negative frames and a jolt, [flashback] it fades to soft sepia and back, [roll] the stage turns right round, [spotlight] dark but for a pool of light, [tilt] the camera leans to a Dutch angle and back, [trippy] the colours run round the rainbow. To place one at a time on the scene instead (with its own settings): update_scene events.' },
    spots: SPOTS,
  },
  art: { names: ART, arg: 'the name of a piece of art in the scene', example: '[show sign]' },
  timing: { names: ['pause'], arg: 'seconds (optional, default 0.5)', example: '[pause 2]' },
  layerTransitions: LAYER_TRANSITIONS,
  sceneTransitions: { types: SCENE_TRANSITIONS, dirs: SCENE_TRANSITION_DIRS, get note() { return `dir is for ${DIR_TRANSITIONS.join(', ')}. Custom ones (my-…) are the user's own: list_effects kind scene.`; } },
  triggers: { types: TRIGGERS, note: 'How the show moves on after a scene: click (wait for a click), auto (at once), delay (after `delay` seconds).' },
};

const lower = (list) => new Map(list.map((n) => [n.toLowerCase(), n]));
const KNOWN = {
  bare: lower([...GESTURES, ...POSES, 'release', ...EXPRESSIONS, ...EYES, ...GAZE, ...MOUTHS, ...STAGE_OTHER]),
  move: lower(MOVES), appear: lower(APPEAR), size: lower(SIZE), art: lower([...ART, 'bg', 'background']), events: lower(EVENTS),
};
// (custom effects: their transitions and the [actions] that fire their stage events come and go with the library)
onCustomEffects({
  add(def) {
    if (def.kind === 'transition' && !LAYER_TRANSITIONS.includes(def.id)) LAYER_TRANSITIONS.push(def.id);
    if (def.kind === 'event') KNOWN.events.set(eventTag(def.id), eventTag(def.id));
    if (def.kind === 'scene') {
      if (!SCENE_TRANSITIONS.includes(def.id)) SCENE_TRANSITIONS.push(def.id);
      if (def.dirs && !DIR_TRANSITIONS.includes(def.id)) DIR_TRANSITIONS.push(def.id);
    }
  },
  remove(id, def) {
    const i = LAYER_TRANSITIONS.indexOf(id);
    if (i >= 0) LAYER_TRANSITIONS.splice(i, 1);
    if (def.kind === 'event') KNOWN.events.delete(eventTag(id));
    if (def.kind === 'scene') {
      for (const list of [SCENE_TRANSITIONS, DIR_TRANSITIONS]) { const j = list.indexOf(id); if (j >= 0) list.splice(j, 1); }
    }
  },
});
/** A gesture or held pose every puppet's rig knows (or the walk): what "wave": true in a profile's actions can name. */
export const isBuiltInAction = (name) => { const n = String(name).toLowerCase(); return n === 'walk' || [...GESTURES, ...POSES].some((x) => x.toLowerCase() === n); };
/** Does this name already mean something in a clip (so a puppet can't have an action of its own called that)? */
export const actionTaken = (name) => { const n = String(name).toLowerCase(); return TAKES_ARG.has(n) || Object.values(KNOWN).some((m) => m.has(n)); };
const SPOT_SET = new Set([...SPOTS, ...SPOT_ALIASES].map((s) => s.replace(/[-_\s]/g, '').toLowerCase()));
const TAG_RE = /^\[([A-Za-z]+)(?:[ :]+([\w.-]+))?((?:\s*\+\s*[A-Za-z]+(?:[ :]+[\w.-]+)?)*)\s*\]$/; // the puppet's own (parseTags in puppet.js)

/** One action (name + arg) checked: a problem, or null. artNames: what [show …] may name (null: don't check). */
function checkAction(name, arg, artNames, own = [], profiles = null) {
  const n = name.toLowerCase();
  if (n === 'walk' && (!arg || parseFloat(arg) > 0)) return null; // (on the spot; with a spot, below)
  if (TURN.includes(n)) {
    if (!arg) return `[${name}] needs a profile, like [turn left]`;
    if (!PROFILES[arg.toLowerCase()]) return `[${name} ${arg}]: "${arg}" is not a profile (${PROFILE_NAMES.join(', ')})`;
    return profiles && !profiles.includes(arg.toLowerCase()) ? `[${name} ${arg}]: this puppet has no ${arg} profile (it has: ${profiles.join(', ')}). set_puppet_profile can add one, if the user wants it` : null;
  }
  if (own.some((a) => a.toLowerCase() === n)) return arg ? `[${name} ${arg}] takes nothing after the name` : null; // (a 3D puppet's own animation)
  if (n === 'pause') return arg && !(parseFloat(arg) >= 0) ? `[pause ${arg}]: the pause is a number of seconds` : null;
  if (n === 'after' || n === 'as') return `[${name}] is from the old scripts and does nothing in a clip: place the clip at a later time instead`;
  if (KNOWN.bare.has(n)) return arg ? `[${name} ${arg}] takes nothing after the name` : null;
  if (KNOWN.move.has(n)) return !arg ? `[${name}] needs a spot, like [${name} left] (spots: ${SPOTS.join(', ')})` : !SPOT_SET.has(arg.toLowerCase()) ? `[${name} ${arg}]: "${arg}" is not a spot (${SPOTS.join(', ')})` : null;
  if (KNOWN.appear.has(n)) return arg && !SPOT_SET.has(arg.toLowerCase()) ? `[${name} ${arg}]: "${arg}" is not a spot (${SPOTS.join(', ')})` : null;
  if (KNOWN.events.has(n)) { const v = parseFloat(arg); return arg && !(v >= 0.2 && v <= 3) ? `[${name} ${arg}]: the number after it is × its strength, from 0.2 to 3` : null; }
  if (KNOWN.size.has(n)) { const v = parseFloat(arg); return !(v >= 0.2 && v <= 3) ? `[${name} ${arg || ''}] needs a size from 0.2 to 3` : null; }
  if (KNOWN.art.has(n)) {
    if (!arg) return `[${name}] needs the name of a piece of art`;
    if (artNames && !artNames.some((a) => a.toLowerCase() === arg.toLowerCase())) return `[${name} ${arg}]: the scene has no art called "${arg}"${artNames.length ? ` (it has: ${artNames.join(', ')})` : ''}`;
    return null;
  }
  return `[${name}] is not an action. It would be spoken aloud as text. See get_catalog for the names.`;
}

/** Can a narrator (a voice with no body) do this action? Pauses, art, stage events and [resetScene]. */
const voiceCan = (name) => { const n = name.toLowerCase(); return ['pause', 'show', 'hide', 'resetscene', 'reset'].includes(n) || KNOWN.events.has(n); };
/** Problems with a clip's text: [{ tag, problem }]. voiceOnly: it is a narrator's. */
export function checkClipText(text, { artNames = null, own = [], voiceOnly = false, profiles = null } = {}) {
  const out = [];
  for (const m of String(text).matchAll(/\[[^\]]*\]?/g)) {
    const tag = m[0];
    if (!tag.endsWith(']')) { out.push({ tag, problem: 'This [ is never closed' }); continue; }
    const t = TAG_RE.exec(tag.replace(/\s+\]$/, ']'));
    if (!t) { out.push({ tag, problem: `${tag} is not an action (one name, maybe one word after it, or names joined with +). It would be spoken aloud.` }); continue; }
    const parts = t[3] ? tag.slice(1, -1).split('+').map((s) => s.trim().split(/[ :]+/)) : [[t[1], t[2]]];
    for (const [name, arg] of parts) { const p = checkAction(name, arg || '', artNames, own, profiles) || (voiceOnly && !voiceCan(name) ? `[${name}] needs a puppet on the stage, and a narrator is only a voice: its lines can have [pause], [show …] / [hide …] and stage events` : null); if (p) out.push({ tag, problem: p }); }
  }
  return out;
}

/** Does the text have any words (spoken), or only actions? */
export const hasWords = (text) => String(text).replace(/\[[^\]]*(?:\]|$)/g, ' ').split(/\s+/).some((w) => /[\p{L}\p{N}]/u.test(w));

/** About how long a clip takes (as the app estimates it: clipEstimate in app.js). */
export function clipEstimate(kind, text, own = []) {
  const pause = [...String(text).matchAll(/\[pause(?:[ :]+([\d.]+))?\s*\]/gi)].reduce((a, m) => a + Math.min(10, parseFloat(m[1]) || 0.5), 0);
  if (kind !== 'act') return Math.max(0.4, pause + String(text).replace(/\[[^\]]*(?:\]|$)/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length * 0.38);
  let n = pause;
  for (const m of String(text).matchAll(/\[([^\]]*)\]/g)) {
    const parts = m[1].split('+').map((x) => x.trim().split(/[ :]+/)[0]).filter(Boolean), secs = /^\s*walk[ :]+([\d.]+)\s*$/i.exec(m[1]);
    if (secs) { n += +secs[1]; continue; }
    if (!parts.length || parts[0].toLowerCase() === 'pause') continue;
    n += Math.max(...parts.map((p) => {
      const mine = own.find((x) => x.action.toLowerCase() === p.toLowerCase());
      if (mine) return mine.dur;
      const g = GESTURES.find((x) => x.toLowerCase() === p.toLowerCase());
      if (g) return (P.GESTURES[g].dur || 1000) / 1000;
      if (KNOWN.move.has(p.toLowerCase())) return ['jumpto', 'instant'].includes(p.toLowerCase()) ? 0.1 : 1.2;
      return 0.2;
    }));
  }
  return Math.max(0.4, n);
}
