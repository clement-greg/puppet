# Edgar – talking SVG puppet

Plain HTML/CSS/JS, no build step.

```bash
node --watch server.mjs   # then open http://localhost:8123 (--watch restarts the server when server.mjs changes)
```

`server.mjs` serves the page and proxies ElevenLabs, so the API key stays on the server. It needs no npm install (Node 18+). Without a key, everything except ElevenLabs still works.

## ElevenLabs voice

1. `cp .env.example .env`
2. Set `ELEVENLABS_API_KEY`, and optionally `ELEVENLABS_VOICE`, the default voice: a voice ID, optionally with a model and voice settings (`<voiceId>[-<model>][-<speed>_<stability>_<similarity>]`).
3. Restart `node server.mjs`, and in the **Assets** panel click ✎ on a puppet and pick its **ElevenLabs voice**. Voices are ElevenLabs only; **Silent rehearsal** acts everything out with no sound, for free.

```js
await edgar.speakElevenLabs('[wave] Hi, I am Edgar!', { voice: 'optionalVoiceId' });
```

- The server calls `/v1/text-to-speech/{voice}/with-timestamps`. Along with the mp3 it returns the start and end time of every character, so the mouth frames follow the real audio rather than an estimate, and [tags] fire on their exact word.
- Defaults: model `eleven_turbo_v2_5`, `mp3_44100_128`, at most 1500 characters per request, a 15 s deadline and one retry on a stall or 5xx. Long text is split at sentence ends, and the next part is fetched while the current one plays.
- Each request is billed against your key's character quota. The server caches the last 100 lines in memory, so replaying the same line costs nothing.
- **Pauses:** `[pause]` (0.5 s) or `[pause 2]` becomes ElevenLabs `<break time="2.0s" />` markup (split into ≤3 s breaks, the API's limit), so the voice actually stops; the mouth closes and later [tags] stay in sync. In Silent rehearsal it's a timed silence. Ellipses (`…`) and dashes (`—`) also give natural, shorter pauses. ElevenLabs warns that many breaks in one request can make a voice unstable, so use a handful per line.
- **Adding voices:** in a puppet's edit box (✎ on its row in the **Assets** panel), open **Find more ElevenLabs voices…** to search ElevenLabs' shared voice library, play samples, and click **Add** to save a voice to the account (uses one of its voice slots), then pick it in a puppet's voice list. You can also paste any voice ID you already have; pasted IDs are kept in this browser. Browsing and adding need a key with the ElevenLabs **Voices** permission (read + write). A key limited to text-to-speech can still speak with a pasted ID.
- If the server or key isn't available, `speakElevenLabs` acts the line out silently instead (lip sync and actions, no sound). Pass `{ fallback: false }` to get the error instead.

## Layout and docking

The builder is six panels: **Assets** (the puppets, sounds and art, to drag into the scene), **Script** (the selected layer's script, in and out, and the action palette; a piece of art's properties), **Preview** (the stage and the transport buttons), **Timeline** (the scene explorer, ruler and bars), **Inspector** (the Live controls) and **Scenes** (the scene cards, the audio tracks, and the settings of the selected scene or track). Each has a title bar. By default Script is on the left, Preview over Timeline in the middle, and on the right the Assets and Inspector tabs over Scenes.

- **Re-dock** a panel by dragging its title bar: an orange outline shows where it will land, with a label saying what will happen. Over another panel's **body** it is cut like a cross: drop on its **top or bottom half** to **stack** the two (one above the other, each with its own title bar, collapse arrow and a splitter between them: "Dock above / below …"), on its **left or right side** to put them side by side, or in its **middle** (or on its **title bar**, between the tabs) to make a tab group ("Add as a tab with …"). A folded title bar takes the panel above (top half) or below it (bottom half). Drop on the **edge of the workspace** (the outer 14 px) to dock it left, right, top or bottom across the whole window. Esc cancels the drag. **⋯** on a title bar has **Dock left / right / top / bottom** (to the window's edge) and **Hide**.
- **Resize** by dragging the splitter between two panels (panels keep a minimum size); double-click a splitter to reset it (the right-hand column returns to 360 px and the Script panel to 400 px, others to half and half).
- **Collapse** a panel with the arrow in its title bar: it folds into a thin rail at the edge (or, in a stack, to just its title bar, and the panels it was stacked with take its height). Click the rail (or its arrow) to open it again. The last open panel of a stack doesn't fold. Stacks keep a minimum height when you drag their splitters.
- The **Scenes** panel is vertical when it is narrow (cards stacked, audio tracks as columns beside them: drag the top and bottom ends of a bar) and horizontal when it is wide, so it works in any dock.
- **Layout ▾** in the top bar shows or hides each panel (a hidden panel comes back where it belongs) and has **Reset layout**. Opening something that lives in a hidden or collapsed panel (the Scenes panel when you click the "then on click" badge in the timeline's header, for example) brings that panel back.
- The layout (tree of rows and columns, sizes, collapsed panels, hidden panels) is saved with the other settings (`layout` in `data/settings.json`). If a saved layout is missing or damaged, the default is used. A saved layout that only lacks a panel added since (Script, Assets) keeps its arrangement and gets that panel at its default spot: Script at the left edge, Assets as a tab beside the Inspector.
- Docking never moves a panel's contents in the page (each panel is laid over a placeholder), so a playing scene, a video background, a script you are editing and the full-screen **Present** view are not disturbed. Docking is switched off while presenting.

## Compositions, scenes and presenting

The page is a builder for a show, and **▶ Present** plays it full screen, like a slide deck.

- **A composition** is a cast of puppets, scenes in order and audio tracks. Its name is at the top left; **▾** next to it makes a new one, opens another, duplicates, exports or imports one (a JSON file), or deletes it. The first time the page opens, your saved scripts become the scenes of "My first show" (the scripts themselves are left in `data/scripts.json`).
- **Scenes** are the cards in the **Scenes** panel (down the right-hand side by default; along the top or bottom edge if you dock it there, see *Layout and docking*). Click one to edit it (a card shows the scene's run time, like "🖱 click · 10s"); drag to reorder; right-click for play, present from here, new, duplicate and delete. Each scene is a script: what the puppets say, with `[actions]` as coloured chips. Drag chips in from the palette under the editor, click one to add it at the cursor, or type `[` for the full list; click a chip to change it, × to remove it.
- **The scene editor is a timeline** (think After Effects), under the stage. On the left of the timeline is the **scene explorer**: the scene's layers, puppets and art, front to back (the top row is in front). Next to it, each layer has a bar on a time ruler, and the timeline uses the full width of its panel (**Fit** scales a short scene to fill it).
  - **Putting things in the scene.** A puppet is in a scene only if it has a layer there. Drag a puppet or a piece of art from the **Assets** panel onto the explorer, the timeline or the stage (or click its row there); an empty timeline says "Drag puppets and art here from Assets". Dropped on the explorer a layer goes where you drop it; dropped on the time area it comes in at that time (on the stage, at the playhead); otherwise it goes in front. A **sound** can be dropped on the timeline too: it becomes a track from this scene (see *Assets* below). A background is just art: put it at the back (see *Backgrounds are art* below). ✕ on a row (it shows when you hover) takes a layer out of the scene.
  - **Layer order.** Drag a row up or down in the explorer: that is the z-index, so a tree can stand behind one puppet and a sign in front of another.
  - **Run time.** Type it in **Run time**, or drag the red end marker on the ruler. Then the scene ends exactly then (anything still talking is cut off, and a script that finishes early leaves the scene idle). **Auto** is the old behaviour: the scene lasts until its scripts have finished and the effects settled, but never ends before the last time anything comes or goes.
  - **When a layer is in the scene.** Drag the body of a bar to move it, or its left and right edges to change when it comes in (**in**) and goes out (**out**); times snap to 0.1 s and stay within the run (you can also type them in the layer's details). A puppet fades in at its in and out at its out; a script still running at its out is cut off there, and that does not skip the scene. With no in, a layer is in from the start; with no out, to the end of the scene. A lighter stripe in a puppet's bar is how long its script runs (measured the last time the scene played; dashed when it is only an estimate from the words, about 0.38 s a word plus `[pause]`s). If the script runs past the end of its bar, the overhang is red.
  - **Playhead.** Click or drag on the ruler to scrub: the stage shows what is in the scene at that time, and anything outside its in / out as a faint ghost, so it stays selectable. Puppets not in the scene aren't shown. While a scene plays, the playhead follows it.
  - **Selecting a layer.** Click a row or bar (or click a puppet or drawing on the stage). A **puppet** shows its **script** in the **Script** panel (on the left by default; move it where you like): its in and out, its **Properties** (see *Properties and keyframes*), the editor with chips and `[` autocomplete filling the panel, and the action palette below it. If the Script panel is a tab behind another, selecting a layer brings it forward (a collapsed or hidden Script panel is left as it is). It starts when the puppet comes on; **every lane starts at its puppet's in**, so puppets can talk and act at the same time (one can nod or fidget while another speaks). A lane's actions (gestures, face, stage moves) apply to its puppet alone; `[resetScene]` acts on the whole stage. **Art** shows its in and out, properties, flip and so on (see *Scene art*).
  - **Properties and keyframes.** The ▸ arrow on a layer's row unfolds its **Position, Scale, Rotation and Opacity** under it, each with a stopwatch, its value at the playhead and its keyframes (◆) on the time grid: see *Properties and keyframes* below.
  - **Locking.** The 🔓 on a layer's row (or **L** with the layer selected) locks it. A locked layer can still be selected, scrubbed and **played** (it animates normally in a run and in Present), but nothing in the editor changes it: its bar (move, in, out), its keyframes and property fields, its stage handles (an outline only), its script (read-only, with a note), its order in the explorer, ✕ remove, and the Script panel's buttons are all switched off. **🔒 ▾** in the timeline's header locks or unlocks every layer of the scene. The lock is saved with the scene (`locked: true` on the lane or the piece of art) and is carried by Duplicate and Copy to all scenes. Things that are not edits of the layer still work: renaming a puppet updates `[after …]` in every script (locked ones too) so the show keeps working, and deleting a scene removes its layers; deleting a drawing from the library, or a puppet from the cast, is refused while a locked layer uses it.
  - **Size and place on the stage.** Everything visible in a scene has handles in the preview: click a puppet (its drawn body, not the empty space around it) or a piece of art on the stage and it is selected (the explorer row and the Script panel follow, and the other way round) with a dashed outline. Drag it to move it; the square handle at the bottom right resizes it (a piece of art, about its middle; a puppet, about the middle of its figure, which stays where it is); the round handle above it turns it (about its middle; hold Shift to turn freely). The handles show the properties at the playhead, and if a property is animated, using them sets a keyframe there. The handles are kept inside the stage, so a piece that fills the stage or spills over its edge can still be grabbed. Arrow keys nudge the selection (Shift for bigger steps), Esc deselects, Delete takes it out of the scene (a puppet with a script asks first). The handles are hidden while a scene plays or is presented, and follow the stage when you resize or re-dock the panels. Audio has nothing to see, so nothing to handle.
    A puppet's size and place belong to the **scene**, not the cast: they are saved on its lane as `scale` and a free place `x`, `y` (where the middle of the figure is, as fractions of the stage) or `spot` (one of the nine spots). With none of them, the puppet starts the scene at its cast **home**, so existing shows are unchanged. The **Script** panel's **Properties** have **Scale** and **Position** (X / Y) for the same things, with **Place** (Home, a spot, or Custom) and **Reset to home** under them when the scene overrides any. When the scene starts the puppet enters at that place and size (a puppet already on stage from the scene before walks there); `[move spot]`, `[scale n]` and the rest then work from it, and `[resetScene]` and **⟲ Reset stage** send it back to the lane's place (or home). In the editor, selecting a scene shows its puppets at their lane places.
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
- **Advancing (the Scenes panel):** the **selected scene's settings** are pinned under the scene cards (beside them when the panel is docked along the top or bottom; fold the block with its arrow, the state is saved). **Advance to the next scene** has the choices below, and **Duplicate scene** and **Delete scene…** sit under it. Clicking a card's trigger line ("🖱 click · 5s") or the "then on click" badge in the timeline's header jumps there: it brings the Scenes panel forward, unfolds the block and puts the cursor in it. After a scene finishes (the run time, or on Auto when its scripts are done), the show moves on **automatically**, **after a delay** of N seconds, or **on click** (a click on the stage, →, ↓, Space, Enter or Page Down). Those keys also skip ahead mid-scene; ←, ↑ or Page Up go back a scene (from the end screen, back to the last scene); Esc ends the show.
- **Preview:** **▶ Play scene** plays the selected scene from its start in the preview; **⏵ Play from here** runs the show from it, with triggers and audio. **Silent rehearsal** acts everything out with no voices (free: no ElevenLabs credits), to check the timing. **Present** (F5) starts from the beginning and puts every puppet home first; **From this scene** (Shift+F5) starts at the selected one. If the browser refuses full screen, the stage fills the window instead. While a scene plays, the editor follows along: the word being spoken is highlighted and each action chip lights up as it fires (Play from here also switches the editor to each scene in turn). From code, every puppet emits `cue` events, `{ pos, kind: 'word' | 'tag', seconds }`, with `pos` the character offset in the text it was given.
- **Assets panel:** one list of everything you can put in a scene, with a **Filter** box on top and a heading for each kind (click a heading to fold it). Every row drags, and clicking a row adds it to the selected scene.
  - **Puppets:** **+ Add puppet** asks which one: **Edgar** (the letter puppet; extra copies get their own colour) or **Bill** (a cut-out man). A new puppet is put in the selected scene. **✎** on a puppet's row opens its **edit box**: rename it (`[after …]` tags follow; two puppets can't share a name), colour, which puppet it is, its ElevenLabs voice and model, ▶ Voice (plays a sample), home spot and size, whether it starts off stage, and ✕ to remove it from the cast (this deletes its lanes; the last puppet can't be removed). The edit box also holds **Find more ElevenLabs voices…** and the ElevenLabs status line. Changes apply as you make them; **Done** or Esc closes it.
  - **Audio:** **Upload sound…** adds sound files (MP3, WAV, OGG, M4A or AAC, up to 100 MB; they're kept in `audio/`); ▶ plays a sample, ✕ deletes. **+ Track** puts one under the scenes, starting at the selected scene, and so does dropping a sound on the timeline (a note says "added as a track from scene N"). A track plays under whole scenes, not at a time inside one scene, so dropping it at a spot on the time ruler doesn't set a time. Its bar in the Scenes panel spans the scenes it plays under (beside the cards when they stack, under them when they run along a row); drag either end to change that. A track starts when its first scene starts, fades out as the scene after its last one begins, and can loop, fade in and out, and dip under dialogue: click its bar and its settings (name, sound, from and until scene, volume, fade in and out, loop, dip under dialogue, remove track) open in the same pinned block of the **Scenes** panel in place of the scene's; ✕ **Track** there, or clicking a scene card, goes back to the scene's.
  - **Art:** **Upload art…** and the library of drawings, photos and videos (see *Scene art* below). **▣** on a row puts it in the scene as a backdrop that fills the stage.
  - **Files from your computer:** drag sound, picture or video files from the Finder onto the **Assets** panel (the whole panel is the target, and it lights up). Sounds (MP3, WAV, OGG, M4A, AAC) go to the sound library, pictures (SVG, PNG, JPEG, WebP, GIF) and videos (MP4, WebM, MOV) to the art library, through the same server checks as the upload buttons; any other file is refused with a message that lists it and says why. Dropped on the **stage** or the **timeline** instead, they are also put in the scene there (art at the drop point or time; a sound becomes a track). A file dropped anywhere else on the page does nothing.
- **Inspector:** the **Live** controls: try expressions, gestures, poses, eyes and stage moves on one puppet straight away (not saved into a scene).

## Properties and keyframes

Every layer in a scene (a puppet or a piece of art, video included) has four properties, like the transform of a layer in After Effects:

| Property | Unit | Static value (what it always was) |
|---|---|---|
| **Position** | X, Y: percent of the stage, the middle of the layer (0,0 top left) | art `x`, `y`; puppet lane `x`, `y` (or its `spot`, or the cast's home) |
| **Scale** | percent: a puppet's size (100 = normal), art's width as a percent of the stage's | art `w`; puppet lane `scale` |
| **Rotation** | degrees, clockwise, about the middle of the layer (a puppet turns about the middle of its figure) | art `rot`; puppet lane `rot` (new) |
| **Opacity** | 0 to 100 percent | `opacity`, absent = 100 (new, art and puppets) |

A layer with no keyframes behaves exactly as before: every show saved before this is drawn and played the same.

- **Where.** In the **timeline**, ▸ on a layer's row unfolds its four property rows (collapsed by default; a layer that has keyframes shows a small ◆ by its name). In the **Script** panel, **Properties** (fold it with its arrow) has the same four rows with numeric fields and a **↺ reset** each. Both show the value at the playhead (or at the scene's clock while it plays) and stay in step.
- **Stopwatch (⏱).** Off, a property is one value all through the scene, and editing it changes that value, as before. Click the stopwatch and the property is **animated**: a keyframe is made at the playhead with the value it has now. From then on, changing the value at a playhead time (typing in a field, or dragging, resizing or turning the layer on the stage, or arrow keys) **sets a keyframe at that time** (a new one, or the one already there). Click the stopwatch again to stop animating: you are asked, then all its keyframes are removed and the value at the playhead is kept as the static value. Taking out the last keyframe does the same.
- **Keyframes.** Each is a diamond on the property's row, at its time. Between two keys the span is drawn as a bar (dashed for Hold). Click selects, **drag** moves it in time (snaps to 0.1 s, stays inside the scene and between the keys that don't move), **Shift-click** adds to the selection (drag moves them all), **Delete** removes the selected ones, and **double-click** or **right-click** opens the easing menu and *Delete keyframe*. **◆** in a row adds a keyframe at the playhead with the value there (on a keyframe, it takes it out); **◀ ▶** jump the playhead to the previous or next keyframe. Keyframes after the end of the scene are dimmed: changing the run time never moves them, they just don't play.
- **Easing.** The easing belongs to the key the change *starts* at: **Linear**, **Ease in** (u²), **Ease out**, **Ease in-out** (the default; quadratic both ends) or **Hold** (stays at that key's value, then jumps at the next). Before the first key a property holds the first value, after the last it holds the last, and in between it moves from one key to the next with the easing of the first. Position moves X and Y together; rotation is plain degrees (360 is a full turn; it never takes the short way round).
- **Stage.** The preview and its handles show the layer as the properties are at the playhead, so scrubbing the timeline animates the stage. Dragging a handle with a property animated writes a keyframe at the playhead. While a scene plays (or is presented), the animated properties follow the scene's clock, every frame.
- **Between scenes.** A piece of art that is in two scenes still glides from its old place to where the next scene has it at its start (the value at 0 s).
- **Opacity** is separate from what hides and shows things, and multiplies with it: `[show]` / `[hide]`, the fades at a layer's in and out, a poof, fade or beam effect and "starts hidden" keep working, and the layer is drawn at both (a 50% layer fading in goes up to 50%). Art does it with a CSS opacity filter; a puppet has a layer of its own between the figure and its stage wrapper for opacity and rotation.
- **Script actions and keyframes.** For a puppet, a property that has keyframes belongs to them while the scene runs, and wins over the stage directions: with Position keyframes, `[move]`, `[jumpTo]` and the place a `[poof]` / `[fade]` / `[teleport]` / `[appear]` ends at don't move the puppet (the effect itself, the smoke, the fade, the beam, still plays, in place, and a `[move]` doesn't march); with Scale keyframes, `[scale]`, `[grow]` and `[shrink]` don't change its size. A property with no keyframes is ruled by the script as before (and a puppet that has Position keyframes only still gets its size from `[scale]`). `[resetScene]` and Reset stage still put the puppets home between runs.
- **Saved data.** `anim` on the lane or the piece of art: `{ pos: [{ t, x, y, ease }], scale: [{ t, v, ease }], rot: [...], opacity: [...] }`, each list sorted by `t` (seconds from the scene's start), `x` and `y` fractions of the stage, `v` in the same units as the static value (a fraction for scale, degrees, 0 to 100), `ease` one of `linear`, `in`, `out`, `inout`, `hold`. A property with no list is not animated. On load (and on import) the keys are checked: junk, NaN and out-of-range values are dropped or clamped, the keys are sorted and two at one time become one. Duplicating a scene or copying art to all scenes copies the keyframes; deleting a layer deletes its keyframes. Export and import are the same JSON.
- **From code.** In the console, `theatre.valueAt(layer, 'pos' | 'scale' | 'rot' | 'opacity', seconds)` is the one function everything asks (`layer` is `theatre.layerOf(theatre.scene, 'a:<art id>' | 'p:<cast id>')`).

## Backgrounds are art

There is no separate kind of background. A background is a piece of art at the back of the scene that fills the stage:

- Upload a JPEG, PNG, WebP, GIF or SVG, or an MP4, WebM or MOV video, with **Upload art…** (or drop the file on the Assets panel). Add it to the scene, then use **Fill stage** in its properties (it covers the 16:9 stage, centred and upright, cropped if its shape is different) and **To back**. The **▣** button on its row in the Assets list does both at once. A JPEG or video that is about 16:9 and is clicked or dropped on empty timeline space is made a backdrop automatically.
- A **video** plays muted and looped while it is shown, and stops when it is hidden or has faded out. Hover its thumbnail in the library to see it play. It has the same move, resize and turn handles as any art.
- Change a background during a scene with `[hide old] [show new]` (they fade over each other); that is what the old `[bg name]` became.
- Limits: images 20 MB, videos 300 MB, SVGs 10 MB. The server checks a file really is what it claims, and refuses SVGs that could run anything.

**From the old backgrounds.** Backgrounds used to have their own list (`backgrounds/`), a scene background and `[bg name]` actions. On start the server **moves** every file from `backgrounds/` into `art/` (copying first, checking the copy, then removing the original; a name already taken gets `-2`; the old name → new file is kept in `art/.bg-moved.json`). Then, once for each composition (`bgMigrated: true` marks it done; **importing** an old composition does it too), the page converts the scenes so the show plays the same:

- The background in force when a scene starts is its own old `background`, else the one the scene before left up (backgrounds used to stay up from scene to scene), else none. It becomes a full-stage piece of art in that scene, shown from the start. The same background is the same art id in every scene, so it just stays put across scenes.
- A `[bg name]` that is the first thing in a lane that starts at 0 changes that starting background (and is taken out of the text). Any other `[bg name]` becomes `[hide old] [show new]`, and the new art is in the scene, set to **Starts hidden**. `[bg none]` becomes `[hide old]`. A `[bg …]` that changes nothing is taken out. A name with no file is left as it is.
- The background art is put at the very back of each scene it is in.
- A run that starts part-way through the show now starts with that scene's background; it used to show none.
- `[bg …]` and `[background …]` in text that is still around (the Live tab, an old script) are ignored with a console warning. The scene's `background` field and `theatre.setBackground` are gone.

## Scene art

Drawings, photos and videos placed on the stage. Each scene has its own.

**Uploading**
- **Upload art…** in the **Art** list of the **Assets** panel (or dropping files on the panel) adds SVG drawings (up to 10 MB), PNG, JPEG, WebP or GIF images (20 MB) and MP4, WebM or MOV videos (300 MB) to the art library in `art/`. PNG, WebP and GIF can be transparent. Art is files, not part of a scene: deleting one from the library takes it out of the scenes that use it.
- SVGs that contain scripts, event handlers, `javascript:` links, embedded web content or links to files on the internet are refused.
- Art files are served with a policy that blocks scripts, so nothing in a drawing can run even if it's opened directly.

**Placing art in a scene**
- Click a drawing in the library to put it in the middle of the selected scene, or drag it onto the stage to drop it where you want it (or onto the scene explorer or the timeline, see above).
- On the stage, drag a piece to move it. Its corner handle resizes it about its centre. Its round handle turns it, snapping to upright, sideways and diagonals; hold Shift to turn freely.
- With a piece selected, the arrow keys nudge it (hold Shift for bigger steps), Delete removes it and Esc deselects it.
- Select the piece (on the stage or in the scene explorer) and its details appear in the **Script** panel: **In** and **Out**, its **Properties** (position, scale, rotation, opacity: see below), **Flip**, **Starts hidden**, **Fill stage**, **To front** / **To back** and **Copy to all scenes**. Drag its bar to change when it is in the scene.

**Front and back**
- The **scene explorer** lists the scene's layers from front to back, puppets included; drag a row to move a layer, or **To front** / **To back** in a piece's details.
- That way, a tree can stand behind one puppet and a sign in front of another.
- New art goes in front.

**Showing and hiding art during a scene**
- `[show name]` fades a piece in and `[hide name]` fades it out, at that point in a puppet's lines. The name is the drawing's name in the library (the **Art** tab of the action palette lists them).
- Tick **Starts hidden** for a piece that should be off stage when the scene starts, until a `[show …]` brings it in. In the editor it shows as a pale ghost so you can still place it.
- A piece with an **in** later than the start is hidden until then and fades in; at its **out** it fades out. A `[show]` or `[hide]` later in the scene overrides that.
- If a scene has more than one copy of a drawing, both show or hide together.
- When play stops, the stage goes back to the editor's view of the scene.

**Across scenes**
- **Copy to all scenes** puts the selected piece into every other scene, at the same place and layer (its in and out aren't copied; its keyframes and lock are, as a copy of their own). After that, each copy can be changed on its own.
- When a show moves to the next scene, art that isn't in it fades out and new art fades in. A piece in both scenes (copied, or in a duplicated scene) stays put, or glides to its new place if it moved.
- Duplicating a scene copies its art.

**Saved data**
- Each scene saves `art: [{ id, file, x, y, w, rot, flip, hidden?, in?, out?, opacity?, anim?, locked? }]`, where `x` and `y` are the piece's centre and `w` its width, all as fractions of the stage, so art keeps its place at any screen size (`opacity` is 0 to 100, absent = 100; `anim` and `locked`: see below).
- It also saves `layers`, its stacking order from back to front (`p:<cast id>` for a puppet that has a lane in the scene, `a:<art id>` for a piece).
- The timeline: `duration` (the run time in seconds; absent means Auto), `lanes: [{ id, who, text, in?, out?, scale?, x?, y?, spot?, rot?, opacity?, anim?, locked?, len?, lenH? }]` (one per puppet in the scene; `in` and `out` are seconds from the start, `scale`, `x`, `y` and `spot` the puppet's own size and place in this scene, `rot` its turn in degrees, `opacity` 0 to 100, `len` is how long its script ran last time and `lenH` a hash of the text it was measured for), and `tl: 1`, which marks a scene that has been converted from the old format.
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
| `[resetScene]` | every puppet back to its home spot and size, neutral face, eyes open, no pose (**⟲ Reset stage** does the same, instantly) |

A `[scale]` that fires once a poof, fade or beam has started (or after `[vanish]`/`[beamOut]`) takes effect when he reappears, so `[teleport topRight] [scale 0.5]` beams him out at his old size and back in smaller. An exit always starts from where he is on screen at that moment, even mid-walk.

**Tags before a pause fire before the silence.** `[teleport right] [pause 2] Hi` starts the beam the moment the previous word ends, then the 2 seconds of silence play while it runs.

**Optional: speech waits for effects** (off by default). When a teleport/beam, poof, fade, `[vanish]`/`[beamOut]` or `[appear]`/`[beamIn]` fires mid-line, the speech pauses until he's back on stage (or fully gone) and then carries on; a `[pause N]` right after the effect adds N seconds once he's back. With ElevenLabs the audio itself pauses (mouth at rest); Silent rehearsal doesn't wait. Walking never holds the speech. Turn it on with **Wait for effects before talking** on the Live tab. From code: `puppet.holdSpeechUntil(promise)`. The Live tab has the same spots as a 3×3 grid, a transition choice, a size slider and Vanish / Appear. Positions re-fit when the stage resizes. From the console: `[...theatre.actors.values()][0].moveTo('topLeft', 'poof')`.

## Hot reload

While the server runs, open pages follow your edits: saving a `.css` file restyles the page in place (no reload, Edgar keeps going), and saving `index.html` or a `.js` file reloads the page; settings are saved first, and if a light box is open or a show is being presented, the reload waits until it's closed. Run the server with `node --watch server.mjs` and edits to `server.mjs` restart it, and pages reload when they reconnect. `LIVE_RELOAD=0` turns it off.
