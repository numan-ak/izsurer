"""Bir kayıp olayı için tüm arama planını üretir."""
from __future__ import annotations

import math
import time
from dataclasses import dataclass, field

import numpy as np
from rasterio import features as rio_features
from shapely.geometry import mapping
from izsurer.geo import shp_transform

from ..area import AreaGrid
from . import render
from .probability import probability_surface
from .profiles import get_profile, landcover_table
from .segments import build_segments
from .traveltime import TOBLER_FLAT_KMH, travel_time_hours

MAX_SIDE_CELLS = 720
ISO_LEVELS = [0.5, 1, 2, 3, 4, 6, 8, 12, 16, 24]


@dataclass
class SegmentResult:
    code: str
    geom_wgs84: dict
    area_km2: float
    poa: float
    pden: float
    rank: int
    landcover: str
    sweep_width_m: float
    distance_km: float
    label: tuple[float, float] = (0.0, 0.0)


@dataclass
class IncidentResult:
    ipp: tuple[float, float]
    profile: dict
    elapsed_h: float | None
    row: float
    resolution_m: float
    segments: list[SegmentResult]
    rings: list[dict]
    isochrones: list[dict]
    heat_png: bytes
    heat_corners: list[list[float]]
    probability_tif: bytes
    regions: dict = field(default_factory=dict)
    stats: dict = field(default_factory=dict)

    def segments_geojson(self) -> dict:
        return {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "geometry": s.geom_wgs84,
                    "properties": {
                        "code": s.code,
                        "area_km2": round(s.area_km2, 4),
                        "poa": s.poa,
                        "pden": s.pden,
                        "rank": s.rank,
                        "landcover": s.landcover,
                        "sweep_width_m": s.sweep_width_m,
                        "distance_km": round(s.distance_km, 2),
                        "lx": round(s.label[0], 6),
                        "ly": round(s.label[1], 6),
                    },
                }
                for s in self.segments
            ],
        }


def compute_incident(
    area: AreaGrid,
    lon: float,
    lat: float,
    profile_key: str,
    elapsed_h: float | None = None,
    alpha: float = 0.5,
) -> IncidentResult:
    t0 = time.perf_counter()
    profile = get_profile(profile_key)
    x, y = area.to_proj.transform(lon, lat)
    xmin, ymin, xmax, ymax = area.bounds
    if not (xmin <= x <= xmax and ymin <= y <= ymax):
        raise ValueError("Son görülme noktası çalışma alanının dışında.")

    radius = profile.q95 * 1.15
    factor = max(1, math.ceil((2 * radius / area.res) / MAX_SIDE_CELLS))
    win = area.window(x, y, radius, factor)
    rc = win.cell_of(x, y)

    v_ref = TOBLER_FLAT_KMH * profile.speed_factor * 0.8
    limit_h = 3.0 * (profile.q95 / 1000.0) / v_ref
    if elapsed_h:
        limit_h = min(limit_h, float(elapsed_h))
    travel_h = travel_time_hours(win, rc, profile.speed_factor, limit_h)
    t1 = time.perf_counter()

    surface = probability_surface(win, (x, y), profile, travel_h, elapsed_h, alpha)
    t2 = time.perf_counter()

    segs = build_segments((x, y), profile.q95, win.bounds, win.crs, area.lines_path, area.water_path, profile.q50)
    t3 = time.perf_counter()

    # sektör olasılıkları
    shapes = [(s.geom, i + 1) for i, s in enumerate(segs)]
    labels = rio_features.rasterize(shapes, out_shape=win.shape, transform=win.transform, fill=0, dtype="int32")
    poa = np.bincount(labels.ravel(), weights=surface.prob.ravel(), minlength=len(segs) + 1)
    lc_table = landcover_table()
    tr = win.to_wgs84.transform

    results: list[SegmentResult] = []
    for i, s in enumerate(segs):
        mask = labels == i + 1
        area_km2 = s.geom.area / 1e6
        codes, counts = np.unique(win.landcover[mask], return_counts=True) if mask.any() else (np.array([10]), np.array([1]))
        dominant = int(codes[np.argmax(counts)])
        sw = float(np.average([lc_table.get(int(c), {"sweep_width_m": 20})["sweep_width_m"] for c in codes], weights=counts))
        c = s.geom.representative_point()
        results.append(
            SegmentResult(
                code=s.code,
                geom_wgs84=mapping(shp_transform(tr, s.geom.simplify(win.res * 0.5))),
                area_km2=area_km2,
                poa=float(poa[i + 1]),
                pden=float(poa[i + 1] / area_km2) if area_km2 > 0 else 0.0,
                rank=0,
                landcover=lc_table.get(dominant, {"name": "Bilinmiyor"})["name"],
                sweep_width_m=round(sw, 1),
                distance_km=math.hypot(c.x - x, c.y - y) / 1000.0,
                label=tr(c.x, c.y),
            )
        )
    for rank, s in enumerate(sorted(results, key=lambda r: -r.pden), start=1):
        s.rank = rank

    row = max(0.0, 1.0 - sum(s.poa for s in results))
    density = surface.prob / ((win.res / 1000.0) ** 2)
    t4 = time.perf_counter()

    return IncidentResult(
        ipp=(lon, lat),
        profile=profile.to_dict(),
        elapsed_h=elapsed_h,
        row=row,
        resolution_m=win.res,
        segments=results,
        rings=render.rings(win, (x, y), profile.quantiles_m),
        isochrones=render.isochrones(win, travel_h, [h for h in ISO_LEVELS if h < limit_h]),
        heat_png=render.heat_png(surface.prob),
        heat_corners=render.corners_lonlat(win),
        probability_tif=render.geotiff_bytes(win, density),
        regions=render.probability_regions(win, surface.prob),
        stats={
            "cells": int(win.dem.size),
            "band_coverage": [round(c, 3) for c in surface.band_coverage],
            "reachable_share": float(np.isfinite(travel_h).mean()),
            "timing_s": {
                "travel_time": round(t1 - t0, 2),
                "probability": round(t2 - t1, 2),
                "segments": round(t3 - t2, 2),
                "total": round(t4 - t0, 2),
            },
        },
    )
