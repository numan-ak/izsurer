"""İzsürer REST API.

Çalıştırma:  python -m izsurer serve
Belgeler:    http://localhost:8077/docs
"""
from __future__ import annotations

import asyncio
import json
import threading
from contextlib import asynccontextmanager
from datetime import date, datetime
from functools import lru_cache
from pathlib import Path
from typing import Literal
from uuid import UUID

import gpxpy
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .. import __version__
from ..area import DATA_ROOT, AreaGrid, list_areas
from ..db.repo import Repo
from ..engine.incident import compute_incident
from ..engine.profiles import all_profiles, landcover_table
from ..engine.search_theory import POD_PRESETS

WEB_DIST = Path(__file__).resolve().parents[2] / "web" / "dist"
AREA_FILES = {
    "hillshade.png": ("web/hillshade.png", "image/png"),
    "hillshade.json": ("web/hillshade.json", "application/json"),
    "contours.geojson": ("web/contours.geojson", "application/geo+json"),
    "lines.geojson": ("lines.geojson", "application/geo+json"),
    "water.geojson": ("water.geojson", "application/geo+json"),
    "places.geojson": ("places.geojson", "application/geo+json"),
}


# --------------------------------------------------------------------------- canlı yayın
class Broker:
    """Olay bazında Server-Sent Events yayını (koordinatör ve saha ekranları anında güncellenir)."""

    def __init__(self) -> None:
        self.loop: asyncio.AbstractEventLoop | None = None
        self.subs: dict[str, set[asyncio.Queue]] = {}
        self.lock = threading.Lock()

    def subscribe(self, key: str) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=50)
        with self.lock:
            self.subs.setdefault(key, set()).add(q)
        return q

    def unsubscribe(self, key: str, q: asyncio.Queue) -> None:
        with self.lock:
            self.subs.get(key, set()).discard(q)

    def publish(self, key: str, payload: dict) -> None:
        if self.loop is None:
            return
        with self.lock:
            targets = list(self.subs.get(key, ())) + list(self.subs.get("*", ()))
        for q in targets:
            self.loop.call_soon_threadsafe(_offer, q, payload)


def _offer(q: asyncio.Queue, payload: dict) -> None:
    if q.full():
        q.get_nowait()
    q.put_nowait(payload)


repo = Repo()
broker = Broker()


@asynccontextmanager
async def lifespan(app: FastAPI):
    broker.loop = asyncio.get_running_loop()
    repo.open()
    yield
    repo.close()


app = FastAPI(
    title="İzsürer API",
    version=__version__,
    description="Kayıp kişi aramaları için CBS tabanlı arama planlama sistemi",
    lifespan=lifespan,
)
# Arayüz API ile aynı adresten sunulur; başka kökenlerden yalnızca yerel geliştirme ve numanak.com.
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?|https://numanak\.com",
    allow_methods=["*"],
    allow_headers=["*"],
)


def _json_default(o):
    if isinstance(o, (datetime, date)):
        return o.isoformat()
    if isinstance(o, UUID):
        return str(o)
    raise TypeError(type(o))


def jsonify(data, status_code: int = 200) -> JSONResponse:
    return JSONResponse(json.loads(json.dumps(data, default=_json_default)), status_code=status_code)


@lru_cache(maxsize=4)
def load_area(name: str) -> AreaGrid:
    root = DATA_ROOT / name
    if not (root / "meta.json").exists():
        raise HTTPException(404, f"Çalışma alanı hazır değil: {name}")
    return AreaGrid.load(root)


# --------------------------------------------------------------------------- şemalar
class IncidentIn(BaseModel):
    area: str
    lon: float
    lat: float
    profile: str
    elapsed_h: float | None = Field(default=None, ge=0, le=720)
    title: str | None = None


class SearchItem(BaseModel):
    code: str
    pod: float = Field(ge=0, le=0.99)


class SearchIn(BaseModel):
    team: str = Field(min_length=1, max_length=60)
    items: list[SearchItem] = Field(min_length=1)
    note: str | None = None


class TrackIn(BaseModel):
    team: str = Field(min_length=1, max_length=60)
    geometry: dict
    apply: bool = True


class AssignIn(BaseModel):
    code: str
    team: str | None = None


class ClueIn(BaseModel):
    lon: float
    lat: float
    kind: str = Field(min_length=1, max_length=40)
    note: str | None = None


class IncidentPatch(BaseModel):
    status: Literal["aktif", "bulundu", "askida", "kapandi"] | None = None
    found_lon: float | None = None
    found_lat: float | None = None
    notes: str | None = None


# --------------------------------------------------------------------------- uç noktalar
@app.get("/api/health")
def health():
    return {"ok": True, "service": "izsurer", "version": __version__}


@app.get("/api/meta")
def meta():
    return {
        "version": __version__,
        "profiles": [p.to_dict() for p in all_profiles()],
        "areas": list_areas(),
        "pod_presets": POD_PRESETS,
        "landcover": landcover_table(),
    }


@app.get("/api/areas/{name}/{file}")
def area_file(name: str, file: str):
    if file not in AREA_FILES:
        raise HTTPException(404)
    rel, media = AREA_FILES[file]
    path = (DATA_ROOT / name / rel).resolve()
    if DATA_ROOT.resolve() not in path.parents or not path.exists():
        raise HTTPException(404)
    return FileResponse(path, media_type=media, headers={"Cache-Control": "public, max-age=3600"})


@app.get("/api/incidents")
def incidents():
    return jsonify(repo.list_incidents())


@app.post("/api/incidents", status_code=201)
def create_incident(body: IncidentIn):
    area = load_area(body.area)
    try:
        res = compute_incident(area, body.lon, body.lat, body.profile, body.elapsed_h)
    except (ValueError, KeyError) as exc:
        raise HTTPException(422, str(exc)) from exc
    title = body.title or f"{res.profile['short']} profili, {datetime.now():%d.%m.%Y %H:%M}"
    iid = repo.create_incident(body.area, title, res)
    broker.publish("*", {"type": "incident", "id": str(iid)})
    return jsonify(repo.get_incident(iid), status_code=201)


@app.get("/api/incidents/{iid}")
def get_incident(iid: UUID):
    inc = repo.get_incident(iid)
    if inc is None:
        raise HTTPException(404, "Olay bulunamadı")
    return jsonify(inc)


@app.patch("/api/incidents/{iid}")
def patch_incident(iid: UUID, body: IncidentPatch):
    found = (body.found_lon, body.found_lat) if body.found_lon is not None and body.found_lat is not None else None
    repo.update_incident(iid, body.status, found, body.notes)
    return _changed(iid)


@app.delete("/api/incidents/{iid}", status_code=204)
def delete_incident(iid: UUID):
    repo.delete_incident(iid)
    broker.publish("*", {"type": "incident", "id": str(iid), "deleted": True})
    return Response(status_code=204)


@app.get("/api/incidents/{iid}/heat.png")
def heat_png(iid: UUID):
    b = repo.get_blob(iid, "heat_png")
    if b is None:
        raise HTTPException(404)
    return Response(b, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@app.get("/api/incidents/{iid}/probability.tif")
def probability_tif(iid: UUID):
    b = repo.get_blob(iid, "probability_tif")
    if b is None:
        raise HTTPException(404)
    return Response(
        b,
        media_type="image/tiff",
        headers={"Content-Disposition": f'attachment; filename="olasilik_{iid}.tif"'},
    )


@app.post("/api/incidents/{iid}/searches")
def add_search(iid: UUID, body: SearchIn):
    try:
        repo.apply_searches(iid, [i.model_dump() for i in body.items], body.team, "tahmini", body.note)
    except KeyError as exc:
        raise HTTPException(404, str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(422, str(exc)) from exc
    return _changed(iid)


@app.delete("/api/incidents/{iid}/searches/{log_id}")
def undo_search(iid: UUID, log_id: int):
    try:
        repo.undo_search(iid, log_id)
    except KeyError as exc:
        raise HTTPException(404, str(exc)) from exc
    return _changed(iid)


@app.post("/api/incidents/{iid}/tracks")
def add_track(iid: UUID, body: TrackIn):
    return _apply_track(iid, body.team, body.geometry, body.apply)


@app.post("/api/incidents/{iid}/tracks/gpx")
async def add_gpx(iid: UUID, team: str = Form(...), file: UploadFile = File(...), apply: bool = Form(True)):
    try:
        gpx = gpxpy.parse((await file.read()).decode("utf-8", errors="replace"))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(422, f"GPX okunamadı: {exc}") from exc
    lines = []
    for trk in gpx.tracks:
        for seg in trk.segments:
            pts = [[p.longitude, p.latitude] for p in seg.points]
            if len(pts) >= 2:
                lines.append(pts)
    for rte in gpx.routes:
        pts = [[p.longitude, p.latitude] for p in rte.points]
        if len(pts) >= 2:
            lines.append(pts)
    if not lines:
        raise HTTPException(422, "GPX dosyasında iz bulunamadı")
    return await asyncio.to_thread(_apply_track, iid, team, {"type": "MultiLineString", "coordinates": lines}, apply)


def _apply_track(iid: UUID, team: str, geometry: dict, apply: bool):
    if geometry.get("type") not in ("LineString", "MultiLineString"):
        raise HTTPException(422, "İz LineString veya MultiLineString olmalı")
    pods = repo.pods_from_track(iid, geometry)
    length = repo.save_track(iid, team, geometry)
    effective = [p for p in pods if p["pod"] >= 0.01]
    if apply and effective:
        repo.apply_searches(
            iid,
            [{"code": p["code"], "pod": p["pod"]} for p in effective],
            team,
            "iz",
            f"GPS izi, {length / 1000:.2f} km",
            track_length={p["code"]: p["length_m"] for p in pods},
            coverage={p["code"]: p["coverage"] for p in pods},
        )
    out = _changed(iid, raw=True)
    out["track_result"] = {"length_m": length, "segments": pods}
    return jsonify(out)


@app.post("/api/incidents/{iid}/assign")
def assign(iid: UUID, body: AssignIn):
    try:
        repo.assign(iid, body.code, body.team)
    except KeyError as exc:
        raise HTTPException(404, str(exc)) from exc
    return _changed(iid)


@app.post("/api/incidents/{iid}/clues")
def add_clue(iid: UUID, body: ClueIn):
    repo.add_clue(iid, body.lon, body.lat, body.kind, body.note)
    return _changed(iid)


@app.get("/api/incidents/{iid}/stream")
async def stream(iid: str):
    key = iid

    async def gen():
        q = broker.subscribe(key)
        try:
            yield "event: hello\ndata: {}\n\n"
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=20)
                    yield f"data: {json.dumps(msg)}\n\n"
                except asyncio.TimeoutError:
                    yield ": canli\n\n"
        finally:
            broker.unsubscribe(key, q)

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def _changed(iid: UUID, raw: bool = False):
    inc = repo.get_incident(iid)
    if inc is None:
        raise HTTPException(404, "Olay bulunamadı")
    broker.publish(str(iid), {"type": "changed", "id": str(iid), "updated_at": inc["updated_at"].isoformat()})
    broker.publish("*", {"type": "incident", "id": str(iid)})
    return inc if raw else jsonify(inc)


# --------------------------------------------------------------------------- web arayüzü
if WEB_DIST.exists():
    app.mount("/assets", StaticFiles(directory=WEB_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        target = (WEB_DIST / full_path).resolve()
        if full_path and WEB_DIST.resolve() in target.parents and target.is_file():
            return FileResponse(target)
        return FileResponse(WEB_DIST / "index.html")
