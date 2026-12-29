"""Builds public/assets/tbmq.bin + tbmq.json, the UATXcavators machine in the underground scene.

    python tools/tbm_model.py <uatxcavators-tbm>/build-app/data

The input is parts.json and mesh.bin of the team's public build app (github.com/Sam-Indyk/uatxcavators-tbm),
a read-only export of the Fusion assembly (positions int16 in 0.1 mm, z along the machine from the cutting face). Only what can be seen from
outside goes into the site: internals, the launch frame and the jacking pipes are left out.
Output: x along the machine in mm, positions uint16 within each mesh's box, as underground.js reads.
"""

import json
import sys
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent.parent / "public" / "assets"
CUTTER = {"CH-101", "CH-102", "CH-103", "CH-106", "CH-110", "CH-113", "CH-114", "CH-115", "CH-116", "CH-117",
          "CUTTER", "BOLT-HEAD", "BOLT-CUT", "BOLT-PLATE", "BOLT-WEDGE", "NUT-CUT"}
SHELL = {"SH-107", "SH-108", "SH-120", "SCREW-SKIN", "SCREW-RUN"}
STEEL = {"SH-103", "SH-117", "SH-118", "SEAT-FRONT", "RETAINER-F", "SEAL-COVER"}

src = Path(sys.argv[1])
d = json.loads((src / "parts.json").read_text())
raw = (src / "mesh.bin").read_bytes()
pos = np.frombuffer(raw, np.int16, d["nVert"] * 3).reshape(-1, 3)
idx = np.frombuffer(raw, np.uint16, d["nIdx"], d["posBytes"])

groups = {}
for b in d["bodies"]:
    group = next((n for n, keys in (("Cutterhead", CUTTER), ("Shell", SHELL), ("Steel", STEEL)) if b["k"] in keys), None)
    if not group:
        continue
    p = pos[b["vo"]:b["vo"] + b["vn"]] / 10  # 0.1 mm -> mm
    v = np.stack([p[:, 2], p[:, 1], -p[:, 0]], 1)
    groups.setdefault(group, []).append((v, idx[b["io"]:b["io"] + b["in"]].astype(np.uint32)))

chunks, meshes, off = [], [], 0
for group, parts in sorted(groups.items()):
    base, tris = 0, []
    for v, t in parts:
        tris.append(t + base)
        base += len(v)
    v, t = np.concatenate([p[0] for p in parts]), np.concatenate(tris)
    assert len(v) <= 65535
    lo, hi = v.min(0), v.max(0)
    vb = np.round((v - lo) / np.maximum(hi - lo, 1e-6) * 65535).astype(np.uint16).tobytes()
    ib = t.astype(np.uint16).tobytes()
    vb_pad, ib_pad = b"\0" * (-len(vb) % 4), b"\0" * (-len(ib) % 4)
    meshes.append({"group": group, "lo": lo.round(2).tolist(), "hi": hi.round(2).tolist(),
                   "v": [off, len(v)], "i": [off + len(vb) + len(vb_pad), len(t)]})
    chunks += [vb, vb_pad, ib, ib_pad]
    off += len(vb) + len(vb_pad) + len(ib) + len(ib_pad)
(OUT / "tbmq.bin").write_bytes(b"".join(chunks))
(OUT / "tbmq.json").write_text(json.dumps({"units": "mm", "meshes": meshes}))
print(f"tbmq.bin: {off / 1e3:.0f} KB,", [(m["group"], m["lo"], m["hi"]) for m in meshes])
