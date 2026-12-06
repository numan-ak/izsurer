"""Anizotropik yürüme süresi yüzeyi.

Yürüme hızı Tobler (1993) yürüyüş fonksiyonuyla eğime bağlı hesaplanır:

    v = 6 · exp(-3.5 · |s + 0.05|)   km/sa,   s = dh / dx

Eğim yöne bağlı olduğu için (yokuş yukarı ve aşağı farklı hız) ızgara,
8 komşulu ve yönlü bir graf olarak kurulur ve tek kaynaklı Dijkstra
(scipy.sparse.csgraph) ile son görülme noktasından her hücreye en kısa
yürüme süresi bulunur.
"""
from __future__ import annotations

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra

from ..area import WALKABLE_LINES, AreaGrid
from .profiles import config, landcover_table

TOBLER_FLAT_KMH = 6.0 * np.exp(-3.5 * 0.05)  # ≈ 5.04 km/sa

_NEIGHBOURS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def tobler_kmh(slope: np.ndarray) -> np.ndarray:
    return 6.0 * np.exp(-3.5 * np.abs(slope + 0.05))


def speed_multiplier(grid: AreaGrid) -> np.ndarray:
    """Arazi örtüsüne ve çizgisel unsurlara göre hız çarpanı (0 = geçilemez)."""
    lc_table = landcover_table()
    lut = np.zeros(256, dtype=np.float32)
    for code, row in lc_table.items():
        lut[code] = row["speed"]
    lut[0] = 0.6  # sınıfsız hücreler için temkinli varsayım
    mult = lut[grid.landcover]
    linear = config()["linear_speed"]
    for kind in WALKABLE_LINES:
        if kind in grid.on_line:
            mult = np.where(grid.on_line[kind], np.maximum(mult, linear[kind]), mult)
    mult = np.where(grid.water, 0.0, mult)
    return mult.astype(np.float32)


def travel_time_hours(
    grid: AreaGrid,
    source_rc: tuple[int, int],
    profile_speed: float = 1.0,
    limit_hours: float | None = None,
) -> np.ndarray:
    """Kaynak hücreden her hücreye yürüme süresi (saat). Ulaşılamayan hücreler inf."""
    rows, cols = grid.shape
    n = rows * cols
    mult = speed_multiplier(grid) * profile_speed
    dem = grid.dem.astype(np.float64)
    res = grid.res
    idx = np.arange(n, dtype=np.int64).reshape(rows, cols)

    src_list, dst_list, w_list = [], [], []
    for dr, dc in _NEIGHBOURS:
        r0, r1 = max(0, -dr), rows - max(0, dr)
        c0, c1 = max(0, -dc), cols - max(0, dc)
        a = (slice(r0, r1), slice(c0, c1))
        b = (slice(r0 + dr, r1 + dr), slice(c0 + dc, c1 + dc))
        dist_m = res * (np.sqrt(2.0) if dr and dc else 1.0)
        slope = (dem[b] - dem[a]) / dist_m
        m = 0.5 * (mult[a] + mult[b])
        ok = (mult[a] > 0) & (mult[b] > 0)
        v = tobler_kmh(slope) * m  # km/sa
        t = np.full(slope.shape, np.inf)
        t[ok] = (dist_m / 1000.0) / v[ok]
        sel = np.isfinite(t)
        src_list.append(idx[a][sel])
        dst_list.append(idx[b][sel])
        w_list.append(t[sel])

    src = np.concatenate(src_list)
    dst = np.concatenate(dst_list)
    w = np.concatenate(w_list)
    # csgraph sıfır ağırlıklı kenarı yok sayar; çok küçük bir alt sınır koy
    w = np.maximum(w, 1e-9)
    graph = csr_matrix((w, (src, dst)), shape=(n, n))

    r, c = source_rc
    if not (0 <= r < rows and 0 <= c < cols):
        raise ValueError("Son görülme noktası çalışma alanının dışında.")
    if mult[r, c] <= 0:
        # nokta su üzerindeyse en yakın karasal hücreye kaydır
        r, c = _nearest_land(mult, r, c)
    kwargs = {"limit": limit_hours} if limit_hours else {}
    t = dijkstra(graph, directed=True, indices=int(idx[r, c]), **kwargs)
    return t.reshape(rows, cols)


def _nearest_land(mult: np.ndarray, r: int, c: int) -> tuple[int, int]:
    land = np.argwhere(mult > 0)
    if land.size == 0:
        raise ValueError("Pencerede yürünebilir hücre yok.")
    d = (land[:, 0] - r) ** 2 + (land[:, 1] - c) ** 2
    rr, cc = land[int(np.argmin(d))]
    return int(rr), int(cc)
