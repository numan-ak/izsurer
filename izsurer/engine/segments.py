"""Arama alanını doğal sınırlarla arama sektörlerine böler.

Arama ekipleri sahada sınırı kolay izlenen sektörlerle çalışır: yol, patika,
dere ve göl kıyısı. Bu modül bu çizgileri arama dairesiyle birlikte
poligonlaştırır, çok büyük sektörleri ızgarayla böler, çok küçük parçaları
en uzun ortak sınırı paylaştığı komşusuyla birleştirir.
"""
from __future__ import annotations

import json
import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box, shape
from shapely.ops import polygonize, unary_union

from izsurer.geo import shp_transform as transform

BOUNDARY_KINDS = {"road", "track", "path", "stream"}
# Sahada izlenebilir sınırlar: ana ve ara yollar, stabilize yollar, patikalar, dereler.
# Yerleşim içi sokaklar ve hendekler binlerce küçük parça üretir, sınır olarak alınmaz.
NON_BOUNDARY_CLASSES = {"local", "urban_path", "ditch"}


@dataclass
class Segment:
    code: str
    geom: Polygon  # projeksiyonlu (UTM)


@lru_cache(maxsize=8)
def _load_lines(path: str, crs: str) -> tuple[list[LineString], list[str]]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    tr = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    geoms, kinds = [], []
    for f in data["features"]:
        kind = f["properties"].get("kind")
        if kind not in BOUNDARY_KINDS or f["properties"].get("cls") in NON_BOUNDARY_CLASSES:
            continue
        g = transform(tr, shape(f["geometry"]))
        if g.is_empty:
            continue
        geoms.append(g)
        kinds.append(kind)
    return geoms, kinds


@lru_cache(maxsize=8)
def _load_water(path: str, crs: str):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    tr = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    polys = [transform(tr, shape(f["geometry"])).buffer(0) for f in data["features"]]
    return unary_union(polys) if polys else None


def target_area_m2(distance_m: float, q50_m: float) -> float:
    """Sektör hedef büyüklüğü son görülme noktasından uzaklaştıkça büyür.

    Olasılığın yoğun olduğu merkezde küçük, ekiplerin hızlı bitirebileceği
    sektörler; dış halkalarda daha geniş sektörler oluşur.
    """
    a0 = float(np.clip(math.pi * q50_m**2 / 20.0, 0.06e6, 1.0e6))
    return float(np.clip(a0 * (1.0 + distance_m / q50_m) ** 1.5, a0, 6.0e6))


def build_segments(
    ipp_xy: tuple[float, float],
    radius_m: float,
    bounds: tuple[float, float, float, float],
    crs: str,
    lines_path: Path | None,
    water_path: Path | None = None,
    q50_m: float = 1000.0,
) -> list[Segment]:
    area_poly = Point(ipp_xy).buffer(radius_m, quad_segs=48).intersection(box(*bounds))
    water = _load_water(str(water_path), crs) if water_path else None
    if water is not None and not water.is_empty:
        area_poly = area_poly.difference(water)
    area_poly = area_poly.buffer(0)

    def target(g) -> float:
        c = g.representative_point()
        return target_area_m2(math.hypot(c.x - ipp_xy[0], c.y - ipp_xy[1]), q50_m)

    edges = [area_poly.boundary]
    if lines_path is not None:
        geoms, _ = _load_lines(str(lines_path), crs)
        tree = STRtree(geoms)
        for i in tree.query(area_poly):
            clipped = geoms[int(i)].intersection(area_poly)
            if not clipped.is_empty:
                edges.append(clipped)
    noded = unary_union([g for g in edges if g.geom_type in ("LineString", "MultiLineString", "LinearRing")] +
                        [_as_lines(g) for g in edges if g.geom_type in ("Polygon", "MultiPolygon", "GeometryCollection")])
    faces = [f for f in polygonize(noded) if area_poly.contains(f.representative_point())]
    if not faces:
        faces = _polygons(area_poly)

    pieces: list[Polygon] = []
    for f in faces:
        pieces.extend(_quad_split(f, target))
    pieces = _merge_small(pieces, lambda g: 0.3 * target(g))

    # merkezden dışa doğru numaralandır
    def key(p: Polygon) -> tuple[float, float]:
        c = p.representative_point()
        dx, dy = c.x - ipp_xy[0], c.y - ipp_xy[1]
        return (round(math.hypot(dx, dy) / 500.0), math.atan2(dx, dy) % (2 * math.pi))

    pieces.sort(key=key)
    width = max(2, len(str(len(pieces))))
    return [Segment(code=f"S{str(i + 1).zfill(width)}", geom=p) for i, p in enumerate(pieces)]


def _quad_split(poly: Polygon, target, depth: int = 0) -> list[Polygon]:
    """Sektörü hedef büyüklüğün altına inene kadar dörde böler."""
    if poly.area <= 1.6 * target(poly) or depth > 8:
        return [poly]
    xmin, ymin, xmax, ymax = poly.bounds
    w, h = xmax - xmin, ymax - ymin
    if w > 1.6 * h:
        cells = [box(xmin, ymin, xmin + w / 2, ymax), box(xmin + w / 2, ymin, xmax, ymax)]
    elif h > 1.6 * w:
        cells = [box(xmin, ymin, xmax, ymin + h / 2), box(xmin, ymin + h / 2, xmax, ymax)]
    else:
        xm, ym = xmin + w / 2, ymin + h / 2
        cells = [box(xmin, ymin, xm, ym), box(xm, ymin, xmax, ym), box(xmin, ym, xm, ymax), box(xm, ym, xmax, ymax)]
    out: list[Polygon] = []
    for cell in cells:
        for part in _polygons(poly.intersection(cell)):
            out.extend(_quad_split(part, target, depth + 1))
    return out


def _as_lines(g):
    if g.geom_type == "Polygon":
        return g.boundary
    if g.geom_type == "MultiPolygon":
        return MultiLineString([ln for p in g.geoms for ln in _iter_lines(p.boundary)])
    return unary_union([_as_lines(x) for x in getattr(g, "geoms", [])])


def _iter_lines(b):
    if b.geom_type == "LineString":
        return [b]
    return list(b.geoms)


def _polygons(g) -> list[Polygon]:
    if g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    if hasattr(g, "geoms"):
        return [p for x in g.geoms for p in _polygons(x)]
    return []


def _merge_small(polys: list[Polygon], min_area) -> list[Polygon]:
    """Küçük parçaları en uzun ortak sınırı paylaştıkları komşuyla birleştirir (birleşim kümesi ile tek geçiş)."""
    polys = [p for p in polys if p.area > 1.0]
    if not polys:
        return []
    parent = list(range(len(polys)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    geom = dict(enumerate(polys))
    tree = STRtree(polys)
    for i in sorted(range(len(polys)), key=lambda k: polys[k].area):
        if find(i) != i:
            continue
        g = geom[i]
        if g.area >= min_area(g):
            continue
        best, best_len = None, 0.0
        for j in {find(int(j)) for j in tree.query(g)} - {i}:
            shared = g.boundary.intersection(geom[j].boundary).length
            if shared > best_len:
                best, best_len = j, shared
        if best is None:
            continue
        parts = _polygons(unary_union([geom[best], g]).buffer(0))
        if len(parts) != 1:
            continue
        geom[best] = parts[0]
        del geom[i]
        parent[i] = best
    return list(geom.values())
