# Rockwell letters as SVG paths (so the cards look the same on any computer) → letters.json: line → { d, w } at size 100, baseline 0, centred
import bpy, json, os
LINES = ['Support for', '2D puppets', 'Graphs', 'Powerpoint like', 'presentation', 'Rich 3D', 'support']; out = {}
f = bpy.data.fonts.load('/System/Library/Fonts/Supplemental/Rockwell.ttc')
for s in LINES:
    c = bpy.data.curves.new('t', 'FONT'); c.body = s; c.font = f; c.size = 100; o = bpy.data.objects.new('t', c); bpy.context.scene.collection.objects.link(o); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.convert(target='CURVE'); o = bpy.context.object
    d = []; xs = []
    P = lambda v: f'{v[0]:.1f} {-v[1]:.1f}'
    for sp in o.data.splines:
        b = sp.bezier_points
        if not len(b): continue
        d.append('M'+P(b[0].co)); xs += [p.co[0] for p in b]
        for i in range(len(b)): a, e = b[i], b[(i+1) % len(b)]; d.append(f'C{P(a.handle_right)} {P(e.handle_left)} {P(e.co)}')
        d.append('Z')
    out[s] = {'d': ''.join(d), 'x0': min(xs), 'x1': max(xs)}
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'letters.json'), 'w'))
