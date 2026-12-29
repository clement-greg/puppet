// The MCP tools, resources and prompts: everything Claude can do in PuppetMaster. Both ways in use them:
// mcp/server.mjs (stdio, on your computer) and the /mcp endpoint in server.mjs (Streamable HTTP with OAuth, see mcp/http.mjs).
//
//   createTools({ api, render, site }) → { name, version, instructions, tools, resources, prompts }  (for createHandler in protocol.mjs)
//   api: createApi(...) (api.mjs). render: offer render_puppet (a browser is there to draw with: canRender() in render.mjs).
//   site: the theatre's address as people know it (the API's own address can be an internal one: see mcp/http.mjs).

import { PROFILE_NAMES, catalog, isBuiltInAction } from './catalog.mjs';
import { PROFILES, actionsOf, profilesOf } from '../shared/catalog.mjs';
import { guides, MAKE_PUPPET, WRITE_SHOW } from './guides.mjs';
import { CUSTOM, KINDS, eventTag } from '../shared/custom-effects.mjs';
import { renderSheet, renderScene } from './render.mjs';
import { createShows } from './shows.mjs';
import { looksCatalog, SHAPES, FONTS } from './looks.mjs';
import { profileFile, svgProblem } from '../puppet-package.mjs';
import { createHash } from 'node:crypto';

const VIEWS = ['poses', 'face', 'mouths', 'gestures', 'profiles'];
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const numb = (description, extra = {}) => ({ type: 'number', description, ...extra });
/** A fill's or a line's gradient, in a shape's or a path's look. */
const GRAD = (what) => ({ type: ['object', 'string', 'null'], description: `${what} as a gradient from its colour to another: { type: "linear" | "radial", to: "#rrggbb", stops (optional: more colours between the first and the last, [{ at: 0-100 percent of the way, color: "#rrggbb" }], up to 16), angle (linear: degrees, 0 left to right, 90 top to bottom) }; null or "solid" for one colour. The second colour and the angle keyframe as fill2 / fillAngle, stroke2 / strokeAngle.` });
const obj = (properties, required = [], extra = {}) => ({ type: 'object', properties, required, additionalProperties: false, ...extra });
const SHOW = str('The show: its path ("My show", "Folder/My show"), as list_shows gives it, or its name if no other show has it.');
const SCENE = { type: ['string', 'integer'], description: 'The scene: its number (1 = the first), its name or its id. Use the id if anyone else may be editing the show: numbers shift when scenes are added, moved or deleted.' };
const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const manifestArg = { type: ['object', 'string'], description: 'puppet.json: the manifest, as an object or JSON text.' };
const svgArg = str('puppet.svg: the whole rigged drawing, as SVG text.');
const PROFILE = (d) => str(d, { enum: PROFILE_NAMES });
const drawingsArg = { type: 'object', description: 'The drawings of its other profiles, by name: { "left": "<svg…>", "back": "<svg…>" }. Not for one that mirrors another ({ "mirror": "left" } in the manifest).', additionalProperties: { type: 'string' } };
const ASK = 'ASK THE USER FIRST which profiles (front, left, right, back…) and which actions in each they want, and build only those: each one is real work. Don\'t guess or build extras.';
const chosenArg = {
  type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } },
  description: 'What the user chose when you asked them which profiles and actions to build: each profile with its actions, e.g. { "front": ["wave", "walk"], "left": ["walk"] }; "all" in a profile\'s list means every built-in action. The package is checked against it.',
};
/** What a puppet has against what the user asked for (chosen: { front: ['wave'], left: ['walk'] }): what is missing, and what nobody asked for. */
function againstChoice(manifest, chosen) {
  const problems = [], warnings = [], has = profilesOf(manifest);
  for (const [n, names] of Object.entries(chosen)) {
    if (!PROFILES[n]) { problems.push(`chosen names a profile "${n}"; the profiles are ${PROFILE_NAMES.join(', ')}.`); continue; }
    if (!has.includes(n)) { problems.push(`The user chose the ${n} profile, but the puppet doesn't have it.`); continue; }
    const acts = actionsOf(manifest, n), mine = Object.keys(acts).filter((k) => acts[k]).map((k) => k.toLowerCase()), want = (Array.isArray(names) ? names : []).map((x) => String(x).toLowerCase());
    for (const a of want) if (!mine.includes(a) && !(acts.all && isBuiltInAction(a))) problems.push(`The user chose "${a}" in the ${n} profile, but its actions don't have it.`);
    const extra = want.includes('all') ? [] : mine.filter((a) => !want.includes(a));
    if (extra.length) warnings.push(`The ${n} profile also has ${extra.map((a) => (a === 'all' ? 'every built-in action (say which in profiles.front.actions if the user wants only some)' : a)).join(', ')}, which the user did not ask for.`);
  }
  for (const n of has) if (!(n in chosen)) warnings.push(`It has a ${n} profile the user did not ask for.`);
  return { problems, warnings };
}
const DESTROY = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
const TRANS = { type: ['string', 'object', 'null'], description: 'A layer transition (get_catalog): a type like "fade" or a custom one like "my-swoop" (list_effects), or { type, dur (seconds) }; null or "none" takes it off.' };
/** What a custom effect is, in short (list_effects, create_effect). */
const effectSummary = (d) => ({ id: d.id, kind: d.kind, name: d.name, ...(d.help ? { help: d.help } : {}),
  ...(d.params ? { settings: Object.fromEntries(Object.entries(d.params).map(([k, p]) => [k, p.type === 'color' ? p.default : { default: p.default, range: [p.min, p.max] }])) } : {}),
  ...(d.kind === 'layer' && d.dur ? { timed: `plays once for ${d.dur}s from its start setting (seconds into the scene)${d.art ? `, drawing ${[...new Set(d.art.map((x) => x.type))].join(', ')} round the layer` : ''}` } : {}),
  use: { layer: d.dur ? `update_layer effects: { "${d.id}": { start: <seconds into the scene>${d.params ? `, ${Object.keys(d.params).join(', ')}` : ''} } }` : `update_layer effects: { "${d.id}": true${d.params ? ` | { ${Object.keys(d.params).join(', ')} }` : ''} }`, transition: `update_layer enter / exit: "${d.id}" (about ${d.dur}s)`,
    look: `update_scene looks: { "${d.id}": true${d.params ? ` | { ${Object.keys(d.params).join(', ')} }` : ''} }`, event: `update_scene events: [{ t, type: "${d.id}" }], or [${eventTag(d.id)}] in a clip`,
    scene: `update_scene transition: ${d.dirs ? `{ type: "${d.id}", dir: right | left | bottom | top }` : `"${d.id}"`} (about ${d.dur}s)` }[d.kind] });
/** A scene inside a scene. */
const NESTED = obj({
  scene: { type: ['string', 'integer'], description: 'The scene to show: its number, name or id.' },
  loop: { type: 'boolean', description: 'At its end it starts again, on through click stops and after the end of the scene it is in. Default false: it plays once with this scene\'s clock and stays at its last moment.' },
  loop_from: { type: 'number', description: 'Seconds into it where each new round starts (default 0): what comes before plays once.' },
}, [], { description: 'It starts when the layer comes in, has a clear background, and fills the stage unless w, x, y say otherwise. Its art is drawn; its puppets, voices, 3D layers, masks, stage looks, events and click stops are not. Hide it (update_scene hidden: true) so it isn\'t presented by itself too.' });
/** Settings any layer has (update_layer; add_art takes them too). */
const LAYER_PROPS = {
  rot: numb('Rotation, degrees.'), opacity: numb('0-100 (100: solid).'), scale_y: { type: ['number', 'null'], description: 'Height apart from width, % (-300 to 300; negative flips it upside down); null links it to the width again.' },
  anchor: { type: ['object', 'null'], properties: { x: { type: 'number' }, y: { type: 'number' } }, description: 'Anchor point { x, y } as fractions of the layer\'s box (0, 0 top left; 0.5, 0.5 the middle, the default; -1 to 2, so it can be outside the box). The layer turns, scales and flips about it, and x, y / its position keyframes say where this point is on the stage (setting it here does not move x, y: the layer shifts unless you move them too). null: the middle again.' },
  blend: str('Blend mode: normal, multiply, screen, overlay, darken, lighten, color-dodge, color-burn, soft-light, difference, luminosity.'),
  effects: { type: 'object', description: 'Layer effects: { group: true (its defaults) | false (off) | { setting: value } }, e.g. { shadow: true, glow: { glowColor: "#ffcc00", glow: 30 } }; custom ones too (list_effects), e.g. { "my-pulse-glow": { size: 30 } }; a timed one plays at its start, e.g. { "my-zap": { start: 5 } }. Groups and settings: get_catalog looks.effects.' },
  text_effects: { type: ['array', 'null'], maxItems: 6, items: obj({
    type: str('Which one, e.g. typeIn, riseIn, wave, shine, highlight, fadeOut (get_catalog looks.textEffects lists them all).'),
    by: str('What moves as one piece.', { enum: ['char', 'word', 'line', 'all'] }), order: str('Which piece goes first.', { enum: ['forward', 'back', 'centre', 'edges', 'random'] }),
    duration: numb('How long one run takes over the whole text, seconds.'), delay: numb('Seconds after the text comes in before the first run (default 0).'), one_by_one: numb('0: all the pieces together; 100: one after another.'),
    repeat: { type: ['integer', 'string'], description: 'How many times it runs in all, or "forever".' }, intermission: numb('How long the text rests between one run and the next, seconds.'),
    reverse: { type: 'boolean', description: 'Coming in and going out: play it backwards after the intermission, before the next run.' }, strength: numb('10-300 %, where it has one.'), color: str('#rrggbb, where it has one.'),
  }, ['type']), description: 'A text only: effects on its letters, words or lines (like After Effects\' text animators), replacing the ones it has; null takes them off. e.g. [{ type: "typeIn", repeat: "forever", intermission: 3 }].' },
  mask: { type: ['object', 'null'], properties: { layer: { type: 'string', description: 'The layer that masks this one: a puppet\'s name, or a piece of art\'s id, name or file.' }, type: { type: 'string', enum: ['alpha', 'luma'], description: 'alpha (default): shows where the mask is solid; luma: where it is bright.' }, invert: { type: 'boolean', description: 'Shows where the mask isn\'t.' }, feather: { type: 'number', description: 'Soft edge, 0-200 (px on a 1000 px wide stage).' } },
    description: 'Clipping mask / track matte: this layer shows only where another layer of the scene is, e.g. a photo inside a text: add both, then give the photo mask: { layer: "<the text\'s id>" }. The masking layer isn\'t drawn itself, keeps its own place, keyframes and in / out (nothing shows while it is out of the scene), and can mask several layers. A text, shape, path, vector, chart, picture or puppet can mask; a video or anything 3D can only be masked. null takes the mask off.' },
  loop_keys: { type: ['object', 'null'], properties: { from: { type: 'number', description: 'Seconds into the scene where the loop starts.' }, every: { type: 'number', description: 'How long one round takes, seconds.' } }, description: 'Art: play its keyframes over and over, { from, every }: the ones from `from` to `from + every` repeat, on through click stops (while the scene waits for the presenter) and after the scene\'s end. E.g. a doodle that draws itself, stays, clears and draws again: trimEnd and opacity keys within one round, and the same loop_keys on each of its lines. null takes it off.' },
  visible: { type: 'boolean', description: 'false switches the layer off (the editor\'s eye): not drawn at all; a puppet that is off still speaks.' },
  locked: { type: 'boolean', description: 'Lock (true) or unlock (false) the layer. Locked layers can\'t be changed until unlocked.' },
  order: { type: ['string', 'integer'], description: 'Its place in the stack: front, back, forward, backward, or a position (1 = the very back).' },
  is3d: { type: 'boolean', description: 'The 3D switch (like After Effects\' 3D layer) for a puppet or 2D art: it is placed in 3D space, seen through the scene\'s camera and lit by its lights, and gets z, rot_x and rot_y. 3D objects, cameras and lights are always 3D.' },
  z: numb('3D layers: Position Z, % of the stage width; positive is further from the camera (-2000 to 2000). 0 is the stage plane.'), scale_z: numb('3D objects: depth, % of its scale (100: in proportion).'), rot_x: numb('3D layers: X rotation, degrees (tilts it back).'), rot_y: numb('3D layers: Y rotation, degrees (turns it left / right).'),
};

/** A manifest and drawing as the server's check / install want them. */
const pkg = ({ manifest, svg, readme, drawings }) => ({ ...(drawings ? { drawings } : {}), manifest: typeof manifest === 'string' ? manifest : JSON.stringify(manifest), svg, ...(readme ? { readme } : {}) });

/** The server's version: 1.2.<a fingerprint of the tools offered> (names, descriptions, input schemas, annotations). It changes
 *  whenever a tool is added, removed or changed, so a client that keeps the tool list until the version changes fetches it again.
 *  Still valid semver (major.minor.patch), so nothing that parses it breaks. */
function versionOf(tools) {
  const defs = tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }));
  return `1.2.${parseInt(createHash('sha256').update(JSON.stringify(defs)).digest('hex').slice(0, 8), 16)}`;
}

export function createTools({ api, render = true, site = api.base }) {
  const S = createShows(api);
  const tools = [
    // ---- reading up -------------------------------------------------------------------------------------------------------
    {
      name: 'get_guide',
      description: 'Read a guide. "effects": how to make custom layer effects, layer transitions, stage looks, stage events and scene transitions (read before create_effect). "puppet-rig": how a puppet\'s drawing must be built and rigged (read before making a puppet). "starter-puppet": Pip, a complete working puppet to copy. "shows": how shows, scenes, clips and [actions] work (read before writing a show).',
      inputSchema: obj({ topic: str('Which guide.', { enum: Object.keys(guides) }) }, ['topic']),
      annotations: READ,
      run: ({ topic }) => {
        const g = guides[topic];
        if (!g) throw new Error(`No guide "${topic}". Guides: ${Object.keys(guides).join(', ')}`);
        return g.read();
      },
    },
    {
      name: 'get_catalog',
      description: 'Every [action] a clip can use (gestures, poses, expressions, eyes, mouths, stage moves and their spots, art, pauses), the layer and scene transitions, the scene triggers, and looks: layer effects and their settings, blend modes, stage looks, keyframable properties, shapes and fonts.',
      inputSchema: obj({}),
      annotations: READ,
      run: async () => {
        await S.syncEffects();
        return { ...catalog, looks: looksCatalog, customEffects: { note: 'Made with create_effect (list_effects for more): use them as the built-in ones.', effects: [...CUSTOM.values()].map((c) => effectSummary(c.def)) } };
      },
    },
    {
      name: 'list_library',
      description: 'What the theatre has to use: the installed puppets (id, name, about; profiles: the sides it can be seen from, [turn left], each with the actions it does there; a 3D one has is3d and actions instead: the [actions] of its own that its clips can use besides the usual ones), the art library (pictures and videos, for add_art), the sound files and the added fonts (for a text\'s style.font). Art and sounds belong to shows: give show for that show\'s own; without it, every show\'s are listed, each with the shows it is in. upload_asset adds more; import_assets brings in another show\'s.',
      inputSchema: obj({ show: str('Only this show\'s art and sounds: its path or name.') }),
      annotations: READ,
      run: async ({ show } = {}) => {
        const only = show ? (await S.findShow(show)).comp.id : null, q = only ? `?show=${encodeURIComponent(only)}` : '';
        const paths = only ? null : new Map((await S.listShows()).shows.map((x) => [x.comp.id, x.path]));
        const inShows = (f) => (only ? {} : { shows: (f.shows || []).map((id) => paths.get(id)).filter(Boolean) });
        const [puppets, art, audio, fonts, effects] = await Promise.all([S.installedPuppets(), api('/api/art' + q), api('/api/audio' + q), api('/api/fonts'), api('/api/effects')]);
        return {
          puppets: puppets.map((p) => ({ id: p.id, name: p.name, about: p.about || '', description: p.description || '', ...(p.voiceOnly ? { voiceOnly: true } : {}), ...(p.rig === 'model' ? { is3d: true, actions: (p.model?.clips || []).map((c) => c.action) } : p.voiceOnly ? {} : { profiles: Object.fromEntries(profilesOf(p).map((n) => { const a = actionsOf(p, n); return [n, Object.keys(a).filter((k) => a[k] && k !== 'all').concat(a.all ? ['every built-in action'] : [])]; })) }) })),
          art: art.data.map((a) => ({ file: a.file, name: a.name, kind: a.kind, ...(a.w ? { size: `${a.w}×${a.h}` } : {}), ...inShows(a) })),
          audio: audio.data.map((a) => ({ file: a.file, name: a.name, ...inShows(a) })),
          fonts: fonts.data.map((f) => ({ family: f.family, from: f.source })),
          effects: (effects.data?.effects || []).map((d) => ({ id: d.id, kind: d.kind, name: d.name })),
        };
      },
    },
    // ---- custom effects -----------------------------------------------------------------------------------------------------
    {
      name: 'list_effects',
      description: 'The custom effects in the library (made with create_effect): layer effects, layer transitions, stage looks, stage events and scene transitions, each with its settings and how to use it. kind narrows the list.',
      inputSchema: obj({ kind: str('Only this kind.', { enum: KINDS }) }),
      annotations: READ,
      run: async ({ kind } = {}) => {
        const list = (await api('/api/effects')).data?.effects || [];
        return { effects: list.filter((d) => !kind || d.kind === kind).map(effectSummary), note: list.length ? 'get_effect gives one\'s whole definition.' : 'None yet: read get_guide "effects", then create_effect.' };
      },
    },
    {
      name: 'get_effect',
      description: 'A custom effect\'s whole definition (to change it: edit it and create_effect it again with overwrite: true).',
      inputSchema: obj({ id: str('Its id, like "my-pulse-glow".') }, ['id']),
      annotations: READ,
      run: async ({ id }) => {
        const list = (await api('/api/effects')).data?.effects || [], d = list.find((x) => x.id === id);
        if (!d) throw new Error(`There is no custom effect "${id}". In the library: ${list.map((x) => x.id).join(', ') || 'none'}.`);
        return d;
      },
    },
    {
      name: 'create_effect',
      description: 'Make a new effect and keep it in the library, for this show and every future one: a layer effect (an SVG filter and/or built-in effects driven by its own settings; or timed: one that plays once at a moment, like a lightning strike, with lightning, smoke or sparks drawn round the layer, or a laser out of a puppet\'s eye), a layer transition, a stage look (a colour grade, overlays, particles), a stage event (camera moves, flashes, built-in events) or a scene transition (what happens to the old scene and the new one as the show moves on). Read get_guide "effects" first: it has the format and examples. Every expression is checked and tried; the error says what to fix. Then use it like a built-in one (the result says how), and look at it in the editor (Effects panel, ★ Mine).',
      inputSchema: obj({
        effect: { type: 'object', description: '{ id? ("my-…"; made from the name if left out), kind: layer | transition | look | event | scene, name, help?, icon?, params?, and the parts of its kind } (get_guide "effects").' },
        overwrite: { type: 'boolean', description: 'Replace the effect with the same id (to change one). Shows that use it pick up the change when next saved.' },
      }, ['effect']),
      annotations: WRITE,
      run: async ({ effect, overwrite = false }) => {
        const { status, data } = await api(`/api/effects${overwrite ? '?overwrite=1' : ''}`, { method: 'PUT', body: typeof effect === 'string' ? effect : JSON.stringify(effect) });
        if (status === 409 || status === 422) throw new Error(data?.error || 'The effect was not saved.');
        return { saved: effectSummary(data.effect), replaced: !!data.replaced, next: 'Use it in a scene, then open the show in the editor to see it (it is also in the Effects panel under ★ Mine, and the ✨ Explore effects… view).' };
      },
    },
    {
      name: 'delete_effect',
      description: 'Take a custom effect out of the library. Shows that use it keep their own copy and still play it; it can\'t be put on anything new.',
      inputSchema: obj({ id: str('Its id, like "my-pulse-glow".') }, ['id']),
      annotations: DESTROY,
      run: async ({ id }) => (await api(`/api/effects/${encodeURIComponent(id)}`, { method: 'DELETE' })).data,
    },
    {
      name: 'list_voices',
      description: 'The ElevenLabs voices on the server\'s account (id, name, gender, age, accent, description), for a cast member\'s voice. Needs the server to have an ElevenLabs key.',
      inputSchema: obj({}),
      annotations: READ,
      run: async () => (await api('/api/voices')).data.map(({ preview, ...v }) => v),
    },
    {
      name: 'search_voice_library',
      description: 'Search ElevenLabs\' shared voice library (thousands of voices, not yet on the account), to find a voice for a character. add_voice puts one on the account so it can be used. 20 a page.',
      inputSchema: obj({
        search: str('Words to look for (name, description).'), gender: str('male, female or neutral.'), age: str('young, middle_aged or old.'), accent: str('e.g. british, american, australian.'),
        language: str('e.g. en, es, fr.'), use_cases: str('e.g. characters_animation, narrative_story, conversational.'), category: str('e.g. professional, high_quality.'), sort: str('e.g. trending, created_date, usage_character_count_1y.'), page: { type: 'integer', description: '0 = the first.' },
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      run: async (a) => {
        const q = new URLSearchParams();
        for (const [k, v] of Object.entries(a)) if (v !== undefined && v !== '') q.set(k, String(v));
        const { data } = await api(`/api/voice-library?${q}`);
        return { hasMore: data.hasMore, voices: data.voices.map(({ preview, ...v }) => v) };
      },
    },
    {
      name: 'add_voice',
      description: 'Add a voice from ElevenLabs\' shared library (search_voice_library) to the server\'s account, so a cast member can use it. It takes one of the account\'s voice slots. Returns the voice id to use.',
      inputSchema: obj({ owner_id: str('The voice\'s ownerId (from search_voice_library).'), voice_id: str('Its id.'), name: str('What to call it on the account.') }, ['owner_id', 'voice_id']),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      run: async ({ owner_id, voice_id, name }) => (await api('/api/voices/add', { method: 'POST', body: { ownerId: owner_id, voiceId: voice_id, name } })).data,
    },

    // ---- puppets -----------------------------------------------------------------------------------------------------------
    {
      name: 'get_puppet',
      description: 'An installed puppet\'s manifest (puppet.json, with its profiles and their actions), and with include_svg its drawing (puppet.svg, or the profile you name): to learn from one, or to change it and install it again.',
      inputSchema: obj({ id: str('The puppet\'s id.'), include_svg: { type: 'boolean', description: 'Also return the drawing (it can be long).' }, profile: PROFILE('Which profile\'s drawing (default front).') }, ['id']),
      annotations: READ,
      run: async ({ id, include_svg, profile = 'front' }) => {
        const p = (await S.installedPuppets()).find((x) => x.id === id);
        if (!p) throw new Error(`There is no puppet "${id}".`);
        if (id === 'narrator') return { manifest: p, note: 'The narrator is a voice only: it is built in and has no drawing or package.' };
        if (id === 'edgar') return { manifest: p, note: 'Edgar is built into the page (rig "edgar") and has no package.' };
        const out = { manifest: p };
        if (include_svg && p.rig === 'model') out.note = 'A 3D puppet: a model (puppet.glb), not a drawing. render_puppet shows it.';
        else if (include_svg) {
          if (!profilesOf(p).includes(profile)) throw new Error(`${p.name} has no ${profile} profile. It has: ${profilesOf(p).join(', ')}.`);
          const from = p.profiles?.[profile]?.mirror || profile;
          if (from !== profile) out.note = `Its ${profile} profile is the ${from} one mirrored: this is the ${from} drawing.`;
          const r = await api(`/puppets/${encodeURIComponent(id)}/${profileFile(from)}`, { raw: true });
          out.svg = await r.text();
        }
        return out;
      },
    },
    {
      name: 'check_puppet',
      description: 'Check a puppet (puppet.json + puppet.svg, and the drawings of its other profiles) without installing it. For a new puppet: ' + ASK + ' Returns ok, the problems (each must be fixed: it can\'t be installed with any) and warnings (things it can\'t do).',
      inputSchema: obj({ manifest: manifestArg, svg: svgArg, drawings: drawingsArg }, ['manifest', 'svg']),
      annotations: READ,
      run: async (a) => (await api('/api/puppets/check', { method: 'POST', body: pkg(a) })).data,
    },
    {
      name: 'install_puppet',
      description: 'Install a puppet in the theatre, so it can be cast in shows (it appears in + Add puppet). Checked first: refused with the problems if it has any. replace: true to install over an installed puppet with the same id (its other profiles stay, unless the manifest\'s profiles say otherwise). A new puppet needs chosen: ' + ASK,
      inputSchema: obj({ manifest: manifestArg, svg: svgArg, drawings: drawingsArg, chosen: chosenArg, readme: str('Optional notes for people: who drew it, how it was made.'), replace: { type: 'boolean' } }, ['manifest', 'svg']),
      annotations: WRITE,
      run: async ({ replace, chosen, ...a }) => {
        const m = typeof a.manifest === 'string' ? JSON.parse(a.manifest) : a.manifest;
        const isNew = !(await S.installedPuppets()).some((p) => p.id === m?.id);
        if (isNew && !(chosen && Object.keys(chosen).length)) throw new Error('This is a new puppet, so install_puppet needs chosen: the profiles and actions the user asked for. If you have not asked them yet, ask now: which sides should it be seen from (front, left, right, back, or turned a little), and which actions in each? Then make the package match, and send it again.');
        const fit = chosen ? againstChoice(m, chosen) : { problems: [], warnings: [] };
        if (fit.problems.length) throw new Error('It is not what the user chose, so nothing was installed:\n- ' + fit.problems.join('\n- '));
        const { status, data } = await api(`/api/puppets${replace ? '?replace=1' : ''}`, { method: 'POST', body: pkg(a) });
        if (status === 409) throw new Error(`${data.error} Pass replace: true to replace it, or give the new one another id.`);
        if (status === 422) throw new Error(`${data.error}\n- ${data.problems.join('\n- ')}`);
        return { installed: data.puppet.id, name: data.puppet.name, profiles: profilesOf(data.puppet), warnings: [...fit.warnings, ...data.warnings] };
      },
    },
    {
      name: 'set_puppet_profile',
      description: 'Change an installed puppet later: add a profile (another side it is seen from) or replace its drawing, add, change or take away actions in a profile, or remove a profile. Everything else about the puppet stays. ' + ASK + ' '
        + 'Read get_guide "puppet-rig" (Profiles) first. svg: that profile\'s rigged drawing (get_puppet include_svg shows the front, to match). mirror: use another profile\'s drawing and actions mirrored instead (right from left), no drawing needed. '
        + 'actions are added to the ones it has: { "walk": { dur, loop, stride, frames } } its own, { "wave": true } the built-in one, { "wave": null } takes it away. render_puppet view "profiles" shows the result.',
      inputSchema: obj({
        puppet: str('The installed puppet\'s id.'), profile: PROFILE('The profile to add or change.'), svg: str('Its rigged drawing, as SVG text (needed for a new profile, unless mirror).'),
        mirror: PROFILE('Make it this profile mirrored.'), actions: { type: 'object', description: 'Actions to add or change in this profile (null takes one away).' }, remove: { type: 'boolean', description: 'Take the whole profile out of the puppet.' },
      }, ['puppet', 'profile']),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      run: async ({ puppet, profile, svg, mirror, actions, remove }) => {
        const p = (await S.installedPuppets()).find((x) => x.id === puppet);
        if (!p) throw new Error(`There is no puppet "${puppet}".`);
        if (p.rig !== 'cutout') throw new Error(`Only a drawn (cutout) puppet has profiles: ${p.name} is ${p.rig === 'model' ? 'a 3D model' : 'built in'}.`);
        const profiles = structuredClone(p.profiles || {}), had = profilesOf(p).includes(profile), cur = profiles[profile] || {};
        if (remove) {
          if (profile === 'front') throw new Error('Every puppet keeps its front.');
          if (!had) throw new Error(`${p.name} has no ${profile} profile.`);
          delete profiles[profile];
        } else {
          if (svg === undefined && mirror === undefined && actions === undefined) throw new Error('Give svg, mirror, actions or remove.');
          if (svg !== undefined && mirror !== undefined) throw new Error('Give svg or mirror, not both.');
          if (!had && svg === undefined && mirror === undefined) throw new Error(`${p.name} has no ${profile} profile yet, so it needs svg (its drawing) or mirror.`);
          const next = { ...cur };
          if (svg !== undefined) { if (next.mirror && !next.actions) next.actions = structuredClone(actionsOf(p, profile)); delete next.mirror; }
          if (mirror !== undefined) next.mirror = mirror;
          if (actions !== undefined) {
            next.actions = { ...(next.mirror && !next.actions ? structuredClone(actionsOf({ profiles }, next.mirror)) : actionsOf(p, profile)), ...actions };
            for (const [k, a] of Object.entries(next.actions)) if (a === null || a === false) delete next.actions[k];
          }
          profiles[profile] = next;
        }
        const front = profile === 'front' && svg !== undefined ? svg : await (await api(`/puppets/${encodeURIComponent(puppet)}/puppet.svg`, { raw: true })).text();
        const version = String(p.version || '1.0.0').replace(/(\d+)(?!.*\d)/, (n) => +n + 1); // (later than the copy that came with the app, so that one doesn't replace it)
        const { status, data } = await api('/api/puppets?replace=1', { method: 'POST', body: pkg({ manifest: { ...p, version, profiles }, svg: front, ...(svg !== undefined && profile !== 'front' ? { drawings: { [profile]: svg } } : {}) }) });
        if (status === 422) throw new Error(`${data.error}\n- ${data.problems.join('\n- ')}`);
        if (status >= 400) throw new Error(data?.error || `HTTP ${status}`);
        return { puppet, version, profiles: Object.fromEntries(profilesOf(data.puppet).map((n) => [n, Object.keys(actionsOf(data.puppet, n))])), warnings: data.warnings };
      },
    },
    {
      name: 'uninstall_puppet',
      description: 'Uninstall a puppet from the theatre. Refused while any show\'s cast uses it (update_cast_member to change them, or remove_cast_member).',
      inputSchema: obj({ id: str('The puppet\'s id.') }, ['id']),
      annotations: DESTROY,
      run: async ({ id }) => {
        if (id === 'narrator') throw new Error('The narrator is built in and can\'t be uninstalled.');
        if (id === 'edgar') throw new Error('Edgar is built in and can\'t be uninstalled.');
        if (!(await S.installedPuppets()).some((p) => p.id === id)) throw new Error(`There is no puppet "${id}".`);
        const uses = await S.usesOf({ puppet: id });
        if (uses.length) throw new Error(`${id} is in the cast of ${uses.map((u) => `${u.path} (${u.cast.map((c) => c.name).join(', ')})`).join('; ')}. Change or remove those cast members first.`);
        await api(`/api/puppets/${encodeURIComponent(id)}`, { method: 'DELETE' });
        return { uninstalled: id };
      },
    },
    {
      name: 'render_puppet',
      description: 'Draw a puppet and return a picture, to see whether it looks and moves right. Give an installed puppet\'s id, or svg (a drawing not installed yet). '
        + 'view "poses": at rest and in arm and leg poses (joints, hands); "face": every expression, closed eyes, looking aside; "mouths": all twelve mouth frames; "gestures": every gesture part-way through; "profiles": every side it has at rest and four moments of each of its actions there. '
        + 'Or cells: your own list, each { label, gesture, at (0-1 of the way through it), pose, expression, mouth, eyes, look: [x, y], zoom: "head", profile }. profile turns every cell to that side. For a drawing of another side that isn\'t installed yet: svg (the front), manifest and drawings.',
      inputSchema: obj({
        puppet: str('An installed puppet\'s id (or "edgar").'),
        svg: str('A drawing to try before installing it (instead of puppet).'),
        manifest: manifestArg, drawings: drawingsArg, profile: PROFILE('Show it from this side (default front).'),
        view: str('What to show (default poses).', { enum: VIEWS }),
        cells: { type: 'array', description: 'Your own cells instead of a view.', items: { type: 'object' }, maxItems: 40 },
        hue: numb('A colour turn in degrees, as a cast member\'s hue.'),
      }),
      annotations: READ,
      run: async ({ puppet, svg, manifest, drawings, profile, view = 'poses', cells, hue }) => {
        if (puppet === 'narrator') throw new Error('The narrator is a voice only: there is nothing to draw.');
        if (!puppet && !svg) throw new Error('Give puppet (an installed puppet\'s id) or svg.');
        for (const x of [svg, ...Object.values(drawings || {})]) if (x) { const why = svgProblem(x); if (why) throw new Error(why); }
        const man = typeof manifest === 'string' ? JSON.parse(manifest) : manifest;
        if (puppet && !svg && !(await S.installedPuppets()).some((p) => p.id === puppet)) throw new Error(`There is no puppet "${puppet}". Pass svg to draw one that isn't installed.`);
        const r = await renderSheet({ ...(svg ? { svg, manifest: man, drawings } : { puppet }), ...(profile ? { profile } : {}), view, ...(cells ? { cells } : {}), ...(hue ? { hue } : {}) }, api);
        // a drawing that isn't installed yet: the rig check too, since a missing part can still draw (it just won't move)
        let rig = null;
        if (svg) {
          const rigName = /data-rig\s*=\s*["']edgar["']/.test(svg) ? 'edgar' : 'cutout';
          rig = (await api('/api/puppets/check', { method: 'POST', body: pkg({ manifest: man || { format: 'edgar-puppet', formatVersion: 1, id: 'draft', name: 'Draft', rig: rigName }, svg, drawings }) })).data;
        }
        const text = `${svg ? 'The drawing' : puppet} · ${cells ? `${cells.length} cells` : `view ${view}`} · ${r.width}×${r.height}`
          + (r.problems.length ? `\nProblems drawing it:\n- ${r.problems.join('\n- ')}` : '')
          + (rig?.problems?.length ? `\nRig problems (check_puppet):\n- ${rig.problems.join('\n- ')}` : '')
          + (rig?.warnings?.length ? `\nRig warnings:\n- ${rig.warnings.join('\n- ')}` : '');
        return { content: [{ type: 'image', data: r.png, mimeType: 'image/png' }, { type: 'text', text }] };
      },
    },

    {
      name: 'render_scene',
      description: 'Pictures of a scene at the times you give (seconds into it), to see how it looks: drawn by the editor itself, as File › Export frame makes them. '
        + 'Everything the editor shows at its playhead is there: backdrops and art, the puppets where they are and as their properties make them at that moment, layer effects, '
        + 'custom effects (timed ones with their lightning, smoke, sparks, laser... part-way through), transitions in and out, stage looks and stage events. '
        + 'Not drawn: the puppets\' gestures, mouths and expressions from clips (those play live with the voices; the puppets stand at rest), and captions. '
        + 'Use it only when the user asks you to look at or review a scene (a person usually reviews it), at the moments that matter (e.g. a timed effect\'s start + a fraction of its length).',
      inputSchema: obj({
        show: SHOW,
        scene: SCENE,
        times: { type: 'array', items: { type: 'number', minimum: 0 }, minItems: 1, maxItems: 8, description: 'Seconds into the scene, one picture each, e.g. [1.2, 5.1, 7.5] (up to 8).' },
        width: numb('Width of each picture in pixels (default 960; 320-1920). The height follows the stage (540 at 960 for 16:9).'),
      }, ['show', 'scene', 'times']),
      annotations: READ,
      run: async ({ show, scene, times, width = 960 }) => {
        const { path, comp } = await S.findShow(show);
        const sc = S.sceneOf(comp, scene);
        const ts = (Array.isArray(times) ? times : [times]).map(Number).filter((t) => Number.isFinite(t) && t >= 0).slice(0, 8);
        if (!ts.length) throw new Error('Give times: seconds into the scene, like [1.2, 5.1, 7.5].');
        const w = Math.round(Math.min(1920, Math.max(320, +width || 960)));
        const r = await renderScene({ showId: comp.id, sceneId: sc.id, times: ts, width: w }, api);
        const n = comp.scenes.indexOf(sc) + 1, fmt = (t) => `${Math.round(t * 100) / 100}s`;
        const content = [];
        for (const f of r.frames) {
          content.push({ type: 'text', text: `${path} · scene ${n} "${sc.name}" at ${fmt(f.t)}${f.t > r.length + 1e-6 ? ` (after its end, ${fmt(r.length)})` : ''} · ${f.width}×${f.height}` });
          content.push({ type: 'image', data: f.png, mimeType: 'image/png' });
        }
        content.push({ type: 'text', text: `The scene runs ${fmt(r.length)}.` + (r.problems.length ? `\nProblems drawing it:\n- ${r.problems.join('\n- ')}` : '') });
        return { content };
      },
    },

    // ---- shows -------------------------------------------------------------------------------------------------------------
    {
      name: 'list_shows',
      description: 'The shows on the server: path, name, cast, number of scenes, when last changed; and the folders.',
      inputSchema: obj({}),
      annotations: READ,
      run: async () => {
        const { shows, folders } = await S.listShows();
        return {
          shows: shows.sort((a, b) => b.modified - a.modified).map((s) => ({ path: s.path, name: s.comp.name, cast: s.comp.cast.map((c) => c.name), scenes: s.comp.scenes.length, modified: new Date(s.modified).toISOString() })),
          folders,
        };
      },
    },
    {
      name: 'get_show',
      description: 'A show as it is: its cast, and every scene (or just one) with its settings, the puppets in it with their places and clips (with ids, for edit_clips), and its art.',
      inputSchema: obj({ show: SHOW, scene: SCENE }, ['show']),
      annotations: READ,
      run: ({ show, scene }) => S.getShow(show, { scene }),
    },
    {
      name: 'create_show',
      description: 'Make a new show with a cast and one empty scene ("Scene 1", with the whole cast in it).',
      inputSchema: obj({
        path: str('Where to save it: "Name" or "Folder/Name" (folders are made as needed).'),
        cast: { type: 'array', description: 'The puppets in the show.', items: obj({
          puppet: str('An installed puppet\'s id (list_library), or "narrator" for a voice only.'), name: str('Its name in this show (default: the puppet\'s own).'),
          spot: str('Where it stands at the start of a scene.'), scale: numb('Its size, 0.2-3.'), profile: PROFILE('Which side it is seen from, at the start of a scene (list_library: profiles).'), hue: numb('A colour turn in degrees.'), voice: str('An ElevenLabs voice id.'),
        }, ['puppet']) },
      }, ['path']),
      annotations: WRITE,
      run: (a) => S.createShow(a),
    },
    {
      name: 'move_show',
      description: 'Rename a show, or move it to another folder: give its new path ("New name" or "Folder/New name"; folders are made as needed). It stays the same show, so an open editor follows it.',
      inputSchema: obj({ show: SHOW, to: str('Its new path.') }, ['show', 'to']),
      annotations: WRITE,
      run: ({ show, to }) => S.moveShow(show, to),
    },
    {
      name: 'duplicate_show',
      description: 'Copy a show (a new show with its own id): to a path you give, or "<name> (copy)" next to it.',
      inputSchema: obj({ show: SHOW, to: str('Where to save the copy (default: "<path> (copy)").') }, ['show']),
      annotations: WRITE,
      run: ({ show, to }) => S.duplicateShow(show, to),
    },
    {
      name: 'delete_show',
      description: 'Delete a show. Its file goes to the server\'s trash (data/shows/.trash), where it can be put back from (Trash on the start screen of the editor). The last show can\'t be deleted.',
      inputSchema: obj({ show: SHOW }, ['show']),
      annotations: DESTROY,
      run: ({ show }) => S.deleteShow(show),
    },
    {
      name: 'create_folder',
      description: 'Make a folder for shows (and any folders on the way to it), e.g. "Christmas/2026".',
      inputSchema: obj({ path: str('The folder\'s path.') }, ['path']),
      annotations: WRITE,
      run: ({ path }) => S.createFolder(path),
    },
    {
      name: 'add_cast_member',
      description: 'Add a puppet to a show\'s cast. It is in no scene until you place it (place_puppet or add_clips). puppet "narrator" adds a narrator: a voice only, with nothing on the stage.',
      inputSchema: obj({ show: SHOW, puppet: str('An installed puppet\'s id, or "narrator".'), name: str('Its name in this show.'), spot: str('Its home spot.'), scale: numb('0.2-3'), profile: PROFILE('Which side it is usually seen from.'), hue: numb('degrees'), voice: str('An ElevenLabs voice id.') }, ['show', 'puppet']),
      annotations: WRITE,
      run: async ({ show, ...c }) => {
        const puppets = await S.installedPuppets();
        return S.changeShow(show, (comp) => ({ warnings: S.addCast(comp, c, puppets), cast: comp.cast.map((x) => x.name) }));
      },
    },
    {
      name: 'update_cast_member',
      description: 'Change a cast member: its name (every [after Name] / [as Name] in the show follows), the puppet it is drawn as, its colour (hue), ElevenLabs voice and model, and its home: spot, size and whether it starts off stage.',
      inputSchema: obj({
        show: SHOW, member: str('The cast member\'s name or id.'), name: str('A new name (letters, digits, _ . -; spaces become -).'),
        puppet: str('An installed puppet\'s id to draw it as.'), hue: numb('A colour turn, degrees (0-359).'), voice: { type: ['string', 'null'], description: 'An ElevenLabs voice id (list_voices); null for the default.' },
        model: str('The voice model: "" (default), eleven_turbo_v2_5, eleven_flash_v2_5 or eleven_multilingual_v2.'),
        spot: str('Its home spot.'), scale: numb('Its home size, 0.2-3.'), profile: PROFILE('Which side it is usually seen from (one it has: list_library).'), starts_hidden: { type: 'boolean', description: 'It starts each scene off stage (until [appear] brings it in).' },
      }, ['show', 'member']),
      annotations: WRITE,
      run: async ({ show, ...a }) => {
        const puppets = a.puppet !== undefined ? await S.installedPuppets() : [];
        return S.changeShow(show, (comp) => S.updateCast(comp, a, puppets));
      },
    },
    {
      name: 'remove_cast_member',
      description: 'Take a cast member out of the show, with its layer and clips in every scene. Says which other clips still name it in [after] / [as].',
      inputSchema: obj({ show: SHOW, member: str('The cast member\'s name or id.') }, ['show', 'member']),
      annotations: DESTROY,
      run: ({ show, member }) => S.changeShow(show, (comp) => S.removeCast(comp, member)),
    },
    {
      name: 'add_scene',
      description: 'Add a scene to a show (at the end, or at a position).',
      inputSchema: obj({
        show: SHOW, name: str('The scene\'s name.'), at: { type: 'integer', description: 'Its position (1 = first). Default: the end.' },
        duration: { type: ['number', 'string'], description: 'Run time in seconds, or "auto" (until its clips finish; the default).' },
        trigger: { type: ['string', 'object'], description: 'How the show moves on after it: "click", "auto", or { type: "delay", delay: seconds }.' },
        repeat: { type: ['integer', 'string', 'null'], description: 'How many times it plays before the trigger: a number (2-999), "forever" (loops until a click, Space or →, which always move on), or "once" / null (the default).' },
        transition: { type: ['string', 'object'], description: 'How it comes in: a type (fade, black, push, wipe, split, reveal, cover, shape, bars, zoom, clock, page, whip, glitch, ink, pixelate, flip, crosszoom, blinds, curtain, checker, spin, dissolve, burn, shatter, swap, iris, doors, melt, dream, flash, star, heart, brush, comic, venetian, smoke, ripple, kaleido, door, origami, or a custom one like "my-slam-in": list_effects kind scene) or { type, dur, dir }.' },
        hidden: { type: 'boolean', description: 'true: skipped when the show is presented (default false).' },
        puppets: { type: 'array', items: { type: 'string' }, description: 'Cast members to put in it, by name.' },
      }, ['show']),
      annotations: WRITE,
      run: ({ show, ...a }) => S.changeShow(show, (comp) => S.addScene(comp, a)),
    },
    {
      name: 'update_scene',
      description: 'Change a scene\'s name, run time, trigger, repeat (play it N times or loop forever) or transition (transition_to_all: give every scene the same), its stage looks (film, old TV, light rays, weather, fog, time of day, fireflies, embers, a spotlight, stars, disco lights, searchlights, northern lights, clouds… over the whole stage), its stage events (a shake, lightning, a flash, a zoom punch, an iris, a blackout, a glitch, a dizzy spell, a heartbeat, an impact frame, a flashback, a barrel roll, a spotlight, a Dutch angle or a psychedelic moment at a time), its click stops (where it waits for the presenter), hide or unhide it (a hidden scene is skipped when the show is presented), or move it (move_to: its new position).',
      inputSchema: obj({
        show: SHOW, scene: SCENE, name: str('A new name.'), duration: { type: ['number', 'string', 'null'], description: 'Seconds, or "auto".' },
        trigger: { type: ['string', 'object'] }, repeat: { type: ['integer', 'string', 'null'], description: 'How many times it plays before the trigger: a number (2-999), "forever" (loops until a click, Space or →, which always move on), or "once" / null (the default).' },
        transition: { type: ['string', 'object', 'null'], description: 'A type (get_catalog sceneTransitions, or a custom one from list_effects kind scene), { type, dur, dir }, or "none".' },
        transition_to_all: { type: 'boolean', description: 'Give every scene this scene\'s transition (after changing it).' },
        looks: { type: ['object', 'null'], description: 'Stage looks (built-in, or custom ones from list_effects like "my-toxic-mist"): { <look>: true (its defaults) | false (off) | { setting: value | [{ t, v, ease? }] (keyframes), from?, until?, fade_in?, fade_out? } }; null takes them all off. A setting given a list of keyframes changes over the scene (ease: linear, in, out, inout, hold; [] takes its keyframes away); given a value it is the same all through. A look is on for the whole scene unless from / until (seconds) say when it starts and stops; it fades in over fade_in s from its start (1 s by default when it starts after 0) and out over fade_out s before its stop (1 s by default); until: null is to the end. Looks (film, tv, rays, rain, snow, leaves, confetti, fog, water, tod, letterbox, bokeh, flare, dream) and their settings: get_catalog looks.stageLooks.' },
        events: { type: ['array', 'null'], description: 'Stage events at times in the scene: [{ t (seconds), type (a custom one from list_effects like "my-big-boom", or shake, lightning, flash, zoomPunch, iris, blackout, glitch, dizzy, heartbeat, impact, flashback, roll, spotlight, tilt, trippy), dur?, setting: value… }]. Replaces them all; [] or null for none. Settings: get_catalog looks.stageEvents.', items: { type: 'object' } },
        click_stops: { type: ['array', 'null'], description: 'Where the scene stops and waits for a click: [{ t (seconds), key? (one key that moves on, instead of a click / → / Space / Enter / PageDown) }] or numbers. Replaces them all; [] or null for none.', items: { type: ['object', 'number'] } },
        hidden: { type: 'boolean', description: 'true: hide it (skipped when the show is presented, still there to edit); false: unhide it.' },
        move_to: { type: 'integer', description: 'Its new position (1 = first).' },
      }, ['show', 'scene']),
      annotations: WRITE,
      run: ({ show, scene, ...a }) => S.changeShow(show, (comp) => S.updateScene(comp, scene, a)),
    },
    {
      name: 'delete_scene',
      description: 'Delete a scene and everything in it.',
      inputSchema: obj({ show: SHOW, scene: SCENE }, ['show', 'scene']),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      run: ({ show, scene }) => S.changeShow(show, (comp) => S.deleteScene(comp, scene)),
    },
    {
      name: 'duplicate_scene',
      description: 'Copy a scene, right after it, with everything in it. Art keeps its ids, so a piece in both scenes glides from one to the next.',
      inputSchema: obj({ show: SHOW, scene: SCENE, name: str('The copy\'s name (default "<name> (copy)").') }, ['show', 'scene']),
      annotations: WRITE,
      run: ({ show, scene, name }) => S.changeShow(show, (comp) => S.duplicateScene(comp, scene, { name })),
    },
    {
      name: 'move_into_scene',
      description: 'Pre-compose, as in After Effects: move art of a scene into a new hidden scene of its own, which the scene then shows in its place (a nested_scene layer), looking the same and at the same time. Then give it loop: true to play it over and over, on through click stops, or loop_from to play its start once and loop the rest. Move or time it as one layer (update_layer); change what is in it by editing the new scene. Art only: not puppets, 3D layers or masked ones.',
      inputSchema: obj({
        show: SHOW, scene: SCENE, layers: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'The art to move: ids, names or files.' }, name: str('The new scene\'s name.'),
        duration: numb('How long the new scene runs, seconds (default: from when the first of them comes in to the end of this scene). When it loops, one round ends here.'),
        loop: { type: 'boolean', description: 'Play it over and over.' }, loop_from: numb('Seconds into the new scene where each new round starts (default 0): what comes before plays once.'),
      }, ['show', 'scene', 'layers']),
      annotations: WRITE,
      run: ({ show, scene, ...a }) => S.changeShow(show, (comp) => S.moveIntoScene(comp, scene, a)),
    },
    {
      name: 'place_puppet',
      description: 'Put a cast member in a scene, or change when and where it is there: in / out (seconds; default the whole scene; in may be below 0 and out past the scene\'s end: that part is cut off), a spot or x / y (fractions of the stage, y = the middle of the figure), scale, and how it comes in and goes (enter / exit: a layer transition like fade, pop, smoke, fly-left). null clears a setting.',
      inputSchema: obj({
        show: SHOW, scene: SCENE, puppet: str('The cast member\'s name.'),
        in: { type: ['number', 'null'] }, out: { type: ['number', 'null'] }, spot: { type: ['string', 'null'] }, x: numb('0-1, left to right'), y: numb('0-1, top to bottom'),
        scale: { type: ['number', 'null'] }, profile: { type: ['string', 'null'], enum: [...PROFILE_NAMES, null], description: 'Which side it is seen from when the scene starts (one it has: list_library). [turn left] in a clip turns it during the scene.' },
        enter: { type: ['string', 'object', 'null'] }, exit: { type: ['string', 'object', 'null'] },
      }, ['show', 'scene', 'puppet']),
      annotations: WRITE,
      run: ({ show, scene, ...a }) => S.changeShow(show, (comp) => S.placePuppet(comp, scene, a)),
    },
    {
      name: 'remove_puppet_from_scene',
      description: 'Take a cast member out of a scene, with all its clips there.',
      inputSchema: obj({ show: SHOW, scene: SCENE, puppet: str('The cast member\'s name.') }, ['show', 'scene', 'puppet']),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      run: ({ show, scene, puppet }) => S.changeShow(show, (comp) => S.removePuppet(comp, scene, puppet)),
    },
    {
      name: 'add_clips',
      description: 'Add what the puppets say and do in a scene: clips, each { puppet, t (start, in seconds from the scene\'s start), text }. Text with words is a line (spoken, with [actions] firing on their words); text of only [actions] is an action clip. '
        + 'A puppet not in the scene yet is put in it. Every [action] is checked: if any is wrong, nothing is added and the problems are listed. Returns each clip\'s id and estimated length, and warnings when lines cut each other off.',
      inputSchema: obj({
        show: SHOW, scene: SCENE,
        clips: { type: 'array', minItems: 1, items: obj({ puppet: str('The cast member\'s name.'), t: numb('Start time in seconds.'), text: str('Words and [actions].'), kind: str('say or act (default: from the text).', { enum: ['say', 'act'] }), voice: str('An ElevenLabs voice id for this line only.') }, ['puppet', 't', 'text']) },
      }, ['show', 'scene', 'clips']),
      annotations: WRITE,
      run: ({ show, scene, clips }) => S.changeShow(show, (comp) => S.addClips(comp, scene, clips)),
    },
    {
      name: 'edit_clips',
      description: 'Change or delete clips in a scene, by id (get_show lists them): each { id, t?, text?, kind?, voice? } or { id, delete: true }.',
      inputSchema: obj({
        show: SHOW, scene: SCENE,
        edits: { type: 'array', minItems: 1, items: obj({ id: str('The clip\'s id.'), t: numb('New start time.'), text: str('New text.'), kind: str('say or act', { enum: ['say', 'act'] }), voice: { type: ['string', 'null'] }, delete: { type: 'boolean' } }, ['id']) },
      }, ['show', 'scene', 'edits']),
      annotations: WRITE,
      run: ({ show, scene, edits }) => S.changeShow(show, (comp) => S.editClips(comp, scene, edits)),
    },
    {
      name: 'upload_asset',
      description: 'Add a file of your own: art or a sound to a show (give show: it is then in that show\'s assets), or a font to the theatre, through the same checks as the editor\'s upload. kind "art": a picture (PNG, JPEG, WebP, GIF, SVG) or video (MP4, WebM, MOV), for add_art (backdrop: true fills the stage). kind "sound": an MP3, WAV, OGG, M4A or AAC file. kind "font": a TTF, OTF, WOFF or WOFF2 file (Bold / Italic in its name makes it that face of the family), or google: a Google Fonts family to fetch, for a text\'s style.font. A file on disk (the usual way, and the only sensible one for a picture, video or sound): give kind and name only, and you get an upload link; send the file to it with the curl command in the answer (a link is single-use and lasts 15 minutes); curl prints the added file. A small file or an SVG you wrote: give it here instead, as base64 (data) or SVG text (svg), up to about 8 MB. name names it (a free name is picked if it is taken). Puppets go in with install_puppet.',
      inputSchema: obj({
        kind: str('What it is.', { enum: ['art', 'sound', 'font'] }),
        name: str('What to call it, e.g. "beach", "crowd-cheer" or "Fancy Bold". For a google font: not needed.'),
        data: str('A small file\'s bytes, base64-encoded. Leave out (with svg and google) to get an upload link instead.'),
        svg: str('kind "art": an SVG drawing, as text (instead of data).'),
        google: str('kind "font": a Google Fonts family to fetch instead of a file, e.g. "Lobster".'),
        show: str('kind "art" or "sound": the show it is for, by its path or name. Without it the file is in no show until one uses it.'),
      }, ['kind']),
      annotations: WRITE,
      run: async ({ kind, name, data, svg, google, show }) => {
        if (!['art', 'sound', 'font'].includes(kind)) throw new Error('kind must be art, sound or font.');
        if (google) {
          if (kind !== 'font') throw new Error('google is for kind "font".');
          if (data || svg) throw new Error('Give a google family or a file, not both.');
          const { data: f } = await api('/api/fonts/google', { method: 'POST', body: { family: String(google) } });
          return { kind, family: f.family, faces: f.faces?.length, next: `style: { font: "${f.family}" } on a text in add_art` };
        }
        if (svg && kind !== 'art') throw new Error('svg is for kind "art"; give a sound or font file as data.');
        if (data && svg) throw new Error('Give the file as data (base64) or an SVG drawing as svg, not both.');
        if (!name) throw new Error('Give it a name.');
        const showId = show && kind !== 'font' ? (await S.findShow(show)).comp.id : '';
        if (!data && !svg) { // a file on disk: an upload link to send it to
          const { data: link } = await api('/api/upload-links', { method: 'POST', body: { kind, name: String(name), ...(showId ? { show: showId } : {}) } });
          const url = String(site).replace(/\/+$/, '') + link.path;
          return {
            kind, upload_url: url, method: 'PUT', expires_in: `${Math.round(link.expires / 60)} minutes`, single_use: true,
            send: `curl -sS --fail-with-body -T "<path to the file>" "${url}"`,
            then: kind === 'art' ? 'curl prints the added file as JSON: use its "file" in add_art (backdrop: true to fill the stage).'
              : kind === 'font' ? 'curl prints the font\'s family: use it as style.font on a text in add_art.' : 'curl prints the added sound file as JSON.',
          };
        }
        const bytes = svg ? Buffer.from(String(svg), 'utf8') : Buffer.from(String(data).replace(/^data:[^,]*,/, ''), 'base64');
        if (!bytes.length) throw new Error('That file is empty (is data base64?).');
        const route = { art: '/api/art', sound: '/api/audio', font: '/api/fonts' }[kind];
        const { data: r } = await api(`${route}?name=${encodeURIComponent(name)}${showId ? `&show=${encodeURIComponent(showId)}` : ''}`, { method: 'POST', body: bytes });
        if (kind === 'font') return { kind, family: r.family, faces: r.faces.map((f) => `${f.weight}${f.style === 'italic' ? ' italic' : ''}`), next: `style: { font: "${r.family}" } on a text in add_art` };
        if (kind === 'sound') return { kind, file: r.file, name: r.name, ...(r.bytes ? { bytes: r.bytes } : {}) };
        return { kind, file: r.file, name: r.name, type: r.kind, ...(r.w ? { size: `${r.w}×${r.h}` } : {}), bytes: r.bytes, next: `add_art with file: "${r.file}" (backdrop: true to fill the stage)` };
      },
    },
    {
      name: 'import_assets',
      description: 'Bring art and sounds of another show into a show, so they are in its assets too (the files are shared, not copied). files: only these; without it, everything the other show has. Not needed before add_art or add_track: a file used in a show joins its assets by itself.',
      inputSchema: obj({ show: str('The show to bring them into: its path or name.'), from: str('The show to import from. Can be left out when files are given.'), files: { type: 'array', items: { type: 'string' }, description: 'Art and sound files (list_library).' } }, ['show']),
      annotations: WRITE,
      run: ({ show, ...a }) => S.importAssets(show, a),
    },
    {
      name: 'delete_asset',
      description: 'Delete a file. With show, art or a sound is taken out of that show only (out of its scenes, or with its tracks), and the file itself is deleted only if no other show has it. Without show it is deleted everywhere: kind "art" is taken out of every scene of every show first; kind "sound": tracks that use it stay, silent. Art is refused if it is locked. kind "font": texts in it fall back to a built-in font.',
      inputSchema: obj({ kind: str('What it is.', { enum: ['art', 'sound', 'font'] }), file: str('The art or sound file (list_library), or the font\'s family.'), show: str('Art or a sound: only from this show (its path or name).') }, ['kind', 'file']),
      annotations: DESTROY,
      run: async ({ kind, file, show }) => {
        if (kind === 'art') {
          const { data: lib } = await api('/api/art');
          if (!lib.some((a) => a.file === file)) throw new Error(`There is no art "${file}" (list_library gives the files).`);
          return S.deleteArtFile(file, show);
        }
        if (kind === 'sound') {
          const { data: lib } = await api('/api/audio');
          if (!lib.some((a) => a.file === file)) throw new Error(`There is no sound "${file}".`);
          return S.deleteSound(file, show);
        }
        if (kind === 'font') {
          const { data: lib } = await api('/api/fonts');
          const f = lib.find((x) => x.family === file) || lib.find((x) => x.family.toLowerCase() === String(file).toLowerCase());
          if (!f) throw new Error(`There is no added font "${file}". Added: ${lib.map((x) => x.family).join(', ') || 'none'} (the built-in ones can't be deleted).`);
          await api(`/api/fonts/${encodeURIComponent(f.family)}`, { method: 'DELETE' });
          return { deleted: f.family };
        }
        throw new Error('kind must be art, sound or font.');
      },
    },
    {
      name: 'search_google_fonts',
      description: 'Search Google Fonts, to find a family for upload_asset kind "font" (google). 40 a page.',
      inputSchema: obj({ search: str('Words in the family\'s name.'), category: str('serif, sans-serif, display, handwriting or monospace.'), page: { type: 'integer', description: '0 = the first.' } }),
      annotations: { readOnlyHint: true, openWorldHint: true },
      run: async ({ search, category, page }) => {
        const q = new URLSearchParams();
        if (search) q.set('search', search); if (category) q.set('category', category); if (page) q.set('page', String(page));
        return (await api(`/api/fonts/google?${q}`)).data;
      },
    },
    {
      name: 'add_art',
      description: 'Put art in a scene: a picture or video from the art library (file), a 3D object, camera or light (object3d), a text, a shape (rect, round, ellipse, triangle, star, heart, arrow, bubble), a drawn line or outline (path: points on the stage, straight or curved, that can draw itself on), or a chart (bar, stacked, line, pie, doughnut, gauge; flat or 3D) that grows in as it comes on. backdrop: true makes it fill the stage at the back. x, y: its middle (its anchor point, when anchor is set) as fractions of the stage; w: its width as a fraction of it. opacity: how solid it is, 0-100. in / out: when it is there (seconds). name: what [show name] / [hide name] call it; hidden: it waits for [show name]. Also takes any layer setting (rot, blend, effects, order…); update_layer changes it afterwards.',
      inputSchema: obj({
        show: SHOW, scene: SCENE, file: str('An art library file (list_library).'), text: str('A text to show instead of a file.'), name: str('Its name for [show] / [hide].'),
        backdrop: { type: 'boolean' }, x: numb('0-1'), y: numb('0-1'), w: numb('width, a fraction of the stage'), opacity: numb('How solid it is, 0-100 (default 100: solid).'), in: numb('seconds'), out: numb('seconds'),
        enter: { type: ['string', 'object'], description: 'A layer transition as it comes in.' }, exit: { type: ['string', 'object'], description: 'A layer transition as it goes.' },
        flip: { type: 'boolean', description: 'Mirror it left to right.' }, hidden: { type: 'boolean', description: 'It starts hidden: [show name] in a clip brings it in.' },
        nested_scene: { ...NESTED, description: 'Another scene of the show, playing inside this one as a layer (After Effects\' precomp): { scene, loop?, loop_from? }. ' + NESTED.description },
        shape: obj({
          shape: str('Which shape.', { enum: Object.keys(SHAPES) }), aspect: numb('Height ÷ width (default: the shape\'s own).'),
          fill: { type: ['string', 'null'], description: '#rrggbb, or null for none.' }, stroke: { type: ['string', 'null'], description: 'The outline, #rrggbb, or null for none.' }, fill_gradient: GRAD('The fill'), stroke_gradient: GRAD('The line'), stroke_width: numb('Outline width, hundredths of the shape\'s width (0-20, default 2).'), corner_radius: numb('A rectangle\'s corner radius, hundredths of its width (0-50, default 0).'), star_points: numb('A star\'s points (3-100, default 5).'), inner_radius: numb('A star\'s inner radius, % of its outer one (1-100, default 40; 100 is a polygon).'), sides: numb('A polygon\'s sides (3-100, default 6).'),
        }, ['shape'], { description: 'A shape instead of a file.' }),
        path: obj({
          points: { type: 'array', minItems: 2, description: 'The line\'s points on the stage, in order: { x, y } (fractions of the stage, 0,0 top left), with optional in / out: { x, y } Bezier handles for a curve, smooth: true.', items: { type: 'object' } },
          closed: { type: 'boolean', description: 'Join the end to the start (an outline that can be filled).' }, stroke: { type: ['string', 'null'], description: 'Line colour (default #1d1a17), null for none.' }, fill: { type: ['string', 'null'], description: 'Fill colour, null for none.' },
          fill_gradient: GRAD('The fill'), stroke_gradient: GRAD('The line'), line_width: numb('px on a 1000 px wide stage (default 6).'), dash: { type: ['string', 'array'], description: 'solid, dash, long, dot, dashdot, or [dash, gap, …] in line widths.' },
          cap: str('round, butt or square.'), join: str('round, miter or bevel.'), arrow_start: str('arrow, tri, dot, bar or none.'), arrow_end: str('arrow, tri, dot, bar or none.'),
          draw_on: numb('Seconds to draw itself on, from when it comes in (keyframes its trim end 0 → 100).'),
        }, ['points'], { description: 'A drawn line or outline instead of a file.' }),
        ...LAYER_PROPS,
        chart: obj({
          type: str('bar (default), stacked, line, pie, doughnut or gauge (a round dial under glass, as in a car, with a needle; it takes min, max, value, zones... instead of labels and series).', { enum: ['bar', 'stacked', 'line', 'pie', 'doughnut', 'gauge'] }),
          min: numb('Gauge: the dial\'s lower end (default 0).'), max: numb('Gauge: its upper end (default 100).'),
          value: numb('Gauge: what the needle points to. Keyframe it (set_keyframes prop "value"): the needle follows with weight, overshooting and settling after each change; give a key ease "hold" and the next one is a jump the needle swings to.'),
          unit: str('Gauge: written on the dial, e.g. "mph".'), step: numb('Gauge: between the numbers on the dial (default: a round step giving about 8).'),
          zones: { type: 'array', items: obj({ from: numb('Where it starts.'), to: numb('Where it ends.'), color: str('#rrggbb'), label: str('Written along it.') }, ['from', 'to', 'color']), description: 'Gauge: coloured regions round the edge of the dial.' },
          digital: { type: 'boolean', description: 'Gauge: a digital display of the number in the dial too (default false).' }, decimals: numb('Gauge: digits after the point on the display, 0-3 (default 0).'), digitalColor: str('Gauge: the display\'s colour, #rrggbb.'),
          face: str('Gauge: the dial\'s colour, #rrggbb (default a near-black).'), needleColor: str('Gauge: the needle\'s colour, #rrggbb.'), swing: numb('Gauge: how far the needle overshoots before it settles, 0-100 (default 50).'), bounce: numb('Gauge: how much the needle quivers in small irregular jolts while its value stays the same, 0-100 (default 30; 0: still). It goes on after the scene is over.'),
          d3: { type: 'boolean', description: 'Draw it in 3D, with depth.' }, depth: numb('3D depth, % (100 = the usual, 0-400).'),
          title: str('Its title, above it.'),
          labels: { type: 'array', items: { type: 'string' }, description: 'One per bar, point or slice: ["Jan", "Feb", …].' },
          series: { type: 'array', items: obj({ name: str('The series\' name (in the legend).'), values: { type: 'array', items: { type: 'number' }, description: 'One number per label.' }, color: str('#rrggbb') }, ['values']), description: 'The data: one series for a simple chart; more make grouped (bar), stacked or several lines. Pie and doughnut use the first.' },
          colors: { type: 'array', items: { type: 'string' }, description: 'Pie and doughnut: a #rrggbb per slice.' },
          values: { type: 'boolean', description: 'Show the numbers on it (default true).' }, legend: { type: 'boolean', description: 'false hides the legend.' },
          axis: { type: 'boolean', description: 'Bar, stacked and line: false hides the axis labels (the numbers up the side and the labels along the bottom); the chart then fills their room (default true).' }, grid: { type: 'boolean', description: 'Bar, stacked and line: false hides the grid lines behind it; the line at zero stays (default true).' },
          build: numb('Seconds it takes to grow in once it comes on (default 1.5; 0: there at once). Gauge: how long the needle takes to settle, then and at every change of value (default 2.2).'),
          bg: { type: ['string', 'null'], description: 'The card behind it, #rrggbb (default white; a gauge has none); null for none.' }, bgAlpha: numb('The card\'s opacity, 0-100.'),
          ink: str('Text colour, #rrggbb.'), border: str('A border colour, #rrggbb.'), borderW: numb('Border width, hundredths of the chart\'s width.'),
          round: numb('How rounded the bar ends are (in 3D their upright edges too), or the rims of a 3D pie or doughnut, 0-100.'), aspect: numb('Height / width (default 0.62; pie 0.7; gauge 1).'),
          callout: { ...obj({ point: { type: ['string', 'integer'], description: 'The label to call out ("Apples"), or its number (1 = the first).' }, series: { type: ['string', 'integer'], description: 'Bar and line with several series: only this series\' (its name or number; default all).' },
            amount: numb('How far called out it is, 0-100 (default 100). To call it out at a time, set_keyframes callAmount 0 → 100; for a click, put a click stop (update_scene click_stops) at the first key.'), pull: numb('Pie and doughnut: how far the slice pulls out, 0-100 (default 50).'),
            size: numb('How much it grows, 0-100 (default 50).'), dim: numb('How far the others fade back, 0-100 (default 50).') }), type: ['object', 'null'], description: 'Emphasize one data point: its slice pulls out, or its bar or point grows, and the others fade back. null for none. Keyframes: callAmount, callPoint (hold keys to jump from one to another).' },
        }, [], { description: 'A chart instead of a file or text. All but a gauge need labels and series.' }),
        object3d: obj({
          kind: str('prim (a solid), text3d (extruded 3D text), model (a .glb/.gltf from the art library: give file too), camera, or light.', { enum: ['prim', 'text3d', 'model', 'camera', 'light'] }),
          shape: str('prim: cube, sphere, cylinder, cone, torus, pyramid, or plane (a floor or wall; lies flat as a floor by default).'),
          text: str('text3d: the words.'), font: str('text3d: helvetiker or optimer.'), bold: { type: 'boolean', description: 'text3d: bold (default true).' },
          clip: str('model: which animation in the file plays (by name; "" for none; default its first).'), clip_speed: numb('model: animation speed, 1 = as made.'),
          aim: str('camera: poi (two-node, default: aims at tx, ty, tz) or free (one-node: looks where its rotations point).'),
          light: str('light: spot (default), point, parallel (sun) or ambient.'), shadows: { type: 'boolean', description: 'light: 3D objects cast shadows from it.' },
          cast_shadows: { type: 'boolean', description: 'object: casts shadows (default true).' }, accept_shadows: { type: 'boolean', description: 'object: shadows fall on it (default true).' }, lit: { type: 'boolean', description: 'object: lit by the lights (default true); false shows its colour flat.' },
          objColor: str('prim / text3d colour, #rrggbb.'), metal: numb('0-100'), rough: numb('Roughness 0-100.'), depth3: numb('text3d depth, % of its letter size.'), bevel3: numb('text3d bevel 0-30.'),
          zoom: numb('camera: zoom, % of the stage width (138.9 = a 50 mm lens; bigger is narrower).'), tx: numb('camera / spot / parallel: point of interest x, % of the stage.'), ty: numb('point of interest y, %.'), tz: numb('point of interest z, %.'),
          intensity: numb('light: 0-500 %.'), lightColor: str('light colour, #rrggbb.'), cone: numb('spot: cone angle, degrees.'), feather: numb('spot: soft edge, %.'), shadowDark: numb('light: shadow darkness, %.'),
        }, ['kind'], { description: 'A 3D layer instead of 2D art: a solid, 3D text, a model, a camera or a light (like After Effects\' 3D layers). x, y place it like any art (the stage plane at z 0, seen square on by the default camera); w is its size; z, rot_x, rot_y, rot place it in depth. The scene is seen through its front-most camera (none: the stage seen square on); with no lights it is lit by a soft default. Keyframe it with set_keyframes (pos, z, rotX, rotY, rot, scale, and its looks: objColor, zoom, tx…).' }),
        style: obj({
          font: str(`${FONTS.join(', ')}, or an added font's family (list_library fonts)`), size: numb('letter height, % of the box width (1-80)'), color: str('#rrggbb'), outline: { type: ['string', 'null'], description: '#rrggbb, or null for none' }, outline_width: numb('how thick the outline is, % of the letter height (0-20, default 5)'),
          bg: { type: ['string', 'null'], description: '#rrggbb box behind, or null' }, bold: { type: 'boolean' }, italic: { type: 'boolean' }, align: str('left, center or right'),
          spacing: numb('Room between letters, % of their size (-20 to 150).'), reveal: numb('How much of the text shows, 0-100 (keyframe it to type it out).'), box: numb('Where lines wrap, as a multiple of the width (0.05-20, default 1).'),
        }, [], { description: 'For a text.' }),
      }, ['show', 'scene']),
      annotations: WRITE,
      run: ({ show, scene, ...a }) => S.changeShow(show, (comp) => S.addArt(comp, scene, a)),
    },
    {
      name: 'update_layer',
      description: 'Change a layer that is already in a scene: a puppet (by its name) or a piece of art (by its id, name or file; get_show lists them). '
        + 'Any layer: x, y, rot, opacity, scale_y, in / out, enter / exit transitions, blend, effects, text_effects (the letters, words or lines of a text), mask, loop_keys, visible, locked, order. '
        + 'A puppet also: spot, scale, reset_home, and its habits blink / idle / follow. Art also: w, flip, hidden, name, and look (its own type\'s settings) or chart (a chart\'s data and style, merged with what it has). '
        + 'look for a text: text, font, size, color, bold, italic, align, outline, outline_width, bg, box, spacing, reveal. A shape: shape, aspect, fill, stroke, fill_gradient, stroke_gradient, stroke_width, corner_radius, star_points, inner_radius (a star), sides (a polygon). A path: points (redraws it), closed, stroke, fill, fill_gradient, stroke_gradient, line_width, dash, cap, join, arrow_start, arrow_end, trim_start, trim_end, trim_offset, dash_offset. A picture or video: file (swap it for another). A 3D model: file (swap it for another .glb / .gltf, keeping its place, size and keyframes), clip, clip_speed, metal, rough. 3D text: text, font, bold. '
        + 'A locked layer is refused unless you pass locked: false. Returns the layer as it now is.',
      inputSchema: obj({
        show: SHOW, scene: SCENE, layer: str('A puppet\'s name, or a piece of art\'s id, name or file.'),
        x: numb('Its middle, 0-1 across the stage.'), y: numb('Its middle, 0-1 down the stage.'), in: { type: ['number', 'null'], description: 'When it comes in (seconds).' }, out: { type: ['number', 'null'], description: 'When it goes (seconds); null: the end of the scene.' },
        enter: TRANS, exit: TRANS, ...LAYER_PROPS, nested_scene: { ...NESTED, description: 'A layer that shows a scene: which one, and how it loops: { scene?, loop?, loop_from? }.' },
        spot: { type: ['string', 'null'], description: 'Puppet: one of the nine spots.' }, scale: { type: ['number', 'null'], description: 'Puppet: its size, 0.2-3; null: its home size.' },
        reset_home: { type: 'boolean', description: 'Puppet: back to its home spot and size (clears its place, size and their keyframes).' },
        blink: { type: 'boolean', description: 'Puppet: blinks by itself (default true).' }, idle: { type: 'boolean', description: 'Puppet: breathes and sways when idle (default true).' }, follow: { type: 'boolean', description: 'Puppet: its eyes follow the mouse pointer (default false).' },
        w: numb('Art: its width, a fraction of the stage.'), flip: { type: 'boolean', description: 'Art: mirrored left to right.' }, hidden: { type: 'boolean', description: 'Art: starts hidden until [show name].' }, name: { type: ['string', 'null'], description: 'Art: its name for [show] / [hide].' },
        look: { type: 'object', description: 'Art: its own type\'s settings (see above). A 3D layer: its looks, e.g. a light { color, intensity, cone, feather, shadowDark, shadows, tx, ty, tz }, a camera { zoom, tx, ty, tz }, a solid { color, metal, rough }, a model { file, clip, clip_speed, metal, rough }, 3D text { text, font, bold, color, depth, bevel }.' },
        chart: { type: 'object', description: 'A chart: any of add_art\'s chart settings (type, d3, depth, title, labels, series, colors, values, legend, axis, grid, build, bg, bgAlpha, ink, border, borderW, round, aspect, callout; a gauge\'s min, max, value, unit, step, zones, digital, decimals, digitalColor, face, needleColor, swing, bounce), merged with what it has.' },
      }, ['show', 'scene', 'layer']),
      annotations: WRITE,
      run: ({ show, scene, ...a }) => S.changeShow(show, (comp) => S.updateLayer(comp, scene, a)),
    },
    {
      name: 'set_keyframes',
      description: 'Animate a layer\'s property over the scene with keyframes: it eases from each key to the next, holds the first value before the first key and the last after. '
        + 'prop: pos (keys { t, x, y }), scale, scale_y as scaleY (%), rot (degrees), opacity (0-100) on any layer; any effect setting (e.g. glow, blur, shadowX; get_catalog looks.effects) on any layer; and on art its type\'s look props (get_catalog looks.keyframes: text color/size/spacing/reveal, shape fill/stroke, path trimStart/trimEnd/lineW, chart grow, callAmount, a gauge\'s value…). '
        + 'mode replace (default) sets these keys only; merge adds them to the keys there (a key within 0.04 s of another replaces it); clear removes them all (the property keeps its first key\'s value).',
      inputSchema: obj({
        show: SHOW, scene: SCENE, layer: str('A puppet\'s name, or a piece of art\'s id, name or file.'), prop: str('The property.'),
        keys: { type: 'array', items: obj({ t: numb('Seconds from the scene\'s start.'), value: { type: ['number', 'string'], description: 'The value (a #rrggbb colour for a colour property).' }, x: numb('pos: 0-1 across.'), y: numb('pos: 0-1 down.'), ease: str('linear, in, out, inout (default) or hold.') }, ['t']) },
        mode: str('replace, merge or clear.', { enum: ['replace', 'merge', 'clear'] }),
      }, ['show', 'scene', 'layer', 'prop']),
      annotations: WRITE,
      run: ({ show, scene, ...a }) => S.changeShow(show, (comp) => S.setKeyframes(comp, scene, a)),
    },
    {
      name: 'copy_art',
      description: 'Put a piece of art in other scenes too (the editor\'s "Copy to all scenes"): the same piece (same id), at the same place in the stack, for the whole of each scene, so it stays put or glides between them. to: "all" (default) or a list of scenes.',
      inputSchema: obj({ show: SHOW, scene: SCENE, art: str('Its id, name or file.'), to: { type: ['string', 'array'], description: '"all", or scenes (numbers, names or ids).', items: { type: ['string', 'integer'] } } }, ['show', 'scene', 'art']),
      annotations: WRITE,
      run: ({ show, scene, art, to }) => S.changeShow(show, (comp) => S.copyArt(comp, scene, { art, to })),
    },
    {
      name: 'add_track',
      description: 'Add music or a sound under a run of scenes: a sound from the library (list_library; upload_asset kind "sound" adds one). It starts with scene from (start: that many seconds into it) and plays until scene to ends (end: stops that many seconds into it) (default: the whole show), looping unless loop: false, and dips under dialogue unless duck: false.',
      inputSchema: obj({
        show: SHOW, file: str('A sound library file (list_library).'), name: str('What to call the track.'),
        from: { type: ['string', 'integer'], description: 'The scene it starts with (default the first).' }, to: { type: ['string', 'integer'], description: 'The scene it ends with (default the last).' },
        start: numb('Seconds into its first scene when it starts (default 0; below 0: it starts that far into its sound).'), end: numb('Seconds into its last scene when it stops (default: when that scene is over).'),
        volume: numb('0-100 (default 60).'), loop: { type: 'boolean', description: 'Loop it (default true).' },
        fadeIn: numb('Seconds (default 1).'), fadeOut: numb('Seconds (default 2).'), duck: { type: 'boolean', description: 'Turn it down while puppets talk (default true).' },
      }, ['show', 'file']),
      annotations: WRITE,
      run: ({ show, ...a }) => S.changeShow(show, (comp) => S.addTrack(comp, a)),
    },
    {
      name: 'update_track',
      description: 'Change an audio track: name, sound file, the scenes it runs from / to and the seconds into them it starts / ends, volume, loop, fades, ducking under dialogue.',
      inputSchema: obj({
        show: SHOW, track: str('Its id, name or file.'), name: str('A new name.'), file: str('Another sound from the library.'),
        from: { type: ['string', 'integer'], description: 'The scene it starts with (changing it clears start).' }, to: { type: ['string', 'integer'], description: 'The scene it ends with (changing it clears end).' },
        start: { type: ['number', 'null'], description: 'Seconds into its first scene when it starts; 0 or null: the scene\'s start.' }, end: { type: ['number', 'null'], description: 'Seconds into its last scene when it stops; 0 or null: when that scene is over.' },
        volume: numb('0-100.'), loop: { type: 'boolean' }, fadeIn: numb('Seconds.'), fadeOut: numb('Seconds.'), duck: { type: 'boolean', description: 'Turn it down while puppets talk.' },
      }, ['show', 'track']),
      annotations: WRITE,
      run: ({ show, ...a }) => S.changeShow(show, (comp) => S.updateTrack(comp, a)),
    },
    {
      name: 'remove_track',
      description: 'Take an audio track out of a show (by its id, name or file).',
      inputSchema: obj({ show: SHOW, track: str('Its id, name or file.') }, ['show', 'track']),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      run: ({ show, track }) => S.changeShow(show, (comp) => S.removeTrack(comp, track)),
    },
    {
      name: 'remove_art',
      description: 'Take a piece of art out of a scene (by its id, name or file).',
      inputSchema: obj({ show: SHOW, scene: SCENE, art: str('Its id, name or file.') }, ['show', 'scene', 'art']),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      run: ({ show, scene, art }) => S.changeShow(show, (comp) => S.removeArt(comp, scene, art)),
    },
    {
      name: 'validate_show',
      description: 'Check a whole show: unknown [actions], missing puppets or art, clips outside their puppet\'s time, lines that cut each other off, empty scenes.',
      inputSchema: obj({ show: SHOW }, ['show']),
      annotations: READ,
      run: ({ show }) => S.validateShow(show),
    },
  ];

  const resources = [
    ...Object.entries(guides).map(([k, g]) => ({ uri: `puppet://guide/${k}`, name: k, title: g.title, description: g.title, mimeType: 'text/markdown', read: g.read })),
    { uri: 'puppet://catalog', name: 'catalog', title: 'Every [action], transition and trigger', description: 'Every [action], transition and trigger', mimeType: 'application/json', read: () => JSON.stringify(catalog, null, 2) },
  ];

  const prompts = [
    { name: 'make_puppet', title: 'Make a puppet', description: 'Design, draw, rig, check, look at and install a new puppet.', arguments: [{ name: 'character', description: 'Who it is and what it looks like.', required: false }],
      get: ({ character }) => [{ role: 'user', content: { type: 'text', text: MAKE_PUPPET(character) } }] },
    { name: 'write_show', title: 'Write a show', description: 'Write a puppet show: cast, scenes, lines and actions.', arguments: [{ name: 'idea', description: 'What the show is about.', required: false }],
      get: ({ idea }) => [{ role: 'user', content: { type: 'text', text: WRITE_SHOW(idea) } }] },
  ];


  const offered = render ? tools : tools.filter((t) => !['render_puppet', 'render_scene'].includes(t.name));
  return {
    name: 'puppetmaster',
    version: versionOf(offered),
    instructions: `PuppetMaster is a puppet theatre (${site}): talking SVG puppets act out shows of scenes. With these tools you can make new puppets and write shows.
- Making a puppet: FIRST ask the user which profiles (front, left, right, back…) and which actions in each they want, and build only those. Then read get_guide "puppet-rig" and "starter-puppet" and write puppet.json and puppet.svg, check_puppet until it has no problems, render_puppet (with svg) and look at the pictures, fix what looks wrong, then install_puppet (chosen: what the user picked).
- Changing a puppet later: set_puppet_profile adds a profile or an action to an installed puppet. Ask the user which first.
- Writing a show: read get_guide "shows" first, list_library, then create_show / add_scene / place_puppet / add_clips, and validate_show at the end.
- [actions] in clips must be names from get_catalog: anything else is spoken aloud.
- Several sessions, and the user in the editor, can change one show at the same time: changes to different scenes never touch each other. Name scenes by id then, and leave scenes you weren't asked about alone.`
      + (render ? '\n- render_scene draws a scene at the times you give, as the editor does: use it only when the user asks you to look at or review a scene, not to check your own work (a person usually reviews it).' : '\n- render_puppet and render_scene are not available on this server (no browser to draw with): check_puppet still checks the rig.'),
    tools: offered,
    resources,
    prompts,
  };
}
