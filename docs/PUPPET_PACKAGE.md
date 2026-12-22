# Puppet packages, and how to make a new puppet

A **puppet package** is one file, `name.puppet`, that carries a puppet from one show or computer to another: its drawing, rigged so it can move and talk, and what it is. It is a zip with these files at its top (or inside one folder):

| File | | What it is |
|---|---|---|
| `puppet.json` | required | The manifest: its id, name, rig and defaults. |
| `puppet.svg` | required | The rigged drawing. (A 3D puppet has `puppet.glb` instead: see *3D puppets*.) |
| `README.md` | optional | Notes for people: who drew it, how it was made. |
| `preview.png` | optional | A picture of it, up to 2 MB. |

**In the app:** **+ Add puppet** in the Assets panel lists the installed puppets, and has **Import a puppet…**, the puppet editor (below), this guide, **Download the starter puppet** and **Uninstall a puppet…**. You can also drop a `.puppet` file on the Assets panel. Import accepts a `.puppet` or `.zip`, or the loose files picked together (`puppet.json` + `puppet.svg`), or a rigged `.svg` alone (its manifest is made from the file name), or a rigged 3D model (`.glb`) alone. **✎** on a puppet → **Export…** saves it as a `.puppet`, with that cast member's name, colour, size and voice as the package's defaults. Installed puppets live on the server in `puppets/<id>/`.

Every import is checked. Anything that would break the puppet or the page is a **problem**, and the puppet is not installed; the app lists them all. Something the puppet just can't do (no eyebrows, say) is a **warning**: it is installed, and the warnings are shown.

---

## Making a puppet from a drawing: the puppet editor

If you already have the drawing (from Illustrator, Inkscape, Figma, Affinity, an AI image tool's SVG…), you don't need to rig it by hand. Open **+ Add puppet → Make a puppet from a drawing**, or `/puppet-editor.html`:

1. **Open SVG…** (or drop it on the page). Draw the character front-on, arms hanging at its sides, with each moving part in its own shape or layer. Layers named like *Head*, *Left Arm*, *Forearm*, *Hand*, *Fist*, *Leg*, *Shoe*, *Left Eye*, *Blink*, *Eyebrow*, and mouth shapes inside a *Mouth* layer named for their sounds (*Neutral*, *Ah*, *Oh*, *Ee*, *W-Oo*, *F*, *D*, *Smile*… as in Character Animator) are recognised. Left and right come from where they are in the picture. Hidden layers with other names start as **Not used**.
2. **Parts:** select shapes on the drawing (click again to go inside a layer) or in **Layers**, then click a part on the right. **Colour by part** shows what everything is. Anything without a part is the body; **Delete** marks a selection Not used.
3. **Joints:** drag the dots onto the floor, neck, shoulders, elbows, wrists, hips and ankles (and the middle of the eyes and brows). They are guessed from the parts until you move them; double-click one to guess it again.
4. **Try it:** the real puppet, built from what you said, talking and doing every gesture, face and mouth.
5. **Save:** name it, then **Save to the theatre** (it appears in + Add puppet; open shows update at once) or **Download .puppet**. The **Checks** list is the same check as importing.

The editor never redraws anything: it regroups the drawing into the rig's groups, moving each shape's transforms onto the shape itself so it stays exactly where it was. **✎ → Edit drawing…** on a cutout puppet opens it in the editor again, its parts and joints read from its ids. The work in progress is kept in the browser until you open another drawing.

---

## Making a new puppet with an AI

The quickest way: copy the starter puppet, **Pip** (`docs/puppet-starter/`, or **+ Add puppet → Download the starter puppet**). It is a complete, working rig drawn as simply as possible, with a comment on every part. Then give an AI the prompt at the end of this page together with this whole file and Pip's two files.

The work, for an AI or a person:

1. **Design the character** on paper first: front-facing, standing, arms hanging at its sides, feet apart on the floor. Simple flat shapes animate best.
2. **Draw it as separate parts** in the tree below: each part that moves is its own group, overlapping its neighbour at the joint, with its pivot at the middle of that joint.
3. **Write `puppet.json`.**
4. **Check it** (see *Checking*), fix every problem, and look at the warnings.
5. **Import it** and try it on the stage (see *Trying it out*). Adjust pivots and shapes, check again, import again (**Replace**).

---

## puppet.json

```json
{
  "format": "edgar-puppet",
  "formatVersion": 1,
  "id": "space-cat",
  "name": "Mittens",
  "rig": "cutout",
  "about": "cat in a space suit",
  "description": "A cat astronaut with a round helmet and a tail. Curious and a bit smug.",
  "author": "Your name",
  "license": "CC-BY-4.0",
  "version": "1.0.0",
  "defaults": {
    "scale": 1,
    "hue": 0,
    "voice": { "elevenVoice": "", "model": "", "description": "Warm, slow, slightly posh." }
  }
}
```

| Field | | |
|---|---|---|
| `format`, `formatVersion` | required | Always `"edgar-puppet"` and `1`. |
| `id` | required | 2–32 characters: lower-case letters, digits and dashes, starting with a letter. It names the puppet's folder and its class names, so it should be unique. Not `edgar`, `starter` or `export`. |
| `name` | required | Its default name in a cast (1–40 characters: letters, digits, spaces, `.` `'` `-`). |
| `rig` | required | `"cutout"` for every new drawn puppet, `"model"` for a 3D model (see *3D puppets*). (`"edgar"` is Edgar's own drawing, whose rig is built for his exact shape.) |
| `about` | | A few words, shown in the **+ Add puppet** menu ("cat in a space suit"). |
| `description` | | Who it is: looks and personality. |
| `author`, `license`, `version`, `created` | | Credit and history. Raise `version` when you change a puppet in the repo: on a site with blob storage, a deployed puppet replaces a copy installed there only when its version is later. |
| `defaults.scale` | | Its size on the stage, 0.2–3 (1 fills the stage's height, about). |
| `defaults.hue` | | A colour turn, in degrees, for the first copy in a cast (copies get other colours). Usually 0. |
| `defaults.voice` | | `elevenVoice`: an ElevenLabs voice id (optional: voice ids belong to an account, so leave it empty unless it is a premade voice). `model`: an ElevenLabs model id, or empty. `description`: what it should sound like, to help someone pick a voice. |

---

## puppet.svg: the cutout rig

The drawing is one SVG. The app finds its parts **by id**, and turns them about points given in **data- attributes**. Everything else in the drawing is free.

### Coordinates

- **viewBox** (required): any size. Make the figure fill it, with its feet near the bottom. The stage shows the viewBox at 92% of the stage's height, so a tall viewBox makes a tall puppet.
- **The floor** is where the feet stand: put `#rig`'s pivot and `#shadow` there.
- Every point (`data-pivot`, `data-elbow`, `data-wrist`, `data-center`, `data-palm`) is `"x y"` in the viewBox's units, **as drawn**. **No `transform` on a rigged group or on any group around one:** the app sets those groups' transforms itself (so one of yours would be lost), and a transform around them would move the drawing away from its pivots. Put transforms on the shapes inside, or better, bake them into the coordinates.
- **`data-unit`** on the `<svg>`: how many of its units make one of Edgar's units. Edgar's drawing is 483 tall, so **`data-unit` ≈ viewBox height ÷ 483**. It sizes head bobs, hops, knee lifts and eye movements.
- **Left and right are the viewer's.** `arm-l` is the arm on the left of the picture (the character's right arm).

### The parts

```
<svg viewBox="…" data-rig="cutout" data-unit="…">
  <defs><style>…</style> gradients, clip paths…</defs>
  #rig  data-pivot="x y"                     the whole figure: hops, sways, leans about this point (middle of the feet, on the floor)
  ├─ #shadow                                 an <ellipse> (cx, cy) on the floor: FIRST inside #rig; it is kept on the floor when the figure hops
  ├─ #leg-l  data-pivot="hip"                swings about the hip; lifts for a march
  │   └─ #foot-l  data-pivot="ankle"         tips about the ankle (tap, kick)
  ├─ #leg-r  data-pivot="hip"
  │   └─ #foot-r  data-pivot="ankle"
  ├─ (the body: any groups, say #torso)
  ├─ #arm-l  data-pivot="shoulder" data-elbow="elbow" data-wrist="wrist"
  │   ├─ (the upper arm's shapes)
  │   └─ #forearm-l                          bends at the elbow
  │       ├─ (the forearm's shapes)
  │       └─ #hand-l                         turns at the wrist
  │           ├─ #hand-l-open                shown at rest
  │           ├─ #hand-l-fist   style="display:none"   (optional) for fist shakes
  │           ├─ #hand-l-point  style="display:none"   (optional) a pointing finger, along the forearm
  │           ├─ #hand-l-bird   style="display:none"   (optional) the middle finger raised, along the forearm, for [flipOff]
  │           ├─ #hand-l-palm   style="display:none"   (optional) the open hand from the palm side, for [wave] and raised arms
  │           └─ #hand-l-clap   data-palm="x y" style="display:none"   (optional) the hand edge-on, for [clap]
  ├─ #arm-r  … the same, with -r
  └─ #head  data-pivot="neck"                nods, tilts and bobs about the neck
      ├─ (the head's shapes: hair, ears, nose…)
      ├─ #eye-l  data-center="middle of the eye"   moves to look around, squashes to blink
      ├─ #eye-l-closed  style="display:none"       (optional) shown instead while the eye is shut
      ├─ #eye-r, #eye-r-closed
      ├─ #brow-l  data-center="middle of the brow" rises, falls and turns with the expression
      ├─ #brow-r
      └─ #mouth                                     (a group for tidiness: optional)
          ├─ #mouth-rest                            shown at first
          └─ #mouth-small, #mouth-AH, …             every other frame display="none"
```

**Required** (a problem without them): `#rig` (with `data-pivot`), `#head` (`data-pivot`), `#mouth-rest`, `#arm-l` and `#arm-r` (`data-pivot`, `data-elbow`, `data-wrist`), `#leg-l` and `#leg-r` (`data-pivot`), and the nesting: head, arms and legs inside `#rig`; mouth, eyes and brows inside `#head`; each forearm inside its arm; each hand inside its forearm; each foot inside its leg; `#shadow` inside `#rig`.

**Optional** (a warning without them): forearms (no elbow), hands (no wrist turn), fist and point hands, feet, eyes and closed eyes, brows, shadow, and any mouth frame but rest (it falls back to rest).

### Arms

An arm is three nested groups that each turn about one point: **the whole arm** about the shoulder (`data-pivot` on `#arm-?`), **the forearm** about the elbow (`data-elbow`), **the hand** about the wrist (`data-wrist`). Draw it hanging at the side, relaxed, slightly away from the body: that is its **resting pose**, and every gesture is worked out from it. The app measures the arm's angles from those three points, so put them on the joints exactly.

- Angles are measured **outward from the body**, the same for both arms: 90° hangs straight down, 180° points straight out sideways, 270° straight up. (A gesture like *point* swings the arm to about 180°; *raise hands* to about 250°.)
- If the arm isn't drawn in its resting pose, give `data-rest="a b"` on `#arm-?`: the upper arm's angle and the elbow bend for rest (for example `data-rest="105 -4"`).
- **Joints:** end the upper arm and start the forearm with round caps (or a circle) centred on the elbow, overlapping, so the joint looks whole at any bend. The same at the shoulder (tuck the top of the arm under the torso or a sleeve) and the wrist.
- **Pointing hand:** the finger points along the forearm, away from the elbow (with the arm out sideways, it points away from the body).
- **Middle-finger hand** (`#hand-?-bird`, optional): like the pointing hand, but the finger raised is the middle one, coming out of the middle of the knuckles with a curled finger either side. `[flipOff]` and `[flipOffLeft]` use it; without it they show the pointing hand.
- **Palm-out hand** (`#hand-?-palm`, optional): the open hand seen from the palm side, along the forearm, with the thumb on the outer side (so it is next to the head when the arm is up). It shows in place of the open hand while the arm is raised for `[wave]`, `[waveLeft]`, `[hello]`, `[raiseHands]`, `[cheer]` and `[tada]`.
- **Clapping hand** (`#hand-?-clap`, optional): the hand edge-on, along the forearm, with its palm on the outer side. `data-palm` is the middle of the palm's surface, as drawn. With it, `[clap]` works out the arm angles so that the two palms meet in front of the chest, fingers up; without it, the open hands move together at fixed angles.
- Advanced: `data-behind-below="a"` with an `#arm-?-front` part puts the forearm and hand behind `#torso` while the arm hangs lower than angle a; `data-trim-below="a"` shows the arm's `.rest-trim` parts only then (see Bill).

### Legs and feet

A leg turns about the hip (`data-pivot`) and is lifted for a march or a kick; the foot inside it tips about the ankle (`data-pivot` on `#foot-?`). Draw the legs straight down, the feet flat on the floor, toes pointing outward (left foot to the left).

### Head, eyes, brows

- `#head`'s pivot is at the neck, where the head meets the body. Everything that moves with the head is inside it.
- **Eyes:** `#eye-l` / `#eye-r` is the open eye (white, iris, pupil, glint), centred on `data-center`. It slides a little to look around and squashes vertically about its centre to blink. `#eye-?-closed` (a curved line where the eye is) is shown instead while it is shut, and should start hidden.
- **Brows:** `#brow-l` / `#brow-r`, a short stroke above each eye; `data-center` is its middle. They go up for surprise, down and turned in for anger, turned up in the middle for sadness.

### The mouth: twelve frames

Exactly one frame shows at a time; the lip sync switches between them as the puppet talks, and the expressions hold some of them. `#mouth-rest` shows at first; **every other frame must start hidden** (`display="none"`). Draw them all in the same place, the same width or so, so switching never jumps.

| Frame | What it looks like | Used for |
|---|---|---|
| `mouth-rest` | closed, relaxed (a short line or slight smile) | silence, M B P |
| `mouth-small` | slightly open, small | T D N K S CH, quiet sounds |
| `mouth-AH` | wide open, jaw down, tongue showing | A, I, L (the loudest vowels) |
| `mouth-OH` | round, open | O, R |
| `mouth-OO` | small round, lips pushed out | U, W, OO |
| `mouth-EE` | wide and flat, teeth showing | E, EE, S |
| `mouth-FV` | top teeth on the lower lip | F, V |
| `mouth-laugh` | big open smile, teeth and tongue | the *happy* expression |
| `mouth-grin` | wide closed smile, teeth showing | the *grin* expression |
| `mouth-frown` | closed, corners down | the *sad* expression |
| `mouth-pout` | small, pushed out, closed | the *worried* expression |
| `mouth-grimace` | wide, teeth clenched | the *angry* expression |

### Styles and safety

- Fills and strokes can be attributes (`fill="#5aa9e6"`) or classes in one `<style>` in `<defs>`. Every puppet's styles end up in one shared stylesheet on the page, so the app renames the classes your `<style>` defines to start with the puppet's id (`.cls-1` → `.space-cat-cls-1`) when it is imported. Never style whole element types (`path { … }`): that is refused, as it would restyle every drawing on the page.
- No `<script>`, `<foreignObject>`, `<iframe>`, event attributes (`onclick`…), `javascript:` links, or anything loaded from the internet (`href="https://…"`, `@import`, `url(https://…)`). Embed images as `data:` URLs if you must; flat vector shapes are better.
- Ids must be unique. Gradients and clip paths are fine (each copy of the puppet gets its own ids).
- Up to 10 MB. Smaller is faster: a few hundred shapes is plenty.

---

## 3D puppets

A rigged 3D model can be a puppet too: `"rig": "model"`, with the model as `puppet.glb` in place of `puppet.svg`. It speaks, lip-syncs and does the same `[actions]`, poses and faces as a drawn puppet, and the animations in the file become `[actions]` of its own.

The quickest way in is to import the `.glb` by itself (**+ Add puppet → Import a puppet…**): its name comes from the file's name, and the manifest is written for you.

**The model:** one glTF binary (`.glb`) with everything inside it, up to 40 MB, with no Draco, Meshopt or Basis compression. It stands upright in glTF's usual way (Y up, facing +Z), arms at its sides or out in a T or A pose; it is scaled to the stage whatever its size.

**Bones** are found by name. Blender's (`upper_arm.L`), Mixamo's (`mixamorig:LeftForeArm`), Unreal's (`upperarm_l`) and VRM's (`J_Bip_L_UpperArm`) names are all understood. The parts used are `hips`, `spine`, `chest`, `neck`, `head`, `jaw`, and for each side (`.L` is the model's own left) `upperArm`, `foreArm`, `hand`, `thigh`, `shin`, `foot`, `eye`, `lid`, `brow`, `mouth`. A missing part just doesn't move, and the check warns about the ones that matter.

**The mouth** uses the first of these the model has: mouth shape keys, a jaw bone, or else a mouth drawn onto its face.

**Its animations:** each one is an `[action]` named after it in camel case: "Wave at passing car" is `[waveAtPassingCar]`. Three names mean something more: **Idle** loops while it stands doing nothing, **Walk** is its walk across the stage, and one named like a built-in action (Wave) is used instead of the built-in one. The mouth still follows the voice while an animation plays.

The manifest's `model` is filled in by the check. You only write these, if you need them:

```json
"model": {
  "turn": 180,
  "bones": { "head": "Bone.012" },
  "actions": { "sayHi": "Wave at passing car" }
}
```

`turn` turns it to face front (degrees). `bones` says which bone a part is, when its name doesn't. `actions` names an animation's `[action]` yourself (letters only).

A 3D puppet's hands keep the shape they were modelled in, so it has no fist or pointing hand. The puppet editor is for drawings only.

---

## Checking

The server checks a package without installing it:

```bash
cd my-puppet && zip -q ../my-puppet.puppet puppet.json puppet.svg && cd ..
curl -s -X POST --data-binary @my-puppet.puppet http://localhost:8123/api/puppets/check
```

or, without zipping:

```bash
node -e "const fs=require('fs');process.stdout.write(JSON.stringify({manifest:fs.readFileSync('puppet.json','utf8'),svg:fs.readFileSync('puppet.svg','utf8')}))" | curl -s -X POST --data-binary @- http://localhost:8123/api/puppets/check
```

It answers `{ "ok": true|false, "problems": [...], "warnings": [...], "manifest": {...} }`. Fix every problem; read every warning. Each message names the part and says what is wrong ("#hand-l must be inside #forearm-l.", "#mouth-OH must start hidden (display=\"none\")…").

## Trying it out

Import it, put it in a scene and select it; the **Inspector**'s Live controls (or action clips on the timeline) try each thing at once. Check:

- **Standing still:** nothing overlaps oddly; it breathes and blinks; the shadow sits under its feet.
- **Talking:** add a line and play the scene with **Silent rehearsal**: the mouth moves through the frames without jumping.
- **Expressions:** `[happy]` `[sad]` `[angry]` `[surprised]` `[worried]` `[sleepy]`: brows, eyes and mouth together.
- **Arms:** `[wave]` `[waveLeft]` `[point]` `[pointLeft]` `[pointUp]` `[shrug]` `[clap]` `[tada]` `[hips]` `[raiseHands]` `[fistShake]` `[fingerWag]`: the joints stay joined at every angle, the hands point the right way, nothing swings through the head. A gap or a kink means a pivot is off its joint.
- **Legs:** `[march]` `[kick]` `[kickLeft]` `[tapFoot]` `[dance]`.
- **Stage:** `[move left]`, `[scale 1.5]`, `[poof right]`, and its colour in the ✎ box.

---

## A prompt for an AI

Give the AI this file, Pip's `puppet.json` and `puppet.svg`, and this, filled in:

> Make a new puppet package for my puppet theatre app, following PUPPET_PACKAGE.md exactly, with Pip (the starter puppet) as a working example of the rig.
>
> **The character:** *[who it is, what it looks like, its colours, its personality, how it should sound]*
>
> Produce two files, `puppet.json` and `puppet.svg`:
> - `puppet.json`: format `edgar-puppet` version 1, rig `cutout`, a unique lower-case `id`, its name, a short `about`, a `description`, and `defaults.voice.description` saying what it should sound like.
> - `puppet.svg`: a front-facing, full-body character standing on the floor with arms hanging at its sides, in flat vector shapes. Use every part in the tree, with the exact ids, the nesting, and pivots on the middle of each joint (shoulder, elbow, wrist, hip, ankle, neck, the middle of the feet for #rig). Overlap the parts at each joint with round ends so they look joined at any angle. Draw all twelve mouth frames in the same place, every one but mouth-rest with display="none"; closed eyes and the fist and pointing hands hidden too. Set data-unit to the viewBox height ÷ 483. Use fill/stroke attributes or classes starting with the id; no scripts, external links or element-type CSS rules.
>
> Before you finish, go through the list in *The parts* and the Required list and confirm each id, nesting and data- attribute is there and right. If you can run commands, check it with `POST /api/puppets/check` and fix every problem.
