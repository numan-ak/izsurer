"""PostGIS ile uçtan uca API testi. IZSURER_TEST_DB tanımlı değilse atlanır."""
import importlib

import pytest

from izsurer.engine.search_theory import ROW, bayes_update

from tests.conftest import db_dsn

pytestmark = pytest.mark.skipif(db_dsn() is None, reason="IZSURER_TEST_DB tanımlı değil")


@pytest.fixture(scope="module")
def client(synthetic_area, monkeypatch_module):
    import izsurer.area as area_mod

    monkeypatch_module.setenv("IZSURER_DB", db_dsn())
    monkeypatch_module.setattr(area_mod, "DATA_ROOT", synthetic_area.root.parent)
    import izsurer.api.main as main

    importlib.reload(main)
    monkeypatch_module.setattr(main, "DATA_ROOT", synthetic_area.root.parent)
    from fastapi.testclient import TestClient

    with TestClient(main.app) as c:
        yield c


@pytest.fixture(scope="module")
def monkeypatch_module():
    mp = pytest.MonkeyPatch()
    yield mp
    mp.undo()


def _poa(inc):
    d = {f["properties"]["code"]: f["properties"]["poa"] for f in inc["segments"]["features"]}
    d[ROW] = inc["row_poa"]
    return d


def test_full_search_flow(client, scenario):
    r = client.post("/api/incidents", json={"area": "sentetik", "lon": scenario["lon"], "lat": scenario["lat"], "profile": "toplayici", "elapsed_h": 6})
    assert r.status_code == 201
    inc = r.json()
    iid = inc["id"]
    before = _poa(inc)
    top = sorted(inc["segments"]["features"], key=lambda f: f["properties"]["rank"])[:2]
    items = [{"code": top[0]["properties"]["code"], "pod": 0.7}, {"code": top[1]["properties"]["code"], "pod": 0.4}]

    r = client.post(f"/api/incidents/{iid}/searches", json={"team": "Ekip 1", "items": items})
    assert r.status_code == 200
    after = _poa(r.json())
    expected = bayes_update(before, {i["code"]: i["pod"] for i in items})
    for k, v in expected.items():
        assert after[k] == pytest.approx(v, abs=1e-12)

    # geri alma başlangıç durumuna döndürür
    for log in r.json()["search_logs"]:
        r = client.delete(f"/api/incidents/{iid}/searches/{log['id']}")
    restored = _poa(r.json())
    for k, v in before.items():
        assert restored[k] == pytest.approx(v, abs=1e-12)

    # GPS izi POD üretir
    g = top[0]["geometry"]
    ring = g["coordinates"][0] if g["type"] == "Polygon" else g["coordinates"][0][0]
    line = {"type": "LineString", "coordinates": ring}
    r = client.post(f"/api/incidents/{iid}/tracks", json={"team": "Dron", "geometry": line})
    assert r.status_code == 200
    assert r.json()["track_result"]["length_m"] > 0

    client.delete(f"/api/incidents/{iid}")
