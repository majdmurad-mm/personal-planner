"""Print how a .blend is organised: collections (with object and triangle counts) and a sample of object names.
Run: blender --background <file.blend> --python tools/anatomy/inspect_blend.py -- <out.json>"""
import bpy, json, sys

out = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else None

def tri_count(o):
    if o.type != "MESH":
        return 0
    o.data.calc_loop_triangles()
    return len(o.data.loop_triangles)

def walk(col, depth=0, path=""):
    objs = [o for o in col.objects]
    meshes = [o for o in objs if o.type == "MESH"]
    row = {"path": (path + "/" if path else "") + col.name, "depth": depth, "objects": len(objs), "meshes": len(meshes),
           "tris": sum(tri_count(o) for o in meshes), "sample": [o.name for o in meshes[:6]], "hidden": bool(col.hide_viewport or col.hide_render)}
    rows = [row]
    for ch in col.children:
        rows += walk(ch, depth + 1, row["path"])
    return rows

rows = walk(bpy.context.scene.collection)
types = {}
for o in bpy.data.objects:
    types[o.type] = types.get(o.type, 0) + 1
props = {}
for o in bpy.data.objects:
    for k in o.keys():
        props[k] = props.get(k, 0) + 1
res = {"blender": bpy.app.version_string, "objects": len(bpy.data.objects), "types": types, "custom_props": props,
       "total_mesh_tris": sum(tri_count(o) for o in bpy.data.objects if o.type == "MESH"), "collections": rows}
if out:
    with open(out, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
print("objects", res["objects"], "types", types, "tris", res["total_mesh_tris"], "collections", len(rows))
