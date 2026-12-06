"""Sentetik test alanı.

Gerçek veri indirilmeden önce sistemi uçtan uca denemek ve otomatik testler
için kullanılır. Fraktal gürültüden bir arazi, akış birikiminden dereler,
en düşük maliyetli yollarla köy yolları ve patikalar üretir.
Coğrafi referans Sapanca çevresine yerleştirilir; arazi gerçek değildir.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from affine import Affine
from pyproj import Transformer
from scipy import ndimage
from skimage.graph import route_through_array
from shapely.geometry import LineString, MultiLineString, Point
from shapely.ops import linemerge

from izsurer.geo import shp_transform

from ..area import AreaGrid
from .rasterops import line_layers, slope_degrees, to_feature, water_polygons_from_mask

CRS = "EPSG:32636"


def _fractal(shape, rng, octaves=7, persistence=0.62):
    out = np.zeros(shape)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        sigma = max(shape) / (2 ** (o + 1.5))
        n = ndimage.gaussian_filter(rng.standard_normal(shape), sigma)
        n /= np.abs(n).max() + 1e-12
        out += amp * n
        total += amp
        amp *= persistence
    return out / total


def _flow_accumulation(dem: np.ndarray) -> np.ndarray:
    rows, cols = dem.shape
    order = np.argsort(dem, axis=None)[::-1]
    acc = np.ones(dem.size)
    flat = dem.ravel()
    offsets = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
    down = np.full(dem.size, -1, dtype=np.int64)
    for idx in order:
        r, c = divmod(int(idx), cols)
        best, drop = -1, 0.0
        for dr, dc in offsets:
            rr, cc = r + dr, c + dc
            if 0 <= rr < rows and 0 <= cc < cols:
                d = (flat[idx] - flat[rr * cols + cc]) / (1.414 if dr and dc else 1.0)
                if d > drop:
                    best, drop = rr * cols + cc, d
        down[idx] = best
        if best >= 0:
            acc[best] += acc[idx]
    return acc.reshape(rows, cols), down


def _least_cost_path(cost: np.ndarray, start, goal):
    path, _ = route_through_array(cost, start, goal, fully_connected=True, geometric=True)
    return path


def build_synthetic(out_root: Path, size: int = 520, res: float = 30.0, seed: int = 7) -> AreaGrid:
    rng = np.random.default_rng(seed)
    shape = (size, size)
    to_proj = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
    cx, cy = to_proj.transform(30.27, 40.62)
    x0 = round(cx - size * res / 2, -1)
    y0 = round(cy + size * res / 2, -1)
    transform = Affine(res, 0, x0, 0, -res, y0)

    base = _fractal(shape, rng)
    ridge = 1 - np.abs(_fractal(shape, rng, octaves=4))
    dem = 150 + 1100 * (0.65 * base + 0.35 * ridge)
    yy, xx = np.mgrid[0:size, 0:size] / size
    dem += 260 * yy  # güneye doğru yükselen arazi
    dem = ndimage.gaussian_filter(dem, 1.2)
    # kuzeyde bir göl çanağı
    lake_c = (int(size * 0.14), int(size * 0.42))
    bowl = np.hypot((np.arange(size)[:, None] - lake_c[0]) / 26, (np.arange(size)[None, :] - lake_c[1]) / 60)
    dem -= 140 * np.exp(-(bowl**2))
    lake_level = np.percentile(dem, 4)
    water = (dem < lake_level) & (bowl < 1.6)
    water = ndimage.binary_opening(water, iterations=2)
    dem = np.where(water, lake_level, dem).astype(np.float32)

    slope = slope_degrees(dem, res)
    acc, down = _flow_accumulation(np.where(water, lake_level - 1, dem))
    stream_mask = (acc > 900) & ~water

    # arazi örtüsü
    lc = np.full(shape, 10, dtype=np.uint8)  # orman
    low = dem < np.percentile(dem, 35)
    patches = ndimage.gaussian_filter(rng.random(shape), 6)
    patches = (patches - patches.min()) / (patches.max() - patches.min())
    lc[low & (slope < 7)] = 40  # tarım
    lc[~low & (slope < 4) & (patches > 0.55)] = 30  # çayır
    lc[(slope > 6) & (slope < 16) & (patches < 0.3)] = 20  # çalılık
    lc[water] = 80

    # köyler
    candidates = np.argwhere((slope < 6) & ~water & (dem < np.percentile(dem, 55)))
    villages = [tuple(candidates[i]) for i in rng.choice(len(candidates), 5, replace=False)]
    for r, c in villages:
        rr, cc = np.ogrid[:size, :size]
        lc[((rr - r) ** 2 + (cc - c) ** 2 < 36) & ~water] = 50

    cost = 1 + (slope / 6.0) ** 2 + np.where(water, 1e4, 0)
    to_wgs = Transformer.from_crs(CRS, "EPSG:4326", always_xy=True).transform

    def cells_to_line(cells):
        xs = [transform.c + (c + 0.5) * res for _, c in cells]
        ys = [transform.f - (r + 0.5) * res for r, _ in cells]
        return LineString(list(zip(xs, ys))).simplify(res * 0.6)

    lines = {"road": [], "track": [], "path": [], "stream": []}
    for a, b in zip(villages[:-1], villages[1:]):
        lines["road"].append(cells_to_line(_least_cost_path(cost, a, b)))
    edge_pts = [(2, int(size * 0.8)), (size - 3, int(size * 0.3)), (int(size * 0.5), size - 3)]
    for v, e in zip(villages, edge_pts):
        lines["track"].append(cells_to_line(_least_cost_path(cost * 0.8, v, e)))
    for _ in range(9):
        a = tuple(candidates[rng.integers(len(candidates))])
        b = (int(rng.integers(10, size - 10)), int(rng.integers(10, size - 10)))
        if water[b]:
            continue
        lines["path"].append(cells_to_line(_least_cost_path(cost**0.6, a, b)))

    # dere hücrelerinden çizgi üret
    segs = []
    for idx in np.flatnonzero(stream_mask.ravel()):
        d = down[idx]
        if d < 0:
            continue
        r, c = divmod(int(idx), size)
        r2, c2 = divmod(int(d), size)
        if stream_mask[r2, c2] or water[r2, c2]:
            segs.append(cells_to_line([(r, c), (r2, c2)]))
    merged = linemerge(MultiLineString(segs)) if segs else None
    if merged is not None:
        parts = [merged] if merged.geom_type == "LineString" else list(merged.geoms)
        lines["stream"] = [p.simplify(res * 0.6) for p in parts if p.length > 4 * res]

    dist, on_line = line_layers(lines, shape, transform, res)
    water_polys = water_polygons_from_mask(water, transform, 0.05e6, res)

    out_root.mkdir(parents=True, exist_ok=True)
    cls_of = {"road": "minor", "track": "track", "path": "trail", "stream": "stream"}
    feats = [to_feature(shp_transform(to_wgs, g), kind=k, cls=cls_of[k]) for k, gs in lines.items() for g in gs]
    (out_root / "lines.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats}), encoding="utf-8")
    wfeats = [to_feature(shp_transform(to_wgs, g), kind="water") for g in water_polys]
    (out_root / "water.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": wfeats}), encoding="utf-8")
    places = []
    for i, (r, c) in enumerate(villages):
        x, y = transform.c + (c + 0.5) * res, transform.f - (r + 0.5) * res
        places.append(to_feature(shp_transform(to_wgs, Point(x, y)), name=f"Köy {i + 1}", place="village"))
    (out_root / "places.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": places}), encoding="utf-8")

    xmin, ymax = x0, y0
    xmax, ymin = x0 + size * res, y0 - size * res
    w, s = to_wgs(xmin, ymin)
    e, n = to_wgs(xmax, ymax)
    v0 = villages[0]
    ipp = to_wgs(transform.c + (v0[1] + 10.5) * res, transform.f - (v0[0] + 6.5) * res)
    grid = AreaGrid(
        name="sentetik",
        crs=CRS,
        transform=transform,
        dem=dem,
        landcover=lc,
        water=water,
        dist=dist,
        on_line=on_line,
        meta={
            "title": "Sentetik test alanı",
            "synthetic": True,
            "bbox_wgs84": [round(w, 5), round(s, 5), round(e, 5), round(n, 5)],
            "sources": {"dem": "sentetik", "landcover": "sentetik", "osm": "sentetik"},
            "scenarios": [
                {
                    "id": "deneme",
                    "title": "Deneme senaryosu",
                    "lon": round(ipp[0], 6),
                    "lat": round(ipp[1], 6),
                    "profile": "toplayici",
                    "elapsed_h": 6,
                    "note": "Sentetik arazide örnek bir kayıp olayı.",
                }
            ],
        },
        root=out_root,
    )
    grid.save(out_root)
    return grid
