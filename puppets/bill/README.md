# Bill

A stout man in an orange jumpsuit, cut from one 1024 x 1024 picture (WebP on white) into jointed layers. The parts are WebP pictures embedded in `puppet.svg`; the units are the picture's own pixels.

- The picture was enlarged 4x (Real-ESRGAN) and its white background removed before it was cut.
- **Cut along the drawing's own seams:** shoulder seams, cuffs, belt, trouser hems and jaw line. The front of the trousers moves with the body; the legs carry on up under the belt.
- **Hidden parts are painted in:** the neck behind the chin, the elbows (the black stripe goes round them), wrists and ankles, the trouser tops, and the skin under the eyes, brows and mouth.
- **Sleeves** come in two versions: as drawn while the arm hangs, and one with a full-width shoulder once it is raised (`data-trim-below`, `.rest-trim`).
- **Eyes** sit in fixed openings (clips round `#eye-l` / `#eye-r`), so only the eyeball moves when he looks about. The glasses are drawn over the brows.
- **Hands:** the picture's own at rest; palm, fist, pointing, middle finger and clap are Bob's drawn hands in Bill's skin tone.
- **Also drawn new:** the eyes (level, where the picture's looked aside and differed), the brows, every mouth, the shoes' bows (the laces were scrambled), and the lettering of the badge, which was garbled: it now reads "Elevate", as on Bob and Karen.

## Profiles

- **Left** (`puppet.left.svg`) and **back** (`puppet.back.svg`) are drawn new, as vector shapes in the front's colours, at the same size on the same floor line. **Right** is the left mirrored, without the badge, which is on his left chest.
- The back view's hands are drawn for it: the palms face us, with the thumbs towards the body. The side view's relaxed hand is drawn for it: the palm faces behind and the fingers curl back.
- Each has a `walk` of its own (in `puppet.json`): from the side with bending knees, heel strike and toe off; from behind with the shins shortening and the soles showing. It is the only action those profiles have so far.
