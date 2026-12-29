"""
Shrink the site's runtime assets (run after the other asset tools):

  python tools/optimize_assets.py

- JPG/PNG textures in public/assets -> WebP (originals removed). Earth day/cloud maps are capped at
  4096 px; the seal at 512 px.
"""
from pathlib import Path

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
