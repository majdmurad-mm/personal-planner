"""Build MakeHuman's default neutral male from its own CC0 data (base mesh + macro targets) and save the body as
OBJ, without opening the MakeHuman window. Same result as MakeHuman with: gender male (1.0), age 25 (0.5),
average muscle and weight (0.5), average height and proportions, the three ethnic targets mixed equally.

Run with Blender's Python (it has numpy):
    blender --background --factory-startup --python tools/anatomy/make_mh_male.py -- <makehuman folder> <out.obj>
where <makehuman folder> is the one holding data/3dobjs/base.npz and data/targets.npz.
Later (not now) the same file can take the owner's height and weight, by mixing the height and weight targets."""
import numpy as np, sys, os, json, math

args = sys.argv[sys.argv.index("--") + 1:]
mh, out = args[0], args[1]
b = np.load(os.path.join(mh, "data/3dobjs/base.npz"))
t = np.load(os.path.join(mh, "data/targets.npz"))
coord = b["coord"].astype(np.float64)

def target(name, weight):
    idx, vec = t["targets/macrodetails/" + name + ".index"], t["targets/macrodetails/" + name + ".vector"]
    vec = vec.astype(np.float64)
    if t["targets/macrodetails/" + name + ".vector"].dtype.kind == "i":
        vec = vec * 1e-3                                   # compiled targets store offsets in thousandths
    coord[idx] += weight * vec

target("universal-male-young-averagemuscle-averageweight", 1.0)
for race in ("african", "asian", "caucasian"):
    target(race + "-male-young", 1.0 / 3.0)

# lower the arms: MakeHuman stands in an A-pose; Z-Anatomy's skeleton has the arms hanging close to the body
ARM_ANGLE_DEG = float(os.environ.get("MH_ARM_ANGLE", "11"))   # angle of the arm from straight down, in the front view
skel = json.load(open(os.path.join(mh, "data/rigs/default.mhskel"), encoding="utf-8"))
wts = json.load(open(os.path.join(mh, "data/rigs/default_weights.mhw"), encoding="utf-8"))["weights"]
joint = lambda name: coord[np.array(skel["joints"][name])].mean(axis=0)
children = {}
for bn, bd in skel["bones"].items():
    children.setdefault(bd["parent"], []).append(bn)
def chain(root):
    out, todo = [], [root]
    while todo:
        x = todo.pop(); out.append(x); todo += children.get(x, [])
    return out
for side in ("L", "R"):
    pivot, wrist = joint("upperarm01.%s____head" % side), joint("wrist.%s____head" % side)
    arm = wrist - pivot                                   # MakeHuman: x sideways, y up, z forward
    now = math.atan2(abs(arm[0]), -arm[1])                # current angle from straight down
    turn = (now - math.radians(ARM_ANGLE_DEG)) * (-1 if arm[0] > 0 else 1)
    c, sn = math.cos(turn), math.sin(turn)
    w = np.zeros(len(coord))
    for bn in chain("upperarm01." + side):
        for v, x in wts.get(bn, []):
            w[v] += x
    w = np.clip(w, 0, 1)
    d = coord - pivot
    rot = np.stack([c * d[:, 0] - sn * d[:, 1], sn * d[:, 0] + c * d[:, 1], d[:, 2]], axis=1) + pivot
    coord[:] = coord + w[:, None] * (rot - coord)
    print("arm", side, "from", round(math.degrees(now), 1), "to", ARM_ANGLE_DEG, "degrees")

# face groups: keep the body only (MakeHuman's base mesh also carries helper and joint geometry)
fgstr, fgidx = b["fgstr"].tobytes().decode("ascii"), list(b["fgidx"]) + [len(b["fgstr"])]
names = [fgstr[fgidx[i]:fgidx[i + 1]] for i in range(len(fgidx) - 1)]
body = [i for i, n in enumerate(names) if n == "body"]
faces = [f for f, g in zip(b["fvert"], b["group"]) if g in body]
used = sorted({int(v) for f in faces for v in f})
remap = {v: i + 1 for i, v in enumerate(used)}
with open(out, "w") as fh:
    fh.write("# MakeHuman default neutral male, built from MakeHuman's CC0 assets\no Body\n")
    for v in used:
        x, y, z = coord[v] / 10.0                         # MakeHuman works in decimetres
        fh.write("v %.5f %.5f %.5f\n" % (x, y, z))
    for f in faces:
        q = [remap[int(v)] for v in f]
        if q[3] == q[2] or q[3] == q[0]:
            q = q[:3]
        fh.write("f " + " ".join(map(str, q)) + "\n")
print("body vertices", len(used), "faces", len(faces), "groups", len(names))
