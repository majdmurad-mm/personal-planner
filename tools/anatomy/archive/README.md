# Archived: the outer body (MakeHuman)

The Health redesign (December 2026) took the outer body out of the 3D viewer: it did not match the Z-Anatomy
skeleton, muscles and organs, and its skin read like a mannequin. The viewer now opens on muscles and skeleton.

Kept here, not deleted:

- `make_mh_male.py` builds MakeHuman's default neutral male from its own CC0 data (arms lowered to match the
  Z-Anatomy skeleton) as an OBJ, for `convert_anatomy.py` to fit and export as `outer.glb`.
- `peek_mh.py` lists what is inside MakeHuman's data files.
- The converted file `outer.glb` stays in the public storage bucket at `anatomy/v1/outer.glb` (never overwrite files
  in `v1/`, see `../README.md`). Nothing in the planner loads it any more.

To bring the outer body back: add `"outer"` to the layers the Body page passes to `PPBody3D.mount` (health/bodypage.js)
and to `PPBody3D.LAYERS` (health/body3d.js), and point the outer regions back at it with a migration (the rollback of
`20261207006000_outer_to_inner.sql` does that).
