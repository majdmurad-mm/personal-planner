"""Convert the 3D anatomy sources into small web files for the Health Body page.

Run from Blender, so it can be re-run any time the sources or the budget change:

    blender --background --factory-startup --python tools/anatomy/convert_anatomy.py -- \
        --zanatomy  <folder with the unzipped Z-Anatomy template (contains a .blend)> \
        --makehuman <neutral male exported from MakeHuman as .obj or .fbx> \
        --out       <output folder, e.g. ../planner-3d-assets/body>

Sources (downloaded from their official pages; never committed to the planner repo):
  * Z-Anatomy, https://github.com/Z-Anatomy/Models-of-human-anatomy  (CC BY-SA 4.0), built on
    BodyParts3D, (c) The Database Center for Life Science (CC BY-SA 2.1 Japan).
  * MakeHuman, https://www.makehumancommunity.org  (exported models are CC0).

What it writes, one file per layer, each compressed with Draco:
  outer.glb, skeleton.glb, muscles.glb, organs.glb   the meshes, every part a named node
  parts.json                                         every part: node name, clear name, layer, side, centre,
                                                     size, and the source it came from (for the credits)
  report.json                                        triangles and bytes per layer, against the budget

Rules it keeps:
  * Only CC BY-SA / CC BY / CC0 parts. Parts from sources with a non-commercial licence are left out, and the
    report names how many were left out (see EXCLUDE_SOURCES).
  * Part names are kept on the nodes; the clear name ("Biceps brachii, left") goes in parts.json.
  * Each layer is decimated until it fits its triangle budget; nothing is merged across parts, so a click
    still finds one part.
Share-alike: the files this writes are adaptations of Z-Anatomy and BodyParts3D and are CC BY-SA 4.0.
"""
import bpy, bmesh, json, math, os, re, sys, glob, argparse
from mathutils import Vector

# ---------------------------------------------------------------- settings
# Triangle budgets per layer. With Draco (14-bit positions, 10-bit normals) a triangle costs about 10–14 bytes,
# so these land near the size budget: outer < 2 MB, the others < 5 MB.
BUDGET = {
    "outer": {"tris": 60_000, "bytes": 2_000_000},
    "skeleton": {"tris": 300_000, "bytes": 5_000_000},
    "muscles": {"tris": 320_000, "bytes": 5_000_000},
    "organs": {"tris": 220_000, "bytes": 5_000_000},
}
# Smallest part keeps at least this many triangles, so small bones and muscles stay recognisable.
MIN_TRIS_PER_PART = 120
# Z-Anatomy keeps its atlas in numbered top-level collections ("1: Skeletal system" ...). The "Bonus collection",
# "9: Regions of human body" (surface regions) and "2: Muscular insertions" (attachment marks) are not exported.
LAYER_RULES = [
    ("skeleton", r"^(1: skeletal system|3: joints)$"),
    ("muscles", r"^4: muscular system$"),
    ("organs", r"^(5: cardiovascular system|6: lymphoid organs|7: nervous system & sense organs|8: visceral systems)$"),
]
# Z-Anatomy also bundles an inner ear model (CC BY-NC-SA 4.0) and a kidney model (CC BY-NC 4.0). The file does not
# record which mesh came from which source, so every inner-ear structure and the kidneys are left out, which keeps
# the whole set CC BY-SA. Matched against object names.
EXCLUDE_SOURCES = [r"^(cochlea|vestibule|kidney|renal pelvis)\.(l|r)$", r"^cochlear nerve$", r"semicircular canal"]
# Labels and helper objects that are not anatomy
SKIP_OBJECTS = r"(\.[gji]$|^text|label|camera|light|lamp|annotation|cheat|cutting|plane$)"   # .g/.j/.i are Z-Anatomy group labels
# Covering sheets in the muscle collection (fascia, retinacula, subcutaneous layers) hide the muscles: not exported.
MUSCLE_SKIP = r"fascia|retinacul|\btela\b|subcutan|panniculus"
SIDE_PATTERNS = [(r"(\.l$|\.l\.|_l$|\bleft\b|\(l\)|sinister|sin\.?$)", "left"), (r"(\.r$|\.r\.|_r$|\bright\b|\(r\)|dexter|dext\.?$)", "right")]


def args():
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--zanatomy", required=True)
    p.add_argument("--makehuman", default=None, help="optional: without it, outer.glb is not written")
    p.add_argument("--out", required=True)
    p.add_argument("--draco-level", type=int, default=7)
    return p.parse_args(a)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def layer_of(collection_names):
    for name in collection_names:
        for layer, pat in LAYER_RULES:
            if re.search(pat, name, re.I):
                return layer
    return None


def side_of(name):
    n = name.lower()
    for pat, side in SIDE_PATTERNS:
        if re.search(pat, n):
            return side
    return None


def clear_name(name, side):
    """'Biceps_brachii.l' -> 'Biceps brachii, left'. Keeps Latin/English as Z-Anatomy has it, tidied."""
    n = re.sub(r"\.\d{3}$", "", name)                       # Blender duplicates: .001
    for pat, _ in SIDE_PATTERNS:
        n = re.sub(pat, "", n, flags=re.I)
    n = re.sub(r"[_\.]+", " ", n).strip(" -,")
    n = re.sub(r"\s{2,}", " ", n)
    n = n[:1].upper() + n[1:] if n else name
    return n + (", " + side if side else "")


def tris(obj):
    me = obj.data
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def excluded(obj, collection_names):
    return any(re.search(p, obj.name, re.I) for p in EXCLUDE_SOURCES)


def realise(obj):
    """Apply modifiers and transforms so the exported mesh is what Z-Anatomy shows."""
    if obj.data.users > 1:
        obj.data = obj.data.copy()                         # mirrored parts can share one mesh
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for m in list(obj.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=m.name)
        except RuntimeError:
            obj.modifiers.remove(m)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)


def decimate_to(objs, target):
    """Bring the summed triangle count of objs under target, each part keeping MIN_TRIS_PER_PART."""
    total = sum(tris(o) for o in objs)
    if total <= target:
        return total
    ratio = max(0.01, target / total)
    for o in objs:
        t = tris(o)
        r = min(1.0, max(ratio, MIN_TRIS_PER_PART / max(t, 1)))
        if r < 0.999:
            mod = o.modifiers.new("web_decimate", "DECIMATE")
            mod.ratio = r
            mod.use_collapse_triangulate = True
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.ops.object.modifier_apply(modifier=mod.name)
    return sum(tris(o) for o in objs)


def export_layer(objs, path, level):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=True,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=level,
        export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_texcoord_quantization=10,
        export_texcoords=False, export_materials="NONE", export_cameras=False, export_lights=False,
        export_extras=True, export_yup=True)
    return os.path.getsize(path)


def part_info(o, layer, side, source):
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    lo = Vector((min(v.x for v in bb), min(v.y for v in bb), min(v.z for v in bb)))
    hi = Vector((max(v.x for v in bb), max(v.y for v in bb), max(v.z for v in bb)))
    c = (lo + hi) / 2
    # glTF is Y-up: (x, z, -y)
    return {"node": o.name, "name": clear_name(o.name, side), "layer": layer, "side": side, "source": source,
            "center": [round(c.x, 4), round(c.z, 4), round(-c.y, 4)], "size": [round(hi.x - lo.x, 4), round(hi.z - lo.z, 4), round(hi.y - lo.y, 4)]}


def convert_zanatomy(folder, out, level, report, parts):
    blends = sorted(glob.glob(os.path.join(folder, "**", "*.blend"), recursive=True), key=os.path.getsize, reverse=True)
    if not blends:
        raise SystemExit("No .blend file found under " + folder)
    bpy.ops.wm.open_mainfile(filepath=blends[0])
    report["zanatomy_file"] = os.path.basename(blends[0])
    by_layer, skipped_cols, left_out, seen = {"skeleton": [], "muscles": [], "organs": []}, set(), 0, set()
    for top in list(bpy.context.scene.collection.children):
        layer = layer_of([top.name])
        if not layer:
            skipped_cols.add(top.name)
            continue
        for o in top.all_objects:
            if o.type != "MESH" or o.name in seen or re.search(SKIP_OBJECTS, o.name, re.I):
                continue
            seen.add(o.name)
            o.data.calc_loop_triangles()
            if not o.data.loop_triangles:
                continue
            if excluded(o, [top.name]):
                left_out += 1
                continue
            if layer == "muscles" and re.search(MUSCLE_SKIP, o.name, re.I):
                report["muscle_sheets_left_out"] = report.get("muscle_sheets_left_out", 0) + 1
                continue
            by_layer[layer].append(o)
    report["left_out_noncommercial_parts"] = left_out
    report["collections_not_exported"] = sorted(skipped_cols)
    # every chosen part goes into one visible collection per layer, so it can be selected and exported
    for lc in bpy.context.view_layer.layer_collection.children:
        lc.exclude = True
    for layer, objs in by_layer.items():
        col = bpy.data.collections.new("WEB_" + layer)
        bpy.context.scene.collection.children.link(col)
        for o in objs:
            col.objects.link(o)
            o.hide_viewport = False
            o.hide_render = False
        bpy.context.view_layer.update()
        for o in objs:
            o.hide_set(False)
    for layer, objs in by_layer.items():
        for o in objs:
            realise(o)
        if layer == "skeleton":
            pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
            report["skeleton_bounds"] = [[min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)], [max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)]]
        elif report.get("skeleton_bounds"):
            # a part whose box is not inside the body (with a margin), or bigger than the body, is broken: leave it out
            lo, hi = Vector(report["skeleton_bounds"][0]), Vector(report["skeleton_bounds"][1]); h = hi.z - lo.z; m = 0.12 * h
            keep, dropped = [], report.setdefault("dropped_outside_body", [])
            for o in objs:
                p = [o.matrix_world @ Vector(c) for c in o.bound_box]
                a = Vector((min(v.x for v in p), min(v.y for v in p), min(v.z for v in p))); b = Vector((max(v.x for v in p), max(v.y for v in p), max(v.z for v in p)))
                inside = a.x > lo.x - m and a.y > lo.y - m and a.z > lo.z - m and b.x < hi.x + m and b.y < hi.y + m and b.z < hi.z + m
                if inside and max(b - a) < 1.1 * h:
                    keep.append(o)
                else:
                    dropped.append(layer + ": " + o.name)
            objs[:] = keep
        before = sum(tris(o) for o in objs)
        after = decimate_to(objs, BUDGET[layer]["tris"])
        size = export_layer(objs, os.path.join(out, layer + ".glb"), level)
        report["layers"][layer] = {"parts": len(objs), "tris_before": before, "tris_after": after, "bytes": size, "budget_bytes": BUDGET[layer]["bytes"], "within_budget": size <= BUDGET[layer]["bytes"]}
        for o in objs:
            parts.append(part_info(o, layer, side_of(o.name), "Z-Anatomy / BodyParts3D"))


def convert_makehuman(path, out, level, report, parts):
    clear_scene()
    ext = os.path.splitext(path)[1].lower()
    if ext == ".obj":
        bpy.ops.wm.obj_import(filepath=path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    else:
        raise SystemExit("MakeHuman export must be .obj or .fbx")
    objs = [o for o in bpy.data.objects if o.type == "MESH" and not re.search(r"eye|brow|lash|teeth|tongue|hair|cloth|helper|proxy", o.name, re.I)]
    for o in objs:
        realise(o)
    body = objs[0] if len(objs) == 1 else max(objs, key=tris)
    body.name = "Body"
    sb = report.get("skeleton_bounds")
    if sb:                                                  # fit the outer body around the skeleton
        pts = [body.matrix_world @ Vector(c) for c in body.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        k = (sb[1][2] - sb[0][2]) / max(hi.z - lo.z, 1e-6) * 1.02   # skin sits a little outside the bones
        body.scale = (k, k, k)
        bpy.context.view_layer.update()
        pts = [body.matrix_world @ Vector(c) for c in body.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        body.location += Vector(((sb[0][0] + sb[1][0]) / 2 - (lo.x + hi.x) / 2, (sb[0][1] + sb[1][1]) / 2 - (lo.y + hi.y) / 2, sb[0][2] - (sb[1][2] - sb[0][2]) * 0.01 - lo.z))
        bpy.context.view_layer.update()
        bpy.ops.object.select_all(action="DESELECT"); body.select_set(True); bpy.context.view_layer.objects.active = body
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        report["outer_fit_scale"] = round(k, 4)
    before = tris(body)
    after = decimate_to([body], BUDGET["outer"]["tris"])
    size = export_layer([body], os.path.join(out, "outer.glb"), level)
    report["layers"]["outer"] = {"parts": 1, "tris_before": before, "tris_after": after, "bytes": size, "budget_bytes": BUDGET["outer"]["bytes"], "within_budget": size <= BUDGET["outer"]["bytes"]}
    parts.append(part_info(body, "outer", None, "MakeHuman (CC0)"))


def main():
    a = args()
    os.makedirs(a.out, exist_ok=True)
    report, parts = {"layers": {}, "budget": BUDGET}, []
    convert_zanatomy(a.zanatomy, a.out, a.draco_level, report, parts)
    if a.makehuman:
        convert_makehuman(a.makehuman, a.out, a.draco_level, report, parts)
    with open(os.path.join(a.out, "parts.json"), "w", encoding="utf-8") as f:
        json.dump({"licence": "CC BY-SA 4.0 (Z-Anatomy, after BodyParts3D CC BY-SA 2.1 JP); outer body CC0 (MakeHuman)", "parts": parts}, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(a.out, "report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    print(json.dumps(report["layers"], indent=1))


if __name__ == "__main__":
    main()
