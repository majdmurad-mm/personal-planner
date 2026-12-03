"""Print the structure of MakeHuman's base.npz and the macro targets in targets.npz (names only)."""
import numpy as np, sys, re
mh = sys.argv[sys.argv.index("--") + 1]
b = np.load(mh + "/data/3dobjs/base.npz", allow_pickle=True)
print("base keys:", {k: (b[k].shape, str(b[k].dtype)) for k in b.files})
for k in b.files:
    if b[k].dtype.kind in "SUO" and b[k].size < 400:
        print(k, list(b[k])[:60])
t = np.load(mh + "/data/targets.npz", allow_pickle=True)
names = t.files
print("targets entries:", len(names))
print([n for n in names if re.search(r"macrodetails/(universal|caucasian|african|asian)-male-young", n, re.I)][:20])
print([n for n in names if "macrodetails" in n][:12])
