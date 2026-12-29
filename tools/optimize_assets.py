"""
Shrink the site's runtime assets (run after the other asset tools):

  python tools/optimize_assets.py

- JPG/PNG textures in public/assets -> WebP (originals removed). Earth day/cloud maps are capped at
  4096 px; the seal at 512 px.
- The road and tunnel lining's detail maps (HALF) are halved to 512 px, where the finer level is never
  seen. Not the rock face's (cliff_side): it is seen close up and visibly softens.
- sky-1k.hdr -> 512 x 256, same name. It is never shown, only turned into the plaza's soft reflections
  and ambient light (sky-backdrop.webp is the visible sky).
- dn600.bin (float32 positions, uint32 indices) -> dn600q.bin: positions quantized to uint16 within
  each mesh's bounding box (0.02 mm steps on a 1.3 m machine) and uint16 indices where they fit.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

A = Path(__file__).resolve().parent.parent / "public" / "assets"
Image.MAX_IMAGE_PIXELS = None


def webp(src: Path, max_w=None, quality=82, mode=None):
    im = Image.open(src)
    if mode:
        im = im.convert(mode)
    elif im.mode not in ("RGB", "RGBA", "L"):
        im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
    if max_w and im.width > max_w:
        im = im.resize((max_w, round(im.height * max_w / im.width)), Image.LANCZOS)
    out = src.with_suffix(".webp")
    im.save(out, "WEBP", quality=quality, method=6)
    print(f"{src.relative_to(A)}: {src.stat().st_size/1e6:.2f} -> {out.stat().st_size/1e6:.2f} MB")
    src.unlink()


for f in sorted(A.glob("earth/*.jpg")):
    webp(f, max_w=4096, quality=84, mode="L" if ("clouds" in f.name or "specular" in f.name) else None)
for f in sorted(A.glob("tex/*/*.jpg")):
    webp(f, quality=80, mode="L" if f.stem == "rough" else None)
for name, w in [("galaxies.jpg", None), ("sky-backdrop.jpg", None), ("au-seal.png", 512)]:
    if (A / name).exists():
        webp(A / name, max_w=w, quality=88)

# ---- half-size detail maps ----
HALF = ["asphalt_02/nor", "asphalt_02/rough", "brushed_concrete_2/nor"]


def halve(f: Path):
    with Image.open(f) as im:
        if im.width <= 512:
            return
        px = np.asarray(im.convert("RGB"), np.float64)
    px = px.reshape(px.shape[0] // 2, 2, px.shape[1] // 2, 2, 3).mean((1, 3))
    if f.stem == "nor":   # average directions, not colours: back to unit length
        v = px / 127.5 - 1
        px = (v / np.linalg.norm(v, axis=2, keepdims=True) + 1) * 127.5
    out = Image.fromarray(np.round(px).astype(np.uint8))
    before = f.stat().st_size
    (out if f.stem == "nor" else out.convert("L")).save(f, "WEBP", quality=90, method=6)
    print(f"{f.relative_to(A)}: {before/1e6:.2f} -> {f.stat().st_size/1e6:.2f} MB")


for name in HALF:
    halve(A / "tex" / f"{name}.webp")


# ---- lighting HDR (Radiance RGBE, run-length encoded) ----
def read_hdr(f: Path):
    b = f.read_bytes()
    start = b.index(b"\n\n") + 2
    end = b.index(b"\n", start)
    _, h, _, w = b[start:end].split()
    h, w, k = int(h), int(w), end + 1
    rgbe = np.empty((h, 4, w), np.uint8)
    for y in range(h):
        k += 4                                   # scanline marker
        for c in range(4):
            x = 0
            while x < w:
                n = b[k]
                if n > 128:                      # a run of one value
                    n -= 128
                    rgbe[y, c, x:x + n] = b[k + 1]
                    k += 2
                else:                            # n literal values
                    rgbe[y, c, x:x + n] = np.frombuffer(b, np.uint8, n, k + 1)
                    k += 1 + n
                x += n
    e = rgbe[:, 3].astype(int)
    return rgbe[:, :3].transpose(0, 2, 1) * np.where(e > 0, np.ldexp(1.0, e - 136), 0)[..., None]


def rle(row: bytes):
    out, i, lit = bytearray(), 0, bytearray()

    def flush():
        if lit:
            out.append(len(lit))
            out.extend(lit)
            lit.clear()

    while i < len(row):
        n = 1
        while i + n < len(row) and n < 127 and row[i + n] == row[i]:
            n += 1
        if n >= 3:
            flush()
            out += bytes((128 + n, row[i]))
        else:
            for v in row[i:i + n]:
                lit.append(v)
                if len(lit) == 128:
                    flush()
        i += n
    flush()
    return bytes(out)


def write_hdr(f: Path, rgb):
    h, w, _ = rgb.shape
    m, e = np.frexp(rgb.max(2))
    rgbe = np.zeros((h, w, 4), np.uint8)
    rgbe[..., :3] = np.minimum(np.round(rgb * np.ldexp(1.0, 8 - e)[..., None]), 255)
    rgbe[..., 3] = np.where(m > 0, e + 128, 0)
    body = b"".join(bytes((2, 2, w >> 8, w & 255)) + b"".join(rle(row[:, c].tobytes()) for c in range(4)) for row in rgbe)
    f.write_bytes(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n" + f"-Y {h} +X {w}\n".encode() + body)


sky = A / "sky-1k.hdr"
rgb = read_hdr(sky)
if rgb.shape[1] > 512:
    before = sky.stat().st_size
    write_hdr(sky, rgb.reshape(256, 2, 512, 2, 3).mean((1, 3)))
    print(f"sky-1k.hdr: {before/1e6:.2f} -> {sky.stat().st_size/1e6:.2f} MB")

# ---- DN600 ----
meta = json.loads((A / "dn600.json").read_text())
buf = (A / "dn600.bin").read_bytes()
chunks, meshes, off = [], [], 0
for m in meta["meshes"]:
    v = np.frombuffer(buf, np.float32, m["v"][1] * 3, m["v"][0]).reshape(-1, 3)
    i = np.frombuffer(buf, np.uint32, m["i"][1], m["i"][0])
    lo, hi = v.min(0), v.max(0)
    q = np.round((v - lo) / np.maximum(hi - lo, 1e-6) * 65535).astype(np.uint16)
    idx = i.astype(np.uint16) if len(v) <= 65535 else i
    vb, ib = q.tobytes(), idx.tobytes()
    pad = (-len(vb)) % 4
    entry = {**{k: m[k] for k in ("color", "group")}, "lo": lo.tolist(), "hi": hi.tolist(),
             "v": [off, len(v)], "i": [off + len(vb) + pad, len(idx)], "i32": idx.dtype == np.uint32}
    chunks += [vb, b"\0" * pad, ib, b"\0" * ((-len(ib)) % 4)]
    off += len(vb) + pad + len(ib) + ((-len(ib)) % 4)
    meshes.append(entry)
(A / "dn600q.bin").write_bytes(b"".join(chunks))
(A / "dn600q.json").write_text(json.dumps({"units": "mm", "quantized": True, "meshes": meshes}))
print(f"dn600: {len(buf)/1e6:.2f} -> {off/1e6:.2f} MB")
