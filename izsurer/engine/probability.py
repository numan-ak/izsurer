"""Olasılık yüzeyi: halka modeli, yürüme süresi modeli ve çizgisel unsur çekimi.

Model üç bileşenin birleşimidir:

1. Halka modeli (Koester, 2008): Kayıp kişilerin son görülme noktasından
   kuş uçuşu uzaklıklarının %25, %50, %75 ve %95 çeyrekleri dört halka
   oluşturur. Her halkaya istatistiksel kütlesi (0.25, 0.25, 0.25, 0.20)
   atanır, %95 halkasının dışı (%5) "dünyanın geri kalanı" (ROW) olarak kalır.

2. Yürüme süresi modeli: Aynı halkalar kuş uçuşu yerine Tobler yürüme
   süresinden türetilen eşdeğer uzaklıkla çizilir. Böylece dik yamaç ve
   sık orman arkasındaki hücreler gerçekte olduğundan "uzak" sayılır.

3. Çizgisel unsur çekimi: Bulunma yerleri yol, patika ve derelerin
   yakınında yoğunlaşır (Jacobs, 2016; Koester, 2023). Her halkanın kütlesi
   korunur, halka içinde kütle profile özgü çekim ağırlıklarına göre
   yeniden dağıtılır.

Sonuç iki modelin ağırlıklı ortalamasıdır (varsayılan 0.5 ve 0.5).
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy import ndimage

from ..area import LINE_KINDS, AreaGrid
from .profiles import Profile, config
from .traveltime import TOBLER_FLAT_KMH


@dataclass
class ProbabilitySurface:
    prob: np.ndarray  # hücre olasılığı, toplamı (1 - row)
    row: float  # arama alanı dışında kalan olasılık
    euclid_m: np.ndarray
    equiv_m: np.ndarray
    travel_h: np.ndarray
    band_coverage: tuple[float, ...]


def attraction_weights(grid: AreaGrid, profile: Profile) -> np.ndarray:
    lam = float(config()["attraction_decay_m"])
    w = np.ones(grid.shape, dtype=np.float64)
    for kind in LINE_KINDS:
        a = float(profile.attraction.get(kind, 1.0))
        if kind not in grid.dist or a == 1.0:
            continue
        w = np.maximum(w, 1.0 + (a - 1.0) * np.exp(-grid.dist[kind] / lam))
    return w


def _ring_mass(
    distance: np.ndarray,
    quantiles: tuple[float, ...],
    band_mass: tuple[float, ...],
    weights: np.ndarray,
    valid: np.ndarray,
    coverage: tuple[float, ...],
) -> np.ndarray:
    """Halka kütlelerini halka içindeki geçerli hücrelere ağırlıkla dağıtır."""
    band = np.searchsorted(np.asarray(quantiles), distance, side="right")
    prob = np.zeros(distance.shape, dtype=np.float64)
    masses = np.array(band_mass, dtype=np.float64) * np.asarray(coverage)
    filled = np.zeros(len(band_mass), dtype=bool)
    for b in range(len(band_mass)):
        cells = valid & (band == b)
        s = weights[cells].sum()
        if s > 0:
            prob[cells] = weights[cells] / s
            filled[b] = True
    if not filled.any():
        return prob
    # boş kalan halkaların (erişilemez veya su) kütlesi dolu halkalara paylaştırılır
    total = masses.sum()
    masses = np.where(filled, masses, 0.0)
    masses *= total / masses.sum()
    for b in range(len(band_mass)):
        if filled[b]:
            prob[band == b] *= masses[b]
    return prob


def band_coverage(grid: AreaGrid, ipp_xy: tuple[float, float], quantiles: tuple[float, ...]) -> tuple[float, ...]:
    """Her halkanın veri kapsamı içinde kalan alan oranı (alan kenarında < 1)."""
    xs, ys = grid.cell_centers()
    d = np.hypot(xs - ipp_xy[0], ys - ipp_xy[1])
    cell_area = grid.res**2
    edges = (0.0, *quantiles)
    out = []
    for r0, r1 in zip(edges[:-1], edges[1:]):
        expected = np.pi * (r1**2 - r0**2)
        covered = np.count_nonzero((d >= r0) & (d < r1)) * cell_area
        out.append(float(min(1.0, covered / expected)) if expected > 0 else 1.0)
    return tuple(out)


def probability_surface(
    grid: AreaGrid,
    ipp_xy: tuple[float, float],
    profile: Profile,
    travel_h: np.ndarray,
    elapsed_h: float | None = None,
    alpha: float = 0.5,
) -> ProbabilitySurface:
    cfg = config()
    band_mass = tuple(cfg["ring_band_mass"])
    q = profile.quantiles_m

    xs, ys = grid.cell_centers()
    euclid = np.hypot(xs - ipp_xy[0], ys - ipp_xy[1])
    v_ref_kmh = TOBLER_FLAT_KMH * profile.speed_factor * 0.8
    equiv = travel_h * v_ref_kmh * 1000.0  # eşdeğer yürüme uzaklığı, m

    reachable = np.isfinite(travel_h)
    if elapsed_h is not None and elapsed_h > 0:
        reachable &= travel_h <= elapsed_h
    valid = reachable & ~grid.water

    weights = attraction_weights(grid, profile)
    cov = band_coverage(grid, ipp_xy, q)

    p_euclid = _ring_mass(euclid, q, band_mass, weights, valid, cov)
    p_time = _ring_mass(equiv, q, band_mass, weights, valid, cov)
    prob = alpha * p_euclid + (1.0 - alpha) * p_time

    # Son görülme noktasının konum belirsizliği (~60 m): halka sınırlarındaki
    # basamakları yumuşatır, toplam kütleyi korur.
    sigma = max(1.0, 60.0 / grid.res)
    total = prob.sum()
    if total > 0:
        smooth = ndimage.gaussian_filter(prob, sigma, mode="constant")
        smooth[~valid] = 0.0
        if smooth.sum() > 0:
            prob = smooth * (total / smooth.sum())

    inside = float(prob.sum())
    return ProbabilitySurface(
        prob=prob,
        row=max(0.0, 1.0 - inside),
        euclid_m=euclid,
        equiv_m=equiv,
        travel_h=travel_h,
        band_coverage=cov,
    )
