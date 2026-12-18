# Bob

Rigged by hand from `bob.svg`, an Illustrator "Generative Object": one solid dark silhouette path for the whole figure with ~160 flat fills on top, nothing split into limbs.

How the rig was made, since the drawing has no separate parts:

- **Head, eyes, brows, mouth** are the drawing's own face fills, regrouped: `#eye-l/r` (lid, white, highlight), `#brow-l/r`, and `#mouth-rest` (the original lips). The eleven other mouth frames and the closed eyes are drawn new in the same place.
- **Torso, arms, forearms, hands, legs, feet** are each a copy of the body shapes that touch that part, cut out with a mask (`mask`) to a region around it. A mask rather than a clip: Chrome clips each shape in a clipped group separately, so the dark silhouette would bleed a hairline along every edge. Regions meet along the jacket's arm seams, the elbow and wrist lines, the hips and the crotch. They overlap with round caps at the joints, so at rest the picture is unchanged. Each body shape is drawn once in `<defs>` and every part refers to it with `<use>`, which keeps the file small.
- **Fist, pointing and middle-finger hands** (`#hand-?-fist`, `-point`, `-bird`) are drawn new in the drawing's skin tone and outline, in a frame turned to lie along each forearm.
- **Shoulders:** each jacket shoulder stays on the torso. The drawn seam runs close to the arm's outer edge at the top, so each upper arm also takes in 18 units of jacket inside the seam at the shoulder, tapering to nothing at the elbow, and has an outline along that inner edge. The shoulder pivot is in the middle of that width, and the upper arm has a round, outlined top end centred on it (radius 20), so the joint stays covered at any angle. A `.rest-trim` copy of the drawing (`data-trim-below="110"`) hides those outlines while the arm hangs. The class is on a plain group around the clipped copy: a rest-trim with its own clip has the clip removed when the arm lifts.
- **Jacket corners:** each corner behind a hand is drawn as a small jacket-coloured patch with an outline, so nothing shows through when the hand moves away.
- The torso draws a dark stroke along each arm seam, so its edge has an outline when an arm swings away. Hand fills are left out of the torso, and the orange badge is left out of the arms, so nothing gets left behind or dragged along.

Known limits: `getBBox()` ignores clipping, so `#head`'s box covers the whole silhouette copy (render.html's head zoom shows the whole figure).
