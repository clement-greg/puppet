"""Seven starter puppets for PuppetMaster, on Pip's cutout skeleton (docs/puppet-starter):
Wendel (wizard), Rosa (pirate), Mochi (cat), Ada (scientist), Ember (dragon), Nova (astronaut) and Basil (chef).

    python3 scripts/make-starter-puppets.py puppets     # writes puppets/<id>/puppet.json and puppet.svg

(or write them elsewhere and install each through POST /api/puppets, which checks it first).

Every puppet: viewBox 600 x 760, floor y = 742, data-unit 1.57, the same joints as Pip (so every gesture works alike).
Each character gives its own drawing: what is behind the body (tail, wings, backpack), legs and feet, torso, sleeves,
hands, and the head (with eyes, brows, the twelve mouth frames placed and sized for that face).
Right-hand parts are the left-hand ones mirrored about x = 300, by a transform on a plain group of shapes INSIDE the
rigged group (never on a rigged group: the app sets those itself).
"""
import json
import os
import sys

OUT = sys.argv[1] if len(sys.argv) > 1 else 'puppets'
MIRROR = 'matrix(-1 0 0 1 600 0)'

# the joints (viewer's left side; the right side is mirrored)
FLOOR = 742
HIP, ANKLE = (262, 575), (258, 712)
NECK = (300, 352)


def arm_pts(sx):
    return (sx, 380), (sx - 26, 478), (sx - 32, 568)


def mx(p):
    return (600 - p[0], p[1])


def P(p):
    return f'{p[0]:g} {p[1]:g}'


class C:
    """One character: its colours and its drawing pieces (SVG strings in the left side's coordinates)."""

    def __init__(self, **kw):
        self.__dict__.update(kw)


def line(o, w=6):
    return f'stroke="{o}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="round"'


def limb(a, b, color, o, w=30):
    d = f'M{P(a)} L{P(b)}'
    return (f'<path d="{d}" fill="none" stroke="{o}" stroke-width="{w}" stroke-linecap="round"/>'
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w - 12}" stroke-linecap="round"/>')


def lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


# ---- hands (left, about the wrist w) ----
def hand_mitten(w, fill, o, extra=''):
    x, y = w
    return (f'<ellipse cx="{x:g}" cy="{y + 18:g}" rx="18" ry="22" fill="{fill}" {line(o)}/>'
            f'<ellipse cx="{x + 15:g}" cy="{y + 10:g}" rx="7" ry="12" fill="{fill}" {line(o)} transform="rotate(-25 {x + 15:g} {y + 10:g})"/>'
            f'<path d="M{x - 6:g} {y + 30:g} V{y + 37:g} M{x + 4:g} {y + 31:g} V{y + 38:g}" fill="none" {line(o, 3)}/>' + extra)


def hand_fist(w, fill, o):
    x, y = w
    return (f'<circle cx="{x:g}" cy="{y + 15:g}" r="19" fill="{fill}" {line(o)}/>'
            f'<path d="M{x - 10:g} {y + 22:g} Q{x:g} {y + 28:g} {x + 10:g} {y + 22:g}" fill="none" {line(o, 3)}/>')


def hand_point(w, fill, o):
    x, y = w
    return (limb((x, y + 18), (x - 2, y + 58), fill, o, 18) +
            f'<circle cx="{x:g}" cy="{y + 14:g}" r="17" fill="{fill}" {line(o)}/>')


def hand_bird(w, fill, o):
    """The middle finger raised along the forearm, out of the middle of the knuckles, a curled finger either side."""
    x, y = w
    return (f'<circle cx="{x:g}" cy="{y + 15:g}" r="19" fill="{fill}" {line(o)}/>'
            f'<circle cx="{x - 11:g}" cy="{y + 29:g}" r="8" fill="{fill}" {line(o, 4)}/><circle cx="{x + 11:g}" cy="{y + 29:g}" r="8" fill="{fill}" {line(o, 4)}/>'
            + limb((x, y + 22), (x - 1, y + 62), fill, o, 17))


def hand_paw(w, fill, o, pad='#f3a7b5'):
    x, y = w
    return (f'<ellipse cx="{x:g}" cy="{y + 18:g}" rx="19" ry="21" fill="{fill}" {line(o)}/>'
            f'<path d="M{x - 7:g} {y + 28:g} V{y + 38:g} M{x + 3:g} {y + 29:g} V{y + 39:g}" fill="none" {line(o, 3)}/>'
            f'<ellipse cx="{x - 1:g}" cy="{y + 16:g}" rx="7" ry="5" fill="{pad}"/>')


def hand_claw(w, fill, o, claw='#f4ecd0'):
    x, y = w
    claws = ''.join(f'<path d="M{x + dx - 4:g} {y + 34:g} L{x + dx:g} {y + 46:g} L{x + dx + 4:g} {y + 34:g} Z" fill="{claw}" {line(o, 3)}/>' for dx in (-10, 0, 10))
    return claws + (f'<ellipse cx="{x:g}" cy="{y + 18:g}" rx="19" ry="21" fill="{fill}" {line(o)}/>'
                    f'<ellipse cx="{x + 15:g}" cy="{y + 10:g}" rx="7" ry="11" fill="{fill}" {line(o)} transform="rotate(-25 {x + 15:g} {y + 10:g})"/>')


# ---- the face ----
def eye_open(c, rx, ry, iris, ir, pupil='#1c1622', slit=False):
    x, y = c
    pup = (f'<ellipse cx="{x:g}" cy="{y + 3:g}" rx="{ir * .32:g}" ry="{ir * .85:g}" fill="{pupil}"/>' if slit
           else f'<circle cx="{x:g}" cy="{y + 3:g}" r="{ir * .5:g}" fill="{pupil}"/>')
    return (f'<ellipse cx="{x:g}" cy="{y:g}" rx="{rx:g}" ry="{ry:g}" fill="#fff" STROKE/>'
            f'<circle cx="{x:g}" cy="{y + 3:g}" r="{ir:g}" fill="{iris}"/>' + pup +
            f'<circle cx="{x + ir * .45:g}" cy="{y - ir * .35:g}" r="{max(2.5, ir * .3):g}" fill="#fff"/>')


def eye_closed(c, rx, o):
    x, y = c
    return f'd="M{x - rx:g} {y + 2:g} Q{x:g} {y + 14:g} {x + rx:g} {y + 2:g}" fill="none" {line(o, 5)}'


def brow(c, color, o, w=9, half=22, lift=8):
    x, y = c
    d = f'M{x - half:g} {y + 4:g} Q{x:g} {y - lift:g} {x + half:g} {y + 2:g}'
    if o:
        return (f'<path d="{d}" fill="none" stroke="{o}" stroke-width="{w + 6}" stroke-linecap="round"/>'
                f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linecap="round"/>')
    return f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linecap="round"/>'


# Pip's twelve mouths, in Pip's coordinates about (300, 294); placed with a transform on a plain group inside each frame
def mouths(center, s, o, inside='#3b1f2b', tongue='#e76f8a', lip='#c75b7a', rest=None, rest_extra=''):
    L = line(o)
    frames = {
        'rest': rest or f'<path d="M272 290 Q300 304 328 290" fill="none" {L}/>',
        'small': f'<ellipse cx="300" cy="294" rx="12" ry="7" fill="{inside}"/>',
        'AH': f'<path d="M268 282 Q300 278 332 282 Q330 324 300 326 Q270 324 268 282 Z" fill="{inside}" {L}/><ellipse cx="300" cy="314" rx="14" ry="7" fill="{tongue}"/>',
        'OH': f'<ellipse cx="300" cy="298" rx="18" ry="22" fill="{inside}" {L}/><ellipse cx="300" cy="312" rx="10" ry="5" fill="{tongue}"/>',
        'OO': f'<ellipse cx="300" cy="296" rx="10" ry="12" fill="{inside}" {L}/>',
        'EE': f'<rect x="268" y="284" width="64" height="18" rx="9" fill="{inside}" {L}/><rect x="274" y="286" width="52" height="7" rx="3" fill="#fff"/>',
        'FV': f'<path d="M272 294 Q300 290 328 294" fill="none" {L}/><rect x="287" y="284" width="26" height="9" rx="2" fill="#fff" {line(o, 2)}/>',
        'laugh': f'<path d="M262 282 H338 Q336 330 300 332 Q264 330 262 282 Z" fill="{inside}" {L}/><rect x="270" y="285" width="60" height="9" rx="3" fill="#fff"/><ellipse cx="300" cy="318" rx="16" ry="8" fill="{tongue}"/>',
        'frown': f'<path d="M274 302 Q300 284 326 302" fill="none" {L}/>',
        'pout': f'<ellipse cx="300" cy="294" rx="10" ry="9" fill="{lip}" {L}/>',
        'grimace': f'<rect x="264" y="282" width="72" height="24" rx="6" fill="{inside}" {L}/><rect x="268" y="285" width="64" height="18" rx="3" fill="#fff"/><path d="M268 294 H332 M284 285 V303 M300 285 V303 M316 285 V303" fill="none" {line(o, 3)}/>',
        'grin': f'<path d="M264 284 Q300 320 336 284 Z" fill="#fff" {L}/>',
    }
    cx, cy = center
    tf = f'translate({cx - 300 * s:g} {cy - 294 * s:g}) scale({s:g})'
    out = ['<g id="mouth">']
    for name, body in frames.items():
        hide = '' if name == 'rest' else ' display="none"'
        out.append(f'<g id="mouth-{name}"{hide}><g transform="{tf}">{body}</g>{rest_extra if name == "rest" else ""}</g>')
    out.append('</g>')
    return ''.join(out)


def build(c):
    o = c.o
    S, E, W = arm_pts(c.sx)
    x = []
    x.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 760" data-rig="cutout" data-unit="1.57" role="img" aria-label="{c.name}">')
    x.append(f'<!-- {c.name}: {c.about}. A PuppetMaster starter puppet on Pip\'s cutout skeleton (docs/PUPPET_PACKAGE.md). -->')
    x.append(f'<defs>{getattr(c, "defs", "")}</defs>')
    x.append(f'<g id="rig" data-pivot="300 {FLOOR}">')
    x.append(f'<ellipse id="shadow" cx="300" cy="{FLOOR}" rx="{getattr(c, "shadow", 150)}" ry="14" fill="#000" opacity=".15"/>')
    x.append(getattr(c, 'behind', ''))
    # legs
    for side in 'lr':
        hip, ank = (HIP, ANKLE) if side == 'l' else (mx(HIP), mx(ANKLE))
        x.append(f'<g id="leg-{side}" data-pivot="{P(hip)}">')
        m = '' if side == 'l' else f' transform="{MIRROR}"'
        x.append(f'<g{m}>{c.leg}</g>')
        x.append(f'<g id="foot-{side}" data-pivot="{P(ank)}"><g{m}>{c.foot}</g></g>')
        x.append('</g>')
    x.append(f'<g id="torso">{c.torso}</g>')
    # arms
    for side in 'lr':
        s, e, w = (S, E, W) if side == 'l' else (mx(S), mx(E), mx(W))
        m = '' if side == 'l' else f' transform="{MIRROR}"'
        x.append(f'<g id="arm-{side}" data-pivot="{P(s)}" data-elbow="{P(e)}" data-wrist="{P(w)}">')
        x.append(f'<g{m}>{c.upper(S, E)}</g>')
        x.append(f'<g id="forearm-{side}"><g{m}>{c.fore(E, W)}</g>')
        x.append(f'<g id="hand-{side}">')
        x.append(f'<g id="hand-{side}-open"><g{m}>{c.hand_open(W)}</g></g>')
        x.append(f'<g id="hand-{side}-fist" style="display:none"><g{m}>{c.hand_fist(W)}</g></g>')
        x.append(f'<g id="hand-{side}-point" style="display:none"><g{m}>{c.hand_point(W)}</g></g>')
        x.append(f'<g id="hand-{side}-bird" style="display:none"><g{m}>{hand_bird(W, c.hand_fill, o)}</g></g>')
        x.append('</g></g></g>')
    # head
    ex, ey = c.eye  # the left eye's centre
    by = c.brow_y
    x.append(f'<g id="head" data-pivot="{P(NECK)}">')
    x.append(c.head_back)
    stroke = line(o, 5)
    for side, cx_ in (('l', ex), ('r', 600 - ex)):
        eo = eye_open((ex, ey), c.eye_rx, c.eye_ry, c.iris, c.iris_r, slit=getattr(c, 'slit', False)).replace('STROKE', stroke)
        m = '' if side == 'l' else f' transform="{MIRROR}"'
        x.append(f'<g id="eye-{side}" data-center="{cx_:g} {ey:g}"><g{m}>{eo}</g></g>')
        x.append(f'<path id="eye-{side}-closed" {eye_closed((cx_, ey), c.eye_rx, o)} style="display:none"/>')
    for side, cx_ in (('l', c.brow_x), ('r', 600 - c.brow_x)):
        b = brow((c.brow_x, by), c.brow_color, getattr(c, 'brow_o', None), getattr(c, 'brow_w', 9), getattr(c, 'brow_half', 22))
        m = '' if side == 'l' else f' transform="{MIRROR}"'
        x.append(f'<g id="brow-{side}" data-center="{cx_:g} {by:g}"><g{m}>{b}</g></g>')
    x.append(getattr(c, 'face_mid', ''))  # nose, cheeks: over the eyes' surroundings, under the mouth
    x.append(mouths(c.mouth, c.mouth_s, o, **getattr(c, 'mouth_kw', {})))
    x.append(getattr(c, 'head_front', ''))
    x.append('</g></g></svg>')
    return '\n'.join(x)


def star(cx, cy, r, fill, o):
    import math
    pts = []
    for i in range(10):
        a = -math.pi / 2 + i * math.pi / 5
        rr = r if i % 2 == 0 else r * .45
        pts.append(f'{cx + rr * math.cos(a):.1f},{cy + rr * math.sin(a):.1f}')
    return f'<polygon points="{" ".join(pts)}" fill="{fill}" {line(o, 3)}/>'


def shoe(fill, o, toe=0, extra=''):
    # the left shoe: toe to the left (Pip's shape), toe: how far the toe reaches out
    return (f'<path d="M276 698 H{226 - toe} A22 22 0 0 0 {226 - toe} 742 H276 A8 8 0 0 0 284 734 V706 A8 8 0 0 0 276 698 Z" fill="{fill}" {line(o)}/>' + extra)


CHARS = []

# ======================================================================== Wendel, the wizard
O = '#2a2140'
SK = '#f1c7a5'
ROBE, ROBE_D, GOLD, BEARD = '#5b3f9e', '#45307d', '#f6c945', '#eef0f6'
CHARS.append(C(
    id='wendel', name='Wendel', about='old wizard', o=O, sx=208,
    description='A kindly old wizard in a starry purple robe and a tall floppy hat, with a long white beard and bushy brows. Absent-minded, warm, fond of a long story.',
    voice='Old, warm and a little creaky; slow, with twinkly pauses.',
    leg=limb(HIP, (258, 702), '#3b2e58', O, 30),
    foot=(f'<path d="M272 700 H232 Q196 700 190 722 Q186 744 214 742 H272 A10 10 0 0 0 282 732 V710 A10 10 0 0 0 272 700 Z" fill="{ROBE}" {line(O)}/>'
          f'<circle cx="190" cy="716" r="7" fill="{GOLD}" {line(O, 3)}/>'),
    torso=(f'<path d="M215 345 Q300 330 385 345 L428 652 Q300 672 172 652 Z" fill="{ROBE}" {line(O)}/>'
           f'<path d="M180 640 Q300 660 420 640" fill="none" stroke="{GOLD}" stroke-width="8" stroke-linecap="round"/>'
           f'<path d="M206 520 Q300 544 394 520" fill="none" stroke="{GOLD}" stroke-width="10" stroke-linecap="round"/>'
           f'<path d="M300 534 Q292 570 298 600 M300 534 Q310 568 306 596" fill="none" stroke="{GOLD}" stroke-width="6" stroke-linecap="round"/>'
           + star(232, 600, 14, GOLD, O) + star(368, 585, 11, GOLD, O) + star(250, 470, 9, GOLD, O) + star(352, 482, 12, GOLD, O) + star(300, 630, 8, GOLD, O)),
    upper=lambda S, E: limb(S, E, ROBE, O, 42),
    fore=lambda E, W: limb(E, lerp(E, W, .82), ROBE, O, 50) + f'<path d="M{W[0] - 25:g} {W[1] - 8:g} Q{W[0]:g} {W[1] + 2:g} {W[0] + 23:g} {W[1] - 10:g}" fill="none" stroke="{GOLD}" stroke-width="6" stroke-linecap="round"/>',
    hand_fill=SK, hand_open=lambda W: hand_mitten(W, SK, O), hand_fist=lambda W: hand_fist(W, SK, O), hand_point=lambda W: hand_point(W, SK, O),
    head_back=(f'<rect x="282" y="322" width="36" height="34" rx="8" fill="{SK}" {line(O)}/>'
               f'<circle cx="202" cy="248" r="18" fill="{SK}" {line(O)}/><circle cx="398" cy="248" r="18" fill="{SK}" {line(O)}/>'
               f'<circle cx="300" cy="238" r="100" fill="{SK}" {line(O)}/>'
               f'<path d="M206 258 Q212 330 248 382 Q280 424 300 474 Q320 424 352 382 Q388 330 394 258 Q368 296 334 300 Q300 290 266 300 Q232 296 206 258 Z" fill="{BEARD}" {line(O)}/>'
               f'<path d="M244 340 Q262 372 280 386 M356 340 Q338 372 320 386 M300 330 V420" fill="none" stroke="#c9cdd8" stroke-width="4" stroke-linecap="round"/>'
               # the hat
               f'<path d="M196 150 Q226 70 292 34 Q348 4 404 20 Q366 36 356 66 Q384 112 404 150 Z" fill="{ROBE}" {line(O)}/>'
               f'<ellipse cx="300" cy="152" rx="152" ry="26" fill="{ROBE_D}" {line(O)}/>'
               f'<path d="M206 142 Q300 120 394 142 L398 154 Q300 134 202 156 Z" fill="{GOLD}" {line(O, 4)}/>'
               + star(262, 96, 13, GOLD, O) + star(330, 64, 9, GOLD, O) + star(355, 118, 10, GOLD, O) + star(404, 20, 10, GOLD, O)),
    eye=(262, 222), eye_rx=19, eye_ry=21, iris='#4a7bd0', iris_r=10,
    brow_x=258, brow_y=186, brow_color=BEARD, brow_o=O, brow_w=11, brow_half=24,
    face_mid=(f'<circle cx="236" cy="266" r="15" fill="#f3a3a3" opacity=".6"/><circle cx="364" cy="266" r="15" fill="#f3a3a3" opacity=".6"/>'
              f'<ellipse cx="300" cy="262" rx="17" ry="15" fill="#e9a282" {line(O, 5)}/>'),
    mouth=(300, 324), mouth_s=.85, mouth_kw=dict(lip='#d98a8a'),
    head_front=(f'<path d="M300 296 Q280 286 260 294 Q242 304 248 314 Q266 302 300 306 Q334 302 352 314 Q358 304 340 294 Q320 286 300 296 Z" fill="{BEARD}" {line(O, 5)}/>'),
))

# ======================================================================== Captain Rosa, the pirate
O = '#231a1e'
SK = '#c98b62'
COAT, TRIM, SHIRT, HAIR, BOOT = '#b8312f', '#e2b13c', '#f3ead6', '#2a1b14', '#1f1a1e'
CHARS.append(C(
    id='rosa', name='Rosa', about='pirate captain', o=O, sx=208,
    description='Captain Rosa: a bold pirate captain with curly hair, a tricorn hat, a red coat with gold trim, a gold hoop earring and tall boots. Loud, fearless and always up for an adventure.',
    voice='Bold and brassy, a hearty laugh; quick when excited.',
    leg=(limb(HIP, (258, 702), '#4a3328', O, 32) +
         f'<path d="M238 648 H280 V712 H238 Z" fill="{BOOT}" {line(O)}/><path d="M232 646 H286 V664 H232 Z" fill="#3a3036" {line(O, 5)}/>'),
    foot=shoe(BOOT, O, 6, f'<rect x="266" y="736" width="18" height="8" fill="{BOOT}" {line(O, 4)}/>'),
    torso=(f'<rect x="222" y="350" width="156" height="226" rx="40" fill="{SHIRT}" {line(O)}/>'
           f'<path d="M286 372 L300 392 L314 372 M290 400 L310 412 M290 420 L310 432" fill="none" {line(O, 4)}/>'
           f'<path d="M210 350 Q202 470 196 628 L266 636 L274 470 L262 352 Z" fill="{COAT}" {line(O)}/>'
           f'<path d="M390 350 Q398 470 404 628 L334 636 L326 470 L338 352 Z" fill="{COAT}" {line(O)}/>'
           f'<path d="M262 356 L274 470 L266 632 M338 356 L326 470 L334 632" fill="none" stroke="{TRIM}" stroke-width="6" stroke-linecap="round"/>'
           f'<rect x="214" y="522" width="172" height="26" rx="5" fill="#5a3a22" {line(O, 5)}/>'
           f'<rect x="284" y="518" width="32" height="34" rx="5" fill="none" stroke="{TRIM}" stroke-width="7"/>'
           + ''.join(f'<circle cx="{xx}" cy="{yy}" r="6" fill="{TRIM}" {line(O, 3)}/>' for xx, yy in ((258, 420), (256, 470), (342, 420), (344, 470)))),
    upper=lambda S, E: limb(S, E, COAT, O, 34),
    fore=lambda E, W: limb(E, lerp(E, W, .8), COAT, O, 34) + limb(lerp(E, W, .76), lerp(E, W, .92), TRIM, O, 40),
    hand_fill=SK, hand_open=lambda W: hand_mitten(W, SK, O), hand_fist=lambda W: hand_fist(W, SK, O), hand_point=lambda W: hand_point(W, SK, O),
    head_back=(f'<rect x="282" y="322" width="36" height="34" rx="8" fill="{SK}" {line(O)}/>'
               + ''.join(f'<circle cx="{xx}" cy="{yy}" r="{r}" fill="{HAIR}" {line(O)}/>' for xx, yy, r in
                         ((300, 236, 118), (196, 300, 32), (404, 300, 32), (206, 342, 24), (394, 342, 24), (186, 254, 30), (414, 254, 30)))
               + f'<ellipse cx="300" cy="248" rx="96" ry="104" fill="{SK}" {line(O)}/>'
               f'<path d="M206 236 Q230 170 300 166 Q370 170 394 236 Q380 196 340 186 Q300 206 258 186 Q222 196 206 236 Z" fill="{HAIR}"/>'
               f'<circle cx="210" cy="300" r="11" fill="none" stroke="{TRIM}" stroke-width="5"/>'
               # the tricorn
               f'<path d="M146 176 Q300 118 454 176 Q428 126 384 100 Q300 34 216 100 Q172 126 146 176 Z" fill="#26232b" {line(O)}/>'
               f'<path d="M150 172 Q300 118 450 172" fill="none" stroke="{TRIM}" stroke-width="6" stroke-linecap="round"/>'
               f'<circle cx="300" cy="112" r="15" fill="#f4f1ea"/><circle cx="294" cy="110" r="3.5" fill="#26232b"/><circle cx="306" cy="110" r="3.5" fill="#26232b"/>'
               f'<path d="M282 134 L318 148 M318 134 L282 148" stroke="#f4f1ea" stroke-width="5" stroke-linecap="round"/>'),
    eye=(262, 236), eye_rx=20, eye_ry=23, iris='#6b3e1f', iris_r=11,
    brow_x=262, brow_y=202, brow_color=HAIR, brow_w=9,
    face_mid=(f'<path d="M296 254 Q306 274 292 280" fill="none" {line(O, 5)}/><circle cx="346" cy="288" r="3" fill="#5a2e1e"/>'
              f'<circle cx="236" cy="276" r="14" fill="#e07b6a" opacity=".45"/><circle cx="364" cy="276" r="14" fill="#e07b6a" opacity=".45"/>'),
    mouth=(300, 306), mouth_s=.9, mouth_kw=dict(lip='#a8443e'),
))

# ======================================================================== Mochi, the cat
O = '#3a2418'
FUR, FUR_D, WHITE, DENIM, SHIRT2 = '#f2a65a', '#d9823b', '#fff7ec', '#4a78c2', '#f7d154'
CHARS.append(C(
    id='mochi', name='Mochi', about='cat in overalls', o=O, sx=210, shadow=165,
    description='A ginger tabby cat in blue overalls and a yellow T-shirt, with big green eyes, whiskers and a stripy tail. Curious, playful and easily distracted.',
    voice='Light and playful, a little purr in it; quick and bouncy.',
    behind=(f'<path d="M338 570 Q438 604 446 524 Q452 462 414 444" fill="none" stroke="{O}" stroke-width="40" stroke-linecap="round"/>'
            f'<path d="M338 570 Q438 604 446 524 Q452 462 414 444" fill="none" stroke="{FUR}" stroke-width="28" stroke-linecap="round"/>'
            f'<path d="M424 590 L438 572 M444 540 L428 532 M440 494 L424 498" fill="none" stroke="{FUR_D}" stroke-width="8" stroke-linecap="round"/>'),
    leg=limb((258, 640), (258, 704), FUR, O, 30) + limb(HIP, (260, 636), DENIM, O, 38),
    foot=(f'<path d="M278 700 H232 A22 22 0 0 0 232 742 H278 A8 8 0 0 0 286 734 V708 A8 8 0 0 0 278 700 Z" fill="{WHITE}" {line(O)}/>'
          f'<path d="M232 726 V740 M248 726 V740" fill="none" {line(O, 3)}/>'),
    torso=(f'<rect x="216" y="350" width="168" height="200" rx="56" fill="{SHIRT2}" {line(O)}/>'
           f'<path d="M222 498 H378 V586 Q300 608 222 586 Z" fill="{DENIM}" {line(O)}/>'
           f'<rect x="246" y="420" width="108" height="96" rx="12" fill="{DENIM}" {line(O)}/>'
           f'<path d="M252 424 L232 362 M348 424 L368 362" fill="none" stroke="{O}" stroke-width="20" stroke-linecap="round"/>'
           f'<path d="M252 424 L232 362 M348 424 L368 362" fill="none" stroke="{DENIM}" stroke-width="10" stroke-linecap="round"/>'
           f'<circle cx="254" cy="428" r="7" fill="{SHIRT2}" {line(O, 3)}/><circle cx="346" cy="428" r="7" fill="{SHIRT2}" {line(O, 3)}/>'
           f'<path d="M278 448 H322 V480 Q300 492 278 480 Z" fill="#3f68ab" {line(O, 4)}/>'
           f'<path d="M300 474 Q290 462 293 456 Q298 452 300 458 Q302 452 307 456 Q310 462 300 474 Z" fill="#f08aa0"/>'),
    upper=lambda S, E: limb(S, E, FUR, O, 30) + limb(S, lerp(S, E, .4), SHIRT2, O, 42),
    fore=lambda E, W: limb(E, W, FUR, O, 30) + f'<path d="M{E[0] - 9:g} {E[1] + 30:g} L{E[0] + 9:g} {E[1] + 26:g} M{E[0] - 9:g} {E[1] + 52:g} L{E[0] + 9:g} {E[1] + 48:g}" fill="none" stroke="{FUR_D}" stroke-width="6" stroke-linecap="round"/>',
    hand_fill=WHITE, hand_open=lambda W: hand_paw(W, WHITE, O), hand_fist=lambda W: hand_fist(W, WHITE, O), hand_point=lambda W: hand_point(W, WHITE, O),
    head_back=(f'<rect x="282" y="322" width="36" height="34" rx="8" fill="{FUR}" {line(O)}/>'
               f'<path d="M200 196 L212 82 L288 146 Z" fill="{FUR}" {line(O)}/><path d="M216 172 L222 110 L266 148 Z" fill="#f3a7b5"/>'
               f'<path d="M400 196 L388 82 L312 146 Z" fill="{FUR}" {line(O)}/><path d="M384 172 L378 110 L334 148 Z" fill="#f3a7b5"/>'
               f'<path d="M180 250 Q176 140 300 132 Q424 140 420 250 Q424 300 396 326 L408 336 L380 336 Q340 352 300 352 Q260 352 220 336 L192 336 L204 326 Q176 300 180 250 Z" fill="{FUR}" {line(O)}/>'
               f'<path d="M282 140 L286 172 M300 136 V174 M318 140 L314 172" fill="none" stroke="{FUR_D}" stroke-width="8" stroke-linecap="round"/>'
               f'<path d="M186 230 L214 236 M184 252 L212 252 M414 230 L386 236 M416 252 L388 252" fill="none" stroke="{FUR_D}" stroke-width="7" stroke-linecap="round"/>'
               f'<ellipse cx="300" cy="292" rx="60" ry="42" fill="{WHITE}" {line(O, 4)}/>'),
    eye=(250, 228), eye_rx=27, eye_ry=31, iris='#3fae5d', iris_r=15, slit=True,
    brow_x=248, brow_y=186, brow_color=FUR_D, brow_w=7, brow_half=16,
    face_mid=(f'<path d="M290 266 H310 L300 278 Z" fill="#f08aa0" {line(O, 4)}/>'
              f'<path d="M244 282 L196 274 M244 292 L194 296 M356 282 L404 274 M356 292 L406 296" fill="none" {line(O, 3)}/>'
              f'<circle cx="226" cy="272" r="13" fill="#f3a7b5" opacity=".6"/><circle cx="374" cy="272" r="13" fill="#f3a7b5" opacity=".6"/>'),
    mouth=(300, 300), mouth_s=.7,
    mouth_kw=dict(rest=f'<path d="M278 290 Q289 304 300 292 Q311 304 322 290" fill="none" {line(O, 7)}/>'),
))

# ======================================================================== Dr. Ada Volt, the scientist
O = '#1f1a24'
SK = '#8d5a3b'
COATW, HAIR2, TEAL = '#f4f6f8', '#2b1d16', '#2a9d8f'
CHARS.append(C(
    id='ada', name='Ada', about='mad scientist', o=O, sx=208,
    description='Dr. Ada Volt: a brilliant, slightly frazzled scientist with a huge cloud of hair, brass goggles pushed up on her forehead, round glasses and a white lab coat with pens in the pocket. Excitable, fast-talking, full of ideas.',
    voice='Quick and excitable, crisp and clear; rising when she has an idea.',
    leg=limb(HIP, (258, 702), '#2f3542', O, 30),
    foot=shoe('#6b4226', O, 2),
    torso=(f'<rect x="226" y="350" width="148" height="250" rx="34" fill="{TEAL}" {line(O)}/>'
           f'<path d="M282 352 L300 384 L318 352" fill="#fff" {line(O, 4)}/>'
           f'<path d="M210 350 Q202 470 196 644 L272 644 L278 446 L262 352 Z" fill="{COATW}" {line(O)}/>'
           f'<path d="M390 350 Q398 470 404 644 L328 644 L322 446 L338 352 Z" fill="{COATW}" {line(O)}/>'
           f'<path d="M262 356 L246 410 L276 438 M338 356 L354 410 L324 438" fill="none" {line(O, 4)}/>'
           f'<rect x="216" y="462" width="40" height="44" rx="4" fill="{COATW}" {line(O, 4)}/>'
           f'<path d="M226 466 V446 M238 466 V440 M248 466 V450" fill="none" stroke-width="6" stroke-linecap="round" stroke="#3a6fd8"/>'
           f'<path d="M238 466 V440" fill="none" stroke-width="6" stroke-linecap="round" stroke="#d84a3a"/>'
           f'<rect x="340" y="462" width="44" height="22" rx="3" fill="#ffd166" {line(O, 3)}/>'
           f'<path d="M346 470 H376 M346 477 H368" fill="none" {line(O, 2)}/>'),
    upper=lambda S, E: limb(S, E, COATW, O, 34),
    fore=lambda E, W: limb(E, lerp(E, W, .86), COATW, O, 36) + limb(lerp(E, W, .74), lerp(E, W, .76), '#dfe4ea', O, 38),
    hand_fill=SK, hand_open=lambda W: hand_mitten(W, SK, O), hand_fist=lambda W: hand_fist(W, SK, O), hand_point=lambda W: hand_point(W, SK, O),
    head_back=(f'<rect x="282" y="322" width="36" height="34" rx="8" fill="{SK}" {line(O)}/>'
               + ''.join(f'<circle cx="{xx}" cy="{yy}" r="{r}" fill="{HAIR2}" {line(O)}/>' for xx, yy, r in
                         ((300, 212, 122), (184, 206, 50), (204, 138, 50), (262, 98, 50), (338, 98, 50), (396, 138, 50), (416, 206, 50), (190, 268, 40), (410, 268, 40)))
               + f'<path d="M340 90 Q372 96 392 124" fill="none" stroke="#e8e2dc" stroke-width="10" stroke-linecap="round"/>'
               f'<circle cx="208" cy="258" r="16" fill="{SK}" {line(O)}/><circle cx="392" cy="258" r="16" fill="{SK}" {line(O)}/>'
               f'<ellipse cx="300" cy="252" rx="92" ry="100" fill="{SK}" {line(O)}/>'
               f'<path d="M208 226 Q226 168 300 160 Q374 168 392 226 Q368 186 300 184 Q232 186 208 226 Z" fill="{HAIR2}"/>'
               # goggles up on the forehead
               f'<path d="M196 164 Q300 140 404 164" fill="none" stroke="#3b3b45" stroke-width="14" stroke-linecap="round"/>'
               f'<circle cx="262" cy="156" r="25" fill="#f2b544" stroke="#8a939b" stroke-width="8"/><circle cx="338" cy="156" r="25" fill="#f2b544" stroke="#8a939b" stroke-width="8"/>'
               f'<path d="M252 146 Q258 140 266 142 M328 146 Q334 140 342 142" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>'),
    eye=(262, 238), eye_rx=17, eye_ry=20, iris='#5a3418', iris_r=9,
    brow_x=262, brow_y=196, brow_color=HAIR2, brow_w=8,
    face_mid=(f'<path d="M296 256 Q306 276 290 282" fill="none" {line(O, 5)}/>'
              f'<circle cx="232" cy="280" r="13" fill="#c2573f" opacity=".4"/><circle cx="368" cy="280" r="13" fill="#c2573f" opacity=".4"/>'),
    mouth=(300, 306), mouth_s=.85, mouth_kw=dict(lip='#7a3328'),
    # round glasses over the eyes (the eyes look about inside them)
    head_front=(f'<circle cx="262" cy="238" r="31" fill="#cfe8ff" fill-opacity=".18" stroke="#3a3a3a" stroke-width="6"/>'
                f'<circle cx="338" cy="238" r="31" fill="#cfe8ff" fill-opacity=".18" stroke="#3a3a3a" stroke-width="6"/>'
                f'<path d="M293 236 Q300 230 307 236 M231 234 L210 228 M369 234 L390 228" fill="none" stroke="#3a3a3a" stroke-width="5" stroke-linecap="round"/>'),
))

# ======================================================================== Ember, the dragon
O = '#1f3326'
GRN, GRN_D, BELLY, CREAM, SPIKE = '#5bbf6a', '#3f9a58', '#f4dc8a', '#f4ecd0', '#f08a3c'
CHARS.append(C(
    id='ember', name='Ember', about='little dragon', o=O, sx=214, shadow=175,
    description='A small, round green dragon with stubby wings, cream horns, orange spikes and a pointy tail. Means well, sneezes sparks, very proud of being a dragon.',
    voice='Young and eager, a bit gravelly; big and dramatic when showing off.',
    behind=(f'<path d="M244 392 Q150 300 108 358 Q142 374 132 418 Q166 414 172 456 Q204 444 244 446 Z" fill="{GRN_D}" {line(O)}/>'
            f'<path d="M232 410 L134 362 M226 424 L140 416 M232 436 L174 452" fill="none" {line(O, 4)}/>'
            f'<path d="M356 392 Q450 300 492 358 Q458 374 468 418 Q434 414 428 456 Q396 444 356 446 Z" fill="{GRN_D}" {line(O)}/>'
            f'<path d="M368 410 L466 362 M374 424 L460 416 M368 436 L426 452" fill="none" {line(O, 4)}/>'
            f'<path d="M330 586 Q430 650 476 606 Q504 576 486 544" fill="none" stroke="{O}" stroke-width="44" stroke-linecap="round"/>'
            f'<path d="M330 586 Q430 650 476 606 Q504 576 486 544" fill="none" stroke="{GRN}" stroke-width="32" stroke-linecap="round"/>'
            f'<path d="M466 548 L488 500 L512 546 L488 536 Z" fill="{SPIKE}" {line(O)}/>'),
    leg=limb(HIP, (256, 700), GRN, O, 44),
    foot=(f'<path d="M280 696 H228 A24 24 0 0 0 228 744 H280 A8 8 0 0 0 288 736 V704 A8 8 0 0 0 280 696 Z" fill="{GRN}" {line(O)}/>'
          + ''.join(f'<path d="M{xx} 732 L{xx - 12} 742 L{xx} 744 Z" fill="{CREAM}" {line(O, 3)}/>' for xx in (214, 232, 250))),
    torso=(f'<path d="M216 360 Q192 470 214 584 Q300 628 386 584 Q408 470 384 360 Q300 330 216 360 Z" fill="{GRN}" {line(O)}/>'
           f'<path d="M252 380 Q232 480 252 584 Q300 606 348 584 Q368 480 348 380 Q300 366 252 380 Z" fill="{BELLY}" {line(O, 5)}/>'
           + ''.join(f'<path d="M{252 - (0 if i in (0, 4) else 10)} {y} Q300 {y + 12} {348 + (0 if i in (0, 4) else 10)} {y}" fill="none" stroke="#d9b968" stroke-width="5" stroke-linecap="round"/>' for i, y in enumerate((414, 456, 498, 540, 572)))),
    upper=lambda S, E: limb(S, E, GRN, O, 34),
    fore=lambda E, W: limb(E, W, GRN, O, 34),
    hand_fill=GRN, hand_open=lambda W: hand_claw(W, GRN, O, CREAM), hand_fist=lambda W: hand_fist(W, GRN, O), hand_point=lambda W: hand_point(W, GRN, O),
    head_back=(f'<rect x="280" y="320" width="40" height="36" rx="8" fill="{GRN}" {line(O)}/>'
               f'<path d="M230 166 Q196 116 206 66 Q236 110 266 150 Z" fill="{CREAM}" {line(O)}/>'
               f'<path d="M370 166 Q404 116 394 66 Q364 110 334 150 Z" fill="{CREAM}" {line(O)}/>'
               + ''.join(f'<path d="M{xx - 14} {yy + 14} L{xx} {yy - 18} L{xx + 14} {yy + 14} Z" fill="{SPIKE}" {line(O, 5)}/>' for xx, yy in ((300, 126), (268, 134), (332, 134)))
               + f'<path d="M188 232 Q186 136 300 130 Q414 136 412 232 Q416 296 382 334 Q300 364 218 334 Q184 296 188 232 Z" fill="{GRN}" {line(O)}/>'
               f'<ellipse cx="300" cy="290" rx="76" ry="48" fill="#86d493" {line(O, 5)}/>'
               f'<path d="M190 214 L164 196 L186 240 Z M410 214 L436 196 L414 240 Z" fill="{GRN}" {line(O, 5)}/>'),
    eye=(252, 206), eye_rx=27, eye_ry=29, iris='#f2c230', iris_r=15, slit=True,
    brow_x=250, brow_y=168, brow_color=GRN_D, brow_o=O, brow_w=12, brow_half=24,
    face_mid=(f'<ellipse cx="284" cy="268" rx="5" ry="7" fill="{O}"/><ellipse cx="316" cy="268" rx="5" ry="7" fill="{O}"/>'
              f'<circle cx="222" cy="272" r="14" fill="#f08a6a" opacity=".5"/><circle cx="378" cy="272" r="14" fill="#f08a6a" opacity=".5"/>'),
    mouth=(300, 306), mouth_s=.95,
    mouth_kw=dict(rest_extra=f'<path d="M318 303 L322 315 L326 302 Z" fill="#fff" {line(O, 3)}/>'),
))

# ======================================================================== Nova, the astronaut
O = '#202833'
SK = '#e9b48f'
SUIT, SUIT_D, ORNG, GLOVE = '#f3f5f8', '#c9ced6', '#f28c28', '#dfe3e8'
CHARS.append(C(
    id='nova', name='Nova', about='astronaut', o=O, sx=206, shadow=160,
    description='A cheerful astronaut in a white space suit with orange trim, a chest control panel, a big backpack and a round glass bubble helmet. Brave, curious and always a little out of breath with excitement.',
    voice='Bright, clear and enthusiastic; steady like a radio call when serious.',
    behind=(f'<rect x="194" y="352" width="212" height="214" rx="34" fill="{SUIT_D}" {line(O)}/>'
            f'<rect x="206" y="330" width="34" height="40" rx="10" fill="#9aa3ae" {line(O, 5)}/><rect x="360" y="330" width="34" height="40" rx="10" fill="#9aa3ae" {line(O, 5)}/>'),
    leg=limb(HIP, (258, 702), SUIT, O, 42) + f'<path d="M240 628 H278" stroke="{ORNG}" stroke-width="10" stroke-linecap="round"/>',
    foot=shoe('#8d96a3', O, 8, f'<path d="M222 742 H282" stroke="#5c6470" stroke-width="8"/>'),
    torso=(f'<rect x="212" y="350" width="176" height="252" rx="54" fill="{SUIT}" {line(O)}/>'
           f'<rect x="256" y="400" width="88" height="62" rx="10" fill="#4a5361" {line(O, 5)}/>'
           f'<circle cx="276" cy="420" r="7" fill="#e63946"/><circle cx="300" cy="420" r="7" fill="#ffd166"/><circle cx="324" cy="420" r="7" fill="#2ec4b6"/>'
           f'<rect x="270" y="438" width="60" height="10" rx="4" fill="#9ee6ff"/>'
           f'<rect x="216" y="530" width="168" height="22" rx="8" fill="{SUIT_D}" {line(O, 5)}/>'
           f'<circle cx="236" cy="380" r="14" fill="{ORNG}" {line(O, 4)}/>'
           f'<path d="M229 380 L236 372 L243 380 L236 388 Z" fill="#fff"/>'),
    upper=lambda S, E: limb(S, E, SUIT, O, 40),
    fore=lambda E, W: limb(E, W, SUIT, O, 40) + limb(lerp(E, W, .82), lerp(E, W, .9), ORNG, O, 44),
    hand_fill=GLOVE, hand_open=lambda W: hand_mitten(W, GLOVE, O), hand_fist=lambda W: hand_fist(W, GLOVE, O), hand_point=lambda W: hand_point(W, GLOVE, O),
    head_back=(f'<ellipse cx="300" cy="352" rx="78" ry="20" fill="{SUIT_D}" {line(O)}/>'
               f'<path d="M300 104 V80" {line(O, 5)}/><circle cx="300" cy="74" r="9" fill="{ORNG}" {line(O, 4)}/>'
               f'<circle cx="300" cy="234" r="130" fill="{SUIT}" {line(O)}/>'
               f'<circle cx="300" cy="234" r="110" fill="#bfe3f7" {line(O, 5)}/>'
               f'<rect x="282" y="316" width="36" height="30" rx="8" fill="{SK}"/>'
               f'<circle cx="222" cy="256" r="15" fill="{SK}" {line(O)}/><circle cx="378" cy="256" r="15" fill="{SK}" {line(O)}/>'
               f'<ellipse cx="300" cy="250" rx="80" ry="88" fill="{SK}" {line(O)}/>'
               f'<path d="M220 238 Q218 166 300 162 Q384 166 380 238 Q366 200 330 196 Q312 214 270 204 Q236 206 220 238 Z" fill="#3b2a20" {line(O, 4)}/>'),
    eye=(266, 240), eye_rx=17, eye_ry=20, iris='#3d6e9e', iris_r=9,
    brow_x=266, brow_y=208, brow_color='#3b2a20', brow_w=7, brow_half=18,
    face_mid=(f'<path d="M298 256 Q306 272 294 276" fill="none" {line(O, 4)}/>'
              + ''.join(f'<circle cx="{xx}" cy="{yy}" r="2.5" fill="#b9734f"/>' for xx, yy in ((246, 272), (256, 278), (240, 282), (354, 272), (344, 278), (360, 282)))),
    mouth=(300, 300), mouth_s=.78,
    # the glass: a sheen over the face, and a highlight
    head_front=(f'<circle cx="300" cy="234" r="110" fill="#ffffff" fill-opacity=".1"/>'
                f'<path d="M218 176 Q246 140 292 132" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" opacity=".75"/>'
                f'<path d="M206 214 Q208 200 214 190" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" opacity=".6"/>'),
))

# ======================================================================== Chef Basil
O = '#2b1d16'
SK = '#f0c39b'
WHT, RED, MUST = '#fbfbf8', '#d7263d', '#5a3520'
CHARS.append(C(
    id='basil', name='Basil', about='jolly chef', o=O, sx=202, shadow=165,
    defs='<pattern id="basil-check" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#f4f1ea"/><rect width="8" height="8" fill="#2b2b2b"/><rect x="8" y="8" width="8" height="8" fill="#2b2b2b"/></pattern>',
    description='Chef Basil: a round, jolly chef in a tall white toque and a double-breasted jacket, with a red neckerchief, a magnificent curly moustache and checked trousers. Loves food, loves people, waves his hands when he talks.',
    voice='Rich, round and jolly; expressive, with big rolling enthusiasm.',
    leg=(f'<path d="M262 575 L258 702" fill="none" stroke="{O}" stroke-width="40" stroke-linecap="round"/>'
         f'<path d="M262 575 L258 702" fill="none" stroke="url(#basil-check)" stroke-width="28" stroke-linecap="round"/>'),
    foot=shoe('#1f1a1e', O, 4),
    torso=(f'<path d="M206 360 Q176 476 206 594 Q300 630 394 594 Q424 476 394 360 Q300 334 206 360 Z" fill="{WHT}" {line(O)}/>'
           + ''.join(f'<circle cx="{xx}" cy="{yy}" r="7" fill="#c9c2b8" {line(O, 3)}/>' for xx in (272, 328) for yy in (430, 484, 538))
           + f'<path d="M300 400 V600" fill="none" stroke="#dcd6cc" stroke-width="4"/>'
           f'<path d="M254 352 H346 L300 404 Z" fill="{RED}" {line(O, 5)}/><circle cx="300" cy="372" r="10" fill="{RED}" {line(O, 4)}/>'),
    upper=lambda S, E: limb(S, E, WHT, O, 38),
    fore=lambda E, W: limb(E, W, WHT, O, 38) + limb(lerp(E, W, .74), lerp(E, W, .8), '#e8e2d8', O, 42),
    hand_fill=SK, hand_open=lambda W: hand_mitten(W, SK, O), hand_fist=lambda W: hand_fist(W, SK, O), hand_point=lambda W: hand_point(W, SK, O),
    head_back=(f'<rect x="282" y="322" width="36" height="34" rx="8" fill="{SK}" {line(O)}/>'
               f'<circle cx="200" cy="252" r="18" fill="{SK}" {line(O)}/><circle cx="400" cy="252" r="18" fill="{SK}" {line(O)}/>'
               f'<circle cx="300" cy="246" r="102" fill="{SK}" {line(O)}/>'
               f'<path d="M204 226 Q206 266 220 286 Q214 250 222 224 Z M396 226 Q394 266 380 286 Q386 250 378 224 Z" fill="{MUST}"/>'
               # the toque
               + ''.join(f'<circle cx="{xx}" cy="{yy}" r="{r}" fill="{WHT}" {line(O)}/>' for xx, yy, r in ((238, 104, 44), (362, 104, 44), (300, 74, 54), (270, 118, 40), (330, 118, 40)))
               + f'<rect x="214" y="122" width="172" height="52" rx="10" fill="{WHT}" {line(O)}/>'
               f'<path d="M244 132 V166 M272 132 V166 M300 132 V166 M328 132 V166 M356 132 V166" fill="none" stroke="#dcd6cc" stroke-width="4"/>'),
    eye=(264, 222), eye_rx=17, eye_ry=19, iris='#4a2c1a', iris_r=9,
    brow_x=262, brow_y=190, brow_color=MUST, brow_w=10, brow_half=22,
    face_mid=(f'<circle cx="228" cy="268" r="20" fill="#ee8a7a" opacity=".55"/><circle cx="372" cy="268" r="20" fill="#ee8a7a" opacity=".55"/>'
              f'<ellipse cx="300" cy="260" rx="19" ry="16" fill="#e89a7c" {line(O, 5)}/>'),
    mouth=(300, 324), mouth_s=.85, mouth_kw=dict(lip='#c4615a'),
    head_front=(f'<path d="M300 296 Q276 284 250 292 Q224 300 222 282 Q210 296 222 310 Q240 320 300 306 Q360 320 378 310 Q390 296 378 282 Q376 300 350 292 Q324 284 300 296 Z" fill="{MUST}" {line(O, 5)}/>'),
))


def manifest(c):
    return {
        'format': 'edgar-puppet', 'formatVersion': 1, 'id': c.id, 'name': c.name, 'rig': 'cutout', 'about': c.about,
        'description': c.description, 'author': 'PuppetMaster', 'license': 'CC0-1.0', 'version': '1.0.0',
        'defaults': {'scale': 0.85, 'hue': 0, 'voice': {'elevenVoice': '', 'model': '', 'description': c.voice}},
    }


os.makedirs(OUT, exist_ok=True)
for c in CHARS:
    d = os.path.join(OUT, c.id)
    os.makedirs(d, exist_ok=True)
    open(os.path.join(d, 'puppet.svg'), 'w').write(build(c))
    open(os.path.join(d, 'puppet.json'), 'w').write(json.dumps(manifest(c), indent=2) + '\n')
    print(c.id, os.path.getsize(os.path.join(d, 'puppet.svg')))
