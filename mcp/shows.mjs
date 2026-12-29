// Shows (compositions) for the MCP tools: find, read, change and check them, through the server's /api/shows.
// The format is app.js's (see the comments there: newScene, clips, scene art, transitions). Every change loads the show, changes it and
// sends only the items it changed (scenes, cast members, tracks: shared/show-merge.mjs), which the server puts into the show as it is by then. So other
// sessions and the editor can work on other scenes meanwhile. If the same item was changed meanwhile, the change is done again on the new version.
// An open editor page takes in the change at once (showsChanged in editor/history.mjs).

import { isNest, leftOut, reaches, splitOut } from '../shared/nested.mjs';
import { actionsOf, ownActions, profilesOf } from '../shared/catalog.mjs';
import { EDGAR } from '../shared/edgar.mjs';
import { GAUGE_FIELDS } from '../gauge.js';
import { PROFILE_NAMES, isBuiltInAction, SPOTS, SCENE_TRANSITIONS, SCENE_TRANSITION_DIRS, DIR_TRANSITIONS, LAYER_TRANSITIONS, TRIGGERS, CHART_TYPES, checkClipText, hasWords, clipEstimate } from './catalog.mjs';
import { CUSTOM, registerCustomEffects, carriedEffects, embedEffects, usedEffectIds } from '../shared/custom-effects.mjs';
import { NARRATOR, isNarrator } from '../shared/catalog.mjs';
import { MAX_TEXT_FX, TEXT_BY, TEXT_FX, TEXT_LIM, TEXT_ORDER, cleanTextFx, newTextFx } from '../shared/text-effects.mjs';
import { diffShow, isEmpty } from '../shared/show-merge.mjs';
import { XPROPS, SPROPS, BLENDS, SHAPES, FONTS, TRANS_DUR, LIMITS, EASES, FX_GROUPS, LOOK_GROUPS, STAGE_EVENTS, onType, KINDS_3D, PRIMS, LIGHT_TYPES, FONTS_3D, propOn, label3d } from './looks.mjs';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
/** A cast member's name as the editor makes it (app.js slugName): spaces become -, only letters, digits, _ . - are kept, at most 24. */
export const slugName = (s) => String(s || '').trim().replace(/\s+/g, '-').replace(/[^\w.-]/g, '').slice(0, 24);
const STAGE_H = 9 / 16; // the stage's height, in widths of it
const DASHES = { solid: null, dash: [4, 2], long: [9, 3], dot: [0, 2], dashdot: [6, 2, 0, 2] };
const CAPS = ['round', 'butt', 'square'], JOINS = ['round', 'miter', 'bevel'], ENDS = ['arrow', 'tri', 'dot', 'bar'];
const isColour = (v) => /^#[0-9a-f]{3,8}$/i.test(v || '');

/** The show functions, working through api (see api.mjs). */
const LOOK_TIME_KEYS = ['from', 'until', 'fade_in', 'fade_out'];
/** A text effect's settings, as the tools name them → as they are saved (shared/text-effects.mjs). */
const TEXT_FX_KEYS = { by: 'by', order: 'order', duration: 'dur', delay: 'delay', one_by_one: 'spread', repeat: 'repeat', intermission: 'gap', reverse: 'back', strength: 'amount', color: 'color' };
export function createShows(api) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const r4 = (v) => Math.round(v * 1e4) / 1e4; // places and sizes that are fractions of the stage, as fine as their keyframes (0.01 would be 19 px on a 1920 px stage)
  const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : undefined);
  const fail = (msg) => { throw new Error(msg); };

  // ---- finding things --------------------------------------------------------------------------------------------------

  async function listShows() {
    const { data } = await api('/api/shows');
    return data;
  }

  /** A show by its path ("Folder/Name"), its id or its name: { path, comp, modified }. A name must leave no doubt: it fails if several shows have it, or if it
   *  is also the file name of the show that has it (then it was probably meant as a path, of a show that isn't there now: another one must not be changed instead). */
  async function findShow(ref) {
    const { shows } = await listShows();
    const k = String(ref || '').trim().replace(/\.json$/i, '').toLowerCase();
    const hit = shows.find((s) => s.path.toLowerCase() === k) || shows.find((s) => s.comp.id === ref);
    if (hit) return hit;
    const named = shows.filter((s) => String(s.comp.name).toLowerCase() === k);
    const fileName = (s) => s.path.split('/').pop().replace(/ \(\d+\)$/, '').toLowerCase(); // (without the " (2)" a taken name gets)
    if (named.length === 1 && fileName(named[0]) !== k) return named[0];
    if (named.length) fail(`There is no show at "${ref}" right now. ${named.length > 1 ? 'Others have that name' : 'Another has that name'}: ${named.map((s) => `"${s.path}"`).join(', ')}. If you mean ${named.length > 1 ? 'one of those' : 'that one'}, give its whole path. If "${ref}" was there a moment ago, look again with list_shows before changing anything.`);
    fail(`There is no show "${ref}". Shows: ${shows.map((s) => s.path).join(', ') || 'none'}`);
  }

  const pins = new WeakMap(); // a show being changed → { scene as asked for: its id }: done again on a newer version (changeShow), "scene 5" is still the scene that was fifth
  /** A scene by its id, its number (1 = the first) or its name. */
  function sceneOf(comp, ref) {
    if (ref == null || ref === '') fail('Which scene? Give its number (1 = the first), its name or its id.');
    const pinned = pins.get(comp), was = pinned?.get(String(ref));
    if (was) return comp.scenes.find((x) => x.id === was) || fail(`Scene "${ref}" was deleted by someone else just now. Nothing was changed.`);
    const s = comp.scenes.find((x) => x.id === ref)
      || (/^\d+$/.test(String(ref)) ? comp.scenes[+ref - 1] : null)
      || comp.scenes.find((x) => String(x.name).toLowerCase() === String(ref).toLowerCase());
    if (!s) fail(`The show has no scene "${ref}". Scenes: ${comp.scenes.map((x, i) => `${i + 1}. ${x.name}`).join('; ')}`);
    pinned?.set(String(ref), s.id);
    return s;
  }

  /** A cast member by name or id. */
  function castOf(comp, ref) {
    const c = comp.cast.find((x) => x.id === ref) || comp.cast.find((x) => x.name.toLowerCase() === String(ref).toLowerCase());
    if (!c) fail(`The show's cast has no "${ref}". Cast: ${comp.cast.map((x) => x.name).join(', ') || 'nobody'}. Add one with add_cast_member.`);
    return c;
  }

  // ---- saving ----------------------------------------------------------------------------------------------------------

  /** Save a new show, whole. */
  async function save(path, comp) {
    const q = new URLSearchParams({ path });
    const { status, data } = await api(`/api/shows?${q}`, { method: 'PUT', body: comp });
    if (status === 409) fail(`Another show is already saved as "${path}".`);
    return data;
  }

  /** Make the custom effects known (shared/custom-effects.mjs): the library's, and any comp carries that the library no longer has. */
  async function syncEffects(comp = null) {
    const { data } = await api('/api/effects');
    return registerCustomEffects(data?.effects || [], carriedEffects(comp));
  }
  /** A setting of group g by its own name, or (a custom effect's) by its param's name: 'amount' → 'my-x:amount'. */
  const settingOf = (keys, g, k) => (keys.includes(k) ? k : keys.includes(`${g}:${k}`) ? `${g}:${k}` : null);

  /** The puppets' own actions (a 3D model's animations, or those written in a manifest's profiles), by puppet id: { bob3d: [{ action, dur }] }, and their manifests. Read again before each change and check. */
  let modelActs = new Map(), manifests = new Map();
  const loadActs = async () => {
    const all = await installedPuppets();
    manifests = new Map(all.map((p) => [p.id, p]));
    modelActs = new Map(all.map((p) => [p.id, [...(p.model?.clips || []), ...ownActions(p, isBuiltInAction)]]));
  };
  /** Which way a puppet faces: a profile it has, or null for its usual one. */
  function profileFor(c, name) {
    if (name === null || name === '' || name === undefined) return null;
    const has = profilesOf(manifests.get(c.kind || 'edgar')), n = String(name).toLowerCase();
    if (!PROFILE_NAMES.includes(n)) fail(`profile must be one of ${PROFILE_NAMES.join(', ')}`);
    if (!has.includes(n)) fail(`${c.name} has no ${n} profile. It has: ${has.join(', ')}. (If the user wants it, set_puppet_profile adds one to the puppet.)`);
    return n;
  }
  /** Gestures and poses a puppet is asked for while it is turned to a profile that doesn't have them (it just doesn't do them): warnings. */
  function profileWarnings(s, l, c) {
    const man = manifests.get(c.kind || 'edgar');
    if (!man?.profiles) return [];
    const out = [];
    let now = l.profile || c.home?.profile || 'front';
    for (const k of l.clips || []) {
      for (const m of String(k.text).matchAll(/\[([^\]]+)\]/g)) {
        for (const part of m[1].split('+')) {
          const [name, arg] = part.trim().split(/[ :]+/), n = (name || '').toLowerCase();
          if ((n === 'turn' || n === 'profile') && arg) { now = arg.toLowerCase(); continue; }
          if (!isBuiltInAction(n) && !ownActions(man, isBuiltInAction).some((a) => a.action.toLowerCase() === n)) continue;
          const acts = actionsOf(man, now), has = Object.keys(acts).filter((x) => acts[x]);
          const custom = !isBuiltInAction(n);
          if (has.some((x) => x.toLowerCase() === n) || (acts.all && !custom)) continue;
          out.push(`${c.name} at ${k.t}s (${k.id}): [${part.trim()}] is not an action of its ${now} profile, so ${n === 'walk' ? 'it slides, or stands still' : 'nothing happens'}. That profile has: ${has.filter((x) => x !== 'all').join(', ') || (acts.all ? 'the built-in actions' : 'none')}.`);
        }
      }
    }
    return out;
  }
  const actsOf = (c) => modelActs.get(c?.kind) || [];

  /** Load a show, let change(comp) edit it (its return value is passed back), save what it changed. If someone else changed the same scene (or cast member,
   *  or track) meanwhile, it is done again on that version, so neither change is lost. to: a new path for the show. */
  async function changeShow(ref, change, { to = null } = {}) {
    let id = null;
    const pinned = new Map();
    for (let attempt = 0; attempt < 8; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, Math.random() * 150 * attempt)); // (two doing this in step would go on meeting)
      const { path, comp } = await findShow(id || ref); // (after the first time, the very same show)
      id = comp.id;
      await Promise.all([syncEffects(comp), loadActs()]);
      pins.set(comp, pinned);
      const before = structuredClone(comp);
      const out = await change(comp);
      embedEffects(comp); // (the show carries a copy of each custom effect it uses)
      const patch = diffShow(before, JSON.parse(JSON.stringify(comp)));
      if (isEmpty(patch) && !to) return { path, ...out };
      const { status, data } = await api('/api/shows', { method: 'PATCH', body: { id, patch, ...(to ? { path: to } : {}) } });
      if (status === 409 && data?.exists) fail(`Another show is already saved as "${to}".`);
      if (status !== 409) return { path: data.path, ...out };
    }
    fail('What this changes (the same scene, cast member or track) keeps being changed by someone else at the same time. Nothing was saved. Look at it again with get_show, then try again.');
  }

  async function createShow({ path, cast = [] }) {
    const rel = String(path || '').trim().replace(/\.json$/i, '');
    if (!rel) fail('Give the show a path, like "My show" or "Folder/My show".');
    const { shows } = await listShows();
    if (shows.some((s) => s.path.toLowerCase() === rel.toLowerCase())) fail(`There is already a show at "${rel}". Pick another name, or change that one.`);
    const comp = { id: uid(), name: rel.split('/').pop(), cast: [], scenes: [], tracks: [], created: Date.now() };
    const puppets = await installedPuppets();
    const warnings = [];
    for (const c of cast) warnings.push(...addCast(comp, c, puppets));
    const first = { id: uid(), name: 'Scene 1', lanes: comp.cast.map((c) => ({ id: uid(), who: c.id, clips: [] })), trigger: { type: 'click', delay: 2 }, tl: 1 };
    comp.scenes.push(first);
    const saved = await save(rel, comp);
    return { path: saved.path, id: comp.id, cast: comp.cast.map((c) => c.name), scenes: ['Scene 1'], warnings };
  }

  // ---- the cast ----------------------------------------------------------------------------------------------------------

  async function installedPuppets() {
    const { data } = await api('/api/puppets');
    return [{ ...EDGAR, about: 'letter puppet (built in)' },
      { id: NARRATOR, name: 'Narrator', about: 'a voice only (built in)', description: 'Speaks its lines with nothing on the stage. Its clips are lines only: no gestures, place or look.', voiceOnly: true, defaults: { hue: 200 } }, ...data];
  }

  const HUES = [0, 200, 110, 285, 45, 330, 160];
  /** Add a cast member: { puppet (an installed puppet's id), name, spot, scale, hue, voice }. Returns warnings. */
  function addCast(comp, { puppet = 'edgar', name, spot, scale, hue, voice, profile } = {}, puppets) {
    const kind = puppets.find((p) => p.id === puppet || p.name.toLowerCase() === String(puppet).toLowerCase());
    if (!kind) fail(`There is no puppet "${puppet}". Installed: ${puppets.map((p) => p.id).join(', ')}`);
    const warnings = [];
    const asked = String(name || kind.name).trim(), nm = slugName(asked);
    if (!nm) fail(`"${asked}" is not a name a puppet can have (letters, digits, _ . -).`);
    if (nm !== asked) warnings.push(`Named ${nm}: cast names have no spaces or other signs, so [after ${nm}] can name them.`);
    if (comp.cast.some((c) => c.name.toLowerCase() === nm.toLowerCase())) fail(`The cast already has a ${nm}. Give this one another name.`);
    const used = new Set(comp.cast.map((c) => c.home?.spot));
    if (isNarrator({ kind: kind.id })) { if (spot !== undefined || scale !== undefined) warnings.push(`${nm} is only a voice: spot and scale do nothing.`); spot = 'center'; }
    const where = spot && SPOTS.includes(spot) ? spot : ['right', 'left', 'bottomRight', 'bottomLeft', 'topRight', 'topLeft'].find((s) => !used.has(s)) || 'center';
    if (spot && !SPOTS.includes(spot)) warnings.push(`"${spot}" is not a spot; ${nm} stands ${where}.`);
    const same = comp.cast.filter((c) => (c.kind || 'edgar') === kind.id);
    const h = Number.isFinite(+hue) ? +hue : same.length ? HUES.find((x) => !same.some((c) => (c.hue || 0) === x)) ?? 0 : kind.defaults?.hue || 0;
    const v = { engine: 'elevenlabs', elevenVoice: voice || kind.defaults?.voice?.elevenVoice || comp.cast[0]?.voice?.elevenVoice || '', model: kind.defaults?.voice?.model || '', rate: 1 };
    const c = { id: uid(), name: nm, kind: kind.id, hue: h, voice: v, home: { spot: where, scale: num(scale, 0.2, 3) ?? (kind.defaults?.scale > 0 ? kind.defaults.scale : 1), hidden: false } };
    if (profile) { manifests.set(kind.id, kind); const p = profileFor(c, profile); if (p !== 'front') c.home.profile = p; }
    comp.cast.push(c);
    return warnings;
  }

  // ---- scenes ------------------------------------------------------------------------------------------------------------

  function setTrigger(s, trigger) {
    if (!trigger) return;
    const type = typeof trigger === 'string' ? trigger : trigger.type;
    if (!TRIGGERS.includes(type)) fail(`trigger must be one of ${TRIGGERS.join(', ')}`);
    s.trigger = { type, delay: num(trigger.delay, 0, 600) ?? s.trigger?.delay ?? 2 };
  }
  function setTransition(s, tr) {
    if (tr === undefined) return;
    const type = typeof tr === 'string' ? tr : tr?.type;
    if (!type || type === 'none') { delete s.transition; return; }
    if (!SCENE_TRANSITIONS.includes(type)) fail(`transition must be one of ${SCENE_TRANSITIONS.join(', ')}`);
    const out = { type, dur: num(tr.dur, 0.1, 10) ?? CUSTOM.get(type)?.def.dur ?? 0.8 };
    if (DIR_TRANSITIONS.includes(type)) out.dir = SCENE_TRANSITION_DIRS.includes(tr.dir) ? tr.dir : 'right';
    s.transition = out;
  }
  function setRepeat(s, r) {
    if (r === undefined) return;
    if (r === null || r === 'once' || r === 1 || r === 0) { s.repeat = undefined; Reflect.deleteProperty(s, 'repeat'); return; }
    if (r === 'forever' || r === 'loop' || r === -1) { s.repeat = 'forever'; return; }
    const n = num(r, 2, 999);
    if (n === undefined) fail('repeat is a number of plays (2-999), "forever", or "once"');
    s.repeat = Math.round(n);
  }
  function setDuration(s, d) {
    if (d === undefined) return;
    if (d === null || d === 'auto' || d === 0) delete s.duration;
    else { const v = num(d, 0.5, 3600); if (v === undefined) fail('duration is seconds, or "auto"'); s.duration = r2(v); }
  }

  /** hidden: the show skips the scene when it is presented. */
  function setHidden(s, h) {
    if (h === undefined) return;
    if (h) s.hidden = true; else delete s.hidden;
  }

  function addScene(comp, { name, at, duration, trigger, repeat, transition, hidden, puppets = [] }) {
    const s = { id: uid(), name: String(name || `Scene ${comp.scenes.length + 1}`).slice(0, 80), lanes: [], trigger: { type: 'click', delay: 2 }, tl: 1 };
    setTrigger(s, trigger); setRepeat(s, repeat); setTransition(s, transition); setDuration(s, duration); setHidden(s, hidden);
    for (const p of puppets) s.lanes.push({ id: uid(), who: castOf(comp, p).id, clips: [] });
    const i = at ? Math.max(0, Math.min(comp.scenes.length, +at - 1)) : comp.scenes.length;
    comp.scenes.splice(i, 0, s);
    return { scene: i + 1, id: s.id, name: s.name, ...(s.hidden ? { hidden: true } : {}) };
  }

  function updateScene(comp, ref, { name, duration, trigger, repeat, transition, transition_to_all, looks, events, click_stops, hidden, move_to }) {
    const s = sceneOf(comp, ref);
    if (name) s.name = String(name).slice(0, 80);
    setTrigger(s, trigger); setRepeat(s, repeat); setTransition(s, transition); setDuration(s, duration); setHidden(s, hidden);
    setLooks(s, looks); setEvents(s, events); setStops(s, click_stops);
    if (transition_to_all) for (const x of comp.scenes) { if (s.transition) x.transition = { ...s.transition }; else delete x.transition; }
    if (move_to) { comp.scenes.splice(comp.scenes.indexOf(s), 1); comp.scenes.splice(Math.max(0, Math.min(comp.scenes.length, +move_to - 1)), 0, s); }
    return { scene: comp.scenes.indexOf(s) + 1, id: s.id, name: s.name, ...(s.hidden ? { hidden: true } : {}), ...(s.repeat ? { repeat: s.repeat } : {}), ...(s.stageFx ? { looks: s.stageFx } : {}), ...(s.lookTimes ? { lookTimes: s.lookTimes } : {}), ...(s.lookAnim ? { lookKeyframes: s.lookAnim } : {}), ...(s.events ? { events: s.events.map(({ id, ...e }) => e) } : {}), ...(s.stops ? { clickStops: s.stops.map((x) => (x.key ? { t: x.t, key: x.key } : x.t)) } : {}), ...(transition_to_all ? { transitionToAll: comp.scenes.length } : {}) };
  }

  function deleteScene(comp, ref) {
    const s = sceneOf(comp, ref);
    if (comp.scenes.length === 1) fail('A show needs at least one scene.');
    if (s.lanes?.some((l) => l.locked) || s.art?.some((a) => a.locked)) fail(`"${s.name}" has locked layers; unlock them in the editor first.`);
    comp.scenes.splice(comp.scenes.indexOf(s), 1);
    for (const t of comp.tracks || []) { if (t.from === s.id) t.from = comp.scenes[0].id; if (t.to === s.id) t.to = comp.scenes[comp.scenes.length - 1].id; }
    return { deleted: s.name };
  }

  // ---- puppets in a scene (lanes) and their clips --------------------------------------------------------------------------

  function laneOf(s, c, create = false) {
    let l = s.lanes.find((x) => x.who === c.id);
    if (!l && create) { l = { id: uid(), who: c.id, clips: [] }; s.lanes.push(l); }
    if (!l) fail(`${c.name} is not in the scene "${s.name}". Put them in it with place_puppet (or add_clips puts them in for you).`);
    if (l.locked) fail(`${c.name} is locked in "${s.name}"; unlock the layer in the editor first.`);
    l.clips ||= [];
    return l;
  }

  /** Refuse settings a narrator has no use for: it is a voice, with nothing on the stage. */
  function voiceCheck(c, a, keys) {
    const bad = isNarrator(c) ? Object.keys(a).filter((k) => a[k] !== undefined && a[k] !== null && !keys.includes(k)) : [];
    if (bad.length) fail(`${c.name} is a narrator, only a voice, so it has no ${bad.join(', ')}. It takes ${keys.join(', ')}.`);
  }

  /** Put a puppet in a scene, or change when and where it is: in / out (seconds), spot or x / y (fractions of the stage), scale. */
  function placePuppet(comp, sceneRef, { puppet, in: tin, out: tout, spot, x, y, scale, profile, enter, exit }) {
    const s = sceneOf(comp, sceneRef), c = castOf(comp, puppet);
    voiceCheck(c, { spot, x, y, scale, profile, enter, exit }, ['in', 'out']);
    const l = laneOf(s, c, true);
    if (tin !== undefined) { if (tin === null || +tin === 0) delete l.in; else l.in = r2(num(tin, -3600, 3600)); } // (below 0: it came on before the scene starts, which cuts that part off)
    if (tout !== undefined) { if (tout === null) delete l.out; else l.out = r2(num(tout, 0, 3600)); }
    if (spot !== undefined) { if (spot && !SPOTS.includes(spot)) fail(`spot must be one of ${SPOTS.join(', ')}`); delete l.x; delete l.y; if (spot) l.spot = spot; else delete l.spot; }
    if (x !== undefined || y !== undefined) { delete l.spot; l.x = r4(num(x ?? l.x ?? 0.5, ...LIMITS.x)); l.y = r4(num(y ?? l.y ?? 0.6, ...LIMITS.y)); }
    if (scale !== undefined) { if (scale === null) delete l.scale; else l.scale = r4(num(scale, 0.2, 3)); }
    if (profile !== undefined) { const p = profileFor(c, profile); if (p) l.profile = p; else delete l.profile; }
    for (const [k, v] of [['in', enter], ['out', exit]]) {
      if (v === undefined) continue;
      l.trans ||= {};
      if (!v || v === 'none') delete l.trans[k];
      else { const type = typeof v === 'string' ? v : v.type; if (!LAYER_TRANSITIONS.includes(type)) fail(`enter / exit must be one of ${LAYER_TRANSITIONS.join(', ')}`); l.trans[k] = { type, dur: num(v.dur, 0.1, 10) ?? 0.8 }; }
      if (!Object.keys(l.trans).length) delete l.trans;
    }
    if (l.in != null && l.out != null && l.out <= l.in) fail('out must be after in.');
    return { scene: s.name, puppet: c.name, in: l.in ?? 0, out: l.out ?? 'end of scene', ...(isNarrator(c) ? { place: 'none: a voice only' } : { place: l.spot || (l.x != null ? { x: l.x, y: l.y } : `home (${c.home?.spot})`), scale: l.scale ?? 'home', profile: l.profile || c.home?.profile || 'front' }) };
  }

  function removePuppet(comp, sceneRef, puppet) {
    const s = sceneOf(comp, sceneRef), c = castOf(comp, puppet), l = laneOf(s, c);
    s.lanes.splice(s.lanes.indexOf(l), 1);
    s.layers = (s.layers || []).filter((k) => k !== 'p:' + c.id);
    return { scene: s.name, removed: c.name, clipsRemoved: l.clips.length };
  }

  const artNamesOf = (s) => (s.art || []).map((a) => a.name || (KINDS_3D.includes(a.type) && a.type !== 'model' ? label3d(a) : a.type === 'text' ? String(a.text || '').split('\n')[0] : a.file?.replace(/\.\w+$/, ''))).filter(Boolean);

  /** Check one clip's text for the scene: problems as strings. */
  function clipProblems(s, text, c) { return checkClipText(text, { artNames: artNamesOf(s), own: actsOf(c).map((a) => a.action), voiceOnly: isNarrator(c), profiles: profilesOf(manifests.get(c.kind || 'edgar')) }).map((p) => p.problem); }

  /** Add clips: [{ puppet, t, text, kind?, voice? }]. A puppet not in the scene is put in it. Refuses the lot if any clip's [actions] are wrong. */
  function addClips(comp, sceneRef, clips) {
    const s = sceneOf(comp, sceneRef);
    if (!Array.isArray(clips) || !clips.length) fail('Give at least one clip.');
    const problems = [];
    clips.forEach((k, i) => {
      if (!Number.isFinite(+k.t) || +k.t < 0) problems.push(`clip ${i + 1}: t is the start time in seconds (0 or more)`);
      if (!String(k.text || '').trim()) problems.push(`clip ${i + 1}: it has no text`);
      if (isNarrator(castOf(comp, k.puppet)) && (k.kind === 'act' || !hasWords(k.text || ''))) problems.push(`clip ${i + 1} (${k.puppet}): a narrator only speaks: give it a line with words`);
      for (const p of clipProblems(s, k.text || '', castOf(comp, k.puppet))) problems.push(`clip ${i + 1} (${k.puppet}): ${p}`);
      castOf(comp, k.puppet);
    });
    if (problems.length) fail('No clips were added. Fix these and send them all again:\n- ' + problems.join('\n- '));
    const added = [];
    for (const k of clips) {
      const c = castOf(comp, k.puppet), l = laneOf(s, c, true);
      const kind = k.kind === 'act' || k.kind === 'say' ? k.kind : hasWords(k.text) ? 'say' : 'act';
      const clip = { id: uid(), kind, t: Math.round(+k.t * 1000) / 1000, text: String(k.text).trim() };
      if (k.voice) clip.voice = String(k.voice);
      l.clips.push(clip);
      l.clips.sort((a, b) => a.t - b.t);
      added.push({ id: clip.id, puppet: c.name, t: clip.t, kind, about: r2(clipEstimate(kind, clip.text, actsOf(c))) });
    }
    const cast = new Set(added.map((x) => x.puppet));
    return { scene: s.name, added, warnings: [...timingWarnings(comp, s), ...s.lanes.flatMap((l) => { const c = comp.cast.find((x) => x.id === l.who); return c && cast.has(c.name) ? profileWarnings(s, l, c) : []; })] };
  }

  /** Change clips by id: [{ id, t?, text?, kind?, voice? }]; or delete them: [{ id, delete: true }]. */
  function editClips(comp, sceneRef, edits) {
    const s = sceneOf(comp, sceneRef);
    const find = (id) => { for (const l of s.lanes) { const c = (l.clips || []).find((x) => x.id === id); if (c) return [l, c]; } fail(`Scene "${s.name}" has no clip ${id}. get_show lists the clip ids.`); };
    const problems = [];
    for (const e of edits) { const [l] = find(e.id); if (!e.delete && isNarrator(comp.cast.find((x) => x.id === l.who)) && (e.kind === 'act' || (e.text !== undefined && !hasWords(e.text)))) problems.push(`${e.id}: a narrator only speaks: give it a line with words`); if (e.text !== undefined) for (const p of clipProblems(s, e.text, comp.cast.find((x) => x.id === l.who))) problems.push(`${e.id}: ${p}`); }
    if (problems.length) fail('Nothing was changed. Fix these and send them all again:\n- ' + problems.join('\n- '));
    const done = [];
    for (const e of edits) {
      const [l, c] = find(e.id);
      if (l.locked) fail('That puppet is locked in this scene; unlock it in the editor first.');
      if (e.delete) { l.clips.splice(l.clips.indexOf(c), 1); done.push({ id: e.id, deleted: true }); continue; }
      if (e.t !== undefined) c.t = Math.max(0, Math.round(+e.t * 1000) / 1000);
      if (e.text !== undefined) c.text = String(e.text).trim();
      if (e.kind === 'say' || e.kind === 'act') c.kind = e.kind;
      if (e.voice !== undefined) { if (e.voice) c.voice = String(e.voice); else delete c.voice; }
      delete c.len; delete c.lenH; // (measured for the old text)
      l.clips.sort((a, b) => a.t - b.t);
      done.push({ id: c.id, t: c.t, kind: c.kind });
    }
    return { scene: s.name, changed: done, warnings: timingWarnings(comp, s) };
  }

  // ---- art -----------------------------------------------------------------------------------------------------------------

  /** A gauge from the same settings: { type: 'gauge', title, min, max, value, unit, step, zones, digital, decimals, digitalColor, face, needleColor, ink, swing, bounce, build… }. */
  function makeGauge(c) {
    const colour = (v, what) => { if (v == null) return undefined; if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) fail(`${what} must be a #rrggbb colour.`); return v; };
    const number = (v, what, d) => { if (v == null) return d; if (v === '' || !Number.isFinite(+v)) fail(`${what} must be a number.`); return +v; };
    const min = number(c.min, 'chart.min', 0), max = number(c.max, 'chart.max', 100);
    if (!(max > min)) fail(`A gauge's max must be more than its min (they are ${max} and ${min}).`);
    if (c.zones != null && !Array.isArray(c.zones)) fail('chart.zones is a list: [{ from, to, color, label }].');
    const zones = (c.zones || []).slice(0, 20).map((z, i) => {
      const from = number(z?.from, `Region ${i + 1}: from`), to = number(z?.to, `Region ${i + 1}: to`);
      if (!(to > from)) fail(`Region ${i + 1} needs from and to, with to more than from.`);
      return { from, to, color: colour(z.color, `Region ${i + 1}: color`) ?? '#888888', ...(z.label ? { label: String(z.label).slice(0, 40) } : {}) };
    });
    const p = {
      id: uid(), type: 'chart', chart: 'gauge', title: String(c.title ?? ''), min, max, value: number(c.value, 'chart.value', min), zones,
      ...(c.unit ? { unit: String(c.unit).slice(0, 20) } : {}), ...(c.digital ? { digital: true } : {}), aspect: num(c.aspect, 0.25, 2) ?? 1, build: num(c.build, 0, 30) ?? 2.2,
      labels: Array.isArray(c.labels) ? c.labels : [], series: Array.isArray(c.series) ? c.series : [], x: 0.5, y: 0.45, w: 0.32, rot: 0, flip: false,
    };
    if (number(c.step, 'chart.step', 0) > 0) p.step = +c.step;
    if (c.decimals != null) p.decimals = Math.round(num(c.decimals, 0, 3) ?? 0);
    if (c.swing != null) p.swing = num(c.swing, 0, 100) ?? 50;
    if (c.bounce != null) p.bounce = num(c.bounce, 0, 100) ?? 30;
    for (const k of ['ink', 'face', 'needleColor', 'digitalColor', 'border', 'bg']) if (c[k]) p[k] = colour(c[k], `chart.${k}`);
    for (const [k, hi] of [['bgAlpha', 100], ['borderW', 20]]) if (c[k] != null) p[k] = num(c[k], 0, hi);
    return p;
  }
  /** A chart (the format charts.js draws) from add_art's chart settings: { type, d3, depth, title, labels, series, colors, values,
   *  legend, axis, grid, ink, bg, bgAlpha, round, border, borderW, aspect, build, callout: { point, series, amount, pull, size, dim } | null }. */
  function makeChart(c) {
    const kind = c.type ?? c.chart ?? 'bar';
    if (!CHART_TYPES.includes(kind)) fail(`chart.type must be one of ${CHART_TYPES.join(', ')}`);
    if (kind === 'gauge') return makeGauge(c);
    const labels = Array.isArray(c.labels) ? c.labels.map((l) => String(l ?? '')) : [];
    if (!labels.length) fail('A chart needs labels: one per bar, point or slice (["Jan", "Feb", …]).');
    const series = (Array.isArray(c.series) ? c.series : []).filter((s) => s && Array.isArray(s.values));
    if (!series.length) fail('A chart needs series: [{ name, values: [one number per label] }].');
    if (labels.length > 40 || series.length > 40) fail('A chart takes at most 40 labels and 40 series.'); // (the editor keeps no more)
    const colour = (v, what) => { if (v == null) return undefined; if (!/^#[0-9a-f]{3,8}$/i.test(v)) fail(`${what} must be a #rrggbb colour.`); return v; };
    const round = kind === 'pie' || kind === 'doughnut';
    const p = {
      id: uid(), type: 'chart', chart: kind, ...(c.d3 ? { d3: true } : {}), title: String(c.title ?? ''), labels,
      series: series.map((s, i) => ({ name: String(s.name ?? `Series ${i + 1}`), values: labels.map((_, j) => (Number.isFinite(+s.values[j]) ? +s.values[j] : 0)), ...(s.color ? { color: colour(s.color, 'A series colour') } : {}) })),
      values: c.values ?? true, aspect: num(c.aspect, 0.25, 2) ?? (round ? 0.7 : 0.62), build: num(c.build, 0, 30) ?? 1.5,
      x: 0.5, y: 0.45, w: 0.45, rot: 0, flip: false,
    };
    if (c.bg !== null) p.bg = colour(c.bg, 'chart.bg') ?? '#ffffff';
    if (Array.isArray(c.colors)) p.colors = c.colors.map((v) => colour(v, 'A slice colour'));
    for (const k of ['legend', 'axis', 'grid']) if (c[k] === false) p[k] = false;
    if (c.d3 && c.depth != null) p.depth = num(c.depth, 0, 400);
    for (const [k, lo, hi] of [['bgAlpha', 0, 100], ['round', 0, 100], ['borderW', 0, 20]]) if (c[k] != null) p[k] = num(c[k], lo, hi);
    if (c.ink) p.ink = colour(c.ink, 'chart.ink');
    if (c.border) p.border = colour(c.border, 'chart.border');
    if (c.callout) {
      const o = c.callout, find = (v, names, what) => { // (its name, or its number from 1)
        const i = Number.isInteger(v) ? v - 1 : names.findIndex((x) => x.trim().toLowerCase() === String(v).trim().toLowerCase());
        if (!(i >= 0 && i < names.length)) fail(`chart.callout.${what}: there is no "${v}". It is one of ${names.join(', ')} (or its number, 1 = the first).`);
        return i + 1;
      };
      if (o.point == null) fail('chart.callout needs a point: the label to call out ("Apples"), or its number (1 = the first).');
      p.callPoint = find(o.point, labels, 'point');
      if (o.series != null) p.callSeries = find(o.series, p.series.map((s) => s.name), 'series');
      for (const [k, field] of [['amount', 'callAmount'], ['pull', 'callPull'], ['size', 'callSize'], ['dim', 'callDim']]) if (o[k] != null) { const v = num(o[k], 0, 100); if (v === undefined) fail(`chart.callout.${k} is a number, 0 to 100.`); p[field] = v; }
    }
    return p;
  }

  /** A text's font as the editor keeps it: a built-in key, or 'f:<family>' for an added font. */
  async function fontKey(font) {
    if (font == null || font === '') return undefined;
    const f = String(font);
    if (FONTS.includes(f)) return f;
    const fam = f.replace(/^f:/, '');
    const { data: list } = await api('/api/fonts');
    const hit = list.find((x) => x.family === fam) || list.find((x) => x.family.toLowerCase() === fam.toLowerCase());
    if (!hit) fail(`There is no font "${f}". Built in: ${FONTS.join(', ')}; added: ${list.map((x) => x.family).join(', ') || 'none'} (upload_asset kind "font" adds one).`);
    return 'f:' + hit.family;
  }

  /** A drawn line's points, given on the stage ([{ x, y, in?: { x, y }, out?: { x, y }, smooth? }] in fractions of the stage), as the
   *  editor keeps them (app.js normPath): a box fitted to the line (x, y its middle, w its width, aspect), the points in widths of that box. */
  function fitPath(points) {
    if (!Array.isArray(points) || points.length < 2) fail('A path needs at least two points: [{ x, y }, …] in fractions of the stage.');
    const U = (q, what) => { if (!q || !Number.isFinite(+q.x) || !Number.isFinite(+q.y)) fail(`${what} needs x and y (fractions of the stage).`); return { x: +q.x, y: +q.y * STAGE_H }; };
    const pts = points.map((q, i) => ({ a: U(q, `Point ${i + 1}`), i: q.in ? U(q.in, `Point ${i + 1}'s in handle`) : null, o: q.out ? U(q.out, `Point ${i + 1}'s out handle`) : null, s: !!q.smooth }));
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const take = ([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
    for (let k = 0; k < pts.length; k++) {
      const P = pts[k], Q = pts[k + 1];
      take([P.a.x, P.a.y]);
      if (!Q) break;
      const b = P.o || P.a, c = Q.i || Q.a; // (the curve, sampled: its box, not its handles')
      for (let j = 1; j < 16; j++) { const t = j / 16, u = 1 - t, A = u * u * u, B = 3 * u * u * t, C = 3 * u * t * t, D = t * t * t; take([A * P.a.x + B * b.x + C * c.x + D * Q.a.x, A * P.a.y + B * b.y + C * c.y + D * Q.a.y]); }
    }
    const MIN = 0.004;
    if (x1 - x0 < MIN) { const m = (x0 + x1) / 2; x0 = m - MIN / 2; x1 = m + MIN / 2; }
    if (y1 - y0 < MIN) { const m = (y0 + y1) / 2; y0 = m - MIN / 2; y1 = m + MIN / 2; }
    const nW = x1 - x0, R = (v) => +v.toFixed(5), F = (q) => ({ x: R((q.x - x0) / nW), y: R((q.y - y0) / nW) });
    return {
      x: R((x0 + x1) / 2), y: R((y0 + y1) / 2 / STAGE_H), w: R(nW), aspect: R((y1 - y0) / nW),
      pts: pts.map((P) => { const o = F(P.a); if (P.i) { const h = F(P.i); o.ix = h.x; o.iy = h.y; } if (P.o) { const h = F(P.o); o.ox = h.x; o.oy = h.y; } if (P.s) o.s = 1; return o; }),
    };
  }

  /** A 3D layer's look (a solid, 3D text, a model, the camera or a light): its keyframable looks (objColor / lightColor, metal, zoom,
   *  intensity, cone…, also by the field get_show shows: color, depth, bevel), and a light's shadows. Placement (z, rot_x…) is not a look. */
  async function look3d(p, look) {
    const props = Object.entries(XPROPS).filter(([, d]) => !d.l3 && d.on && propOn(d, p));
    const byName = new Map(props.map(([k, d]) => [k, [k, d]]));
    for (const [k, d] of props) if (d.field && !byName.has(d.field)) byName.set(d.field, [k, d]); // color, depth, bevel
    const shadows = p.type === 'light' && (p.light || 'spot') !== 'ambient';
    // what it is made of, not keyframable: a model's file and animation, a 3D text's words and font
    const own = p.type === 'model' ? ['file', 'clip', 'clip_speed'] : p.type === 'text3d' ? ['text', 'font', 'bold'] : [];
    const takes = [...own, ...byName.keys(), ...(shadows ? ['shadows'] : [])];
    const bad = Object.keys(look).filter((k) => look[k] !== undefined && !takes.includes(k));
    const what = label3d(p) || p.type;
    if (bad.length) fail(`${/^[aeiou]/i.test(what) ? 'An' : 'A'} ${what} has no ${bad.join(', ')} in its look. It takes: ${takes.join(', ') || 'nothing'}.`);
    if (look.file !== undefined) {
      const { data: lib } = await api('/api/art');
      const f = lib.find((a) => a.file === look.file) || lib.find((a) => a.name.toLowerCase() === String(look.file).toLowerCase());
      if (!f || f.kind !== 'model') fail(`A model's file is a .glb or .gltf in the art library. Models there: ${lib.filter((a) => a.kind === 'model').map((a) => a.file).join(', ') || 'none (upload_asset one)'}.`);
      if (f.file !== p.file && look.clip === undefined) delete p.clip; // the old file's animation names mean nothing in the new one
      p.file = f.file;
    }
    if (look.clip !== undefined) { if (look.clip === null) delete p.clip; else p.clip = String(look.clip); }
    if (look.clip_speed !== undefined) { const x = num(look.clip_speed, 0, 10); if (x === undefined) fail('clip_speed is a number, 0 to 10.'); if (x === 1) delete p.clipSpeed; else p.clipSpeed = r2(x); }
    if (look.text !== undefined) { if (!String(look.text).trim()) fail('3D text needs some words.'); p.text = String(look.text); }
    if (look.font !== undefined) { if (!FONTS_3D.includes(look.font)) fail(`A 3D text's font is one of ${FONTS_3D.join(', ')}.`); p.font = look.font; }
    if (look.bold !== undefined) p.bold = !!look.bold;
    for (const [name, v] of Object.entries(look)) {
      if (v === undefined || own.includes(name)) continue;
      if (name === 'shadows') { if (v) p.shadows = true; else delete p.shadows; continue; }
      const [k, d] = byName.get(name);
      if (d.type === 'color') { if (!isColour(v)) fail(`${name} must be a #rrggbb colour.`); p[d.field || k] = v; }
      else { const x = num(v, ...d.lim); if (x === undefined) fail(`${name} is a number, ${d.lim[0]} to ${d.lim[1]}.`); p[d.field || k] = r2(x); }
    }
  }

  /** The look of a piece of art of its own type (text, shape, path, chart, a file, a 3D layer): the fields update_layer's look and add_art set. */
  async function applyLook(p, look = {}) {
    const colourOrNone = (k, v, field = k) => { if (v === undefined) return; if (v === null || v === 'none' || v === false) delete p[field]; else { if (!isColour(v)) fail(`${k} must be a #rrggbb colour, or null for none.`); p[field] = v; } };
    const colourReq = (k, v, field = k) => { if (v === undefined) return; if (!isColour(v)) fail(`${k} must be a #rrggbb colour.`); p[field] = v; };
    const n = (k, v, field = k) => { if (v === undefined || v === null) return; const d = XPROPS[k]; const x = num(v, ...d.lim); if (x === undefined) fail(`${k} is a number, ${d.lim[0]} to ${d.lim[1]}.`); p[field] = r2(x); };
    /** A fill's or a line's gradient: { type: linear | radial, to: #rrggbb, angle? (degrees, linear: 0 left to right, 90 top to bottom) }, or null / 'solid' for one colour. */
    const gradient = (name, k, v) => {
      if (v === undefined) return;
      if (v === null || v === 'solid' || v === false) { delete p[k + 'Grad']; return; }
      if (typeof v !== 'object' || !['linear', 'radial'].includes(v.type)) fail(`${name} is { type: "linear" | "radial", to: "#rrggbb", stops?, angle? }, or null for a solid colour.`);
      if (!isColour(p[k])) fail(`${name} needs a ${k === 'fill' ? 'fill' : 'stroke'} colour to start from: set ${k} too.`);
      p[k + 'Grad'] = v.type;
      if (v.to !== undefined) { if (!isColour(v.to)) fail(`${name}.to must be a #rrggbb colour.`); p[k + '2'] = v.to; } else if (!isColour(p[k + '2'])) p[k + '2'] = XPROPS[k + '2'].dflt;
      if (v.stops !== undefined) {
        if (v.stops === null) delete p[k + 'Stops'];
        else {
          if (!Array.isArray(v.stops) || v.stops.length > 16 || !v.stops.every((q) => q && isColour(q.color) && num(q.at, 0, 100) !== undefined)) fail(`${name}.stops is up to 16 { at (0-100, percent of the way), color: "#rrggbb" }: the colours between the first and the last.`);
          if (v.stops.length) p[k + 'Stops'] = v.stops.map((q) => ({ at: r2(num(q.at, 0, 100)), color: q.color })).sort((a, b) => a.at - b.at); else delete p[k + 'Stops'];
        }
      }
      if (v.angle !== undefined) { const a = num(v.angle, ...XPROPS[k + 'Angle'].lim); if (a === undefined) fail(`${name}.angle is a number of degrees.`); p[k + 'Angle'] = r2(a); }
    };
    const known = { text: ['text', 'font', 'size', 'color', 'bold', 'italic', 'align', 'outline', 'outline_width', 'bg', 'box', 'spacing', 'reveal'],
      shape: ['shape', 'aspect', 'fill', 'stroke', 'fill_gradient', 'stroke_gradient', 'stroke_width', 'corner_radius', 'star_points', 'inner_radius', 'sides'], path: ['points', 'closed', 'stroke', 'fill', 'fill_gradient', 'stroke_gradient', 'line_width', 'dash', 'cap', 'join', 'arrow_start', 'arrow_end', 'trim_start', 'trim_end', 'trim_offset', 'dash_offset'],
      vector: ['trim_start', 'trim_end', 'trim_offset', 'dash_offset'], file: ['file'] };
    const type = p.type || 'file';
    if (type === 'scene') fail('A scene inside a scene is changed with nested_scene: { … }, not look.');
    if (type === 'chart') fail('A chart\'s look is changed with chart: { … }, not look.');
    if (KINDS_3D.includes(type)) return look3d(p, look);
    const bad = Object.keys(look).filter((k) => look[k] !== undefined && !known[type]?.includes(k));
    if (bad.length) fail(`A ${type === 'file' ? 'picture or video' : type} has no ${bad.join(', ')}. It takes: ${(known[type] || []).join(', ')}.`);
    if (type === 'text') {
      if (look.text !== undefined) { if (!String(look.text).trim()) fail('A text needs some words.'); p.text = String(look.text); }
      if (look.font !== undefined) p.font = (await fontKey(look.font)) ?? 'rounded';
      n('size', look.size); colourReq('color', look.color); colourOrNone('outline', look.outline); n('outlineW', look.outline_width); colourOrNone('bg', look.bg); n('spacing', look.spacing); n('reveal', look.reveal);
      if (look.spacing === 0) delete p.spacing;
      if (look.reveal >= 100) delete p.reveal;
      for (const k of ['bold', 'italic']) if (look[k] !== undefined) { if (look[k]) p[k] = true; else if (k === 'italic') delete p[k]; else p[k] = false; }
      if (look.align !== undefined) { if (!['left', 'center', 'right'].includes(look.align)) fail('align is left, center or right.'); p.align = look.align; }
      if (look.box !== undefined) { if (look.box === null || +look.box === 1) delete p.box; else { const b = num(look.box, 0.05, 20); if (b === undefined) fail('box is a number, 0.05-20.'); p.box = r4(b); } }
    } else if (type === 'shape') {
      if (look.shape !== undefined) { if (!(look.shape in SHAPES)) fail(`shape is one of ${Object.keys(SHAPES).join(', ')}.`); p.shape = look.shape; if (look.aspect === undefined) p.aspect = SHAPES[look.shape]; }
      if (look.aspect !== undefined) { const a = num(look.aspect, 0.02, 20); if (a === undefined) fail('aspect is height ÷ width, 0.02-20.'); p.aspect = r4(a); }
      colourOrNone('fill', look.fill); colourOrNone('stroke', look.stroke); n('strokeW', look.stroke_width); n('corner', look.corner_radius);
      gradient('fill_gradient', 'fill', look.fill_gradient); gradient('stroke_gradient', 'stroke', look.stroke_gradient);
      n('points', look.star_points); n('inner', look.inner_radius); n('sides', look.sides);
      for (const k of ['points', 'sides']) if (p[k] !== undefined) p[k] = Math.round(p[k]);
    } else if (type === 'path' || type === 'vector') {
      if (look.points !== undefined) Object.assign(p, fitPath(look.points));
      if (look.closed !== undefined) { if (look.closed) p.closed = true; else delete p.closed; }
      colourOrNone('stroke', look.stroke); colourOrNone('fill', look.fill); n('lineW', look.line_width, 'strokeW');
      gradient('fill_gradient', 'fill', look.fill_gradient); gradient('stroke_gradient', 'stroke', look.stroke_gradient);
      if (look.dash !== undefined) {
        if (look.dash === null || look.dash === 'solid') delete p.dash;
        else if (Array.isArray(look.dash)) { if (!look.dash.every((v) => Number.isFinite(+v) && +v >= 0)) fail('dash is [dash, gap, …] in line widths.'); p.dash = look.dash.slice(0, 8).map((v) => Math.min(200, +v)); }
        else if (DASHES[look.dash]) p.dash = DASHES[look.dash];
        else fail(`dash is one of ${Object.keys(DASHES).join(', ')}, or [dash, gap, …] in line widths.`);
      }
      if (look.cap !== undefined) { if (!CAPS.includes(look.cap)) fail(`cap is one of ${CAPS.join(', ')}.`); p.cap = look.cap; }
      if (look.join !== undefined) { if (!JOINS.includes(look.join)) fail(`join is one of ${JOINS.join(', ')}.`); p.join = look.join; }
      for (const [k, f] of [['arrow_start', 'arrowS'], ['arrow_end', 'arrowE']]) if (look[k] !== undefined) { if (!look[k] || look[k] === 'none') delete p[f]; else { if (!ENDS.includes(look[k])) fail(`${k} is one of ${ENDS.join(', ')} or none.`); p[f] = look[k]; } }
      n('trimStart', look.trim_start); n('trimEnd', look.trim_end); n('trimOffset', look.trim_offset); n('dashOffset', look.dash_offset);
    } else if (look.file !== undefined) {
      const { data: lib } = await api('/api/art');
      const f = lib.find((a) => a.file === look.file) || lib.find((a) => a.name.toLowerCase() === String(look.file).toLowerCase());
      if (!f) fail(`There is no art "${look.file}". In the library: ${lib.map((a) => a.file).join(', ') || 'nothing'}`);
      p.file = f.file;
    }
  }

  /** Put art in a scene: a file from the art library, a text, a shape, a drawn path or a chart. backdrop: fills the stage, at the back. */
  /** A 3D layer (as editor/art.mjs add3d makes one): { kind: prim | text3d | model | camera | light, …its settings }. */
  async function make3d(o, file) {
    const kind = o.kind || (file ? 'model' : 'prim');
    if (!KINDS_3D.includes(kind)) fail(`object3d.kind is one of ${KINDS_3D.join(', ')}.`);
    const base = { id: uid(), type: kind, x: 0.5, y: 0.5, rot: 0, flip: false };
    let p;
    if (kind === 'prim') {
      const shape = o.shape || 'cube';
      if (!PRIMS.includes(shape)) fail(`object3d.shape is one of ${PRIMS.join(', ')}.`);
      p = { ...base, shape, color: '#e8742f', metal: 10, rough: 45, w: shape === 'plane' ? 0.9 : 0.2, ...(shape === 'plane' ? { y: 0.85, rotX: 90, z: 10, color: '#cdbfa8', rough: 90 } : {}) };
    } else if (kind === 'text3d') {
      if (!String(o.text ?? '').trim()) fail('3D text needs object3d.text.');
      if (o.font && !FONTS_3D.includes(o.font)) fail(`object3d.font is one of ${FONTS_3D.join(', ')}.`);
      p = { ...base, text: String(o.text), font: o.font || 'helvetiker', bold: o.bold !== false, color: '#e8742f', metal: 30, rough: 35, depth: 30, bevel: 4, w: 0.55, y: 0.35 };
    } else if (kind === 'model') {
      const { data: lib } = await api('/api/art');
      const f = lib.find((a) => a.file === file) || lib.find((a) => a.name.toLowerCase() === String(file ?? '').toLowerCase());
      if (!f || f.kind !== 'model') fail(`A model needs file: a .glb or .gltf in the art library. Models there: ${lib.filter((a) => a.kind === 'model').map((a) => a.file).join(', ') || 'none (upload_asset one)'}.`);
      p = { ...base, file: f.file, w: 0.3, y: 0.55 };
      if (o.clip !== undefined) p.clip = String(o.clip);
      if (o.clip_speed !== undefined) p.clipSpeed = r2(num(o.clip_speed, 0, 10));
    } else if (kind === 'camera') {
      p = { ...base, name: 'Camera', z: -138.9, zoom: 138.9, tx: 50, ty: 50, tz: 0, w: 0.04, ...(o.aim === 'free' ? { aim: 'free' } : {}) };
    } else {
      const light = o.light || 'spot';
      if (!LIGHT_TYPES.includes(light)) fail(`object3d.light is one of ${LIGHT_TYPES.join(', ')}.`);
      p = { ...base, light, color: '#ffffff', w: 0.04, intensity: light === 'ambient' ? 30 : 100, tx: 50, ty: 60, tz: 0,
        ...(light === 'spot' ? { x: 0.3, y: -0.1, z: -60, cone: 60, feather: 40, shadows: true, shadowDark: 60 } : light === 'parallel' ? { x: 0.2, y: -0.4, z: -80, shadows: true, shadowDark: 50 } : light === 'point' ? { x: 0.5, y: 0.15, z: -40 } : {}) };
      if (o.shadows !== undefined && light !== 'ambient') { if (o.shadows) p.shadows = true; else delete p.shadows; }
    }
    if (o.cast_shadows === false) p.castShadow = false;
    if (o.accept_shadows === false) p.acceptShadow = false;
    if (o.lit === false) p.unlit = true;
    // its looks: colour, metal, rough, depth, bevel, zoom, intensity, cone…, and z / rot_x / rot_y
    for (const [k, v] of Object.entries(o)) {
      const d = XPROPS[k];
      if (!d || v == null || (d.l3 ? kind === 'light' && k !== 'z' : !d.on || !propOn(d, p))) continue;
      if (d.type === 'color') { if (!isColour(v)) fail(`object3d.${k} must be a #rrggbb colour.`); p[d.field || k] = v; }
      else { const x = num(v, ...d.lim); if (x === undefined) fail(`object3d.${k} is a number, ${d.lim[0]} to ${d.lim[1]}.`); p[d.field || k] = r2(x); }
    }
    return p;
  }

  /** The 3D switch and 3D placement of any layer: is3d (puppets and 2D art), z (% of the stage width, away from the camera), rot_x, rot_y (degrees). */
  function apply3d(L, a) {
    const it = L.item, k3 = L.kind === 'art' && KINDS_3D.includes(it.type);
    if (a.is3d !== undefined) { if (k3) fail('A 3D object, camera or light is always 3D.'); if (a.is3d) it.is3d = true; else delete it.is3d; }
    for (const [arg, field] of [['z', 'z'], ['scale_z', 'scaleZ'], ['rot_x', 'rotX'], ['rot_y', 'rotY']]) {
      if (a[arg] === undefined) continue;
      if (field === 'scaleZ' && !(k3 && ['prim', 'text3d', 'model'].includes(it.type))) fail('scale_z is for a 3D object (a solid, 3D text or a model).');
      if (!k3 && !it.is3d) fail(`${arg} is for a 3D layer: pass is3d: true too (or it is a 3D object).`);
      const d = XPROPS[field], v = num(a[arg] ?? 0, ...d.lim);
      if (v === undefined) fail(`${arg} is a number, ${d.lim[0]} to ${d.lim[1]}.`);
      if (field === 'scaleZ' ? v !== 100 : v) it[field] = r2(v); else delete it[field];
    }
  }

  async function addArt(comp, sceneRef, { file, text, chart, shape, path, object3d, nested_scene, name, x, y, w, opacity, in: tin, out: tout, backdrop, enter, exit, style = {}, ...rest }) {
    const s = sceneOf(comp, sceneRef);
    let p;
    if ([object3d ? null : file, text, chart, shape, path, object3d, nested_scene].filter(Boolean).length > 1) fail('Give one of file, text, shape, path, chart, object3d or nested_scene.');
    if (nested_scene) { p = { id: uid(), type: 'scene', x: 0.5, y: 0.5, w: 1, rot: 0, flip: false }; lookNest(comp, s, p, nested_scene); }
    else if (object3d) p = await make3d(object3d, file);
    else if (chart) p = makeChart(chart);
    else if (file) {
      const { data: lib } = await api('/api/art');
      const f = lib.find((a) => a.file === file) || lib.find((a) => a.name.toLowerCase() === String(file).toLowerCase());
      if (!f) fail(`There is no art "${file}". In the library: ${lib.map((a) => a.file).join(', ') || 'nothing'}`);
      if (f.kind === 'model') return addArt(comp, sceneRef, { file, object3d: { kind: 'model' }, name, x, y, w, opacity, in: tin, out: tout, backdrop, enter, exit, ...rest });
      p = { id: uid(), file: f.file, x: 0.5, y: 0.5, w: backdrop ? 1 : 0.3, rot: 0, flip: false };
    } else if (text) {
      p = { id: uid(), type: 'text', text: String(text), font: 'rounded', size: 12, color: '#ffffff', bold: true, align: 'center', outline: '#1d1a17', x: 0.5, y: 0.2, w: 0.5, rot: 0, flip: false };
      await applyLook(p, style);
    } else if (shape) {
      const k = typeof shape === 'string' ? { shape } : shape;
      const sh = k.shape || 'round';
      if (!(sh in SHAPES)) fail(`shape is one of ${Object.keys(SHAPES).join(', ')}.`);
      p = { id: uid(), type: 'shape', shape: sh, aspect: SHAPES[sh], fill: sh === 'bubble' ? '#ffffff' : '#e8742f', stroke: '#1d1a17', strokeW: 2, x: 0.5, y: 0.5, w: 0.22, rot: 0, flip: false };
      await applyLook(p, { ...k, shape: undefined });
    } else if (path) {
      p = { id: uid(), type: 'path', stroke: '#1d1a17', strokeW: 6, cap: 'round', join: 'round', rot: 0, flip: false };
      const { draw_on, ...look } = path;
      await applyLook(p, look);
      if (!p.pts) fail('A path needs points: [{ x, y }, …] in fractions of the stage.');
      if (draw_on > 0) (p.anim ||= {}).trimEnd = [{ t: r2(+tin > 0 ? +tin : 0), v: 0, ease: 'inout' }, { t: r2((+tin > 0 ? +tin : 0) + +draw_on), v: 100, ease: 'inout' }];
    } else fail('Give a file from the art library (list_library), a text, a shape, a path, a chart or a nested_scene.');
    if (name) p.name = String(name).slice(0, 40);
    if (path && (x !== undefined || y !== undefined || w !== undefined)) fail('A path is placed by its points; leave out x, y and w (move it afterwards with update_layer).');
    if (x !== undefined) p.x = r4(num(x, ...LIMITS.x));
    if (y !== undefined) p.y = r4(num(y, ...LIMITS.y));
    if (w !== undefined) p.w = r4(num(w, 0.01, 4));
    if (opacity !== undefined && opacity !== null) {
      const o = num(opacity, 0, 100);
      if (o === undefined) fail('opacity is a percentage, 0-100 (100: solid).');
      if (o < 100) p.opacity = r2(o);
    }
    if (Number.isFinite(+tin) && +tin) p.in = r2(num(tin, -3600, 3600));
    if (tout > 0) p.out = r2(+tout);
    setTrans(p, enter, exit);
    s.art = [...(s.art || []), p];
    // the layer order: a backdrop at the very back, anything else in front
    const order = (s.layers || []).filter((k) => k !== 'a:' + p.id);
    s.layers = backdrop ? ['a:' + p.id, ...order] : [...order, 'a:' + p.id];
    const L = { kind: 'art', item: p, key: 'a:' + p.id };
    applyCommon(comp, s, L, rest);
    return { scene: s.name, art: p.id, name: p.name || artNamesOf({ art: [p] })[0], at: { x: p.x, y: p.y, w: p.w } };
  }

  /** Which scene a layer shows, and how it loops. */
  function lookNest(comp, s, p, { scene, loop, loop_from, ...rest }) {
    const bad = Object.keys(rest).filter((k) => rest[k] !== undefined);
    if (bad.length) fail(`A scene inside a scene has no ${bad.join(', ')}. It takes: scene, loop, loop_from.`);
    if (scene !== undefined) {
      const inner = sceneOf(comp, scene);
      if (reaches(comp.scenes, inner.id, s.id)) fail(inner === s ? 'A scene can\'t be inside itself.' : `"${s.name}" is already inside "${inner.name}", so that one can't go inside it.`);
      p.ref = inner.id;
    }
    if (!p.ref) fail('nested_scene needs scene: the scene to show (its number, name or id).');
    if (loop !== undefined) { if (loop) p.loop = true; else { delete p.loop; delete p.loopFrom; } }
    if (loop_from !== undefined) { const v = num(loop_from ?? 0, 0, 36000); if (v === undefined) fail('loop_from is seconds into the inner scene.'); if (v && !p.loop) fail('loop_from needs loop: true.'); if (v) p.loopFrom = r2(v); else delete p.loopFrom; }
  }
  /** Pre-compose: move art of a scene into a new hidden one, shown in its place. */
  function moveIntoScene(comp, sceneRef, { layers, name, duration, loop, loop_from }) {
    const s = sceneOf(comp, sceneRef), Ls = [...new Map((layers || []).map((l) => { const L = layerOf(comp, s, l); return [L.key, L]; })).values()];
    if (!Ls.length) fail('Give layers: the art to move (ids or names).');
    for (const L of Ls) {
      if (L.kind !== 'art') fail(`${L.label} is a puppet: only art can go into a scene inside this one.`);
      if (L.item.is3d || KINDS_3D.includes(L.item.type)) fail(`${L.label} is a 3D layer: it isn't drawn inside another scene.`);
      if (L.item.locked) fail(`${L.label} is locked; unlock it first.`);
      if (L.item.mask || [...(s.art || []), ...(s.lanes || [])].some((x) => x.mask?.by === L.key)) fail(`${L.label} is masked or is a mask: take the mask off first.`);
    }
    const items = Ls.map((L) => L.item), last = Math.max(0, ...(s.art || []).flatMap((a) => [+a.in || 0, +a.out || 0, ...Object.values(a.anim || {}).flatMap((ks) => ks.map((k) => k.t))]));
    const { inner, layer } = splitOut(comp, s, layerKeys(comp, s), items, { name: name || `${s.name} part`, end: s.duration > 0 ? +s.duration : Math.max(5, last), uid });
    if (duration !== undefined) { const v = num(duration, 0.1, 3600); if (v === undefined) fail('duration is seconds (0.1 or more).'); inner.duration = r2(v); }
    lookNest(comp, s, layer, { loop, loop_from });
    return { scene: s.name, art: layer.id, name: layer.name, in: layer.in || 0, nested: { scene: comp.scenes.indexOf(inner) + 1, id: inner.id, name: inner.name, duration: inner.duration, hidden: true, layers: items.length } };
  }

  function removeArt(comp, sceneRef, id) {
    const s = sceneOf(comp, sceneRef);
    const p = (s.art || []).find((a) => a.id === id || a.name === id || a.file === id);
    if (!p) fail(`Scene "${s.name}" has no art "${id}".`);
    if (p.locked) fail('That art is locked; unlock it in the editor first.');
    s.art = s.art.filter((a) => a !== p);
    s.layers = (s.layers || []).filter((k) => k !== 'a:' + p.id);
    return { scene: s.name, removed: p.id };
  }

  // ---- any layer (a puppet's lane or a piece of art): find it, change it, order it, keyframe it ------------------------------

  /** A layer in a scene: a cast member's name or id (its lane), or a piece of art's id, name or file. */
  function layerOf(comp, s, ref) {
    const r = String(ref ?? '').trim(), lr = r.toLowerCase();
    if (!r) fail('Which layer? A puppet\'s name, or a piece of art\'s id, name or file (get_show lists them).');
    const c = comp.cast.find((x) => x.id === r || x.name.toLowerCase() === lr);
    if (c) {
      const l = s.lanes.find((x) => x.who === c.id);
      if (!l) fail(`${c.name} is not in the scene "${s.name}". Put them in it with place_puppet.`);
      return { kind: 'puppet', item: l, cast: c, key: 'p:' + c.id, label: c.name };
    }
    const k = r.replace(/^[ap]:/, '');
    const arts = s.art || [];
    const hits = [arts.find((a) => a.id === k)].filter(Boolean);
    if (!hits.length) hits.push(...arts.filter((a) => (a.name || '').toLowerCase() === lr || a.file === r || artNamesOf({ art: [a] })[0]?.toLowerCase() === lr));
    if (hits.length > 1) fail(`More than one piece of art in "${s.name}" is called "${r}": give its id (${hits.map((a) => a.id).join(', ')}).`);
    if (!hits.length) fail(`Scene "${s.name}" has no layer "${r}". Puppets: ${s.lanes.map((l) => comp.cast.find((x) => x.id === l.who)?.name).filter(Boolean).join(', ') || 'none'}; art: ${arts.map((a) => `${a.id} (${artNamesOf({ art: [a] })[0] || a.type})`).join(', ') || 'none'}.`);
    return { kind: 'art', item: hits[0], key: 'a:' + hits[0].id, label: artNamesOf({ art: [hits[0]] })[0] || hits[0].id };
  }

  /** The scene's layers back to front, as the editor draws them (app.js sceneLayers): scene.layers first, then any it doesn't name. */
  function layerKeys(comp, s) {
    const known = [...s.lanes.filter((l) => comp.cast.some((c) => c.id === l.who)).map((l) => 'p:' + l.who), ...(s.art || []).map((a) => 'a:' + a.id)];
    const order = (s.layers || []).filter((k, i, all) => known.includes(k) && all.indexOf(k) === i);
    for (const k of known) if (!order.includes(k)) order.push(k);
    return order;
  }

  /** enter / exit: a layer transition ({ type, dur } or a type), or null / "none" to take it off. */
  function setTrans(item, enter, exit) {
    for (const [k, v] of [['in', enter], ['out', exit]]) {
      if (v === undefined) continue;
      item.trans ||= {};
      if (!v || v === 'none') delete item.trans[k];
      else {
        const type = typeof v === 'string' ? v : v.type;
        if (!LAYER_TRANSITIONS.includes(type)) fail(`enter / exit must be one of ${LAYER_TRANSITIONS.join(', ')}`);
        item.trans[k] = { type, dur: r2(num(v.dur, 0.1, 10) ?? TRANS_DUR[type] ?? 0.8) };
      }
      if (!Object.keys(item.trans).length) delete item.trans;
    }
  }

  /** mask: { layer, type, invert, feather } (merged with the mask it has), or null for none. As the editor's (editor/masks.mjs). */
  function setMask(comp, s, L, mask) {
    if (mask === undefined) return;
    if (!mask) { delete L.item.mask; return; }
    if (typeof mask !== 'object' || Array.isArray(mask)) fail('mask is { layer, type: alpha | luma, invert, feather }, or null.');
    if (L.kind === 'art' && ['camera', 'light'].includes(L.item.type)) fail('A camera or a light can\'t be masked.');
    const m = { ...L.item.mask };
    if (mask.layer !== undefined) {
      const src = layerOf(comp, s, mask.layer), it = src.item;
      if (src.key === L.key) fail('A layer can\'t mask itself.');
      if (isNarrator(src.cast)) fail(`${src.label} is a narrator, only a voice: it can't mask anything.`);
      if (KINDS_3D.includes(it.type) || it.is3d) fail('A 3D layer can\'t be a mask: use 2D art, a text, a shape or a puppet (is3d: false).');
      if (isNest(it)) fail('A scene inside a scene can\'t be a mask (but it can be masked).');
      if (/\.(mp4|webm|mov|m4v|ogv)$/i.test(it.file || '')) fail('A video can\'t be a mask (but it can be masked).');
      const items = new Map([...s.lanes.map((l) => ['p:' + l.who, l]), ...(s.art || []).map((p) => ['a:' + p.id, p])]);
      for (let k = src.key, i = 0; k && i <= items.size; k = items.get(k)?.mask?.by, i++) if (k === L.key) fail('That layer is masked by this one: a layer can\'t mask what masks it.');
      m.by = src.key;
    }
    if (!m.by) fail('mask needs layer: the layer whose shape this one shows through.');
    if (mask.type !== undefined) { if (!['alpha', 'luma'].includes(mask.type || 'alpha')) fail('mask.type is alpha (how solid the mask is) or luma (how bright).'); if (mask.type === 'luma') m.type = 'luma'; else delete m.type; }
    if (mask.invert !== undefined) { if (mask.invert) m.invert = true; else delete m.invert; }
    if (mask.feather !== undefined) { const f = num(mask.feather ?? 0, 0, 200); if (f === undefined) fail('mask.feather is 0 to 200.'); if (f) m.feather = r2(f); else delete m.feather; }
    L.item.mask = m;
  }

  /** effects: { group: true (its defaults) | false / null (off) | { setting: value } (on, with those settings) }. */
  function setEffects(item, effects) {
    if (effects == null) return;
    if (typeof effects !== 'object' || Array.isArray(effects)) fail('effects is { group: true | false | { setting: value } }, e.g. { shadow: true, glow: { glowColor: "#ff0" } }.');
    for (const [g, v] of Object.entries(effects)) {
      const keys = FX_GROUPS[g];
      if (!keys) fail(`There is no effect "${g}". Effects: ${Object.keys(FX_GROUPS).join(', ')}.`);
      if (!v) { for (const k of keys) { delete item.fx?.[k]; delete item.anim?.[k]; } continue; }
      item.fx ||= {};
      for (const k of keys) if (item.fx[k] === undefined && !item.anim?.[k]?.length) item.fx[k] = XPROPS[k].dflt;
      if (typeof v === 'object') for (const [k0, x] of Object.entries(v)) {
        const k = settingOf(keys, g, k0);
        if (!k) fail(`The ${g} effect has no "${k0}". Its settings: ${keys.join(', ')}.`);
        item.fx[k] = propValue(k, x);
      }
    }
    if (item.fx && !Object.keys(item.fx).length) delete item.fx;
    if (item.anim && !Object.keys(item.anim).length) delete item.anim;
  }

  /** text_effects: [{ type, by, order, duration, delay, one_by_one, repeat, intermission, reverse, strength, color }]: a text's effects, replacing them all; null or [] takes them off. */
  function setTextFx(p, list) {
    if (list === undefined) return;
    if (p.type !== 'text') fail('text_effects: only for a text.');
    if (list === null || (Array.isArray(list) && !list.length)) { delete p.tfx; return; }
    if (!Array.isArray(list) || list.length > MAX_TEXT_FX) fail(`text_effects is a list of 1 to ${MAX_TEXT_FX} effects, e.g. [{ type: "typeIn", repeat: "forever", intermission: 2 }].`);
    p.tfx = list.map((o) => {
      const def = Object.hasOwn(TEXT_FX, o?.type ?? '') ? TEXT_FX[o.type] : fail(`There is no text effect "${o?.type}". Text effects: ${Object.keys(TEXT_FX).join(', ')}.`);
      const x = newTextFx(o.type), bad = Object.keys(o).filter((k) => k !== 'type' && !TEXT_FX_KEYS[k]);
      if (bad.length) fail(`A text effect has no ${bad.join(', ')}. It takes: type, ${Object.keys(TEXT_FX_KEYS).join(', ')}.`);
      for (const [k, f] of Object.entries(TEXT_FX_KEYS)) {
        const v = o[k];
        if (v === undefined || v === null) continue;
        if (f === 'by' || f === 'order') { const all = (f === 'by' ? TEXT_BY : TEXT_ORDER).map(([q]) => q); if (!all.includes(v)) fail(`${k} is one of ${all.join(', ')}.`); x[f] = v; }
        else if (f === 'back') { if (v && def.group === 'loop') fail(`reverse: only for effects that bring a text in or take it out, not ${o.type}.`); if (v) x.back = true; }
        else if (f === 'color') { if (!def.color) fail(`${o.type} has no color.`); if (!/^#[0-9a-f]{6}$/i.test(v)) fail('color must be a #rrggbb colour.'); x.color = v; }
        else if (f === 'repeat' && v === 'forever') x.repeat = 0;
        else {
          if (f === 'amount' && !def.amount) fail(`${o.type} has no strength.`);
          const [lo, hi] = TEXT_LIM[f];
          if (typeof v !== 'number' || !(v >= lo && v <= hi)) fail(`${k} is a number from ${lo} to ${hi}${f === 'repeat' ? ', or "forever"' : ''}.`);
          x[f] = v;
        }
      }
      return x;
    });
    cleanTextFx(p);
  }
  const textFxOut = (x) => ({ type: x.type, ...Object.fromEntries(Object.entries(TEXT_FX_KEYS).filter(([, f]) => x[f] !== undefined).map(([k, f]) => [k, f === 'repeat' && x[f] === 0 ? 'forever' : x[f]])) });

  /** A value for an XPROPS property, checked: a colour, or a number in its range. */
  function propValue(k, v) {
    const d = XPROPS[k];
    if (d.type === 'color') { if (!isColour(v)) fail(`${k} must be a #rrggbb colour.`); return v; }
    const x = num(v, ...d.lim);
    if (x === undefined) fail(`${k} is a number, ${d.lim[0]} to ${d.lim[1]}.`);
    return r2(x);
  }

  /** Move a layer: "front", "back", "forward" / "backward" (one step), or a position (1 = the very back). */
  function setOrder(comp, s, key, order) {
    const keys = layerKeys(comp, s), i = keys.indexOf(key);
    keys.splice(i, 1);
    let j;
    if (order === 'front') j = keys.length; else if (order === 'back') j = 0;
    else if (order === 'forward') j = Math.min(keys.length, i + 1); else if (order === 'backward') j = Math.max(0, i - 1);
    else if (Number.isInteger(+order) && +order >= 1) j = Math.min(keys.length, +order - 1);
    else fail('order is front, back, forward, backward, or a position (1 = the very back).');
    keys.splice(j, 0, key);
    s.layers = keys;
  }

  const HABITS = { blink: true, idle: true, follow: false };

  /** The settings every layer has, and the ones only puppets or only art have. Used by update_layer, and add_art for the extras. */
  function applyCommon(comp, s, L, a) {
    const it = L.item, art = L.kind === 'art';
    voiceCheck(L.cast, a, ['in', 'out', 'order', 'locked']);
    const only = (what, keys) => { const bad = keys.filter((k) => a[k] !== undefined); if (bad.length) fail(`${bad.join(', ')}: only for ${what}.`); };
    if (art) only('puppets (art uses w, hidden and look)', ['spot', 'scale', 'reset_home', 'blink', 'idle', 'follow']);
    else only('art', ['w', 'flip', 'hidden', 'name', 'look', 'chart', 'loop_keys']);
    if (a.reset_home) { for (const k of ['x', 'y', 'spot', 'scale']) delete it[k]; delete it.anim?.pos; delete it.anim?.scale; }
    if (a.spot !== undefined) { if (a.spot && !SPOTS.includes(a.spot)) fail(`spot must be one of ${SPOTS.join(', ')}`); delete it.x; delete it.y; if (a.spot) it.spot = a.spot; else delete it.spot; }
    if (a.x !== undefined || a.y !== undefined) {
      if (!art) delete it.spot;
      it.x = r4(num(a.x ?? it.x ?? 0.5, ...LIMITS.x)); it.y = r4(num(a.y ?? it.y ?? (art ? 0.5 : 0.6), ...LIMITS.y));
    }
    if (a.w !== undefined) { const v = num(a.w, 0.01, 4); if (v === undefined) fail('w is the width as a fraction of the stage.'); it.w = r4(v); }
    if (a.scale !== undefined) { if (a.scale === null) delete it.scale; else it.scale = r4(num(a.scale, 0.2, 3)); }
    if (a.scale_y !== undefined) { if (a.scale_y === null) { delete it.scaleY; delete it.anim?.scaleY; } else { const v = num(a.scale_y, -300, 300); if (v === undefined) fail('scale_y is a percentage, -300 to 300.'); it.scaleY = r2(v); } }
    if (a.rot !== undefined) { const v = num(a.rot ?? 0, ...LIMITS.rot); if (v === undefined) fail('rot is degrees.'); if (v || art) it.rot = r2(v); else delete it.rot; }
    if (a.opacity !== undefined) { const o = num(a.opacity ?? 100, 0, 100); if (o === undefined) fail('opacity is a percentage, 0-100.'); if (o < 100) it.opacity = r2(o); else delete it.opacity; }
    if (a.flip !== undefined) it.flip = !!a.flip;
    if (a.anchor !== undefined) {
      if (a.anchor === null) delete it.anchor;
      else {
        const x = num(a.anchor?.x ?? 0.5, -1, 2), y = num(a.anchor?.y ?? 0.5, -1, 2);
        if (x === undefined || y === undefined) fail('anchor is { x, y }, fractions of the layer\'s box (-1 to 2; 0.5, 0.5 the middle).');
        if (x === 0.5 && y === 0.5) delete it.anchor; else it.anchor = { x: +x.toFixed(4), y: +y.toFixed(4) };
      }
    }
    if (a.in !== undefined) { if (a.in === null || +a.in === 0) delete it.in; else it.in = r2(num(a.in, -3600, 3600)); }
    if (a.out !== undefined) { if (a.out === null) delete it.out; else it.out = r2(num(a.out, 0, 3600)); }
    if (it.in != null && it.out != null && it.out <= it.in) fail('out must be after in.');
    setTrans(it, a.enter, a.exit);
    if (a.blend !== undefined) { if (!a.blend || a.blend === 'normal') delete it.blend; else { if (!BLENDS.includes(a.blend)) fail(`blend is normal or one of ${BLENDS.join(', ')}.`); it.blend = a.blend; } }
    setEffects(it, a.effects);
    setTextFx(it, a.text_effects);
    apply3d(L, a);
    setMask(comp, s, L, a.mask);
    if (a.loop_keys !== undefined) {
      if (a.loop_keys === null || a.loop_keys === false) delete it.loopKeys;
      else {
        const at = num(a.loop_keys.from ?? 0, 0, 36000), dur = num(a.loop_keys.every, 0.1, 3600);
        if (at === undefined || dur === undefined) fail('loop_keys is { from, every }: seconds into the scene, and how long one round takes (0.1 or more).');
        it.loopKeys = { at: r2(at), dur: r2(dur) };
      }
    }
    if (a.hidden !== undefined) { if (a.hidden) it.hidden = true; else delete it.hidden; }
    if (a.visible !== undefined) { if (a.visible) delete it.off; else it.off = true; }
    if (a.name !== undefined) { if (a.name) it.name = String(a.name).slice(0, 40); else delete it.name; }
    for (const k of Object.keys(HABITS)) if (a[k] !== undefined) { if (!!a[k] === HABITS[k]) delete it[k]; else it[k] = !!a[k]; }
    if (a.order !== undefined) setOrder(comp, s, L.key, a.order);
    if (a.locked !== undefined) { if (a.locked) it.locked = true; else delete it.locked; }
  }

  /** Change a layer after it is placed: everything the editor's layer panel can change. */
  async function updateLayer(comp, sceneRef, { layer, look, chart, nested_scene, ...a }) {
    const s = sceneOf(comp, sceneRef), L = layerOf(comp, s, layer), it = L.item;
    const asked = Object.keys(a).filter((k) => a[k] !== undefined).concat(look ? ['look'] : [], chart ? ['chart'] : [], nested_scene ? ['nested_scene'] : []);
    if (nested_scene && it.type !== 'scene') fail('nested_scene: only for a layer that shows a scene (add_art nested_scene).');
    if (!asked.length) fail('Nothing to change: give a setting (get_show shows the layer as it is).');
    if (it.locked && !(a.locked === false)) fail(`${L.label} is locked in "${s.name}". Pass locked: false (with your changes) to unlock it.`);
    if (look) { if (L.kind !== 'art') fail('look is for art.'); await applyLook(it, look); }
    if (chart) {
      if (it.type !== 'chart') fail('chart is for a chart.');
      const was = { type: it.chart, d3: it.d3, depth: it.depth, title: it.title, labels: it.labels, series: it.series, colors: it.colors, values: it.values, legend: it.legend, axis: it.axis, grid: it.grid, build: it.build, bg: it.bg ?? null, bgAlpha: it.bgAlpha, ink: it.ink, border: it.border, borderW: it.borderW, round: it.round, aspect: it.aspect, ...Object.fromEntries(GAUGE_FIELDS.map((k) => [k, it[k]])) };
      if (chart.type && (chart.type === 'gauge') !== (it.chart === 'gauge')) for (const k of ['aspect', 'ink', 'bg', 'build']) delete was[k]; // (a dial and a card have their own shape and colours)
      const o = chart.callout, had = { point: it.callPoint <= it.labels?.length ? it.callPoint : undefined, series: it.callSeries <= it.series?.length ? it.callSeries : undefined, amount: it.callAmount, pull: it.callPull, size: it.callSize, dim: it.callDim };
      if (o && typeof o !== 'object') fail('chart.callout is { point, series, amount, pull, size, dim }, or null for none.');
      if (o) chart = { ...chart, callout: { ...had, ...o } };
      const next = makeChart({ ...was, ...chart });
      for (const k of ['chart', 'd3', 'depth', 'title', 'labels', 'series', 'colors', 'values', 'legend', 'axis', 'grid', 'build', 'bg', 'bgAlpha', 'ink', 'border', 'borderW', 'round', 'aspect', ...GAUGE_FIELDS, ...(chart.callout !== undefined ? ['callPoint', 'callSeries', 'callAmount', 'callPull', 'callSize', 'callDim'] : [])]) { if (next[k] === undefined) delete it[k]; else it[k] = next[k]; }
    }
    applyCommon(comp, s, L, a);
    const label = L.kind === 'art' ? artNamesOf({ art: [it] })[0] || it.id : L.label; // as it now is (a new file, text or name)
    return { scene: s.name, layer: label, ...(L.kind === 'art' ? { art: it.id } : {}), now: layerSummary(comp, s, L) };
  }

  /** The static field a property has when it has no keys (app.js setStatic). */
  function setStatic(L, prop, k) {
    const it = L.item, d = XPROPS[prop];
    if (d) { if (d.fx) (it.fx ||= {})[prop] = k.v; else if (d.item !== undefined) { if (it.items?.[d.item]) it.items[d.item][d.field] = k.v; } else it[d.field] = k.v; return; }
    if (prop === 'pos') { it.x = k.x; it.y = k.y; if (L.kind === 'puppet') delete it.spot; return; }
    if (prop === 'scale') { if (L.kind === 'art') it.w = k.v; else it.scale = k.v; return; }
    if (prop === 'scaleY') { it.scaleY = k.v; return; }
    if (prop === 'rot') { if (k.v || L.kind === 'art') it.rot = k.v; else delete it.rot; return; }
    if (k.v >= 100) delete it.opacity; else it.opacity = k.v;
  }

  /** Keyframes for one property of a layer: keys [{ t, value (or x, y for pos), ease }]; mode replace (default), merge, or clear. */
  function setKeyframes(comp, sceneRef, { layer, prop, keys = [], mode = 'replace' }) {
    const s = sceneOf(comp, sceneRef), L = layerOf(comp, s, layer), it = L.item;
    if (it.locked) fail(`${L.label} is locked in "${s.name}"; unlock it first (update_layer locked: false).`);
    if (isNarrator(L.cast)) fail(`${L.label} is a narrator, only a voice: it has nothing to animate.`);
    const d = XPROPS[prop];
    const basic = ['pos', 'scale', 'scaleY', 'rot', 'opacity'];
    if (!basic.includes(prop) && !d) fail(`There is no property "${prop}". Every layer: ${basic.join(', ')} and effect settings (get_catalog looks.effects); art also has its type's look props (get_catalog looks.keyframes).`);
    if (d?.l3 && !(prop === 'scaleZ' ? L.kind === 'art' && ['prim', 'text3d', 'model'].includes(it.type) : it.is3d || (L.kind === 'art' && KINDS_3D.includes(it.type) && !(it.type === 'light' && prop !== 'z')))) fail(`"${prop}" is for a 3D layer (update_layer is3d: true, or a 3D object).`);
    if (d?.on && (L.kind !== 'art' || !propOn(d, { ...it, type: it.type || 'file' }) || (d.d3 && !it.d3))) fail(`"${prop}" is not a property of this ${L.kind === 'art' ? it.type || 'picture' : 'puppet'}.`);
    if (d?.type === 'pts') fail('Path points are keyframed in the editor (double-click the line).');
    if (!['replace', 'merge', 'clear'].includes(mode)) fail('mode is replace, merge or clear.');
    const cur = it.anim?.[prop] || [];
    if (mode === 'clear') {
      if (cur.length) setStatic(L, prop, cur[0]);
      delete it.anim?.[prop];
      if (it.anim && !Object.keys(it.anim).length) delete it.anim;
      return { scene: s.name, layer: L.label, prop, keys: [], static: cur[0] ? (prop === 'pos' ? { x: cur[0].x, y: cur[0].y } : cur[0].v) : 'unchanged' };
    }
    if (!Array.isArray(keys) || !keys.length) fail('Give keys: [{ t, value, ease }] (for pos: { t, x, y, ease }).');
    const lim = prop === 'scale' ? (L.kind === 'art' ? [0.02, 3] : [0.2, 3]) : prop === 'scaleY' ? [-300, 300] : LIMITS[prop];
    const made = keys.map((k, i) => {
      const t = +k.t;
      if (!Number.isFinite(t) || t < 0 || t > 36000) fail(`key ${i + 1}: t is seconds from the scene's start.`);
      const ease = k.ease ?? 'inout';
      if (!EASES.includes(ease)) fail(`key ${i + 1}: ease is one of ${EASES.join(', ')}.`);
      const T = Math.round(t * 1000) / 1000;
      if (prop === 'pos') {
        const x = k.x ?? k.value?.x, y = k.y ?? k.value?.y;
        if (!Number.isFinite(+x) || !Number.isFinite(+y)) fail(`key ${i + 1}: pos needs x and y (fractions of the stage).`);
        return { t: T, x: +num(x, ...LIMITS.x).toFixed(4), y: +num(y, ...LIMITS.y).toFixed(4), ease };
      }
      const v = k.value ?? k.v;
      if (d) return { t: T, v: propValue(prop, v), ease };
      const x = num(v, ...lim);
      if (x === undefined) fail(`key ${i + 1}: ${prop} is a number, ${lim[0]} to ${lim[1]}.`);
      return { t: T, v: +x.toFixed(4), ease };
    });
    const byT = new Map();
    for (const k of mode === 'merge' ? cur : []) byT.set(k.t, k);
    for (const k of made) { for (const t of byT.keys()) if (Math.abs(t - k.t) < 0.04) byT.delete(t); byT.set(k.t, k); }
    (it.anim ||= {})[prop] = [...byT.values()].sort((x, y) => x.t - y.t);
    if (d?.fx && it.fx?.[prop] === undefined) (it.fx ||= {})[prop] = it.anim[prop][0].v; // (the effect is on)
    if (prop === 'scaleY' && it.scaleY === undefined) it.scaleY = it.anim.scaleY[0].v;
    return { scene: s.name, layer: L.label, prop, keys: it.anim[prop] };
  }

  /** A piece of art put in other scenes too (the editor's "Copy to all scenes"): the same id, so it stays put (or glides) from scene to scene. */
  function copyArt(comp, sceneRef, { art, to }) {
    const s = sceneOf(comp, sceneRef), L = layerOf(comp, s, art);
    if (L.kind !== 'art') fail('copy_art copies art; a puppet goes in a scene with place_puppet.');
    const targets = to === 'all' || to == null ? comp.scenes.filter((x) => x !== s) : (Array.isArray(to) ? to : [to]).map((r) => sceneOf(comp, r));
    const done = [], skipped = [];
    const src = layerKeys(comp, s), at = src.indexOf(L.key);
    for (const t of targets) {
      if (t === s) continue;
      if (isNest(L.item) && reaches(comp.scenes, L.item.ref, t.id)) { if (to === 'all' || to == null) continue; fail(`"${t.name}" can't show that scene: it would be inside itself.`); }
      if ((t.art || []).some((a) => a.id === L.item.id)) { skipped.push(t.name); continue; }
      const { in: _i, out: _o, locked: _l, ...copy } = structuredClone(L.item);
      if (copy.mask && !layerKeys(comp, t).includes(copy.mask.by)) delete copy.mask; // (what masks it here isn't in that scene)
      t.art = [...(t.art || []), copy];
      // the same place in its layers: just in front of whatever is behind it here, if that is there too
      const keys = layerKeys(comp, t).filter((k) => k !== L.key);
      const behind = src.slice(0, at).reverse().find((k) => keys.includes(k));
      keys.splice(behind ? keys.indexOf(behind) + 1 : at === 0 ? 0 : keys.length, 0, L.key);
      t.layers = keys;
      done.push(t.name);
    }
    return { art: L.item.id, copiedTo: done, ...(skipped.length ? { alreadyThere: skipped } : {}) };
  }

  // ---- more scene settings ---------------------------------------------------------------------------------------------------

  /** A copy of a scene, right after it (the editor's Duplicate): the same art ids, so pieces in both glide from one to the next. */
  function duplicateScene(comp, sceneRef, { name } = {}) {
    const s = sceneOf(comp, sceneRef);
    const copy = { ...structuredClone(s), id: uid(), name: String(name || `${s.name} (copy)`).slice(0, 80) };
    for (const l of copy.lanes || []) delete l.locked;
    for (const a of copy.art || []) delete a.locked;
    comp.scenes.splice(comp.scenes.indexOf(s) + 1, 0, copy);
    return { scene: comp.scenes.indexOf(copy) + 1, id: copy.id, name: copy.name };
  }

  /** looks: { film | tv | rays: true | false | { setting: value } }; null clears them all. */
  function setLooks(s, looks) {
    if (looks === undefined) return;
    if (looks === null) { delete s.stageFx; delete s.lookTimes; delete s.lookAnim; return; }
    if (typeof looks !== 'object' || Array.isArray(looks)) fail('looks is { film | tv | rays: true | false | { setting: value } }.');
    for (const [g, v] of Object.entries(looks)) {
      const keys = LOOK_GROUPS[g];
      if (!keys) fail(`There is no stage look "${g}". Looks: ${Object.keys(LOOK_GROUPS).join(', ')}.`);
      if (!v) { for (const k of keys) { delete s.stageFx?.[k]; delete s.lookAnim?.[k]; } if (s.lookAnim && !Object.keys(s.lookAnim).length) delete s.lookAnim; if (s.lookTimes) { delete s.lookTimes[g]; if (!Object.keys(s.lookTimes).length) delete s.lookTimes; } continue; }
      s.stageFx ||= {};
      for (const k of keys) if (s.stageFx[k] === undefined) s.stageFx[k] = SPROPS[k].dflt;
      if (typeof v === 'object') setLookTime(s, g, v);
      if (typeof v === 'object') for (const [k0, x] of Object.entries(v)) {
        if (LOOK_TIME_KEYS.includes(k0)) continue;
        const k = settingOf(keys, g, k0) || k0;
        if (!keys.includes(k)) fail(`The ${g} look has no "${k}". Its settings: ${keys.join(', ')}, and when it is on: ${LOOK_TIME_KEYS.join(', ')}.`);
        if (Array.isArray(x)) { setLookKeys(s, k, x); continue; }
        if (s.lookAnim?.[k]) { delete s.lookAnim[k]; if (!Object.keys(s.lookAnim).length) delete s.lookAnim; } // (a value: the same all through)
        if (SPROPS[k].type === 'color') { if (!isColour(x)) fail(`${k} must be a #rrggbb colour.`); s.stageFx[k] = x; }
        else { const n = num(x, ...SPROPS[k].lim); if (n === undefined) fail(`${k} is a number, ${SPROPS[k].lim.join(' to ')}.`); s.stageFx[k] = r2(n); }
      }
    }
    if (s.stageFx && !Object.keys(s.stageFx).length) delete s.stageFx;
  }

  /** Keyframes for a look setting: [{ t (seconds), v, ease? }]; [] takes them away. */
  function setLookKeys(s, k, list) {
    const d = SPROPS[k], byT = new Map();
    for (const [i, x] of list.entries()) {
      if (!x || typeof x !== 'object') fail(`${k} keyframe ${i + 1}: { t (seconds), v, ease? }.`);
      const t = num(x.t, 0, 36000);
      if (t === undefined) fail(`${k} keyframe ${i + 1}: t is a number of seconds.`);
      let v;
      if (d.type === 'color') { if (!isColour(x.v)) fail(`${k} keyframe ${i + 1}: v must be a #rrggbb colour.`); v = x.v; }
      else { v = num(x.v, ...d.lim); if (v === undefined) fail(`${k} keyframe ${i + 1}: v is a number, ${d.lim.join(' to ')}.`); v = r2(v); }
      if (x.ease !== undefined && !EASES.includes(x.ease)) fail(`${k} keyframe ${i + 1}: ease is one of ${EASES.join(', ')}.`);
      byT.set(Math.round(t * 1000) / 1000, { t: Math.round(t * 1000) / 1000, v, ease: x.ease || 'inout' });
    }
    const keys = [...byT.values()].sort((a, b) => a.t - b.t);
    if (keys.length) s.lookAnim = { ...(s.lookAnim || {}), [k]: keys };
    else if (s.lookAnim) { delete s.lookAnim[k]; if (!Object.keys(s.lookAnim).length) delete s.lookAnim; }
  }

  /** When look g is on: from (seconds; 0 = the start), until (seconds; null = the end), fade_in, fade_out (seconds). Only those given change. */
  function setLookTime(s, g, v) {
    if (!LOOK_TIME_KEYS.some((k) => k in v)) return;
    const o = { ...(s.lookTimes?.[g] || {}) }, secs = (k, hi) => { const n = num(v[k], 0, hi); if (n === undefined) fail(`${g}.${k} is a number of seconds, 0 to ${hi}.`); return Math.round(n * 10) / 10; };
    if ('from' in v) { const n = v.from == null ? 0 : secs('from', 3600); if (n > 0) o.in = n; else delete o.in; }
    if ('until' in v) { if (v.until == null) { delete o.out; delete o.fadeOut; } else o.out = secs('until', 3600); }
    if ('fade_in' in v) o.fadeIn = secs('fade_in', 30);
    if ('fade_out' in v) o.fadeOut = secs('fade_out', 30);
    if (o.out != null && o.out <= (o.in || 0)) fail(`${g}: until (${o.out}) must be after from (${o.in || 0}).`);
    if (o.in || o.out || o.fadeIn || o.fadeOut != null || o.off) s.lookTimes = { ...(s.lookTimes || {}), [g]: o }; else if (s.lookTimes) { delete s.lookTimes[g]; if (!Object.keys(s.lookTimes).length) delete s.lookTimes; }
  }

  /** Stage events: [{ t, type, dur?, setting: value… }], replacing them all; [] or null for none. */
  function setEvents(s, events) {
    if (events === undefined) return;
    if (events === null) { delete s.events; return; }
    if (!Array.isArray(events)) fail('events is [{ t, type, dur?, setting: value… }].');
    const list = events.map((x, i) => {
      const d = STAGE_EVENTS[x?.type], t = +x?.t;
      if (!d) fail(`event ${i + 1}: type is one of ${Object.keys(STAGE_EVENTS).join(', ')}.`);
      if (!Number.isFinite(t) || t < 0) fail(`event ${i + 1}: t is seconds from the scene's start.`);
      const ev = { id: uid(), t: Math.round(t * 10) / 10, type: x.type, dur: r2(num(x.dur, 0.1, 10) ?? d.dur) };
      for (const [k, p] of Object.entries(d.props)) {
        const v = x[k];
        if (v === undefined) { ev[k] = p.dflt; continue; }
        if (p.type === 'text') { if (typeof v !== 'string') fail(`event ${i + 1}: ${k} is text.`); ev[k] = v.slice(0, 200); }
        else if (p.type === 'color') { if (!/^#[0-9a-f]{6}$/i.test(v || '')) fail(`event ${i + 1}: ${k} must be a #rrggbb colour.`); ev[k] = v; }
        else { const n = num(v, ...p.lim); if (n === undefined) fail(`event ${i + 1}: ${k} is a number, ${p.lim.join(' to ')}.`); ev[k] = r2(n); }
      }
      for (const k of Object.keys(x)) if (!['t', 'type', 'dur', 'id'].includes(k) && !(k in d.props)) fail(`event ${i + 1}: ${x.type} has no "${k}". Its settings: ${Object.keys(d.props).join(', ')}.`);
      return ev;
    }).sort((a, b) => a.t - b.t);
    if (list.length) s.events = list; else delete s.events;
  }

  /** Click stops: the scene waits at each until the presenter clicks (or presses key). [{ t, key? }], replacing them all; [] for none. */
  function setStops(s, stops) {
    if (stops === undefined) return;
    if (stops === null) { delete s.stops; return; }
    if (!Array.isArray(stops)) fail('click_stops is [{ t, key? }].');
    const list = stops.map((x, i) => {
      const t = typeof x === 'number' ? x : +x?.t;
      if (!Number.isFinite(t) || t < 0) fail(`click stop ${i + 1}: t is seconds from the scene's start.`);
      const key = typeof x === 'object' && x.key ? String(x.key) : '';
      if (key && key.length !== 1) fail(`click stop ${i + 1}: key is one character (or leave it out: a click, →, Space, Enter or PageDown).`);
      return { id: uid(), t: Math.round(t * 10) / 10, ...(key ? { key: key.toLowerCase() } : {}) };
    }).sort((a, b) => a.t - b.t).filter((x, i, all) => !i || x.t > all[i - 1].t);
    if (list.length) s.stops = list; else delete s.stops;
  }

  // ---- the cast, after it is made -----------------------------------------------------------------------------------------------

  /** Change a cast member: name (its [after] / [as] in every clip follow), the puppet it is drawn as, colour, voice, home. */
  function updateCast(comp, { member, name, puppet, hue, voice, model, spot, scale, starts_hidden, profile }, puppets) {
    const c = castOf(comp, member), warnings = [];
    if (name !== undefined) {
      const nm = slugName(name);
      if (!nm) fail(`"${name}" is not a name a puppet can have (letters, digits, _ . -).`);
      if (nm !== String(name).trim()) warnings.push(`Named ${nm}: cast names have no spaces or other signs.`);
      if (comp.cast.some((x) => x !== c && x.name.toLowerCase() === nm.toLowerCase())) fail(`The cast already has a ${nm}.`);
      const old = c.name;
      c.name = nm;
      const re = new RegExp(`\\[(after|as)([ :]+)${old.replace(/[.]/g, '\\.')}(\\s*)\\]`, 'gi');
      let n = 0;
      for (const s of comp.scenes) for (const l of s.lanes) for (const k of l.clips || []) k.text = k.text.replace(re, (...m) => { n++; return `[${m[1]}${m[2]}${nm}${m[3]}]`; });
      if (n) warnings.push(`${n} [after ${old}] / [as ${old}] now name ${nm}.`);
    }
    if (puppet !== undefined) {
      const kind = puppets.find((p) => p.id === puppet || p.name.toLowerCase() === String(puppet).toLowerCase());
      if (!kind) fail(`There is no puppet "${puppet}". Installed: ${puppets.map((p) => p.id).join(', ')}`);
      if (isNarrator(c) !== isNarrator({ kind: kind.id })) fail('A puppet can\'t become a narrator (a voice only), or a narrator a puppet: add another cast member and give it the lines.');
      c.kind = kind.id;
    }
    voiceCheck(c, { spot, scale, starts_hidden, profile }, ['name', 'hue', 'voice', 'model']);
    if (hue !== undefined) { const h = num(hue, -3600, 3600); if (h === undefined) fail('hue is degrees.'); c.hue = Math.round(((h % 360) + 360) % 360); }
    c.voice ||= { engine: 'elevenlabs', elevenVoice: '', model: '', rate: 1 };
    if (voice !== undefined) c.voice.elevenVoice = voice ? String(voice) : '';
    if (model !== undefined) { const M = ['', 'eleven_turbo_v2_5', 'eleven_flash_v2_5', 'eleven_multilingual_v2']; if (!M.includes(model || '')) fail(`model is one of ${M.map((m) => m || '"" (the default)').join(', ')}.`); c.voice.model = model || ''; }
    c.home ||= { spot: 'center', scale: 1, hidden: false };
    if (spot !== undefined) { if (!SPOTS.includes(spot)) fail(`spot must be one of ${SPOTS.join(', ')}`); c.home.spot = spot; }
    if (scale !== undefined) { const v = num(scale, 0.2, 3); if (v === undefined) fail('scale is 0.2-3.'); c.home.scale = r4(v); }
    if (starts_hidden !== undefined) c.home.hidden = !!starts_hidden;
    if (profile !== undefined) { const p = profileFor(c, profile); if (p && p !== 'front') c.home.profile = p; else delete c.home.profile; }
    return { member: { id: c.id, name: c.name, puppet: c.kind || 'edgar', hue: c.hue || 0, voice: c.voice.elevenVoice || null, model: c.voice.model || '', home: c.home }, warnings };
  }

  /** Take a cast member out of the show, with its layers (and their clips) in every scene. */
  function removeCast(comp, member) {
    const c = castOf(comp, member);
    if (comp.cast.length < 2) fail('A show needs at least one cast member.');
    if (comp.scenes.some((s) => s.lanes.some((l) => l.who === c.id && l.locked))) fail(`${c.name} is locked in a scene; unlock the layer first (update_layer locked: false).`);
    let clips = 0, scenes = 0;
    for (const s of comp.scenes) {
      const l = s.lanes.find((x) => x.who === c.id);
      if (l) { clips += (l.clips || []).length; scenes++; }
      s.lanes = s.lanes.filter((x) => x.who !== c.id);
      if (s.layers) s.layers = s.layers.filter((k) => k !== 'p:' + c.id);
    }
    comp.cast = comp.cast.filter((x) => x !== c);
    const re = new RegExp(`\\[(after|as)[ :]+${c.name.replace(/[.]/g, '\\.')}\\s*\\]`, 'i');
    const dangling = comp.scenes.flatMap((s, i) => s.lanes.flatMap((l) => (l.clips || []).filter((k) => re.test(k.text)).map((k) => `scene ${i + 1}, clip ${k.id}`)));
    return { removed: c.name, scenes, clipsRemoved: clips, warnings: dangling.length ? [`These clips still say [after ${c.name}] or [as ${c.name}]; fix them with edit_clips: ${dangling.join('; ')}`] : [] };
  }

  // ---- audio tracks: music or sound under a run of scenes ------------------------------------------------------------------

  /** A track plays a sound file from the start of scene `from` to the end of scene `to` (the editor's "+ Track" on a sound). */
  async function addTrack(comp, { file, name, from, to, start, end, volume, loop, fadeIn, fadeOut, duck }) {
    if (!comp.scenes.length) fail('The show has no scenes yet: add_scene first.');
    const { data: lib } = await api('/api/audio');
    const f = lib.find((a) => a.file === file) || lib.find((a) => a.name.toLowerCase() === String(file).toLowerCase());
    if (!f) fail(`There is no sound "${file}". In the library: ${lib.map((a) => a.file).join(', ') || 'nothing'} (upload_asset kind "sound" adds one).`);
    const a = from == null ? comp.scenes[0] : sceneOf(comp, from);
    const b = to == null ? comp.scenes[comp.scenes.length - 1] : sceneOf(comp, to);
    if (comp.scenes.indexOf(b) < comp.scenes.indexOf(a)) fail('to is before from.');
    const t = {
      id: uid(), name: name ? String(name).slice(0, 40) : f.name, file: f.file, from: a.id, to: b.id,
      volume: r2(num(volume, 0, 100) ?? 60) / 100, loop: loop ?? true,
      fadeIn: r2(num(fadeIn, 0, 30) ?? 1), fadeOut: r2(num(fadeOut, 0, 30) ?? 2), duck: duck ?? true,
    };
    if (start != null && num(start, -3600, 3600)) t.start = r2(num(start, -3600, 3600)); // (below 0: it starts that far into its sound)
    if (end != null && num(end, 0, 3600) > 0) t.end = r2(num(end, 0, 3600));
    if (a === b && t.start != null && t.end != null && t.end <= t.start) fail('end is before start (they are both in the same scene).');
    (comp.tracks ||= []).push(t);
    return { track: t.id, name: t.name, file: t.file, scenes: `${a.name} to ${b.name}`, ...(t.start ? { start: t.start } : {}), ...(t.end ? { end: t.end } : {}), volume: Math.round(t.volume * 100), loop: t.loop, duck: t.duck };
  }

  /** Change a track: name, file, from / to, volume, loop, fades, ducking. */
  async function updateTrack(comp, { track, name, file, from, to, start, end, volume, loop, fadeIn, fadeOut, duck }) {
    const t = (comp.tracks || []).find((x) => x.id === track || x.name === track || x.file === track);
    if (!t) fail(`The show has no track "${track}". Tracks: ${(comp.tracks || []).map((x) => x.name).join(', ') || 'none'}.`);
    if (file !== undefined) {
      const { data: lib } = await api('/api/audio');
      const f = lib.find((a) => a.file === file) || lib.find((a) => a.name.toLowerCase() === String(file).toLowerCase());
      if (!f) fail(`There is no sound "${file}". In the library: ${lib.map((a) => a.file).join(', ') || 'nothing'}.`);
      t.file = f.file;
    }
    if (name !== undefined) t.name = String(name || t.file).slice(0, 40);
    // start / end: seconds into its first / last scene; a scene change drops the one that belonged to the old scene
    if (from !== undefined) { const id = sceneOf(comp, from).id; if (id !== t.from) delete t.start; t.from = id; }
    if (to !== undefined) { const id = sceneOf(comp, to).id; if (id !== t.to) delete t.end; t.to = id; }
    for (const [k, v] of [['start', start], ['end', end]]) {
      if (v === undefined) continue;
      if (v === null || +v === 0) { delete t[k]; continue; }
      const x = num(v, k === 'start' ? -3600 : 0, 3600);
      if (x === undefined) fail(`${k} is seconds into the track's ${k === 'start' ? 'first' : 'last'} scene${k === 'start' ? ' (below 0: that far into its sound)' : ''}.`);
      t[k] = r2(x);
    }
    const ia = comp.scenes.findIndex((x) => x.id === t.from), ib = comp.scenes.findIndex((x) => x.id === t.to);
    if (ia >= 0 && ib >= 0 && ib < ia) fail('to is before from.');
    if (t.from === t.to && t.start > 0 && t.end > 0 && t.end <= t.start) fail('end must be after start (they are in the same scene).');
    if (volume !== undefined) t.volume = r2(num(volume, 0, 100) ?? 60) / 100;
    if (loop !== undefined) t.loop = !!loop;
    if (fadeIn !== undefined) t.fadeIn = r2(num(fadeIn, 0, 30) ?? 1);
    if (fadeOut !== undefined) t.fadeOut = r2(num(fadeOut, 0, 30) ?? 2);
    if (duck !== undefined) t.duck = !!duck;
    return { track: t.id, name: t.name, file: t.file, scenes: `${comp.scenes[ia]?.name} to ${comp.scenes[ib]?.name}`, ...(+t.start ? { start: +t.start } : {}), ...(+t.end > 0 ? { end: +t.end } : {}), volume: Math.round(t.volume * 100), loop: t.loop, fadeIn: t.fadeIn, fadeOut: t.fadeOut, duck: t.duck };
  }

  // ---- whole shows: rename / move, duplicate, delete, folders -----------------------------------------------------------------

  const showPath = (p) => { const rel = String(p || '').trim().replace(/\.json$/i, '').replace(/^\/+|\/+$/g, ''); if (!rel) fail('Give a path, like "My show" or "Folder/My show".'); return rel; };

  /** Rename or move a show: the same show (its id) saved at a new path; the server moves its file. */
  async function moveShow(ref, to) {
    const rel = showPath(to);
    const { path, comp } = await findShow(ref);
    const { shows } = await listShows();
    if (shows.some((x) => x.path.toLowerCase() === rel.toLowerCase() && x.comp.id !== comp.id)) fail(`There is already a show at "${rel}".`);
    const name = rel.split('/').pop(), saved = await changeShow(comp.id, (c) => { c.name = name; }, { to: rel });
    return { from: path, path: saved.path, name };
  }

  /** A free path like rel: "Name (copy)", "Name (copy 2)", … */
  function freePath(shows, rel) {
    const taken = new Set(shows.map((x) => x.path.toLowerCase()));
    if (!taken.has(rel.toLowerCase())) return rel;
    for (let i = 2; ; i++) { const p = `${rel} ${i}`; if (!taken.has(p.toLowerCase())) return p; }
  }

  /** A copy of a show, with a new id (the editor's Duplicate / Save As). */
  async function duplicateShow(ref, to) {
    const { path, comp } = await findShow(ref);
    const { shows } = await listShows();
    let rel;
    if (to) { rel = showPath(to); if (shows.some((x) => x.path.toLowerCase() === rel.toLowerCase())) fail(`There is already a show at "${rel}".`); }
    else rel = freePath(shows, `${path} (copy)`);
    const copy = { ...structuredClone(comp), id: uid(), name: rel.split('/').pop(), created: Date.now() };
    const saved = await save(rel, copy);
    await api('/api/assets/import', { method: 'POST', body: { to: copy.id, from: comp.id } }); // (the assets it has but doesn't use, too)
    return { from: path, path: saved.path, id: copy.id };
  }

  /** Delete a show: its file goes to the server's trash (data/shows/.trash). */
  async function deleteShow(ref) {
    const { path } = await findShow(ref);
    const { shows } = await listShows();
    if (shows.length < 2) fail('That is the only show; the theatre keeps at least one.');
    const { data } = await api(`/api/shows?${new URLSearchParams({ path })}`, { method: 'DELETE' });
    return { deleted: data.deleted, note: 'It is in the trash: Trash on the start screen of the editor puts it back.' };
  }

  async function createFolder(p) {
    const { data } = await api('/api/shows/folder', { method: 'POST', body: { path: showPath(p) } });
    return { folder: data.path };
  }

  // ---- library deletes that touch shows ----------------------------------------------------------------------------------------

  /** Shows that use a library file or a puppet: [{ path, scenes / cast }]. */
  async function usesOf({ art, sound, puppet }) {
    const { shows } = await listShows();
    return shows.map((x) => ({
      path: x.path, comp: x.comp,
      art: art ? x.comp.scenes.filter((s) => (s.art || []).some((a) => a.file === art)) : [],
      tracks: sound ? (x.comp.tracks || []).filter((t) => t.file === sound) : [],
      cast: puppet ? x.comp.cast.filter((c) => (c.kind || 'edgar') === puppet) : [],
    })).filter((u) => u.art.length || u.tracks.length || u.cast.length);
  }

  /** Files other shows have into this one too. from: a show; files: only these (files or names), else all it has. */
  async function importAssets(ref, { from, files }) {
    const to = await findShow(ref), src = from ? await findShow(from) : null, q = src ? `?show=${encodeURIComponent(src.comp.id)}` : '';
    if (!src && !files?.length) fail('Say which show to import from, or which files.');
    const [{ data: art }, { data: audio }] = await Promise.all([api('/api/art' + q), api('/api/audio' + q)]);
    const pick = { art: [], audio: [] };
    if (!files?.length) { pick.art = art.map((f) => f.file); pick.audio = audio.map((f) => f.file); }
    for (const x of files || []) {
      const is = (f) => f.file === x || f.name.toLowerCase() === String(x).toLowerCase(), a = art.find(is), s = audio.find(is);
      if (!a && !s) fail(`${src ? `"${src.path}" has` : 'There is'} no art or sound "${x}" (list_library gives the files).`);
      if (a) pick.art.push(a.file);
      if (s) pick.audio.push(s.file);
    }
    const { data } = await api('/api/assets/import', { method: 'POST', body: { to: to.comp.id, ...pick } });
    return { show: to.path, ...(src ? { from: src.path } : {}), art: data.art, audio: data.audio };
  }

  /** Delete a sound: from one show (its tracks that use it go too), or from every show (tracks stay, silent). */
  async function deleteSound(file, show = null) {
    if (!show) {
      const uses = await usesOf({ sound: file });
      await api(`/api/audio/${encodeURIComponent(file)}`, { method: 'DELETE' });
      return { deleted: file, ...(uses.length ? { warning: `Tracks in ${uses.map((u) => u.path).join(', ')} used it and are now silent: remove_track or update_track them.` } : {}) };
    }
    const { path, comp } = await findShow(show), tracks = (comp.tracks || []).filter((t) => t.file === file);
    if (tracks.length) await changeShow(comp.id, (c) => { c.tracks = c.tracks.filter((t) => t.file !== file); return {}; });
    const { data } = await api(`/api/audio/${encodeURIComponent(file)}?show=${encodeURIComponent(comp.id)}`, { method: 'DELETE' });
    return { ...leftOver(data), from: path, removedTracks: tracks.map((t) => t.name) };
  }
  /** What the server said of a file taken out of one show. */
  const leftOver = (data) => (data.keptFor ? { removed: data.removed, note: `The file stays: ${data.keptFor.length} other show${data.keptFor.length === 1 ? ' has' : 's have'} it.` } : { deleted: data.deleted });

  /** Delete art, taking it out of the scenes that use it first (as the editor does): of one show, or (no show) of every one. Refused if any of it is locked. */
  async function deleteArtFile(file, show = null) {
    const only = show ? await findShow(show) : null;
    const uses = (await usesOf({ art: file })).filter((u) => !only || u.path === only.path);
    const locked = uses.flatMap((u) => u.art.filter((s) => s.art.some((a) => a.file === file && a.locked)).map((s) => `${u.path}: ${s.name}`));
    if (locked.length) fail(`${file} is locked in ${locked.join('; ')}. Unlock it there first.`);
    const changed = [];
    for (const u of uses) {
      await changeShow(u.path, (comp) => {
        for (const s of comp.scenes) {
          const gone = (s.art || []).filter((a) => a.file === file).map((a) => 'a:' + a.id);
          if (!gone.length) continue;
          s.art = s.art.filter((a) => a.file !== file);
          if (s.layers) s.layers = s.layers.filter((k) => !gone.includes(k));
        }
        return {};
      });
      changed.push(u.path);
    }
    const { data } = await api(`/api/art/${encodeURIComponent(file)}${only ? `?show=${encodeURIComponent(only.comp.id)}` : ''}`, { method: 'DELETE' });
    return { ...leftOver(data), takenOutOf: changed };
  }

  function removeTrack(comp, ref) {
    const t = (comp.tracks || []).find((x) => x.id === ref || x.name === ref || x.file === ref);
    if (!t) fail(`The show has no track "${ref}". Tracks: ${(comp.tracks || []).map((x) => x.name).join(', ') || 'none'}.`);
    comp.tracks = comp.tracks.filter((x) => x !== t);
    return { removed: t.id, name: t.name };
  }

  // ---- reading and checking ------------------------------------------------------------------------------------------------

  /** One layer, as a model needs it to change it: every field that is set (the clips too, for a puppet). */
  function layerSummary(comp, s, L) {
    const it = L.item, opt = (k, v = it[k]) => (v !== undefined && v !== null && v !== '' ? { [k]: v } : {});
    const common = {
      ...(it.in ? { in: it.in } : {}), ...opt('out'), ...opt('rot', it.rot || undefined), ...opt('opacity'), ...opt('scaleY'), ...opt('anchor'),
      ...(it.trans?.in ? { enter: it.trans.in } : {}), ...(it.trans?.out ? { exit: it.trans.out } : {}),
      ...(it.mask ? { mask: { layer: it.mask.by, ...(({ by, ...m }) => m)(it.mask) } } : {}),
      ...opt('blend'), ...(it.fx ? { effects: it.fx } : {}), ...(it.off ? { visible: false } : {}), ...(it.locked ? { locked: true } : {}),
      ...(it.anim ? { keyframes: it.anim } : {}), ...(it.loopKeys ? { loop_keys: { from: it.loopKeys.at, every: it.loopKeys.dur } } : {}),
    };
    if (it.is3d || KINDS_3D.includes(it.type)) for (const k of ['is3d', 'z', 'scaleZ', 'rotX', 'rotY']) Object.assign(common, opt(k)); // (3D: where it is in depth)
    if (L.kind === 'puppet') {
      return {
        puppet: L.cast.name, layer: L.key,
        ...(it.spot ? { spot: it.spot } : it.x != null ? { x: it.x, y: it.y } : {}), ...opt('scale'), ...opt('profile'), ...common,
        ...Object.fromEntries(Object.keys(HABITS).filter((k) => it[k] !== undefined).map((k) => [k, it[k]])),
        clips: (it.clips || []).map((c) => ({ id: c.id, t: c.t, kind: c.kind, text: c.text, ...(c.len > 0 ? { len: r2(c.len) } : {}), ...(c.voice ? { voice: c.voice } : {}) })),
      };
    }
    const look = {};
    if (it.type === 'scene') { const x = comp.scenes.find((q) => q.id === it.ref); Object.assign(look, { scene: x ? x.name : '(deleted)', scene_id: it.ref, ...(it.loop ? { loop: true, ...opt('loop_from', it.loopFrom) } : {}) }); }
    if (it.type === 'text') for (const k of ['text', 'font', 'size', 'color', 'bold', 'italic', 'align', 'outline', 'outlineW', 'bg', 'box', 'spacing', 'reveal']) Object.assign(look, opt(k));
    if (it.type === 'text' && it.tfx?.length) look.text_effects = it.tfx.map(textFxOut);
    if (it.type === 'shape') for (const k of ['shape', 'aspect', 'fill', 'stroke', 'strokeW', 'corner', 'points', 'inner', 'sides']) Object.assign(look, opt(k));
    if (it.type === 'shape' || it.type === 'path') for (const k of ['fill', 'stroke']) if (it[k] && it[k + 'Grad']) look[k + '_gradient'] = { type: it[k + 'Grad'], to: it[k + '2'], ...(it[k + 'Stops']?.length ? { stops: it[k + 'Stops'] } : {}), ...(it[k + 'Grad'] === 'linear' ? { angle: it[k + 'Angle'] ?? XPROPS[k + 'Angle'].dflt } : {}) };
    if (it.type === 'path') { for (const k of ['closed', 'stroke', 'fill', 'strokeW', 'dash', 'cap', 'join', 'arrowS', 'arrowE', 'trimStart', 'trimEnd', 'trimOffset', 'dashOffset']) Object.assign(look, opt(k)); look.points = (it.pts || []).length; }
    if (it.type === 'vector') { look.shapes = (it.items || []).length; for (const k of ['trimStart', 'trimEnd', 'trimOffset', 'dashOffset']) Object.assign(look, opt(k)); }
    if (it.type === 'chart') for (const k of ['chart', 'd3', 'depth', 'title', 'labels', 'series', 'colors', 'values', 'legend', 'axis', 'grid', 'build', 'grow', 'bg', 'bgAlpha', 'ink', 'border', 'borderW', 'round', 'aspect', 'callPoint', 'callSeries', 'callAmount', 'callPull', 'callSize', 'callDim', ...GAUGE_FIELDS]) if (it.chart !== 'gauge' || !Array.isArray(it[k]) || it[k].length) Object.assign(look, opt(k));
    if (KINDS_3D.includes(it.type)) for (const k of ['shape', 'text', 'font', 'bold', 'file', 'clip', 'clipSpeed', 'aim', 'light', 'shadows', 'color', 'metal', 'rough', 'depth', 'bevel', 'zoom', 'tx', 'ty', 'tz', 'intensity', 'cone', 'feather', 'shadowDark', 'castShadow', 'acceptShadow', 'unlit']) Object.assign(look, opt(k));
    return {
      id: it.id, layer: L.key, ...(it.type ? { type: it.type } : { file: it.file }), ...opt('name'),
      x: it.x, y: it.y, w: it.w, ...(it.flip ? { flip: true } : {}), ...(it.hidden ? { hidden: true } : {}), ...common,
      ...(Object.keys(look).length ? { look } : {}),
    };
  }

  /** What happens in a scene, compact: for a model to read. */
  function sceneSummary(comp, s, i) {
    const cast = new Map(comp.cast.map((c) => [c.id, c]));
    return {
      scene: i + 1, id: s.id, name: s.name,
      ...(s.hidden ? { hidden: true } : {}),
      duration: s.duration ?? 'auto',
      trigger: s.trigger?.type === 'delay' ? `delay ${s.trigger.delay}s` : s.trigger?.type || 'click',
      ...(s.repeat ? { repeat: s.repeat } : {}),
      ...(s.transition ? { transition: s.transition } : {}),
      ...(s.stops?.length ? { clickStops: s.stops.map((x) => (x.key ? { t: x.t, key: x.key } : x.t)) } : {}),
      ...(s.stageFx ? { looks: s.stageFx } : {}),
      ...(s.lookTimes ? { lookTimes: s.lookTimes } : {}),
      ...(s.lookAnim ? { lookKeyframes: s.lookAnim } : {}),
      ...(s.events?.length ? { events: s.events.map(({ id, ...e }) => e) } : {}),
      layersBackToFront: layerKeys(comp, s),
      puppets: (s.lanes || []).map((l) => (cast.has(l.who) ? layerSummary(comp, s, { kind: 'puppet', item: l, cast: cast.get(l.who), key: 'p:' + l.who }) : { puppet: `(missing ${l.who})`, clips: l.clips || [] })),
      art: (s.art || []).map((a) => layerSummary(comp, s, { kind: 'art', item: a, key: 'a:' + a.id })),
    };
  }

  async function getShow(ref, { scene } = {}) {
    const { path, comp, modified } = await findShow(ref);
    const scenes = scene ? [sceneOf(comp, scene)] : comp.scenes;
    return {
      path, name: comp.name, id: comp.id, modified: new Date(modified).toISOString(),
      cast: comp.cast.map((c) => ({ id: c.id, name: c.name, puppet: c.kind || 'edgar', hue: c.hue || 0, home: c.home, ...(c.voice?.elevenVoice ? { voice: c.voice.elevenVoice } : {}), ...(c.voice?.model ? { model: c.voice.model } : {}) })),
      scenes: scenes.map((s) => sceneSummary(comp, s, comp.scenes.indexOf(s))),
      tracks: (comp.tracks || []).map((t) => ({ id: t.id, name: t.name, file: t.file, from: comp.scenes.findIndex((s) => s.id === t.from) + 1, to: comp.scenes.findIndex((s) => s.id === t.to) + 1, ...(+t.start ? { start: +t.start } : {}), ...(+t.end > 0 ? { end: +t.end } : {}), volume: Math.round((t.volume ?? 0.6) * 100), loop: t.loop, fadeIn: t.fadeIn ?? 1, fadeOut: t.fadeOut ?? 2, ...(t.duck === false ? { duck: false } : {}) })),
    };
  }

  /** Clips that overlap or fall outside their puppet's time in the scene. */
  function timingWarnings(comp, s) {
    const out = [];
    for (const l of s.lanes || []) {
      const name = comp.cast.find((c) => c.id === l.who)?.name || '?';
      const says = (l.clips || []).filter((c) => c.kind !== 'act');
      for (const c of l.clips || []) {
        if (l.in && c.t < l.in) out.push(`${name}'s clip at ${c.t}s is before they come in (${l.in}s): it won't play.`);
        if (l.out != null && c.t >= l.out) out.push(`${name}'s clip at ${c.t}s is after they leave (${l.out}s): it won't play.`);
        if (s.duration && c.t >= s.duration) out.push(`${name}'s clip at ${c.t}s is after the scene ends (${s.duration}s): it won't play.`);
      }
      for (let i = 1; i < says.length; i++) {
        const a = says[i - 1], len = a.len > 0 ? a.len : clipEstimate('say', a.text);
        if (says[i].t < a.t + len - 0.05) out.push(`${name}'s line at ${a.t}s takes about ${r2(len)}s, so the line at ${says[i].t}s cuts it off. Start the next one at ${r2(a.t + len + 0.2)}s or later.`);
      }
    }
    // different puppets may talk at once; say so, in case they were meant to take turns
    const lines = (s.lanes || []).flatMap((l) => (l.clips || []).filter((c) => c.kind !== 'act').map((c) => ({ who: comp.cast.find((x) => x.id === l.who)?.name || '?', t: c.t, end: c.t + (c.len > 0 ? c.len : clipEstimate('say', c.text)) }))).sort((a, b) => a.t - b.t);
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length && lines[j].t < lines[i].end - 0.05; j++) {
      if (lines[j].who !== lines[i].who) out.push(`${lines[j].who}'s line at ${lines[j].t}s talks over ${lines[i].who}'s (${lines[i].t}s, about ${r2(lines[i].end - lines[i].t)}s long). Fine if meant; to take turns, start it at ${r2(lines[i].end + 0.2)}s.`);
    }
    return [...new Set(out)];
  }

  async function validateShow(ref) {
    const { path, comp } = await findShow(ref);
    const fx = await syncEffects(comp);
    await loadActs();
    const puppets = await installedPuppets();
    const [{ data: art }, { data: sounds }] = await Promise.all([api('/api/art'), api('/api/audio')]);
    const problems = [], warnings = [];
    for (const c of comp.cast) if (!puppets.some((p) => p.id === (c.kind || 'edgar'))) problems.push(`Cast member ${c.name} is a "${c.kind}" puppet, which is not installed (it will be drawn as Edgar).`);
    if (!comp.scenes.length) problems.push('The show has no scenes.');
    else if (comp.scenes.every((s) => s.hidden)) warnings.push('Every scene is hidden: there is nothing to present (update_scene hidden: false).');
    for (const id of usedEffectIds(comp)) if (!fx.known.includes(id)) problems.push(`It uses the custom effect "${id}", which is neither in the library nor carried by the show: that part won't play. create_effect it again, or take it off.`);
    for (const b of fx.bad) warnings.push(`Custom effect ${b.id} doesn't check out and is left out: ${b.error}`);
    for (const t of comp.tracks || []) if (!sounds.some((f) => f.file === t.file)) problems.push(`Track "${t.name}": sound ${t.file} is not in the sound library.`);
    comp.scenes.forEach((s, i) => {
      const at = `Scene ${i + 1} "${s.name}"`;
      for (const l of s.lanes || []) {
        const c = comp.cast.find((x) => x.id === l.who);
        if (!c) { problems.push(`${at}: a layer belongs to a puppet that is not in the cast (${l.who}).`); continue; }
        for (const k of l.clips || []) for (const p of clipProblems(s, k.text, c)) problems.push(`${at}, ${c.name} at ${k.t}s (${k.id}): ${p}`);
        const facing = [l.profile, c.home?.profile].find(Boolean);
        if (facing && !profilesOf(manifests.get(c.kind || 'edgar')).includes(facing)) warnings.push(`${at}: ${c.name} is set to its ${facing} profile, which the puppet doesn't have (it is seen from the front).`);
        for (const w of profileWarnings(s, l, c)) warnings.push(`${at}, ${w}`);
      }
      for (const a of (s.art || []).filter(isNest)) {
        const x = comp.scenes.find((q) => q.id === a.ref), out = leftOut(x);
        if (!x) problems.push(`${at}: the layer "${a.name || a.id}" shows a scene that was deleted.`);
        else if (out.length) warnings.push(`${at}: "${x.name}" plays inside it, where its ${out.join(', ')} are not shown.`);
      }
      for (const a of s.art || []) if (a.file && !art.some((f) => f.file === a.file)) problems.push(`${at}: art ${a.file} is not in the art library.`);
      for (const w of timingWarnings(comp, s)) warnings.push(`${at}: ${w}`);
      if (!(s.lanes || []).some((l) => l.clips?.length) && !(s.art || []).length) warnings.push(`${at} is empty.`);
    });
    return { path, ok: !problems.length, problems, warnings };
  }

  return {
    listShows, findShow, sceneOf, castOf, changeShow, createShow, installedPuppets, addCast, updateCast, removeCast,
    addScene, updateScene, deleteScene, duplicateScene, moveIntoScene, placePuppet, removePuppet, addClips, editClips,
    addArt, removeArt, copyArt, updateLayer, setKeyframes, addTrack, updateTrack, removeTrack,
    moveShow, duplicateShow, deleteShow, createFolder, usesOf, importAssets, deleteArtFile, deleteSound, getShow, validateShow, syncEffects,
  };
}
