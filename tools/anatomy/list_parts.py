"""List every mesh in the main numbered Z-Anatomy collections: name, top collection, triangles, and any
attribution-like custom properties. Run: blender --background <Startup.blend> --python tools/anatomy/list_parts.py -- <out.json>"""
import bpy, json, sys

out = sys.argv[sys.argv.index("--") + 1]
rows = []
for top in bpy.context.scene.collection.children:
    if not top.name[:1].isdigit():
        continue
    for o in top.all_objects:
        if o.type != "MESH":
            continue
        o.data.calc_loop_triangles()
        extra = {k: str(o[k])[:80] for k in o.keys() if any(w in k.lower() for w in ("author", "source", "licen", "credit", "attrib"))}
        rows.append({"name": o.name, "top": top.name, "tris": len(o.data.loop_triangles), "hidden": o.hide_get() or o.hide_render, **({"extra": extra} if extra else {})})
with open(out, "w", encoding="utf-8") as f:
    json.dump(rows, f, ensure_ascii=False)
print("parts", len(rows))
