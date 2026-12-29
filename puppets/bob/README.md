# Bob

A weary man in a tweed jacket, cut from one 1024 x 1024 picture (transparent WebP) into jointed layers. The parts are WebP pictures embedded in `puppet.svg`; the units are the picture's own pixels.

- **Cut along the drawing's own seams:** sleeve seams, cuffs, trouser hems, jacket hem and jaw line.
- **Hidden parts are painted in:** the neck behind the chin, the jacket corners behind the hands, the trouser tops, and the skin under the eyes, brows and mouth.
- **Sleeves** come in two versions: as drawn while the arm hangs, and one with a full-width shoulder once it is raised (`data-trim-below`, `.rest-trim`).
- **Eyes** are redrawn in a fixed opening (a clip round `#eye-l` / `#eye-r`), so only the eyeball moves when he looks about.
- **Drawn new:** the fist, pointing, middle-finger, palm-out (`#hand-?-palm`, for waving) and clapping (`#hand-?-clap`) hands, the eyes, the closed eyes, and every mouth but `mouth-rest`.

## Profiles

- **Left** (`puppet.left.svg`): the head, jacket, arms and hands are cut from a picture of him walking, with the back of the jacket behind the arm and the neck behind the jaw painted in; the legs are drawn, filled with the front's own corduroy and shoes. **Back** (`puppet.back.svg`) is drawn new, filled with the front's own cloth. All are at the same size on the same floor line. **Right** is the left mirrored, without the badge, which is on his left chest.
- From behind, the palms face us, with the thumbs towards the body.
- The side view has all 12 mouths and the closed eye, drawn for it.
- Each has a `walk` of its own (in `puppet.json`): from the side with bending knees, heel strike and toe off, its `stride` measured so the planted foot stays put; from behind with the shins shortening and the soles showing. It is the only action those profiles have so far.
