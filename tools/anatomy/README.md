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
live, with their licence file, in the separate assets repository.

## Budget

| Layer | Triangles | Size (Draco) |
|---|---|---|
| Outer body | 60,000 | under 2 MB |
| Skeleton | 300,000 | under 5 MB |
| Muscles | 320,000 | under 5 MB |
| Organs | 220,000 | under 5 MB |

`report.json` lists the real triangles and bytes per layer against these numbers.
