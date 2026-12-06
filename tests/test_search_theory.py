import math

import pytest

from izsurer.engine.search_theory import ROW, bayes_update, combine_pod, coverage, pod_from_track


def test_pod_from_track_matches_koopman():
    # W=20 m, L=5 km, A=1 km² → C=0.1 → POD = 1 - e^-0.1
    assert pod_from_track(5000, 20, 1e6) == pytest.approx(1 - math.exp(-0.1))
    assert coverage(5000, 20, 1e6) == pytest.approx(0.1)


def test_combined_pod_of_two_searches():
    assert combine_pod([0.5, 0.5]) == pytest.approx(0.75)


def test_bayes_update_preserves_total_and_moves_mass():
    poa = {"A": 0.4, "B": 0.3, "C": 0.2, ROW: 0.1}
    out = bayes_update(poa, {"A": 0.8})
    assert sum(out.values()) == pytest.approx(1.0)
    assert out["A"] < poa["A"]
    assert all(out[k] > poa[k] for k in ("B", "C", ROW))
    # elle hesap: payda = 1 - 0.32 = 0.68
    assert out["A"] == pytest.approx(0.4 * 0.2 / 0.68)


def test_sequential_updates_are_order_independent():
    poa = {"A": 0.5, "B": 0.3, ROW: 0.2}
    ab = bayes_update(bayes_update(poa, {"A": 0.6}), {"B": 0.5})
    ba = bayes_update(bayes_update(poa, {"B": 0.5}), {"A": 0.6})
    for k in poa:
        assert ab[k] == pytest.approx(ba[k])


def test_bayes_rejects_invalid_pod():
    with pytest.raises(ValueError):
        bayes_update({"A": 1.0}, {"A": 1.5})
