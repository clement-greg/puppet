// The stage and its [actions]: the spots a puppet can stand on, and every action name a clip can use (for the checker, the palette and autocomplete).
// Moved out of app.js. It shares the editor's state through editor/state.mjs and uses app.js's own functions (imported from it).

import { EVENT_TAGS, PROFILES, STAGE_EVENTS, STAGE_SPOTS } from '../shared/catalog.mjs';
import { STAGE_MOVES } from './composition.mjs';
import { comp } from './state.mjs';
import { showArtFiles } from './project-assets.mjs';
import { castProfiles, modelActions, modelClips } from './model-actions.mjs';

// ---- stage geometry and the action catalog ------------------------------------------------------------------
export const SPOT_ARROWS = { topLeft: '↖', topCenter: '↑', topRight: '↗', left: '←', center: '●', right: '→', bottomLeft: '↙', bottomCenter: '↓', bottomRight: '↘' };

export const ACTION = (() => {
  const keys = (o) => Object.keys(o);
  const lower = (list) => new Set(list.map((x) => x.toLowerCase()));
  const gestures = keys(EdgarPuppet.GESTURES), poses = keys(EdgarPuppet.POSES), expressions = keys(EdgarPuppet.EXPRESSIONS);
  const eyes = ['open', 'half', 'closed', 'blink', 'wink'];
  const gaze = ['lookLeft', 'lookRight', 'lookUp', 'lookDown', 'lookCenter'];
  const mouths = [...EdgarPuppet.FRAMES.map((f) => 'mouth' + f[0].toUpperCase() + f.slice(1)), 'mouthAuto'];
  const stageVerbs = ['move', 'poof', 'fade', 'teleport', 'jumpTo', 'vanish', 'appear', 'beamOut', 'beamIn', 'scale', 'grow', 'shrink', 'resetScene', ...Object.keys(STAGE_EVENTS)];
  const stageOther = lower(['vanish', 'disappear', 'appear', 'reappear', 'beamOut', 'beamIn', 'scale', 'size', 'grow', 'bigger', 'shrink', 'smaller', 'resetScene', 'reset', ...Object.keys(EVENT_TAGS)]);
  const G = lower([...gestures, ...poses, 'release']), F = lower([...expressions, ...eyes, ...gaze, ...mouths]);
  const words = (x) => String(x).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  const castNames = () => (comp?.cast || []).map((c) => c.name);
  function kindOf(name) {
    const n = String(name).toLowerCase();
    if (n === 'as' || n === 'after') return 'cast';
    if (n === 'pause') return 'pause';
    if (n === 'show' || n === 'hide' || n === 'bg' || n === 'background') return 'art';
    if (n === 'turn' || n === 'profile') return 'gesture';
    if (STAGE_MOVES[n] || stageOther.has(n) || EVENT_TAGS[n]) return 'stage'; // (EVENT_TAGS: custom events come and go)
    if (G.has(n)) return 'gesture';
    if (F.has(n) || n.startsWith('mouth')) return 'face';
    if (modelActions().some((a) => a.action.toLowerCase() === n)) return 'gesture';
    return 'other';
  }
  function label(name, arg) {
    if (!name) return STAGE_SPOTS.includes(arg) ? `${SPOT_ARROWS[arg]} ${words(arg)}` : arg;
    const n = name.toLowerCase();
    if (n === 'after') return arg ? `after ${arg}` : 'after…';
    if (n === 'as') return arg ? `${arg}:` : 'speaker';
    if (n === 'pause') return arg ? `pause ${arg}s` : 'pause';
    if (n === 'show' || n === 'hide') return arg ? `${n}: ${arg}` : `${n} art`;
    if (n === 'scale' || n === 'size') return arg ? `size ×${arg}` : 'size';
    if (EVENT_TAGS[n]) return words(name) + (arg ? ` ×${arg}` : '');
    if (STAGE_SPOTS.includes(arg)) return `${words(name)} ${SPOT_ARROWS[arg]} ${words(arg)}`;
    return words(name) + (arg ? ' ' + arg : '');
  }
  function argFor(verb) {
    const n = String(verb).toLowerCase();
    if (n === 'as' || n === 'after') return { type: 'choice', options: castNames().map((c) => ({ value: c, label: c })) };
    if (n === 'pause') return { type: 'number', min: 0, max: 30, step: 0.5, placeholder: '0.5', label: 'seconds' };
    if (n === 'turn' || n === 'profile') return { type: 'choice', options: castProfiles().map((p) => ({ value: p, label: PROFILES[p].label })) };
    if (STAGE_MOVES[n]) return { type: 'choice', options: STAGE_SPOTS };
    if (['appear', 'reappear', 'beamin'].includes(n)) return { type: 'choice', options: STAGE_SPOTS, optional: true, optionalLabel: 'where it was' };
    if (n === 'scale' || n === 'size') return { type: 'number', min: 0.2, max: 3, step: 0.05, placeholder: '1', label: '× normal' };
    if (EVENT_TAGS[n]) return { type: 'number', min: 0.2, max: 3, step: 0.1, placeholder: '1', label: '× strength' };
    if (n === 'show' || n === 'hide') return { type: 'choice', options: artNames() };
    return null;
  }
  const verbGroups = () => [
    { label: 'Cast', verbs: ['after'] },
    ...(modelActions().length ? [{ label: 'The puppets\' own', verbs: modelActions().map((a) => a.action) }] : []),
    ...(castProfiles().length ? [{ label: 'Profile', verbs: ['turn'] }] : []),
    { label: 'Gestures', verbs: [...gestures, 'walk'] }, { label: 'Poses (held)', verbs: [...poses, 'release'] },
    { label: 'Expression', verbs: expressions }, { label: 'Eyes', verbs: [...eyes, ...gaze] }, { label: 'Mouth', verbs: mouths },
    { label: 'Stage', verbs: [...stageVerbs, ...Object.entries(EVENT_TAGS).filter(([, v]) => v.startsWith('my-')).map(([k]) => k)] }, { label: 'Art', verbs: ['show', 'hide'] }, { label: 'Timing', verbs: ['pause'] },
  ];
  const T = (list) => list.map((x) => `[${x}]`);
  /** Each puppet's own actions (a 3D model's, or written for its profiles), under its name. */
  const modelTitles = () => comp.cast.map((c) => ({ title: `${c.name}'s own`, items: T((modelClips.get(c.kind) || []).map((k) => k.action)) })).filter((g) => g.items.length);
  const paletteGroups = [
    { id: 'gesture', kind: 'gesture', label: 'Gestures', items: () => [...comp?.cast.length ? modelTitles() : [], ...(castProfiles().length ? [{ title: 'Turn (which side we see)', items: T(castProfiles().map((p) => `turn ${p}`)) }] : []), { title: 'Gestures', items: T([...gestures, 'walk']) }, { title: 'Poses (held until released)', items: T([...poses, 'release']) }] },
    { id: 'face', kind: 'face', label: 'Face', items: () => [{ title: 'Expression', items: T(expressions) }, { title: 'Eyes', items: T([...eyes, ...gaze]) }, { title: 'Mouth (held)', items: T(mouths) }] },
    { id: 'stage', kind: 'stage', label: 'Stage', spotPicker: true, items: ({ spot }) => [
      { title: 'Go to the chosen spot', items: [`[move ${spot}]`, `[poof ${spot}]`, `[fade ${spot}]`, `[teleport ${spot}]`, `[jumpTo ${spot}]`] },
      { title: 'Disappear and appear', items: ['[vanish]', `[appear ${spot}]`, '[beamOut]', `[beamIn ${spot}]`] },
      { title: 'Size', items: T(['scale 0.5', 'scale 0.75', 'scale 1', 'scale 1.5', 'grow', 'shrink']) },
      { title: 'Everyone', items: ['[resetScene]'] },
      { title: 'Stage events (the whole stage, on this word)', items: ['[shake]', '[shake 2]', '[lightning]', '[flash]', '[zoomPunch]', '[iris]', '[blackout]', '[glitch]', '[dizzy]', '[heartbeat]', '[impact]', '[flashback]', '[roll]', '[spotlight]', '[tilt]', '[trippy]'] },
    ] },
    { id: 'pause', kind: 'pause', label: 'Timing', items: () => [{ title: 'Silence', items: T(['pause', 'pause 1', 'pause 2', 'pause 3', 'pause 5']) }] },
  ];
  return { gestures, poses, expressions, eyes, gaze, mouths, kindOf, label, argFor, verbGroups, paletteGroups };
})();

/** The names in the art library, each once (what [show …] and [hide …] can name). */
export const artNames = () => [...new Set(showArtFiles().map((f) => f.name))];
