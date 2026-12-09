"""props — set dressing: stone lanterns, incense burner, braziers, tree, statues, graves, rubble, banners."""
import math
from mathutils import Vector, Matrix
from meshkit import *
from layout import *
from arch import panel_quad


def ellipse(a, b, n=9):
    """Half-ellipse lathe profile from (0, 0) to (0, 2b)."""
    return [(a * math.sin(math.pi * i / (n - 1)), b - b * math.cos(math.pi * i / (n - 1))) for i in range(n)]


# --------------------------------------------------------------- stone lantern
def stone_lantern(P, x, y, z=0.0, lit=True, lying=False, s=1.0):
    part = P["stone_carved"]
    if lying:
        M = T(x, y, z + 0.38 * s) @ R('Z', rnd(0, 360)) @ R('Y', 82) @ S(s)
    else:
        M = T(x, y, z) @ R('Z', rnd(0, 60)) @ R('X', rnd(-1.5, 1.5)) @ S(s)

    def lathe(profile, segs, **kw):
        kw.setdefault("uv", "cyl")
        kw.setdefault("moss", 0.45)
        append(part, bm_lathe(profile, segs, **{k: v for k, v in kw.items() if k not in ("uv", "moss")}), M,
               **{k: v for k, v in kw.items() if k in ("uv", "moss")})

    lathe([(0.42, 0), (0.42, 0.12), (0.36, 0.16), (0.36, 0.26), (0.30, 0.30)], 6, cap_top=True, smooth=False)
    lathe([(0.15, 0.30), (0.13, 0.36), (0.12, 0.95), (0.15, 1.0), (0.15, 1.06)], 12)
    lathe([(0.16, 1.06), (0.34, 1.16), (0.38, 1.24), (0.38, 1.28), (0.30, 1.30)], 6, cap_top=True, smooth=False)
    for i in range(6):                                   # fire-box posts
        a = TAU * i / 6
        append(part, bm_box((0.07, 0.07, 0.38), 0.008), M @ T(0.27 * math.cos(a), 0.27 * math.sin(a), 1.49) @
               R('Z', math.degrees(a)), uv="box", moss=0.3)
    append(part, bm_lathe([(0.0, 1.30), (0.30, 1.30), (0.30, 1.33), (0.0, 1.33)], 6, smooth=False), M, uv="cyl", moss=0.3)

    # hexagonal roof with upturned corners
    bm = bmesh.new()
    K = 4
    rings = []
    for k in range(K + 1):
        t = k / K
        r = lerp(0.54, 0.07, t)
        zz = 1.68 + 0.36 * (t ** 1.6)
        ring = []
        for i in range(12):
            a = TAU * i / 12
            corner = (i % 2 == 0)
            rr = r * (1.0 if corner else 0.866)
            ring.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), zz + (0.1 * (1 - t) ** 2 if corner else 0.0))))
        rings.append(ring)
    for k in range(K):
        for i in range(12):
            j = (i + 1) % 12
            bm.faces.new([rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]])
    bm.faces.new(rings[K])
    bm.normal_update()
    append(part, bm, M, uv="box", moss=0.5)
    append(part, bm_lathe([(0.0, 1.68), (0.54, 1.68)], 6, smooth=False), M, uv="box", moss=0.3)   # soffit
    lathe([(0.05, 2.03), (0.09, 2.08), (0.07, 2.15), (0.0, 2.22)], 10)
    if lit:
        append(P["glow"], bm_lathe([(0.0, 0.0), (0.035, 0.03), (0.03, 0.08), (0.0, 0.14)], 8), M @ T(0, 0, 1.36), uv="cyl",
               mask=(0.0, 0.0))
        return M @ Vector((0, 0, 1.44))
    return None


# -------------------------------------------------------------- incense burner
def incense_burner(P, x, y, z=0.0):
    blk = P["stone_block"]
    add_box(blk, (x, y, z + 0.16), (2.3, 2.3, 0.32), chamfer=0.035, uv="box", moss=0.45)
    add_box(blk, (x, y, z + 0.37), (1.75, 1.75, 0.10), chamfer=0.02, uv="box", moss=0.3)
    zb = z + 0.42
    br = P["bronze"]
    for i in range(3):
        a = TAU * i / 3 + 0.5
        c, s = math.cos(a), math.sin(a)
        pts = [(x + 0.42 * c, y + 0.42 * s, zb), (x + 0.50 * c, y + 0.50 * s, zb + 0.25),
               (x + 0.44 * c, y + 0.44 * s, zb + 0.5), (x + 0.36 * c, y + 0.36 * s, zb + 0.62)]
        add_tube(br, pts, [0.07, 0.085, 0.09, 0.1], 10, uv="box")
    add_lathe(br, (x, y, zb + 0.55), [(0.20, 0.0), (0.42, 0.05), (0.56, 0.20), (0.60, 0.38), (0.56, 0.52), (0.50, 0.56),
                                      (0.62, 0.62), (0.64, 0.68), (0.60, 0.70), (0.52, 0.66), (0.50, 0.60)], 32,
              cap_bottom=True)
    for sg in (-1, 1):
        pts = [(x + sg * 0.61, y + 0.17 * math.cos(math.pi * k / 8), zb + 1.20 + 0.24 * math.sin(math.pi * k / 8))
               for k in range(9)]
        add_tube(br, pts, 0.035, 8, uv="box")
    # relief band
    append(br, bm_lathe([(0.605, 0.0), (0.625, 0.02), (0.625, 0.06), (0.605, 0.08)], 32), T(x, y, zb + 0.92), uv="cyl")
    append(P["ash"], bm_disc(0.5, 24, zb + 1.14), T(x, y, 0), uv="box", mask=(0.0, 0.0))
    for i in range(7):
        a = rnd(0, TAU)
        rr = rnd(0.0, 0.3)
        bx, by = x + rr * math.cos(a), y + rr * math.sin(a)
        ln = rnd(0.28, 0.5)
        add_cyl(P["wood_raw"], (bx, by, zb + 1.12), (bx + rnd(-0.05, 0.05), by + rnd(-0.05, 0.05), zb + 1.12 + ln), 0.006,
                segs=5, mask=(0.0, 0.0))
        add_lathe(P["glow"], (bx, by, zb + 1.12 + ln), [(0.0, 0.0), (0.012, 0.01), (0.0, 0.03)], 5, mask=(0.0, 0.0))
    return Vector((x, y, zb + 1.2))


# -------------------------------------------------------------------- brazier
def brazier(P, x, y, z=0.0):
    ir = P["iron"]
    for i in range(3):
        a = TAU * i / 3 + 0.3
        c, s = math.cos(a), math.sin(a)
        pts = [(x + 0.40 * c, y + 0.40 * s, z), (x + 0.31 * c, y + 0.31 * s, z + 0.45), (x + 0.21 * c, y + 0.21 * s, z + 0.78),
               (x + 0.27 * c, y + 0.27 * s, z + 0.94)]
        add_tube(ir, pts, [0.032, 0.028, 0.026, 0.03], 6, uv="box")
    ring = [(x + 0.305 * math.cos(TAU * k / 14), y + 0.305 * math.sin(TAU * k / 14), z + 0.45) for k in range(15)]
    add_tube(ir, ring, 0.016, 6, uv="box")
    add_lathe(ir, (x, y, z + 0.82), [(0.10, 0.0), (0.26, 0.04), (0.36, 0.14), (0.40, 0.26), (0.42, 0.28), (0.40, 0.30),
                                     (0.34, 0.20), (0.24, 0.10), (0.0, 0.08)], 20)
    for i in range(6):
        a = TAU * i / 6 + rnd(-0.3, 0.3)
        p0 = Vector((x + 0.26 * math.cos(a), y + 0.26 * math.sin(a), z + 1.04))
        p1 = Vector((x - 0.2 * math.cos(a + 0.5), y - 0.2 * math.sin(a + 0.5), z + 1.14 + rnd(-0.03, 0.05)))
        add_cyl(P["charcoal"], p0, p1, 0.05, 0.042, segs=7, uv="box")
    append(P["glow"], bm_lathe(ellipse(0.12, 0.07), 8), T(x, y, z + 1.08), uv="cyl", mask=(0.0, 0.0))
    return Vector((x, y, z + 1.16))


# ------------------------------------------------------------------ dead tree
def dead_tree(P, x, y, z=0.0):
    bark = P["bark"]
    tips = []

    def branch(p0, d, length, r0, depth):
        n = 5
        pts = [p0.copy()]
        rad = [r0]
        d = d.normalized()
        for i in range(n):
            wob = Vector((rnd(-1, 1), rnd(-1, 1), rnd(-1, 1))) * (0.26 if depth else 0.12)
            trop = Vector((0, 0, 0.22 if depth < 2 else 0.06))
            d = (d + wob + trop).normalized()
            pts.append(pts[-1] + d * (length / n))
            rad.append(max(0.016, r0 * (1 - 0.42 * (i + 1) / n)))   # never thinner than a finger: thinner twigs only alias
        append(bark, bm_tube(pts, rad, 8 if depth < 2 else 5, cap=(depth >= 3)), None, uv="box")
        if depth >= 4:
            return
        nchild = 3 if depth == 0 else 2
        for c in range(nchild):
            axis = Matrix.Rotation(rnd(0, TAU), 3, d) @ d.orthogonal().normalized()
            nd = Matrix.Rotation(math.radians(rnd(24, 54)), 3, axis) @ d
            branch(pts[-1], nd, length * rnd(0.62, 0.8), rad[-1] * rnd(0.62, 0.76), depth + 1)
        if 1 <= depth <= 3 and RNG.random() < 0.75:
            tips.append(pts[2 + int(RNG.random() * 2)].copy())

    branch(Vector((x, y, z - 0.25)), Vector((0.1, 0.06, 1.0)), 3.3, 0.42, 0)
    for i in range(7):                                    # roots
        a = TAU * i / 7 + rnd(-0.3, 0.3)
        c, s = math.cos(a), math.sin(a)
        ln = rnd(0.9, 1.5)
        pts = [(x + 0.14 * c, y + 0.14 * s, z + 0.55), (x + 0.42 * c, y + 0.42 * s, z + 0.24),
               (x + 0.75 * ln * c, y + 0.75 * ln * s, z + 0.05), (x + ln * c, y + ln * s, z - 0.06)]
        append(bark, bm_tube(pts, [0.21, 0.16, 0.09, 0.03], 7), None, uv="box")
    # red ribbons
    for p in tips:
        ln = rnd(0.5, 1.15)
        w = rnd(0.05, 0.085)
        yaw = rnd(0, 360)
        M = T(p.x, p.y, p.z) @ R('Z', yaw)

        def f(u, v, ln=ln, w=w):
            return Vector(((u - 0.5) * w, 0.035 * math.sin(v * 4.0), -v * ln))

        bm = bm_grid(f, 1, 8, smooth=True)
        uvl = bm.loops.layers.uv.new("UVMap")
        for face in bm.faces:
            for lp in face.loops:
                lp[uvl].uv = (lp.vert.co.x / w + 0.5, -lp.vert.co.z / ln)
        append(P["cloth_red"], bm, M, uv="keep", mask=lambda co, p=p, ln=ln: (clamp((p.z - co.z) / ln), 0.0))
    return tips


# --------------------------------------------------------------------- banner
def banner(P, x, y, z, h=6.5, w=0.85, length=4.6, yaw=0.0):
    M = T(x, y, z) @ R('Z', yaw)
    add_box(P["stone_block"], (x, y, z + 0.2), (0.62, 0.62, 0.4), chamfer=0.035, uv="box", moss=0.5)
    append(P["wood_raw"], bm_tube([(0, 0, 0.3), (0.03, 0, h * 0.5), (0, 0, h)], [0.06, 0.05, 0.04], 8), M, uv="box")
    append(P["wood_raw"], bm_tube([(-0.08, 0, h - 0.25), (w + 0.12, 0, h - 0.25)], 0.026, 6), M, uv="box")
    ztop = h - 0.27

    def f(u, v):
        return Vector((0.1 + u * w, 0.0, ztop - v * length))

    bm = bm_grid(f, 6, 28, smooth=True)
    uvl = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        for lp in face.loops:
            lp[uvl].uv = (lp.vert.co.x / w, (ztop - lp.vert.co.z) / length)
    append(P["cloth_banner"], bm, M, uv="keep", mask=lambda co: (clamp((ztop - co.z) / length), 0.0))
    return Vector((x, y, ztop))


# ---------------------------------------------------------------------- stele
def stele(P, x, y, z, yaw=0.0, tilt=0.0):
    M = T(x, y, z) @ R('Z', yaw) @ R('X', tilt)
    append(P["stone_block"], bm_box((1.5, 0.75, 0.55), 0.04), M @ T(0, 0, 0.275), uv="box", moss=0.6)
    append(P["stone_carved"], bm_box((1.0, 0.24, 2.3), 0.03), M @ T(0, 0, 1.7), uv="box", moss=0.5)
    append(P["stone_carved"], bm_cyl(0.5, 0.5, 0.24, 20), M @ T(0, 0, 2.85) @ R('X', 90), uv="box", moss=0.5)
    panel_quad(P, "stele_face", M @ Vector((-0.4, -0.125, 0.75)), M @ Vector((0.4, -0.125, 0.75)),
               M @ Vector((0.4, -0.125, 2.75)), M @ Vector((-0.4, -0.125, 2.75)))


# -------------------------------------------------------------------- statue
def statue(P, x, y, z, yaw=0.0, headless=False, head_pos=None):
    st = P["stone_carved"]
    M = T(x, y, z) @ R('Z', yaw)
    append(st, bm_box((1.3, 1.3, 0.5), 0.04), M @ T(0, 0, 0.25), uv="box", moss=0.6)
    append(st, bm_box((1.1, 1.1, 0.25), 0.03), M @ T(0, 0, 0.625), uv="box", moss=0.5)
    append(st, bm_lathe([(0.5, 0.75), (0.56, 0.82), (0.5, 0.92), (0.44, 0.95)], 18, cap_top=True), M, uv="cyl", moss=0.4)
    z0 = 0.95
    append(st, bm_lathe(ellipse(0.52, 0.2), 16), M @ T(0, 0.02, z0 + 0.16) @ S(1.0, 0.82, 1.0), uv="box", moss=0.4)
    append(st, bm_lathe([(0.36, 0.0), (0.34, 0.25), (0.30, 0.5), (0.36, 0.72), (0.42, 0.82), (0.30, 0.9), (0.13, 0.94),
                         (0.12, 1.0)], 16), M @ T(0, 0, z0 + 0.3), uv="cyl", moss=0.3)
    for sx in (-1, 1):
        pts = [M @ Vector(p) for p in ((sx * 0.4, 0, z0 + 1.08), (sx * 0.46, -0.05, z0 + 0.75),
                                       (sx * 0.36, -0.22, z0 + 0.5), (sx * 0.12, -0.3, z0 + 0.42))]
        add_tube(st, pts, [0.13, 0.12, 0.1, 0.09], 8, uv="box")
    if not headless:
        append(st, bm_lathe(ellipse(0.19, 0.24), 14), M @ T(0, 0, z0 + 1.42), uv="cyl")
        append(st, bm_lathe([(0.1, 0), (0.11, 0.06), (0.07, 0.12), (0.0, 0.14)], 10), M @ T(0, 0.01, z0 + 1.62), uv="cyl")
    else:
        append(st, bm_cyl(0.13, 0.1, 0.12, 8), M @ T(0, 0, z0 + 1.32), uv="cyl")
    if head_pos is not None:                              # the fallen head
        H = T(*head_pos) @ R('Z', rnd(0, 360)) @ R('X', rnd(60, 100))
        append(st, bm_lathe(ellipse(0.19, 0.24), 14), H, uv="cyl", moss=0.5)
        append(st, bm_lathe([(0.1, 0), (0.11, 0.06), (0.07, 0.12), (0.0, 0.14)], 10), H @ T(0, 0.01, 0.2), uv="cyl", moss=0.5)


# --------------------------------------------------------------- sword graves
def sword_grave(P, x, y, z, tilt, yaw, length=0.95):
    M = T(x, y, z - 0.3) @ R('Z', yaw) @ R('X', tilt)
    ir = P["iron"]
    append(ir, bm_box((0.052, 0.01, length), 0.003), M @ T(0, 0, length / 2), uv="box_local")
    append(ir, bm_box((0.2, 0.035, 0.035), 0.006), M @ T(0, 0, length + 0.01), uv="box_local")
    append(P["wood_raw"], bm_cyl(0.017, 0.019, 0.22, 8), M @ T(0, 0, length + 0.13), uv="cyl")
    append(ir, bm_lathe(ellipse(0.03, 0.03), 8), M @ T(0, 0, length + 0.25), uv="cyl")
    # a strip of cloth tied to the hilt
    ln = rnd(0.25, 0.45)
    p = M @ Vector((0.06, 0, length + 0.1))

    def f(u, v):
        return Vector(((u - 0.5) * 0.04, 0.02 * math.sin(v * 5.0), -v * ln))

    bm = bm_grid(f, 1, 6, smooth=True)
    uvl = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        for lp in face.loops:
            lp[uvl].uv = (lp.vert.co.x / 0.04 + 0.5, -lp.vert.co.z / ln)
    append(P["cloth_red"], bm, T(p.x, p.y, p.z), uv="keep", mask=lambda co, p=p, ln=ln: (clamp((p.z - co.z) / ln), 0.0))


# --------------------------------------------------------- barrels and crates
def barrel(P, x, y, z, r=0.32, h=0.85, yaw=0.0):
    M = T(x, y, z) @ R('Z', yaw)
    append(P["wood_raw"], bm_lathe([(r * 0.82, 0), (r * 0.95, h * 0.25), (r, h * 0.5), (r * 0.95, h * 0.75),
                                    (r * 0.82, h)], 16, cap_top=True), M, uv="cyl")
    for t in (0.12, 0.38, 0.62, 0.88):
        rr = r * (0.82 + 0.18 * math.sin(math.pi * t)) + 0.006
        append(P["iron"], bm_lathe([(rr - 0.004, h * t - 0.02), (rr, h * t - 0.02), (rr, h * t + 0.02),
                                    (rr - 0.004, h * t + 0.02)], 16), M, uv="cyl")


def crate(P, x, y, z, size=(0.8, 0.6, 0.55), yaw=0.0):
    M = T(x, y, z) @ R('Z', yaw)
    append(P["wood_raw"], bm_box(size, 0.012), M @ T(0, 0, size[2] / 2), uv="box_local", tint_var=0.1)
    for sx in (-1, 1):
        for sy in (-1, 1):
            append(P["wood_raw"], bm_box((0.06, 0.06, size[2] + 0.01), 0.006),
                   M @ T(sx * (size[0] / 2 - 0.02), sy * (size[1] / 2 - 0.02), size[2] / 2), uv="box_local")


def vat(P, x, y, z, r=0.55, h=0.75):
    add_lathe(P["ceramic"], (x, y, z), [(r * 0.62, 0), (r * 0.9, h * 0.3), (r, h * 0.6), (r * 0.92, h * 0.9), (r * 0.8, h),
                                       (r * 0.86, h + 0.03), (r * 0.74, h), (r * 0.7, h * 0.85)], 20)
    append(P["water"], bm_disc(r * 0.72, 20, h * 0.86), T(x, y, z), uv="box", mask=(0.0, 0.0))


def weapon_rack(P, x, y, z, yaw=0.0):
    M = T(x, y, z) @ R('Z', yaw)
    for sx in (-0.8, 0.8):
        append(P["wood_raw"], bm_box((0.08, 0.08, 1.5), 0.008), M @ T(sx, 0, 0.75), uv="box_local")
        append(P["wood_raw"], bm_box((0.08, 0.6, 0.08), 0.008), M @ T(sx, 0, 0.04), uv="box_local")
    for zz in (1.35, 0.5):
        append(P["wood_raw"], bm_box((1.76, 0.07, 0.07), 0.008), M @ T(0, 0, zz), uv="box_local")
    for sx in (-0.5, -0.15, 0.2, 0.55):
        p0 = M @ Vector((sx, -0.25, 0.0))
        p1 = M @ Vector((sx, 0.05, 2.1))
        add_cyl(P["wood_raw"], p0, p1, 0.018, segs=8)
        d = (p1 - p0).normalized()
        add_cyl(P["iron"], p1, p1 + d * 0.28, 0.03, 0.002, segs=6)


def bell(P, x, y, z, yaw=0.0):
    """Bronze temple bell hanging from a timber frame."""
    M = T(x, y, z) @ R('Z', yaw)
    for sx in (-0.95, 0.95):
        append(P["wood_raw"], bm_box((0.2, 0.2, 2.7), 0.015), M @ T(sx, 0, 1.35), uv="box_local")
        append(P["wood_raw"], bm_box((0.2, 1.3, 0.16), 0.015), M @ T(sx, 0, 0.08), uv="box_local")
    append(P["wood_raw"], bm_box((2.3, 0.22, 0.24), 0.015), M @ T(0, 0, 2.62), uv="box_local")
    append(P["wood_raw"], bm_box((2.1, 0.12, 0.14), 0.012), M @ T(0, 0, 2.25), uv="box_local")
    br = P["bronze"]
    # tall temple bell: flared lip, nearly straight waist, domed shoulder
    prof = [(0.36, 0.0), (0.378, 0.02), (0.366, 0.05), (0.351, 0.12), (0.345, 0.45), (0.335, 0.8), (0.31, 0.98),
            (0.26, 1.08), (0.17, 1.15), (0.07, 1.19), (0.0, 1.2)]
    z0 = 0.95
    append(br, bm_lathe(prof, 24), M @ T(0, 0, z0), uv="cyl")
    append(br, bm_lathe([(0.0, 0.0), (0.34, 0.0), (0.351, 0.12)], 24), M @ T(0, 0, z0) @ R('X', 180), uv="cyl")

    def rad_at(zz):
        for (r0, a), (r1, b) in zip(prof, prof[1:]):
            if a <= zz <= b:
                return r0 + (r1 - r0) * (zz - a) / (b - a)
        return prof[-1][0]

    for zz in (0.16, 0.30, 0.86):                        # raised bands
        rr = rad_at(zz)
        append(br, bm_lathe([(rr, 0), (rr + 0.015, 0.012), (rr, 0.024)], 24), M @ T(0, 0, z0 + zz), uv="cyl")
    loop = [(-0.09 * math.cos(t), 0.0, z0 + 1.17 + 0.11 * math.sin(t)) for t in [math.pi * i / 8 for i in range(9)]]
    append(br, bm_tube(loop, 0.032, 8), M, uv="box")     # suspension loop, running up into the beam


# --------------------------------------------------------------------- rubble
def rubble(P, cx, cy, z, rx, ry, n=70, hmax=0.9):
    for i in range(n):
        a = rnd(0, TAU)
        rr = math.sqrt(RNG.random())
        px = cx + math.cos(a) * rx * rr
        py = cy + math.sin(a) * ry * rr
        hz = hmax * (1 - rr) ** 1.3
        s = rnd(0.12, 0.42) * (0.6 + 0.6 * (1 - rr))
        kind = RNG.random()
        if kind < 0.45:
            part = "stone_block"
            size = (s * rnd(1.0, 1.8), s * rnd(0.7, 1.2), s * rnd(0.5, 0.9))
            rot = R('Z', rnd(0, 360)) @ R('X', rnd(-25, 25)) @ R('Y', rnd(-25, 25))
        elif kind < 0.8:
            part = "brick"
            size = (s * rnd(0.9, 1.4), s * rnd(0.6, 1.0), s * rnd(0.35, 0.6))
            rot = R('Z', rnd(0, 360)) @ R('X', rnd(-35, 35)) @ R('Y', rnd(-35, 35))
        else:
            part = "roof_tile"
            size = (s * 0.9, s * 0.6, 0.05)
            rot = R('Z', rnd(0, 360)) @ R('X', rnd(-45, 45))
        add_box(P[part], (px, py, z + hz + size[2] * 0.3), size, rot=rot, chamfer=0.012, uv="box", moss=0.5,
                tint_var=0.2)
    # fallen beams
    add_beam(P["wood_raw"], (cx - 1.3, cy - 0.4, z + 0.25), (cx + 0.9, cy + 1.2, z + 1.15), 0.2, 0.22, chamfer=0.015,
             tint_var=0.1)
    add_beam(P["wood_raw"], (cx + 1.4, cy - 1.0, z + 0.18), (cx - 0.2, cy + 0.3, z + 0.75), 0.16, 0.18, chamfer=0.012,
             tint_var=0.1)
    add_box(P["dirt"], (cx, cy, z + 0.03), (rx * 1.5, ry * 1.5, 0.08), chamfer=0.03, uv="box", moss=0.6)


# ------------------------------------------------------------ paper lanterns
def hanging_lantern(P, x, y, z_top, r=0.2, h=0.46, drop=0.3):
    zc = z_top - drop - h / 2
    span = drop + h + 0.6

    def sway(co):
        return (clamp((z_top - co.z) / span), 0.0)

    add_cyl(P["wood_raw"], (x, y, z_top), (x, y, zc + h / 2), 0.006, segs=5, mask=sway)
    prof = [(r * 0.45, -h / 2), (r * 0.8, -h * 0.32), (r, -h * 0.08), (r, h * 0.08), (r * 0.8, h * 0.32), (r * 0.45, h / 2)]
    append(P["paper_lantern"], bm_lathe(prof, 14), T(x, y, zc), uv="cyl", mask=sway)
    add_cyl(P["wood_raw"], (x, y, zc + h / 2), (x, y, zc + h / 2 + 0.03), r * 0.48, segs=10, mask=sway)
    add_cyl(P["wood_raw"], (x, y, zc - h / 2 - 0.03), (x, y, zc - h / 2), r * 0.48, segs=10, mask=sway)
    add_cyl(P["cloth_red"], (x, y, zc - h / 2 - 0.03), (x, y, zc - h / 2 - 0.3), 0.012, 0.03, segs=6, mask=sway)
    return Vector((x, y, zc))
