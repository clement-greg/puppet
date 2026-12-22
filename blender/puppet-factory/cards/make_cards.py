# The four steampunk cards: hanging brass plaques with an icon in a porthole and turning gears → card-*.svg (400 × 560: the top 160 is chain)
import json, math, os
D = os.path.dirname(os.path.abspath(__file__)); L = json.load(open(os.path.join(D, 'letters.json'))); pi = math.pi
def gear(x, y, r, n, fill='url(#br)', hole='#3a2413', spin=0, spokes=5, st='#4a2d12', sw=2):
    p = []; d = r*.17
    for i in range(n):
        for k, q in ((-.3, r-d), (-.17, r), (.17, r), (.3, r-d)): a = 2*pi*(i+k)/n; p.append(f'{q*math.cos(a):.1f} {q*math.sin(a):.1f}')
    ho = ''.join(f'<circle cx="{r*.5*math.cos(2*pi*i/spokes):.1f}" cy="{r*.5*math.sin(2*pi*i/spokes):.1f}" r="{r*.17:.1f}" fill="{hole}" stroke="{st}" stroke-width="{sw*.6}"/>' for i in range(spokes))
    c = f' class="{"cw" if spin > 0 else "ccw"}" style="animation-duration:{abs(spin)}s"' if spin else ''
    return f'<g transform="translate({x} {y})"><g{c}><path d="M{"L".join(p)}Z" fill="{fill}" stroke="{st}" stroke-width="{sw}" stroke-linejoin="round"/>{ho}<circle r="{r*.2:.1f}" fill="url(#cu)" stroke="{st}" stroke-width="{sw*.8}"/></g></g>'
riv = lambda x, y, r=6: f'<circle cx="{x}" cy="{y}" r="{r}" fill="url(#rv)" stroke="#4a2d12" stroke-width="1.5"/>'
INK = '#4a2d12'
def words(lines, y0, size, gap):
    o = ''
    for i, s in enumerate(lines): l = L[s]; k = size/100; o += f'<path transform="translate({200-k*(l["x0"]+l["x1"])/2:.1f} {y0+i*gap}) scale({k})" d="{l["d"]}" fill="#2c1a0b" stroke="#2c1a0b" stroke-width="3.2"/>'
    return o
line = lambda x1, y1, x2, y2, c=INK, w=2.5, x='': f'<path d="M{x1} {y1}L{x2+.6*(x1 == x2)} {y2+.6*(y1 == y2)}" stroke="{c}" stroke-width="{w}" stroke-linecap="round" fill="none" {x}/>'
# ---- icons, about 0,0: ±140 across, ±100 down ----
def puppet():
    o = line(-62, -88, 62, -88, 'url(#cu)', 11)+line(-62, -88, 62, -88, '#7a4320', 1.5)+line(0, -100, 0, -72, 'url(#br)', 10)+riv(-62, -88, 5)+riv(62, -88, 5)+gear(0, -88, 15, 9, hole='#5a3818', spokes=4, sw=1.5)
    o += '<g class="sway">'
    for a, b, c, d in ((-62, -86, -62, -2), (62, -86, 64, -22), (0, -76, 0, -58), (-34, -86, -24, 62), (34, -86, 26, 60)): o += line(a, b, c, d, '#f7e3b0', 1.6)
    J = lambda x, y, r=6: riv(x, y, r)
    part = lambda x1, y1, x2, y2, w, f: f'<path d="M{x1} {y1}L{x2} {y2}" stroke="{INK}" stroke-width="{w+4}" stroke-linecap="round"/><path d="M{x1} {y1}L{x2} {y2}" stroke="{f}" stroke-width="{w}" stroke-linecap="round"/>'
    O, S = '#e8742f', '#f2b98c'
    o += part(-10, 40, -20, 66, 13, O)+part(-20, 66, -24, 90, 12, O)+part(10, 40, 19, 66, 13, O)+part(19, 66, 26, 90, 12, O)+part(-24, 92, -34, 94, 9, '#2f3238')+part(26, 92, 36, 94, 9, '#2f3238')
    o += part(-22, -10, -44, 10, 11, O)+part(-44, 10, -62, -4, 10, O)+part(22, -10, 46, -2, 11, O)+part(46, -2, 63, -24, 10, O)
    o += f'<circle cx="-64" cy="-7" r="7.5" fill="{S}" stroke="{INK}" stroke-width="2.4"/><circle cx="65" cy="-28" r="7.5" fill="{S}" stroke="{INK}" stroke-width="2.4"/>'
    o += f'<path d="M-24 -18Q0 -26 24 -18L19 42Q0 50 -19 42Z" fill="{O}" stroke="{INK}" stroke-width="2.6"/>'+gear(0, 12, 13, 8, hole=O, spokes=3, sw=1.4)
    o += f'<circle cy="-40" r="21" fill="{S}" stroke="{INK}" stroke-width="2.6"/><path d="M-21 -43Q-19 -65 0 -64Q19 -65 21 -43Q8 -54 -21 -43Z" fill="#5a3a22" stroke="{INK}" stroke-width="2"/><circle cx="-7" cy="-40" r="7" fill="#dff6ff" stroke="#b07a2a" stroke-width="3"/><circle cx="9" cy="-40" r="7" fill="#dff6ff" stroke="#b07a2a" stroke-width="3"/><circle cx="-6" cy="-39" r="2.4" fill="#111"/><circle cx="10" cy="-39" r="2.4" fill="#111"/><path d="M-7 -28Q1 -21 9 -28" stroke="{INK}" stroke-width="2.4" fill="none" stroke-linecap="round"/>'
    for x, y in ((-10, 40), (10, 40), (-20, 66), (19, 66), (-22, -10), (22, -10), (-44, 10), (46, -2)): o += J(x, y, 4.6)
    return o+'</g>'
def graphs():
    o = ''.join(line(-104, y, 60, y, '#7c5b34', 1.5, 'stroke-dasharray="3 6"') for y in (-55, -15, 25))
    for i, (x, h, c) in enumerate(((-84, 50, '#7dffb0'), (-46, 82, '#ffd27a'), (-8, 66, '#ff9a5a'), (30, 118, '#7ee0ff'))):   # glass tubes in brass collars
        o += f'<rect x="{x-14}" y="{66-h-10}" width="28" height="{h+14}" rx="12" fill="#1c2a2c" stroke="url(#br)" stroke-width="3"/><g class="rise" style="animation-delay:{-i*.7}s"><rect x="{x-9}" y="{66-h}" width="18" height="{h}" rx="7" fill="{c}"/></g><rect x="{x-5}" y="{66-h+6}" width="4" height="{h-16}" rx="2" fill="#fff" opacity=".55"/><rect x="{x-18}" y="60" width="36" height="13" rx="3" fill="url(#cu)" stroke="{INK}" stroke-width="2"/>'
    o += f'<path d="M-112 -78V80H66" stroke="{INK}" stroke-width="12" fill="none" stroke-linejoin="round" stroke-linecap="round"/><path d="M-112 -78V80H66" stroke="url(#br)" stroke-width="8" fill="none" stroke-linejoin="round" stroke-linecap="round"/>'+riv(-112, -78, 7)+riv(66, 80, 7)+riv(-112, 80, 8)
    w = lambda a, b, c: (lambda A, B: f'<path d="M0 0L{32*math.cos(A):.1f} {32*math.sin(A):.1f}A32 32 0 {1 if b-a > 180 else 0} 1 {32*math.cos(B):.1f} {32*math.sin(B):.1f}Z" fill="{c}" stroke="{INK}" stroke-width="1.6"/>')(math.radians(a), math.radians(b))
    return o+f'<g transform="translate(93 -38)"><circle r="42" fill="url(#br)" stroke="{INK}" stroke-width="2.5"/>'+w(-90, 60, '#e8742f')+w(60, 170, '#3f9f94')+w(170, 270, '#f4d27a')+riv(0, 0, 6)+''.join(riv(round(37*math.cos(k*pi/3), 1), round(37*math.sin(k*pi/3), 1), 2.6) for k in range(6))+f'<path d="M0 42V70" stroke="{INK}" stroke-width="10"/><path d="M0 42L.6 72" stroke="url(#cu)" stroke-width="6"/></g>'
def slides():
    o = f'<rect x="-104" y="-98" width="208" height="15" rx="7" fill="url(#cu)" stroke="{INK}" stroke-width="2.5"/>'+riv(-104, -90, 8)+riv(104, -90, 8)
    o += line(-40, 44, -66, 94, INK, 11)+line(-40, 44, -66, 94, 'url(#br)', 7)+line(40, 44, 66, 94, INK, 11)+line(40, 44, 66, 94, 'url(#br)', 7)+line(0, 44, 0, 90, INK, 10)+line(0, 44, 0, 90, 'url(#br)', 6)
    o += f'<rect x="-94" y="-83" width="188" height="124" fill="#fbf0d2" stroke="{INK}" stroke-width="3"/><rect x="-98" y="36" width="196" height="13" rx="4" fill="url(#br)" stroke="{INK}" stroke-width="2.5"/><rect x="-80" y="-70" width="104" height="11" rx="3" fill="#8e2f24"/>'
    for i in range(3): o += gear(-73, -40+i*25, 8, 8, hole='#fbf0d2', spokes=3, sw=1.2)+f'<rect x="-58" y="{-44+i*25}" width="{(74, 58, 68)[i]}" height="7" rx="3" fill="#6b4a2a"/>'
    return o+f'<circle cx="56" cy="-20" r="30" fill="url(#cu)" stroke="{INK}" stroke-width="2.5"/><circle cx="56" cy="-20" r="22" fill="#16302f" stroke="url(#br)" stroke-width="3"/><path class="glow" d="M49 -32L69 -20L49 -8Z" fill="#ffd27a"/>'
def cube():
    s = 70; c, h = s*math.cos(pi/6), s/2; T, U, V = f'0 {-s-4}', f'{c:.1f} {-h-4}', f'{-c:.1f} {-h-4}'
    f = lambda pts, fill: f'<path d="M{"L".join(pts)}Z" fill="{fill}" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/>'
    o = f([T, U, '0 -4', V], '#f2c766')+f([V, '0 -4', f'0 {s-4}', f'{-c:.1f} {h-4}'], '#c06a38')+f([U, '0 -4', f'0 {s-4}', f'{c:.1f} {h-4}'], '#8a4526')
    at = lambda m, g: f'<g transform="matrix({" ".join(f"{q:.3f}" for q in m)})">{g}</g>'; k = c/s
    o += at((k, .5, 0, 1, -c/2, -4+h/2), gear(0, 0, 25, 11, hole='#7a3d1f', spin=9)+''.join(riv(x, y, 4) for x in (-28, 28) for y in (-28, 28)))+at((k, -.5, 0, 1, c/2, -4+h/2), gear(0, 0, 25, 11, hole='#5a2a15', spin=-9)+''.join(riv(x, y, 4) for x in (-28, 28) for y in (-28, 28)))+at((k, .5, -k, .5, 0, -h-4), gear(0, 0, 25, 11, fill='url(#cu)', hole='#c9963a', spin=9)+''.join(riv(x, y, 4) for x in (-28, 28) for y in (-28, 28)))
    def ax(x1, y1, x2, y2, col): a = math.atan2(y2-y1, x2-x1); q = [(x2+11*math.cos(a+b), y2+11*math.sin(a+b)) for b in (0, 2.3, -2.3)]; return line(x1, y1, x2, y2, INK, 8)+line(x1, y1, x2, y2, col, 5)+f'<path d="M{"L".join(f"{u:.1f} {v:.1f}" for u, v in q)}Z" fill="{col}" stroke="{INK}" stroke-width="2"/>'
    return '<g transform="translate(0 4) scale(1.12)">'+ax(0, -s-4, 0, -92, '#7ee0ff')+ax(-c, h-4, -c-34, h+16, '#7dffb0')+ax(c, h-4, c+34, h+16, '#ff9a5a')+o+'</g>'
def chain(x):
    o = ''
    for i in range(6): y = 10+i*27; o += f'<ellipse cx="{x}" cy="{y}" rx="8" ry="15" fill="none" stroke="{INK}" stroke-width="8"/><ellipse cx="{x}" cy="{y}" rx="8" ry="15" fill="none" stroke="#c98f3a" stroke-width="4.5"/>' if i % 2 == 0 else f'<path d="M{x} {y-13}V{y+13}" stroke="{INK}" stroke-width="9" stroke-linecap="round"/><path d="M{x} {y-13}V{y+13}" stroke="#e0b060" stroke-width="5" stroke-linecap="round"/>'
    return o
def card(name, icon, lines):
    g = lambda i, a, b, c, r=False: f'<{"radial" if r else "linear"}Gradient id="{i}" '+('cx=".35" cy=".3" r=".8">' if r else 'x1="0" y1="0" x2="1" y2="1">')+f'<stop offset="0" stop-color="{a}"/><stop offset=".5" stop-color="{b}"/><stop offset="1" stop-color="{c}"/></{"radial" if r else "linear"}Gradient>'
    s = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 560" width="800" height="1120"><style>.cw{{animation:r 12s linear infinite}}.ccw{{animation:r 12s linear infinite reverse}}@keyframes r{{to{{transform:rotate(360deg)}}}}.sway{{animation:s 2.4s ease-in-out infinite alternate;transform-origin:0 -88px}}@keyframes s{{from{{transform:rotate(-3.5deg)}}to{{transform:rotate(3.5deg)}}}}.rise{{animation:b 2.2s ease-in-out infinite alternate}}@keyframes b{{to{{transform:translateY(9px)}}}}.glow{{animation:g 1.2s ease-in-out infinite alternate}}@keyframes g{{from{{opacity:.6}}}}</style><defs>'
    s += g('br', '#ffe39a', '#cf9a3e', '#7d5118')+g('cu', '#f0a46c', '#b8622f', '#6b3216')+g('rv', '#fff0bd', '#cf9a3e', '#6b4414', True)+g('pa', '#fff6dc', '#f1dfb2', '#d9bd84')+g('ir', '#46433f', '#2b2724', '#191512')+'<radialGradient id="po" cx=".5" cy=".45" r=".75"><stop offset="0" stop-color="#8a6238"/><stop offset=".6" stop-color="#4d3219"/><stop offset="1" stop-color="#26170b"/></radialGradient></defs>'
    s += chain(92)+chain(308)+gear(30, 190, 28, 12, spin=14)+gear(372, 528, 27, 12, spin=-14)+gear(370, 192, 22, 10, fill='url(#cu)', spin=-10)
    s += f'<rect x="16" y="166" width="368" height="380" rx="26" fill="#1a0f06" opacity=".45" transform="translate(0 6)"/><rect x="16" y="164" width="368" height="380" rx="26" fill="url(#br)" stroke="{INK}" stroke-width="4"/><rect x="29" y="177" width="342" height="354" rx="17" fill="url(#ir)" stroke="{INK}" stroke-width="3"/>'
    s += f'<rect x="42" y="190" width="316" height="222" rx="14" fill="url(#po)" stroke="url(#br)" stroke-width="5"/><path d="M56 204H344" stroke="#fff" stroke-width="3" opacity=".12" stroke-linecap="round"/><g transform="translate(200 301)">{icon}</g>'
    s += f'<rect x="42" y="421" width="316" height="100" rx="9" fill="url(#pa)" stroke="{INK}" stroke-width="3"/><rect x="48" y="427" width="304" height="88" rx="5" fill="none" stroke="#a97c3a" stroke-width="1.5"/>'
    s += words(lines, 463, 39, 40)+''.join(riv(x, y, 7) for x in (92, 308) for y in (171,))+''.join(riv(x, y, 5.5) for x in (22.5, 377.5) for y in (260, 355, 450))+''.join(riv(x, 537.5, 5.5) for x in (90, 200, 310))+'</svg>'
    open(os.path.join(D, f'card-{name}.svg'), 'w').write(s); print(name, len(s))
card('2d-puppets', puppet(), ['Support for', '2D puppets']); card('graphs', graphs(), ['Support for', 'Graphs']); card('presentation', slides(), ['Powerpoint like', 'presentation']); card('3d', cube(), ['Rich 3D', 'support'])
