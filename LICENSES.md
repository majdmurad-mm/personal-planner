# Third-party content

## 3D anatomy (Health › Body)

The 3D body on the Health page is built from these sources by `tools/anatomy/` (the source files are not in this
repository; the converted models are served from the planner's public `anatomy` storage bucket):

| Part | Source | Licence |
|---|---|---|
| Skeleton, muscles, organs | **Z-Anatomy**, the libre 3D atlas of anatomy (https://github.com/Z-Anatomy/Models-of-human-anatomy) | CC BY-SA 4.0 |
| … built on | **BodyParts3D**, © The Database Center for Life Science (DBCLS) | CC BY-SA 2.1 Japan |
| Outer body (archived, no longer shown) | **MakeHuman** default assets (base mesh and targets), https://www.makehumancommunity.org | CC0 1.0 |

The converted skeleton, muscle and organ files are adaptations of Z-Anatomy and BodyParts3D. They are shared under
**CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/); the same licence applies to anyone who adapts
them further. Changes made: parts selected by layer, meshes reduced in detail, compressed (Draco), and a clear English
name added per part.

Z-Anatomy also contains models under non-commercial licences (an inner ear model, CC BY-NC-SA 4.0, and a kidney
model, CC BY-NC 4.0). They are left out of the converted files: the inner-ear structures and the kidneys are not
included.

Credit line shown on the Body page (inside the 3D canvas and in the page footer): “Z-Anatomy, after BodyParts3D, CC BY-SA 4.0”.
The MakeHuman outer body was taken out of the viewer in the Health redesign (December 2026); its scripts are archived in
`tools/anatomy/archive/` and its converted file stays in storage, unused.

## Libraries

three.js (MIT), loaded from a CDN at a pinned version.
