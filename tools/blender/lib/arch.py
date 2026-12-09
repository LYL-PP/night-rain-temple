"""arch — architecture generators: ground, walls, platform, stairs, hall, gate, roofs."""
import math
from mathutils import Vector, Matrix
from meshkit import *
from layout import *


# ------------------------------------------------------------------ materials
def make_parts():
    P = {}

    def part(name, **kw):
        P[name] = Part(name, **kw)
        return P[name]

    part("stone_slab", uvscale=0.45, albedo=(0.23, 0.24, 0.25), rough=0.75)
    part("stone_block", uvscale=0.5, albedo=(0.30, 0.30, 0.29), rough=0.8)
    part("stone_carved", uvscale=0.9, albedo=(0.33, 0.33, 0.31), rough=0.7)
    part("plaster", uvscale=0.33, albedo=(0.55, 0.52, 0.47), rough=0.9)
    part("brick", uvscale=0.8, albedo=(0.33, 0.25, 0.21), rough=0.85)
    part("wood_red", uvscale=0.7, albedo=(0.23, 0.08, 0.06), rough=0.55)
    part("wood_raw", uvscale=0.8, albedo=(0.20, 0.15, 0.11), rough=0.8, lmscale=0.6)
    part("wood_under", uvscale=0.6, albedo=(0.13, 0.10, 0.08), rough=0.85, lmscale=0.5)
    # small or finely detailed parts stay out of the lightmap atlas (they would eat the texel budget and only alias);
    # the game lights them in real time with the moon, the point-light pool and a sky/ground ambient
    part("roof_tile", uvscale=0.9, albedo=(0.14, 0.15, 0.16), rough=0.7, bake=False)
    part("roof_base", uvscale=0.9, albedo=(0.08, 0.08, 0.085), rough=0.9, bake=False)
    part("lattice", uvscale=1.0, albedo=(0.25, 0.17, 0.10), emissive=(1.0, 0.55, 0.22), emissive_strength=1.0,
         double=True, bake=False)
    part("bronze", uvscale=1.2, albedo=(0.20, 0.24, 0.20), metal=1.0, rough=0.5, bake=False)
    part("iron", uvscale=1.5, albedo=(0.10, 0.09, 0.08), metal=1.0, rough=0.6, bake=False)
    part("bark", uvscale=0.8, albedo=(0.12, 0.10, 0.08), rough=0.9, bake=False)
    part("cloth_banner", uvscale=1.0, albedo=(0.35, 0.05, 0.04), double=True, bake=False)
    part("cloth_red", uvscale=1.0, albedo=(0.5, 0.04, 0.03), double=True, bake=False)
    part("paper_lantern", uvscale=1.0, albedo=(0.8, 0.75, 0.65), emissive=(1.0, 0.62, 0.3), emissive_strength=3.0,
         bake=False)
    part("dirt", uvscale=0.4, albedo=(0.10, 0.085, 0.07), rough=0.95, lmscale=0.6)
    part("charcoal", uvscale=1.5, albedo=(0.03, 0.03, 0.03), rough=0.9, bake=False)
    part("ash", uvscale=1.5, albedo=(0.4, 0.39, 0.37), rough=1.0, bake=False)
    part("plaque", uvscale=1.0, albedo=(0.05, 0.06, 0.08), rough=0.6, bake=False)
    part("stele_face", uvscale=1.0, albedo=(0.3, 0.3, 0.29), rough=0.7, bake=False)
    part("glow", uvscale=1.0, albedo=(0, 0, 0), emissive=(1.0, 0.5, 0.2), emissive_strength=8.0, bake=False)
    part("interior_glow", uvscale=1.0, albedo=(0, 0, 0), emissive=(1.0, 0.55, 0.25), emissive_strength=5.0, bake=False)
    part("ceramic", uvscale=1.0, albedo=(0.12, 0.16, 0.15), rough=0.3, bake=False)
    part("water", uvscale=1.0, albedo=(0.02, 0.03, 0.035), rough=0.05, bake=False)
    part("ground_far", uvscale=0.25, albedo=(0.07, 0.075, 0.06), rough=1.0, bake=False)
    return P


def lattice_uv(w, h, cell=0.15):
    """UVs for a lattice panel: one texture repeat holds 4x4 cells, so keep the cells square."""
    nu = max(1, round(w / (cell * 4))); nv = max(1, round(h / (cell * 4)))
    return ((0, 0), (nu, 0), (nu, nv), (0, nv))


def panel_quad(P, name, p0, p1, p2, p3, uvs=((0, 0), (1, 0), (1, 1), (0, 1)), **kw):
    """Single quad with its own 0..1 UVs (textured panels: lattice, plaques, stele faces)."""
    kw.setdefault("mask", (0.0, 0.0))
    append(P[name], bm_quad(p0, p1, p2, p3, uvs), None, uv="keep", **kw)


# ---------------------------------------------------------------------- ground
def slab_field(P, x0, x1, y0, y1, z, sizes=(0.7, 1.3), gap=0.014, thick=0.14, sink=0.04,
               moss=0.25, skip=None, part="stone_slab", wet=None, missing=0.015):
    """Fill a rectangle with irregular rectangular slabs (guillotine split)."""
    rects = []

    def split(a0, b0, a1, b1):
        w, h = a1 - a0, b1 - b0
        mx, my = rnd(*sizes), rnd(*sizes)
        if w <= mx * 1.3 and h <= my * 1.3:
            rects.append((a0, b0, a1, b1))
            return
        if w > h:
            if w <= mx * 1.3:
                rects.append((a0, b0, a1, b1))
                return
            c = a0 + rnd(max(mx * 0.55, w * 0.3), min(w - mx * 0.55, w * 0.7))
            split(a0, b0, c, b1)
            split(c, b0, a1, b1)
        else:
            if h <= my * 1.3:
                rects.append((a0, b0, a1, b1))
                return
            c = b0 + rnd(max(my * 0.55, h * 0.3), min(h - my * 0.55, h * 0.7))
            split(a0, b0, a1, c)
            split(a0, c, a1, b1)

    split(x0, y0, x1, y1)
    for (a0, b0, a1, b1) in rects:
        cx, cy = (a0 + a1) / 2, (b0 + b1) / 2
        if skip is not None and skip(cx, cy):
            continue
        if RNG.random() < missing:
            continue
        w, h = a1 - a0 - gap, b1 - b0 - gap
        dz = rnd(-0.005, 0.005)
        sunk = RNG.random() < sink
        if sunk:
            dz -= rnd(0.015, 0.04)
        tilt = R('X', rnd(-0.35, 0.35)) @ R('Y', rnd(-0.35, 0.35))
        k = rnd(0.78, 1.12)
        tint = (k, k, k * rnd(0.96, 1.04))
        append(P[part], bm_box((w, h, thick), 0.012, drop_bottom=True),
               T(cx, cy, z - thick / 2 + dz) @ tilt, uv="box", tint=tint, moss=moss,
               wet=1.0 if sunk else wet)
    return rects


def ground(P):
    """Courtyard paving, central path, dirt bed and the terrain outside the walls."""
    dirt = P["dirt"]
    # dirt bed under everything (visible in the joints and where slabs are missing)
    add_box(dirt, (0, 2.8, -0.09), (22.6, 36.2, 0.10), uv="box", moss=0.5, wet=1.0)

    def skip_court(x, y):
        if abs(x) < 2.3:                      # central path is laid separately
            return True
        if abs(x) < 1.35 and abs(y + 2.0) < 1.35:   # incense burner plinth
            return True
        return False

    slab_field(P, -10.75, -2.3, -14.75, 9.6, 0.0, skip=skip_court)
    slab_field(P, 2.3, 10.75, -14.75, 9.6, 0.0, skip=skip_court)
    # central path: big slabs in courses
    y = -14.75
    while y < 7.7 - 0.01:
        d = min(rnd(0.95, 1.35), 7.7 - y)
        x = -2.3
        while x < 2.3 - 0.01:
            w = min(rnd(1.0, 1.7), 2.3 - x)
            if 2.3 - (x + w) < 0.6:
                w = 2.3 - x
            cx, cy = x + w / 2, y + d / 2
            if not (abs(cx) < 1.35 and abs(cy + 2.0) < 1.35):
                k = rnd(0.82, 1.1)
                add_box(P["stone_slab"], (cx, cy, -0.07 + rnd(-0.004, 0.004)), (w - 0.016, d - 0.016, 0.14),
                        rot=R('X', rnd(-0.3, 0.3)) @ R('Y', rnd(-0.3, 0.3)), chamfer=0.014, uv="box",
                        tint=(k, k, k * rnd(0.97, 1.03)), moss=0.2, wet=1.0)
            x += w
        y += d

    # terrain outside the walls (not lightmapped)
    def terrain(u, v):
        x = lerp(-75.0, 75.0, u)
        y = lerp(-48.0, 90.0, v)
        dx = max(abs(x) - COURT_X - 1.0, 0.0)
        dy = max(y - PLAT_Y1 - 1.0, 0.0, GATE_Y - 6.0 - y)
        d = math.hypot(dx, dy)
        h = fbm((x * 0.05, y * 0.05, 3.1), 4, 1.0)
        z = -0.12 + smoothstep(1.0, 26.0, d) * (2.2 + 4.5 * h) + smoothstep(18.0, 60.0, d) * 7.0
        return Vector((x, y, z))

    append(P["ground_far"], bm_grid(terrain, 44, 44, smooth=True), None, uv="box", mask=(0.0, 1.0))


# ------------------------------------------------------------------- platform
def platform(P):
    slab_field(P, -PLAT_X, PLAT_X, PLAT_Y0, PLAT_Y1, PLAT_Z, sizes=(0.95, 1.5), sink=0.03, moss=0.2)
    blk = P["stone_block"]
    courses = 2
    ch = PLAT_Z / courses
    for c in range(courses):
        zc = c * ch + ch / 2
        # front face (left and right of the stairs)
        for (xa, xb) in ((-PLAT_X, -STAIR_X - CHEEK_W), (STAIR_X + CHEEK_W, PLAT_X)):
            x = xa
            while x < xb - 0.01:
                w = min(rnd(0.9, 1.5), xb - x)
                if xb - (x + w) < 0.45:
                    w = xb - x
                add_box(blk, (x + w / 2, PLAT_Y0 + 0.2, zc), (w - 0.01, 0.4, ch - 0.008), chamfer=0.016,
                        uv="box", moss=0.35, tint_var=0.15)
                x += w
        # side faces
        for sx in (-1, 1):
            y = PLAT_Y0
            while y < PLAT_Y1 - 0.01:
                w = min(rnd(0.9, 1.5), PLAT_Y1 - y)
                if PLAT_Y1 - (y + w) < 0.45:
                    w = PLAT_Y1 - y
                add_box(blk, (sx * (PLAT_X - 0.2), y + w / 2, zc), (0.4, w - 0.01, ch - 0.008), chamfer=0.016,
                        uv="box", moss=0.35, tint_var=0.15)
                y += w
    # piers closing the gap between platform and side walls
    for sx in (-1, 1):
        add_box(blk, (sx * (PLAT_X + 0.18), PLAT_Y0 + 0.25, PLAT_Z / 2 + 0.15), (0.5, 0.5, PLAT_Z + 0.3),
                chamfer=0.02, uv="box", moss=0.4)


def stairs(P):
    blk = P["stone_block"]
    rise = PLAT_Z / STAIR_N
    for k in range(STAIR_N):
        ztop = rise * (k + 1)
        y0 = STAIR_Y0 + STAIR_TREAD * k
        y1 = y0 + STAIR_TREAD + 0.03
        x = -STAIR_X
        while x < STAIR_X - 0.01:
            w = min(rnd(1.2, 2.0), STAIR_X - x)
            if STAIR_X - (x + w) < 0.55:
                w = STAIR_X - x
            kk = rnd(0.85, 1.08)
            add_box(blk, (x + w / 2, (y0 + y1) / 2, ztop - rise / 2), (w - 0.008, y1 - y0, rise), chamfer=0.016,
                    uv="box", tint=(kk, kk, kk), moss=0.2, wet=1.0)
            x += w
    # cheek walls (垂带)
    prof = [(STAIR_Y0 - 0.12, 0.0), (PLAT_Y0 + 0.05, 0.0), (PLAT_Y0 + 0.05, PLAT_Z + 0.16), (STAIR_Y0 - 0.12, 0.16)]
    cyc = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # (a, b, c) -> (c, a, b)
    for (xa, xb) in ((-STAIR_X - CHEEK_W, -STAIR_X), (STAIR_X, STAIR_X + CHEEK_W)):
        append(blk, bm_prism(prof, xa, xb), cyc, uv="box", moss=0.3, wet=1.0)
        # end drum
        add_lathe(blk, ((xa + xb) / 2, STAIR_Y0 - 0.3, 0.0), [(0.26, 0), (0.26, 0.1), (0.2, 0.16), (0.2, 0.3), (0.24, 0.36),
                                                              (0.24, 0.44), (0.0, 0.5)], 14, cap_top=True, uv="cyl", moss=0.3)


def balustrade(P, p0, p1, z, post_gap=1.75, h=1.0):
    part = P["stone_carved"]
    p0 = Vector((p0[0], p0[1], z))
    p1 = Vector((p1[0], p1[1], z))
    L = (p1 - p0).length
    n = max(1, round(L / post_gap))
    for i in range(n + 1):
        p = p0.lerp(p1, i / n)
        add_box(part, (p.x, p.y, z + 0.5), (0.2, 0.2, 1.0), chamfer=0.014, uv="box", moss=0.4, tint_var=0.1)
        add_lathe(part, (p.x, p.y, z + 1.0), [(0.07, 0), (0.11, 0.03), (0.135, 0.1), (0.11, 0.17), (0.05, 0.24),
                                              (0.0, 0.28)], 10, cap_top=True, uv="cyl", moss=0.4)
    for i in range(n):
        a = p0.lerp(p1, i / n)
        b = p0.lerp(p1, (i + 1) / n)
        d = (b - a).normalized()
        a2 = a + d * 0.1
        b2 = b - d * 0.1
        add_beam(part, (a2.x, a2.y, z + 0.88), (b2.x, b2.y, z + 0.88), 0.13, 0.13, chamfer=0.015, moss=0.3)
        add_beam(part, (a2.x, a2.y, z + 0.14), (b2.x, b2.y, z + 0.14), 0.11, 0.12, chamfer=0.012, moss=0.5)
        add_beam(part, (a2.x, a2.y, z + 0.51), (b2.x, b2.y, z + 0.51), 0.07, 0.56, chamfer=0.012, moss=0.35)


# ----------------------------------------------------------------------- walls
def wall_run(P, p0, p1, h=WALL_H, thick=0.5, base_h=0.62, cap=True, cap_tiles=True):
    p0 = Vector(p0)
    p1 = Vector(p1)
    d = p1 - p0
    L = d.length
    d.normalize()
    ang = math.degrees(math.atan2(d.y, d.x))
    rot = R('Z', ang)
    nrm = Vector((-d.y, d.x, 0))
    mid = (p0 + p1) / 2
    x = 0.0
    while x < L - 1e-3:
        w = min(rnd(0.6, 1.15), L - x)
        if L - (x + w) < 0.35:
            w = L - x
        c = p0 + d * (x + w / 2)
        add_box(P["stone_block"], (c.x, c.y, base_h / 2), (w - 0.01, thick + 0.12, base_h), rot=rot, chamfer=0.018,
                uv="box", moss=0.55, tint_var=0.16)
        x += w
    add_box(P["plaster"], (mid.x, mid.y, base_h + (h - base_h) / 2), (L, thick, h - base_h), rot=rot, uv="box",
            moss=0.3)
    if cap:
        cw, ch = 0.36, 0.22
        slope = math.degrees(math.atan2(ch, cw))
        slen = math.hypot(cw, ch)
        for sg in (-1, 1):
            c = mid + nrm * (sg * cw / 2)
            m = T(c.x, c.y, h + ch / 2 + 0.02) @ rot @ R('X', -sg * slope)
            append(P["roof_base"], bm_box((L + 0.06, slen + 0.04, 0.05)), m, uv="box", moss=0.3)
            if cap_tiles:
                n = max(1, int(L / 0.26))
                for i in range(n):
                    xx = (i + 0.5) * L / n
                    a = p0 + d * xx
                    ptop = a + Vector((0, 0, h + ch + 0.05))
                    pe = a + nrm * (sg * (cw + 0.03)) + Vector((0, 0, h + 0.03))
                    kk = rnd(0.8, 1.15)
                    append(P["roof_tile"], bm_tube([ptop, pe], [0.05, 0.06], 5, cap=True), None, uv="box",
                           tint=(kk, kk, kk))
        add_cyl(P["roof_tile"], p0 + Vector((0, 0, h + ch + 0.07)), p1 + Vector((0, 0, h + ch + 0.07)), 0.075, 0.075,
                segs=8, uv="box")


def wall_break(P, p_end, into_gap, thick=0.5, h=WALL_H):
    """Stepped, broken end of a wall: exposed brick core stepping down into the gap."""
    p_end = Vector(p_end)
    g = Vector(into_gap).normalized()
    rot = R('Z', math.degrees(math.atan2(g.y, g.x)))
    for k in range(5):
        w = rnd(0.38, 0.6)
        c = p_end + g * (w / 2 - 0.02)
        hh = h * (0.92 - 0.19 * k) * rnd(0.9, 1.05)
        add_box(P["brick"], (c.x, c.y, hh / 2), (w, thick * rnd(0.82, 1.0), hh), rot=rot @ R('Z', rnd(-4, 4)),
                chamfer=0.012, uv="box", moss=0.35, tint_var=0.14)
        if k < 3:   # remains of the stone footing
            add_box(P["stone_block"], (c.x, c.y, 0.2), (w + 0.04, thick + 0.1, 0.4), rot=rot, chamfer=0.02, uv="box",
                    moss=0.6, tint_var=0.15)


def courtyard_walls(P):
    x = COURT_X
    wall_run(P, (-x, GATE_Y, 0), (-x, PLAT_Y0, 0))
    wall_run(P, (x, GATE_Y, 0), (x, BREAK_Y0, 0))
    wall_run(P, (x, BREAK_Y1, 0), (x, PLAT_Y0, 0))
    wall_break(P, (x, BREAK_Y0, 0), (0, 1, 0))
    wall_break(P, (x, BREAK_Y1, 0), (0, -1, 0))
    # gate wall segments
    wall_run(P, (-x - 0.25, GATE_Y, 0), (-2.75, GATE_Y, 0))
    wall_run(P, (2.75, GATE_Y, 0), (x + 0.25, GATE_Y, 0))


# ----------------------------------------------------------------------- roofs
def hip_roof(P, cx, cy, Ax, By, L, z_eave, z_ridge, lift=0.85, out=0.4, tile_gap=0.28, tile_len=0.42,
             rafter_gap=0.34, chiwen=1.0, rafters=True):
    """Chinese hip roof (庑殿顶) with concave curve, upturned corners, tile rows, ridges and rafters."""
    H = z_ridge - z_eave

    def curve(v):
        return 0.3 * v + 0.7 * (v ** 2.2)

    def surf(side, u, v, dz=0.0):
        a = abs(u)
        sg = 1.0 if u >= 0 else -1.0
        s2 = smoothstep(0.55, 1.0, a) ** 2
        k = (1.0 - v) ** 2
        z = z_eave + H * curve(v) + lift * s2 * k + dz
        if side == 'S':
            w = lerp(Ax, L, v)
            return Vector((cx + u * w + sg * out * s2 * k, cy - By * (1 - v) - out * s2 * k, z))
        if side == 'N':
            w = lerp(Ax, L, v)
            return Vector((cx + u * w + sg * out * s2 * k, cy + By * (1 - v) + out * s2 * k, z))
        if side == 'E':
            w = By * (1 - v)
            return Vector((cx + lerp(Ax, L, v) + out * s2 * k, cy + u * w + sg * out * s2 * k, z))
        w = By * (1 - v)
        return Vector((cx - lerp(Ax, L, v) - out * s2 * k, cy + u * w + sg * out * s2 * k, z))

    def wfun(side):
        if side in ('S', 'N'):
            return lambda v: lerp(Ax, L, v)
        return lambda v: By * (1 - v)

    def vmax(side, c):
        if side in ('S', 'N'):
            return (Ax - abs(c)) / max(Ax - L, 1e-6)
        return 1.0 - abs(c) / By

    slen = math.hypot(By, H)

    for side in ('S', 'N', 'E', 'W'):
        nu = 44 if side in ('S', 'N') else 24
        flip = side in ('N', 'W')
        wf = wfun(side)
        # base surface + underside + fascia
        append(P["roof_base"], bm_grid(lambda a, b: surf(side, -1 + 2 * a, b, 0.0), nu, 12, flip=flip), None,
               uv="box", moss=0.25)
        append(P["wood_under"], bm_grid(lambda a, b: surf(side, -1 + 2 * a, b, -0.16), nu, 12, flip=not flip), None,
               uv="box")
        append(P["wood_under"], bm_grid(lambda a, b: surf(side, -1 + 2 * a, 0.0, -0.16 * b), nu, 1, smooth=False,
                                        flip=side in ('S', 'E')), None, uv="box")
        # tile rows
        half = Ax if side in ('S', 'N') else By
        n = int(2 * half / tile_gap)
        for i in range(n):
            c = -half + tile_gap * (i + 0.5)
            vm = clamp(vmax(side, c), 0.0, 1.0)
            if vm < 0.03:
                continue
            steps = max(2, int(vm * slen / (tile_len * 0.5)))
            pts, rad = [], []
            for k in range(steps + 1):
                v = vm * k / steps
                w = wf(v)
                if abs(w) < 1e-6:
                    break
                pts.append(surf(side, clamp(c / w, -1.0, 1.0), v, 0.05))
                rad.append(0.084 if k % 2 == 0 else 0.066)
            if len(pts) >= 2:
                kk = rnd(0.78, 1.18)
                append(P["roof_tile"], bm_tube(pts, rad, 5, cap=True), None, uv="box", tint=(kk, kk, kk * 1.02))
        # rafters
        if rafters:
            n = int(2 * half / rafter_gap)
            for i in range(n):
                c = -half + rafter_gap * (i + 0.5)
                pts = []
                for k in range(5):
                    v = 0.015 + 0.5 * k / 4
                    w = wf(v)
                    if abs(c) > w * 0.985:
                        break
                    pts.append(surf(side, c / w, v, -0.22))
                if len(pts) >= 2:
                    append(P["wood_raw"], bm_tube(pts, 0.05, 6, cap=False), None, uv="box", tint_var=0.1)

    # hip ridges with upturned tips and beasts
    for side, sg in (('S', 1), ('S', -1), ('N', 1), ('N', -1)):
        pts = [surf(side, sg, k / 12, 0.14) for k in range(13)]
        for a, b in zip(pts[:-1], pts[1:]):
            add_beam(P["roof_tile"], a, b, 0.26, 0.3, chamfer=0.03, uv="box")
        p0 = surf(side, sg, 0.0, 0.12)
        p1 = surf(side, sg, 0.12, 0.12)
        d = Vector((p0.x - p1.x, p0.y - p1.y, 0.0)).normalized()
        up = Vector((0, 0, 1))
        q = [p0, p0 + d * 0.3 + up * 0.16, p0 + d * 0.44 + up * 0.44, p0 + d * 0.4 + up * 0.74]
        add_tube(P["roof_tile"], q, [0.125, 0.105, 0.075, 0.03], 6, uv="box")
        for vv in (0.09, 0.15, 0.21):
            pb = surf(side, sg, vv, 0.3)
            add_box(P["roof_tile"], pb, (0.1, 0.14, 0.2), chamfer=0.02, uv="box")

    # main ridge and chiwen
    if L > 0.3:
        xr = L + 0.25
        nseg = 14

        def rz(x):
            return z_ridge + 0.22 + 0.45 * smoothstep(0.7, 1.0, abs(x) / xr) ** 2

        xs = [-xr + 2 * xr * i / nseg for i in range(nseg + 1)]
        for a, b in zip(xs[:-1], xs[1:]):
            add_beam(P["roof_tile"], (cx + a, cy, rz(a)), (cx + b, cy, rz(b)), 0.34, 0.52, chamfer=0.03, uv="box")
        for sg in (-1, 1):
            e = sg * xr
            z0 = rz(e) - 0.1
            c = chiwen
            pts = [(cx + e - sg * 0.25 * c, cy, z0), (cx + e, cy, z0 + 0.25 * c),
                   (cx + e + sg * 0.12 * c, cy, z0 + 0.75 * c), (cx + e - sg * 0.02 * c, cy, z0 + 1.15 * c),
                   (cx + e - sg * 0.3 * c, cy, z0 + 1.3 * c), (cx + e - sg * 0.5 * c, cy, z0 + 1.18 * c)]
            add_tube(P["roof_tile"], pts, [0.26 * c, 0.25 * c, 0.2 * c, 0.15 * c, 0.1 * c, 0.05 * c], 8, uv="box")


def bracket_set(P, pos, out=Vector((0, -1, 0)), s=1.0, part="wood_red"):
    """Dougong bracket cluster. Local -Y is the outward direction."""
    ang = math.degrees(math.atan2(out.y, out.x)) + 90.0
    M = T(*pos) @ R('Z', ang) @ S(s)

    def box(c, size, chamfer=0.012):
        append(P[part], bm_box(size, chamfer), M @ T(*c), uv="box_local")

    box((0, 0, 0.11), (0.36, 0.36, 0.22))
    box((0, 0, 0.30), (0.95, 0.13, 0.16))
    box((0, -0.22, 0.30), (0.13, 0.80, 0.16))
    for sx in (-0.42, 0.0, 0.42):
        box((sx, 0, 0.42), (0.17, 0.17, 0.09))
    box((0, -0.56, 0.42), (0.17, 0.17, 0.09))
    box((0, 0, 0.54), (1.35, 0.13, 0.16))
    box((0, -0.40, 0.54), (0.13, 1.15, 0.16))
    for sx in (-0.6, 0.0, 0.6):
        box((sx, 0, 0.66), (0.17, 0.17, 0.09))
    box((0, -0.90, 0.66), (0.17, 0.17, 0.09))
    box((0, -0.25, 0.80), (0.14, 1.5, 0.14))


def column(P, x, y, z0, h, r=0.24, base=True, part="wood_red"):
    if base:
        add_lathe(P["stone_carved"], (x, y, z0), [(0.42, 0), (0.42, 0.05), (0.36, 0.09), (0.38, 0.16), (0.31, 0.22),
                                                  (0.28, 0.24)], 16, cap_top=True, smooth=False, uv="cyl", moss=0.3)
        z0 += 0.24
    add_lathe(P[part], (x, y, z0), [(r, 0), (r * 0.97, h * 0.4), (r * 0.93, h * 0.8), (r * 0.9, h)], 16, cap_top=True,
              uv="cyl")


# ------------------------------------------------------------------- hall
def door_leaf(P, hinge, w, h, ang_deg, z0, thick=0.07):
    """Lattice door leaf (格扇). Hinge at local origin, leaf extends along local +X."""
    M = T(hinge[0], hinge[1], z0) @ R('Z', ang_deg)
    wr = P["wood_red"]

    def box(c, size, chamfer=0.008, **kw):
        kw.setdefault("uv", "box_local")
        append(wr, bm_box(size, chamfer), M @ T(*c), **kw)

    st = 0.075
    box((st / 2, 0, h / 2), (st, thick, h))
    box((w - st / 2, 0, h / 2), (st, thick, h))
    box((w / 2, 0, h - st / 2), (w - 2 * st, thick, st))
    box((w / 2, 0, st / 2), (w - 2 * st, thick, st))
    box((w / 2, 0, 0.72), (w - 2 * st, thick, 0.08))
    box((w / 2, 0, 0.36 + st / 2 + 0.04), (w - 2 * st, thick * 0.45, 0.72 - st - 0.08), chamfer=0.0)
    box((w / 2, 0, 0.38), (w - 2 * st - 0.14, thick * 0.8, 0.42), chamfer=0.01)
    box((w / 2, 0, 0.90), (w - 2 * st, thick, 0.05))
    box((w / 2, 0, 0.81), (w - 2 * st, thick * 0.45, 0.10), chamfer=0.0)
    za, zb = 0.925, h - st
    xa, xb = st, w - st
    t = thick * 0.3
    luv = lattice_uv(xb - xa, zb - za)
    panel_quad(P, "lattice", M @ Vector((xa, t, za)), M @ Vector((xb, t, za)), M @ Vector((xb, t, zb)),
               M @ Vector((xa, t, zb)), uvs=luv)
    panel_quad(P, "lattice", M @ Vector((xb, -t, za)), M @ Vector((xa, -t, za)), M @ Vector((xa, -t, zb)),
               M @ Vector((xb, -t, zb)), uvs=luv)


def hall(P):
    pt = PLAT_Z
    yc, yw, yb = COL_Y, WALL_Y, BACK_Y
    wr = P["wood_red"]
    ztop = pt + 0.24 + COL_H            # 4.44
    zb = ztop + 0.08                    # bracket seat
    for x in COL_X:
        column(P, x, yc, pt, COL_H, 0.25)
        column(P, x, yw, pt, 5.62, 0.23)
        add_beam(wr, (x, yc, pt + 3.2), (x, yw, pt + 3.2), 0.16, 0.28, chamfer=0.012)      # 穿插枋

    # front row: architrave, flat board, purlins, brackets
    xa, xb = COL_X[0] - 0.45, COL_X[-1] + 0.45
    add_beam(wr, (xa, yc, ztop - 0.22), (xb, yc, ztop - 0.22), 0.17, 0.36, chamfer=0.014)
    add_beam(wr, (xa - 0.15, yc, ztop + 0.04), (xb + 0.15, yc, ztop + 0.04), 0.40, 0.08, chamfer=0.01)
    add_cyl(wr, (-9.9, yc, 5.32), (9.9, yc, 5.32), 0.13, segs=12)
    add_cyl(wr, (-9.9, yc - 0.65, 4.98), (9.9, yc - 0.65, 4.98), 0.11, segs=12)
    for x in COL_X + [(a + b) / 2 for a, b in zip(COL_X[:-1], COL_X[1:])]:
        bracket_set(P, (x, yc, zb), Vector((0, -1, 0)), 0.68)

    # wall row: architrave and purlin under the roof
    add_beam(wr, (xa, yw, ztop - 0.22), (xb, yw, ztop - 0.22), 0.17, 0.36, chamfer=0.014)
    add_cyl(wr, (-9.9, yw, 6.89), (9.9, yw, 6.89), 0.13, segs=12)
    for x in COL_X:
        bracket_set(P, (x, yw, 6.0), Vector((0, -1, 0)), 0.6)
    add_box(P["wood_under"], (0, yw, (ztop + 6.76) / 2), (17.0, 0.14, 6.76 - ztop), uv="box")

    # side and back walls
    for sx in (-1, 1):
        add_cyl(wr, (sx * 8.5, yw, 6.6), (sx * 8.5, 17.3, 6.6), 0.13, segs=12)
        add_box(P["brick"], (sx * 8.5, (yw + yb) / 2, pt + 0.45), (0.42, yb - yw, 0.9), uv="box", moss=0.2)
        add_box(P["plaster"], (sx * 8.5, (yw + yb) / 2, (pt + 0.9 + 6.78) / 2), (0.34, yb - yw, 6.78 - pt - 0.9),
                uv="box", moss=0.1)
        add_beam(wr, (sx * 8.5, yc, ztop - 0.22), (sx * 8.5, yb, ztop - 0.22), 0.17, 0.36, chamfer=0.014)
    add_box(P["brick"], (0, yb, pt + 0.45), (17.0, 0.42, 0.9), uv="box")
    add_box(P["plaster"], (0, yb, (pt + 0.9 + 5.2) / 2), (17.0, 0.34, 5.2 - pt - 0.9), uv="box")

    # facade bays
    for i, (c0, c1) in enumerate(zip(COL_X[:-1], COL_X[1:])):
        x0, x1 = c0 + 0.23, c1 - 0.23
        xm = (x0 + x1) / 2
        door_bay = 0 < i < 4
        add_beam(wr, (x0, yw, pt + 0.09), (x1, yw, pt + 0.09), 0.14, 0.18, chamfer=0.012)         # threshold
        for xx in (x0 + 0.035, x1 - 0.035):
            add_beam(wr, (xx, yw, pt + 0.18), (xx, yw, 3.7), 0.07, 0.1, chamfer=0.008)              # jambs
        add_beam(wr, (x0, yw, 3.77), (x1, yw, 3.77), 0.12, 0.14, chamfer=0.01)                      # lintel
        add_beam(wr, (x0, yw, 4.48), (x1, yw, 4.48), 0.12, 0.08, chamfer=0.008)
        panel_quad(P, "lattice", (x0, yw, 3.84), (x1, yw, 3.84), (x1, yw, 4.44), (x0, yw, 4.44),
                   uvs=lattice_uv(x1 - x0, 0.6))
        if door_bay:
            w = (x1 - x0) / 4
            h = 3.7 - (pt + 0.18)
            angs = [0, 0, 180, 180]
            if i == 2:
                angs = [0, 14, 112, 180]
            elif i == 1:
                angs = [0, 0, 180, 174]
            elif i == 3:
                angs = [4, 0, 180, 180]
            for k in range(4):
                door_leaf(P, (x0 + k * w, yw, 0), w - 0.006, h, angs[k], pt + 0.18)
        else:
            add_box(P["brick"], (xm, yw, pt + 0.425), (x1 - x0, 0.34, 0.85), uv="box", moss=0.3)
            add_box(P["stone_block"], (xm, yw, pt + 0.885), (x1 - x0 + 0.04, 0.44, 0.07), chamfer=0.012, uv="box",
                    moss=0.4)
            panel_quad(P, "lattice", (x0 + 0.07, yw, pt + 0.92), (x1 - 0.07, yw, pt + 0.92), (x1 - 0.07, yw, 3.7),
                       (x0 + 0.07, yw, 3.7), uvs=lattice_uv(x1 - x0 - 0.14, 3.7 - pt - 0.92))
            for k in (1, 2):
                xx = x0 + (x1 - x0) * k / 3
                add_beam(wr, (xx, yw, pt + 0.92), (xx, yw, 3.7), 0.06, 0.09, chamfer=0.006)

    # interior: altar, glow screen, candle stands
    add_box(P["wood_under"], (0, 17.6, pt + 0.55), (3.4, 1.0, 1.1), chamfer=0.02, uv="box")
    add_box(P["wood_red"], (0, 17.6, pt + 1.14), (3.7, 1.2, 0.08), chamfer=0.012, uv="box")
    panel_quad(P, "interior_glow", (-1.5, 18.55, pt + 1.2), (1.5, 18.55, pt + 1.2), (1.5, 18.55, pt + 3.4),
               (-1.5, 18.55, pt + 3.4))
    # seated statue in front of the glowing screen: the silhouette gives the doorway its depth
    statue = [(0.78, 0.0), (0.84, 0.09), (0.72, 0.17), (0.56, 0.2), (0.66, 0.3), (0.64, 0.42), (0.4, 0.58), (0.35, 0.84),
              (0.42, 1.0), (0.46, 1.08), (0.3, 1.19), (0.15, 1.25), (0.21, 1.37), (0.235, 1.5), (0.18, 1.63), (0.09, 1.7),
              (0.075, 1.77), (0.0, 1.8)]
    add_lathe(P["bronze"], (0, 17.75, pt + 1.18), [(r * 1.15, z * 1.15) for r, z in statue], 20, cap_top=True)
    for sx in (-1, 1):                                   # hanging silk beside the statue
        add_box(P["cloth_red"], (sx * 1.28, 18.3, pt + 2.6), (0.34, 0.03, 1.9), uv="box")
    for sx in (-1, 1):
        add_cyl(P["iron"], (sx * 0.95, 16.3, pt), (sx * 0.95, 16.3, pt + 1.25), 0.03, 0.022, segs=8)
        add_lathe(P["iron"], (sx * 0.95, 16.3, pt + 1.25), [(0.03, 0), (0.1, 0.03), (0.11, 0.06), (0.0, 0.06)], 10,
                  cap_top=True)
        add_lathe(P["glow"], (sx * 0.95, 16.3, pt + 1.33), [(0.0, 0.0), (0.03, 0.03), (0.025, 0.07), (0.0, 0.12)], 8)

    # plaque under the eave (tilted forward)
    M = T(0, yc - 0.26, 4.36) @ R('X', -12)
    append(wr, bm_box((2.7, 0.07, 1.0), 0.012), M, uv="box_local")
    for (c, s) in (((0, 0, 0.5), (2.82, 0.11, 0.09)), ((0, 0, -0.5), (2.82, 0.11, 0.09)),
                   ((-1.37, 0, 0), (0.09, 0.11, 1.09)), ((1.37, 0, 0), (0.09, 0.11, 1.09))):
        append(wr, bm_box(s, 0.012), M @ T(*c), uv="box_local")
    panel_quad(P, "plaque", M @ Vector((-1.3, -0.04, -0.44)), M @ Vector((1.3, -0.04, -0.44)),
               M @ Vector((1.3, -0.04, 0.44)), M @ Vector((-1.3, -0.04, 0.44)))

    # roof
    hip_roof(P, ROOF_CX, ROOF_CY, ROOF_AX, ROOF_BY, ROOF_L, ROOF_EAVE, ROOF_RIDGE)


# ----------------------------------------------------------------------- gate
def gate_leaf(P, hinge, w, h, ang_deg, z0, thick=0.09):
    """Heavy plank door with iron bands and studs. Hinge at local origin, extends along local +X."""
    M = T(hinge[0], hinge[1], z0) @ R('Z', ang_deg)
    npl = 6
    for k in range(npl):
        pw = w / npl
        append(P["wood_raw"], bm_box((pw - 0.006, thick, h), 0.008), M @ T(pw * (k + 0.5), 0, h / 2), uv="box_local",
               tint_var=0.12)
    for zz in (0.3, h * 0.5, h - 0.3):
        append(P["iron"], bm_box((w + 0.02, thick + 0.024, 0.085), 0.006), M @ T(w / 2, 0, zz), uv="box_local")
    for sy in (-1, 1):
        for k in range(npl):
            for j in range(6):
                c = M @ Vector((w / npl * (k + 0.5), sy * thick / 2, 0.3 + (h - 0.6) * j / 5))
                Mm = M @ T(w / npl * (k + 0.5), sy * thick / 2, 0.3 + (h - 0.6) * j / 5) @ R('X', -90 * sy)
                append(P["iron"], bm_lathe([(0.036, 0.0), (0.03, 0.016), (0.017, 0.028), (0.0, 0.033)], 6, cap_top=True),
                       Mm, uv="cyl")
        # ring handle
        c = M @ Vector((w - 0.26, sy * (thick / 2 + 0.03), 1.35))
        pts = [M @ Vector((w - 0.26 + 0.07 * math.cos(a), sy * (thick / 2 + 0.03), 1.35 + 0.07 * math.sin(a)))
               for a in [TAU * i / 10 for i in range(11)]]
        add_tube(P["iron"], pts, 0.012, 6, uv="box")


def gate(P):
    yg = GATE_Y
    wr = P["wood_red"]
    for sx in (-1, 1):
        column(P, sx * 2.3, yg, 0.0, 3.6, 0.24)
        # stone drum in front of each column (抱鼓石)
        add_box(P["stone_block"], (sx * 2.3, yg + 0.62, 0.2), (0.34, 0.7, 0.4), chamfer=0.03, uv="box", moss=0.5)
        add_lathe(P["stone_carved"], (sx * 2.3 - 0.11, yg + 0.66, 0.78), [(0.0, 0.0), (0.3, 0.0), (0.36, 0.03),
                                                                           (0.36, 0.19), (0.3, 0.22), (0.0, 0.22)], 20,
                  smooth=False, mat=R('Y', 90), uv="box", moss=0.4)
    ztop = 0.24 + 3.6
    add_beam(wr, (-2.75, yg, ztop - 0.2), (2.75, yg, ztop - 0.2), 0.16, 0.32, chamfer=0.012)
    add_beam(wr, (-2.9, yg, ztop + 0.03), (2.9, yg, ztop + 0.03), 0.36, 0.07, chamfer=0.01)
    add_cyl(wr, (-3.5, yg, 4.06), (3.5, yg, 4.06), 0.11, segs=12)
    for x in (-2.3, 0.0, 2.3):
        bracket_set(P, (x, yg, ztop + 0.06), Vector((0, 1, 0)), 0.5)
    add_box(P["wood_under"], (0, yg, ztop - 0.02), (4.3, 0.1, 0.1), uv="box")
    # threshold
    add_box(P["stone_block"], (0, yg, 0.07), (4.2, 0.34, 0.14), chamfer=0.02, uv="box", moss=0.4, wet=1.0)
    # leaves, opened inwards
    gate_leaf(P, (-2.05, yg + 0.04, 0), 2.0, 3.0, 22, 0.14)
    gate_leaf(P, (2.05, yg + 0.04, 0), 2.0, 3.0, 152, 0.14)
    # side panels between columns and walls
    for sx in (-1, 1):
        add_box(P["wood_raw"], (sx * 2.52, yg, 1.7), (0.3, 0.12, 3.1), uv="box")
    # plaque (outside face, seen when looking back)
    M = T(0, yg - 0.2, ztop - 0.25) @ R('X', 10)
    append(wr, bm_box((2.0, 0.06, 0.7), 0.01), M, uv="box_local")
    panel_quad(P, "plaque", M @ Vector((-0.95, -0.035, -0.3)), M @ Vector((0.95, -0.035, -0.3)),
               M @ Vector((0.95, -0.035, 0.3)), M @ Vector((-0.95, -0.035, 0.3)))
    hip_roof(P, 0, yg, 4.0, 2.4, 1.6, 3.78, 5.5, lift=0.5, out=0.25, tile_gap=0.25, tile_len=0.36, rafter_gap=0.3,
             chiwen=0.6)
