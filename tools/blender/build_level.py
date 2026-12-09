"""build_level.py — procedural level builder for 《夜雨荒寺》.

Headless usage (from the project root):

  blender -b --factory-startup -P tools/blender/build_level.py -- [options]

Options
  --out DIR        output directory for level.glb / level.json / level.blend   (default app/assets/level)
  --preview        render a few low-sample Cycles previews to tools/blender/preview/
  --bake           bake the lightmap (indirect from all lights + direct from sky, emissive meshes and point lights)
  --bake-only      reuse the saved level.blend instead of rebuilding geometry
  --res N          lightmap resolution (default 2048)
  --samples N      Cycles samples per bake pass (default 128)

Coordinates in level.json are Blender's (metres, Z up, +Y towards the hall).  The game converts to
three.js as (x, y, z) = (bx, bz, -by).
"""
import bpy, bmesh, sys, os, math, json, time, struct
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "lib"))

import numpy as np
from mathutils import Vector, Matrix
import meshkit
from meshkit import *
import arch
import props
from layout import *

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))

# ------------------------------------------------------------------ lighting
MOON_TO = (-0.45, 0.75, 0.62)        # direction towards the moon
MOON_COLOR = (0.56, 0.69, 1.0)
MOON_E = 0.55                        # irradiance on a surface facing the moon
SKY_COLOR = (0.020, 0.030, 0.052)
SKY_STRENGTH = 1.0

LIGHT_KINDS = {
    # kind: (three.js candela, range, colour, bake radius)
    "brazier": (16.0, 12.0, (1.0, 0.50, 0.20), 0.16),
    "stone_lantern": (4.0, 7.0, (1.0, 0.62, 0.30), 0.05),
    "hanging": (5.0, 8.0, (1.0, 0.66, 0.36), 0.14),
    "candle": (2.0, 5.0, (1.0, 0.60, 0.28), 0.04),
}
LM_SCALE = 4.0                       # lightmap stores irradiance / (pi * LM_SCALE)
LM_MARGIN = 0.0012                   # island gap in the atlas (fraction of the unit square)
LM_KNEE, LM_VMAX = 0.25, 1.0         # soft ceiling (in stored units): identity below the knee, rolls off to LM_VMAX


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = {"out": os.path.join(ROOT, "app", "assets", "level"), "preview": False, "bake": False,
         "bake_only": False, "res": 2048, "samples": 128}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--out":
            a["out"] = os.path.abspath(argv[i + 1]); i += 1
        elif k == "--preview":
            a["preview"] = True
        elif k == "--bake":
            a["bake"] = True
        elif k == "--bake-only":
            a["bake"] = True; a["bake_only"] = True
        elif k == "--res":
            a["res"] = int(argv[i + 1]); i += 1
        elif k == "--samples":
            a["samples"] = int(argv[i + 1]); i += 1
        i += 1
    return a


# ------------------------------------------------------------------- scene
def build_scene():
    """Generate every Part and the anchor / collider metadata."""
    P = arch.make_parts()
    A = {"lights": [], "fires": [], "smoke": [], "lanterns": [], "banners": [], "ribbons": [], "props": {}}

    def light(pos, kind):
        inten, rng, col, _ = LIGHT_KINDS[kind]
        A["lights"].append({"pos": [round(v, 3) for v in pos], "kind": kind, "color": list(col),
                            "intensity": inten, "range": rng})

    arch.ground(P)
    arch.courtyard_walls(P)
    arch.platform(P)
    arch.stairs(P)
    arch.balustrade(P, (-10.2, 9.85), (-STAIR_X - CHEEK_W - 0.12, 9.85), PLAT_Z)
    arch.balustrade(P, (STAIR_X + CHEEK_W + 0.12, 9.85), (10.2, 9.85), PLAT_Z)
    for sx in (-1, 1):
        arch.balustrade(P, (sx * 10.2, 9.85), (sx * 10.2, 20.4), PLAT_Z, post_gap=1.9)
    arch.hall(P)
    arch.gate(P)

    # --- set dressing ---------------------------------------------------
    A["smoke"].append([round(v, 3) for v in props.incense_burner(P, 0.0, -2.0, 0.0)])

    for (x, y) in ((-3.5, -9.0), (3.5, -9.0), (-3.5, 3.0), (3.5, 3.0), (-8.9, 3.6)):
        p = props.stone_lantern(P, x, y, 0.0, lit=True)
        light(p, "stone_lantern")
    props.stone_lantern(P, 8.3, -2.4, 0.0, lit=False, lying=True)

    for sx in (-1, 1):
        p = props.brazier(P, sx * 4.5, 6.5, 0.0)
        A["fires"].append([round(v, 3) for v in p])
        light(p, "brazier")

    tips = props.dead_tree(P, -7.4, -4.6, 0.0)
    A["ribbons"] = [[round(v, 3) for v in t] for t in tips]

    props.statue(P, -7.6, -11.6, 0.0, yaw=180.0, headless=False)
    props.statue(P, 7.6, -11.6, 0.0, yaw=180.0, headless=True, head_pos=(6.2, -10.3, 0.2))
    props.stele(P, 8.4, -7.9, 0.0, yaw=-90.0, tilt=2.0)

    for (x, y) in ((-8.7, -1.4), (-8.0, -0.6), (-9.1, -0.2), (-7.3, -1.9), (-8.4, 0.9), (-6.6, -0.9), (-9.3, -2.4),
                   (8.9, -5.6), (9.3, -6.5)):
        props.sword_grave(P, x, y, 0.0, rnd(-22, 22), rnd(0, 360), rnd(0.8, 1.05))

    props.barrel(P, -9.7, 5.6, 0.0, yaw=20)
    props.barrel(P, -9.5, 6.5, 0.0, r=0.29, h=0.78, yaw=70)
    props.crate(P, -9.3, 4.6, 0.0, yaw=12)
    props.crate(P, -9.35, 4.65, 0.55, size=(0.55, 0.45, 0.4), yaw=-18)
    props.barrel(P, 9.5, 8.7, 0.0, yaw=40)
    props.crate(P, 9.3, 7.8, 0.0, size=(0.9, 0.6, 0.5), yaw=-8)
    props.vat(P, -9.3, 8.4, 0.0)
    props.weapon_rack(P, 9.9, 1.6, 0.0, yaw=-90.0)
    props.bell(P, -7.4, 6.4, 0.0, yaw=24.0)

    props.rubble(P, 10.7, -3.5, 0.0, 1.5, 2.6, n=80, hmax=1.0)
    props.rubble(P, 9.4, -3.0, 0.0, 0.9, 1.3, n=22, hmax=0.35)

    for (x, y, yaw) in ((-5.7, 7.0, 0.0), (5.7, 7.0, 180.0)):
        p = props.banner(P, x, y, 0.0, h=6.6, w=0.9, length=4.4, yaw=yaw)
        A["banners"].append([round(v, 3) for v in p])

    for x in (-6.8, -3.4, 3.4, 6.8):
        p = props.hanging_lantern(P, x, COL_Y - 0.72, 4.84)
        A["lanterns"].append([round(v, 3) for v in p])
        light(p, "hanging")
    for x in (-1.75, 1.75):
        p = props.hanging_lantern(P, x, GATE_Y + 0.95, 4.36, r=0.18, h=0.42)
        A["lanterns"].append([round(v, 3) for v in p])
        light(p, "hanging")
    for sx in (-1, 1):                       # candle stands inside the hall
        light((sx * 0.95, 16.3, PLAT_Z + 1.42), "candle")

    A["colliders"] = colliders()
    A["height"] = {
        "platform": {"x0": -PLAT_X, "x1": PLAT_X, "y0": PLAT_Y0, "y1": PLAT_Y1, "z": PLAT_Z},
        "stairs": {"x0": -STAIR_X, "x1": STAIR_X, "y0": STAIR_Y0, "y1": PLAT_Y0, "n": STAIR_N,
                   "tread": STAIR_TREAD, "z": PLAT_Z},
    }
    A["spawn"] = {"player": [0.0, -12.4, 0.0], "playerYaw": 0.0, "boss": [0.0, 5.6, 0.0], "bossYaw": 180.0,
                  "triggerY": -3.0}
    A["moon"] = {"to": list(MOON_TO), "color": list(MOON_COLOR), "intensity": MOON_E}
    A["sky"] = {"color": list(SKY_COLOR), "strength": SKY_STRENGTH}
    A["cameras"] = {
        "gate": {"pos": [0.0, -13.4, 1.72], "target": [0.0, 4.0, 2.7], "fov": 52},
        "hero": {"pos": [1.5, -10.3, 1.5], "target": [0.0, -12.4, 1.15], "fov": 40},
        "lantern": {"pos": [2.6, -5.2, 1.5], "target": [-0.4, -1.6, 1.0], "fov": 45},
        "hall": {"pos": [2.4, 0.6, 1.5], "target": [-0.3, 13.0, 3.2], "fov": 50},
        "corner": {"pos": [-9.2, 7.9, 1.75], "target": [6.5, -10.5, 1.4], "fov": 55},
    }
    A["materials"] = {n: {"albedo": list(p.albedo), "rough": p.rough, "metal": p.metal,
                          "emissive": list(p.emissive) if p.emissive else None,
                          "emissiveStrength": p.emissive_strength, "double": p.double, "uvscale": p.uvscale,
                          "bake": p.bake} for n, p in P.items()}
    return P, A


def colliders():
    B, C = [], []          # boxes [x0, y0, x1, y1], circles [x, y, r]
    B.append([-11.6, -15.6, -10.72, 9.9])
    B.append([10.72, -15.6, 11.6, BREAK_Y0 + 0.3])
    B.append([10.72, BREAK_Y1 - 0.3, 11.6, 9.9])
    B.append([10.0, BREAK_Y0 - 0.4, 11.6, BREAK_Y1 + 0.4])          # breach, blocked by rubble
    B.append([-11.6, -15.6, 11.6, -14.62])                           # gate line
    B.append([-10.6, 9.62, -STAIR_X - CHEEK_W, 10.02])               # front balustrade
    B.append([STAIR_X + CHEEK_W, 9.62, 10.6, 10.02])
    B.append([-STAIR_X - CHEEK_W, STAIR_Y0 - 0.45, -STAIR_X, 9.9])   # stair cheeks
    B.append([STAIR_X, STAIR_Y0 - 0.45, STAIR_X + CHEEK_W, 9.9])
    B.append([-10.6, 9.62, -10.08, 20.8])                            # platform sides
    B.append([10.08, 9.62, 10.6, 20.8])
    B.append([-8.75, 13.82, 8.75, 14.25])                            # hall facade
    B.append([-8.75, 13.82, -8.25, 19.3])
    B.append([8.25, 13.82, 8.75, 19.3])
    B.append([-10.6, 20.3, 10.6, 20.8])
    for x in COL_X:
        C.append([x, COL_Y, 0.34])
    B.append([-1.15, -3.15, 1.15, -0.85])                            # incense burner plinth
    for (x, y) in ((-3.5, -9.0), (3.5, -9.0), (-3.5, 3.0), (3.5, 3.0), (-8.9, 3.6)):
        C.append([x, y, 0.46])
    C.append([8.3, -2.4, 0.75])                                      # fallen lantern
    C.append([-4.5, 6.5, 0.5])
    C.append([4.5, 6.5, 0.5])
    C.append([-7.4, -4.6, 0.62])                                     # tree
    B.append([-8.25, -12.25, -6.95, -10.95])                         # statues
    B.append([6.95, -12.25, 8.25, -10.95])
    B.append([8.0, -8.65, 8.8, -7.15])                               # stele
    for (x, y) in ((-8.7, -1.4), (-8.0, -0.6), (-9.1, -0.2), (-7.3, -1.9), (-8.4, 0.9), (-6.6, -0.9), (-9.3, -2.4),
                   (8.9, -5.6), (9.3, -6.5)):
        C.append([x, y, 0.14])
    B.append([-10.1, 5.2, -9.3, 7.0])                                # barrels
    B.append([-9.85, 4.2, -8.75, 5.0])                               # crates
    B.append([9.1, 8.3, 9.9, 9.1])
    B.append([8.75, 7.4, 9.85, 8.1])
    C.append([-9.3, 8.4, 0.62])                                      # vat
    B.append([9.5, 0.7, 10.3, 2.5])                                  # weapon rack
    B.append([-8.5, 5.7, -6.3, 7.1])                                 # bell frame
    C.append([-5.7, 7.0, 0.36])                                      # banner poles
    C.append([5.7, 7.0, 0.36])
    return {"boxes": [[round(v, 3) for v in b] for b in B], "circles": [[round(v, 3) for v in c] for c in C]}


# --------------------------------------------------------------- materials
def make_materials(P):
    mats = {}
    for name, part in P.items():
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (*part.albedo, 1.0)
        bsdf.inputs["Roughness"].default_value = part.rough
        bsdf.inputs["Metallic"].default_value = 0.0          # metals are baked as diffuse; the game adds specular
        if part.emissive:
            bsdf.inputs["Emission Color"].default_value = (*part.emissive, 1.0)
            bsdf.inputs["Emission Strength"].default_value = part.emissive_strength
        if part.double:
            m.use_backface_culling = False
        mats[name] = m
    return mats


def setup_lights(A):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("Night")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (*SKY_COLOR, 1.0)
    bg.inputs["Strength"].default_value = SKY_STRENGTH

    sun = bpy.data.lights.new("Moon", "SUN")
    sun.energy = MOON_E
    sun.color = MOON_COLOR
    sun.angle = math.radians(1.2)
    so = bpy.data.objects.new("Moon", sun)
    scene.collection.objects.link(so)
    so.rotation_euler = (-Vector(MOON_TO)).to_track_quat('-Z', 'Y').to_euler()

    pts = []
    for i, l in enumerate(A["lights"]):
        inten, rng, col, rad = LIGHT_KINDS[l["kind"]]
        pl = bpy.data.lights.new("L%d" % i, "POINT")
        pl.energy = inten * 4.0 * math.pi
        pl.color = col
        pl.shadow_soft_size = rad
        po = bpy.data.objects.new("L%d" % i, pl)
        po.location = l["pos"]
        scene.collection.objects.link(po)
        pts.append(po)
    return so, pts


def setup_cycles(samples):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    c = scene.cycles
    c.device = "CPU"
    c.samples = samples
    c.use_adaptive_sampling = False
    c.max_bounces = 6
    c.diffuse_bounces = 5
    c.glossy_bounces = 2
    c.transmission_bounces = 2
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.sample_clamp_indirect = 6.0
    c.use_denoising = True
    scene.render.threads_mode = "AUTO"


# ------------------------------------------------------------- lightmap UVs
def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    return ob


def box_unwrap(me, scale):
    """Lightmap UVs by world-space box projection: every face is projected along its dominant axis, so a
    surface is one large island (a wall, a floor slab top with its chamfers) instead of the thousands of
    slivers smart-project makes of bevelled geometry. Islands never overlap: neighbouring faces that share
    a dominant axis form a graph over the projection plane."""
    n = len(me.polygons)
    nor = np.empty(n * 3, dtype=np.float32)
    me.polygons.foreach_get("normal", nor)
    nor = np.abs(nor.reshape(-1, 3))
    ls = np.empty(n, dtype=np.int32)
    lt = np.empty(n, dtype=np.int32)
    me.polygons.foreach_get("loop_start", ls)
    me.polygons.foreach_get("loop_total", lt)
    nl = len(me.loops)
    lv = np.empty(nl, dtype=np.int32)
    me.loops.foreach_get("vertex_index", lv)
    co = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    poly_of_loop = np.empty(nl, dtype=np.int32)
    loop_pos = ls[np.repeat(np.arange(n), lt)] + (np.arange(nl) - np.repeat(np.cumsum(lt) - lt, lt))
    poly_of_loop[loop_pos] = np.repeat(np.arange(n), lt)
    pn = nor[poly_of_loop]
    eps = 2e-3                                                       # 45-degree chamfers: Z first, then X
    ax = np.where(pn[:, 2] >= pn[:, 0] - eps, 2, np.where(pn[:, 0] >= pn[:, 1] - eps, 0, 1))
    P = co[lv]
    uv = np.empty((nl, 2), dtype=np.float32)
    m = ax == 2
    uv[m, 0] = P[m, 0]; uv[m, 1] = P[m, 1]
    m = ax == 0
    uv[m, 0] = P[m, 1]; uv[m, 1] = P[m, 2]
    m = ax == 1
    uv[m, 0] = P[m, 0]; uv[m, 1] = P[m, 2]
    me.uv_layers["UVLightmap"].data.foreach_set("uv", (uv * scale).ravel())


def unwrap_lightmap(objs_by_scale):
    """Unwrap each density group, scale it, then pack everything into one atlas."""
    groups = []
    for scale, objs in sorted(objs_by_scale.items(), key=lambda kv: -kv[0]):
        g = join(objs, "LM_%g" % scale)
        me = g.data
        box_unwrap(me, scale)
        groups.append(g)
        print("  unwrapped group lmscale=%g: %d faces" % (scale, len(me.polygons)))
    lm = join(groups, "LM")
    me = lm.data
    me.uv_layers.active = me.uv_layers["UVLightmap"]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, margin=LM_MARGIN, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    # texel density report
    uv = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers["UVLightmap"].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    print("  lightmap UV range: %.3f..%.3f  %.3f..%.3f" % (uv[:, 0].min(), uv[:, 0].max(), uv[:, 1].min(), uv[:, 1].max()))
    return lm


# -------------------------------------------------------------------- bake
def bake_lightmap(lm, out_dir, res, samples):
    scene = bpy.context.scene
    setup_cycles(samples)
    moon = bpy.data.objects["Moon"]
    glow = bpy.data.materials.get("glow")
    if glow:                                     # flame proxies: the point lights do the lighting
        glow.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 0.0

    imgs = []
    for nm in ("LM_indirect", "LM_direct"):
        img = bpy.data.images.new(nm, res, res, alpha=False, float_buffer=True)
        img.colorspace_settings.name = "Non-Color"
        imgs.append(img)
    nodes = []
    for m in lm.data.materials:
        nt = m.node_tree
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = imgs[0]
        for n in nt.nodes:
            n.select = False
        tex.select = True
        nt.nodes.active = tex
        nodes.append((nt, tex))

    bpy.ops.object.select_all(action="DESELECT")
    lm.select_set(True)
    bpy.context.view_layer.objects.active = lm
    lm.data.uv_layers.active = lm.data.uv_layers["UVLightmap"]
    scene.render.bake.margin = 6
    scene.render.bake.margin_type = "EXTEND"

    def run(img, flt):
        for nt, tex in nodes:
            tex.image = img
        t = time.time()
        bpy.ops.object.bake(type="DIFFUSE", pass_filter=flt, use_clear=True, margin=6, uv_layer="UVLightmap")
        arr = np.empty(res * res * 4, dtype=np.float32)
        img.pixels.foreach_get(arr)
        print("  baked %s in %.1fs" % (img.name, time.time() - t))
        return arr.reshape(res, res, 4)[..., :3].copy()

    t0 = time.time()
    ind = run(imgs[0], {"INDIRECT"})            # bounce light from everything (moon, fires, sky, emissive)
    moon.hide_render = True                     # direct moon light stays real-time (shadow mapped)
    direct = run(imgs[1], {"DIRECT"})           # direct light from sky, emissive meshes and point lights
    moon.hide_render = False
    L = np.nan_to_num(ind + direct, nan=0.0, posinf=0.0, neginf=0.0)
    L = np.clip(L, 0.0, None) / LM_SCALE
    raw_max = float(L.max())
    # soft ceiling: a surface right beside a brazier would otherwise clip (and its specular would follow)
    hi = L > LM_KNEE
    L[hi] = LM_KNEE + (LM_VMAX - LM_KNEE) * (1.0 - np.exp(-(L[hi] - LM_KNEE) / (LM_VMAX - LM_KNEE)))
    print("  lightmap stats: mean %.4f  p99 %.4f  max %.4f (unclamped %.2f)  (scale %g)  total %.1fs"
          % (L.mean(), np.percentile(L, 99), L.max(), raw_max, LM_SCALE, time.time() - t0))
    np.save(os.path.join(out_dir, "lightmap_raw.npy"), L.astype(np.float16))

    enc = np.where(L <= 0.0031308, L * 12.92, 1.055 * np.power(np.maximum(L, 1e-8), 1.0 / 2.4) - 0.055)
    enc = np.clip(enc, 0.0, 1.0)
    dither = (np.random.default_rng(7).random(enc.shape, dtype=np.float32) - 0.5) / 255.0
    px = np.ones((res, res, 4), dtype=np.float32)
    px[..., :3] = np.clip(enc + dither, 0.0, 1.0)
    out = bpy.data.images.new("LM_out", res, res, alpha=False, float_buffer=False)
    out.colorspace_settings.name = "sRGB"
    out.pixels.foreach_set(px.ravel())
    out.filepath_raw = os.path.join(out_dir, "lightmap.png")
    out.file_format = "PNG"
    out.save()
    print("  wrote", out.filepath_raw)
    return {"file": "lightmap.png", "scale": LM_SCALE, "res": res, "samples": samples}


# ------------------------------------------------------------------ export
def separate_by_material(lm):
    bpy.ops.object.select_all(action="DESELECT")
    lm.select_set(True)
    bpy.context.view_layer.objects.active = lm
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")
    objs = []
    for o in list(bpy.context.selected_objects):
        me = o.data
        used = set(p.material_index for p in me.polygons)
        name = None
        for idx in used:
            name = me.materials[idx].name
        o.name = name
        me.name = name
        objs.append(o)
    return objs


def glb_info(path):
    with open(path, "rb") as f:
        data = f.read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    js = json.loads(data[20:20 + jlen].decode("utf-8"))
    return js, len(data)


def export_glb(objs, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
        me = o.data
        me.uv_layers["UVMap"].active_render = True
        me.uv_layers.active = me.uv_layers["UVMap"]
        if "Col" in me.color_attributes:
            me.color_attributes.active_color = me.color_attributes["Col"]
            me.color_attributes.render_color_index = list(me.color_attributes.keys()).index("Col")
    bpy.context.view_layer.objects.active = objs[0]
    want = dict(filepath=path, export_format="GLB", use_selection=True, export_apply=False, export_texcoords=True,
                export_normals=True, export_tangents=False, export_materials="EXPORT", export_vertex_color="ACTIVE",
                export_all_vertex_colors=False, export_attributes=False, export_yup=True, export_animations=False,
                export_skins=False, export_morph=False, export_cameras=False, export_lights=False,
                export_extras=False, export_image_format="NONE")
    valid = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    kw = {k: v for k, v in want.items() if k in valid}
    bpy.ops.export_scene.gltf(**kw)
    js, size = glb_info(path)
    attrs = defaultdict(int)
    tris = 0
    for m in js["meshes"]:
        for p in m["primitives"]:
            for a in p["attributes"]:
                attrs[a] += 1
            tris += js["accessors"][p["indices"]]["count"] // 3
    print("  GLB %.1f MB, %d meshes, %d tris, attributes %s" % (size / 1e6, len(js["meshes"]), tris, dict(attrs)))
    return js


# ---------------------------------------------------------------- previews
def render_previews(A, out_dir, samples=48):
    scene = bpy.context.scene
    setup_cycles(samples)
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.view_settings.view_transform = "AgX"
    except TypeError:
        scene.view_settings.view_transform = "Filmic"
    scene.view_settings.exposure = 3.0
    cam = bpy.data.cameras.new("PreviewCam")
    co = bpy.data.objects.new("PreviewCam", cam)
    scene.collection.objects.link(co)
    scene.camera = co
    os.makedirs(out_dir, exist_ok=True)
    for name, c in A["cameras"].items():
        cam.sensor_fit = "HORIZONTAL"
        cam.angle = math.radians(c["fov"])
        cam.clip_start = 0.05
        cam.clip_end = 500
        co.location = c["pos"]
        d = Vector(c["target"]) - Vector(c["pos"])
        co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(out_dir, name + ".png")
        bpy.ops.render.render(write_still=True)
        print("  preview", scene.render.filepath)


# -------------------------------------------------------------------- main
def main():
    args = parse_args()
    out = args["out"]
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    t0 = time.time()

    if args["bake_only"]:
        bpy.ops.wm.open_mainfile(filepath=os.path.join(out, "level.blend"))
        A = json.load(open(os.path.join(out, "level.json"), encoding="utf-8"))
        lm = bpy.data.objects["LM"]
        bake = bake_lightmap(lm, out, args["res"], args["samples"])
        A["lightmap"] = bake
        with open(os.path.join(out, "level.json"), "w", encoding="utf-8") as f:
            json.dump(A, f, indent=1)
    else:
        P, A = build_scene()
        total = sum(p.tris for p in P.values())
        print("built %d tris in %.1fs" % (total, time.time() - t0))
        for n, p in sorted(P.items(), key=lambda kv: -kv[1].tris):
            print("   %-14s %7d" % (n, p.tris))
        coll = bpy.context.scene.collection
        mats = make_materials(P)
        objs = {}
        for name, part in P.items():
            ob = part.to_object(coll)
            ob.data.materials.append(mats[name])
            objs[name] = ob
        far = [objs[n] for n, p in P.items() if not p.bake]
        print("lightmap area budget (surface area x lmscale^2):")
        areas = {}
        for name, ob in objs.items():
            me = ob.data
            ar = np.empty(len(me.polygons), dtype=np.float32)
            me.polygons.foreach_get("area", ar)
            areas[name] = float(ar.sum())
        for name in sorted(areas, key=lambda n: -areas[n]):
            p = P[name]
            print("   %-14s %7d faces %8.1f m2  %s  weighted %8.1f" % (name, p.tris, areas[name],
                  ("lmscale %.2f" % p.lmscale) if p.bake else "not baked", areas[name] * p.lmscale ** 2))
        by_scale = defaultdict(list)
        for n, p in P.items():
            if p.bake:
                by_scale[p.lmscale].append(objs[n])
        lm = unwrap_lightmap(by_scale)
        print("lightmap unwrap done in %.1fs" % (time.time() - t0))
        setup_lights(A)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, "level.blend"))
        if args["bake"]:
            A["lightmap"] = bake_lightmap(lm, out, args["res"], args["samples"])
        else:
            A["lightmap"] = None
        with open(os.path.join(out, "level.json"), "w", encoding="utf-8") as f:
            json.dump(A, f, indent=1)

    parts = separate_by_material(lm)
    if args["bake_only"]:
        for o in bpy.data.objects:
            if o.type == "MESH" and o.name.startswith("ground_far"):
                parts.append(o)
    else:
        parts += far
    export_glb(parts, os.path.join(out, "level.glb"))
    if args["preview"]:
        render_previews(A, os.path.join(HERE, "preview"))
    print("done in %.1fs" % (time.time() - t0))


if __name__ == "__main__":
    main()
