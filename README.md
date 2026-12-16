# Edgar – talking SVG puppet

Plain HTML/CSS/JS, no build step.

```bash
node --watch server.mjs   # then open http://localhost:8123 (--watch restarts the server when server.mjs changes)
```

`server.mjs` serves the page and proxies ElevenLabs, so the API key stays on the server. It needs no npm install (Node 18+). Without a key, everything except ElevenLabs still works.

## ElevenLabs voice

1. `cp .env.example .env`
2. Set `ELEVENLABS_API_KEY`, and optionally `ELEVENLABS_VOICE`, the default voice: a voice ID, optionally with a model and voice settings (`<voiceId>[-<model>][-<speed>_<stability>_<similarity>]`).
3. Restart `node server.mjs`, and on the Cast tab pick each puppet's **ElevenLabs voice**. Voices are ElevenLabs only; **Silent rehearsal** acts everything out with no sound, for free.

```js
await edgar.speakElevenLabs('[wave] Hi, I am Edgar!', { voice: 'optionalVoiceId' });
```

- The server calls `/v1/text-to-speech/{voice}/with-timestamps`. Along with the mp3 it returns the start and end time of every character, so the mouth frames follow the real audio rather than an estimate, and [tags] fire on their exact word.
- Defaults: model `eleven_turbo_v2_5`, `mp3_44100_128`, at most 1500 characters per request, a 15 s deadline and one retry on a stall or 5xx. Long text is split at sentence ends, and the next part is fetched while the current one plays.
- Each request is billed against your key's character quota. The server caches the last 100 lines in memory, so replaying the same line costs nothing.
- **Pauses:** `[pause]` (0.5 s) or `[pause 2]` becomes ElevenLabs `<break time="2.0s" />` markup (split into ≤3 s breaks, the API's limit), so the voice actually stops; the mouth closes and later [tags] stay in sync. In Silent rehearsal it's a timed silence. Ellipses (`…`) and dashes (`—`) also give natural, shorter pauses. ElevenLabs warns that many breaks in one request can make a voice unstable, so use a handful per line.
- **Adding voices:** on the Cast tab, open **Find more ElevenLabs voices…** to search ElevenLabs' shared voice library, play samples, and click **Add** to save a voice to the account (uses one of its voice slots), then pick it in a puppet's voice list. You can also paste any voice ID you already have; pasted IDs are kept in this browser. Browsing and adding need a key with the ElevenLabs **Voices** permission (read + write). A key limited to text-to-speech can still speak with a pasted ID.
- If the server or key isn't available, `speakElevenLabs` acts the line out silently instead (lip sync and actions, no sound). Pass `{ fallback: false }` to get the error instead.

## Layout and docking

The builder is five panels: **Script** (the selected layer's script, in and out, and the action palette; a drawing's properties), **Preview** (the stage and the transport buttons), **Timeline** (the scene explorer, ruler and bars), **Inspector** (the tabs) and **Scenes** (the scene cards and audio tracks). Each has a title bar. By default Script is on the left, Preview over Timeline in the middle, and Inspector over Scenes on the right.

- **Re-dock** a panel by dragging its title bar: an orange outline shows where it will land. Drop it on the **edge of the workspace** (the outer 14 px) to dock it left, right, top or bottom across the whole window; on the **edge of another panel** to split that panel; on the **middle of another panel** or its **title bar** to make a tab group (drop between the tabs to put it in order). Esc cancels the drag. **⋯** on a title bar has **Dock left / right / top / bottom** (to the window's edge) and **Hide**.
- **Resize** by dragging the splitter between two panels (panels keep a minimum size); double-click a splitter to reset it (the right-hand column returns to 360 px and the Script panel to 400 px, others to half and half).
- **Collapse** a panel with the arrow in its title bar: it folds into a thin rail at the edge. Click the rail (or its arrow) to open it again.
- The **Scenes** panel is vertical when it is narrow (cards stacked, audio tracks as columns beside them: drag the top and bottom ends of a bar) and horizontal when it is wide, so it works in any dock.
- **Layout ▾** in the top bar shows or hides each panel (a hidden panel comes back where it belongs) and has **Reset layout**. Opening something that lives in a hidden or collapsed panel (the Audio tab from a track, for example) brings that panel back.
- The layout (tree of rows and columns, sizes, collapsed panels, hidden panels) is saved with the other settings (`layout` in `data/settings.json`). If a saved layout is missing or damaged, the default is used. A saved layout that only lacks a panel added since (the Script panel) keeps its arrangement and gets that panel at its default spot, the left edge.
- Docking never moves a panel's contents in the page (each panel is laid over a placeholder), so a playing scene, a video background, a script you are editing and the full-screen **Present** view are not disturbed. Docking is switched off while presenting.

## Compositions, scenes and presenting

The page is a builder for a show, and **▶ Present** plays it full screen, like a slide deck.

- **A composition** is a cast of puppets, scenes in order and audio tracks. Its name is at the top left; **▾** next to it makes a new one, opens another, duplicates, exports or imports one (a JSON file), or deletes it. The first time the page opens, your saved scripts become the scenes of "My first show" (the scripts themselves are left in `data/scripts.json`).
- **Scenes** are the cards in the **Scenes** panel (down the right-hand side by default; along the top or bottom edge if you dock it there, see *Layout and docking*). Click one to edit it (a card shows the scene's run time, like "🖱 click · 10s"); drag to reorder; right-click for play, present from here, new, duplicate and delete. Each scene is a script: what the puppets say, with `[actions]` as coloured chips. Drag chips in from the palette under the editor, click one to add it at the cursor, or type `[` for the full list; click a chip to change it, × to remove it.
- **The scene editor is a timeline** (think After Effects), under the stage. On the left of the timeline is the **scene explorer**: the scene's layers, puppets and art, front to back (the top row is in front). Next to it, each layer has a bar on a time ruler, and the timeline uses the full width of its panel (**Fit** scales a short scene to fill it).
  - **Putting things in the scene.** A puppet is in a scene only if it has a layer there. **+ Puppet** and **+ Art** add one; or drag a puppet (from the Cast tab's colour dot, or the **Puppets** tiles on the Art tab) or a drawing (from the library) onto the explorer, the timeline or the stage, or click a tile. Dropped on the explorer a layer goes where you drop it; dropped on the timeline it comes in at that time; otherwise it goes in front. ✕ on a row (it shows when you hover) takes a layer out of the scene.
  - **Layer order.** Drag a row up or down in the explorer: that is the z-index, so a tree can stand behind one puppet and a sign in front of another.
  - **Run time.** Type it in **Run time**, or drag the red end marker on the ruler. Then the scene ends exactly then (anything still talking is cut off, and a script that finishes early leaves the scene idle). **Auto** is the old behaviour: the scene lasts until its scripts have finished and the effects settled, but never ends before the last time anything comes or goes.
  - **When a layer is in the scene.** Drag the body of a bar to move it, or its left and right edges to change when it comes in (**in**) and goes out (**out**); times snap to 0.1 s and stay within the run (you can also type them in the layer's details). A puppet fades in at its in and out at its out; a script still running at its out is cut off there, and that does not skip the scene. With no in, a layer is in from the start; with no out, to the end of the scene. A lighter stripe in a puppet's bar is how long its script runs (measured the last time the scene played; dashed when it is only an estimate from the words, about 0.38 s a word plus `[pause]`s). If the script runs past the end of its bar, the overhang is red.
  - **Playhead.** Click or drag on the ruler to scrub: the stage shows what is in the scene at that time, and anything outside its in / out as a faint ghost, so it stays selectable. Puppets not in the scene aren't shown. While a scene plays, the playhead follows it.
  - **Selecting a layer.** Click a row or bar (or click a puppet or drawing on the stage). A **puppet** shows its **script** in the **Script** panel (on the left by default; move it where you like): the editor with chips and `[` autocomplete filling the panel, the action palette below it, and the puppet's in and out. If the Script panel is a tab behind another, selecting a layer brings it forward (a collapsed or hidden Script panel is left as it is). It starts when the puppet comes on; **every lane starts at its puppet's in**, so puppets can talk and act at the same time (one can nod or fidget while another speaks). A lane's actions (gestures, face, stage moves) apply to its puppet alone; `[bg …]` and `[resetScene]` act on the whole stage. **Art** shows its in and out, size, turn, flip and so on (see *Scene art*).
  - **Between scenes.** A puppet with no layer in a scene is gone from it (it fades out when the show moves on). A puppet that is already on stage and is in the next scene from its start stays as it is, so a conversation carries on across scenes; otherwise it goes to its home spot and fades in (at its in, if that is later). A puppet whose home is "starts off stage" still starts off stage unless a later in brings it on.
  - Older shows are converted: every puppet gets a (maybe empty) layer in every scene, so they look as they did.
- **One action after another, or together:**
  - Actions written next to each other with no words between, like `[wave] [shrug] [mouthGrimace]`, play one after another: each one, face, stage and scene actions included, waits for the gesture before it to finish. (Actions that take no time, like an expression, don't hold up the next one.) An action placed after some words still starts on its word.
  - To make actions happen at the same time, drag one chip onto the middle of another. They become one group chip, written `[wave + kick]`; you can also type it.
  - Click a group chip to take one action out, or **Split apart** to make them play one after another again.
  - In a group, each arm or leg follows the first action that moves it. Face and stage directions in a group (`[happy + wave]`, `[move left + march]`) happen together too.
  - A lane moves on (to its next `[after …]`, or finishes) only once its actions are done.
- **Taking turns:** `[after Name]` (palette **Cast** tab, or type `[after`) waits until that puppet finishes what it is doing (a puppet that comes on later is waited for too): until it reaches an `[after …]` of its own, or the end of its lane (if it has already finished, there's no wait). For a conversation: Edgar's lane `Hi Bill. [after Bill] How's work?`, Bill's lane `[after Edgar] Hi Edgar.` Scenes made before lanes existed, with `[as Name]`, were converted to lanes that take turns this way.
- The palette adds to the script of the puppet that is selected. While a scene plays, select a puppet to see its script highlight the current word and light up each action as it fires.
- **Advancing (Scene tab):** after a scene finishes (the run time, or on Auto when its scripts are done), the show moves on **automatically**, **after a delay** of N seconds, or **on click** (a click on the stage, →, ↓, Space, Enter or Page Down). Those keys also skip ahead mid-scene; ←, ↑ or Page Up go back a scene (from the end screen, back to the last scene); Esc ends the show.
- **Preview:** **▶ Play scene** plays the selected scene from its start in the preview; **⏵ Play from here** runs the show from it, with triggers and audio. **Silent rehearsal** acts everything out with no voices (free: no ElevenLabs credits), to check the timing. **Present** (F5) starts from the beginning and puts every puppet home first; **From this scene** (Shift+F5) starts at the selected one. If the browser refuses full screen, the stage fills the window instead. While a scene plays, the editor follows along: the word being spoken is highlighted and each action chip lights up as it fires (Play from here also switches the editor to each scene in turn). From code, every puppet emits `cue` events, `{ pos, kind: 'word' | 'tag', seconds }`, with `pos` the character offset in the text it was given.
- **Cast tab:** (drag a card's colour dot into the scene to put that puppet in it) **+ Add puppet** asks which one: **Edgar** (the letter puppet; extra copies get their own colour) or **Bill** (a cut-out man). Each card's **Puppet** menu switches it. Rename puppets (`[after …]` tags follow), and set each one's ElevenLabs voice and model, colour, home spot and size, and whether it starts off stage. ▶ Voice plays a sample. A new puppet is put in the selected scene; removing a puppet from the cast deletes its lanes.
- **Audio tab:** upload sound files (MP3, WAV, OGG, M4A or AAC, up to 100 MB; they're kept in `audio/`), then **+ Track** puts one under the scenes. Its bar in the Scenes panel spans the scenes it plays under (beside the cards when they stack, under them when they run along a row); drag either end to change that. A track starts when its first scene starts, fades out as the scene after its last one begins, and can loop, fade in and out, and dip under dialogue.
- **Art tab:** the library of drawings, and tiles for the puppets, to drag into the selected scene (see *Scene art* below). **Backgrounds tab:** the background library; **Live tab:** try expressions, gestures, poses, eyes and stage moves on one puppet straight away (not saved into a scene).

From the console: `theatre.comp` is the open composition, `theatre.run(0)` plays it in the preview, `theatre.present(0)` presents it.

## Files

| File | What it is |
|---|---|
| `index.html` | The builder page; the rigged SVG is in a `<template>` that each puppet is copied from |
| `puppet.js` | `EdgarPuppet` engine: mouth shapes, lip sync, eyes, expressions, motion. `new EdgarPuppet(svg, { idPrefix })` drives a copy whose ids carry a prefix. `CutoutPuppet` extends it for cut-out drawings; `EdgarPuppet.create(svg, opts)` picks the right one |
| `puppet.css` | Rig parts, the 16:9 stage, backgrounds and stage effects |
| `app.js` | The builder: compositions, cast, scene player and triggers, audio tracks, presenting |
| `dock.js` | The dock: panel layout tree, drag-to-dock, splitters, tab groups, collapse, validation (pure tree functions + the DOM that renders them) |
| `builder.css` | The builder's layout, the dock and the controls |
| `script-editor.js` | The rich script editor (action chips, drag and drop, undo) and the action palette |
| `art/` | Uploaded scene art (SVG drawings, or transparent PNG / WebP / GIF) |
| `puppets/bill.svg` | Bill, a cut-out puppet (from the Chloe2.svg artwork), rigged for `CutoutPuppet` |
| `eli-original.svg` | Untouched original artwork |

## Cut-out puppets (Bill)

Edgar's limbs are bendable lines. A cut-out puppet is rigid pieces that turn about joints, which suits ordinary illustrations: `CutoutPuppet` (in `puppet.js`) does that and reuses everything else, so Bill speaks, lip-syncs, blinks, looks around and takes every gesture, pose, expression and stage direction Edgar does. Bill's arms bend at the elbow and turn at the wrist. His feet tip at the heel, and a leg lifts as if the knee came up. His hands can be open, a fist or pointing (`bird` shows pointing).
- The gestures that need elbows have Bill-specific versions in `CUT_GESTURES` (`puppet.js`): wave, clap, shrug, hands on hips, point, fist shake, finger wag, flip off, tada, cheer, march, kick, tap foot and dance. Each keeps Edgar's timing, face and body movement. Matching held poses are in `CUT_POSES`.
- Any other gesture, including a custom one written in Edgar's numbers, is turned into joint angles automatically: each arm keeps its resting bend and swings as a whole, and a shorter leg lifts the foot.
- A cut-out pose can give angles directly: arms `{ a, b, h }` (upper arm angle outward from the body: 90 hangs down, 180 points straight out, 270 points up; elbow bend, where negative folds the forearm in across the body; hand turn), and legs `{ turn, lift, foot }`. For example: `bill.hold({ armR: { a: 200, b: 80 }, hand: { armR: 'fist' } })`.

`puppets/bill.svg` marks the rig. To add another cut-out puppet, prepare its SVG the same way and add a line to `PUPPET_KINDS` in `app.js`:

- `<svg data-rig="cutout" data-unit="4.6">`: `data-unit` is its drawing units per Edgar unit (Bill is about 4.6× Edgar's size), which scales hops, bobs and face movement.
- `#rig` (`data-pivot`: the point between the feet it leans about) holding everything; `#shadow`, an ellipse on the floor.
- `#head` (`data-pivot`: the neck), with `#eye-l` / `#eye-r` (`data-center`; the iris that moves and scales for blinks), `#eye-l-closed` / `#eye-r-closed`, `#brow-l` / `#brow-r` (`data-center`), and the mouth frames `#mouth-rest`, `#mouth-AH` … `#mouth-grimace` (the same 12 as Edgar's).
- `#arm-l` / `#arm-r` (`data-pivot` shoulder, `data-elbow`, `data-wrist`) holding the upper arm, with `#forearm-l` / `#forearm-r` (turns at the elbow) holding `#hand-l` / `#hand-r` (turns at the wrist).
  - The hands contain `#hand-r-open`, plus optional `#hand-r-fist` and `#hand-r-point`.
  - Bill's sleeves were cut at the elbow with clip paths (`clip-upper-*`, `clip-fore-*`), with a round elbow cap on the upper piece. His left arm hangs behind his body, so its forearm sits in `#arm-l-front`, in front of the torso, which lets his hands meet.
- `#leg-l` / `#leg-r` (`data-pivot` hip, tucked under the jacket) with `#foot-l` / `#foot-r` (the shoe, `data-pivot` heel). `#seats` holds the outlined tops of the trouser legs behind the legs; they show only when a leg swings out.
- `l` and `r` are the viewer's left and right.

Bill's artwork had one mouth; the other 11 frames were drawn to match his style. His right fist is his left hand mirrored, and the pointing hands add a drawn finger. Any of these can be redrawn by keeping their ids.

The trouser stripe that ran from his jacket down his right leg is now split at the waist, so it moves with the leg.

## Rig layers added to the SVG

- `#mouths`: replacement-mouth frames, one visible at a time: `#mouth-rest`, `small`, `AH`, `OH`, `OO`, `EE`, `FV`, `laugh`, `frown`, `pout`, `grimace`, and `grin` (your original mouth art). Each frame is a plain SVG group, so you can redraw any of them in Illustrator by keeping its id. Shared outlines live in `<defs>` (`#AH-shape` etc.); each one is used for the fill, the outline and the clip.
- `#left-eye-rig` / `#right-eye-rig`: open eye (scaled for blinks), pupil (moves for gaze), and a `*-eye-closed` arc.
- `#upper-back` / `#upper-front`: the head and arms, which share a bob/tilt motion.
- `#rig`: everything except `#shadow`; moves the whole body for hops, jumps and sways (the shadow shrinks while he's in the air).
- Limbs: `#left-arm` / `#right-arm` / `#left-leg` / `#right-leg` are rubber-hose lines (shoulder or hip → elbow or knee → wrist or ankle) redrawn every frame. Hands (`#right-hand`, `#left-hand`) and feet follow the wrist or ankle and turn with the forearm or shin. The original leg shapes were replaced by bendable lines; `eli-original.svg` still has them.

## API

```js
const edgar = new EdgarPuppet(document.getElementById('edgar'));

await edgar.speak('Hello!', { voice: '<ElevenLabs voice id>' }); // ElevenLabs + lip sync (same as speakElevenLabs)
edgar.mime('Hello!');                       // mouth only, no audio
edgar.playVisemes([{ viseme: 'MBP', duration: 90 }, { viseme: 'AI', duration: 160 }]);
edgar.playMouthCues(rhubarb.mouthCues, audioEl); // exact sync from Rhubarb Lip Sync JSON
edgar.speakAudio('voice.mp3');              // shapes estimated from any audio
edgar.listen();                             // live from microphone
edgar.stop();

edgar.setMouth('OH');  edgar.setMouth(null);  // hold / release a mouth frame
edgar.playMouthTrack('0R 190C 270A 688R', audioEl); // ms + sound code track
edgar.setExpression('happy');               // neutral happy grin proud surprised curious angry sad worried sleepy
edgar.blink();  edgar.wink('left');
edgar.setEyes('closed' | 'half' | 'open' | 'auto' | 0..1.2, 'left' | 'right' | 'both');
edgar.lookAt(x, y);  edgar.lookAt(null);  edgar.followPointer(true);
edgar.autoBlink = false;  edgar.idle = false;
edgar.on('mouth', m => …);  edgar.on('word', w => …);  edgar.on('start' | 'end', …);
// Body rig — limbs are armL, armR, legL, legR (viewer's left/right)
await edgar.gesture('wave');  // wave waveLeft raiseHands cheer shrug point pointLeft tada hips clap
                              // kick kickLeft tapFoot march jump dance (hello = wave)
                              // fistShake fistShakeLeft fistShakeBoth (clenched fist, angry brows, gritted mouth)
                              // point pointLeft pointUp (index-finger hand with a little jab)
                              // fingerWag fingerWagLeft ("no, no, no": finger up, wagging, stern face)
                              // headShake headNod (face slides as if the head turns) · flipOff flipOffLeft (middle finger)
edgar.hold('handsUp');        // handsUp hips tada shrug pointR pointL pointUp stance — or a pose object; null releases
edgar.setLimb('armR', { e: [350, 150], w: [380, 80], rot: 10 });  // e = elbow/knee, w = wrist/ankle, rot = hand/foot turn
edgar.getPose();              // current pose JSON (paste into edgar.hold({...}))
edgar.resetRig();
edgar.showHandles(true);      // drag joints with the mouse
edgar.gesture({ dur: 1000, pose: (t, dur) => ({ armL: { e: [26, 150], w: [44, 62] }, root: { y: -10 } }) }); // custom
await edgar.speak('[wave] Hi, I am Edgar! [jump] Woo! [sad] Oh well.');  // [tags] fire on that word
await edgar.speak('Wait for it… [pause 1.5] [jump] Ta da!');
await edgar.speak('[closed] Mmm… [pause 1] [open] [lookLeft] What was that?'); // eyes: [open] [half] [closed] [blink] [wink]; gaze: [lookLeft|Right|Up|Down] [lookCenter]
await edgar.speak('[mouthOH 1] Ooh! [mouthLaugh] That is hilarious [mouthAuto] anyway…'); // hold a mouth frame over lip sync; [mouthXX N] = N seconds  // [pause] = 0.5 s, [pause 2] = 2 s (max 10)
```

Like a puppet with swappable mouths, frames **snap** instead of morphing, and each frame stays up at least 45 ms so the mouth never flickers. Speech sounds map to frames as follows:
M/B/P → rest · A/L → AH · E/I/S/Z → EE · O/R → OH · OO/W → OO · F/V → FV · TH/SH/CH/T/D/N/K → small.
In pauses, a `frown`, `pout` or `grimace` expression keeps its mouth.

## How lip sync stays in time

1. **Browser TTS (`speak`)**: text becomes mouth shapes through English spelling rules. Each `boundary` event from the voice restarts the timing for that word, and the gaps between events tune the speed to the voice. Voices that send no boundary events fall back to an estimated timeline. The mouth moves about 45 ms before the sound, as real lips do.
2. **Most realistic: pre-computed cues.** Generate audio with any TTS (ElevenLabs, Azure, OpenAI…), run [Rhubarb Lip Sync](https://github.com/DanielSWolf/rhubarb-lip-sync) on it (`rhubarb -f json voice.wav`), then call `playMouthCues(json.mouthCues, audio)`. Azure TTS viseme events can be fed to `playVisemes` the same way.
3. **Audio analysis (`speakAudio` / `listen`)**: loudness sets how open the mouth is; the balance of low, mid and high frequencies picks round, open or wide/teeth shapes.

## Audio cache (free replays)

Every line ElevenLabs synthesizes is saved in `.tts-cache/`, keyed by voice, model, voice settings and the exact text (after [tags] are removed and [pause] becomes break tags). Playing the same line again, from a script or typed, is served from disk: no credits, and it survives server restarts. Changing a word, the voice or the model makes it a new line. The bar under the preview shows whether the last line came from the cache, plus the cache size, with a **Clear audio cache** link. API: `GET /api/tts/cache` for stats, `DELETE /api/tts/cache` to clear. The folder is gitignored and never served.

## Hand shapes

Each hand has four drawings: `open`, `fist`, `point` (index finger out) and `bird` (middle finger). A pose or gesture frame picks one with `hand: { armR: 'point' }` (`armR` is the hand on the viewer's right). The fist shake and point gestures use these, and so can your own poses: `edgar.hold({ armR: { e: [354, 196], w: [414, 182] }, hand: { armR: 'point' } })`. The SVG's viewBox has side margins so a reaching arm isn't cut off in a narrow window.

## Backgrounds

The **Backgrounds** tab uploads images (PNG, JPEG, WebP or GIF, up to 20 MB) or videos (MP4, WebM or MOV, up to 300 MB) into `backgrounds/` through the server, which checks the file really is what it claims. Videos play muted and looped behind the puppets (a faded-out video is stopped), and their tiles play on hover. Click a tile to set it; ✕ deletes it. Each background's name comes from its file name ("My Beach.jpg" → `my-beach`), and that's what scripts use:

```
[bg my-beach] What a day for the beach! [pause 1] [bg none] Back to normal.
```

`[bg name]` (or `[background name]`) crossfades to that image at that word; `[bg none]` returns to the plain stage; an unknown name is skipped. The `[` autocomplete lists your backgrounds. From the console: `theatre.setBackground('my-beach')`. The folder is gitignored.

## Scene art

Vector drawings placed on the stage. Each scene has its own.

**Uploading**
- **Upload art…** on the **Art** tab adds SVG drawings to the art library in `art/`, up to 10 MB each. PNG, WebP or GIF images with a transparent background work too.
- SVGs that contain scripts, event handlers, `javascript:` links, embedded web content or links to files on the internet are refused.
- Art files are served with a policy that blocks scripts, so nothing in a drawing can run even if it's opened directly.

**Placing art in a scene**
- Click a drawing in the library to put it in the middle of the selected scene, or drag it onto the stage to drop it where you want it (or onto the scene explorer or the timeline, see above).
- On the stage, drag a piece to move it. Its corner handle resizes it about its centre. Its round handle turns it, snapping to upright, sideways and diagonals; hold Shift to turn freely.
- With a piece selected, the arrow keys nudge it (hold Shift for bigger steps), Delete removes it and Esc deselects it.
- Select the piece (on the stage or in the scene explorer) and its details appear in the **Script** panel: **In** and **Out**, **Size**, **Turn**, **Flip**, **Centre** and **To front** / **To back**. Drag its bar to change when it is in the scene.

**Front and back**
- The **scene explorer** lists the scene's layers from front to back, puppets included; drag a row to move a layer, or **To front** / **To back** in a piece's details.
- That way, a tree can stand behind one puppet and a sign in front of another.
- New art goes in front.

**Showing and hiding art during a scene**
- `[show name]` fades a piece in and `[hide name]` fades it out, at that point in a puppet's lines. The name is the drawing's name in the library (the **Scene** tab of the action palette lists them).
- Tick **Starts hidden** for a piece that should be off stage when the scene starts, until a `[show …]` brings it in. In the editor it shows as a pale ghost so you can still place it.
- A piece with an **in** later than the start is hidden until then and fades in; at its **out** it fades out. A `[show]` or `[hide]` later in the scene overrides that.
- If a scene has more than one copy of a drawing, both show or hide together.
- When play stops, the stage goes back to the editor's view of the scene.

**Across scenes**
- **Copy to all scenes** puts the selected piece into every other scene, at the same place and layer (its in and out aren't copied). After that, each copy can be changed on its own.
- When a show moves to the next scene, art that isn't in it fades out and new art fades in. A piece in both scenes (copied, or in a duplicated scene) stays put, or glides to its new place if it moved.
- Duplicating a scene copies its art.

**Saved data**
- Each scene saves `art: [{ id, file, x, y, w, rot, flip, hidden?, in?, out? }]`, where `x` and `y` are the piece's centre and `w` its width, all as fractions of the stage, so art keeps its place at any screen size.
- It also saves `layers`, its stacking order from back to front (`p:<cast id>` for a puppet that has a lane in the scene, `a:<art id>` for a piece).
- The timeline: `duration` (the run time in seconds; absent means Auto), `lanes: [{ id, who, text, in?, out?, len?, lenH? }]` (one per puppet in the scene; `in` and `out` are seconds from the start, `len` is how long its script ran last time and `lenH` a hash of the text it was measured for), and `tl: 1`, which marks a scene that has been converted from the old format.
- Deleting a drawing from the library takes it out of every scene that uses it, after asking first.

## Saved configuration (server side)

Compositions, settings and pasted voice IDs are saved by the server in `data/compositions.json`, `data/settings.json` and `data/customVoices.json` (plus the older `data/scripts.json`), so every browser sees the same thing (`GET /api/store`, `PUT`/`PATCH`/`DELETE /api/store/<key>`). Settings are sent one key at a time (`PATCH`, merged on the server), so two open pages don't overwrite each other's. The browser keeps a mirror copy only as a fallback when the server is unreachable. `data/` is gitignored and not served as static files. Sound files: `GET /api/audio`, `POST /api/audio?name=…`, `DELETE /api/audio/<file>`.

## Stage directions (position, size, transitions)

Each puppet can move around the stage. The nine spots are `topLeft topCenter topRight left center right bottomLeft bottomCenter bottomRight` (also `top`, `bottom`, `middle`/`home`). Each places the puppet's figure (shadow included) just inside that edge of the stage, at its current size.

| Tag | What happens |
|---|---|
| `[move spot]` | walks there (a glide with marching legs; the time grows with the distance) |
| `[poof spot]` | a puff of smoke rises, he vanishes, then reappears at the spot in another puff |
| `[fade spot]` | fades out and back in at the spot |
| `[teleport spot]` | transporter beam: a column of light and sparkles forms, he flickers and dissolves, then materializes the same way at the spot |
| *(sound)* | the beam plays a synthesized transporter sound (a pulsing, rising shimmer with sparkles); turn it off with **Transporter sound** on the Live tab |
| `[beamOut]` / `[beamIn spot]` | beam out and stay gone / beam back in (at the spot, or where he was) |
| `[jumpTo spot]` | jumps there instantly |
| `[vanish]` / `[appear spot]` | disappears in smoke and stays gone / reappears in smoke (at the spot, or where he was) |
| `[scale N]` | resizes smoothly (1 = normal, 0.2–3) |
| `[grow]` / `[shrink]` | ×1.25 / ÷1.25 (or `[grow 2]`) |
| `[resetScene]` | every puppet back to its home spot and size, neutral face, eyes open, no pose, no background (**⟲ Reset stage** does the same, instantly) |

A `[scale]` that fires once a poof, fade or beam has started (or after `[vanish]`/`[beamOut]`) takes effect when he reappears, so `[teleport topRight] [scale 0.5]` beams him out at his old size and back in smaller. An exit always starts from where he is on screen at that moment, even mid-walk.

**Tags before a pause fire before the silence.** `[teleport right] [pause 2] Hi` starts the beam the moment the previous word ends, then the 2 seconds of silence play while it runs.

**Optional: speech waits for effects** (off by default). When a teleport/beam, poof, fade, `[vanish]`/`[beamOut]` or `[appear]`/`[beamIn]` fires mid-line, the speech pauses until he's back on stage (or fully gone) and then carries on; a `[pause N]` right after the effect adds N seconds once he's back. With ElevenLabs the audio itself pauses (mouth at rest); Silent rehearsal doesn't wait. Walking never holds the speech. Turn it on with **Wait for effects before talking** on the Live tab. From code: `puppet.holdSpeechUntil(promise)`. The Live tab has the same spots as a 3×3 grid, a transition choice, a size slider and Vanish / Appear. Positions re-fit when the stage resizes. From the console: `[...theatre.actors.values()][0].moveTo('topLeft', 'poof')`.

## Hot reload

While the server runs, open pages follow your edits: saving a `.css` file restyles the page in place (no reload, Edgar keeps going), and saving `index.html` or a `.js` file reloads the page; settings are saved first, and if a light box is open or a show is being presented, the reload waits until it's closed. Run the server with `node --watch server.mjs` and edits to `server.mjs` restart it, and pages reload when they reconnect. `LIVE_RELOAD=0` turns it off.
