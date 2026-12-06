"""Bir çalışma alanının tüm katmanlarını hazırlar.

Adımlar: hedef ızgara (UTM, 30 m) → DEM ve arazi örtüsünü ızgaraya
yeniden örnekleme → OSM çizgileri ve su alanları → uzaklık yüzeyleri →
arama motoru için ``grids.npz`` → QGIS için GeoTIFF ve GeoJSON → web
haritası için gölgelendirme ve eş yükselti eğrileri.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import rasterio
from affine import Affine
from PIL import Image
from pyproj import Transformer
from rasterio import features as rio_features
from rasterio.enums import Resampling
from scipy import ndimage
from shapely.geometry import LineString, Point, Polygon, mapping
from shapely.ops import linemerge, polygonize, unary_union

from izsurer.geo import shp_transform
from skimage import measure

from ..area import DATA_ROOT, AreaGrid
from ..engine.profiles import landcover_table
from ..engine.traveltime import speed_multiplier
from .fetch import dem_tiles, fetch_osm, warp_tiles_to_grid, worldcover_tiles
from .rasterops import hillshade, line_layers, slope_degrees, to_feature, water_polygons_from_mask

AREAS_CONFIG = Path(__file__).resolve().parents[2] / "areas.json"

ROAD_EXCLUDE = {"construction", "proposed", "abandoned", "razed", "platform", "corridor", "elevator", "bus_stop"}
PATH_TYPES = {"path", "footway", "bridleway", "steps", "cycleway", "via_ferrata"}

WORLDCOVER_COLORS = {
    10: (0, 100, 0), 20: (255, 187, 34), 30: (255, 255, 76), 40: (240, 150, 255), 50: (250, 0, 0),
    60: (180, 180, 180), 70: (240, 240, 240), 80: (0, 100, 200), 90: (0, 150, 160), 95: (0, 207, 117), 100: (250, 230, 160),
}


def load_config() -> dict:
    return json.loads(AREAS_CONFIG.read_text(encoding="utf-8"))


def target_grid(bbox, crs: str, res: float) -> tuple[Affine, tuple[int, int]]:
    tr = Transformer.from_crs("EPSG:4326", crs, always_xy=True)
    w, s, e, n = bbox
    xs, ys = [], []
    for lon in np.linspace(w, e, 9):
        for lat in np.linspace(s, n, 9):
            x, y = tr.transform(lon, lat)
            xs.append(x)
            ys.append(y)
    xmin, xmax = math.floor(min(xs) / res) * res, math.ceil(max(xs) / res) * res
    ymin, ymax = math.floor(min(ys) / res) * res, math.ceil(max(ys) / res) * res
    shape = (int(round((ymax - ymin) / res)), int(round((xmax - xmin) / res)))
    return Affine(res, 0, xmin, 0, -res, ymax), shape


MAJOR_ROADS = {"motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link"}
MINOR_ROADS = {"tertiary", "tertiary_link", "unclassified", "road"}
TRAILS = {"path", "bridleway", "via_ferrata"}


def road_class(tags: dict) -> str:
    """Haritada çizim önceliği ve sektör sınırı olup olmayacağı için sınıf."""
    hw = tags.get("highway")
    if hw:
        if hw in MAJOR_ROADS:
            return "major"
        if hw in MINOR_ROADS:
            return "minor"
        if hw == "track":
            return "track"
        if hw in TRAILS:
            return "trail"
        if hw in PATH_TYPES:
            return "urban_path"
        return "local"
    ww = tags.get("waterway")
    return "river" if ww in ("river", "canal") else "stream" if ww == "stream" else "ditch"


def classify_way(tags: dict) -> str | None:
    hw = tags.get("highway")
    if hw:
        if hw in ROAD_EXCLUDE:
            return None
        if hw == "track":
            return "track"
        if hw in PATH_TYPES:
            return "path"
        return "road"
    if tags.get("waterway"):
        return "stream"
    return None


def parse_osm(data: dict, crs: str):
    tr = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    lines: dict[str, list] = {"road": [], "track": [], "path": [], "stream": []}
    classes: dict[str, list] = {"road": [], "track": [], "path": [], "stream": []}
    water: list = []
    places: list[dict] = []

    def coords(geom):
        return [(p["lon"], p["lat"]) for p in geom if p]

    for el in data.get("elements", []):
        tags = el.get("tags", {})
        if el["type"] == "node":
            name = tags.get("name")
            if not name:
                continue
            kind = "peak" if tags.get("natural") == "peak" else tags.get("place", "place")
            places.append(to_feature(Point(el["lon"], el["lat"]), name=name, place=kind, ele=tags.get("ele")))
            continue
        if el["type"] == "way" and "geometry" in el:
            pts = coords(el["geometry"])
            if len(pts) < 2:
                continue
            if tags.get("natural") == "water" or tags.get("water"):
                if len(pts) >= 4 and pts[0] == pts[-1]:
                    water.append(shp_transform(tr, Polygon(pts)).buffer(0))
                continue
            kind = classify_way(tags)
            if kind:
                lines[kind].append(shp_transform(tr, LineString(pts)))
                classes[kind].append(road_class(tags))
        elif el["type"] == "relation" and tags.get("natural") == "water":
            outer, inner = [], []
            for m in el.get("members", []):
                if m.get("type") != "way" or "geometry" not in m:
                    continue
                pts = coords(m["geometry"])
                if len(pts) < 2:
                    continue
                (inner if m.get("role") == "inner" else outer).append(LineString(pts))
            try:
                outer_polys = list(polygonize(linemerge(outer))) if outer else []
                inner_polys = list(polygonize(linemerge(inner))) if inner else []
                if outer_polys:
                    poly = unary_union(outer_polys)
                    if inner_polys:
                        poly = poly.difference(unary_union(inner_polys))
                    water.append(shp_transform(tr, poly).buffer(0))
            except Exception:  # noqa: BLE001  bozuk çokgen ilişkisini atla
                pass
    return lines, water, places, classes


def prepare_area(name: str, log=print, force: bool = False) -> AreaGrid:
    cfg = load_config()["areas"][name]
    bbox = tuple(cfg["bbox"])
    crs = cfg.get("crs", "EPSG:32636")
    res = float(cfg.get("resolution_m", 30))
    root = DATA_ROOT / name
    raw = root / "raw"
    raw.mkdir(parents=True, exist_ok=True)

    transform, shape = target_grid(bbox, crs, res)
    log(f"[1/6] Hedef ızgara: {shape[1]} x {shape[0]} hücre, {res:.0f} m, {crs}")

    dem_cache = raw / "dem.tif"
    if dem_cache.exists() and not force:
        dem = _read_cached(dem_cache)
    else:
        log("[2/6] Copernicus DEM GLO-30 okunuyor")
        dem = warp_tiles_to_grid(dem_tiles(bbox), crs, transform, shape, Resampling.bilinear, "float32", raw / "tiles", log)
        _write_tif(dem_cache, dem, transform, crs, "float32")

    lc_cache = raw / "worldcover.tif"
    if lc_cache.exists() and not force:
        lc = _read_cached(lc_cache).astype(np.uint8)
    else:
        log("[3/6] ESA WorldCover 2021 okunuyor")
        lc = warp_tiles_to_grid(worldcover_tiles(bbox), crs, transform, shape, Resampling.mode, "uint8", raw / "tiles", log)
        _write_tif(lc_cache, lc, transform, crs, "uint8")

    log("[4/6] OpenStreetMap verisi")
    osm = fetch_osm(bbox, raw / "osm.json", log)
    lines, osm_water, places, classes = parse_osm(osm, crs)
    log("      " + ", ".join(f"{k}: {len(v)}" for k, v in lines.items()) + f", su alanı: {len(osm_water)}")

    log("[5/6] Su maskesi ve uzaklık yüzeyleri")
    water = lc == 80
    if osm_water:
        water |= rio_features.rasterize(((g, 1) for g in osm_water), out_shape=shape, transform=transform, fill=0, dtype="uint8").astype(bool)
    water = ndimage.binary_opening(water, iterations=1)
    dist, on_line = line_layers(lines, shape, transform, res)
    water_polys = water_polygons_from_mask(water, transform, 0.02e6, res * 0.8)

    to_wgs = Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform
    # paftanın dışına taşan çizgileri kırp
    from shapely.geometry import box as _box

    sheet = _box(transform.c, transform.f - shape[0] * res, transform.c + shape[1] * res, transform.f)
    for k in lines:
        kept, kept_cls = [], []
        for g, c in zip(lines[k], classes[k]):
            if not g.intersects(sheet):
                continue
            g2 = g if sheet.contains(g) else g.intersection(sheet)
            for part in getattr(g2, "geoms", [g2]):
                if part.geom_type == "LineString" and part.length > 0:
                    kept.append(part)
                    kept_cls.append(c)
        lines[k], classes[k] = kept, kept_cls
    feats = [
        to_feature(shp_transform(to_wgs, g), kind=k, cls=c)
        for k, gs in lines.items()
        for g, c in zip(gs, classes[k])
    ]
    _dump(root / "lines.geojson", feats)
    _dump(root / "water.geojson", [to_feature(shp_transform(to_wgs, g), kind="water") for g in water_polys])
    _dump(root / "places.geojson", places)

    grid = AreaGrid(
        name=name,
        crs=crs,
        transform=transform,
        dem=dem.astype(np.float32),
        landcover=lc,
        water=water,
        dist=dist,
        on_line=on_line,
        meta={
            "title": cfg.get("title", name),
            "synthetic": False,
            "bbox_wgs84": list(bbox),
            "sources": {
                "dem": "Copernicus DEM GLO-30 (ESA)",
                "landcover": "ESA WorldCover 10 m 2021 v200",
                "osm": "OpenStreetMap katkıcıları (ODbL)",
            },
            "scenarios": resolve_scenarios(cfg.get("scenarios", []), places, log),
        },
        root=root,
    )
    grid.save(root)
    log("[6/6] QGIS ve web katmanları üretiliyor")
    export_assets(grid, log)
    log(f"Hazır: {root}")
    return grid


def resolve_scenarios(scenarios: list[dict], places: list[dict], log=print) -> list[dict]:
    """Senaryo konumlarını OSM yerleşim noktalarından çözer (ada göre, 'near' noktasına en yakın)."""
    out = []
    for sc in scenarios:
        sc = dict(sc)
        if "lon" in sc and "lat" in sc:
            out.append(sc)
            continue
        name = sc.get("place", "").casefold()
        near = sc.get("near")
        hits = [p for p in places if p["properties"].get("name", "").casefold() == name]
        if not hits:
            log(f"      uyarı: '{sc.get('place')}' OSM'de bulunamadı, senaryo atlandı ({sc['id']})")
            continue
        if near:
            hits.sort(key=lambda p: (p["geometry"]["coordinates"][0] - near[0]) ** 2 + (p["geometry"]["coordinates"][1] - near[1]) ** 2)
        lon, lat = hits[0]["geometry"]["coordinates"]
        sc.update(lon=round(lon, 6), lat=round(lat, 6))
        sc.pop("near", None)
        out.append(sc)
        log(f"      senaryo konumu: {sc['title']} → {lat:.5f}, {lon:.5f}")
    return out


# --------------------------------------------------------------------------- dışa aktarım
def export_assets(grid: AreaGrid, log=print) -> None:
    root = grid.root
    assert root is not None
    qgis = root / "qgis"
    web = root / "web"
    qgis.mkdir(exist_ok=True)
    web.mkdir(exist_ok=True)

    slope = slope_degrees(grid.dem, grid.res)
    mult = speed_multiplier(grid)
    _write_tif(qgis / "yukselti_dem.tif", grid.dem, grid.transform, grid.crs, "float32")
    _write_tif(qgis / "egim_derece.tif", slope, grid.transform, grid.crs, "float32")
    _write_tif(qgis / "hiz_carpani.tif", mult, grid.transform, grid.crs, "float32")
    _write_tif(qgis / "arazi_ortusu.tif", grid.landcover, grid.transform, grid.crs, "uint8", colormap=WORLDCOVER_COLORS)
    for kind in ("road", "track", "path", "stream"):
        if kind in grid.dist:
            _write_tif(qgis / f"uzaklik_{kind}.tif", grid.dist[kind], grid.transform, grid.crs, "float32")
    _write_landcover_qml(qgis / "arazi_ortusu.qml")

    # web: gölgelendirme
    hs = hillshade(grid.dem, grid.res)
    shade = np.clip((0.72 - hs) / 0.72, 0, 1)  # gölge koyu, aydınlık şeffaf
    light = np.clip((hs - 0.78) / 0.22, 0, 1)
    rgba = np.zeros((*hs.shape, 4), dtype=np.uint8)
    rgba[..., :3] = np.where(light[..., None] > 0, 255, 20).astype(np.uint8)
    rgba[..., 3] = np.clip(shade * 150 + light * 60, 0, 255).astype(np.uint8)
    rgba[grid.water, 3] = 0
    Image.fromarray(rgba, "RGBA").save(web / "hillshade.png", optimize=True)

    from ..engine.render import corners_lonlat

    (web / "hillshade.json").write_text(json.dumps({"corners": corners_lonlat(grid)}), encoding="utf-8")

    # web: eş yükselti eğrileri
    dem_s = ndimage.gaussian_filter(np.where(grid.water, np.nan_to_num(grid.dem), grid.dem), 1.0)
    lo, hi = float(np.nanmin(dem_s)), float(np.nanmax(dem_s))
    rng = hi - lo
    step = 20 if rng < 600 else 25 if rng < 1200 else 50
    to_wgs = grid.to_wgs84.transform
    feats = []
    for lvl in np.arange(math.ceil(lo / step) * step, hi, step):
        for c in measure.find_contours(dem_s, lvl):
            if len(c) < 6:
                continue
            xs = grid.transform.c + (c[:, 1] + 0.5) * grid.res
            ys = grid.transform.f - (c[:, 0] + 0.5) * grid.res
            ln = LineString(np.column_stack([xs, ys])).simplify(grid.res * 0.8)
            if ln.length < grid.res * 6:
                continue
            g = shp_transform(to_wgs, ln)
            feats.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "LineString", "coordinates": [[round(x, 5), round(y, 5)] for x, y in g.coords]},
                    "properties": {"ele": int(lvl), "major": int(lvl) % (step * 5) == 0},
                }
            )
    _dump(web / "contours.geojson", feats)
    log(f"      {len(feats)} eş yükselti eğrisi, gölgelendirme {hs.shape[1]}x{hs.shape[0]}")


def _round(obj, nd: int = 5):
    if isinstance(obj, float):
        return round(obj, nd)
    if isinstance(obj, (list, tuple)):
        return [_round(x, nd) for x in obj]
    if isinstance(obj, dict):
        return {k: (_round(v, nd) if k == "coordinates" else v) for k, v in obj.items()}
    return obj


def _dump(path: Path, feats: list, compact: bool = True) -> None:
    for f in feats:
        f["geometry"] = _round(f["geometry"])
    fc = {"type": "FeatureCollection", "features": feats}
    path.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":") if compact else None), encoding="utf-8")


def _write_tif(path: Path, arr: np.ndarray, transform: Affine, crs: str, dtype: str, colormap: dict | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        path, "w", driver="GTiff", height=arr.shape[0], width=arr.shape[1], count=1, dtype=dtype,
        crs=crs, transform=transform, compress="deflate",
    ) as ds:
        ds.write(arr.astype(dtype), 1)
        if colormap:
            ds.write_colormap(1, {k: (*v, 255) for k, v in colormap.items()})


def _read_cached(path: Path) -> np.ndarray:
    with rasterio.open(path) as ds:
        return ds.read(1)


def _write_landcover_qml(path: Path) -> None:
    items = "\n".join(
        f'          <paletteEntry value="{code}" color="#{r:02x}{g:02x}{b:02x}" label="{landcover_table()[code]["name"]}" alpha="255"/>'
        for code, (r, g, b) in WORLDCOVER_COLORS.items()
        if code in landcover_table()
    )
    path.write_text(
        f"""<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis version="3.34">
  <pipe>
    <rasterrenderer type="paletted" band="1" opacity="1">
      <colorPalette>
{items}
      </colorPalette>
    </rasterrenderer>
  </pipe>
</qgis>
""",
        encoding="utf-8",
    )


def mapping_point(lon: float, lat: float) -> dict:
    return mapping(Point(lon, lat))
