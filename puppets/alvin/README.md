# Alvin

A handyman in a hard hat, cut from one 768 x 768 picture (transparent PNG) into jointed layers. The parts are WebP pictures embedded in `puppet.svg`; the units are the picture's own pixels.

- The picture was enlarged 4x (Real-ESRGAN) and its edges redrawn before it was cut. Repaired on the way: the garbled badge now reads "Elevate" (its unreadable small print is gone), the see-through wrench in the right pouch is steel again, and the near-white rim of the hat is warmer so it shows on light backdrops.
- **Hidden parts are painted in:** elbows, trouser tops, boot tops, the neck behind the chin, and the skin under the eyes, brows and smile.
- **Sleeves** have an underarm piece that shows only when the arm is raised (`data-trim-below`, `.rest-trim`).
- **Eyes** sit in a fixed opening (a clip round `#eye-l` / `#eye-r`), so only the iris moves when he looks about. The hat is drawn over the brows, so raised brows go under it.
- **Hands:** the hand in the picture shows while the arm hangs; past 151 degrees it gives way to an open palm facing the camera (both are `.rest-trim` parts of `#hand-?-open`). The palm, fist, pointing and middle-finger hands are new, 3D-shaded in each hand's own skin tones. Palm, fist and point show the palm side, thumb towards the body once raised; the middle finger shows the back of the hand.
- **Clap:** `#hand-?-clap` is a flat hand seen edge-on; `data-palm` marks the palm's surface, and the app brings the two together.
- **Also drawn new:** the open eyes, the closed eyes' lines and every mouth but `mouth-rest`.
