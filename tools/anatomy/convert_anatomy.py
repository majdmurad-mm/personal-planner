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
# Z-Anatomy groups parts in collections; these patterns pick the layer for each collection (case-insensitive,
# first match wins). Collections that match none are left out and listed in the report.
LAYER_RULES = [
    ("skeleton", r"skelet|bone|osteolog|joint|ligament|cartilag|articul|teeth|tooth"),
    ("muscles", r"muscle|myolog|tendon|fascia"),
    ("organs", r"organ|splanchn|viscer|digest|respirat|urinar|genital|heart|cardio|vascul|arter|vein|lymph|nerv|neuro|brain|endocrin|sense|eye"),
]
# Sources with a non-commercial licence (named in the Z-Anatomy README attributions). Their parts are left out so
# the whole set stays CC BY-SA. Matched against collection names, object names and custom properties.
EXCLUDE_SOURCES = [r"inner\s*ear", r"cowley", r"\bkidney\b.*(cowley|lissie)"]
# Labels and helper objects that are not anatomy
SKIP_OBJECTS = r"(^text|label|\.label|_label|camera|light|lamp|empty|annotation|cheat|cutting|plane$)"
SIDE_PATTERNS = [(r"(\.l$|\.l\.|_l$|\bleft\b|\(l\)|sinister|sin\.?$)", "left"), (r"(\.r$|\.r\.|_r$|\bright\b|\(r\)|dexter|dext\.?$)", "right")]


def args():
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--zanatomy", required=True)
    p.add_argument("--makehuman", required=True)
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
    hay = " ".join([obj.name] + collection_names + [str(v) for k, v in obj.items() if isinstance(v, str)])
    return any(re.search(p, hay, re.I) for p in EXCLUDE_SOURCES)


def realise(obj):
    """Apply modifiers and transforms so the exported mesh is what Z-Anatomy shows."""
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
    bpy.ops.object.select_all(action="DESELECT")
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
    by_layer, skipped_cols, left_out = {"skeleton": [], "muscles": [], "organs": []}, set(), 0
    for o in list(bpy.data.objects):
        if o.type != "MESH" or re.search(SKIP_OBJECTS, o.name, re.I):
            continue
        cols = [c.name for c in o.users_collection]
        parent_cols = [c.name for c in bpy.data.collections if any(o.name in cc.objects for cc in [c])]
        names = cols + parent_cols
        if excluded(o, names):
            left_out += 1
            continue
        layer = layer_of(names) or layer_of([c.name for c in bpy.data.collections if any(child in c.children_recursive for child in o.users_collection)])
        if not layer:
            skipped_cols.update(cols)
            continue
        by_layer[layer].append(o)
    report["left_out_noncommercial_parts"] = left_out
    report["collections_without_layer"] = sorted(skipped_cols)[:80]
    for layer, objs in by_layer.items():
        for o in objs:
            realise(o)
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
    before = tris(body)
    after = decimate_to([body], BUDGET["outer"]["tris"])
    size = export_layer([body], os.path.join(out, "outer.glb"), level)
    report["layers"]["outer"] = {"parts": 1, "tris_before": before, "tris_after": after, "bytes": size, "budget_bytes": BUDGET["outer"]["bytes"], "within_budget": size <= BUDGET["outer"]["bytes"]}
    parts.append(part_info(body, "outer", None, "MakeHuman (CC0)"))


def main():
    a = args()
    os.makedirs(a.out, exist_ok=True)
    report, parts = {"layers": {}, "budget": BUDGET}, []
    convert_makehuman(a.makehuman, a.out, a.draco_level, report, parts)
    convert_zanatomy(a.zanatomy, a.out, a.draco_level, report, parts)
    with open(os.path.join(a.out, "parts.json"), "w", encoding="utf-8") as f:
        json.dump({"licence": "CC BY-SA 4.0 (Z-Anatomy, after BodyParts3D CC BY-SA 2.1 JP); outer body CC0 (MakeHuman)", "parts": parts}, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(a.out, "report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    print(json.dumps(report["layers"], indent=1))


if __name__ == "__main__":
    main()
