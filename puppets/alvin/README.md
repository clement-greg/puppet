# Alvin

A handyman in a hard hat, cut from one 768 x 768 picture (transparent PNG) into jointed layers. The parts are WebP pictures embedded in `puppet.svg`; the units are the picture's own pixels.

- The picture was enlarged 4x (Real-ESRGAN) and its edges redrawn before it was cut. Repaired on the way: the garbled badge now reads "Elevate" (its unreadable small print is gone), the see-through wrench in the right pouch is steel again, and the near-white rim of the hat is warmer so it shows on light backdrops.
- **Hidden parts are painted in:** elbows, trouser tops, boot tops, the neck behind the chin, and the skin under the eyes, brows and smile.
- **Sleeves** have an underarm piece that shows only when the arm is raised (`data-trim-below`, `.rest-trim`).
- **Eyes** sit in a fixed opening (a clip round `#eye-l` / `#eye-r`), so only the iris moves when he looks about. The hat is drawn over the brows, so raised brows go under it.
- **Hands:** the hand in the picture shows while the arm hangs; past 151 degrees it gives way to an open palm facing the camera (both are `.rest-trim` parts of `#hand-?-open`). The palm, fist, pointing and middle-finger hands are new, 3D-shaded in each hand's own skin tones. Palm, fist and point show the palm side, thumb towards the body once raised; the middle finger shows the back of the hand.
- **Clap:** `#hand-?-clap` is a flat hand seen edge-on; `data-palm` marks the palm's surface, and the app brings the two together.
- **Also drawn new:** the open eyes, the closed eyes' lines and every mouth but `mouth-rest`.

## Profiles

- **Left** (`puppet.left.svg`) and **back** (`puppet.back.svg`) are drawn new, soft-shaded without outlines like the front and embedded as WebP pictures, with the front's own boots, tools and cloth where they fit, at the same size on the same floor line. **Right** is the left mirrored, without the badge, which is on his left chest.
- The side view's relaxed hand is drawn for it: the palm faces behind and the fingers curl back. From behind, the palms face us: they are his front's own open palms turned over, so the thumbs are towards the body.
- The side view has all 12 mouths and the closed eye, drawn for it.
- Each has a `walk` of its own (in `puppet.json`): from the side with bending knees, heel strike and toe off, its `stride` measured so the planted foot stays put; from behind with the shins shortening and the soles showing. It is the only action those profiles have so far.
