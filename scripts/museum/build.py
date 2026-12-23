"""
Builds the static museum (architecture, furniture, scanned specimens) and bakes
its path-traced lighting. Reads the same layout.json / materials.json the site uses.

  python build.py <work dir> [--res 1.0] [--spp 128] [--only room,room] [--nobake]

Needs `pip install bpy numpy pillow`. <work dir> holds the downloaded CC0 sources
(see scripts/museum/README.md). Everything here is written in the site's axes
(x right, y up, z toward the entrance) and flipped to Blender's on creation.
"""
import bpy, json, math, os, sys, time
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', '..', 'src', 'components', 'museum')
WORK = os.path.abspath(sys.argv[1])
def arg(name, default):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default
RES = float(arg('--res', '1')); SPP = int(arg('--spp', '128'))
ONLY = [r for r in arg('--only', '').split(',') if r]
BAKE = '--nobake' not in sys.argv
OUT = os.path.join(WORK, 'out'); os.makedirs(OUT, exist_ok=True)

L = json.load(open(os.path.join(SRC, 'layout.json')))
MATS = json.load(open(os.path.join(SRC, 'materials.json')))
AVG = json.load(open(os.path.join(WORK, 'avg.json')))
ROOMS = L['rooms']; DOORS = L['doors']

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c]

# ---------------------------------------------------------------- materials
BM = {}
for name, m in MATS.items():
    mat = bpy.data.materials.new(name); mat.use_nodes = True
    b = mat.node_tree.nodes['Principled BSDF']
    c = lin(m['tint'])
    if 'tex' in m and not m.get('flat'):
        c = [a * t for a, t in zip(AVG[m['tex']], c)]
    b.inputs['Base Color'].default_value = (*c, 1)
    b.inputs['Roughness'].default_value = m['rough']
    b.inputs['Metallic'].default_value = m.get('metal', 0)
    if 'emit' in m:
        b.inputs['Emission Color'].default_value = (*lin(m['emit']), 1)
        b.inputs['Emission Strength'].default_value = m['emitPower']
    BM[name] = mat

# ---------------------------------------------------------------- mesh batches
class Batch:
    """Collects faces for one output object: verts, per-corner normals, uvs, material."""
    def __init__(s, name): s.name = name; s.v = []; s.f = []; s.n = []; s.uv = []; s.m = []; s.slots = []
    def slot(s, mat):
        if mat not in s.slots: s.slots.append(mat)
        return s.slots.index(mat)
    def face(s, pts, mat, normals=None, uvs=None):
        a, b, c = (np.array(p, float) for p in pts[:3])
        fn = np.cross(b - a, c - a); fn = fn / (np.linalg.norm(fn) or 1)
        if normals is not None and fn @ np.mean(np.array(normals, float), 0) < 0:      # wound the wrong way round
            pts = list(pts)[::-1]; normals = list(normals)[::-1]; uvs = list(uvs)[::-1] if uvs is not None else None; fn = -fn
        i = len(s.v); s.v += [tuple(p) for p in pts]; s.f.append(tuple(range(i, i + len(pts))))
        s.n += [tuple(n) for n in normals] if normals is not None else [tuple(fn)] * len(pts)
        if uvs is None:
            k = 1 / MATS[mat].get('m', 1); ax = int(np.argmax(abs(fn)))
            if ax == 1: uvs = [(p[0] * k, -p[2] * k) for p in pts]
            elif ax == 0: uvs = [(p[2] * k, p[1] * k) for p in pts]
            else: uvs = [(p[0] * k, p[1] * k) for p in pts]
        s.uv += uvs; s.m.append(s.slot(mat))
    def build(s):
        if not s.f: return None
        me = bpy.data.meshes.new(s.name)
        me.from_pydata([(x, -z, y) for x, y, z in s.v], [], s.f)
        uv = me.uv_layers.new(name='UVMap')
        uv.data.foreach_set('uv', np.array(s.uv, 'f').ravel())
        for m in s.slots: me.materials.append(BM[m])
        me.polygons.foreach_set('material_index', s.m)
        me.polygons.foreach_set('use_smooth', [True] * len(s.f))
        me.normals_split_custom_set([(x, -z, y) for x, y, z in s.n])
        me.update()
        ob = bpy.data.objects.new(s.name, me); scene.collection.objects.link(ob)
        return ob

LM = {r: Batch('lm_' + r) for r in ROOMS}   # lightmapped: big flat architecture
VL = {r: Batch('vl_' + r) for r in ROOMS}   # vertex-lit: furniture and small detail

class Xf:
    """Local frame: rotate about y by rot degrees then translate."""
    def __init__(s, x=0, y=0, z=0, rot=0):
        a = math.radians(rot); s.o = np.array([x, y, z], float)
        s.R = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
    def p(s, v): return tuple(s.R @ np.array(v, float) + s.o)
    def d(s, v): return tuple(s.R @ np.array(v, float))
ID = Xf()

def quad_grid(b, xf, o, du, dv, mat, n, step):
    """A quad split into cells so vertex lighting has something to hold on to."""
    o, du, dv = (np.array(k, float) for k in (o, du, dv))
    nu = max(1, int(math.ceil(np.linalg.norm(du) / step))); nv = max(1, int(math.ceil(np.linalg.norm(dv) / step)))
    nn = xf.d(n); k = 1 / MATS[mat].get('m', 1); ax = int(np.argmax(np.abs(n)))
    def uv(p):
        if ax == 1: return (p[0] * k, -p[2] * k)
        if ax == 0: return (p[2] * k, p[1] * k)
        return (p[0] * k, p[1] * k)
    for i in range(nu):
        for j in range(nv):
            c = [o + du * (i + a) / nu + dv * (j + e) / nv for a, e in ((0, 0), (1, 0), (1, 1), (0, 1))]
            b.face([xf.p(q) for q in c], mat, [nn] * 4, [uv(q) for q in c])

AX = [((1, 0, 0), (0, 0, -1), (0, 1, 0)), ((-1, 0, 0), (0, 0, 1), (0, 1, 0)),
      ((0, 1, 0), (1, 0, 0), (0, 0, -1)), ((0, -1, 0), (1, 0, 0), (0, 0, 1)),
      ((0, 0, 1), (1, 0, 0), (0, 1, 0)), ((0, 0, -1), (-1, 0, 0), (0, 1, 0))]

def box(b, x0, x1, y0, y1, z0, z1, mat, xf=ID, bev=0.006, step=0.12, skip=()):
    """Box with rounded-looking edges: chamfers whose normals blend between the two faces."""
    lo = np.array([x0, y0, z0], float); hi = np.array([x1, y1, z1], float)
    c = (lo + hi) / 2; h = (hi - lo) / 2; bev = min(bev, h.min() * .5)
    for i, (n, u, v) in enumerate(AX):
        if i in skip: continue
        n, u, v = (np.array(k, float) for k in (n, u, v))
        hu = abs(u) @ h - bev; hv = abs(v) @ h - bev; hn = abs(n) @ h
        o = c + n * hn - u * hu - v * hv
        quad_grid(b, xf, o, u * 2 * hu, v * 2 * hv, mat, n, step)
    if bev <= 0: return
    k = 1 / MATS[mat].get('m', 1)
    for a in range(3):                       # 12 edge chamfers
        p, q = [(1, 2), (2, 0), (0, 1)][a]
        for sp in (-1, 1):
            for sq in (-1, 1):
                def pt(t, on_p):
                    r = np.zeros(3); r[a] = t * (h[a] - bev)
                    r[p] = sp * (h[p] if on_p else h[p] - bev); r[q] = sq * (h[q] - bev if on_p else h[q]); return c + r
                np_, nq = np.zeros(3), np.zeros(3); np_[p] = sp; nq[q] = sq
                fi = [p * 2 + (0 if sp > 0 else 1), q * 2 + (0 if sq > 0 else 1)]
                if fi[0] in skip or fi[1] in skip: continue
                ns = max(1, int(math.ceil(2 * h[a] / step)))
                for s in range(ns):
                    t0, t1 = -1 + 2 * s / ns, -1 + 2 * (s + 1) / ns
                    P = [pt(t0, True), pt(t1, True), pt(t1, False), pt(t0, False)]; N = [np_, np_, nq, nq]
                    if sp * sq < 0: P.reverse(); N.reverse()
                    b.face([xf.p(x) for x in P], mat, [xf.d(x) for x in N], [((x[0] + x[2]) * k, x[1] * k) for x in P])

def cyl(b, cx, cz, r, y0, y1, mat, xf=ID, seg=24, r1=None, caps=(1, 1), step=.3):
    r1 = r if r1 is None else r1; ny = max(1, int(math.ceil((y1 - y0) / step))); k = 1 / MATS[mat].get('m', 1)
    for i in range(seg):
        a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
        for j in range(ny):
            t0, t1 = j / ny, (j + 1) / ny; ra, rb = r + (r1 - r) * t0, r + (r1 - r) * t1; ya, yb = y0 + (y1 - y0) * t0, y0 + (y1 - y0) * t1
            P = [(cx + rr * math.sin(a), y, cz + rr * math.cos(a)) for a, rr, y in ((a0, ra, ya), (a1, ra, ya), (a1, rb, yb), (a0, rb, yb))]
            N = [(math.sin(a), 0, math.cos(a)) for a in (a0, a1, a1, a0)]
            b.face([xf.p(p) for p in P], mat, [xf.d(n) for n in N], [(a * r * k, y * k) for a, y in ((a0, ya), (a1, ya), (a1, yb), (a0, yb))])
        for on, y, rr, s in ((caps[0], y0, r, -1), (caps[1], y1, r1, 1)):
            if on and rr > 0:
                nr = max(1, int(rr / .2))
                for q in range(nr):
                    i0, i1 = rr * q / nr, rr * (q + 1) / nr
                    P = [(cx + d * math.sin(a), y, cz + d * math.cos(a)) for a, d in ((a0, i0), (a0, i1), (a1, i1), (a1, i0))]
                    if q == 0: P = P[1:] if False else [P[0], P[1], P[2]]
                    if s < 0: P = P[::-1]
                    b.face([xf.p(p) for p in P], mat, [(0, s, 0)] * len(P), [(p[0] * k, -p[2] * k) for p in P])

def panel(b, o, du, dv, mat, holes=()):
    """Flat lightmapped quad with rectangular holes given in (u0,u1,v0,v1) metres."""
    o, du, dv = (np.array(k, float) for k in (o, du, dv)); U = np.linalg.norm(du); V = np.linalg.norm(dv); du /= U; dv /= V
    us = sorted({0, U, *[h[0] for h in holes], *[h[1] for h in holes]}); vs = sorted({0, V, *[h[2] for h in holes], *[h[3] for h in holes]})
    for a, c in zip(us, us[1:]):
        for e, f in zip(vs, vs[1:]):
            mu, mv = (a + c) / 2, (e + f) / 2
            if any(h[0] < mu < h[1] and h[2] < mv < h[3] for h in holes): continue
            b.face([o + du * p + dv * q for p, q in ((a, e), (c, e), (c, f), (a, f))], mat)

# ---------------------------------------------------------------- architecture
WALLS = {'atrium': 'limestone', 'matter': 'paint_teal', 'life': 'paint_sage', 'energy': 'paint_char', 'computing': 'paint_clay', 'space': 'paint_navy'}
FLOORS = {'atrium': 'terrazzo', 'matter': 'concrete', 'life': 'parquet', 'energy': 'concrete', 'computing': 'parquet', 'space': 'granite'}
SKY = (-6, 6, -12.5, 12.5)          # atrium roof opening
ENTRY = (-4, 4, 5.2)                 # frosted entrance glazing on the south wall

def wall_holes(room, side):
    """Door openings on a wall, as intervals along that wall in world units."""
    out = []; R = ROOMS[room]
    for d in DOORS:
        if room not in (d['a'], d['b']): continue
        if d['axis'] == 'x' and side in 'WE':
            if (side == 'W' and abs(R['x'][0] - d['at'][1]) < .01) or (side == 'E' and abs(R['x'][1] - d['at'][0]) < .01): out.append((d['c'] - d['w'] / 2, d['c'] + d['w'] / 2, d['h']))
        if d['axis'] == 'z' and side in 'NS':
            if (side == 'N' and abs(R['z'][0] - d['at'][1]) < .01) or (side == 'S' and abs(R['z'][1] - d['at'][0]) < .01): out.append((d['c'] - d['w'] / 2, d['c'] + d['w'] / 2, d['h']))
    return out

for r, R in ROOMS.items():
    b = LM[r]; (x0, x1), (z0, z1), h = R['x'], R['z'], R['h']; w = WALLS[r]
    panel(b, (x0, 0, z1), (x1 - x0, 0, 0), (0, 0, z0 - z1), FLOORS[r])
    cm = 'plaster' if r == 'atrium' else 'paint_dark'
    holes = [(SKY[0] - x0, SKY[1] - x0, SKY[2] - z0, SKY[3] - z0)] if r == 'atrium' else []
    panel(b, (x0, h, z0), (x1 - x0, 0, 0), (0, 0, z1 - z0), cm, holes)
    def H(side, base, sign): return [((a - base) * sign if sign > 0 else (base - c), (c - base) * sign if sign > 0 else (base - a), 0, hh) for a, c, hh in wall_holes(r, side)]
    panel(b, (x0, 0, z1), (0, 0, z0 - z1), (0, h, 0), w, H('W', z1, -1))
    panel(b, (x1, 0, z0), (0, 0, z1 - z0), (0, h, 0), w, H('E', z0, 1))
    panel(b, (x0, 0, z0), (x1 - x0, 0, 0), (0, h, 0), w, H('N', x0, 1))
    sh = H('S', x1, -1)
    if r == 'atrium': sh.append((x1 - ENTRY[1], x1 - ENTRY[0], 0, ENTRY[2]))
    panel(b, (x1, 0, z1), (x0 - x1, 0, 0), (0, h, 0), w, sh)
    # skirting
    v = VL[r]; sk = 'steel_black' if r != 'atrium' else 'limestone'; hgt = .12 if r != 'atrium' else .32; t = .02 if r != 'atrium' else .05
    def runs(side, a0, a1):
        cuts = sorted((a, c) for a, c, _ in wall_holes(r, side)); 
        if r == 'atrium' and side == 'S': cuts.append((ENTRY[0], ENTRY[1]))
        p = a0
        for a, c in cuts: yield p, a; p = c
        yield p, a1
    for a, c in runs('W', z0, z1): box(v, x0, x0 + t, 0, hgt, a, c, sk, step=.3, skip=(1, 3))
    for a, c in runs('E', z0, z1): box(v, x1 - t, x1, 0, hgt, a, c, sk, step=.3, skip=(0, 3))
    for a, c in runs('N', x0, x1): box(v, a, c, 0, hgt, z0, z0 + t, sk, step=.3, skip=(5, 3))
    for a, c in runs('S', x0, x1): box(v, a, c, 0, hgt, z1 - t, z1, sk, step=.3, skip=(4, 3))

# door reveals: floor strip, jambs, head, and a stone or steel portal on each face
for d in DOORS:
    a, c, w2, h = d['at'][0], d['at'][1], d['w'] / 2, d['h']; k = d['c']; b = LM[d['a']]
    m = 'limestone' if d['a'] == 'atrium' else 'oak'
    def P(along, y, cross): return (cross, y, along) if d['axis'] == 'x' else (along, y, cross)
    f = [P(k - w2, 0, a), P(k + w2, 0, a), P(k + w2, 0, c), P(k - w2, 0, c)]
    def reveal(q, n, mt): b.face(q, mt, [n] * 4)
    cross = (lambda q: (0, 0, q)) if d['axis'] == 'x' else (lambda q: (q, 0, 0))
    reveal(f, (0, 1, 0), 'terrazzo' if d['a'] == 'atrium' else FLOORS[d['a']])
    reveal([P(k - w2, h, a), P(k + w2, h, a), P(k + w2, h, c), P(k - w2, h, c)], (0, -1, 0), m)
    reveal([P(k - w2, 0, a), P(k - w2, 0, c), P(k - w2, h, c), P(k - w2, h, a)], cross(1), m)
    reveal([P(k + w2, 0, a), P(k + w2, 0, c), P(k + w2, h, c), P(k + w2, h, a)], cross(-1), m)
    for face, sgn, rm in ((a, -1, None), (c, 1, None)):
        rm = d['a'] if ((d['axis'] == 'x' and abs(ROOMS[d['a']]['x'][0 if sgn > 0 else 1] - face) < .01) or (d['axis'] == 'z' and abs(ROOMS[d['a']]['z'][0 if sgn > 0 else 1] - face) < .01)) else d['b']
        v = VL[rm]; fm = 'limestone' if rm == 'atrium' else 'steel_black'; t = .14 if rm == 'atrium' else .05; bw = .34 if rm == 'atrium' else .07
        lo, hi = (face, face + t) if sgn > 0 else (face - t, face)
        for u0, u1, y0, y1 in ((k - w2 - bw, k - w2, 0, h + bw), (k + w2, k + w2 + bw, 0, h + bw), (k - w2, k + w2, h, h + bw)):
            if d['axis'] == 'x': box(v, lo, hi, y0, y1, u0, u1, fm, step=.25, bev=.012)
            else: box(v, u0, u1, y0, y1, lo, hi, fm, step=.25, bev=.012)

# atrium: light well, roof frame, pilasters, cornice, entrance screen, floor inlay
A = LM['atrium']; V = VL['atrium']; (sx0, sx1, sz0, sz1) = SKY; top = 11.7
panel(A, (sx0, 10, sz0), (sx1 - sx0, 0, 0), (0, top - 10, 0), 'plaster')
A.face([(sx1, 10, sz1), (sx0, 10, sz1), (sx0, top, sz1), (sx1, top, sz1)], 'plaster')
A.face([(sx0, 10, sz1), (sx0, 10, sz0), (sx0, top, sz0), (sx0, top, sz1)], 'plaster')
A.face([(sx1, 10, sz0), (sx1, 10, sz1), (sx1, top, sz1), (sx1, top, sz0)], 'plaster')
for i in range(11):
    z = sz0 + (sz1 - sz0) * i / 10
    box(V, sx0, sx1, top - .42, top - .3, z - .05, z + .05, 'steel_white', step=.4)
    box(V, sx0, sx1, top - .05, top + .05, z - .05, z + .05, 'steel_white', step=.4)
    if i < 11:
        for j in range(9): 
            x = sx0 + (sx1 - sx0) * j / 8
            box(V, x - .02, x + .02, top - .32, top, z - .02, z + .02, 'steel_white', step=.4, bev=0)
for j in range(9):
    x = sx0 + (sx1 - sx0) * j / 8
    box(V, x - .035, x + .035, top - .04, top + .06, sz0, sz1, 'steel_white', step=.5)
for sx in (-1, 1):
    for z in (-14.2, -3.4, 0.0, 3.4, 14.2):
        x0, x1 = sorted((sx * 9, sx * 8.72)); hw = .5 if z else .5
        box(V, x0, x1, .32, 9.1, z - hw, z + hw, 'limestone', step=.35, bev=.015, skip=((0 if sx > 0 else 1),))
        x0, x1 = sorted((sx * 9, sx * 8.66)); box(V, x0, x1, 0, .34, z - hw - .06, z + hw + .06, 'limestone', step=.3, bev=.015)
    x0, x1 = sorted((sx * 9, sx * 8.6)); box(V, x0, x1, 9.1, 9.42, -15, 15, 'limestone', step=.4, bev=.02)
    x0, x1 = sorted((sx * 8.95, sx * 8.68)); box(V, x0, x1, 9.42, 9.45, -15, 15, 'led', step=.5, bev=0)
for sz in (-1, 1):
    z0, z1 = sorted((sz * 15, sz * 14.6)); box(V, -8.6, 8.6, 9.1, 9.42, z0, z1, 'limestone', step=.4, bev=.02)
    z0, z1 = sorted((sz * 14.95, sz * 14.68)); box(V, -8.6, 8.6, 9.42, 9.45, z0, z1, 'led', step=.5, bev=0)
# oak slat screens on the end walls above the doors
for sz, x_r in ((-1, (-8.3, 8.3)), (1, (-8.3, 8.3))):
    x = x_r[0]
    while x < x_r[1]:
        z0, z1 = sorted((sz * 15, sz * 14.93)); box(V, x, x + .055, 5.75, 9.0, z0, z1, 'oak', step=.5, bev=.004, skip=(4 if sz > 0 else 5, 3)); x += .11
# entrance: frosted glazing in a black steel frame
A.face([(ENTRY[1], 0, 15.12), (ENTRY[0], 0, 15.12), (ENTRY[0], ENTRY[2], 15.12), (ENTRY[1], ENTRY[2], 15.12)], 'frost')
for x in np.linspace(ENTRY[0], ENTRY[1], 5): box(V, x - .04, x + .04, 0, ENTRY[2], 14.96, 15.1, 'steel_black', step=.4)
for y in (0.04, 2.55, ENTRY[2] - .04): box(V, ENTRY[0], ENTRY[1], y - .04, y + .04, 14.97, 15.09, 'steel_black', step=.4)
for x in (-.18, .18): cyl(V, x, 14.86, .018, .75, 1.75, 'brass', seg=12)
# brass inlay: lines across the floor and rings (atom orbits) round the pendulum
def strip(x0, x1, z0, z1, y=.0015): A_ = V; A_.face([(x0, y, z1), (x1, y, z1), (x1, y, z0), (x0, y, z0)], 'brass')
for z in (-3.4, 0, 3.4, 11.2):
    for s in range(24): strip(-8.6 + s * 17.2 / 24, -8.6 + (s + 1) * 17.2 / 24, z - .012, z + .012)
for x in (-4.6, 4.6):
    for s in range(20): strip(x - .012, x + .012, -14.6 + s * 25.8 / 20, -14.6 + (s + 1) * 25.8 / 20)
for tilt in (0, 60, 120):
    c, s_ = math.cos(math.radians(tilt)), math.sin(math.radians(tilt)); N = 96; ring = []
    for i in range(N):
        t = 2 * math.pi * i / N
        ring.append([((rx * math.cos(t)) * c - (rz * math.sin(t)) * s_, .0018 + tilt * 1e-5, -8.4 + (rx * math.cos(t)) * s_ + (rz * math.sin(t)) * c) for rx, rz in ((3.55, 1.62), (3.58, 1.65))])
    for i in range(N): V.face([ring[i][0], ring[(i + 1) % N][0], ring[(i + 1) % N][1], ring[i][1]], 'brass', [(0, 1, 0)] * 4)

# side halls and the space hall: ceiling beams and light tracks
SPOTS = []                                                   # (room, head position, target, watts, cone, colour)
WARM = (1.0, .80, .60); NEUT = (1.0, .90, .78); COOL = (.72, .84, 1.0)
def head(room, p, t):
    d = np.array(t, float) - np.array(p, float); d /= np.linalg.norm(d)
    b = VL[room]; up = np.array([0, 1, 0.01]); u = np.cross(up, d); u /= np.linalg.norm(u); w = np.cross(d, u); p = np.array(p, float)
    def ring(r, o): return [p + d * o + u * r * math.cos(a) + w * r * math.sin(a) for a in np.linspace(0, 2 * math.pi, 15)[:-1]]
    A0, A1, I = ring(.055, -.16), ring(.055, .06), ring(.045, .045); n = 14
    for i in range(n):
        j = (i + 1) % n; nr = lambda q: tuple((q - p - d * ((q - p) @ d)) / .055)
        b.face([A0[i], A0[j], A1[j], A1[i]], 'steel_black', [nr(A0[i]), nr(A0[j]), nr(A1[j]), nr(A1[i])])
        b.face([A1[i], A1[j], I[j], I[i]], 'steel_black')
    b.face(I, 'lens'); b.face(A0[::-1], 'steel_black')
for r in ('matter', 'life', 'energy', 'computing', 'space'):
    R = ROOMS[r]; (x0, x1), (z0, z1), h = R['x'], R['z'], R['h']; v = VL[r]
    if r != 'space':
        n = 6
        for i in range(1, n): z = z0 + (z1 - z0) * i / n; box(v, x0, x1, h - .38, h, z - .07, z + .07, 'oak' if r in ('matter', 'life', 'computing') else 'oak_dark', step=.5, skip=(2,))
    for x in ((x0 + 3.2), (x0 + x1) / 2, (x1 - 3.2)):
        y = h - .5 if r != 'space' else h - 1.6
        box(v, x - .018, x + .018, y, y + .035, z0 + .8, z1 - .8, 'steel_black', step=.6, bev=0)
        for z in np.linspace(z0 + 1.6, z1 - 1.6, 5): cyl(v, x, z, .006, y, h, 'steel_black', seg=6, caps=(0, 0), step=2)

def spot(room, x, z, target, watts, cone=34, col=WARM):
    h = ROOMS[room]['h']; y = (h - .62) if room not in ('space', 'atrium') else (h - 1.75 if room == 'space' else 8.9)
    watts *= {'atrium': 1, 'space': 15, 'energy': 5}.get(room, 6)
    SPOTS.append((room, (x, y, z), target, watts, cone, col)); head(room, (x, y, z), target)

# ---------------------------------------------------------------- furniture
WOOD = {'atrium': 'oak', 'matter': 'oak', 'life': 'oak', 'computing': 'oak', 'energy': 'oak_dark', 'space': 'oak_dark'}
def station(s):
    v = VL[s['room']]; xf = Xf(s['x'], 0, s['z'], s['rot']); w, d = s['w'] / 2, s['d'] / 2; wood = WOOD[s['room']]
    slab = 'slab_black' if s['room'] in ('energy', 'space') else 'slab_white'; led = 'led_cool' if s['room'] == 'space' else 'led'
    if s['form'] in ('table', 'wall'):
        fz = d - .34
        box(v, -w + .14, w - .14, 0, .1, -d + (.14 if s['form'] == 'table' else 0), d - .14, 'steel_black', xf, step=.2)
        box(v, -w + .15, w - .15, .1, .112, -d + .15, d - .12, led, xf, bev=0, step=.2)
        box(v, -w + .05, w - .05, .125, .8, -d + (.05 if s['form'] == 'table' else 0), d - .07, 'steel_black', xf, step=.12)
        # oak slats around the body
        def slats(a0, a1, place):
            n = int((a1 - a0) / .062)
            for i in range(n): place(a0 + i * (a1 - a0) / n, (a1 - a0) / n * .66)
        slats(-w + .05, w - .05, lambda a, t: box(v, a, a + t, .13, .8, d - .075, d - .045, wood, xf, bev=.003, step=.34, skip=(5,)))
        z_back = -d + (.05 if s['form'] == 'table' else .02)
        for sx in (-1, 1):
            slats(z_back, d - .075, lambda a, t, sx=sx: box(v, *sorted((sx * (w - .055), sx * (w - .025))), .13, .8, a, a + t, wood, xf, bev=.003, step=.34, skip=((1 if sx > 0 else 0),)))
        if s['form'] == 'table': slats(-w + .05, w - .05, lambda a, t: box(v, a, a + t, .13, .8, -d + .045, -d + .075, wood, xf, bev=.003, step=.34, skip=(4,)))
        box(v, -w, w, .88, .92, -d, fz, slab, xf, bev=.006, step=.07, skip=(4,))
        box(v, -w, w, .8, .88, -d, fz + .02, slab, xf, bev=.004, step=.1, skip=(2,))
        # sloped control deck
        y0, y1 = .8, .92; ang = math.atan2(y1 - y0, .34); n = (0, math.cos(ang), math.sin(ang))
        quad_grid(v, xf, (-w, y0, d), (2 * w, 0, 0), (0, y1 - y0, -.34), slab, n, .07)
        quad_grid(v, xf, (-w, .765, d), (2 * w, 0, 0), (0, y0 - .765, 0), slab, (0, 0, 1), .1)
        quad_grid(v, xf, (-w, .765, fz), (2 * w, 0, 0), (0, 0, .34), slab, (0, -1, 0), .2)
        for sx in (-1, 1):
            P = [(sx * w, .765, fz), (sx * w, .765, d), (sx * w, y0, d), (sx * w, y1, fz)]
            v.face([xf.p(p) for p in (P if sx < 0 else P[::-1])][::-1], slab)
    if s['form'] == 'wall':
        box(v, -w, w, .92, 2.62, -d, -d + .07, 'steel_black', xf, step=.14)
        box(v, -w + .03, w - .03, .92, 2.585, -d + .071, -d + .083, 'slab_black' if s['room'] in ('energy', 'space') else wood, xf, bev=.002, step=.12)
        box(v, -w, w, 2.62, 2.66, -d, -d + .28, 'steel_black', xf, step=.14)
        box(v, -w + .06, w - .06, 2.612, 2.62, -d + .12, -d + .22, led, xf, bev=0, step=.2)
    if s['form'] == 'table':                                  # free-standing title post
        px, pz = -w - .42, d - .12
        box(v, px - .24, px + .24, 0, .025, pz - .17, pz + .17, 'steel_black', xf, step=.12)
        box(v, px - .3, px + .3, .55, 1.62, pz - .025, pz + .025, 'steel_black', xf, step=.12)
        for q in (-.2, .2): box(v, px + q - .015, px + q + .015, .02, .56, pz - .015, pz + .015, 'steel_black', xf, step=.2)
    if s['form'] == 'ring':
        for r_, y, hh, m in ((2.2, 0, .1, 'granite'), (2.12, .1, .5, wood), (2.2, .6, .05, 'slab_white')):
            seg = 96
            for i in range(seg):
                a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg; ri = 1.86
                S = lambda a, q, yy: xf.p((q * math.sin(a), yy, q * math.cos(a)))
                nO = [(math.sin(a), 0, math.cos(a)) for a in (a0, a1, a1, a0)]
                U = [(a * r_, yy) for a, yy in ((a0, y), (a1, y), (a1, y + hh), (a0, y + hh))]
                v.face([S(a0, r_, y), S(a1, r_, y), S(a1, r_, y + hh), S(a0, r_, y + hh)], m, nO, U)
                v.face([S(a1, ri, y), S(a0, ri, y), S(a0, ri, y + hh), S(a1, ri, y + hh)], m, [(-n[0], 0, -n[2]) for n in (nO[1], nO[0], nO[0], nO[1])], U)
                v.face([S(a0, ri, y + hh), S(a0, r_, y + hh), S(a1, r_, y + hh), S(a1, ri, y + hh)], m, [(0, 1, 0)] * 4)
        cyl(v, 0, 0, 1.86, 0, .03, 'slab_black', xf, seg=72, caps=(0, 1))
        px, pz = 1.75, 2.25
        cyl(v, px, pz, .16, 0, .03, 'steel_black', xf); cyl(v, px, pz, .03, .03, .98, 'steel_black', xf, seg=12)
        px = -1.75; cyl(v, px, pz, .16, 0, .03, 'steel_black', xf); cyl(v, px, pz, .03, .03, .98, 'steel_black', xf, seg=12)
    if s['form'] == 'arcade':
        side = [(-.42, 0), (.40, 0), (.40, .78), (.46, .86), (.30, 1.0), (.12, 1.05), (-.02, 1.58), (.2, 1.66), (.2, 1.92), (-.42, 1.92)]
        for sx in (-1, 1):
            x0, x1 = sorted((sx * .36, sx * .4))
            for x, nx in ((x0, -1), (x1, 1)):
                P = [(x, y, z) for z, y in side]; v.face([xf.p(p) for p in (P if nx < 0 else P[::-1])], 'slab_black')
            for i in range(len(side)):
                (z0, y0), (z1, y1) = side[i], side[(i + 1) % len(side)]
                v.face([xf.p(p) for p in ((x0, y0, z0), (x1, y0, z0), (x1, y1, z1), (x0, y1, z1))], 'brass')
        for (z0, y0), (z1, y1), m in (((.36, .06), (.36, .78), 'oak_dark'), ((.36, .78), (.42, .85), 'steel_black'), ((.42, .85), (.28, .98), 'steel_black'), ((.28, .98), (.1, 1.03), 'steel_black'), ((-.04, 1.6), (.17, 1.67), 'steel_black'), ((-.42, 1.9), (-.42, 0), 'steel_black')):
            v.face([xf.p(p) for p in ((-.36, y0, z0), (.36, y0, z0), (.36, y1, z1), (-.36, y1, z1))], m)
        v.face([xf.p(p) for p in ((-.36, 1.9, .2), (.36, 1.9, .2), (.36, 1.9, -.42), (-.36, 1.9, -.42))], 'steel_black')

for s in L['stations']: station(s)
for h in L['heroes']:
    v = VL[h['room'] if 'room' in h else ('atrium' if h['id'] == 'triceratops' else 'space')]; wood = 'slab_white' if h['id'] == 'triceratops' else 'slab_black'
    if h['id'] == 'apollo':
        cyl(v, h['x'], h['z'], h['w'] / 2 - .1, 0, .08, 'steel_black', seg=64, caps=(0, 0)); cyl(v, h['x'], h['z'], h['w'] / 2 - .08, .08, .1, 'led_cool', seg=64, caps=(0, 0)); cyl(v, h['x'], h['z'], h['w'] / 2, .1, h['h'], wood, seg=72)
        for a in range(0, 360, 45): cyl(v, h['x'] + 1.25 * math.cos(math.radians(a)), h['z'] + 1.25 * math.sin(math.radians(a)), .035, h['h'], .82, 'steel_black', seg=12)
    else:
        x0, x1, z0, z1 = h['x'] - h['w'] / 2, h['x'] + h['w'] / 2, h['z'] - h['d'] / 2, h['z'] + h['d'] / 2
        box(v, x0 + .1, x1 - .1, 0, .07, z0 + .1, z1 - .1, 'steel_black', step=.25); box(v, x0 + .11, x1 - .11, .07, .085, z0 + .11, z1 - .11, 'led', bev=0, step=.25)
        box(v, x0, x1, .1, h['h'], z0, z1, wood, step=.12, bev=.012)
CASES = L['cases']
for c in CASES:
    v = VL[c['room']]; xf = Xf(c['x'], 0, c['z'], c['rot']); w, d = c['w'] / 2, c['d'] / 2; wood = WOOD[c['room']]
    box(v, -w + .05, w - .05, 0, .06, -d + .05, d - .05, 'steel_black', xf, step=.15)
    box(v, -w, w, .06, c['base'] - .03, -d, d, 'plaster' if c['room'] in ('atrium',) else wood, xf, step=.12, bev=.008)
    box(v, -w, w, c['base'] - .03, c['base'], -d, d, 'slab_black' if c['prop'] != 'whale677' else 'steel_black', xf, step=.05, bev=.004)
for q in L['benches']:
    v = VL['atrium']; xf = Xf(q['x'], 0, q['z'], q['rot']); w = q['w'] / 2
    for sx in (-1, 1): box(v, sx * (w - .3) - .03, sx * (w - .3) + .03, 0, .34, -.2, .2, 'brass', xf, step=.1)
    box(v, -w, w, .34, .4, -.26, .26, 'oak', xf, step=.1, bev=.01); box(v, -w + .02, w - .02, .4, .48, -.24, .24, 'leather', xf, step=.06, bev=.025)
for q in L['planters']:
    v = VL['atrium']; cyl(v, q['x'], q['z'], .4, 0, .62, 'ceramic', seg=40, r1=.52, caps=(0, 0)); cyl(v, q['x'], q['z'], .46, .54, .56, 'soil', seg=32, caps=(0, 1)); cyl(v, q['x'], q['z'], .52, .62, .63, 'ceramic', seg=40, r1=.47, caps=(0, 0))

# lettering
FONT = bpy.data.fonts.load(os.path.join(WORK, 'font.ttf'))
def letters(text, room, pos, size, facing, mat='letters'):
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = text; cu.font = FONT; cu.size = size; cu.extrude = size * .06; cu.bevel_depth = size * .008; cu.bevel_resolution = 0; cu.align_x = 'CENTER'; cu.resolution_u = 3; cu.space_character = 1.04
    ob = bpy.data.objects.new('t', cu); scene.collection.objects.link(ob); dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    xf = Xf(*pos, facing); me.calc_loop_triangles(); b = VL[room]
    for t in me.loop_triangles: b.face([xf.p(me.vertices[i].co) for i in t.vertices], mat)
    bpy.data.objects.remove(ob)
for d in DOORS[:5]:
    nm = ROOMS[d['b']]['name']; y = d['h'] + .55
    if d['axis'] == 'x': s = -1 if d['c'] and d['at'][0] < 0 else 1; letters(nm, 'atrium', (s * 8.93, y, d['c']), .52, 90 if s < 0 else -90, 'steel_black')
    else: letters(nm, 'atrium', (0, 5.12, -14.92), .52, 0, 'steel_black')
letters('Turtle Rock', 'atrium', (0, 7.55, 14.86), .95, 180); letters('Science Museum', 'atrium', (0, 6.45, 14.86), .7, 180)

# ---------------------------------------------------------------- light plan
for s in L['stations']:
    if s['room'] == 'atrium': continue
    a = math.radians(s['rot']); f = np.array([math.sin(a), 0, math.cos(a)]); r_ = np.array([math.cos(a), 0, -math.sin(a)]); P = np.array([s['x'], .9, s['z']])
    dist = 1.9 if s['form'] != 'table' else 2.3
    for q in (-.62, .62): p = P + f * dist + r_ * q * s['w'] * .7; spot(s['room'], p[0], p[2], tuple(P + r_ * q * s['w'] * .35), 58 if s['room'] != 'space' else 120, 40, NEUT if s['room'] != 'life' else WARM)
    if s['form'] == 'wall':
        for q in (-.3, .3): p = P + f * 1.5 + r_ * q * s['w']; spot(s['room'], p[0], p[2], tuple(P - f * s['d'] / 2 + r_ * q * s['w'] + np.array([0, .9, 0])), 55, 38, WARM)
for c in CASES:
    if c['room'] == 'atrium': continue
    a = math.radians(c['rot']); f = np.array([math.sin(a), 0, math.cos(a)]); r_ = np.array([math.cos(a), 0, -math.sin(a)])
    n = 3 if c['w'] > 3 else 1
    for i in range(n):
        o = (i - (n - 1) / 2) * c['w'] / n; p = np.array([c['x'], 0, c['z']]) + f * 1.25 + r_ * o; t = np.array([c['x'], c['base'] + .15, c['z']]) + r_ * o
        spot(c['room'], p[0], p[2], tuple(t), 60 if c['room'] != 'space' else 110, 30 if n == 1 else 42)
for r, x, z in (('matter', -12.5, -9), ('matter', -20.5, -4), ('life', -12.5, 9), ('life', -20.5, 4.5), ('energy', 12.5, -9), ('energy', 20.5, -4), ('computing', 12.5, 9), ('computing', 20.5, 4.5)):
    spot(r, x, z, (x, 0, z + .4), 60 if r != 'energy' else 35, 80)
for dx, dz, w in ((-3.2, 3.6, 330), (3.4, 3.2, 330), (0, 4.6, 260), (3.6, -3, 200)): spot('space', 6 + dx, -22.6 + dz, (6, 1.9, -22.6), w, 46, NEUT)
for x in (-10.5, -3.5, 3.5, 10.5): SPOTS.append(('space', (x, .2, -31.2), (x, 7, -32), 90, 100, (.22, .42, 1)))
for z in (-28, -21): 
    for sx in (-1, 1): SPOTS.append(('space', (sx * 11.3, .2, z), (sx * 12, 7, z), 70, 100, (.22, .42, 1)))
for dx, dz in ((-3.8, 4.2), (3.8, 4.2), (-4, -3.5), (4, -3.5)): spot('atrium', dx * 1.75, 4.6 + dz * 1.1, (0, 1.6, 4.6), 420, 38, NEUT)
for x, z in ((-7.6, 0), (7.6, 0)): spot('atrium', x * .62, z + 1.2, (x, 1.3, z), 260, 22, WARM)

for i, (room, p, t, w, cone, col) in enumerate(SPOTS):
    ld = bpy.data.lights.new('s%d' % i, 'SPOT'); ld.energy = w; ld.spot_size = math.radians(cone); ld.spot_blend = .75; ld.shadow_soft_size = .045; ld.color = col
    ob = bpy.data.objects.new('s%d' % i, ld); d = np.array(t, float) - np.array(p, float); d /= np.linalg.norm(d); q = np.array(p, float) + d * .07
    ob.location = (q[0], -q[2], q[1]); ob.rotation_euler = Vector((d[0], -d[2], d[1])).to_track_quat('-Z', 'Y').to_euler(); scene.collection.objects.link(ob)

FILL = {'matter': 760, 'life': 680, 'energy': 620, 'computing': 700, 'space': 900}
for r, p in FILL.items():                                    # large soft ceiling panels, invisible to camera
    R = ROOMS[r]; a = bpy.data.lights.new('fill_' + r, 'AREA'); a.shape = 'RECTANGLE'; a.size = (R['x'][1] - R['x'][0]) * .8; a.size_y = (R['z'][1] - R['z'][0]) * .8; a.energy = p; a.color = (1, .93, .84) if r != 'space' else (.62, .76, 1)
    u = bpy.data.lights.new('up_' + r, 'AREA'); u.shape = 'RECTANGLE'; u.size, u.size_y = a.size, a.size_y; u.energy = p * .22; u.color = a.color      # and a wash back up on the beams
    q = bpy.data.objects.new('up_' + r, u); q.location = (sum(R['x']) / 2, -sum(R['z']) / 2, R['h'] - 1.3); q.rotation_euler = (math.pi, 0, 0); q.visible_glossy = False; scene.collection.objects.link(q)
    o = bpy.data.objects.new('fill_' + r, a); o.location = (sum(R['x']) / 2, -sum(R['z']) / 2, R['h'] - .45); o.visible_glossy = False; scene.collection.objects.link(o)
w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes['Background']
env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(os.path.join(WORK, 'src_tex', 'sky.hdr')); nt.links.new(env.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 1.15
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 7.5; sun.angle = math.radians(1.1); sun.color = (1, .91, .78)
so = bpy.data.objects.new('sun', sun); so.rotation_euler = Vector((-.62, .22, -1)).normalized().to_track_quat('-Z', 'Y').to_euler(); scene.collection.objects.link(so)
# portal lights help the skylight converge
pt = bpy.data.lights.new('portal', 'AREA'); pt.shape = 'RECTANGLE'; pt.size = 12; pt.size_y = 25; pt.cycles.is_portal = True
po = bpy.data.objects.new('portal', pt); po.location = (0, 0, 11.75); scene.collection.objects.link(po)
# the hanging moon, lit from inside
M = L['moon']; bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=M['r'], location=(M['x'], -M['z'], M['y'])); mo = bpy.context.object; mo.name = 'moonlight'
mm = bpy.data.materials.new('moonlight'); mm.use_nodes = True; e = mm.node_tree.nodes['Principled BSDF']; e.inputs['Emission Color'].default_value = (.93, .95, 1, 1); e.inputs['Emission Strength'].default_value = .8; mo.data.materials.append(mm)

objs_lm = {r: b.build() for r, b in LM.items()}; objs_vl = {r: b.build() for r, b in VL.items()}

# ---------------------------------------------------------------- scanned specimens and props
def bounds(obs):
    P = [o.matrix_world @ v.co for o in obs for v in o.data.vertices]; a = np.array(P); return a.min(0), a.max(0)
def imp(path, name, pick=None, max_tris=None):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=path); new = [o for o in bpy.data.objects if o not in before]
    me = [o for o in new if o.type == 'MESH' and (pick is None or any(k in o.name for k in pick))]
    for o in me:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    for o in [o for o in new if o not in me]: bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in me: o.select_set(True)
    bpy.context.view_layer.objects.active = me[0]
    if len(me) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.data.calc_loop_triangles(); n = len(ob.data.loop_triangles)
    if max_tris and n > max_tris:
        md = ob.modifiers.new('d', 'DECIMATE'); md.ratio = max_tris / n; bpy.ops.object.modifier_apply(modifier='d')
    return ob
def place(ob, x, y, z, rot, size, pre=None):
    """size = largest horizontal extent in metres; stands the object on y."""
    if pre: ob.data.transform(pre)
    a, b = bounds([ob]); c = (a + b) / 2; s = size / max(b[0] - a[0], b[1] - a[1])
    ob.data.transform(Matrix.Translation((x, -z, y)) @ Matrix.Rotation(math.radians(rot), 4, 'Z') @ Matrix.Scale(s, 4) @ Matrix.Translation((-c[0], -c[1], -a[2])))
    return ob
PROPS = {}
def add(ob, room): PROPS.setdefault(room, []).append(ob)
PRE = {'smilodon': Matrix.Rotation(math.radians(78), 4, 'Y'), 'lightbulb_01': None, 'pocket_watch': Matrix.Rotation(math.radians(-72), 4, 'X'), 'lambis_shell': None}
ROT = {'whale677': 0, 'classic_laptop': 0, 'lambis_shell': 20, 'boulder_01': 40}
for c in CASES:
    p = c['prop']; f = os.path.join(WORK, 'opt', p + '.glb') if p in ('smilodon', 'whale677') else os.path.join(WORK, 'ph_mod', p, p + '.gltf')
    ob = imp(f, p, max_tris={'boulder_01': 24000, 'whale677': 70000}.get(p, 16000))
    if p == 'whale677':
        a, b = bounds([ob]); e = b - a
        if e[1] > e[0]: PRE[p] = Matrix.Rotation(math.radians(90), 4, 'Z')
    add(place(ob, c['x'], c['base'] + .002, c['z'], c['rot'] + ROT.get(p, 0), c['size'], PRE.get(p)), c['room'])
tri = imp(os.path.join(WORK, 'opt', 'triceratops.glb'), 'triceratops')
t = L['heroes'][0]; add(place(tri, t['x'], t['h'], t['z'], float(arg('--trirot', '0')), 6.1, Matrix.Rotation(math.radians(float(arg('--trix', '-90'))), 4, 'Y')), 'atrium')
ap = imp(os.path.join(WORK, 'opt', 'apollo.glb'), 'apollo'); t = L['heroes'][1]
add(place(ap, t['x'], .8, t['z'], 25, 3.95, Matrix.Rotation(math.radians(float(arg('--apx', '0'))), 4, 'X') @ Matrix.Rotation(math.radians(float(arg('--apy', '0'))), 4, 'Y')), 'space')
for i, q in enumerate(L['planters']):
    k = 'dacb'[i]; ob = imp(os.path.join(WORK, 'ph_mod', 'pachira_aquatica_01', 'pachira_aquatica_01.gltf'), 'tree%d' % i, pick=['_bark_' + 'd', '_leaves_' + 'd'], max_tris=22000)
    a, b = bounds([ob]); s = (2.9 + .25 * i) / (b[2] - a[2]); c = (a + b) / 2
    ob.data.transform(Matrix.Translation((q['x'], -q['z'], .54)) @ Matrix.Rotation(i * 1.9, 4, 'Z') @ Matrix.Scale(s, 4) @ Matrix.Translation((-c[0], -c[1], -a[2]))); add(ob, 'atrium')
def wallprop(p, room, x, y, z, rot, size, mt=8000):
    ob = imp(os.path.join(WORK, 'ph_mod', p, p + '.gltf'), p, max_tris=mt); a, b = bounds([ob]); c = (a + b) / 2; s = size / max(b - a)
    ob.data.transform(Matrix.Translation((x, -z, y)) @ Matrix.Rotation(math.radians(rot), 4, 'Z') @ Matrix.Scale(s, 4) @ Matrix.Translation((-c[0], -c[1], -c[2]))); add(ob, room)
wallprop('korean_fire_extinguisher_01', 'atrium', 8.75, .33, 11.3, -90, .62)
wallprop('WetFloorSign_01', 'atrium', 2.9, .312, -12.7, 200, .62)
wallprop('Television_01', 'matter', -13.0, 1.17, -1.32, 180, .62)

# ---------------------------------------------------------------- bake
scene.render.engine = 'CYCLES'; C = scene.cycles; C.device = 'CPU'; C.samples = SPP; C.max_bounces = 7; C.diffuse_bounces = 6; C.glossy_bounces = 2; C.transmission_bounces = 2; C.transparent_max_bounces = 6; C.caustics_reflective = False; C.caustics_refractive = False; C.sample_clamp_indirect = 6; C.use_denoising = False; C.use_auto_tile = False
bk = scene.render.bake; bk.use_pass_direct = True; bk.use_pass_indirect = True; bk.use_pass_color = False; bk.margin = 6; bk.margin_type = 'EXTEND'
LMRES = {'atrium': 4096, 'space': 2048, 'matter': 2048, 'life': 2048, 'energy': 2048, 'computing': 2048}
rooms = ONLY or list(ROOMS)
def only(ob):
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
meta = {}
for r, ob in objs_lm.items():                                 # second UV set
    only(ob); me = ob.data; uv2 = me.uv_layers.new(name='UVLight'); me.uv_layers.active = uv2
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.lightmap_pack(PREF_CONTEXT='ALL_FACES', PREF_PACK_IN_ONE=True, PREF_NEW_UVLAYER=False, PREF_BOX_DIV=12, PREF_MARGIN_DIV=.08); bpy.ops.object.mode_set(mode='OBJECT')

def settle(pos, nrm, edges, E, rounds, k):
    """Vertices that sit on the same spot and face the same way must hold the same light, or
    neighbouring cells show up as a checkerboard. Then relax the leftover grain along edges."""
    key = np.concatenate([np.round(pos / 5e-4), np.round(nrm * 6)], 1).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); n = inv.max() + 1
    cnt = np.bincount(inv, minlength=n).astype('f8'); V = np.stack([np.bincount(inv, E[:, c], n) / cnt for c in range(3)], 1)
    a, b = inv[edges[:, 0]], inv[edges[:, 1]]; ok = a != b; a, b = np.r_[a[ok], b[ok]], np.r_[b[ok], a[ok]]; deg = np.maximum(np.bincount(a, minlength=n), 1)
    near = lambda: np.stack([np.bincount(a, V[b, c], n) / deg for c in range(3)], 1)
    M = near(); dark = V.mean(1) < .3 * M.mean(1); V[dark] = .45 * M[dark]      # a corner touching another solid reads zero; one black corner would smear over its whole cell
    for _ in range(rounds): V = V * (1 - k) + near() * k
    return V[inv]
class matte:
    """While one prop bakes, make it plain and non-metal. The bake asks for incoming light, but Cycles
    gets that by dividing by the diffuse color, so metal or black materials would store no light at all."""
    def __init__(s, ob): s.t = [m.node_tree for m in ob.data.materials if m and m.node_tree]; s.undo = []
    def __enter__(s):
        for t in s.t:
            for b in [n for n in t.nodes if n.type == 'BSDF_PRINCIPLED']:
                for k, v in (('Base Color', (.6, .6, .6, 1)), ('Metallic', 0)):
                    i = b.inputs[k]; src = i.links[0].from_socket if i.links else None
                    s.undo.append((t, i, src, tuple(i.default_value) if k == 'Base Color' else i.default_value))
                    if src: t.links.remove(i.links[0])
                    i.default_value = v
    def __exit__(s, *_):
        for t, i, src, v in s.undo:
            i.default_value = v
            if src: t.links.new(src, i)
t0 = time.time()
if BAKE:
    for r in [] if '--keeplm' in sys.argv else rooms:           # --keeplm: only redo the light on furniture and props
        ob = objs_lm[r]; n = max(64, int(LMRES[r] * RES)); img = bpy.data.images.new('L_' + r, n, n, float_buffer=True, is_data=True)
        for m in ob.data.materials:
            nd = m.node_tree.nodes.new('ShaderNodeTexImage'); nd.image = img; nd.name = 'BAKE'; m.node_tree.nodes.active = nd
        only(ob); bpy.ops.object.bake(type='DIFFUSE', target='IMAGE_TEXTURES'); a = np.array(img.pixels[:], 'f').reshape(n, n, 4)
        np.save(os.path.join(OUT, 'lm_%s.npy' % r), a[..., :3].astype('f2'))
        for m in ob.data.materials: m.node_tree.nodes.remove(m.node_tree.nodes['BAKE'])
        print('BAKED lm', r, round(time.time() - t0), flush=True)
    C.samples = max(32, SPP * 2)
    for r in rooms:
        for ob in [objs_vl[r]] + PROPS.get(r, []):
            ca = ob.data.color_attributes.new('Lit', 'FLOAT_COLOR', 'POINT'); ob.data.color_attributes.active_color = ca
            for i in reversed([i for i, x in enumerate(ob.data.color_attributes) if x.name != 'Lit']): ob.data.color_attributes.remove(ob.data.color_attributes[i])
            ob.data.color_attributes.active_color = ob.data.color_attributes['Lit']
            ob.data.color_attributes.render_color_index = 0      # what the exporter writes
            only(ob)
            with matte(ob): bpy.ops.object.bake(type='DIFFUSE', target='VERTEX_COLORS')
            ca = ob.data.color_attributes['Lit']; n = len(ca.data); a = np.empty(n * 4, 'f'); ca.data.foreach_get('color', a); a = a.reshape(n, 4)
            me = ob.data; pos = np.empty(n * 3, 'f'); me.vertices.foreach_get('co', pos); pos = pos.reshape(n, 3); nr = np.empty(n * 3, 'f')
            if ob in objs_vl.values(): nr = np.array([(x, -z, y) for x, y, z in VL[r].n], 'f')
            else: me.vertices.foreach_get('normal', nr); nr = nr.reshape(n, 3)
            ed = np.empty(len(me.edges) * 2, 'i'); me.edges.foreach_get('vertices', ed)
            a[:, :3] = settle(pos, nr, ed.reshape(-1, 2), a[:, :3], 2 if ob in objs_vl.values() else 1, .45)
            # stored as sqrt(E / 16) so it survives 8-bit quantisation
            a[:, :3] = np.sqrt(np.clip(a[:, :3], 0, 16) / 16); a[:, 3] = 1; ca.data.foreach_set('color', a.ravel())
        print('BAKED vl', r, round(time.time() - t0), flush=True)
def export(name, obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name), export_format='GLB', use_selection=True, export_yup=True, export_tangents=False, export_animations=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True, export_image_format='AUTO')
for r in rooms:
    export('room_%s.glb' % r, [objs_lm[r], objs_vl[r]])
    if PROPS.get(r): export('props_%s.glb' % r, PROPS[r])
tri_n = {o.name: len(o.data.polygons) for o in list(objs_lm.values()) + list(objs_vl.values())}; print('FACES', tri_n)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'museum.blend')); print('DONE', round(time.time() - t0))
