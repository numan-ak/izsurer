"""Açık veri kaynaklarından ham veriyi indirir.

Kaynaklar
---------
* Copernicus DEM GLO-30 (ESA, AWS Open Data): 30 m sayısal yüzey modeli.
* ESA WorldCover 2021 v200 (Sentinel-1 ve Sentinel-2'den üretilmiş): 10 m arazi örtüsü.
* OpenStreetMap (Overpass API): yol, stabilize yol, patika, dere, göl ve yerleşim.

Raster kaynaklar bulut uyumlu GeoTIFF (COG) olduğu için yalnızca çalışma
alanının penceresi okunur; tüm karo indirilmez. Ağ okuması başarısız olursa
karo bir kez indirilip yerel önbellekten okunur.
"""
from __future__ import annotations

import json
import math
import time
from pathlib import Path

import numpy as np
import rasterio
import requests
from affine import Affine
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT

USER_AGENT = "izsurer/1.0 (arama kurtarma planlama, akademik proje)"

DEM_URL = (
    "https://copernicus-dem-30m.s3.amazonaws.com/"
    "Copernicus_DSM_COG_10_{ns}{lat:02d}_00_{ew}{lon:03d}_00_DEM/"
    "Copernicus_DSM_COG_10_{ns}{lat:02d}_00_{ew}{lon:03d}_00_DEM.tif"
)
WORLDCOVER_URL = (
    "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
    "ESA_WorldCover_10m_2021_v200_{ns}{lat:02d}{ew}{lon:03d}_Map.tif"
)
OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]

GDAL_ENV = {
    "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
    "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif",
    "GDAL_HTTP_MAX_RETRY": "4",
    "GDAL_HTTP_RETRY_DELAY": "2",
    "VSI_CACHE": "TRUE",
}


def _hemi(lat: int, lon: int) -> dict:
    return {
        "ns": "N" if lat >= 0 else "S",
        "lat": abs(lat),
        "ew": "E" if lon >= 0 else "W",
        "lon": abs(lon),
    }


def dem_tiles(bbox: tuple[float, float, float, float]) -> list[str]:
    w, s, e, n = bbox
    out = []
    for lat in range(math.floor(s), math.ceil(n)):
        for lon in range(math.floor(w), math.ceil(e)):
            out.append(DEM_URL.format(**_hemi(lat, lon)))
    return out


def worldcover_tiles(bbox: tuple[float, float, float, float]) -> list[str]:
    w, s, e, n = bbox
    out = []
    for lat in range(math.floor(s / 3) * 3, math.ceil(n / 3) * 3, 3):
        for lon in range(math.floor(w / 3) * 3, math.ceil(e / 3) * 3, 3):
            out.append(WORLDCOVER_URL.format(**_hemi(lat, lon)))
    return out


def _download(url: str, dest: Path, log=print) -> Path:
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    log(f"  indiriliyor: {url}")
    with requests.get(url, stream=True, timeout=60, headers={"User-Agent": USER_AGENT}) as r:
        r.raise_for_status()
        total = int(r.headers.get("content-length", 0))
        done = 0
        with open(tmp, "wb") as f:
            for chunk in r.iter_content(chunk_size=1 << 20):
                f.write(chunk)
                done += len(chunk)
                if total:
                    log(f"\r  {done / total:6.1%}  {done / 1e6:7.1f} / {total / 1e6:.1f} MB", end="")
    if total:
        log("")
    tmp.replace(dest)
    return dest


def warp_tiles_to_grid(
    urls: list[str],
    dst_crs: str,
    dst_transform: Affine,
    shape: tuple[int, int],
    resampling: Resampling,
    dtype: str,
    cache_dir: Path,
    log=print,
) -> np.ndarray:
    """Karoları hedef ızgaraya yeniden örnekler ve birleştirir."""
    out = np.zeros(shape, dtype=dtype)
    filled = np.zeros(shape, dtype=bool)
    for url in urls:
        arr = None
        attempts = ("stream", "download") if url.startswith("http") else ("local",)
        for attempt in attempts:
            try:
                if attempt == "local":
                    path = url
                elif attempt == "stream":
                    path = f"/vsicurl/{url}"
                else:
                    path = str(_download(url, cache_dir / Path(url).name, log))
                with rasterio.Env(**GDAL_ENV):
                    with rasterio.open(path) as src:
                        with WarpedVRT(
                            src,
                            crs=dst_crs,
                            transform=dst_transform,
                            width=shape[1],
                            height=shape[0],
                            resampling=resampling,
                            src_nodata=src.nodata,
                            nodata=0,
                        ) as vrt:
                            arr = vrt.read(1, masked=True)
                break
            except requests.HTTPError as exc:
                if exc.response is not None and exc.response.status_code == 404:
                    log(f"  karo yok (deniz veya kapsam dışı): {Path(url).name}")
                    break
                log(f"  {attempt} başarısız: {exc}")
            except Exception as exc:  # noqa: BLE001
                log(f"  {attempt} başarısız ({type(exc).__name__}): {exc}")
        if arr is None:
            continue
        m = ~np.ma.getmaskarray(arr) & ~filled
        out[m] = arr.data[m]
        filled |= m
    if not filled.any():
        raise RuntimeError("Hiçbir karo okunamadı. İnternet bağlantısını kontrol edin.")
    return out


# --------------------------------------------------------------------------- OSM
def overpass_query(bbox: tuple[float, float, float, float]) -> str:
    w, s, e, n = bbox
    b = f"{s},{w},{n},{e}"
    return f"""
[out:json][timeout:240];
(
  way["highway"]({b});
  way["waterway"~"^(river|stream|canal|ditch|drain)$"]({b});
  way["natural"="water"]({b});
  relation["natural"="water"]({b});
  node["place"~"^(city|town|village|hamlet|suburb|neighbourhood|quarter|locality)$"]({b});
  node["natural"="peak"]({b});
);
out geom;
"""


def fetch_osm(bbox: tuple[float, float, float, float], cache: Path, log=print) -> dict:
    if cache.exists():
        return json.loads(cache.read_text(encoding="utf-8"))
    q = overpass_query(bbox)
    last_err = None
    for ep in OVERPASS_ENDPOINTS:
        for attempt in range(2):
            try:
                log(f"  OpenStreetMap sorgusu: {ep}")
                r = requests.post(ep, data={"data": q}, timeout=300, headers={"User-Agent": USER_AGENT})
                if r.status_code in (429, 504):
                    time.sleep(10 * (attempt + 1))
                    continue
                r.raise_for_status()
                data = r.json()
                cache.parent.mkdir(parents=True, exist_ok=True)
                cache.write_text(json.dumps(data), encoding="utf-8")
                log(f"  {len(data.get('elements', []))} OSM öğesi alındı")
                return data
            except Exception as exc:  # noqa: BLE001
                last_err = exc
                log(f"  başarısız: {exc}")
    raise RuntimeError(f"OpenStreetMap verisi alınamadı: {last_err}")
