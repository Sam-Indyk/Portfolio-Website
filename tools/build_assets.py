"""
Build binary assets for the 3D site.

  python tools/build_assets.py galaxies <EigenGalactic dir>
      -> public/assets/galaxies.jpg   16×16 atlas of 256px colour Galaxy Zoo 2 cutouts.
         Slots 0..47 are the held-out test galaxies from EigenGalactic/export_web.py, in
         the same order as eigengalaxies.bin; the rest are training-set galaxies.
      -> public/assets/galaxies-gray.bin   the 64×64 grayscale PCA input for every slot,
         so clicking any sky galaxy can show its eigen-decomposition.

Run the galaxies step with EigenGalactic's venv (needs galaxy-datasets, Pillow, numpy).
"""

import json
import os
import sys
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent.parent / "public" / "assets"


def galaxies(eg_dir):
    from PIL import Image
    from galaxy_datasets import gz2

    os.chdir(eg_dir)
    sys.path.insert(0, str(eg_dir))
    from Eigengalactic import IMAGE_SIZE, NUM_TRAINING_IMAGES
    import export_web

    data_root = "galaxy_data"
    catalog, _ = gz2(root=data_root, train=True, download=False)
    paths = list(catalog["file_loc"][:NUM_TRAINING_IMAGES])
    cache = np.load(os.path.join(data_root, f"cache_{NUM_TRAINING_IMAGES}_{IMAGE_SIZE[0]}x{IMAGE_SIZE[1]}.npy"))

    # Reproduce export_web.py's selection exactly.
    keep = np.flatnonzero(cache.max(axis=1) > 0)
    order = np.random.default_rng(export_web.SEED).permutation(len(keep))
    test_rows = keep[order[:export_web.NUM_TEST_IMAGES]]
    rest = [r for r in keep[order[export_web.NUM_TEST_IMAGES:]]]

    def bright_enough(row):
        return cache[row].reshape(IMAGE_SIZE)[24:40, 24:40].mean() > 60

    backdrop_pool = [r for r in rest if bright_enough(r)]

    tile, grid = 256, 16
    yy, xx = np.mgrid[0:tile, 0:tile]
    vignette = np.clip(1.15 - np.hypot(xx - tile / 2 + 0.5, yy - tile / 2 + 0.5) / (tile / 2), 0, 1)[..., None] ** 0.8

    def cutout(row):
        p = paths[row]
        p = p if os.path.exists(p) else os.path.join(data_root, p)
        im = Image.open(p).convert("RGB")
        w, h = im.size
        c = int(min(w, h) * 0.6)  # GZ2 cutouts are centred; ~254 px of the 424 px original = native resolution
        im = im.crop(((w - c) // 2, (h - c) // 2, (w + c) // 2, (h + c) // 2)).resize((tile, tile), Image.LANCZOS)
        # Black-level each channel so the sky (and any colour cast) blends away additively on black.
        a = np.asarray(im).astype(np.float32)
        a = np.clip((a - np.percentile(a, 40, axis=(0, 1))) * 1.25, 0, 255)
        edge = np.concatenate([a[:6].ravel(), a[-6:].ravel(), a[:, :6].ravel(), a[:, -6:].ravel()]).mean()
        return a * vignette, edge

    tiles = [cutout(r)[0] for r in test_rows]
    used = list(test_rows)
    for r in backdrop_pool:
        if len(tiles) == grid * grid:
            break
        a, edge = cutout(r)
        if edge < 6:
            tiles.append(a)
            used.append(r)
    # Grayscale 64×64 pixels (the PCA input) for every tile, so any galaxy can be decomposed.
    np.clip(cache[used], 0, 255).astype(np.uint8).tofile(OUT / "galaxies-gray.bin")
    atlas = Image.new("RGB", (tile * grid, tile * grid))
    for i, a in enumerate(tiles):
        atlas.paste(Image.fromarray(a.astype(np.uint8)), ((i % grid) * tile, (i // grid) * tile))
    rows = tiles

    OUT.mkdir(parents=True, exist_ok=True)
    atlas.save(OUT / "galaxies.jpg", quality=86)
    (OUT / "galaxies.json").write_text(json.dumps({"tile": tile, "grid": grid, "count": len(rows), "test": len(test_rows)}))
    print(f"galaxies.jpg: {len(rows)} galaxies ({len(test_rows)} with eigen-decompositions)")


if __name__ == "__main__":
    galaxies(Path(sys.argv[2]))
