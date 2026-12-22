# Builds the steampunk puppet factory: a static set with its lighting baked into textures (unlit), and moving parts (lit live), looping every 8 s.
# Run: Blender --background --factory-startup --python build_factory.py [-- quick]   → factory.glb, factory.blend, bounds.json
# x right, y away from the audience, z up, in metres; the stage is 16 m wide at y = 0.
import bpy, bmesh, math, random, os, sys, json, struct
import numpy as np
from mathutils import Matrix, Vector, Quaternion
OUT = os.path.dirname(os.path.abspath(__file__)); QUICK = 'quick' in sys.argv
random.seed(5); R = random.uniform; pi = math.pi
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; col = sc.collection
T = lambda x, y, z: Matrix.Translation((x, y, z))
RX, RY, RZ = [lambda d, a=a: Matrix.Rotation(math.radians(d), 4, a) for a in 'XYZ']
ALONGX, FRONT = RY(90), RX(90)          # a lathe's axis: along x; towards the audience (its top at -y)
CAM = Vector((0, -22, 4.7))
def lin(h): return [((v+.055)/1.055)**2.4 if v > .04045 else v/12.92 for v in (int(h[i:i+2], 16)/255 for i in (1, 3, 5))]

# ---------- materials ----------
def newmat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; return m, m.node_tree, next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
def rich(name, a, b, metal=0, rough=.5, scale=1.5, grime='#0d0906', bump=.15, wood=False, brick=None):
    """A baked material: two colours mottled together, grime in the corners, worn edges."""
    m, nt, p = newmat(name); N, L = nt.nodes, nt.links; g = N.new('ShaderNodeNewGeometry'); mp = N.new('ShaderNodeMapping'); L.new(g.outputs['Position'], mp.inputs[0])
    if wood: mp.inputs['Scale'].default_value = wood
    no = N.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = scale; no.inputs['Detail'].default_value = 8; no.inputs['Roughness'].default_value = .65; L.new(mp.outputs[0], no.inputs['Vector'])
    def mix(f, x, y):
        k = N.new('ShaderNodeMix'); k.data_type = 'RGBA'; i = [s for s in k.inputs if s.enabled]; L.new(f, i[0]) if not isinstance(f, float) else setattr(i[0], 'default_value', f)
        for s, v in ((i[1], x), (i[2], y)): L.new(v, s) if hasattr(v, 'links') else setattr(s, 'default_value', (*lin(v), 1))
        return next(o for o in k.outputs if o.enabled)
    def ramp(f, lo, hi):
        r = N.new('ShaderNodeMapRange'); L.new(f, r.inputs[0]); r.inputs[1].default_value = lo; r.inputs[2].default_value = hi; return r.outputs[0]
    c = mix(ramp(no.outputs[0], .35, .65), a, b); h = no.outputs[0]
    if brick:
        sw = N.new('ShaderNodeSeparateXYZ'); L.new(g.outputs['Position'], sw.inputs[0]); cb = N.new('ShaderNodeCombineXYZ'); L.new(sw.outputs[0], cb.inputs[0]); L.new(sw.outputs[brick['v']], cb.inputs[1])
        bt = N.new('ShaderNodeTexBrick'); L.new(cb.outputs[0], bt.inputs['Vector']); bt.inputs['Scale'].default_value = 1; bt.inputs['Brick Width'].default_value = brick['w']; bt.inputs['Row Height'].default_value = brick['h']; bt.inputs['Mortar Size'].default_value = brick['m']; bt.inputs['Mortar Smooth'].default_value = .3
        bt.inputs['Color1'].default_value = (*lin(a), 1); bt.inputs['Color2'].default_value = (*lin(b), 1); bt.inputs['Mortar'].default_value = (*lin(grime), 1)
        k = N.new('ShaderNodeMix'); k.data_type = 'RGBA'; k.blend_type = 'MULTIPLY'; i = [s for s in k.inputs if s.enabled]; i[0].default_value = .7; L.new(bt.outputs[0], i[1]); L.new(ramp(no.outputs[0], .2, .7), i[2]); c = next(o for o in k.outputs if o.enabled)
        inv = N.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1; L.new(bt.outputs[1], inv.inputs[1]); h = inv.outputs[0]
    ao = N.new('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = .35; ao.samples = 8; c = mix(ramp(ao.outputs['AO'], .25, .85), grime, c)
    if metal:   # bright worn edges
        bv = N.new('ShaderNodeBevel'); bv.inputs[0].default_value = .035; d = N.new('ShaderNodeVectorMath'); d.operation = 'DOT_PRODUCT'; L.new(bv.outputs[0], d.inputs[0]); L.new(g.outputs['True Normal'], d.inputs[1]); c = mix(ramp(d.outputs['Value'], .995, .90), c, '#f0c98a' if a != IRON else '#8a8f94')
    L.new(c, p.inputs['Base Color']); p.inputs['Metallic'].default_value = metal; p.inputs['Roughness'].default_value = rough
    bm = N.new('ShaderNodeBump'); bm.inputs['Strength'].default_value = bump*2; bm.inputs['Distance'].default_value = .03; L.new(h, bm.inputs['Height']); L.new(bm.outputs[0], p.inputs['Normal'])
    return m
def glowmat(name, c, s):
    m, nt, p = newmat(name); p.inputs['Base Color'].default_value = (0, 0, 0, 1); p.inputs['Emission Color'].default_value = (*lin(c), 1); p.inputs['Emission Strength'].default_value = s; return m
IRON = '#33363b'
S = {  # static, baked
 'iron': rich('iron', IRON, '#22252b', .35, .5), 'copper': rich('copper', '#c8703c', '#96482a', .4, .38, 1.1), 'brass': rich('brass', '#d9a441', '#a87424', .4, .35), 'verd': rich('verd', '#3f7f74', '#2b5a57', .2, .5),
 'brick': rich('brick', '#7c3f2f', '#5b2d27', 0, .9, 2, '#1c1210', .3, brick=dict(v=2, w=.62, h=.23, m=.022)), 'floor': rich('floor', '#6b533f', '#4e3b2e', 0, .6, 2, '#140d09', .25, brick=dict(v=1, w=3.4, h=.62, m=.02)),
 'wood': rich('wood', '#8a5a34', '#5f3b22', 0, .6, 3, wood=(1, 1, 9)), 'cream': rich('cream', '#f4e6c4', '#e2cd9c', 0, .5), 'ink': rich('ink', '#1b1512', '#120e0c', 0, .6),
 'sky': None, 'fire': glowmat('fire', '#ff6a14', 2.2), 'lamp': glowmat('lamp', '#ffd08a', 8), 'tube': glowmat('tube', '#4dff9a', 1.1)}
def dusk():   # what the windows look out on: a smoky evening sky, amber low down, teal above
    m, nt, p = newmat('sky'); N, L = nt.nodes, nt.links; g = N.new('ShaderNodeNewGeometry'); s = N.new('ShaderNodeSeparateXYZ'); L.new(g.outputs['Position'], s.inputs[0]); no = N.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = .55; no.inputs['Detail'].default_value = 6; mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.6, 1, 2.2); L.new(g.outputs['Position'], mp.inputs[0]); L.new(mp.outputs[0], no.inputs['Vector'])
    a = N.new('ShaderNodeMath'); a.operation = 'MULTIPLY_ADD'; L.new(no.outputs[0], a.inputs[0]); a.inputs[1].default_value = 3.2; L.new(s.outputs[2], a.inputs[2]); k = N.new('ShaderNodeMapRange'); L.new(a.outputs[0], k.inputs[0]); k.inputs[1].default_value = 3.6; k.inputs[2].default_value = 10.6; c = N.new('ShaderNodeValToRGB'); L.new(k.outputs[0], c.inputs[0]); e = c.color_ramp.elements
    e[0].color = (*lin('#e09a55'), 1); e[1].color = (*lin('#24505c'), 1); q = e.new(.35); q.color = (*lin('#b9896a'), 1); q = e.new(.6); q.color = (*lin('#54868a'), 1)
    L.new(c.outputs[0], p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = .62; p.inputs['Base Color'].default_value = (0, 0, 0, 1); return m
S['sky'] = dusk()
def flat(name, c, metal=0, rough=.5, glow=0):
    m, nt, p = newmat(name)
    if glow: p.inputs['Base Color'].default_value = (0, 0, 0, 1); p.inputs['Emission Color'].default_value = (*lin(c), 1); p.inputs['Emission Strength'].default_value = glow
    else: p.inputs['Base Color'].default_value = (*lin(c), 1)
    p.inputs['Metallic'].default_value = metal; p.inputs['Roughness'].default_value = rough; return m
D = {}
def dm(c, metal=0, rough=.5, glow=0):
    k = (c, metal, rough, glow)
    if k not in D: D[k] = flat('d'+c[1:]+('g' if glow else ''), *k)
    return D[k]
BRASS, COPPER, STEEL, DARK = dm('#d9a441', .3, .35), dm('#c06a38', .3, .4), dm('#8d949c', .35, .35), dm('#2f3238', .3, .5)

# ---------- shapes ----------
static = []
cur = None   # the moving part being built: list of (bm, material)
def put(bm, M, mat, smooth=False):
    bm.transform(M)
    if smooth: [setattr(f, 'smooth', True) for f in bm.faces]
    m = S[mat] if isinstance(mat, str) else mat; me = bpy.data.meshes.new('m'); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.materials.append(m)
    o = bpy.data.objects.new('o', me); col.objects.link(o); (static if cur is None else cur).append(o); return o
def bev(bm, w, seg=2, ang=35):
    es = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(ang)]
    if es and w: bmesh.ops.bevel(bm, geom=es, offset=w, segments=seg, affect='EDGES', profile=.5, clamp_overlap=True)
def box(x0, x1, y0, y1, z0, z1, mat, b=.03, M=Matrix()):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); s = Vector((x1-x0, y1-y0, z1-z0)); c = Vector((x0+x1, y0+y1, z0+z1))/2
    for v in bm.verts: v.co = Vector([v.co[i]*s[i] for i in range(3)])+c
    bev(bm, min(b, .3*min(s))); return put(bm, M, mat)
def lathe(prof, M, mat, n=32, b=0):
    bm = bmesh.new(); rs = [[bm.verts.new((max(r, 1e-4)*math.cos(2*pi*i/n), max(r, 1e-4)*math.sin(2*pi*i/n), z)) for i in range(n)] for r, z in prof]
    for a, c in zip(rs, rs[1:]):
        for i in range(n): bm.faces.new((a[i], a[(i+1) % n], c[(i+1) % n], c[i]))
    bm.faces.new(rs[0][::-1]); bm.faces.new(rs[-1]); bev(bm, b)
    for f in bm.faces: f.smooth = len(f.verts) == 4
    return put(bm, M, mat)
cyl = lambda r, h, M, mat, n=28, b=.02: lathe([(r, 0), (r, h)], M, mat, n, b)
def ball(r, M, mat, sub=3):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1); s = r if hasattr(r, '__len__') else (r,)*3
    for v in bm.verts: v.co = Vector([v.co[i]*s[i] for i in range(3)])
    return put(bm, M, mat, True)
def rivet(p, d, mat='brass', r=.045):
    q = Vector((0, 0, 1)).rotation_difference(Vector(d)).to_matrix().to_4x4(); lathe([(r, -.01), (r*.9, r*.4), (r*.5, r*.75), (.005, r*.82)], T(*p) @ q, mat, 8)
def tube(pts, r, mat, bend=.3, n=14, collars=True):
    P = [Vector(p) for p in pts]; path = [P[0]]
    for a, b, c in zip(P, P[1:], P[2:]):
        k = min(bend, (b-a).length/2, (c-b).length/2); s, e = b+(a-b).normalized()*k, b+(c-b).normalized()*k; path += [s*(1-t)**2+b*2*t*(1-t)+e*t*t for t in [i/6 for i in range(7)]]
    path.append(P[-1]); bm = bmesh.new(); rings = []; u = None
    for i, p in enumerate(path):
        d = (path[min(i+1, len(path)-1)]-path[max(i-1, 0)]).normalized(); u = (u-d*u.dot(d)).normalized() if u else d.orthogonal().normalized(); w = d.cross(u); rings.append([bm.verts.new(p+(u*math.cos(2*pi*j/n)+w*math.sin(2*pi*j/n))*r) for j in range(n)])
    for a, b in zip(rings, rings[1:]):
        for j in range(n): bm.faces.new((a[j], a[(j+1) % n], b[(j+1) % n], b[j]))
    put(bm, Matrix(), mat, True)
    if collars:
        for a, b in ((P[0], P[1]), (P[-1], P[-2])): cyl(r*1.45, .1, T(*a) @ Vector((0, 0, 1)).rotation_difference(b-a).to_matrix().to_4x4(), 'brass', 16, .015)
def outline(ol, y0, y1, mat, M=Matrix(), b=.015, holes=()):
    """An outline (x, z) with holes, y0 (front) to y1."""
    cu = bpy.data.curves.new('c', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    for q in (ol, *holes):
        s = cu.splines.new('POLY'); s.points.add(len(q)-1); s.use_cyclic_u = True
        for p, (x, z) in zip(s.points, q): p.co = (x, z, 0, 1)
    cu.extrude = (y1-y0)/2; o = bpy.data.objects.new('c', cu); col.objects.link(o); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.transform(T(0, (y0+y1)/2, 0) @ RX(90)); bev(bm, b, 1, 50); return put(bm, M, mat)
circ = lambda r, n=36, x=0, z=0: [(x+r*math.cos(2*pi*i/n), z+r*math.sin(2*pi*i/n)) for i in range(n)]
def archol(w, h, n=16): return [(-w/2, 0), (w/2, 0)]+[(w/2*math.cos(pi*i/n), h-w/2+w/2*math.sin(pi*i/n)) for i in range(n+1)]
FONTS = '/System/Library/Fonts/Supplemental/'
def text(s, size, mat, M, font='Rockwell.ttc', depth=.04, align='CENTER'):
    c = bpy.data.curves.new('t', 'FONT'); c.body = s; c.size = size; c.extrude = depth; c.align_x = align; c.resolution_u = 3
    try: c.font = bpy.data.fonts.load(FONTS+font)
    except Exception as e: print('FONT', font, e)
    o = bpy.data.objects.new('t', c); col.objects.link(o); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    bm = bmesh.new(); bm.from_mesh(me); return put(bm, M @ RX(90), mat)
def gearol(n, r, d=.12):
    o = []
    for i in range(n):
        a = 2*pi*i/n; w = 2*pi/n
        for k, q in ((-.29, r-d), (-.17, r+d*.8), (.17, r+d*.8), (.29, r-d)): o.append((q*math.cos(a+k*w), q*math.sin(a+k*w)))
    return o
def gear(n, r, th, mat, hub, spokes=6, M=Matrix(), d=.12):
    hs = []; ri, ro = r*.3, r-d*2.2
    for i in range(spokes):
        a0, a1 = 2*pi*i/spokes, 2*pi*(i+1)/spokes; k = lambda q: .5*r*.16/q; seg = 7; A = [a0+k(ro)+(a1-a0-2*k(ro))*j/seg for j in range(seg+1)]; B = [a1-k(ri)-(a1-a0-2*k(ri))*j/seg for j in range(seg+1)]
        hs.append([(ro*math.cos(a), ro*math.sin(a)) for a in A]+[(ri*math.cos(a), ri*math.sin(a)) for a in B])
    outline(gearol(n, r, d), -th/2, th/2, mat, M, .012, hs); cyl(r*.2, th*1.7, M @ T(0, th*.85, 0) @ FRONT, hub, 20, .02); cyl(r*.08, th*2.1, M @ T(0, th*1.05, 0) @ FRONT, DARK if not isinstance(mat, str) else 'iron', 6, .01)

# ---------- moving parts: built about their own pivot, animated in the glTF ----------
parts = {}; LOOP = 8.0
def begin(): global cur; cur = []
def end(name, at=(0, 0, 0), parent=None):
    global cur; obs, cur = cur, None; bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in obs]; bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; o.location = at
    if parent: o.parent = parent
    parts[name] = o; return o
keys = {}   # name → { loc: [(t, (x, y, z))], rot: [(t, Quaternion)], scale: [(t, s)] }, where t runs 0 … LOOP
def spin(name, turns, axis='Y', wob=None):
    n = max(8, int(abs(turns)*8)); keys.setdefault(name, {})['rot'] = [(LOOP*i/n, Quaternion(Vector([axis == a for a in 'XYZ']), 2*pi*turns*i/n)) for i in range(n+1)]
def swing(name, f, axis='Y', fps=12):
    n = int(LOOP*fps); keys.setdefault(name, {})['rot'] = [(i/fps, Quaternion(Vector([axis == a for a in 'XYZ']), math.radians(f(i/fps)))) for i in range(n+1)]
def track(name, kind, f, fps=24):
    n = int(LOOP*fps); keys.setdefault(name, {})[kind] = [(i/fps, f(i/fps)) for i in range(n+1)]
def sawtooth(name, v, pitch):   # belts: along x by one pitch, then back at once
    per = pitch/v; n = round(LOOP/per); per = LOOP/n; b = parts[name].location; k = []
    for i in range(n): k += [(i*per+(1e-4 if i else 0), (b.x, b.y, b.z)), ((i+1)*per, (b.x+pitch, b.y, b.z))]
    keys.setdefault(name, {})['loc'] = k

# ===================== THE SET =====================
WY = 6.0
box(-19, 19, -13, WY+1, -.3, 0, 'floor', 0)
WX = [-9.6, -4.8, 0, 4.8, 9.6]; WW, WH, WZ = 2.7, 6.2, 2.6
outline([(-19, 0), (19, 0), (19, 13), (-19, 13)], WY, WY+.6, 'brick', holes=[[(x+a, WZ+b) for a, b in archol(WW, WH)] for x in WX], b=0)
box(-19, 19, WY+1.2, WY+1.3, 1, 11, 'sky', 0)
for x in WX:
    M = T(x, 0, WZ); big, small = archol(WW+.5, WH+.25), archol(WW, WH)
    outline([(a, b-.0) for a, b in big], WY-.12, WY+.05, 'iron', M, .02, [small]); box(x-1.65, x+1.65, WY-.3, WY+.2, WZ-.22, WZ, 'iron')
    for i in (-1, 0, 1): box(x+i*.68-.04, x+i*.68+.04, WY+.1, WY+.2, WZ, WZ+WH-(.05 if i == 0 else .22), 'iron', .01)
    for k in range(1, 6): box(x-WW/2, x+WW/2, WY+.1, WY+.2, WZ+k*.95-.035, WZ+k*.95+.035, 'iron', .01)
for x in (-12, -7.2, -2.4, 2.4, 7.2, 12):   # columns
    lathe([(.42, 0), (.42, .35), (.3, .45), (.24, .7), (.21, 1), (.19, 8.6), (.3, 8.9), (.42, 9.0), (.42, 9.2)], T(x, WY-.6, 0), 'iron', 20)
    for z in (1.1, 4.4, 8.3): lathe([(.2, 0), (.28, .04), (.28, .12), (.2, .16)], T(x, WY-.6, z), 'brass', 20)
box(-19, 19, WY-.9, WY-.3, 9.2, 9.7, 'iron')
for i in range(-19, 19): rivet((i+.5, WY-.92, 9.45), (0, -1, 0), 'brass', .06)
# pipes on the wall
for z, r, m in ((1.35, .14, 'copper'), (1.85, .1, 'verd')): tube([(-18, WY-.25, z), (18, WY-.25, z)], r, m, collars=False)
for x in np.arange(-17, 18, 2.4): [cyl(q, .16, T(x, WY-.25, z) @ ALONGX, 'brass', 16) for z, q in ((1.35, .2), (1.85, .15))]
tube([(-7.9, WY-.3, 1.85), (-7.9, WY-.3, 6.8), (-6.5, WY-.3, 6.8), (-6.5, WY-.3, 10)], .13, 'copper'); tube([(7.9, WY-.3, 1.35), (7.9, WY-.3, 5.6), (6.6, WY-.3, 5.6), (6.6, WY-.3, 10)], .16, 'copper'); tube([(8.6, WY-.3, 1.85), (8.6, WY-.3, 10)], .1, 'verd')
# hanging lamps
for x, y, z in ((-6.6, 1.5, 7.2), (6.4, 1.5, 6.6), (-1.6, 3.4, 7.6), (3.6, 3.4, 7.8)):
    cyl(.025, 13-z, T(x, y, z), 'iron', 8, 0); lathe([(.55, 0), (.5, .1), (.2, .38), (.09, .45), (.09, .62)], T(x, y, z-.3), 'verd', 28); ball(.15, T(x, y, z-.28), 'lamp', 2)
    l = bpy.data.lights.new('L', 'POINT'); l.energy = 260; l.color = (1, .68, .36); l.shadow_soft_size = .3; o = bpy.data.objects.new('L', l); o.location = (x, y, z-.55); col.objects.link(o)

# ===================== THE MACHINE =====================
box(-2.0, 3.7, -1.0, 2.8, 0, .22, 'iron', .04); box(-1.85, 3.55, -.85, 2.7, .2, .75, 'iron', .04)
for x in np.arange(-1.6, 3.5, .425): rivet((x, -.87, .6), (0, -1, 0)); rivet((x, -.87, .34), (0, -1, 0))
# intake: a tall iron house with an open left side, a brass mouth round it
IX0, IX1, IZ = -1.75, -.25, 4.15; BZ = 1.95   # BZ: the top of the code belt
box(IX0, IX1, -.9, -.72, .75, IZ, 'iron', .03); box(IX0, IX1, 1.15, 1.35, .75, IZ, 'iron'); box(IX0-.05, IX1+.05, -.98, 1.4, IZ, IZ+.16, 'brass', .04); box(IX1-.15, IX1, -.8, 1.2, .75, IZ, 'iron'); box(IX0, IX0+.12, -.8, 1.2, .75, BZ-.15, 'iron'); box(IX0, IX0+.12, -.8, 1.2, 3.7, IZ, 'iron')
for a in (0,): # the flared mouth
    bm = bmesh.new(); q = [(-.72, BZ-.15), (.95, BZ-.15), (.95, 3.7), (-.72, 3.7)]; f = [(-1.05, BZ-.42), (1.28, BZ-.42), (1.28, 4.0), (-1.05, 4.0)]
    I = [bm.verts.new((IX0+.02, y, z)) for y, z in q]; O = [bm.verts.new((IX0-.42, y, z)) for y, z in f]; O2 = [bm.verts.new((IX0-.42, y*1.04, z+(-.05 if z < 3 else .05))) for y, z in f]; I2 = [bm.verts.new((IX0+.02, y*1.07, z+(-.06 if z < 3 else .06))) for y, z in q]
    for a_, b_ in ((I, O), (O, O2), (O2, I2)): [bm.faces.new((a_[i], a_[(i+1) % 4], b_[(i+1) % 4], b_[i])) for i in range(4)]
    put(bm, Matrix(), 'brass')
for z in np.arange(1.0, 4.1, .43): rivet((IX0+.1, -.92, z), (0, -1, 0)); rivet((IX1-.1, -.92, z), (0, -1, 0))
for x in np.arange(IX0+.35, IX1-.1, .27): rivet((x, -.92, .9), (0, -1, 0)); rivet((x, -.92, 4.03), (0, -1, 0))
outline(circ(.05), -.99, -.9, 'brass')
box(-1.42, -.58, -.96, -.9, 1.12, 1.62, 'brass', .03); text('CODE\nIN', .2, 'ink', T(-1, -.97, 1.42), depth=.01)
# the big pressure gauge
GX, GZ = -1.0, 2.75; lathe([(.6, 0), (.6, .12), (.54, .2), (.48, .2), (.48, .14), (.02, .14)], T(GX, -.9, GZ) @ FRONT, 'brass', 40); cyl(.47, .02, T(GX, -1.035, GZ) @ FRONT, 'cream', 40, 0)
for i in range(11):
    a = math.radians(225-27*i); M = T(GX, -1.062, GZ) @ RY(-math.degrees(a)); box(.33, .43, -.005, .005, -.012, .012, 'ink' if i < 8 else 'fire', 0, M)
# boiler
BX0, BX1, CY, CZ, BR = -.25, 2.55, .85, 3.05, 1.5
lathe([(BR, 0), (BR, BX1-BX0)], T(BX0, CY, CZ) @ ALONGX, 'copper', 64)
for x in (BX0+.08, .7, 1.65, BX1-.08):
    lathe([(BR, -.09), (BR+.05, -.08), (BR+.05, .08), (BR, .09)], T(x, CY, CZ) @ ALONGX, 'brass', 64)
    for i in range(36): a = 2*pi*i/36; rivet((x, CY+(BR+.05)*math.cos(a), CZ+(BR+.05)*math.sin(a)), (0, math.cos(a), math.sin(a)), 'copper', .035)
for x in (.0, 2.3): outline([(-1.3, 0), (1.3, 0), (1.1, 1.1), (-1.1, 1.1)], -.12, .12, 'iron', T(x, CY, .75) @ RZ(90), .02)
# firebox
FX = .75; box(FX-.85, FX+.85, -.8, .6, .75, 1.75, 'iron', .04); cyl(.02, .02, T(FX, 0, 1), 'iron', 6, 0)
outline([(a, b) for a, b in archol(1.15, .78)], -.9, -.78, 'brass', T(FX, 0, .85), .02, [[(a*.8, .07+b*.82) for a, b in archol(1.15, .74)]]); outline([(a*.86, b) for a, b in archol(1.15, .74)], -.815, -.805, 'fire', T(FX, 0, .87), 0)
for i in range(-3, 4): box(FX+i*.135-.018, FX+i*.135+.018, -.9, -.85, .9, 1.6-.035*i*i, 'iron', .008)
# outlet house, with a chute to the right
OX0, OX1 = 2.45, 3.6; box(OX0, OX1, -.8, 1.7, .75, 4.0, 'iron', .04); box(OX0-.06, OX1+.06, -.88, 1.78, 4.0, 4.16, 'brass', .04)
for z in np.arange(1.0, 4.0, .41): rivet((OX0+.1, -.82, z), (0, -1, 0)); rivet((OX1-.1, -.82, z), (0, -1, 0))
lathe([(.62, 0), (.66, .1), (.8, .55), (.95, .75), (.98, .8), (.93, .8), (.76, .55), (.6, .1), (.6, .02)], T(OX1-.02, .2, 3.05) @ RY(78), 'brass', 40); cyl(.63, .03, T(OX1+.06, .2, 3.05) @ RY(78), 'ink', 32, 0)
# stacks, valves and pipes
for x, h, r in ((.25, 6.9, .3), (1.35, 7.6, .36)):
    lathe([(r*1.5, 0), (r*1.5, .15), (r*1.1, .35), (r, .5), (r, h-4.7), (r*1.15, h-4.65), (r*1.5, h-4.35), (r*1.5, h-4.25), (r*1.2, h-4.25), (r*1.1, h-4.6)], T(x, 1.4, 4.35), 'iron', 28)
    for z in (5.0, 5.9): lathe([(r, 0), (r+.05, .02), (r+.05, .12), (r, .14)], T(x, 1.4, z), 'brass', 28)
lathe([(.3, 0), (.3, .12), (.2, .2), (.2, .42), (.32, .5), (.3, .72), (.12, .9), (.06, 1.02), (.09, 1.08), (.02, 1.16)], T(2.1, .85, 4.5), 'brass', 24)
tube([(2.35, 1.5, 4.3), (2.35, 1.5, 5.45), (4.5, 1.9, 5.45), (4.5, 1.9, 12)], .15, 'copper'); tube([(-1.35, .6, 4.3), (-1.35, .6, 5.0), (-.6, 1.0, 5.0), (-.6, 1.0, 4.2)], .13, 'copper'); tube([(3.1, .2, 4.1), (3.1, .2, 4.75), (2.2, .2, 4.75), (2.2, .4, 4.4)], .1, 'verd'); tube([(-1.9, 1.7, .3), (-3.2, 1.7, .3), (-3.2, 1.7, 1.0), (-3.2, 5.6, 1.0)], .14, 'copper')
# glowing valves (tubes) on the intake house
for i in range(4): x = -1.5+i*.33; lathe([(.12, 0), (.12, .1), (.09, .12)], T(x, -.55, IZ+.16), 'brass', 16); lathe([(.085, 0), (.085, .22), (.06, .32), (.01, .36)], T(x, -.55, IZ+.27), 'tube', 14)
# the sign
box(-.28, 2.62, -.5, -.38, 4.62, 5.22, 'ink', .04); outline([(-1.5, -.34), (1.5, -.34), (1.5, .34), (-1.5, .34)], -.56, -.44, 'brass', T(1.17, 0, 4.92), .015, [[(-1.42, -.27), (1.42, -.27), (1.42, .27), (-1.42, .27)]]); text('PUPPET WORKS', .36, 'brass', T(1.17, -.53, 4.79), depth=.035)
for x in (.1, 2.25): box(x-.05, x+.05, -.42, .1, 4.2, 4.7, 'iron', .01)
# steam engine: cylinder (its piston, rod and flywheel move)
EX, EY, EZ = 3.02, -1.15, 1.78; cyl(.27, .62, T(EX, EY, 3.5), 'copper', 28); [lathe([(.27, 0), (.33, .02), (.33, .1), (.27, .12)], T(EX, EY, z), 'brass', 28) for z in (3.48, 4.02)]; box(EX-.12, EX+.12, EY+.1, -.75, 3.6, 3.95, 'iron')
for s in (-1, 1): box(EX+s*.23-.035, EX+s*.23+.035, EY-.03, EY+.05, 2.2, 3.5, 'iron', .01)
tube([(EX, EY, 4.1), (EX, EY, 4.42), (EX, -.3, 4.42), (EX, -.3, 4.1)], .07, 'copper', .15)
box(EX-.2, EX+.2, -.95, -.78, EZ-.2, EZ+.2, 'brass')

# ---------- conveyors ----------
def conveyor(x0, x1, z, y0, y1, legs, mat='iron'):
    for y in (y0-.09, y1): box(x0, x1, y, y+.09, z-.36, z-.02, mat, .02)
    box(x0, x1, y0, y1, z-.13, z-.1, 'ink', 0)
    for x in legs:
        for y in (y0, y1-.1): box(x-.07, x+.07, y, y+.12, 0, z-.3, mat, .02)
        box(x-.05, x+.05, y0, y1, .5, .6, mat, .01); tube([(x+.06, y0+.03, .4), (x+.75, y0+.03, z-.35)], .035, 'brass', collars=False)
    for x in np.arange(x0+.3, x1, .6): rivet((x, y0-.1, z-.28), (0, -1, 0), 'brass', .04)
conveyor(-15, IX0+.9, BZ-.02, -.55, .8, [-13, -10.6, -8.2, -5.8, -3.4]); OZ = 1.45
conveyor(OX1+.1, 15, OZ-.02, -.65, 1.05, [4.3, 6.6, 8.9, 11.2])
VC, VP = 11.4/LOOP, 9.6/LOOP   # speeds of the code and of the puppets
def slats(name, x0, x1, z, y0, y1, pitch, v):
    begin(); [box(x, x+pitch*.84, y0+.01, y1-.01, z-.07, z, dm('#4a3527', 0, .7) if i % 3 else dm('#5d4430', 0, .7), .015) for i, x in enumerate(np.arange(x0, x1, pitch))]; end(name)
    k = parts[name]; sawtooth(name, v, pitch*3)
slats('CodeBelt', -15.6, IX0+.3, BZ, -.55, .8, .19, VC); slats('PuppetBelt', OX1+.1, 14, OZ, -.65, 1.05, .2, VP)
def rollers(pre, xs, z, y0, v, r):
    for i, x in enumerate(xs):
        begin(); lathe([(r, 0), (r, .05), (r*.6, .07), (r*.6, .1)], FRONT, BRASS, 20); [cyl(.02, .12, RY(90*k) @ T(r*.62, 0, 0) @ FRONT, DARK, 8, 0) for k in range(4)]; end(f'{pre}{i}', (x, y0-.1, z)); spin(f'{pre}{i}', round(v*LOOP/(2*pi*r)*4)/4)
rollers('RollA', [-7.8, -6.6, -5.4, -4.2, -3.0], BZ-.2, -.55, VC, .15); rollers('RollB', [4.0, 5.2, 6.4, 7.6, 8.8], OZ-.2, -.65, VP, .15)

# ---------- crates, barrels, spare parts in front ----------
def crate(x, y, z, s, rz, word):
    M = T(x, y, z) @ RZ(rz); h = s/2; box(-h+.04, h-.04, -h+.04, h-.04, .04, s-.04, 'wood', 0, M)
    for a in (-h, h-.12):
        for b in (0, s-.12): box(-h, h, a, a+.12, b, b+.12, 'wood', .015, M); box(a, a+.12, -h, h, b, b+.12, 'wood', .015, M)
        for b in (-h, h-.12): box(a, a+.12, b, b+.12, 0, s, 'wood', .015, M)
    if word: text(word, s*.17, 'ink', M @ T(0, -h+.035, s*.45), depth=.008)
crate(6.0, -3.2, 0, 1.0, -10, 'PUPPETS'); crate(-6.6, 3.6, 0, 1.4, 12, 'CODE'); crate(-8.2, 3.9, 0, 1.2, -8, None); crate(6.6, 4.1, 0, 1.3, -5, None)
for x, y in ((4.75, -2.6), (-4.6, 3.8)):
    lathe([(.36, 0), (.43, .25), (.46, .5), (.43, .75), (.36, 1.0), (.33, 1.0), (.33, .94)], T(x, y, 0), 'wood', 26); [lathe([(q, 0), (q+.015, 0), (q+.02, .08), (q, .08)], T(x, y, z), 'iron', 26) for z, q in ((.12, .4), (.3, .44), (.66, .44), (.84, .4))]

# ===================== MOVING PARTS =====================
# gears on the boiler: 24, 16 and 12 teeth, meshed
g = .042; Y = -1.0; A = (.55, 3.2)
def place(name, n, at, turns, phase, mat, hub, y=Y, sp=6, th=.14): begin(); gear(n, n*g, th, mat, hub, sp, RY(-phase), .085); end(name, (at[0], y, at[1])); spin(name, turns)
place('GearA', 24, A, 1, 0, BRASS, COPPER)
def mesh(at, n1, n2, ang): d = (n1+n2)*g+.012; return (at[0]+d*math.cos(math.radians(ang)), at[1]+d*math.sin(math.radians(ang)))
def phase2(n1, p1, n2, ang): return ((ang+180)-((ang-p1)*-n1/n2)-180/n2) % (360/n2)   # a tooth of one meets a gap of the other
B_ = mesh(A, 24, 16, -14); pb = phase2(24, 0, 16, -14); place('GearB', 16, B_, -1.5, pb, COPPER, BRASS); C_ = mesh(B_, 16, 12, 62); place('GearC', 12, C_, 2, phase2(16, pb, 12, 62), STEEL, BRASS, sp=4)
for (x, z) in (A, B_, C_): cyl(.09, .5, T(x, -.55, z) @ FRONT, 'iron', 12, 0)
# great slow gears on the wall
for name, n, x, z, tr_, mt in (('WallA', 30, -6.9, 6.9, .5, dm('#8a6632', .3, .5)), ('WallC', 26, 7.4, 7.5, -.5, dm('#8a6632', .3, .5))):
    begin(); gear(n, n*.055, .2, mt, DARK, 6, d=.12); end(name, (x, WY-.75, z)); spin(name, tr_)
begin(); gear(20, 1.1, .2, dm('#7d4527', .3, .5), DARK, 5, RY(-phase2(30, 0, 20, -38)), d=.12); q = mesh((-6.9, 6.9), 30*.055/g, 20*.055/g, -38); end('WallB', (q[0], WY-.75, q[1])); spin('WallB', -.75)
# gauge needle
begin(); box(-.06, .38, -.012, .012, -.02, .02, dm('#b3261e'), .005); cyl(.05, .04, T(0, .02, 0) @ FRONT, BRASS, 14, 0); end('Needle', (GX, -1.09, GZ)); swing('Needle', lambda t: 45+38*math.sin(2*pi*t/2)+9*math.sin(2*pi*t*2.5))
# engine
RC, ROD = .3, 1.12
begin(); outline(circ(.68, 48), -.06, .06, dm('#8e2f24', .1, .4), b=.015, holes=[circ(.56, 48)]); [box(-.03, .03, -.03, .03, 0, .6, dm('#8e2f24', .1, .4), .01, RY(60*i)) for i in range(6)]; cyl(.12, .2, T(0, .1, 0) @ FRONT, BRASS, 20); cyl(.07, .2, T(0, -.02, RC) @ FRONT, STEEL, 14); end('Flywheel', (EX, EY+.08, EZ)); spin('Flywheel', 8)
begin(); box(-.045, .045, -.03, .03, 0, ROD, STEEL, .015); [cyl(.09, .1, T(0, .05, z) @ FRONT, BRASS, 18) for z in (0, ROD)]; end('Rod', (EX, EY-.12, EZ))
begin(); cyl(.05, .85, T(0, 0, 0), STEEL, 16); box(-.21, .21, -.09, .09, -.09, .09, BRASS, .02); end('Piston', (EX, EY, EZ+1.4))
cr = lambda t: (RC*math.sin(2*pi*t), RC*math.cos(2*pi*t)); top = lambda t: cr(t)[1]+math.sqrt(ROD**2-cr(t)[0]**2)
track('Rod', 'loc', lambda t: (EX+cr(t)[0], EY-.12, EZ+cr(t)[1])); swing('Rod', lambda t: -math.degrees(math.asin(cr(t)[0]/ROD)), fps=24); track('Piston', 'loc', lambda t: (EX, EY, EZ+top(t)))
# valve wheel on the outlet pipe, bouncing safety lid
begin(); outline(circ(.2, 24), -.02, .02, dm('#b3261e'), b=.008, holes=[circ(.15, 24)]); [box(-.17, .17, -.012, .012, -.015, .015, BRASS, 0, RY(60*i)) for i in range(3)]; end('Valve', (2.65, .0, 4.75)); swing('Valve', lambda t: 70*math.sin(2*pi*t/8))

# steam: fat puffs that swell, drift and shrink away
STEAM = dm('#fbf6ec', 0, 1)
def puffs(pre, at, n, rise, drift, size, per, jit=.12):
    for i in range(n):
        begin(); ball(1, Matrix(), STEAM, 2); [ball(R(.45, .65), T(R(-.7, .7), R(-.5, .2), R(-.5, .6)), STEAM, 2) for _ in range(4)]; nm = f'{pre}{i}'; end(nm, at); off, sd = i/n*per, R(0, 9)
        def u(t, off=off): return ((t+off) % per)/per
        track(nm, 'loc', lambda t, u=u, sd=sd: (at[0]+drift*u(t)**1.4+jit*math.sin(5*u(t)+sd), at[1], at[2]+rise*(1-(1-u(t))**1.7)))
        track(nm, 'scale', lambda t, u=u: 0 if u(t) < .025 or u(t) > .975 else size*(min(1, u(t)/.45)**.7)*(1-max(0, (u(t)-.55)/.42)**1.6 if u(t) > .55 else 1)+.001)
puffs('SteamA', (.25, 1.4, 7.0), 5, 2.4, .7, .38, 4); puffs('SteamB', (1.35, 1.4, 7.75), 5, 2.4, .8, .42, 4); puffs('SteamC', (2.1, .85, 5.75), 4, 1.3, .5, .2, 2); puffs('SteamD', (-1.35, -.2, 4.4), 3, .9, -.35, .12, 2)

# ---------- lines of code ----------
CODE = [('let bill =', '  new Puppet();', 'bill.wave();'), ('for (arm of rig)', '  arm.swing(45);', '// so lifelike'), ('if (bored)', '  puppet.dance();', 'else bow();'), ('strings.pull(6);', 'jaw.say("Hi!");', 'return joy;')]
CC = [('#7ee0ff', '#ffd27a', '#8dffb0'), ('#ffb0e0', '#8dffb0', '#9aa7a0'), ('#ffb0e0', '#ffd27a', '#7ee0ff'), ('#8dffb0', '#ffd27a', '#ffb0e0')]
X0, X1 = -12.2, -.8   # its middle: from off the stage to inside the intake
for i in range(4):
    begin(); box(-1.2, 1.2, -.04, .04, 0, 1.42, dm('#10211f', 0, .5), .03); outline([(-1.26, -.05), (1.26, -.05), (1.26, 1.47), (-1.26, 1.47)], -.07, .06, BRASS, b=.015, holes=[[(-1.15, .06), (1.15, .06), (1.15, 1.36), (-1.15, 1.36)]])
    for k in range(3): text(CODE[i][k], .262, dm(CC[i][k], 0, .5, 1), T(-1.08, -.05, .98-k*.4), 'Andale Mono.ttf', .006, 'LEFT')
    for x in (-1.2, 1.2):
        for z in (0, 1.42): ball(.05, T(x, -.07, z), COPPER, 1)
    nm = f'Code{i}'; end(nm, (X0, .1, BZ+.06)); off = i*LOOP/4; w = lambda t, off=off: ((t+off) % LOOP)/LOOP
    def cl(t, w=w): u = w(t); return (X0+(X1-X0)*u, .1, BZ+.06+.012*abs(math.sin(u*90)))
    track(nm, 'loc', cl); track(nm, 'scale', lambda t, w=w: 0 if w(t) < .012 or w(t) > .985 else 1)

# ---------- the puppets ----------
SKIN, WHITE, BLK, WOODC = dm('#f2b98c', 0, .6), dm('#ffffff', 0, .4), dm('#15110f', 0, .3), dm('#c98f55', 0, .6)
def puppet(i, body, trouser, skin, extra):
    nm = f'Puppet{i}'; b, tr_, sk = dm(body, 0, .6), dm(trouser, 0, .6), dm(skin, 0, .55)
    begin(); lathe([(.2, .42), (.27, .5), (.29, .75), (.25, 1.0), (.13, 1.13), (.08, 1.16)], Matrix(), b, 24)
    for s in (-1, 1): cyl(.085, .4, T(s*.13, 0, .08), tr_, 14); ball((.12, .17, .08), T(s*.13, -.05, .07), BLK, 2); ball(.095, T(s*.13, 0, .45), BRASS, 2)
    ball((.3, .28, .31), T(0, 0, 1.4), sk, 3); ball(.055, T(0, -.29, 1.36), dm('#e08a5e', 0, .5), 2)
    for s in (-1, 1): ball((.095, .05, .11), T(s*.115, -.245, 1.47), WHITE, 2); ball((.045, .03, .05), T(s*.105, -.29, 1.46), BLK, 2); ball(.06, T(s*.3, 0, 1.4), sk, 2)
    outline([(.15*math.cos(a), .02-.1*math.sin(a)) for a in [pi*k/10 for k in range(11)]], -.295, -.25, dm('#7a1f1a'), T(0, .015, 1.27), .004)
    [ball(.028, T(0, -.275, z), BRASS, 1) for z in (.65, .8, .95)]; extra(b, tr_, sk); root = end(nm, (4, .2, OZ))
    for s, n in ((-1, 'L'), (1, 'R')):
        begin(); ball(.1, Matrix(), BRASS, 2); cyl(.065, .3, T(0, 0, -.32), b, 12); ball(.07, T(0, 0, -.33), BRASS, 1); cyl(.055, .24, T(0, 0, -.56), b, 12); ball((.085, .06, .1), T(0, 0, -.62), sk, 2); end(nm+'Arm'+n, (s*.31, 0, 1.02), root)
    off = i*LOOP/6
    def life(t): return ((t+off) % LOOP)/LOOP*LOOP
    XS, XL, TF = 3.75, 5.35, .72
    def loc(t):
        a = life(t)
        if a < .3: return (XS-.35+.35*a/.3, .2, OZ+1.05)
        if a < .3+TF: u = (a-.3)/TF; return (XS+(XL-XS)*u, .2, OZ+1.05*(1-u)+4*.85*u*(1-u))
        c = a-.3-TF; h = .32*abs(math.sin(pi*c/.36))*(1-c/.72) if c < .72 else 0; return (XL+VP*c, .2, OZ+h)
    def rot(t):
        a = life(t); u = min(1, max(0, (a-.3)/TF)); return 360*(u*u*(3-2*u))+(7*math.sin((a-1)*2*pi/1.0) if 1.75 < a < 7.7 else 0)
    def rq(t): return Quaternion((0, 1, 0), math.radians(rot(t)))
    def scl(t): a = life(t); return 0 if a < .05 or a > LOOP-.06 else .55+.45*min(1, a/.7) if a < .7 else 1.0
    track(nm, 'loc', loc); track(nm, 'rot', rq); track(nm, 'scale', scl)
    def arm(s): return lambda t: s*((150 if life(t) < 1.8 else 150-135*min(1, (life(t)-1.8)/.4)) if (s < 0) == (i % 2 == 0) or life(t) < 2 else 145+25*math.sin(life(t)*2*pi*1.5))*-1
    for s, n in ((-1, 'L'), (1, 'R')): swing(nm+'Arm'+n, arm(s), 'Y', 24)
def bill(b, t, s): lathe([(.31, 1.5), (.33, 1.52), (.31, 1.66), (.2, 1.76), (.02, 1.79)], Matrix(), dm('#5a3a22', 0, .7), 24); box(-.13, .13, -.28, -.24, .82, .98, dm('#ffd27a'), .01)
def bob(b, t, s): [ball(.12, T(.27*math.cos(a), .06+.1*math.sin(a), 1.58+.08*math.sin(a*3)), dm('#9a948c', 0, .8), 2) for a in np.linspace(-.3, pi+.3, 9)]; ball((.24, .22, .12), T(0, .05, 1.68), dm('#9a948c', 0, .8), 2); outline([(-.05, 0), (.05, 0), (.07, -.35), (0, -.43), (-.07, -.35)], -.31, -.27, dm('#8e2f24'), T(0, 0, 1.1), .005)
def karen(b, t, s): ball((.34, .3, .3), T(0, .08, 1.5), dm('#f0cf6a', 0, .6), 3); [ball((.11, .16, .28), T(q*.29, .05, 1.3), dm('#f0cf6a', 0, .6), 2) for q in (-1, 1)]
def ember(b, t, s):
    [lathe([(.07, 0), (.04, .14), (.005, .26)], T(q*.15, 0, 1.64) @ RY(q*18), dm('#fff0cf'), 12) for q in (-1, 1)]; ball((.2, .06, .28), T(0, -.25, .75), dm('#ffe9a8', 0, .6), 2)
    [outline([(0, 0), (.5, .28), (.42, .02), (.3, .06), (.22, -.12)], .05, .09, dm('#ff9a3c', 0, .5), T(q*.16, .2, .95) @ (Matrix() if q > 0 else RZ(180)), .005) for q in (-1, 1)]
puppet(0, '#e8742f', '#e8742f', '#f2b98c', bill); puppet(1, '#6f4a30', '#5a3b26', '#eab38c', bob); puppet(2, '#58a84a', '#478c3b', '#6cc05a', ember); puppet(3, '#ff7f6b', '#3f6fa8', '#f7c7a0', karen)
def basil(b, t, s): lathe([(.24, 1.6), (.24, 1.78), (.36, 1.86), (.37, 1.98), (.25, 2.07), (.02, 2.08)], Matrix(), WHITE, 24); [ball((.12, .05, .045), T(q*.1, -.3, 1.32) @ RY(q*14), dm('#3a2417', 0, .7), 2) for q in (-1, 1)]; ball((.16, .14, .06), T(0, -.03, 1.12), dm('#c0392b'), 2)
def nova(b, t, s): outline(circ(.36, 32), -.05, .05, dm('#e8742f'), T(0, .02, 1.42), .02, [circ(.31, 32)]); box(-.24, .24, .2, .42, .55, 1.1, dm('#c9d2da'), .05); box(-.14, .14, -.31, -.24, .72, .98, dm('#3f6fa8'), .02); ball(.05, T(0, 0, 1.82), dm('#e8742f'), 1)
puppet(4, '#f7f3ea', '#4a5560', '#f2b98c', basil); puppet(5, '#eef2f5', '#eef2f5', '#c98a5e', nova)

# ===================== BAKE =====================
bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in static]; bpy.context.view_layer.objects.active = static[0]; bpy.ops.object.join(); st = bpy.context.view_layer.objects.active; st.name = 'Factory'; me = st.data
# faces no one can see (turned away from every place the camera goes) get no room in the texture, and go after the bake
co = np.empty(len(me.vertices)*3); me.vertices.foreach_get('co', co); eyes = [CAM+Vector(d) for d in ((-3, 0, 0), (3, 0, 0), (0, 0, 2.5), (0, 0, -2))]
me.uv_layers.new(name='UV'); big = {i for i, m in enumerate(me.materials) if m and m.name in ('brick', 'floor')}
seen = [p for p in me.polygons if any(p.normal.dot(e-p.center) > 0 for e in eyes)]; ids = {p.index for p in seen}; print('FACES', len(me.polygons), 'seen', len(ids))
gone = [p.index for p in me.polygons if p.index not in ids]
def unwrap(sel, margin):
    for p in me.polygons: p.select = p.index in sel
    for e in me.edges: e.select = False
    for v in me.vertices: v.select = False
    for p in me.polygons:
        if p.select:
            for v in p.vertices: me.vertices[v].select = True
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='FACE'); bpy.ops.object.mode_set(mode='OBJECT')
    for p in me.polygons: p.select = p.index in sel
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.uv.smart_project(angle_limit=math.radians(66), margin_method='FRACTION', island_margin=margin, area_weight=0, scale_to_bounds=False, correct_aspect=True); bpy.ops.object.mode_set(mode='OBJECT')
setA = {i for i in ids if me.polygons[i].material_index in big}; setB = ids-setA
unwrap(setB, .0006); unwrap(setA, .002)
RES = 2048 if QUICK else 4096
imgs = [bpy.data.images.new(n, RES, RES, float_buffer=True, alpha=False) for n in ('BakeSet', 'BakeMachine')]; [setattr(i.colorspace_settings, 'name', 'Linear Rec.709') for i in imgs]
for k, m in enumerate(me.materials):
    n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.name = 'BAKE'; n.image = imgs[0 if k in big else 1]; m.node_tree.nodes.active = n
uv = me.uv_layers['UV'].data
for i in gone:
    for l in me.polygons[i].loop_indices: uv[l].uv = (-1, -1)
# lights: a warm key from the front left, cool light from the windows, the fire
def light(kind, loc, at, e, c, size=1):
    l = bpy.data.lights.new('K', kind); l.energy = e; l.color = c; o = bpy.data.objects.new('K', l); o.location = loc; o.rotation_euler = (Vector(at)-Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); col.objects.link(o)
    if kind == 'AREA': l.size = size
    else: l.shadow_soft_size = size
    return o
light('AREA', (-7, -13, 12), (1, 0, 2.5), 2300, (1, .8, .58), 3); light('AREA', (10, -11, 7), (2, 0, 2.5), 650, (1, .62, .4), 4); light('POINT', (FX, -1.7, 1.2), (0, 0, 0), 110, (1, .4, .1), .3); light('POINT', (-1.1, -1.1, 5.0), (0, 0, 0), 14, (.4, 1, .6), .2)
light('AREA', (0, WY-.2, 7), (0, 0, 0), 500, (.45, .85, 1), 9)
w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.5, .42, .4, 1); bg.inputs[1].default_value = .16
sc.render.engine = 'CYCLES'; sc.cycles.samples = 48 if QUICK else 400; sc.cycles.use_denoising = False; sc.render.bake.margin = 6; sc.cycles.sample_clamp_indirect = 4
try:
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices(); [setattr(d, 'use', True) for d in p.devices]; sc.cycles.device = 'GPU'
except Exception as e: print('GPU', e)
for o in parts.values(): o.hide_render = True
bpy.ops.object.select_all(action='DESELECT'); st.select_set(True); bpy.context.view_layer.objects.active = st
print('BAKING'); bpy.ops.object.bake(type='COMBINED')
for i in imgs:   # a soft shoulder instead of a hard clip, then sRGB
    a = np.empty(RES*RES*4, np.float32); i.pixels.foreach_get(a); a = a.reshape(-1, 4); c = np.maximum(a[:, :3], 0)*1.25; s = .55; c = np.where(c > s, s+(1-s)*(1-np.exp(-(c-s)/(1-s))), c); c = np.where(c > .0031308, 1.055*c**(1/2.4)-.055, 12.92*c); c = np.clip(c+.06*np.sin((c-.5)*2*pi)*-.35, 0, 1); a[:, :3] = c; a[:, 3] = 1
    j = bpy.data.images.new(i.name+'S', RES, RES); j.pixels.foreach_set(a.ravel()); j.file_format = 'JPEG'; j.filepath_raw = os.path.join(OUT, i.name+'.jpg'); j.save(quality=88) if 'quality' in j.save.__doc__ else j.save()
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'factory.blend'))

# ===================== EXPORT =====================
bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[bm.faces[i] for i in gone], context='FACES'); bm.to_mesh(me); bm.free()
mi = np.empty(len(me.polygons), int); me.polygons.foreach_get('material_index', mi); names = [m.name for m in me.materials]; me.materials.clear()
for n in ('BakeSet', 'BakeMachine'):
    m, nt, p = newmat(n); t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(OUT, n+'.jpg')); nt.links.new(t.outputs[0], p.inputs['Base Color']); me.materials.append(m)
me.polygons.foreach_set('material_index', np.array([0 if k in big else 1 for k in mi])); me.update()
GLB = os.path.join(OUT, 'factory.glb')
bpy.ops.object.select_all(action='DESELECT'); st.select_set(True); [o.select_set(True) for o in parts.values()]
bpy.ops.export_scene.gltf(filepath=GLB, export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_cameras=False, export_lights=False, export_apply=True)
d = open(GLB, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20+n]); bn = bytearray(d[28+n:])
for m in j['materials']:
    if m['name'].startswith('Bake'): m['extensions'] = {'KHR_materials_unlit': {}}
j['extensionsUsed'] = sorted(set(j.get('extensionsUsed', [])) | {'KHR_materials_unlit'})
def acc(x, typ):
    x = np.asarray(x, '<f4'); x = x.reshape(len(x), -1) if typ != 'SCALAR' else x
    while len(bn) % 4: bn.append(0)
    j['bufferViews'].append({'buffer': 0, 'byteOffset': len(bn), 'byteLength': x.nbytes}); bn.extend(x.tobytes()); a = {'bufferView': len(j['bufferViews'])-1, 'componentType': 5126, 'count': len(x), 'type': typ}
    if typ == 'SCALAR': a['min'] = [float(x.min())]; a['max'] = [float(x.max())]
    j['accessors'].append(a); return len(j['accessors'])-1
idx = {n_['name']: i for i, n_ in enumerate(j['nodes'])}; an = {'name': 'Running', 'samplers': [], 'channels': []}; times = {}
for name, ks in keys.items():
    for kind, k in ks.items():
        ts = tuple(round(a, 5) for a, _ in k); ti = times.get(ts)
        if ti is None: ti = times[ts] = acc(ts, 'SCALAR')
        if kind == 'loc': v, ty, path = [(x, z, -y) for _, (x, y, z) in k], 'VEC3', 'translation'
        elif kind == 'scale': v, ty, path = [(s, s, s) for _, s in k], 'VEC3', 'scale'
        else:
            v = []; last = None
            for _, q in k:
                q = q.copy()
                if last and q.dot(last) < 0: q.negate()
                last = q; v.append((q.x, q.z, -q.y, q.w))
            ty, path = 'VEC4', 'rotation'
        an['samplers'].append({'input': ti, 'output': acc(v, ty), 'interpolation': 'LINEAR'}); an['channels'].append({'sampler': len(an['samplers'])-1, 'target': {'node': idx[name], 'path': path}})
j['animations'] = [an]
while len(bn) % 4: bn.append(0)
j['buffers'] = [{'byteLength': len(bn)}]; js = json.dumps(j, separators=(',', ':')).encode(); js += b' '*(-len(js) % 4)
open(GLB, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28+len(js)+len(bn))+struct.pack('<I4s', len(js), b'JSON')+js+struct.pack('<I4s', len(bn), b'BIN\0')+bytes(bn))
print('DONE', os.path.getsize(GLB)/1e6, 'MB', 'nodes', len(j['nodes']), 'tris', sum(j['accessors'][p['indices']]['count']//3 for m in j['meshes'] for p in m['primitives']))
