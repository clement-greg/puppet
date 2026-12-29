# Karen

A blonde office worker with a cyborg eye, cut from one 1024 x 1024 picture (transparent WebP) into jointed layers. The parts are WebP pictures embedded in `puppet.svg`; the units are the picture's own pixels.

- **Cut along the drawing's own seams:** sleeve seams, shirt hem, trouser crotch and jaw line.
- **Hidden parts are painted in:** the neck behind the chin, the shoulders, elbows, wrists and ankles, the trouser tops, the trouser seams behind the thumbs, and the skin under the brow and lips.
- **Sleeves** come in two versions: as drawn while the arm hangs, and one with a full-width shoulder once it is raised (`data-trim-below`, `.rest-trim`).
- **Eyes** sit in fixed openings (clips round `#eye-l` / `#eye-r`). The human eye is redrawn, with an eyelid for blinks; the red core of the cyborg eye moves inside its housing, and a metal shutter closes over it.
- **One eyebrow** (the human side). The cyborg side has none, as in the picture.
- **Hands:** the open hand is the picture's own. The palm-out hand (waving, arms raised), the clapping hands (edge-on, palms meeting at the chest), fist, pointing and middle finger are Bob's drawn hands, fitted to Karen's wrists in her skin tones.
- **Also drawn new:** every mouth but `mouth-rest`, and the lettering of the Elevate badge, which was garbled (its unreadable small print is gone).

## Profiles

- **Left** (`puppet.left.svg`): the head, top, arms, hands and jeans are cut from a picture of her walking, with what the arm and the head hide painted in; the calves and shoes are the front's. The cyborg eye is the front's own. **Back** (`puppet.back.svg`) is drawn new, filled with the front's own cloth. All are at the same size on the same floor line.
- **Right** is the left mirrored, with what is on one side only changed over: the left shows the cyborg eye and the Elevate badge, the right the human eye with its brow and the name tag. In each, the other eye just shows past the nose.
- From behind, the palms face us, with the thumbs towards the body.
- The side view has all 12 mouths and the closed eye (the metal shutter on the cyborg side), drawn for it.
- Each has a `walk` of its own (in `puppet.json`): from the side with bending knees, heel strike and toe off, its `stride` measured so the planted foot stays put; from behind with the shins shortening and the soles showing. From the side she also has `laserSweep`, which moves her head up and down for 5 s: put a laser effect on her (`data-laser` marks the cyborg eye) and the beam sweeps with it.
