"""Copy the charger map's data into the dashboard (topdown/site/dist/map/).

The map is built by tools/charger_reach/build.py into charging/site/dist/ (index.html with the
map data inline, and buildings.bin). This script never changes those files. It reads the
inline data of index.html, leaves out the charger site names (the dashboard's tooltip shows
the site's category instead), and writes:

  topdown/site/dist/map/map_data.json   ward shapes, charger sites, settings of the map
  topdown/site/dist/map/buildings.bin   apartment building points (copied byte for byte)

Standard library only. Run from the project folder:
    python3 -I tools/topdown_dashboard/copy_map.py [--root DIR] [--out-root DIR]
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_ROOT = HERE.parent.parent
MARK = "const D = "

# Keys of the map data the dashboard uses (the rest of the charger page's data is left out).
KEEP = ["frame", "step", "nsteps", "cap", "cell", "sets", "siteCounts", "categories", "wards",
        "wardLand", "wardBox", "context", "borders", "sites", "n", "check"]


class CopyError(Exception):
    pass


def read_map_data(index_html: str) -> dict:
    i = index_html.find(MARK)
    if i < 0:
        raise CopyError("charging/site/dist/index.html: map data not found")
    j = index_html.find(";\n", i)
    try:
        d = json.loads(index_html[i + len(MARK):j])
    except ValueError as e:
        raise CopyError(f"map data is not JSON: {e}")
    missing = [k for k in KEEP if k not in d]
    if missing:
        raise CopyError(f"map data has no {missing[0]}")
    if d["sets"][:2] != ["all_dealers", "all_no_dealers"]:
        raise CopyError(f"unexpected charger sets {d['sets']}")
    out = {k: d[k] for k in KEEP}
    # site rows: [x, y, set mask, fast, name, category, n fast, n normal]; drop the name
    out["sites"] = [s[:4] + [""] + s[5:] for s in d["sites"]]
    return out


def copy_map(root: Path, out_root: Path | None = None) -> dict:
    src = root / "charging" / "site" / "dist"
    data = read_map_data((src / "index.html").read_text(encoding="utf-8"))
    binp = src / "buildings.bin"
    size = binp.stat().st_size
    if size != 6 * data["n"]:
        raise CopyError(f"buildings.bin has {size} bytes, expected {6 * data['n']}")
    dst = (out_root or root) / "topdown" / "site" / "dist" / "map"
    dst.mkdir(parents=True, exist_ok=True)
    (dst / "map_data.json").write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    shutil.copyfile(binp, dst / "buildings.bin")
    return {"dir": dst, "data": data, "bin_bytes": size}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=DEFAULT_ROOT, help="project folder")
    ap.add_argument("--out-root", type=Path, default=None, help="write under this folder")
    args = ap.parse_args(argv)
    try:
        res = copy_map(args.root, args.out_root)
    except (CopyError, OSError) as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 1
    d = res["data"]
    print(f"Wrote {res['dir'] / 'map_data.json'} ({len(d['sites'])} sites, {len(d['wards'])} wards)")
    print(f"Copied buildings.bin ({res['bin_bytes']:,} bytes, {d['n']:,} buildings)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
