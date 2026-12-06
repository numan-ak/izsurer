"""Çalışma alanı ızgarası.

Bir çalışma alanı, aynı projeksiyonda (UTM) ve aynı çözünürlükte hizalanmış
raster katmanlarından oluşur. Veri hattı (``izsurer.data.prepare``) bu katmanları
üretir, arama motoru (``izsurer.engine``) yalnızca bu sınıfla çalışır.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from functools import cached_property
from pathlib import Path

import numpy as np
from affine import Affine
from pyproj import Transformer

LINE_KINDS = ("road", "track", "path", "stream")
WALKABLE_LINES = ("road", "track", "path")

DATA_ROOT = Path(__file__).resolve().parent.parent / "data" / "areas"


@dataclass
class AreaGrid:
    """Hizalanmış raster katmanları ve coğrafi referans bilgisi."""

    name: str
    crs: str
    transform: Affine
    dem: np.ndarray  # m, float32
    landcover: np.ndarray  # ESA WorldCover sınıf kodu, uint8
    water: np.ndarray  # bool
    dist: dict[str, np.ndarray]  # çizgisel unsura uzaklık, m, float32
    on_line: dict[str, np.ndarray]  # hücre bir yol, stabilize yol veya patika üzerinde mi
    meta: dict = field(default_factory=dict)
    root: Path | None = None

    # ------------------------------------------------------------------ özellikler
    @property
    def shape(self) -> tuple[int, int]:
        return self.dem.shape

    @property
    def res(self) -> float:
        return float(self.transform.a)

    @property
    def bounds(self) -> tuple[float, float, float, float]:
        """(xmin, ymin, xmax, ymax) projeksiyon biriminde."""
        rows, cols = self.shape
        x0, y0 = self.transform.c, self.transform.f
        return (x0, y0 - rows * self.res, x0 + cols * self.res, y0)

    @cached_property
    def to_proj(self) -> Transformer:
        return Transformer.from_crs("EPSG:4326", self.crs, always_xy=True)

    @cached_property
    def to_wgs84(self) -> Transformer:
        return Transformer.from_crs(self.crs, "EPSG:4326", always_xy=True)

    def cell_of(self, x: float, y: float) -> tuple[int, int]:
        col, row = ~self.transform * (x, y)
        return int(np.floor(row)), int(np.floor(col))

    def cell_centers(self) -> tuple[np.ndarray, np.ndarray]:
        rows, cols = self.shape
        xs = self.transform.c + (np.arange(cols) + 0.5) * self.res
        ys = self.transform.f - (np.arange(rows) + 0.5) * self.res
        return np.meshgrid(xs, ys)

    # ------------------------------------------------------------------ pencere
    def window(self, x: float, y: float, radius_m: float, factor: int = 1) -> "AreaGrid":
        """(x, y) çevresinde kare bir pencere keser, istenirse kaba çözünürlüğe indirir."""
        rows, cols = self.shape
        r, c = self.cell_of(x, y)
        n = int(np.ceil(radius_m / self.res))
        r0, r1 = max(0, r - n), min(rows, r + n + 1)
        c0, c1 = max(0, c - n), min(cols, c + n + 1)
        if factor > 1:
            # pencereyi faktörün katına hizala
            r1 = r0 + ((r1 - r0) // factor) * factor
            c1 = c0 + ((c1 - c0) // factor) * factor
        sl = (slice(r0, r1), slice(c0, c1))
        transform = self.transform * Affine.translation(c0, r0)

        dem = self.dem[sl]
        lc = self.landcover[sl]
        water = self.water[sl]
        dist = {k: v[sl] for k, v in self.dist.items()}
        on_line = {k: v[sl] for k, v in self.on_line.items()}

        if factor > 1:
            dem = _block(dem, factor, "mean")
            lc = lc[factor // 2 :: factor, factor // 2 :: factor]
            water = _block(water.astype(np.float32), factor, "mean") > 0.5
            dist = {k: _block(v, factor, "min") for k, v in dist.items()}
            on_line = {k: _block(v.astype(np.uint8), factor, "max").astype(bool) for k, v in on_line.items()}
            transform = transform * Affine.scale(factor)

        return AreaGrid(
            name=self.name,
            crs=self.crs,
            transform=transform,
            dem=dem,
            landcover=lc,
            water=water,
            dist=dist,
            on_line=on_line,
            meta=self.meta,
            root=self.root,
        )

    # ------------------------------------------------------------------ G/Ç
    def save(self, root: Path) -> None:
        root.mkdir(parents=True, exist_ok=True)
        arrays = {
            "dem": self.dem.astype(np.float32),
            "landcover": self.landcover.astype(np.uint8),
            "water": self.water.astype(bool),
        }
        for k, v in self.dist.items():
            arrays[f"dist_{k}"] = v.astype(np.float32)
        for k, v in self.on_line.items():
            arrays[f"on_{k}"] = v.astype(bool)
        np.savez_compressed(root / "grids.npz", **arrays)
        meta = dict(self.meta)
        meta.update(name=self.name, crs=self.crs, transform=list(self.transform)[:6], shape=list(self.shape))
        (root / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    @classmethod
    def load(cls, root: Path | str) -> "AreaGrid":
        root = Path(root)
        meta = json.loads((root / "meta.json").read_text(encoding="utf-8"))
        with np.load(root / "grids.npz") as z:
            dist = {k: z[f"dist_{k}"] for k in LINE_KINDS if f"dist_{k}" in z}
            on_line = {k: z[f"on_{k}"] for k in WALKABLE_LINES if f"on_{k}" in z}
            return cls(
                name=meta["name"],
                crs=meta["crs"],
                transform=Affine(*meta["transform"]),
                dem=z["dem"],
                landcover=z["landcover"],
                water=z["water"],
                dist=dist,
                on_line=on_line,
                meta=meta,
                root=root,
            )

    @property
    def lines_path(self) -> Path | None:
        if self.root is None:
            return None
        p = self.root / "lines.geojson"
        return p if p.exists() else None

    @property
    def water_path(self) -> Path | None:
        if self.root is None:
            return None
        p = self.root / "water.geojson"
        return p if p.exists() else None


def _block(a: np.ndarray, k: int, how: str) -> np.ndarray:
    rows, cols = a.shape[0] // k, a.shape[1] // k
    b = a[: rows * k, : cols * k].reshape(rows, k, cols, k)
    if how == "mean":
        return b.mean(axis=(1, 3)).astype(a.dtype)
    if how == "min":
        return b.min(axis=(1, 3))
    if how == "max":
        return b.max(axis=(1, 3))
    raise ValueError(how)


def list_areas(root: Path = DATA_ROOT) -> list[dict]:
    out = []
    if not root.exists():
        return out
    for d in sorted(root.iterdir()):
        m = d / "meta.json"
        if m.exists():
            meta = json.loads(m.read_text(encoding="utf-8"))
            out.append(
                {
                    "name": meta["name"],
                    "title": meta.get("title", meta["name"]),
                    "bbox": meta.get("bbox_wgs84"),
                    "synthetic": meta.get("synthetic", False),
                    "scenarios": meta.get("scenarios", []),
                }
            )
    return out
