import numpy as np
import pytest

from izsurer.engine.incident import compute_incident
from izsurer.engine.profiles import all_profiles, get_profile
from izsurer.engine.traveltime import tobler_kmh, travel_time_hours


def test_profiles_have_ordered_quantiles():
    for p in all_profiles():
        assert 0 < p.q25 < p.q50 < p.q75 < p.q95


def test_tobler_is_fastest_on_slight_downhill():
    slopes = np.linspace(-0.5, 0.5, 101)
    v = tobler_kmh(slopes)
    assert slopes[np.argmax(v)] == pytest.approx(-0.05, abs=0.01)
    assert v.max() == pytest.approx(6.0, rel=1e-3)


def test_travel_time_grows_from_source(synthetic_area, scenario):
    x, y = synthetic_area.to_proj.transform(scenario["lon"], scenario["lat"])
    win = synthetic_area.window(x, y, 3000)
    rc = win.cell_of(x, y)
    t = travel_time_hours(win, rc)
    assert t[rc] == 0
    finite = t[np.isfinite(t)]
    assert finite.size > 0.5 * t.size
    assert np.all(finite >= 0)


@pytest.mark.parametrize("profile", ["demans", "toplayici", "cocuk"])
def test_incident_probability_is_consistent(synthetic_area, scenario, profile):
    r = compute_incident(synthetic_area, scenario["lon"], scenario["lat"], profile, elapsed_h=6)
    total = sum(s.poa for s in r.segments) + r.row
    assert total == pytest.approx(1.0, abs=1e-6)
    assert 0 <= r.row < 1
    assert len(r.segments) >= 10
    ranks = sorted(s.rank for s in r.segments)
    assert ranks == list(range(1, len(r.segments) + 1))
    # öncelik sırası yoğunluğa göre
    by_rank = sorted(r.segments, key=lambda s: s.rank)
    assert all(a.pden >= b.pden for a, b in zip(by_rank, by_rank[1:]))
    assert r.heat_png[:8] == b"\x89PNG\r\n\x1a\n"
    assert r.probability_tif[:2] in (b"II", b"MM")


def test_segments_near_ipp_are_smaller(synthetic_area, scenario):
    r = compute_incident(synthetic_area, scenario["lon"], scenario["lat"], "demans")
    near = [s.area_km2 for s in r.segments if s.distance_km < 1.0]
    far = [s.area_km2 for s in r.segments if s.distance_km > 4.0]
    assert near and far
    assert np.median(near) < np.median(far)


def test_elapsed_time_limits_reach(synthetic_area, scenario):
    short = compute_incident(synthetic_area, scenario["lon"], scenario["lat"], "yuruyuscu", elapsed_h=0.5)
    long = compute_incident(synthetic_area, scenario["lon"], scenario["lat"], "yuruyuscu", elapsed_h=None)
    far_short = sum(s.poa for s in short.segments if s.distance_km > 3)
    far_long = sum(s.poa for s in long.segments if s.distance_km > 3)
    assert far_short < far_long


def test_point_outside_area_is_rejected(synthetic_area):
    with pytest.raises(ValueError):
        compute_incident(synthetic_area, 10.0, 10.0, "demans")


def test_unknown_profile():
    with pytest.raises(KeyError):
        get_profile("yok")


def test_probability_regions_are_nested(synthetic_area, scenario):
    r = compute_incident(synthetic_area, scenario["lon"], scenario["lat"], "cocuk", elapsed_h=3)
    reg = r.regions
    levels = sorted({f["properties"]["p"] for f in reg["lines"]["features"]})
    assert levels and levels[0] == 0.25
    assert all(p < reg["inside"] for p in levels)
    assert {lab["p"] for lab in reg["labels"]} == set(levels)
    assert reg["bands"]["features"]
