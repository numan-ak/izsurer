"""Çıktı üretimi: ısı haritası PNG, GeoTIFF, eş zaman çizgileri ve halkalar."""
from __future__ import annotations

import io

import numpy as np
from PIL import Image
from rasterio.io import MemoryFile
from shapely.geometry import LineString, Point, mapping
from izsurer.geo import shp_transform
from skimage import measure

from ..area import AreaGrid

# Isı rampası: şeffaf kehribardan koyu kızıla. Konum, RGB, opaklık
_STOPS = [
    (0.00, (255, 214, 140), 0),
    (0.08, (255, 196, 92), 70),
    (0.30, (255, 140, 40), 150),
    (0.60, (232, 72, 30), 200),
    (1.00, (150, 20, 40), 235),
]


def heat_png(prob: np.ndarray, gamma: float = 0.5) -> bytes:
    v = prob.astype(np.float64)
    top = np.quantile(v[v > 0], 0.995) if np.any(v > 0) else 1.0
    t = np.clip(v / top, 0, 1) ** gamma
    xs = np.array([s[0] for s in _STOPS])
    rgba = np.zeros((*t.shape, 4), dtype=np.uint8)
    for ch in range(3):
        rgba[..., ch] = np.interp(t, xs, [s[1][ch] for s in _STOPS]).astype(np.uint8)
    rgba[..., 3] = np.interp(t, xs, [s[2] for s in _STOPS]).astype(np.uint8)
    rgba[v <= 0, 3] = 0
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def corners_lonlat(grid: AreaGrid) -> list[list[float]]:
    """MapLibre image kaynağı için köşeler: sol üst, sağ üst, sağ alt, sol alt."""
    xmin, ymin, xmax, ymax = grid.bounds
    pts = [(xmin, ymax), (xmax, ymax), (xmax, ymin), (xmin, ymin)]
    return [list(grid.to_wgs84.transform(x, y)) for x, y in pts]


def geotiff_bytes(grid: AreaGrid, values: np.ndarray, nodata: float = 0.0) -> bytes:
    profile = {
        "driver": "GTiff",
        "height": values.shape[0],
        "width": values.shape[1],
        "count": 1,
        "dtype": "float32",
        "crs": grid.crs,
        "transform": grid.transform,
        "nodata": nodata,
        "compress": "deflate",
    }
    with MemoryFile() as mem:
        with mem.open(**profile) as ds:
            ds.write(values.astype(np.float32), 1)
            ds.update_tags(units="olasilik/km2", producer="izsurer")
        return mem.read()


def isochrones(grid: AreaGrid, travel_h: np.ndarray, levels: list[float]) -> list[dict]:
    t = np.where(np.isfinite(travel_h), travel_h, 1e6)
    feats = []
    tr = grid.to_wgs84.transform
    for lvl in levels:
        if lvl >= np.nanmax(np.where(np.isfinite(travel_h), travel_h, 0)):
            continue
        for c in measure.find_contours(t, lvl):
            if len(c) < 8:
                continue
            rows, cols = c[:, 0], c[:, 1]
            xs = grid.transform.c + (cols + 0.5) * grid.res
            ys = grid.transform.f - (rows + 0.5) * grid.res
            line = LineString(np.column_stack([xs, ys])).simplify(grid.res * 0.75)
            line = shp_transform(tr, line)
            feats.append({"type": "Feature", "geometry": mapping(line), "properties": {"hours": lvl}})
    return feats


def rings(grid: AreaGrid, ipp_xy: tuple[float, float], quantiles: tuple[float, ...]) -> list[dict]:
    tr = grid.to_wgs84.transform
    labels = ("%25", "%50", "%75", "%95")
    out = []
    for q, lab in zip(quantiles, labels):
        ring = Point(ipp_xy).buffer(q, quad_segs=32).exterior
        out.append(
            {
                "type": "Feature",
                "geometry": mapping(shp_transform(tr, ring)),
                "properties": {"label": lab, "radius_km": round(q / 1000, 2)},
            }
        )
    return out
