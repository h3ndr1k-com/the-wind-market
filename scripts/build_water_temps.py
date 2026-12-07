#!/usr/bin/env python3
"""
Build src/lib/spot-water-temps.generated.json: monthly mean sea-surface
temperature (°C) per spot, for the cold-water badge.

Source: NOAA OI SST V2 High Resolution, monthly long-term mean 1991–2020,
0.25° grid. Public domain. Requested credit: "NOAA OI SST V2 High Resolution
Dataset data provided by the NOAA PSL, Boulder, Colorado, USA, from their
website at https://psl.noaa.gov".

Each spot takes the nearest ocean cell that has data in all 12 months, up to
MAX_KM away. Spots with none (lakes, inland water) get no entry, so they never
show a badge. Not run in CI; rerun by hand after catalogue changes:

  python3 -m venv .tmp/sst-venv && .tmp/sst-venv/bin/pip install netCDF4 numpy
  .tmp/sst-venv/bin/python scripts/build_water_temps.py [--nc PATH]

Without --nc the file is downloaded to .tmp/ (46 MB). A review CSV with the
cell distance per spot goes to .tmp/water-temps-review.csv.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import re
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from apply_catalog_overrides import SPOTS_TS, spot_blocks  # noqa: E402

KITE_APP = Path(__file__).resolve().parent.parent
OUT = KITE_APP / "src" / "lib" / "spot-water-temps.generated.json"
REVIEW = KITE_APP / ".tmp" / "water-temps-review.csv"
NC_URL = "https://downloads.psl.noaa.gov/Datasets/noaa.oisst.v2.highres/sst.mon.ltm.1991-2020.nc"
NC_DEFAULT = KITE_APP / ".tmp" / "sst.mon.ltm.1991-2020.nc"
MAX_KM = 50.0

LAT_RE = re.compile(r"^\s*lat:\s*(-?[\d.]+),", re.M)
LON_RE = re.compile(r"^\s*lon:\s*(-?[\d.]+),", re.M)


def haversine_km(a_lat: float, a_lon: float, b_lat: float, b_lon: float) -> float:
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp, dl = p2 - p1, math.radians(b_lon - a_lon)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(h))


def read_spots(text: str) -> list[tuple[str, float, float]]:
    out = []
    for sid, (a, b) in spot_blocks(text).items():
        block = text[a:b]
        lat, lon = LAT_RE.search(block), LON_RE.search(block)
        if lat and lon:
            out.append((sid, float(lat.group(1)), float(lon.group(1))))
    return out


def nearest_ocean(grid, lat: float, lon: float, max_km: float = MAX_KM):
    """grid: (lats, lons, valid(i, j) -> bool, temps(i, j) -> list[float]).
    Returns (temps, cell_lat, cell_lon, km) or None."""
    lats, lons, valid, temps = grid
    step = abs(lons[1] - lons[0])
    i0 = min(range(len(lats)), key=lambda i: abs(lats[i] - lat))
    lon360 = lon % 360.0
    j0 = int(round((lon360 - lons[0]) / step)) % len(lons)
    rings = int(max_km / (111.0 * step)) + 2
    best = None
    for di in range(-rings, rings + 1):
        i = i0 + di
        if not 0 <= i < len(lats):
            continue
        for dj in range(-rings * 3, rings * 3 + 1):
            j = (j0 + dj) % len(lons)
            if not valid(i, j):
                continue
            clon = lons[j] if lons[j] <= 180 else lons[j] - 360
            km = haversine_km(lat, lon, lats[i], clon)
            if km <= max_km and (best is None or km < best[4]):
                best = (i, j, lats[i], clon, km)
    if best is None:
        return None
    i, j, clat, clon, km = best
    return temps(i, j), clat, clon, km


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--nc", type=Path, default=None, help="local sst.mon.ltm.1991-2020.nc")
    args = ap.parse_args()
    import numpy as np  # noqa: PLC0415
    import netCDF4  # noqa: PLC0415

    nc = args.nc or NC_DEFAULT
    if not nc.exists():
        nc.parent.mkdir(parents=True, exist_ok=True)
        print(f"downloading {NC_URL}")
        urllib.request.urlretrieve(NC_URL, nc)
    ds = netCDF4.Dataset(nc)
    sst = ds["sst"][:]  # (12, lat, lon), masked over land
    lats = [float(x) for x in ds["lat"][:]]
    lons = [float(x) for x in ds["lon"][:]]
    mask = np.ma.getmaskarray(sst).any(axis=0) | ~np.isfinite(np.ma.filled(sst, np.nan)).all(axis=0)
    data = np.ma.filled(sst, np.nan)

    grid = (
        lats,
        lons,
        lambda i, j: not mask[i, j],
        lambda i, j: [round(float(data[m, i, j]), 1) for m in range(12)],
    )
    spots = read_spots(SPOTS_TS.read_text(encoding="utf-8"))
    result: dict[str, list[float]] = {}
    rows = []
    for sid, lat, lon in spots:
        hit = nearest_ocean(grid, lat, lon)
        if hit is None:
            rows.append({"id": sid, "spot_lat": lat, "spot_lon": lon, "cell_lat": "", "cell_lon": "", "km": "", "jan": "", "jul": ""})
            continue
        temps, clat, clon, km = hit
        result[sid] = temps
        rows.append({"id": sid, "spot_lat": lat, "spot_lon": lon, "cell_lat": clat, "cell_lon": clon, "km": round(km, 1), "jan": temps[0], "jul": temps[6]})
    OUT.write_text(json.dumps(dict(sorted(result.items())), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    REVIEW.parent.mkdir(parents=True, exist_ok=True)
    with REVIEW.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    print(f"{len(result)}/{len(spots)} spots have a water temperature; review: {REVIEW}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
