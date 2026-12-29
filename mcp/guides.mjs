// What a model reads before it makes something: the rig contract (docs/PUPPET_PACKAGE.md), the starter puppet, and how shows work.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, catalog } from './catalog.mjs';
import { FORMAT_GUIDE } from '../shared/custom-effects.mjs';

const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

export const SHOWS_GUIDE = `# Writing a show with the PuppetMaster tools

A **show** is a cast of puppets, scenes in order and audio tracks. It is saved as a file on the server, named by its path ("My show" or "Folder/My show").

## The pieces
- **Cast**: the puppets in the show. Each is an installed puppet (list_library), with its own name (unique in the show), home spot, size, colour (hue) and voice.
- **A narrator** is a cast member that is only a voice: cast the built-in puppet "narrator", give it a voice, and add_clips its lines like a puppet's. Nothing of it is on the stage, so its clips are lines only (they may have [pause], [show …] / [hide …] and stage events like [shake]), and its layer has only in and out. When captions are on, its lines are closed captions along the bottom.
- **Scenes** play in order. A scene has a **run time** (duration in seconds, or "auto": until its clips finish), a **trigger** that says how the show moves on afterwards (click, auto, or delay N seconds), an optional **repeat** (play it N times, or loop forever until a click / Space / →, which always move on) and an optional **transition** into it (fade, black, push, wipe, split, reveal, cover, shape, bars, zoom).
- **A puppet is in a scene only if it has a layer there** (place_puppet, or add_clips puts it in). A layer has an in and out time (default: the whole scene) and a place (one of nine spots, or x / y as fractions of the stage: 0,0 top left, 1,1 bottom right; y is where the middle of the figure is) and a scale (0.2-3).
- **Clips** are what a puppet says and does, each starting at a time t (seconds from the start of the scene):
  - a **line** (kind "say"): words, with [actions] in them that fire on their word: \`[wave] Hello there! [shrug] I'm not sure.\`
  - an **action clip** (kind "act"): actions only: \`[happy] [jump]\` (one after another) or \`[wave + kick]\` (together).
  - A puppet's new line cuts off its previous line if that is still talking, so space lines out: a line takes about 0.38 s a word plus its [pause]s. Different puppets can talk over each other. Action clips play alongside lines.
  - To take turns, start each reply after the line before it ends. add_clips reports each clip's estimated length ("about") and warns when lines cut each other off.
- **Art** (add_art): a picture or video from the art library (upload_asset adds your own pictures, videos, sounds and fonts; art and sounds belong to shows, so give it the show; import_assets brings in another show's), a text, or a chart (bar, stacked, line, pie, doughnut, gauge; flat or 3D with d3: true) that grows in when it comes on: e.g. chart: { type: 'bar', d3: true, title: 'Sales', labels: ['Q1', 'Q2'], series: [{ name: 'Sales', values: [12, 19] }] }, with in: the second it appears. A chart can call out one data point (chart: { callout: { point: 'Q2' } }: its slice pulls out, its bar or point grows, the others fade back); to do it on a click, put a click stop at that second and set_keyframes callAmount from 0 there to 100 about 0.7 s later. A gauge is a chart too, a car-style dial with a needle: chart: { type: 'gauge', title: 'Speed', unit: 'mph', min: 0, max: 160, value: 95, digital: true, zones: [{ from: 120, to: 160, color: '#db3b34', label: 'Danger' }] }; its needle rises when it comes on, overshoots and settles, and does so again at each keyframed change of value (set_keyframes prop value). Its needle never sits quite still: bounce (0-100, default 30) is how much it quivers, also once the scene is over. A backdrop fills the stage, at the back. opacity (0-100) makes any art fainter, e.g. opacity: 25 for a washed-out backdrop. [show name] / [hide name] in a clip fade a piece of art in or out.
- **3D** (like After Effects' 3D layers): add_art object3d: { kind } puts a 3D layer in: a solid (prim: cube, sphere, cylinder, cone, torus, pyramid, plane: a floor), extruded 3D text (text3d), a glTF model from the art library (model: give file, a .glb; its animation plays), a camera, or a light (spot, point, parallel, ambient; shadows: true casts shadows). x, y place it on the stage plane as the default camera sees it, w is its size; z (% of the stage width, positive is away from the camera), rot_x and rot_y place it in depth. The scene is seen through its front-most camera (with none, the stage square on; a two-node camera aims at its point of interest tx, ty, tz, so keyframing its pos orbits it). With no lights, objects get a soft default light. A puppet or 2D art becomes a flat card in 3D space with update_layer is3d: true (then z, rot_x, rot_y; the scene's lights light it). Next to each other in the layer order, 3D layers are sorted by distance. Keyframe it all with set_keyframes: pos, z, rotX, rotY, rot, scale, and looks like objColor, zoom, tx, intensity.
- **Shapes and lines** (add_art shape / path): a shape (rect, round, ellipse, triangle, star, heart, arrow, bubble), or a line through points on the stage (curved with in / out handles, dashed, with arrow ends) that can draw itself on (draw_on: seconds).
- **Changing what is there** (update_layer): any puppet or art layer's place, size, rotation, opacity, transitions, blend mode, **effects** (shadow, glow, blur, silhouette, toon… get_catalog looks.effects), a text's **text_effects** (typewriter, wave, highlighter… by letter, word or line, once or repeating with an intermission: get_catalog looks.textEffects), lock, order in the stack, and art's own look. **Keyframes** (set_keyframes) animate any of those over the scene, e.g. a puppet's pos from { t: 0, x: 0.2, y: 0.6 } to { t: 2, x: 0.8, y: 0.6 }, or a text's reveal 0 → 100 to type it out.
- **Masks** (update_layer mask: { layer }): a layer shows only where another one is, like Illustrator's clipping mask or After Effects' track matte: a photo inside a title, a puppet seen through a porthole, a wipe by an animated shape. invert, feather and type: luma change how.
- **Scenes inside scenes** (After Effects' precomps): add_art nested_scene: { scene, loop, loop_from } plays another scene of the show as one layer, which can be moved, sized, timed and faded as a whole, and used in several scenes; move_into_scene makes one from art that is already there. A looping one goes on while the scene waits at a click stop: a drawing that draws itself again and again, an animated logo, a busy background. loop_from plays its start once (it arrives) and loops the rest. Art only: no puppets, 3D or masks inside.
- **Scene extras** (update_scene): stage looks over the whole stage (film, tv, rays), click stops where the scene waits for the presenter (videos pause on that exact frame), hidden: true to skip the scene when presenting; duplicate_scene copies a scene.
- **Music** (add_track): a sound from the library (upload_asset kind "sound") under a run of scenes (from / to, default the whole show; start / end: seconds into the first / last scene); it loops, fades in and out, and dips under dialogue.

## Actions
${catalog.syntax}
Call get_catalog for every name. The common ones:
- gestures: ${catalog.gestures.names.join(', ')}
- a 3D puppet (is3d in list_library) does all of these and also its own actions, listed there: its model's animations, like [waveAtPassingCar], only in its own clips. Turn its layer's is3d on to stand it in the scene's 3D space, among 3D objects, lit by the lights and seen by the camera
- poses (held): ${catalog.poses.names.join(', ')}
- expressions: ${catalog.expressions.names.join(', ')}
- stage: [move left], [poof right], [teleport center], [vanish], [appear left], [scale 1.5], [resetScene]; spots: ${catalog.stage.spots.join(', ')}
- timing: [pause] (0.5 s) or [pause 2]
- profiles: [turn left], [turn right], [turn back], [turn front] turn a puppet to be seen from another side, if it has it (list_library: profiles). place_puppet profile sets how it starts the scene. To walk across the stage properly: [turn left] [move left], then [turn front]. Each profile does only the actions listed for it. [walk 4] walks on the spot for 4 s.

## A good way to work
1. list_library to see the puppets and art; create_show with a cast (or get_show on an existing one).
2. For each scene: add_scene (or use "Scene 1"), add_art for a backdrop, place_puppet to set where each puppet stands, then add_clips with all the scene's lines and actions in one call.
3. validate_show, and fix every problem.
4. Don't render it to check your work unless the user asks you to look at it or review it: a person usually reviews the show and gives feedback. When asked, render_scene draws a scene at the times you give (seconds into it, e.g. [0.5, 4, 7.5]), as the editor shows it at its playhead: backdrops, art, where the puppets are, layer effects, custom timed effects part-way through (give a time between its start and start + its length), stage looks and events. Puppets stand at rest (their clips' gestures and mouths play only live).
5. Tell the user to open the show in PuppetMaster (the ▾ next to the show's name → Open…) and press ▶ to play it. Voices use ElevenLabs if the server has a key; "Silent rehearsal" plays it without sound.

Keep lines short and natural, give every puppet something to do while others talk (a [headNod], [lookLeft]), and use expressions to show how they feel.
`;

/** Examples of each kind of custom effect (each passes checkEffect). */
export const EFFECT_EXAMPLES = {
  layer: { kind: 'layer', name: 'Pulse glow', help: 'A coloured glow that swells and fades like a heartbeat', params: { size: { default: 18, min: 0, max: 80, unit: 'px' }, tint: { default: '#ffcc33' }, speed: { default: 1.2, min: 0.1, max: 6, unit: '/s' } },
    filter: { primitives: [
      { type: 'feMorphology', in: 'SourceAlpha', operator: 'dilate', radius: 'size * k * 0.15', result: 'fat' },
      { type: 'feGaussianBlur', in: 'fat', stdDeviation: 'size * k * (0.55 + 0.45 * sin(t * speed * tau))', result: 'soft' },
      { type: 'feFlood', floodColor: 'tint' }, { type: 'feComposite', in2: 'soft', operator: 'in', result: 'halo' },
      { type: 'feMerge', children: [{ type: 'feMergeNode', in: 'halo' }, { type: 'feMergeNode', in: 'SourceGraphic' }] }] } },
  layerFromBuiltIns: { kind: 'layer', name: 'Ghostly', help: 'Pale, see-through blue and softly glowing', params: { amount: { default: 70, min: 0, max: 100, unit: '%' } },
    fx: { saturate: '100 - amount * 0.8', brightness: '100 + amount * 0.3', hue: 'amount * 1.4', glow: 'amount / 4', glowColor: '#bfe8ff', blur: 'amount / 60' } },
  timedLayer: { kind: 'layer', name: 'Zapped', help: 'Struck by lightning: it flashes and shudders with electricity, goes dark and sooty, then smoulders with smoke curling off it', dur: 2.5,
    params: { power: { default: 80, min: 0, max: 100, unit: '%' }, tint: { default: '#9fd0ff' } },
    fx: { brightness: '100 + power * 3 * (1 - ramp(at, 0.05, 0.5)) - 35 * bump(u, 0.15, 1)', electric: 'power / 8 * (1 - ramp(at, 0.6, 1.2))', electricColor: 'tint', jitter: 'power / 12 * (1 - ramp(at, 0.5, 1))', sepia: '50 * bump(u, 0.15, 1)' },
    art: [{ type: 'lightning', at: 0, dur: 0.5, strikes: 2, color: 'tint' }, { type: 'sparks', at: 0.08, dur: 0.8 }, { type: 'smoke', at: 0.5, dur: 3, amount: 'power / 12' }] },
  transition: { kind: 'transition', name: 'Swoop', help: 'Swings in from the left on a curve, turning upright as it lands', dur: 0.9,
    in: { op: 'ramp(p, 0, 0.4)', dx: '-0.45 * (1 - easeOut(p))', dy: '-0.12 * sin(pi * (1 - easeOut(p)))', rot: '-35 * (1 - easeOut(p))', scale: 'lerp(0.6, 1, easeOut(p))' } },
  look: { kind: 'look', name: 'Toxic mist', help: 'Sickly green light and glowing spores drifting up from the ground', params: { thick: { default: 60, min: 0, max: 100, unit: '%' }, tint: { default: '#66ff88' } },
    grade: { saturate: '100 - thick / 3', hue: 'thick / 4', brightness: '100 - thick / 6' },
    layers: [{ gradient: { type: 'linear', angle: 0, stops: [{ color: 'tint', at: 0, alpha: 'thick / 130' }, { color: 'tint', at: 45, alpha: 0 }] }, blend: 'screen', opacity: '0.85 + 0.15 * sin(t * 0.7)' }],
    particles: [{ shape: 'dot', from: 'bottom', angle: 270, spread: 25, speed: 35, count: 'thick', size: 4, sizeVary: 70, wobble: 20, twinkle: 40, color: 'tint', glow: 8, blend: 'screen' }] },
  event: { kind: 'event', name: 'Big boom', icon: '💥', help: 'A white flash, a hard shake and a rumble that dies away', dur: 2, params: { strength: { default: 80, min: 0, max: 100, unit: '%' } },
    look: { dx: 'strength / 100 * 40 * (1 - u) ^ 2 * sin(at * 70)', dy: 'strength / 100 * 25 * (1 - u) ^ 2 * sin(at * 53 + 1)', scale: '1 + 0.06 * strength / 100 * (1 - ramp(u, 0, 0.3))',
      flash: { color: '#ffffff', a: 'strength / 100 * (1 - ramp(at, 0, 0.25))' }, vig: { color: '#ff5a1a', a: '0.6 * strength / 100 * bump(u, 0, 0.6)' } },
    events: [{ at: 0.05, type: 'explosion', strength: 'strength', size: 35 }] },
  scene: { kind: 'scene', name: 'Slam in', icon: '⇚', help: 'The new scene slams in from the side over the old one, which shrinks back into the dark, with a flash as it lands', dur: 1, dirs: true, order: 'new', backdrop: '#000000',
    old: { scale: 'lerp(1, 0.82, easeInOut(u))', brightness: '1 - 0.6 * u', blur: '4 * u' },
    new: { dx: 'dirx * (1 - easeOut(ramp(u, 0, 0.7)))', dy: 'diry * (1 - easeOut(ramp(u, 0, 0.7)))', rot: 'dirx * 4 * (1 - ramp(u, 0, 0.7))' },
    cover: { color: '#ffffff', a: '0.7 * bump(u, 0.62, 0.9)' } },
  sceneIris: { kind: 'scene', name: 'Peephole', help: 'The old scene closes to a small circle, then the new one opens out of it', dur: 1.4, backdrop: '#000000',
    old: { iris: 'lerp(0.6, 0.06, easeInOut(ramp(u, 0, 0.45)))', op: '1 - ramp(u, 0.45, 0.5)' }, new: { iris: 'lerp(0.06, 0.6, easeInOut(ramp(u, 0.5, 1)))', op: 'ramp(u, 0.45, 0.5)' } },
};

export const EFFECTS_GUIDE = `# Making custom effects

You can make new **layer effects**, **layer transitions**, **stage looks**, **stage events** and **scene transitions**. create_effect checks one and saves it in the theatre's
library, where it sits beside the built-in ones: in the editor's Effects panel (under ★ Mine) and in every tool that takes an effect. A show that uses one
carries a copy of it, so it still plays if the effect is later changed or deleted.

An effect is JSON: numbers, "#rrggbb" colours and small **expressions** over its params and a few variables. No code runs: an expression is arithmetic and the
functions listed below, nothing else.

## Using one
- layer effect: update_layer / add_art effects: { "my-pulse-glow": true } or { "my-pulse-glow": { size: 30, tint: "#ff4400" } }. Keyframe a setting with set_keyframes prop "my-pulse-glow:size".
- timed layer effect (one with dur): update_layer effects: { "my-zapped": { start: 5 } } plays it once, 5 s into the scene (with any of its settings beside start). Before and after, the layer is as it was.
- transition: update_layer enter / exit: "my-swoop" or { type: "my-swoop", dur: 1.2 }.
- stage look: update_scene looks: { "my-toxic-mist": { thick: 80 } } (or true), with from / until / fade_in / fade_out as for any look.
- scene transition: update_scene / add_scene transition: "my-slam-in", or { type: "my-slam-in", dur: 1.2, dir: "left" } (dir only if it has dirs: true).
- stage event: update_scene events: [{ t: 3, type: "my-big-boom", strength: 90 }], or from a clip as [mybigboom] (its id without "my-" and hyphens; [mybigboom 2] is twice as strong only if it has a strength or amount param).

## Tips
- Start from an example below and change it. Keep params few and meaningful (what someone would want to tweak), with sensible ranges.
- Layer effect sizes: a filter works in the px of the layer as drawn, so multiply sizes by k (px per px of a 1000 px wide stage).
- Anything in a layer effect's filter that uses t animates by itself (t: seconds, always running). fx (built-in effects) can only use the params.
- A moment that happens to a layer (struck, zapped, splatted) is a timed layer effect: give it dur, and its fx and filter may use at (seconds since it started) and u (0 → 1); art draws lightning, smoke or sparks round the layer, or a laser shooting out of a puppet's eye. Make it go back to normal by its end (ramp, bump).
- Transitions: write the In with p going 0 → 1 (p is how much of the layer is there). Give out only if going should differ from the In played backwards.
- Events: u goes 0 → 1 over dur; fade things in and out (ramp, bump) so they start and end at nothing. Add built-in events (events) for sound and spectacle: explosion and lightning bring their sound.
- Scene transitions: the old scene is a still picture of how the last scene ended; the new one is live. Both are on the stage all through it, the old one over the new one
  (order: "new" puts the new one on top), so something must move, fade or clip the top one out of the way by u = 1. A fade through a colour is cover: { color, a: "bump(u, 0, 1)" }.
- create_effect tries every expression with the default params and tells you exactly what is wrong. Then use the effect in a scene and look at it in the editor.

## The format
\`\`\`json
${JSON.stringify(FORMAT_GUIDE, null, 1)}
\`\`\`

## Examples
${Object.entries(EFFECT_EXAMPLES).map(([k, v]) => `### ${k}\n\`\`\`json\n${JSON.stringify(v, null, 1)}\n\`\`\``).join('\n\n')}
`;

export const guides = {
  'puppet-rig': {
    title: 'How a puppet is drawn and rigged (puppet.json + puppet.svg)',
    read: () => read('docs', 'PUPPET_PACKAGE.md'),
  },
  'starter-puppet': {
    title: 'Pip, the starter puppet: a complete, commented, working rig to copy',
    read: () => `# Pip, the starter puppet\n\n## puppet.json\n\`\`\`json\n${read('docs', 'puppet-starter', 'puppet.json').trim()}\n\`\`\`\n\n## puppet.svg\n\`\`\`xml\n${read('docs', 'puppet-starter', 'puppet.svg').trim()}\n\`\`\`\n`,
  },
  shows: { title: 'How shows, scenes, clips and [actions] work, and how to write one with these tools', read: () => SHOWS_GUIDE },
  effects: { title: 'How to make custom layer effects, layer transitions, stage looks, stage events and scene transitions (create_effect), with examples', read: () => EFFECTS_GUIDE },
};

export const MAKE_PUPPET = (description) => `Make a new puppet for PuppetMaster: ${description || '(ask me what character I want)'}

First, ask me these two things (with your question tool, if you have one), unless I have already said. Wait for my answer, and build only what I choose: every extra profile is a whole new drawing, and every extra action is more work.
- **Profiles:** which sides should it be seen from? front (always), left, right (it can be the left one mirrored), back, or turned a little (front-left, front-right, back-left, back-right).
- **Actions:** for each profile, which ones? For the front the built-in ones (wave, point, shrug, clap, dance…) come free with the rig, but the extra hands they use (fist, pointing, palm, clap) are drawn only if wanted. A side or back view needs its own: walk is the usual one.

Work like this:
1. Read the guides "puppet-rig" and "starter-puppet" (get_guide) if you haven't. Pip is a working rig: copy its structure.
2. Design the character front-on, standing, arms hanging at its sides, in flat vector shapes. Pick a unique lower-case id.
   If I gave you a picture of the character, match it: its proportions, colours, clothes and face. Redraw it as flat shapes (don't embed the picture), turn it to face front if it doesn't, and put its arms down at its sides.
3. Write puppet.json (with "profiles": the ones I chose, and their actions) and puppet.svg, and one more rigged drawing for each other profile (see Profiles in the guide), following the rig exactly: every required id, the nesting, the data- pivots on the joints, all twelve mouth frames (all but mouth-rest hidden), data-unit = viewBox height ÷ 483.
4. check_puppet, and fix every problem. Read the warnings.
5. render_puppet with your svg (view "poses", then "mouths" and "face", and "profiles" if it has more than a front) and LOOK at the pictures: joints that come apart, hands pointing the wrong way, parts swinging through the head, mouths in the wrong place or a different size. If I gave you a picture, compare the render with it side by side. Fix the drawing and render again until it looks right.
6. install_puppet, with chosen: the profiles and actions I picked. Then tell me its id, and that it is in + Add puppet in the Assets panel.`;

export const WRITE_SHOW = (idea) => `Write a puppet show in PuppetMaster: ${idea || '(ask me what the show is about)'}

Read the "shows" guide (get_guide) first, and call list_library to see which puppets and art there are. Then create the show, its scenes, the puppets' places and all their clips, run validate_show and fix every problem. Finish by telling me the show's path and how to open and play it.`;
