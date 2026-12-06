"""Kayıp kişi profilleri ve arazi parametreleri (profiles.json)."""
from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

PROFILES_PATH = Path(__file__).with_name("profiles.json")


@dataclass(frozen=True)
class Profile:
    key: str
    label: str
    short: str
    q25: float  # m
    q50: float
    q75: float
    q95: float
    source: str
    speed_factor: float
    attraction: dict
    behaviour: tuple[str, ...]
    is_proxy: bool = False

    @property
    def quantiles_m(self) -> tuple[float, float, float, float]:
        return (self.q25, self.q50, self.q75, self.q95)

    def to_dict(self) -> dict:
        return {
            "key": self.key,
            "label": self.label,
            "short": self.short,
            "distance_km": {"q25": self.q25 / 1000, "q50": self.q50 / 1000, "q75": self.q75 / 1000, "q95": self.q95 / 1000},
            "source": self.source,
            "is_proxy": self.is_proxy,
            "speed_factor": self.speed_factor,
            "attraction": self.attraction,
            "behaviour": list(self.behaviour),
        }


@lru_cache(maxsize=1)
def config() -> dict:
    return json.loads(PROFILES_PATH.read_text(encoding="utf-8"))


def get_profile(key: str) -> Profile:
    cfg = config()["profiles"]
    if key not in cfg:
        raise KeyError(f"Bilinmeyen profil: {key}. Geçerli profiller: {', '.join(cfg)}")
    p = cfg[key]
    d = p["distance_km"]
    return Profile(
        key=key,
        label=p["label"],
        short=p["short"],
        q25=d["q25"] * 1000,
        q50=d["q50"] * 1000,
        q75=d["q75"] * 1000,
        q95=d["q95"] * 1000,
        source=p["distance_source"],
        speed_factor=p["speed_factor"],
        attraction=p["attraction"],
        behaviour=tuple(p.get("behaviour", [])),
        is_proxy=p.get("distance_is_proxy", False),
    )


def all_profiles() -> list[Profile]:
    return [get_profile(k) for k in config()["profiles"]]


def landcover_table() -> dict[int, dict]:
    return {int(k): v for k, v in config()["landcover"].items()}
