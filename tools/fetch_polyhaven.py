"""
Download CC0 textures and the sky HDRI from Poly Haven into public/assets/.

  python tools/fetch_polyhaven.py

Textures land in public/assets/tex/<id>/{diff,nor,rough}.jpg (1k), only the maps the site reads;
the lighting sky in public/assets/sky-1k.hdr. Then run tools/optimize_assets.py.
"""
import json
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "assets"
TEXTURES = {
    "sparse_grass": ["diff"],
    "painted_plaster_wall": ["diff", "rough"],
    "precast_stone_paving": ["diff"],
    "wood_floor": ["diff", "rough"],
    "brushed_concrete_2": ["diff", "nor", "rough"],
    "asphalt_02": ["diff", "nor", "rough"],
    "cliff_side": ["diff", "nor", "rough"],
}
SKY = "kloppenheim_06_puresky"
UA = {"User-Agent": "samuelindyk.com asset fetch"}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA)).read()


for tid, maps in TEXTURES.items():
    files = json.loads(get(f"https://api.polyhaven.com/files/{tid}"))
    d = OUT / "tex" / tid
    d.mkdir(parents=True, exist_ok=True)
    for key, name in [("Diffuse", "diff"), ("nor_gl", "nor"), ("Rough", "rough")]:
        if name in maps:
            (d / f"{name}.jpg").write_bytes(get(files[key]["1k"]["jpg"]["url"]))
    print(tid, "ok")

files = json.loads(get(f"https://api.polyhaven.com/files/{SKY}"))
(OUT / "sky-1k.hdr").write_bytes(get(files["hdri"]["1k"]["hdr"]["url"]))
print(SKY, "ok")
