# 3D anatomy assets for the Health Body page

`convert_anatomy.py` turns the source models into one compressed `.glb` per layer plus `parts.json`. Run it in
Blender (headless) whenever the sources or the size budget change:

    blender --background --factory-startup --python tools/anatomy/convert_anatomy.py -- \
        --zanatomy <unzipped Z-Anatomy template> --makehuman <neutral-male.obj> --out <assets repo>/body

## Sources

| Layer | Source | Licence |
|---|---|---|
| Skeleton, muscles, organs | [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy), built on BodyParts3D (The Database Center for Life Science) | CC BY-SA 4.0 (BodyParts3D: CC BY-SA 2.1 Japan) |
| Outer body | [MakeHuman](https://www.makehumancommunity.org), a neutral male exported with the default assets | CC0 |

Z-Anatomy also bundles a few models under non-commercial licences (named in its README). The script leaves them
out (`EXCLUDE_SOURCES`), so everything it writes stays CC BY-SA, and its report says how many parts were left out.

The source files are never committed here. The converted files are adaptations, so they carry CC BY-SA 4.0 and
live, with their licence file, in Supabase storage (see Storage below).

## Budget

| Layer | Triangles | Size (Draco) |
|---|---|---|
| Outer body | 60,000 | under 2 MB |
| Skeleton | 300,000 | under 5 MB |
| Muscles | 320,000 | under 5 MB |
| Organs | 220,000 | under 5 MB |

`report.json` lists the real triangles and bytes per layer against these numbers.

## Storage

The converted files live in the public Supabase storage bucket `anatomy` (migration
`supabase/migrations/20261206005000_anatomy_bucket.sql`: anyone can read, only the owner can write), in a versioned
folder: `anatomy/v1/` holds outer.glb, muscles.glb, skeleton.glb, organs.glb, parts.json and LICENSE.txt.

Every file is uploaded with `cacheControl: "31536000"` (one year), so browsers keep it and a repeat visit loads the
3D body without touching the network. Because of that, **never overwrite a file in `v1/`**: a browser that already has
it would keep the old copy for up to a year. A new conversion goes into a new folder (`v2/`), and the page and the
connector switch to it (`anatomyBase()` in health/bodypage.js, `anatomyParts()` in planner-mcp, and
`shared/build-region-parts.js` for body_region_parts).
