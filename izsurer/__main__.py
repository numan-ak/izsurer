"""Komut satırı arayüzü.

    python -m izsurer prepare sakarya      gerçek veriyi indirir ve hazırlar
    python -m izsurer synthetic            sentetik test alanını üretir
    python -m izsurer plan sakarya --lon 30.27 --lat 40.68 --profile toplayici
    python -m izsurer export-demo          GitHub Pages demosu için durağan veri üretir
    python -m izsurer serve                API ve web arayüzünü başlatır
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(prog="izsurer", description="İzsürer arama planlama sistemi")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("prepare", help="Çalışma alanı verisini indir ve hazırla")
    p.add_argument("area", nargs="?", default="sakarya")
    p.add_argument("--force", action="store_true", help="Önbelleği yok say, ham veriyi yeniden oku")

    sub.add_parser("synthetic", help="Sentetik test alanını üret")

    p = sub.add_parser("plan", help="Komut satırından bir arama planı üret")
    p.add_argument("area")
    p.add_argument("--lon", type=float, required=True)
    p.add_argument("--lat", type=float, required=True)
    p.add_argument("--profile", default="toplayici")
    p.add_argument("--elapsed", type=float, default=None, help="Kaybolmadan bu yana geçen saat")
    p.add_argument("--out", type=Path, default=Path("plan_cikti"))

    p = sub.add_parser("export-demo", help="Durağan demo verisini web/public-demo/demo altına yaz")
    p.add_argument("--areas", nargs="*", default=None)

    p = sub.add_parser("serve", help="API ve web arayüzünü başlat")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--reload", action="store_true")

    a = ap.parse_args(argv)

    if a.cmd == "prepare":
        from .data.prepare import prepare_area

        prepare_area(a.area, force=a.force)
    elif a.cmd == "synthetic":
        from .area import DATA_ROOT
        from .data.prepare import export_assets
        from .data.synthetic import build_synthetic

        grid = build_synthetic(DATA_ROOT / "sentetik")
        export_assets(grid)
        print(f"Sentetik alan hazır: {DATA_ROOT / 'sentetik'}")
    elif a.cmd == "plan":
        from .area import DATA_ROOT, AreaGrid
        from .engine.incident import compute_incident

        grid = AreaGrid.load(DATA_ROOT / a.area)
        r = compute_incident(grid, a.lon, a.lat, a.profile, a.elapsed)
        a.out.mkdir(parents=True, exist_ok=True)
        (a.out / "sektorler.geojson").write_text(json.dumps(r.segments_geojson(), ensure_ascii=False), encoding="utf-8")
        (a.out / "halkalar.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": r.rings}), encoding="utf-8")
        (a.out / "es_zaman.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": r.isochrones}), encoding="utf-8")
        (a.out / "olasilik.tif").write_bytes(r.probability_tif)
        print(f"{len(r.segments)} sektör, alan dışı olasılık %{r.row * 100:.1f}, süre {r.stats['timing_s']['total']} sn")
        for s in sorted(r.segments, key=lambda s: s.rank)[:10]:
            print(f"  {s.rank:>2}. {s.code}  POA %{s.poa * 100:5.2f}  PDEN {s.pden:6.3f}/km²  {s.area_km2:5.2f} km²  {s.landcover}")
        print(f"Çıktılar: {a.out.resolve()}")
    elif a.cmd == "export-demo":
        from .demo import export_demo

        export_demo(a.areas)
    elif a.cmd == "serve":
        import uvicorn

        uvicorn.run("izsurer.api.main:app", host=a.host, port=a.port, reload=a.reload)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
