// What a model reads before it makes something: the rig contract (docs/PUPPET_PACKAGE.md), the starter puppet, and how shows work.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, catalog } from './catalog.mjs';

const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

export const SHOWS_GUIDE = `# Writing a show with the PuppetMaster tools

A **show** is a cast of puppets, scenes in order and audio tracks. It is saved as a file on the server, named by its path ("My show" or "Folder/My show").

## The pieces
- **Cast**: the puppets in the show. Each is an installed puppet (list_library), with its own name (unique in the show), home spot, size, colour (hue) and voice.
- **Scenes** play in order. A scene has a **run time** (duration in seconds, or "auto": until its clips finish), a **trigger** that says how the show moves on afterwards (click, auto, or delay N seconds), an optional **repeat** (play it N times, or loop forever until a click / Space / →, which always move on) and an optional **transition** into it (fade, black, push, wipe, split, reveal, cover, shape, bars, zoom).
- **A puppet is in a scene only if it has a layer there** (place_puppet, or add_clips puts it in). A layer has an in and out time (default: the whole scene) and a place (one of nine spots, or x / y as fractions of the stage: 0,0 top left, 1,1 bottom right; y is where the middle of the figure is) and a scale (0.2-3).
- **Clips** are what a puppet says and does, each starting at a time t (seconds from the start of the scene):
  - a **line** (kind "say"): words, with [actions] in them that fire on their word: \`[wave] Hello there! [shrug] I'm not sure.\`
  - an **action clip** (kind "act"): actions only: \`[happy] [jump]\` (one after another) or \`[wave + kick]\` (together).
  - A puppet's new line cuts off its previous line if that is still talking, so space lines out: a line takes about 0.38 s a word plus its [pause]s. Different puppets can talk over each other. Action clips play alongside lines.
  - To take turns, start each reply after the line before it ends. add_clips reports each clip's estimated length ("about") and warns when lines cut each other off.
- **Art** (add_art): a picture or video from the art library (upload_asset adds your own pictures, videos, sounds and fonts), a text, or a chart (bar, stacked, line, pie, doughnut; flat or 3D with d3: true) that grows in when it comes on: e.g. chart: { type: 'bar', d3: true, title: 'Sales', labels: ['Q1', 'Q2'], series: [{ name: 'Sales', values: [12, 19] }] }, with in: the second it appears. A backdrop fills the stage, at the back. opacity (0-100) makes any art fainter, e.g. opacity: 25 for a washed-out backdrop. [show name] / [hide name] in a clip fade a piece of art in or out.
- **3D** (like After Effects' 3D layers): add_art object3d: { kind } puts a 3D layer in: a solid (prim: cube, sphere, cylinder, cone, torus, pyramid, plane: a floor), extruded 3D text (text3d), a glTF model from the art library (model: give file, a .glb; its animation plays), a camera, or a light (spot, point, parallel, ambient; shadows: true casts shadows). x, y place it on the stage plane as the default camera sees it, w is its size; z (% of the stage width, positive is away from the camera), rot_x and rot_y place it in depth. The scene is seen through its front-most camera (with none, the stage square on; a two-node camera aims at its point of interest tx, ty, tz, so keyframing its pos orbits it). With no lights, objects get a soft default light. A puppet or 2D art becomes a flat card in 3D space with update_layer is3d: true (then z, rot_x, rot_y; the scene's lights light it). Next to each other in the layer order, 3D layers are sorted by distance. Keyframe it all with set_keyframes: pos, z, rotX, rotY, rot, scale, and looks like objColor, zoom, tx, intensity.
- **Shapes and lines** (add_art shape / path): a shape (rect, round, ellipse, triangle, star, heart, arrow, bubble), or a line through points on the stage (curved with in / out handles, dashed, with arrow ends) that can draw itself on (draw_on: seconds).
- **Changing what is there** (update_layer): any puppet or art layer's place, size, rotation, opacity, transitions, blend mode, **effects** (shadow, glow, blur, silhouette, toon… get_catalog looks.effects), lock, order in the stack, and art's own look. **Keyframes** (set_keyframes) animate any of those over the scene, e.g. a puppet's pos from { t: 0, x: 0.2, y: 0.6 } to { t: 2, x: 0.8, y: 0.6 }, or a text's reveal 0 → 100 to type it out.
- **Scene extras** (update_scene): stage looks over the whole stage (film, tv, rays), click stops where the scene waits for the presenter; duplicate_scene copies a scene.
- **Music** (add_track): a sound from the library (upload_asset kind "sound") under a run of scenes (from / to, default the whole show; start / end: seconds into the first / last scene); it loops, fades in and out, and dips under dialogue.

## Actions
${catalog.syntax}
Call get_catalog for every name. The common ones:
- gestures: ${catalog.gestures.names.join(', ')}
- poses (held): ${catalog.poses.names.join(', ')}
- expressions: ${catalog.expressions.names.join(', ')}
- stage: [move left], [poof right], [teleport center], [vanish], [appear left], [scale 1.5], [resetScene]; spots: ${catalog.stage.spots.join(', ')}
- timing: [pause] (0.5 s) or [pause 2]

## A good way to work
1. list_library to see the puppets and art; create_show with a cast (or get_show on an existing one).
2. For each scene: add_scene (or use "Scene 1"), add_art for a backdrop, place_puppet to set where each puppet stands, then add_clips with all the scene's lines and actions in one call.
3. validate_show, and fix every problem.
4. Tell the user to open the show in PuppetMaster (the ▾ next to the show's name → Open…) and press ▶ to play it. Voices use ElevenLabs if the server has a key; "Silent rehearsal" plays it without sound.

Keep lines short and natural, give every puppet something to do while others talk (a [headNod], [lookLeft]), and use expressions to show how they feel.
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
};

export const MAKE_PUPPET = (description) => `Make a new puppet for PuppetMaster: ${description || '(ask me what character I want)'}

Work like this:
1. Read the guides "puppet-rig" and "starter-puppet" (get_guide) if you haven't. Pip is a working rig: copy its structure.
2. Design the character front-on, standing, arms hanging at its sides, in flat vector shapes. Pick a unique lower-case id.
   If I gave you a picture of the character, match it: its proportions, colours, clothes and face. Redraw it as flat shapes (don't embed the picture), turn it to face front if it doesn't, and put its arms down at its sides.
3. Write puppet.json and puppet.svg, following the rig exactly: every required id, the nesting, the data- pivots on the joints, all twelve mouth frames (all but mouth-rest hidden), data-unit = viewBox height ÷ 483.
4. check_puppet, and fix every problem. Read the warnings.
5. render_puppet with your svg (view "poses", then "mouths" and "face") and LOOK at the pictures: joints that come apart, hands pointing the wrong way, parts swinging through the head, mouths in the wrong place or a different size. If I gave you a picture, compare the render with it side by side. Fix the drawing and render again until it looks right.
6. install_puppet. Then tell me its id, and that it is in + Add puppet in the Assets panel.`;

export const WRITE_SHOW = (idea) => `Write a puppet show in PuppetMaster: ${idea || '(ask me what the show is about)'}

Read the "shows" guide (get_guide) first, and call list_library to see which puppets and art there are. Then create the show, its scenes, the puppets' places and all their clips, run validate_show and fix every problem. Finish by telling me the show's path and how to open and play it.`;
