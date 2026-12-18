// The MCP tools, resources and prompts: everything Claude can do in PuppetMaster. Both ways in use them:
// mcp/server.mjs (stdio, on your computer) and the /mcp endpoint in server.mjs (Streamable HTTP with OAuth, see mcp/http.mjs).
//
//   createTools({ api, render, site }) → { name, version, instructions, tools, resources, prompts }  (for createHandler in protocol.mjs)
//   api: createApi(...) (api.mjs). render: offer render_puppet (a browser is there to draw with: canRender() in render.mjs).
//   site: the theatre's address as people know it (the API's own address can be an internal one: see mcp/http.mjs).

import { catalog } from './catalog.mjs';
import { guides, MAKE_PUPPET, WRITE_SHOW } from './guides.mjs';
import { renderSheet } from './render.mjs';
import { createShows } from './shows.mjs';
import { svgProblem } from '../puppet-package.mjs';
import { createHash } from 'node:crypto';

const VIEWS = ['poses', 'face', 'mouths', 'gestures'];
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const numb = (description, extra = {}) => ({ type: 'number', description, ...extra });
const obj = (properties, required = [], extra = {}) => ({ type: 'object', properties, required, additionalProperties: false, ...extra });
const SHOW = str('The show: its path ("My show", "Folder/My show"), as list_shows gives it, or its name.');
const SCENE = { type: ['string', 'integer'], description: 'The scene: its number (1 = the first), its name or its id.' };
const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const manifestArg = { type: ['object', 'string'], description: 'puppet.json: the manifest, as an object or JSON text.' };
const svgArg = str('puppet.svg: the whole rigged drawing, as SVG text.');

/** A manifest and drawing as the server's check / install want them. */
const pkg = ({ manifest, svg, readme }) => ({ manifest: typeof manifest === 'string' ? manifest : JSON.stringify(manifest), svg, ...(readme ? { readme } : {}) });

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
      description: 'Read a guide. "puppet-rig": how a puppet\'s drawing must be built and rigged (read before making a puppet). "starter-puppet": Pip, a complete working puppet to copy. "shows": how shows, scenes, clips and [actions] work (read before writing a show).',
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
      description: 'Every [action] a clip can use (gestures, poses, expressions, eyes, mouths, stage moves and their spots, art, pauses), the layer and scene transitions, and the scene triggers.',
      inputSchema: obj({}),
      annotations: READ,
      run: () => catalog,
    },
    {
      name: 'list_library',
      description: 'What the theatre has to use: the installed puppets (id, name, about), the art library (pictures and videos, for add_art), the sound files and the added fonts (for a text\'s style.font). upload_asset adds more.',
      inputSchema: obj({}),
      annotations: READ,
      run: async () => {
        const [puppets, art, audio, fonts] = await Promise.all([S.installedPuppets(), api('/api/art'), api('/api/audio'), api('/api/fonts')]);
        return {
          puppets: puppets.map((p) => ({ id: p.id, name: p.name, about: p.about || '', description: p.description || '' })),
          art: art.data.map((a) => ({ file: a.file, name: a.name, kind: a.kind, ...(a.w ? { size: `${a.w}×${a.h}` } : {}) })),
          audio: audio.data.map((a) => ({ file: a.file, name: a.name })),
          fonts: fonts.data.map((f) => ({ family: f.family, from: f.source })),
        };
      },
    },
    {
      name: 'list_voices',
      description: 'The ElevenLabs voices on the server\'s account (id, name, gender, age, accent, description), for a cast member\'s voice. Needs the server to have an ElevenLabs key.',
      inputSchema: obj({}),
      annotations: READ,
      run: async () => (await api('/api/voices')).data.map(({ preview, ...v }) => v),
    },

    // ---- puppets -----------------------------------------------------------------------------------------------------------
    {
      name: 'get_puppet',
      description: 'An installed puppet\'s manifest (puppet.json), and with include_svg its drawing (puppet.svg): to learn from one, or to change it and install it again.',
      inputSchema: obj({ id: str('The puppet\'s id.'), include_svg: { type: 'boolean', description: 'Also return the drawing (it can be long).' } }, ['id']),
      annotations: READ,
      run: async ({ id, include_svg }) => {
        const p = (await S.installedPuppets()).find((x) => x.id === id);
        if (!p) throw new Error(`There is no puppet "${id}".`);
        if (id === 'edgar') return { manifest: p, note: 'Edgar is built into the page (rig "edgar") and has no package.' };
        const out = { manifest: p };
        if (include_svg) {
          const r = await api(`/puppets/${encodeURIComponent(id)}/puppet.svg`, { raw: true });
          out.svg = await r.text();
        }
        return out;
      },
    },
    {
      name: 'check_puppet',
      description: 'Check a puppet (puppet.json + puppet.svg) without installing it. Returns ok, the problems (each must be fixed: it can\'t be installed with any) and warnings (things it can\'t do).',
      inputSchema: obj({ manifest: manifestArg, svg: svgArg }, ['manifest', 'svg']),
      annotations: READ,
      run: async (a) => (await api('/api/puppets/check', { method: 'POST', body: pkg(a) })).data,
    },
    {
      name: 'install_puppet',
      description: 'Install a puppet in the theatre, so it can be cast in shows (it appears in + Add puppet). Checked first: refused with the problems if it has any. replace: true to install over an installed puppet with the same id.',
      inputSchema: obj({ manifest: manifestArg, svg: svgArg, readme: str('Optional notes for people: who drew it, how it was made.'), replace: { type: 'boolean' } }, ['manifest', 'svg']),
      annotations: WRITE,
      run: async ({ replace, ...a }) => {
        const { status, data } = await api(`/api/puppets${replace ? '?replace=1' : ''}`, { method: 'POST', body: pkg(a) });
        if (status === 409) throw new Error(`${data.error} Pass replace: true to replace it, or give the new one another id.`);
        if (status === 422) throw new Error(`${data.error}\n- ${data.problems.join('\n- ')}`);
        return { installed: data.puppet.id, name: data.puppet.name, warnings: data.warnings };
      },
    },
    {
      name: 'render_puppet',
      description: 'Draw a puppet and return a picture, to see whether it looks and moves right. Give an installed puppet\'s id, or svg (a drawing not installed yet). '
        + 'view "poses": at rest and in arm and leg poses (joints, hands); "face": every expression, closed eyes, looking aside; "mouths": all twelve mouth frames; "gestures": every gesture part-way through. '
        + 'Or cells: your own list, each { label, gesture, at (0-1 of the way through it), pose, expression, mouth, eyes, look: [x, y], zoom: "head" }.',
      inputSchema: obj({
        puppet: str('An installed puppet\'s id (or "edgar").'),
        svg: str('A drawing to try before installing it (instead of puppet).'),
        view: str('What to show (default poses).', { enum: VIEWS }),
        cells: { type: 'array', description: 'Your own cells instead of a view.', items: { type: 'object' }, maxItems: 40 },
        hue: numb('A colour turn in degrees, as a cast member\'s hue.'),
      }),
      annotations: READ,
      run: async ({ puppet, svg, view = 'poses', cells, hue }) => {
        if (!puppet && !svg) throw new Error('Give puppet (an installed puppet\'s id) or svg.');
        if (svg) { const why = svgProblem(svg); if (why) throw new Error(why); }
        if (puppet && !svg && !(await S.installedPuppets()).some((p) => p.id === puppet)) throw new Error(`There is no puppet "${puppet}". Pass svg to draw one that isn't installed.`);
        const r = await renderSheet({ ...(svg ? { svg } : { puppet }), view, ...(cells ? { cells } : {}), ...(hue ? { hue } : {}) }, api);
        // a drawing that isn't installed yet: the rig check too, since a missing part can still draw (it just won't move)
        let rig = null;
        if (svg) {
          const rigName = /data-rig\s*=\s*["']edgar["']/.test(svg) ? 'edgar' : 'cutout';
          rig = (await api('/api/puppets/check', { method: 'POST', body: pkg({ manifest: { format: 'edgar-puppet', formatVersion: 1, id: 'draft', name: 'Draft', rig: rigName }, svg }) })).data;
        }
        const text = `${svg ? 'The drawing' : puppet} · ${cells ? `${cells.length} cells` : `view ${view}`} · ${r.width}×${r.height}`
          + (r.problems.length ? `\nProblems drawing it:\n- ${r.problems.join('\n- ')}` : '')
          + (rig?.problems?.length ? `\nRig problems (check_puppet):\n- ${rig.problems.join('\n- ')}` : '')
          + (rig?.warnings?.length ? `\nRig warnings:\n- ${rig.warnings.join('\n- ')}` : '');
        return { content: [{ type: 'image', data: r.png, mimeType: 'image/png' }, { type: 'text', text }] };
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
          puppet: str('An installed puppet\'s id (list_library).'), name: str('Its name in this show (default: the puppet\'s own).'),
          spot: str('Where it stands at the start of a scene.'), scale: numb('Its size, 0.2-3.'), hue: numb('A colour turn in degrees.'), voice: str('An ElevenLabs voice id.'),
        }, ['puppet']) },
      }, ['path']),
      annotations: WRITE,
      run: (a) => S.createShow(a),
    },
    {
      name: 'add_cast_member',
      description: 'Add a puppet to a show\'s cast. It is in no scene until you place it (place_puppet or add_clips).',
      inputSchema: obj({ show: SHOW, puppet: str('An installed puppet\'s id.'), name: str('Its name in this show.'), spot: str('Its home spot.'), scale: numb('0.2-3'), hue: numb('degrees'), voice: str('An ElevenLabs voice id.') }, ['show', 'puppet']),
      annotations: WRITE,
      run: async ({ show, ...c }) => {
        const puppets = await S.installedPuppets();
        return S.changeShow(show, (comp) => ({ warnings: S.addCast(comp, c, puppets), cast: comp.cast.map((x) => x.name) }));
      },
    },
    {
      name: 'add_scene',
      description: 'Add a scene to a show (at the end, or at a position).',
      inputSchema: obj({
        show: SHOW, name: str('The scene\'s name.'), at: { type: 'integer', description: 'Its position (1 = first). Default: the end.' },
        duration: { type: ['number', 'string'], description: 'Run time in seconds, or "auto" (until its clips finish; the default).' },
        trigger: { type: ['string', 'object'], description: 'How the show moves on after it: "click", "auto", or { type: "delay", delay: seconds }.' },
        transition: { type: ['string', 'object'], description: 'How it comes in: a type (fade, black, push, wipe, split, reveal, cover, shape, bars, zoom) or { type, dur, dir }.' },
        puppets: { type: 'array', items: { type: 'string' }, description: 'Cast members to put in it, by name.' },
      }, ['show']),
      annotations: WRITE,
      run: ({ show, ...a }) => S.changeShow(show, (comp) => S.addScene(comp, a)),
    },
    {
      name: 'update_scene',
      description: 'Change a scene\'s name, run time, trigger or transition, or move it (move_to: its new position).',
      inputSchema: obj({
        show: SHOW, scene: SCENE, name: str('A new name.'), duration: { type: ['number', 'string', 'null'], description: 'Seconds, or "auto".' },
        trigger: { type: ['string', 'object'] }, transition: { type: ['string', 'object', 'null'], description: 'A type, { type, dur, dir }, or "none".' },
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
      name: 'place_puppet',
      description: 'Put a cast member in a scene, or change when and where it is there: in / out (seconds; default the whole scene), a spot or x / y (fractions of the stage, y = the middle of the figure), scale, and how it comes in and goes (enter / exit: a layer transition like fade, pop, smoke, fly-left). null clears a setting.',
      inputSchema: obj({
        show: SHOW, scene: SCENE, puppet: str('The cast member\'s name.'),
        in: { type: ['number', 'null'] }, out: { type: ['number', 'null'] }, spot: { type: ['string', 'null'] }, x: numb('0-1, left to right'), y: numb('0-1, top to bottom'),
        scale: { type: ['number', 'null'] }, enter: { type: ['string', 'object', 'null'] }, exit: { type: ['string', 'object', 'null'] },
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
      description: 'Add a file of your own to the theatre\'s library, through the same checks as the editor\'s upload. kind "art": a picture (PNG, JPEG, WebP, GIF, SVG) or video (MP4, WebM, MOV), for add_art (backdrop: true fills the stage). kind "sound": an MP3, WAV, OGG, M4A or AAC file. kind "font": a TTF, OTF, WOFF or WOFF2 file (Bold / Italic in its name makes it that face of the family), or google: a Google Fonts family to fetch, for a text\'s style.font. A file on disk (the usual way, and the only sensible one for a picture, video or sound): give kind and name only, and you get an upload link; send the file to it with the curl command in the answer (a link is single-use and lasts 15 minutes); curl prints the added file. A small file or an SVG you wrote: give it here instead, as base64 (data) or SVG text (svg), up to about 8 MB. name names it (a free name is picked if it is taken). Puppets go in with install_puppet.',
      inputSchema: obj({
        kind: str('What it is.', { enum: ['art', 'sound', 'font'] }),
        name: str('What to call it, e.g. "beach", "crowd-cheer" or "Fancy Bold". For a google font: not needed.'),
        data: str('A small file\'s bytes, base64-encoded. Leave out (with svg and google) to get an upload link instead.'),
        svg: str('kind "art": an SVG drawing, as text (instead of data).'),
        google: str('kind "font": a Google Fonts family to fetch instead of a file, e.g. "Lobster".'),
      }, ['kind']),
      annotations: WRITE,
      run: async ({ kind, name, data, svg, google }) => {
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
        if (!data && !svg) { // a file on disk: an upload link to send it to
          const { data: link } = await api('/api/upload-links', { method: 'POST', body: { kind, name: String(name) } });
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
        const { data: r } = await api(`${route}?name=${encodeURIComponent(name)}`, { method: 'POST', body: bytes });
        if (kind === 'font') return { kind, family: r.family, faces: r.faces.map((f) => `${f.weight}${f.style === 'italic' ? ' italic' : ''}`), next: `style: { font: "${r.family}" } on a text in add_art` };
        if (kind === 'sound') return { kind, file: r.file, name: r.name, ...(r.bytes ? { bytes: r.bytes } : {}) };
        return { kind, file: r.file, name: r.name, type: r.kind, ...(r.w ? { size: `${r.w}×${r.h}` } : {}), bytes: r.bytes, next: `add_art with file: "${r.file}" (backdrop: true to fill the stage)` };
      },
    },
    {
      name: 'add_art',
      description: 'Put art in a scene: a picture or video from the art library (file), a text, or a chart (bar, stacked, line, pie, doughnut; flat or 3D) that grows in as it comes on: bars rise one after another, a line draws itself, a pie sweeps round. backdrop: true makes it fill the stage at the back. x, y: its middle as fractions of the stage; w: its width as a fraction of it. opacity: how solid it is, 0-100 (default 100; e.g. 25 for a faint backdrop). in / out: when it is there (seconds). name: what [show name] / [hide name] call it.',
      inputSchema: obj({
        show: SHOW, scene: SCENE, file: str('An art library file (list_library).'), text: str('A text to show instead of a file.'), name: str('Its name for [show] / [hide].'),
        backdrop: { type: 'boolean' }, x: numb('0-1'), y: numb('0-1'), w: numb('width, a fraction of the stage'), opacity: numb('How solid it is, 0-100 (default 100: solid).'), in: numb('seconds'), out: numb('seconds'),
        enter: { type: ['string', 'object'], description: 'A layer transition as it comes in.' }, exit: { type: ['string', 'object'], description: 'A layer transition as it goes.' },
        chart: obj({
          type: str('bar (default), stacked, line, pie or doughnut.', { enum: ['bar', 'stacked', 'line', 'pie', 'doughnut'] }),
          d3: { type: 'boolean', description: 'Draw it in 3D, with depth.' }, depth: numb('3D depth, % (100 = the usual, 0-400).'),
          title: str('Its title, above it.'),
          labels: { type: 'array', items: { type: 'string' }, description: 'One per bar, point or slice: ["Jan", "Feb", …].' },
          series: { type: 'array', items: obj({ name: str('The series\' name (in the legend).'), values: { type: 'array', items: { type: 'number' }, description: 'One number per label.' }, color: str('#rrggbb') }, ['values']), description: 'The data: one series for a simple chart; more make grouped (bar), stacked or several lines. Pie and doughnut use the first.' },
          colors: { type: 'array', items: { type: 'string' }, description: 'Pie and doughnut: a #rrggbb per slice.' },
          values: { type: 'boolean', description: 'Show the numbers on it (default true).' }, legend: { type: 'boolean', description: 'false hides the legend.' },
          build: numb('Seconds it takes to grow in once it comes on (default 1.5; 0: there at once).'),
          bg: { type: ['string', 'null'], description: 'The card behind it, #rrggbb (default white); null for none.' }, bgAlpha: numb('The card\'s opacity, 0-100.'),
          ink: str('Text colour, #rrggbb.'), border: str('A border colour, #rrggbb.'), borderW: numb('Border width, hundredths of the chart\'s width.'),
          round: numb('How rounded the bar ends are, 0-100.'), aspect: numb('Height / width (default 0.62; pie 0.7).'),
        }, ['labels', 'series'], { description: 'A chart instead of a file or text.' }),
        style: obj({ font: str('rounded, serif, mono or an added font\'s family'), size: numb('letter height, % of the box width'), color: str('#rrggbb'), outline: { type: ['string', 'null'] }, bg: str('#rrggbb box behind'), bold: { type: 'boolean' }, align: str('left, center or right') }, [], { description: 'For a text.' }),
      }, ['show', 'scene']),
      annotations: WRITE,
      run: ({ show, scene, ...a }) => S.changeShow(show, (comp) => S.addArt(comp, scene, a)),
    },
    {
      name: 'add_track',
      description: 'Add music or a sound under a run of scenes: a sound from the library (list_library; upload_asset kind "sound" adds one). It starts with scene from (start: that many seconds into it) and plays until scene to ends (end: stops that many seconds into it) (default: the whole show), looping unless loop: false, and dips under dialogue unless duck: false.',
      inputSchema: obj({
        show: SHOW, file: str('A sound library file (list_library).'), name: str('What to call the track.'),
        from: { type: ['string', 'integer'], description: 'The scene it starts with (default the first).' }, to: { type: ['string', 'integer'], description: 'The scene it ends with (default the last).' },
        start: numb('Seconds into its first scene when it starts (default 0).'), end: numb('Seconds into its last scene when it stops (default: when that scene is over).'),
        volume: numb('0-100 (default 60).'), loop: { type: 'boolean', description: 'Loop it (default true).' },
        fadeIn: numb('Seconds (default 1).'), fadeOut: numb('Seconds (default 2).'), duck: { type: 'boolean', description: 'Turn it down while puppets talk (default true).' },
      }, ['show', 'file']),
      annotations: WRITE,
      run: ({ show, ...a }) => S.changeShow(show, (comp) => S.addTrack(comp, a)),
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


  const offered = render ? tools : tools.filter((t) => t.name !== 'render_puppet');
  return {
    name: 'puppetmaster',
    version: versionOf(offered),
    instructions: `PuppetMaster is a puppet theatre (${site}): talking SVG puppets act out shows of scenes. With these tools you can make new puppets and write shows.
- Making a puppet: read get_guide "puppet-rig" and "starter-puppet" first. Then write puppet.json and puppet.svg, check_puppet until it has no problems, render_puppet (with svg) and look at the pictures, fix what looks wrong, then install_puppet.
- Writing a show: read get_guide "shows" first, list_library, then create_show / add_scene / place_puppet / add_clips, and validate_show at the end.
- [actions] in clips must be names from get_catalog: anything else is spoken aloud.`
      + (render ? '' : '\n- render_puppet is not available on this server (no browser to draw with): check_puppet still checks the rig.'),
    tools: offered,
    resources,
    prompts,
  };
}
