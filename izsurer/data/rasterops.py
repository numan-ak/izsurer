"""Veri hazırlamada ortak raster işlemleri."""
from __future__ import annotations

import numpy as np
from affine import Affine
from rasterio import features as rio_features
from scipy import ndimage
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

from ..area import LINE_KINDS, WALKABLE_LINES


def rasterize_lines(geoms: list, out_shape: tuple[int, int], transform: Affine) -> np.ndarray:
    if not geoms:
        return np.zeros(out_shape, dtype=bool)
    r = rio_features.rasterize(
        ((g, 1) for g in geoms), out_shape=out_shape, transform=transform, fill=0, all_touched=True, dtype="uint8"
    )
    return r.astype(bool)


def distance_to(mask: np.ndarray, res: float) -> np.ndarray:
    if not mask.any():
        return np.full(mask.shape, 1e5, dtype=np.float32)
    return (ndimage.distance_transform_edt(~mask) * res).astype(np.float32)


def line_layers(lines_by_kind: dict[str, list], out_shape, transform, res) -> tuple[dict, dict]:
    """Çizgisel unsurlar için uzaklık yüzeyleri ve 'üzerinde mi' maskeleri."""
    dist, on_line = {}, {}
    for kind in LINE_KINDS:
        m = rasterize_lines(lines_by_kind.get(kind, []), out_shape, transform)
        dist[kind] = distance_to(m, res)
        if kind in WALKABLE_LINES:
            on_line[kind] = m
    return dist, on_line


def water_polygons_from_mask(water: np.ndarray, transform: Affine, min_area_m2: float, simplify_m: float) -> list:
    polys = []
    for geom, val in rio_features.shapes(water.astype(np.uint8), mask=water, transform=transform):
        if val != 1:
            continue
        g = shape(geom)
        if g.area >= min_area_m2:
            polys.append(g.simplify(simplify_m).buffer(0))
    return polys


def hillshade(dem: np.ndarray, res: float, azimuth: float = 315.0, altitude: float = 45.0, z: float = 1.5) -> np.ndarray:
    dy, dx = np.gradient(dem.astype(np.float64) * z, res)
    slope = np.pi / 2.0 - np.arctan(np.hypot(dx, dy))
    aspect = np.arctan2(-dx, dy)
    az = np.radians(360.0 - azimuth + 90.0)
    alt = np.radians(altitude)
    hs = np.sin(alt) * np.sin(slope) + np.cos(alt) * np.cos(slope) * np.cos(az - aspect)
    return np.clip(hs, 0, 1)


def slope_degrees(dem: np.ndarray, res: float) -> np.ndarray:
    dy, dx = np.gradient(dem.astype(np.float64), res)
    return np.degrees(np.arctan(np.hypot(dx, dy))).astype(np.float32)


def to_feature(geom, **props) -> dict:
    return {"type": "Feature", "geometry": mapping(geom), "properties": props}


def merge(geoms: list):
    return unary_union(geoms) if geoms else None
