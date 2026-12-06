"""Arama teorisi: tespit olasılığı (POD) ve Bayes güncellemesi.

Terimler
--------
POA  Probability of Area: kişinin o sektörde olma olasılığı.
POD  Probability of Detection: kişi oradaysa aramanın onu bulma olasılığı.
POS  Probability of Success: POA × POD, aramanın beklenen getirisi.
PDEN Olasılık yoğunluğu: POA / alan. Kaynaklar kısıtlıyken önce en yüksek
     yoğunluklu sektör aranır.

Koopman'ın üstel tespit fonksiyonuna göre, etkin tarama genişliği W olan bir
ekip A alanlı bir sektörde L uzunluğunda iz bıraktığında kapsama C = W·L/A ve

    POD = 1 - exp(-C)

olur. Sektör s, POD_s ile arandığında ve kişi bulunamadığında Bayes kuralı:

    POA_s' = POA_s (1 - POD_s) / (1 - Σ_j POA_j POD_j)
    POA_i' = POA_i              / (1 - Σ_j POA_j POD_j)   (aranmayanlar)

"Dünyanın geri kalanı" (ROW) da bir sektör gibi tutulur; aranan her sektör
temizlendikçe olasılık hem aranmamış sektörlere hem de ROW'a akar.
"""
from __future__ import annotations

import math
from collections.abc import Mapping

ROW = "ROW"

POD_PRESETS = {
    "hizli": 0.30,  # hızlı tarama, seslenme ve iz takibi
    "orta": 0.50,
    "sik": 0.70,  # sık hat taraması
    "cok_sik": 0.85,  # omuz omuza tarama
}


def coverage(track_length_m: float, sweep_width_m: float, area_m2: float) -> float:
    if area_m2 <= 0:
        return 0.0
    return max(0.0, sweep_width_m * track_length_m / area_m2)


def pod_from_track(track_length_m: float, sweep_width_m: float, area_m2: float) -> float:
    return 1.0 - math.exp(-coverage(track_length_m, sweep_width_m, area_m2))


def combine_pod(pods: list[float]) -> float:
    """Aynı sektörde art arda yapılan bağımsız aramaların birleşik POD değeri."""
    miss = 1.0
    for p in pods:
        miss *= 1.0 - p
    return 1.0 - miss


def bayes_update(poa: Mapping[str, float], searched: Mapping[str, float]) -> dict[str, float]:
    """Bulunamama gözlemi sonrası tüm sektörlerin POA değerlerini günceller."""
    for k, p in searched.items():
        if k not in poa:
            raise KeyError(f"Bilinmeyen sektör: {k}")
        if not 0.0 <= p <= 1.0:
            raise ValueError("POD 0 ile 1 arasında olmalı")
    found_mass = sum(poa[k] * p for k, p in searched.items())
    denom = 1.0 - found_mass
    if denom <= 1e-12:
        raise ValueError("Tüm olasılık tükendi: arama varsayımları gözden geçirilmeli.")
    out = {}
    for k, v in poa.items():
        p = searched.get(k, 0.0)
        out[k] = v * (1.0 - p) / denom
    return out


def pos(poa: float, pod: float) -> float:
    return poa * pod
