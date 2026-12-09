"""meshkit — small procedural-modelling toolkit on top of bmesh.

Every primitive is built in a temporary bmesh in *local* space and then appended
into a Part (one bmesh per material) with a transform.  While appending we write

  UVMap   : tiling UVs (world box projection by default)
  UVMask  : (moss/dirt amount, wetness exposure)
  Col     : albedo tint (multiplied with the texture in the game shader)

Conventions: metres, Z up, +Y is "into the scene" (towards the main hall).
"""
import bpy, bmesh, math, random
from mathutils import Vector, Matrix, noise

TAU = math.pi * 2.0
RNG = random.Random(20261204)


# ----------------------------------------------------------------- math helpers
def T(x=0.0, y=0.0, z=0.0):
    return Matrix.Translation((x, y, z))


def R(axis, deg):
    return Matrix.Rotation(math.radians(deg), 4, axis)


def S(x, y=None, z=None):
    if y is None:
        y = x
    if z is None:
        z = x
    return Matrix.Diagonal((x, y, z, 1.0))


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(x, a=0.0, b=1.0):
    return a if x < a else (b if x > b else x)


def smoothstep(a, b, x):
    if a == b:
        return 0.0 if x < a else 1.0
    t = clamp((x - a) / (b - a))
    return t * t * (3.0 - 2.0 * t)


def rnd(a=0.0, b=1.0):
    return RNG.uniform(a, b)


def fbm(p, octaves=3, freq=1.0):
    """Fractal value noise in roughly [-1, 1]."""
    v = 0.0
    a = 1.0
    tot = 0.0
    q = Vector(p) * freq
    for _ in range(octaves):
        v += a * noise.noise(q)
        tot += a
        a *= 0.5
        q = q * 2.03
    return v / tot


def beam_matrix(p0, p1, up=Vector((0, 0, 1))):
    """Matrix whose local Z runs p0->p1, local Y is 'up-ish', origin at the midpoint."""
    p0 = Vector(p0)
    p1 = Vector(p1)
    z = (p1 - p0)
    if z.length < 1e-9:
        z = Vector((0, 0, 1))
    z.normalize()
    if abs(z.dot(up)) > 0.999:
        x = Vector((1, 0, 0))
        y = Vector((0, 1, 0)) if z.z > 0 else Vector((0, -1, 0))
    else:
        x = up.cross(z).normalized()
        y = z.cross(x).normalized()
    m = Matrix((
        (x.x, y.x, z.x, (p0.x + p1.x) * 0.5),
        (x.y, y.y, z.y, (p0.y + p1.y) * 0.5),
        (x.z, y.z, z.z, (p0.z + p1.z) * 0.5),
        (0.0, 0.0, 0.0, 1.0),
    ))
    return m


# ------------------------------------------------------------------------ Part
class Part:
    """Geometry accumulator for one material."""

    def __init__(self, name, uvscale=1.0, albedo=(0.5, 0.5, 0.5), rough=0.8, metal=0.0,
                 emissive=None, emissive_strength=0.0, double=False, bake=True, lmscale=1.0):
        self.name = name
        self.bake = bake          # False -> not part of the lightmap atlas (lit in real time only)
        self.lmscale = lmscale    # lightmap texel density relative to the rest (roof tiles etc. get less)
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.lm = self.bm.loops.layers.uv.new("UVLightmap")
        self.mk = self.bm.loops.layers.uv.new("UVMask")
        self.col = self.bm.loops.layers.float_color.new("Col")
        self.uvscale = uvscale
        self.albedo = albedo
        self.rough = rough
        self.metal = metal
        self.emissive = emissive
        self.emissive_strength = emissive_strength
        self.double = double
        self.tris = 0

    def to_object(self, coll):
        me = bpy.data.meshes.new(self.name)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.new(self.name, me)
        coll.objects.link(ob)
        return ob


def _moss(co, n, amount):
    if amount <= 0.0:
        return 0.0
    up = 0.35 + 0.65 * clamp(n.z)
    v = 0.5 + 0.5 * fbm(co, 3, 0.55)
    low = clamp(1.0 - co.z * 0.35)          # more moss near the ground
    return clamp(amount * up * low * smoothstep(0.35, 0.8, v) * 1.6)


def _wet(n, k):
    if k is None:
        return clamp(0.25 + 0.75 * max(n.z, 0.0))
    return k


def append(part, tmp, mat=None, uv="box", uvscale=None, uv_off=None, tint=None, tint_var=0.0,
           smooth=None, moss=0.0, wet=None, mask=None, uv_rot=False):
    """Append temporary bmesh `tmp` into `part` (tmp is freed).

    uv: 'box' (world box projection) | 'box_local' (projection in tmp space)
        | 'cyl' (cylindrical around local Z) | 'keep' (tmp already has a 'UVMap' layer)
    mask: explicit (moss, wet) tuple, otherwise computed.
    """
    M = mat if mat is not None else Matrix.Identity(4)
    Rm = M.to_3x3()
    Minv = None
    us = part.uvscale if uvscale is None else uvscale
    if uv_off is None:
        uv_off = (RNG.random() * 5.0, RNG.random() * 5.0)
    if tint is None:
        tint = (1.0, 1.0, 1.0)
    tmp.normal_update()
    bm = part.bm
    keep = None
    if uv == "keep":
        keep = tmp.loops.layers.uv.get("UVMap")
    vmap = {}
    for v in tmp.verts:
        vmap[v] = bm.verts.new(M @ v.co)
    if uv in ("box_local", "cyl"):
        Minv = M.inverted()
    for f in tmp.faces:
        try:
            nf = bm.faces.new([vmap[v] for v in f.verts])
        except ValueError:
            continue
        part.tris += len(f.verts) - 2
        n = (Rm @ f.normal)
        if n.length > 1e-12:
            n.normalize()
        else:
            n = Vector((0, 0, 1))
        if smooth is not None:
            nf.smooth = smooth
        else:
            nf.smooth = f.smooth
        c = tint
        if tint_var:
            k = 1.0 + (RNG.random() * 2.0 - 1.0) * tint_var
            c = (tint[0] * k, tint[1] * k, tint[2] * k)
        ln = f.normal
        for ls, ld in zip(f.loops, nf.loops):
            co = ld.vert.co
            if uv == "keep":
                if keep is not None:
                    u, v_ = ls[keep].uv
                else:
                    u, v_ = 0.0, 0.0
                ld[part.uv].uv = (u, v_)
            else:
                if uv == "box_local":
                    p = ls.vert.co
                    ax = (abs(ln.x), abs(ln.y), abs(ln.z))
                else:
                    p = co
                    ax = (abs(n.x), abs(n.y), abs(n.z))
                if ax[2] >= ax[0] and ax[2] >= ax[1]:
                    u, v_ = p.x, p.y
                elif ax[0] >= ax[1]:
                    u, v_ = p.y, p.z
                else:
                    u, v_ = p.x, p.z
                if uv == "cyl":
                    lp = Minv @ co
                    ang = math.atan2(lp.y, lp.x)
                    rr = math.sqrt(lp.x * lp.x + lp.y * lp.y)
                    u, v_ = ang * max(rr, 0.05), lp.z
                if uv_rot:
                    u, v_ = v_, u
                ld[part.uv].uv = (u * us + uv_off[0], v_ * us + uv_off[1])
            ld[part.col] = (c[0], c[1], c[2], 1.0)
            if mask is not None:
                m0, m1 = mask(co) if callable(mask) else mask
            else:
                m0 = _moss(co, n, moss)
                m1 = _wet(n, wet)
            ld[part.mk].uv = (m0, m1)
    tmp.free()


# ------------------------------------------------------------------- primitives
def bm_box(size, chamfer=0.0, segs=1, drop_bottom=False):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
    if chamfer > 0.0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=chamfer, offset_type='OFFSET',
                        segments=segs, profile=0.5, affect='EDGES')
    bm.normal_update()
    if drop_bottom:
        kill = [f for f in bm.faces if f.normal.z < -0.95]
        if kill:
            bmesh.ops.delete(bm, geom=kill, context='FACES')
        bm.normal_update()
    return bm


def bm_cyl(r0, r1, h, segs=16, caps=True, smooth=True):
    """Cone/cylinder along Z, centred at the origin. r0 = bottom radius."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=segs,
                          radius1=max(r0, 1e-4), radius2=max(r1, 1e-4), depth=h)
    bm.normal_update()
    if smooth:
        for f in bm.faces:
            f.smooth = abs(f.normal.z) < 0.9
    return bm


def bm_lathe(profile, segs=24, cap_bottom=False, cap_top=False, smooth=True, phase=0.0):
    """Revolve (r, z) profile (bottom -> top) around Z."""
    bm = bmesh.new()
    rings = []
    for (r, z) in profile:
        r = max(r, 1e-4)
        ring = []
        for i in range(segs):
            a = phase + TAU * i / segs
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new([a[i], a[j], b[j], b[i]])
            f.smooth = smooth
    if cap_bottom:
        bm.faces.new(list(reversed(rings[0]))).smooth = False
    if cap_top:
        bm.faces.new(rings[-1]).smooth = False
    bm.normal_update()
    return bm


def bm_tube(points, radii, segs=8, cap=True, smooth=True, up=Vector((0, 0, 1)), phase=0.0):
    """Sweep a circle along a polyline. radii: float or per-point list."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    tans = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        if t.length < 1e-9:
            t = Vector((0, 0, 1))
        tans.append(t.normalized())
    u0 = Vector(up)
    if abs(tans[0].dot(u0)) > 0.95:
        u0 = Vector((1, 0, 0))
    nrm = (u0 - tans[0] * u0.dot(tans[0])).normalized()
    bm = bmesh.new()
    rings = []
    for i in range(n):
        t = tans[i]
        nrm = (nrm - t * nrm.dot(t))
        if nrm.length < 1e-6:
            nrm = t.orthogonal()
        nrm.normalize()
        b = t.cross(nrm)
        r = radii[i] if isinstance(radii, (list, tuple)) else radii
        ring = []
        for k in range(segs):
            a = phase + TAU * k / segs
            ring.append(bm.verts.new(pts[i] + (nrm * math.cos(a) + b * math.sin(a)) * r))
        rings.append(ring)
    for i in range(n - 1):
        a, b2 = rings[i], rings[i + 1]
        for k in range(segs):
            j = (k + 1) % segs
            bm.faces.new([a[k], a[j], b2[j], b2[k]]).smooth = smooth
    if cap:
        bm.faces.new(list(reversed(rings[0]))).smooth = False
        bm.faces.new(rings[-1]).smooth = False
    bm.normal_update()
    return bm


def bm_grid(func, nu, nv, smooth=True, flip=False):
    """Parametric surface func(u, v) -> Vector, u,v in [0,1]."""
    bm = bmesh.new()
    vs = [[bm.verts.new(func(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for j in range(nv):
            q = [vs[i][j], vs[i + 1][j], vs[i + 1][j + 1], vs[i][j + 1]]
            if flip:
                q.reverse()
            bm.faces.new(q).smooth = smooth
    bm.normal_update()
    return bm


def bm_prism(pts2d, z0, z1, smooth=False):
    """Extrude a 2D polygon (x, y) from z0 to z1. Polygon must be simple (CCW)."""
    bm = bmesh.new()
    lo = [bm.verts.new((p[0], p[1], z0)) for p in pts2d]
    hi = [bm.verts.new((p[0], p[1], z1)) for p in pts2d]
    n = len(pts2d)
    bm.faces.new(list(reversed(lo))).smooth = False
    bm.faces.new(hi).smooth = False
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([lo[i], lo[j], hi[j], hi[i]]).smooth = smooth
    bm.normal_update()
    return bm


def bm_quad(p0, p1, p2, p3, uvs=((0, 0), (1, 0), (1, 1), (0, 1))):
    """Single quad with explicit UVs (for textured panels)."""
    bm = bmesh.new()
    bm.loops.layers.uv.new("UVMap")
    uvl = bm.loops.layers.uv.get("UVMap")
    vs = [bm.verts.new(Vector(p)) for p in (p0, p1, p2, p3)]
    f = bm.faces.new(vs)
    for lp, uv in zip(f.loops, uvs):
        lp[uvl].uv = uv
    bm.normal_update()
    return bm


def bm_disc(r, segs=12, z=0.0):
    bm = bmesh.new()
    vs = [bm.verts.new((r * math.cos(TAU * i / segs), r * math.sin(TAU * i / segs), z)) for i in range(segs)]
    bm.faces.new(vs).smooth = False
    bm.normal_update()
    return bm


# ------------------------------------------------------------- higher-level adds
def add_box(part, center, size, rot=None, chamfer=0.0, **kw):
    m = T(*center)
    if rot is not None:
        m = m @ rot
    append(part, bm_box(size, chamfer), m, **kw)


def add_beam(part, p0, p1, w, h, chamfer=0.0, up=Vector((0, 0, 1)), **kw):
    """Box whose length runs p0 -> p1. Local Z = length (grain direction with uv='box_local')."""
    p0 = Vector(p0)
    p1 = Vector(p1)
    ln = (p1 - p0).length
    kw.setdefault("uv", "box_local")
    append(part, bm_box((w, h, ln), chamfer), beam_matrix(p0, p1, up), **kw)


def add_cyl(part, p0, p1, r0, r1=None, segs=12, caps=True, **kw):
    if r1 is None:
        r1 = r0
    p0 = Vector(p0)
    p1 = Vector(p1)
    ln = (p1 - p0).length
    kw.setdefault("uv", "cyl")
    append(part, bm_cyl(r0, r1, ln, segs, caps), beam_matrix(p0, p1), **kw)


def add_lathe(part, base, profile, segs=24, cap_bottom=False, cap_top=False, smooth=True,
              phase=0.0, mat=None, **kw):
    kw.setdefault("uv", "cyl")
    m = T(*base)
    if mat is not None:
        m = m @ mat
    append(part, bm_lathe(profile, segs, cap_bottom, cap_top, smooth, phase), m, **kw)


def add_tube(part, points, radii, segs=8, mat=None, **kw):
    append(part, bm_tube(points, radii, segs), mat, **kw)
