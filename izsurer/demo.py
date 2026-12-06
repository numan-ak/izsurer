"""GitHub Pages için durağan demo verisi.

Demo, sunucu olmadan çalışır: senaryoların arama planı burada önceden
hesaplanır, tarayıcı ise Bayes güncellemesini kendisi yapar.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

from .api.main import AREA_FILES
from .area import DATA_ROOT, AreaGrid, list_areas
from .engine.incident import compute_incident
from .engine.profiles import all_profiles, landcover_table
from .engine.search_theory import POD_PRESETS

OUT = Path(__file__).resolve().parents[1] / "web" / "public-demo" / "demo"


def export_demo(areas: list[str] | None = None, log=print) -> None:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    all_areas = [a for a in list_areas() if areas is None or a["name"] in areas]
    if areas is None:
        real = [a for a in all_areas if not a["synthetic"]]
        all_areas = real or all_areas
    incidents = []
    for a in all_areas:
        name = a["name"]
        grid = AreaGrid.load(DATA_ROOT / name)
        dst = OUT / "areas" / name
        dst.mkdir(parents=True)
        for file, (rel, _) in AREA_FILES.items():
            src = DATA_ROOT / name / rel
            if src.exists():
                shutil.copy(src, dst / file)
        for sc in a["scenarios"]:
            log(f"  senaryo hesaplanıyor: {sc['title']}")
            r = compute_incident(grid, sc["lon"], sc["lat"], sc["profile"], sc.get("elapsed_h"))
            iid = sc["id"]
            (OUT / "incidents").mkdir(exist_ok=True)
            (OUT / "incidents" / f"{iid}.png").write_bytes(r.heat_png)
            seg = r.segments_geojson()
            for f in seg["features"]:
                p = f["properties"]
                p.update(poa_initial=p["poa"], pod_cum=0.0, status="bekliyor", assigned_team=None)
            inc = {
                "id": iid,
                "code": f"DEMO-{len(incidents) + 1:02d}",
                "title": sc["title"],
                "area": name,
                "profile": r.profile["key"],
                "profile_info": r.profile,
                "elapsed_h": r.elapsed_h,
                "status": "aktif",
                "row_initial": r.row,
                "row_poa": r.row,
                "resolution_m": r.resolution_m,
                "heat_corners": r.heat_corners,
                "rings": r.rings,
                "isochrones": r.isochrones,
                "regions": r.regions,
                "stats": r.stats,
                "notes": sc.get("note"),
                "lon": sc["lon"],
                "lat": sc["lat"],
                "segments": seg,
                "search_logs": [],
                "tracks": [],
                "clues": [],
                "events": [],
            }
            (OUT / "incidents" / f"{iid}.json").write_text(json.dumps(inc, ensure_ascii=False), encoding="utf-8")
            incidents.append({k: inc[k] for k in ("id", "code", "title", "area", "profile", "status", "lon", "lat", "row_poa")} | {
                "segments": len(seg["features"]), "searched": 0, "created_at": None, "updated_at": None,
            })
    meta = {
        "version": "demo",
        "demo": True,
        "profiles": [p.to_dict() for p in all_profiles()],
        "areas": all_areas,
        "pod_presets": POD_PRESETS,
        "landcover": landcover_table(),
        "incidents": incidents,
    }
    (OUT / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    log(f"Demo verisi hazır: {OUT} ({len(incidents)} senaryo)")
