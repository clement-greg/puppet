// Shows (compositions) for the MCP tools: find, read, change and check them, through the server's /api/shows.
// The format is app.js's (see the comments there: newScene, clips, scene art, transitions). Every change loads the show, changes it and
// saves it with base = the time it was loaded, so it never silently overwrites an edit made in the editor meanwhile (it tries again once).
// An open editor page takes the new version when it is next focused (freshenShow in app.js).

import { SPOTS, SCENE_TRANSITIONS, SCENE_TRANSITION_DIRS, LAYER_TRANSITIONS, TRIGGERS, CHART_TYPES, checkClipText, hasWords, clipEstimate } from './catalog.mjs';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** The show functions, working through api (see api.mjs). */
export function createShows(api) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : undefined);
  const fail = (msg) => { throw new Error(msg); };

  // ---- finding things --------------------------------------------------------------------------------------------------

  async function listShows() {
    const { data } = await api('/api/shows');
    return data;
  }

  /** A show by its path ("Folder/Name"), its name or its id: { path, comp, modified }. */
  async function findShow(ref) {
    const { shows } = await listShows();
    const k = String(ref || '').trim().replace(/\.json$/i, '').toLowerCase();
    const hit = shows.find((s) => s.path.toLowerCase() === k) || shows.find((s) => s.comp.id === ref)
      || shows.filter((s) => String(s.comp.name).toLowerCase() === k).sort((a, b) => b.modified - a.modified)[0];
    if (!hit) fail(`There is no show "${ref}". Shows: ${shows.map((s) => s.path).join(', ') || 'none'}`);
    return hit;
  }

  /** A scene by its id, its number (1 = the first) or its name. */
  function sceneOf(comp, ref) {
    if (ref == null || ref === '') fail('Which scene? Give its number (1 = the first), its name or its id.');
    const s = comp.scenes.find((x) => x.id === ref)
      || (/^\d+$/.test(String(ref)) ? comp.scenes[+ref - 1] : null)
      || comp.scenes.find((x) => String(x.name).toLowerCase() === String(ref).toLowerCase());
    if (!s) fail(`The show has no scene "${ref}". Scenes: ${comp.scenes.map((x, i) => `${i + 1}. ${x.name}`).join('; ')}`);
    return s;
  }

  /** A cast member by name or id. */
  function castOf(comp, ref) {
    const c = comp.cast.find((x) => x.id === ref) || comp.cast.find((x) => x.name.toLowerCase() === String(ref).toLowerCase());
    if (!c) fail(`The show's cast has no "${ref}". Cast: ${comp.cast.map((x) => x.name).join(', ') || 'nobody'}. Add one with add_cast_member.`);
    return c;
  }

  // ---- saving ----------------------------------------------------------------------------------------------------------

  async function save(path, comp, base) {
    const q = new URLSearchParams({ path });
    if (base) q.set('base', String(base));
    const { status, data } = await api(`/api/shows?${q}`, { method: 'PUT', body: comp });
    if (status === 409 && data?.stale) return { stale: true };
    if (status === 409) fail(`Another show is already saved as "${path}".`);
    return data;
  }

  /** Load a show, let change(comp) edit it (its return value is passed back), save it. Retries once if the file changed meanwhile. */
  async function changeShow(ref, change) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { path, comp, modified } = await findShow(ref);
      const out = await change(comp);
      const saved = await save(path, comp, modified);
      if (!saved.stale) return { path, ...out };
    }
    fail('The show keeps changing (is someone editing it right now?). Try again.');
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
    const saved = await save(rel, comp, 0);
    return { path: saved.path, id: comp.id, cast: comp.cast.map((c) => c.name), scenes: ['Scene 1'], warnings };
  }

  // ---- the cast ----------------------------------------------------------------------------------------------------------

  async function installedPuppets() {
    const { data } = await api('/api/puppets');
    return [{ id: 'edgar', name: 'Edgar', about: 'letter puppet (built in)', defaults: { scale: 0.7 } }, ...data];
  }

  const HUES = [0, 200, 110, 285, 45, 330, 160];
  /** Add a cast member: { puppet (an installed puppet's id), name, spot, scale, hue, voice }. Returns warnings. */
  function addCast(comp, { puppet = 'edgar', name, spot, scale, hue, voice } = {}, puppets) {
    const kind = puppets.find((p) => p.id === puppet || p.name.toLowerCase() === String(puppet).toLowerCase());
    if (!kind) fail(`There is no puppet "${puppet}". Installed: ${puppets.map((p) => p.id).join(', ')}`);
    const warnings = [];
    const nm = String(name || kind.name).trim().slice(0, 40);
    if (!/^[\p{L}\p{N} .'-]+$/u.test(nm)) fail(`"${nm}" is not a name a puppet can have (letters, digits, spaces, . ' -).`);
    if (comp.cast.some((c) => c.name.toLowerCase() === nm.toLowerCase())) fail(`The cast already has a ${nm}. Give this one another name.`);
    const used = new Set(comp.cast.map((c) => c.home?.spot));
    const where = spot && SPOTS.includes(spot) ? spot : ['right', 'left', 'bottomRight', 'bottomLeft', 'topRight', 'topLeft'].find((s) => !used.has(s)) || 'center';
    if (spot && !SPOTS.includes(spot)) warnings.push(`"${spot}" is not a spot; ${nm} stands ${where}.`);
    const same = comp.cast.filter((c) => (c.kind || 'edgar') === kind.id);
    const h = Number.isFinite(+hue) ? +hue : same.length ? HUES.find((x) => !same.some((c) => (c.hue || 0) === x)) ?? 0 : kind.defaults?.hue || 0;
    const v = { engine: 'elevenlabs', elevenVoice: voice || kind.defaults?.voice?.elevenVoice || comp.cast[0]?.voice?.elevenVoice || '', model: kind.defaults?.voice?.model || '', rate: 1 };
    const c = { id: uid(), name: nm, kind: kind.id, hue: h, voice: v, home: { spot: where, scale: num(scale, 0.2, 3) ?? (kind.defaults?.scale > 0 ? kind.defaults.scale : 1), hidden: false } };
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
    const out = { type, dur: num(tr.dur, 0.1, 10) ?? 0.8 };
    if (['push', 'wipe', 'reveal', 'cover'].includes(type)) out.dir = SCENE_TRANSITION_DIRS.includes(tr.dir) ? tr.dir : 'right';
    s.transition = out;
  }
  function setDuration(s, d) {
    if (d === undefined) return;
    if (d === null || d === 'auto' || d === 0) delete s.duration;
    else { const v = num(d, 0.5, 3600); if (v === undefined) fail('duration is seconds, or "auto"'); s.duration = r2(v); }
  }

  function addScene(comp, { name, at, duration, trigger, transition, puppets = [] }) {
    const s = { id: uid(), name: String(name || `Scene ${comp.scenes.length + 1}`).slice(0, 80), lanes: [], trigger: { type: 'click', delay: 2 }, tl: 1 };
    setTrigger(s, trigger); setTransition(s, transition); setDuration(s, duration);
    for (const p of puppets) s.lanes.push({ id: uid(), who: castOf(comp, p).id, clips: [] });
    const i = at ? Math.max(0, Math.min(comp.scenes.length, +at - 1)) : comp.scenes.length;
    comp.scenes.splice(i, 0, s);
    return { scene: i + 1, id: s.id, name: s.name };
  }

  function updateScene(comp, ref, { name, duration, trigger, transition, move_to }) {
    const s = sceneOf(comp, ref);
    if (name) s.name = String(name).slice(0, 80);
    setTrigger(s, trigger); setTransition(s, transition); setDuration(s, duration);
    if (move_to) { comp.scenes.splice(comp.scenes.indexOf(s), 1); comp.scenes.splice(Math.max(0, Math.min(comp.scenes.length, +move_to - 1)), 0, s); }
    return { scene: comp.scenes.indexOf(s) + 1, id: s.id, name: s.name };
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

  /** Put a puppet in a scene, or change when and where it is: in / out (seconds), spot or x / y (fractions of the stage), scale. */
  function placePuppet(comp, sceneRef, { puppet, in: tin, out: tout, spot, x, y, scale, enter, exit }) {
    const s = sceneOf(comp, sceneRef), c = castOf(comp, puppet), l = laneOf(s, c, true);
    if (tin !== undefined) { if (tin === null || +tin <= 0) delete l.in; else l.in = r2(num(tin, 0, 3600)); }
    if (tout !== undefined) { if (tout === null) delete l.out; else l.out = r2(num(tout, 0, 3600)); }
    if (spot !== undefined) { if (spot && !SPOTS.includes(spot)) fail(`spot must be one of ${SPOTS.join(', ')}`); delete l.x; delete l.y; if (spot) l.spot = spot; else delete l.spot; }
    if (x !== undefined || y !== undefined) { delete l.spot; l.x = r2(num(x ?? l.x ?? 0.5, -0.5, 1.5)); l.y = r2(num(y ?? l.y ?? 0.6, -0.5, 1.5)); }
    if (scale !== undefined) { if (scale === null) delete l.scale; else l.scale = r2(num(scale, 0.2, 3)); }
    for (const [k, v] of [['in', enter], ['out', exit]]) {
      if (v === undefined) continue;
      l.trans ||= {};
      if (!v || v === 'none') delete l.trans[k];
      else { const type = typeof v === 'string' ? v : v.type; if (!LAYER_TRANSITIONS.includes(type)) fail(`enter / exit must be one of ${LAYER_TRANSITIONS.join(', ')}`); l.trans[k] = { type, dur: num(v.dur, 0.1, 10) ?? 0.8 }; }
      if (!Object.keys(l.trans).length) delete l.trans;
    }
    if (l.in != null && l.out != null && l.out <= l.in) fail('out must be after in.');
    return { scene: s.name, puppet: c.name, in: l.in ?? 0, out: l.out ?? 'end of scene', place: l.spot || (l.x != null ? { x: l.x, y: l.y } : `home (${c.home?.spot})`), scale: l.scale ?? 'home' };
  }

  function removePuppet(comp, sceneRef, puppet) {
    const s = sceneOf(comp, sceneRef), c = castOf(comp, puppet), l = laneOf(s, c);
    s.lanes.splice(s.lanes.indexOf(l), 1);
    s.layers = (s.layers || []).filter((k) => k !== 'p:' + c.id);
    return { scene: s.name, removed: c.name, clipsRemoved: l.clips.length };
  }

  const artNamesOf = (s) => (s.art || []).map((a) => a.name || (a.type === 'text' ? String(a.text || '').split('\n')[0] : a.file?.replace(/\.\w+$/, ''))).filter(Boolean);

  /** Check one clip's text for the scene: problems as strings. */
  function clipProblems(s, text) { return checkClipText(text, { artNames: artNamesOf(s) }).map((p) => p.problem); }

  /** Add clips: [{ puppet, t, text, kind?, voice? }]. A puppet not in the scene is put in it. Refuses the lot if any clip's [actions] are wrong. */
  function addClips(comp, sceneRef, clips) {
    const s = sceneOf(comp, sceneRef);
    if (!Array.isArray(clips) || !clips.length) fail('Give at least one clip.');
    const problems = [];
    clips.forEach((k, i) => {
      if (!Number.isFinite(+k.t) || +k.t < 0) problems.push(`clip ${i + 1}: t is the start time in seconds (0 or more)`);
      if (!String(k.text || '').trim()) problems.push(`clip ${i + 1}: it has no text`);
      for (const p of clipProblems(s, k.text || '')) problems.push(`clip ${i + 1} (${k.puppet}): ${p}`);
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
      added.push({ id: clip.id, puppet: c.name, t: clip.t, kind, about: r2(clipEstimate(kind, clip.text)) });
    }
    return { scene: s.name, added, warnings: timingWarnings(comp, s) };
  }

  /** Change clips by id: [{ id, t?, text?, kind?, voice? }]; or delete them: [{ id, delete: true }]. */
  function editClips(comp, sceneRef, edits) {
    const s = sceneOf(comp, sceneRef);
    const find = (id) => { for (const l of s.lanes) { const c = (l.clips || []).find((x) => x.id === id); if (c) return [l, c]; } fail(`Scene "${s.name}" has no clip ${id}. get_show lists the clip ids.`); };
    const problems = [];
    for (const e of edits) { find(e.id); if (e.text !== undefined) for (const p of clipProblems(s, e.text)) problems.push(`${e.id}: ${p}`); }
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

  /** A chart (the format charts.js draws) from add_art's chart settings: { type, d3, depth, title, labels, series, colors, values,
   *  legend, ink, bg, bgAlpha, round, border, borderW, aspect, build }. */
  function makeChart(c) {
    const kind = c.type ?? c.chart ?? 'bar';
    if (!CHART_TYPES.includes(kind)) fail(`chart.type must be one of ${CHART_TYPES.join(', ')}`);
    const labels = Array.isArray(c.labels) ? c.labels.map((l) => String(l ?? '')) : [];
    if (!labels.length) fail('A chart needs labels: one per bar, point or slice (["Jan", "Feb", …]).');
    const series = (Array.isArray(c.series) ? c.series : []).filter((s) => s && Array.isArray(s.values));
    if (!series.length) fail('A chart needs series: [{ name, values: [one number per label] }].');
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
    if (c.legend === false) p.legend = false;
    if (c.d3 && c.depth != null) p.depth = num(c.depth, 0, 400);
    for (const [k, lo, hi] of [['bgAlpha', 0, 100], ['round', 0, 100], ['borderW', 0, 20]]) if (c[k] != null) p[k] = num(c[k], lo, hi);
    if (c.ink) p.ink = colour(c.ink, 'chart.ink');
    if (c.border) p.border = colour(c.border, 'chart.border');
    return p;
  }

  /** Put art in a scene: a file from the art library, a text or a chart. backdrop: fills the stage, at the back. */
  async function addArt(comp, sceneRef, { file, text, chart, name, x, y, w, opacity, in: tin, out: tout, backdrop, enter, exit, style = {} }) {
    const s = sceneOf(comp, sceneRef);
    let p;
    if ([file, text, chart].filter(Boolean).length > 1) fail('Give one of file, text or chart.');
    if (chart) p = makeChart(chart);
    else if (file) {
      const { data: lib } = await api('/api/art');
      const f = lib.find((a) => a.file === file) || lib.find((a) => a.name.toLowerCase() === String(file).toLowerCase());
      if (!f) fail(`There is no art "${file}". In the library: ${lib.map((a) => a.file).join(', ') || 'nothing'}`);
      p = { id: uid(), file: f.file, x: 0.5, y: 0.5, w: backdrop ? 1 : 0.3, rot: 0, flip: false };
    } else if (text) {
      p = { id: uid(), type: 'text', text: String(text), font: style.font || 'rounded', size: num(style.size, 1, 80) ?? 12, color: style.color || '#ffffff', bold: style.bold ?? true, align: style.align || 'center', outline: style.outline ?? '#1d1a17', x: 0.5, y: 0.2, w: 0.5, rot: 0, flip: false };
      if (style.bg) p.bg = style.bg;
    } else fail('Give a file from the art library (list_library), a text or a chart.');
    if (name) p.name = String(name).slice(0, 40);
    if (x !== undefined) p.x = r2(num(x, -0.5, 1.5));
    if (y !== undefined) p.y = r2(num(y, -0.5, 1.5));
    if (w !== undefined) p.w = r2(num(w, 0.01, 4));
    if (opacity !== undefined && opacity !== null) {
      const o = num(opacity, 0, 100);
      if (o === undefined) fail('opacity is a percentage, 0-100 (100: solid).');
      if (o < 100) p.opacity = r2(o);
    }
    if (tin > 0) p.in = r2(+tin);
    if (tout > 0) p.out = r2(+tout);
    for (const [k, v] of [['in', enter], ['out', exit]]) {
      if (!v || v === 'none') continue;
      const type = typeof v === 'string' ? v : v.type;
      if (!LAYER_TRANSITIONS.includes(type)) fail(`enter / exit must be one of ${LAYER_TRANSITIONS.join(', ')}`);
      (p.trans ||= {})[k] = { type, dur: num(v.dur, 0.1, 10) ?? 0.8 };
    }
    s.art = [...(s.art || []), p];
    // the layer order: a backdrop at the very back, anything else in front
    const order = (s.layers || []).filter((k) => k !== 'a:' + p.id);
    s.layers = backdrop ? ['a:' + p.id, ...order] : [...order, 'a:' + p.id];
    return { scene: s.name, art: p.id, name: p.name || artNamesOf({ art: [p] })[0], at: { x: p.x, y: p.y, w: p.w } };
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

  // ---- audio tracks: music or sound under a run of scenes ------------------------------------------------------------------

  /** A track plays a sound file from the start of scene `from` to the end of scene `to` (the editor's "+ Track"). */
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
    if (start != null && num(start, 0, 3600) > 0) t.start = r2(num(start, 0, 3600));
    if (end != null && num(end, 0, 3600) > 0) t.end = r2(num(end, 0, 3600));
    if (a === b && t.start != null && t.end != null && t.end <= t.start) fail('end is before start (they are both in the same scene).');
    (comp.tracks ||= []).push(t);
    return { track: t.id, name: t.name, file: t.file, scenes: `${a.name} to ${b.name}`, ...(t.start ? { start: t.start } : {}), ...(t.end ? { end: t.end } : {}), volume: Math.round(t.volume * 100), loop: t.loop, duck: t.duck };
  }

  function removeTrack(comp, ref) {
    const t = (comp.tracks || []).find((x) => x.id === ref || x.name === ref || x.file === ref);
    if (!t) fail(`The show has no track "${ref}". Tracks: ${(comp.tracks || []).map((x) => x.name).join(', ') || 'none'}.`);
    comp.tracks = comp.tracks.filter((x) => x !== t);
    return { removed: t.id, name: t.name };
  }

  // ---- reading and checking ------------------------------------------------------------------------------------------------

  /** What happens in a scene, compact: for a model to read. */
  function sceneSummary(comp, s, i) {
    const cast = new Map(comp.cast.map((c) => [c.id, c]));
    return {
      scene: i + 1, id: s.id, name: s.name,
      duration: s.duration ?? 'auto',
      trigger: s.trigger?.type === 'delay' ? `delay ${s.trigger.delay}s` : s.trigger?.type || 'click',
      ...(s.transition ? { transition: s.transition } : {}),
      ...(s.stops?.length ? { clickStops: s.stops.map((x) => x.t) } : {}),
      layersBackToFront: s.layers || [],
      puppets: (s.lanes || []).map((l) => ({
        puppet: cast.get(l.who)?.name || `(missing ${l.who})`, layer: 'p:' + l.who,
        ...(l.in ? { in: l.in } : {}), ...(l.out != null ? { out: l.out } : {}),
        ...(l.spot ? { spot: l.spot } : l.x != null ? { x: l.x, y: l.y } : {}), ...(l.scale ? { scale: l.scale } : {}),
        ...(l.trans?.in ? { enter: l.trans.in } : {}), ...(l.trans?.out ? { exit: l.trans.out } : {}),
        ...(l.locked ? { locked: true } : {}), ...(l.anim ? { keyframed: Object.keys(l.anim) } : {}),
        clips: (l.clips || []).map((c) => ({ id: c.id, t: c.t, kind: c.kind, text: c.text, ...(c.len > 0 ? { len: r2(c.len) } : {}), ...(c.voice ? { voice: c.voice } : {}) })),
      })),
      art: (s.art || []).map((a) => ({
        id: a.id, layer: 'a:' + a.id, ...(a.type ? { type: a.type } : { file: a.file }), ...(a.name ? { name: a.name } : {}),
        ...(a.type === 'text' ? { text: a.text } : {}),
        ...(a.type === 'chart' ? { chart: { type: a.chart, ...(a.d3 ? { d3: true } : {}), title: a.title, labels: a.labels, series: a.series, ...(a.build != null ? { build: a.build } : {}) } } : {}), x: a.x, y: a.y, w: a.w, ...(a.opacity != null ? { opacity: a.opacity } : {}), ...(a.in ? { in: a.in } : {}), ...(a.out != null ? { out: a.out } : {}),
        ...(a.trans?.in ? { enter: a.trans.in } : {}), ...(a.trans?.out ? { exit: a.trans.out } : {}),
        ...(a.locked ? { locked: true } : {}),
      })),
    };
  }

  async function getShow(ref, { scene } = {}) {
    const { path, comp, modified } = await findShow(ref);
    const scenes = scene ? [sceneOf(comp, scene)] : comp.scenes;
    return {
      path, name: comp.name, id: comp.id, modified: new Date(modified).toISOString(),
      cast: comp.cast.map((c) => ({ id: c.id, name: c.name, puppet: c.kind || 'edgar', home: c.home, ...(c.voice?.elevenVoice ? { voice: c.voice.elevenVoice } : {}) })),
      scenes: scenes.map((s) => sceneSummary(comp, s, comp.scenes.indexOf(s))),
      tracks: (comp.tracks || []).map((t) => ({ id: t.id, name: t.name, file: t.file, from: comp.scenes.findIndex((s) => s.id === t.from) + 1, to: comp.scenes.findIndex((s) => s.id === t.to) + 1, ...(+t.start > 0 ? { start: +t.start } : {}), ...(+t.end > 0 ? { end: +t.end } : {}), volume: Math.round((t.volume ?? 0.6) * 100), loop: t.loop, ...(t.duck === false ? { duck: false } : {}) })),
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
    const puppets = await installedPuppets();
    const [{ data: art }, { data: sounds }] = await Promise.all([api('/api/art'), api('/api/audio')]);
    const problems = [], warnings = [];
    for (const c of comp.cast) if (!puppets.some((p) => p.id === (c.kind || 'edgar'))) problems.push(`Cast member ${c.name} is a "${c.kind}" puppet, which is not installed (it will be drawn as Edgar).`);
    if (!comp.scenes.length) problems.push('The show has no scenes.');
    for (const t of comp.tracks || []) if (!sounds.some((f) => f.file === t.file)) problems.push(`Track "${t.name}": sound ${t.file} is not in the sound library.`);
    comp.scenes.forEach((s, i) => {
      const at = `Scene ${i + 1} "${s.name}"`;
      for (const l of s.lanes || []) {
        const c = comp.cast.find((x) => x.id === l.who);
        if (!c) { problems.push(`${at}: a layer belongs to a puppet that is not in the cast (${l.who}).`); continue; }
        for (const k of l.clips || []) for (const p of clipProblems(s, k.text)) problems.push(`${at}, ${c.name} at ${k.t}s (${k.id}): ${p}`);
      }
      for (const a of s.art || []) if (a.file && !art.some((f) => f.file === a.file)) problems.push(`${at}: art ${a.file} is not in the art library.`);
      for (const w of timingWarnings(comp, s)) warnings.push(`${at}: ${w}`);
      if (!(s.lanes || []).some((l) => l.clips?.length) && !(s.art || []).length) warnings.push(`${at} is empty.`);
    });
    return { path, ok: !problems.length, problems, warnings };
  }

  return { listShows, findShow, sceneOf, castOf, changeShow, createShow, installedPuppets, addCast, addScene, updateScene, deleteScene, placePuppet, removePuppet, addClips, editClips, addArt, removeArt, addTrack, removeTrack, getShow, validateShow };
}
