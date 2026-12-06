"""PostGIS veri erişim katmanı."""
from __future__ import annotations

import json
import os
from datetime import datetime
from pathlib import Path
from typing import Any
from uuid import UUID

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from ..engine.incident import IncidentResult

SCHEMA_SQL = Path(__file__).with_name("schema.sql")
DEFAULT_DSN = "postgresql://izsurer:izsurer@localhost:5477/izsurer"


class Repo:
    def __init__(self, dsn: str | None = None):
        self.dsn = dsn or os.environ.get("IZSURER_DB", DEFAULT_DSN)
        self.pool = ConnectionPool(self.dsn, min_size=1, max_size=8, kwargs={"row_factory": dict_row}, open=False)

    def open(self) -> None:
        self.pool.open(wait=True, timeout=30)
        with self.pool.connection() as conn:
            conn.execute(SCHEMA_SQL.read_text(encoding="utf-8"))

    def close(self) -> None:
        self.pool.close()

    # ------------------------------------------------------------------ olaylar
    def next_code(self, conn) -> str:
        year = datetime.now().year
        row = conn.execute(
            "SELECT count(*) AS n FROM izsurer.incident WHERE code LIKE %s", (f"IZ-{year}-%",)
        ).fetchone()
        return f"IZ-{year}-{row['n'] + 1:03d}"

    def create_incident(self, area: str, title: str, res: IncidentResult) -> UUID:
        with self.pool.connection() as conn, conn.transaction():
            code = self.next_code(conn)
            lon, lat = res.ipp
            inc = conn.execute(
                """
                INSERT INTO izsurer.incident
                    (code, title, area, profile, profile_info, elapsed_h, ipp, row_initial, row_poa,
                     resolution_m, heat_png, heat_corners, probability_tif, rings, isochrones, stats, regions)
                VALUES (%s, %s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s,
                        %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id
                """,
                (
                    code, title, area, res.profile["key"], Jsonb(res.profile), res.elapsed_h, lon, lat,
                    res.row, res.row, res.resolution_m, res.heat_png, Jsonb(res.heat_corners),
                    res.probability_tif, Jsonb(res.rings), Jsonb(res.isochrones), Jsonb(res.stats),
                    Jsonb(res.regions),
                ),
            ).fetchone()
            iid = inc["id"]
            with conn.cursor() as cur:
                cur.executemany(
                    """
                    INSERT INTO izsurer.segment
                        (incident_id, code, geom, area_km2, poa_initial, poa, landcover, sweep_width_m, distance_km)
                    VALUES (%s, %s, ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)), %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (iid, s.code, json.dumps(s.geom_wgs84), s.area_km2, s.poa, s.poa, s.landcover, s.sweep_width_m, s.distance_km)
                        for s in res.segments
                    ],
                )
            self._event(conn, iid, "olusturuldu", f"{code} açıldı: {res.profile['short']} profili, {len(res.segments)} sektör")
            return iid

    def list_incidents(self) -> list[dict]:
        with self.pool.connection() as conn:
            return conn.execute(
                """
                SELECT i.id, i.code, i.title, i.area, i.profile, i.status, i.created_at, i.updated_at,
                       ST_X(i.ipp) AS lon, ST_Y(i.ipp) AS lat, i.row_poa,
                       count(s.id) AS segments,
                       count(s.id) FILTER (WHERE s.status = 'arandi') AS searched
                  FROM izsurer.incident i
                  LEFT JOIN izsurer.segment s ON s.incident_id = i.id
                 GROUP BY i.id
                 ORDER BY i.created_at DESC
                """
            ).fetchall()

    def get_incident(self, iid: UUID) -> dict | None:
        with self.pool.connection() as conn:
            inc = conn.execute(
                """
                SELECT id, code, title, area, profile, profile_info, elapsed_h, status, row_initial, row_poa,
                       resolution_m, heat_corners, rings, isochrones, stats, regions, notes, created_at, updated_at,
                       ST_X(ipp) AS lon, ST_Y(ipp) AS lat,
                       ST_X(found_point) AS found_lon, ST_Y(found_point) AS found_lat
                  FROM izsurer.incident WHERE id = %s
                """,
                (iid,),
            ).fetchone()
            if inc is None:
                return None
            segs = conn.execute(
                """
                SELECT code, ST_AsGeoJSON(geom, 6)::json AS geometry, area_km2, poa_initial, poa, pod_cum,
                       ST_X(ST_PointOnSurface(geom)) AS lx, ST_Y(ST_PointOnSurface(geom)) AS ly,
                       landcover, sweep_width_m, distance_km, status, assigned_team
                  FROM izsurer.segment WHERE incident_id = %s ORDER BY code
                """,
                (iid,),
            ).fetchall()
            logs = conn.execute(
                """
                SELECT l.id, s.code, l.team, l.pod, l.method, l.track_length_m, l.coverage, l.note, l.created_at
                  FROM izsurer.search_log l JOIN izsurer.segment s ON s.id = l.segment_id
                 WHERE l.incident_id = %s ORDER BY l.created_at DESC, l.id DESC
                """,
                (iid,),
            ).fetchall()
            tracks = conn.execute(
                "SELECT id, team, length_m, created_at, ST_AsGeoJSON(geom, 6)::json AS geometry FROM izsurer.track WHERE incident_id = %s",
                (iid,),
            ).fetchall()
            clues = conn.execute(
                "SELECT id, kind, note, created_at, ST_X(geom) AS lon, ST_Y(geom) AS lat FROM izsurer.clue WHERE incident_id = %s ORDER BY created_at",
                (iid,),
            ).fetchall()
            events = conn.execute(
                "SELECT id, kind, message, created_at FROM izsurer.event WHERE incident_id = %s ORDER BY created_at DESC, id DESC LIMIT 200",
                (iid,),
            ).fetchall()

        ranked = sorted(segs, key=lambda s: -(s["poa"] / s["area_km2"]))
        rank = {s["code"]: i + 1 for i, s in enumerate(ranked)}
        features = []
        for s in segs:
            geom = s.pop("geometry")
            s["pden"] = s["poa"] / s["area_km2"]
            s["rank"] = rank[s["code"]]
            features.append({"type": "Feature", "geometry": geom, "properties": s})
        inc["segments"] = {"type": "FeatureCollection", "features": features}
        inc["search_logs"] = logs
        inc["tracks"] = tracks
        inc["clues"] = clues
        inc["events"] = events
        return inc

    def get_blob(self, iid: UUID, column: str) -> bytes | None:
        assert column in ("heat_png", "probability_tif")
        with self.pool.connection() as conn:
            row = conn.execute(f"SELECT {column} AS b FROM izsurer.incident WHERE id = %s", (iid,)).fetchone()
            return bytes(row["b"]) if row else None

    def update_incident(self, iid: UUID, status: str | None, found: tuple[float, float] | None, notes: str | None) -> None:
        with self.pool.connection() as conn, conn.transaction():
            if status:
                conn.execute("UPDATE izsurer.incident SET status = %s, updated_at = now() WHERE id = %s", (status, iid))
                labels = {"aktif": "aktif", "bulundu": "kişi bulundu", "askida": "askıya alındı", "kapandi": "kapatıldı"}
                self._event(conn, iid, "durum", f"Olay durumu: {labels.get(status, status)}")
            if found:
                conn.execute(
                    "UPDATE izsurer.incident SET found_point = ST_SetSRID(ST_MakePoint(%s, %s), 4326) WHERE id = %s",
                    (found[0], found[1], iid),
                )
                seg = conn.execute(
                    """
                    SELECT s.code, s.poa_initial,
                           rank() OVER (ORDER BY s.poa_initial / s.area_km2 DESC) AS initial_rank
                      FROM izsurer.segment s WHERE s.incident_id = %s
                    """,
                    (iid,),
                ).fetchall()
                hit = conn.execute(
                    """SELECT code FROM izsurer.segment WHERE incident_id = %s
                       AND ST_Contains(geom, ST_SetSRID(ST_MakePoint(%s, %s), 4326))""",
                    (iid, found[0], found[1]),
                ).fetchone()
                if hit:
                    r = next(x for x in seg if x["code"] == hit["code"])
                    self._event(
                        conn, iid, "bulundu",
                        f"Bulunma noktası {hit['code']} sektöründe. Başlangıç önceliği {r['initial_rank']}. sıra, POA %{r['poa_initial'] * 100:.1f}",
                    )
                else:
                    self._event(conn, iid, "bulundu", "Bulunma noktası arama alanının dışında")
            if notes is not None:
                conn.execute("UPDATE izsurer.incident SET notes = %s WHERE id = %s", (notes, iid))

    def delete_incident(self, iid: UUID) -> None:
        with self.pool.connection() as conn:
            conn.execute("DELETE FROM izsurer.incident WHERE id = %s", (iid,))

    # ------------------------------------------------------------------ arama
    def apply_searches(self, iid: UUID, items: list[dict], team: str, method: str, note: str | None,
                       track_length: dict | None = None, coverage: dict | None = None) -> float:
        with self.pool.connection() as conn, conn.transaction():
            for it in items:
                seg = conn.execute(
                    "SELECT id FROM izsurer.segment WHERE incident_id = %s AND code = %s", (iid, it["code"])
                ).fetchone()
                if seg is None:
                    raise KeyError(f"Sektör bulunamadı: {it['code']}")
                conn.execute(
                    """INSERT INTO izsurer.search_log
                       (incident_id, segment_id, team, pod, method, track_length_m, coverage, note)
                       VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
                    (iid, seg["id"], team, min(float(it["pod"]), 0.99), method,
                     (track_length or {}).get(it["code"]), (coverage or {}).get(it["code"]), note),
                )
                conn.execute("UPDATE izsurer.segment SET assigned_team = NULL WHERE id = %s", (seg["id"],))
            row = conn.execute("SELECT izsurer.recompute(%s) AS row", (iid,)).fetchone()["row"]
            codes = ", ".join(f"{i['code']} (POD %{i['pod'] * 100:.0f})" for i in items)
            self._event(conn, iid, "tarama", f"{team}: {codes} tarandı, kişi bulunamadı")
            return row

    def undo_search(self, iid: UUID, log_id: int) -> None:
        with self.pool.connection() as conn, conn.transaction():
            row = conn.execute(
                """DELETE FROM izsurer.search_log l USING izsurer.segment s
                   WHERE l.id = %s AND l.incident_id = %s AND s.id = l.segment_id
                   RETURNING s.code, l.team""",
                (log_id, iid),
            ).fetchone()
            if row is None:
                raise KeyError("Tarama kaydı bulunamadı")
            conn.execute("SELECT izsurer.recompute(%s)", (iid,))
            self._event(conn, iid, "geri_al", f"{row['team']} ekibinin {row['code']} taraması geri alındı")

    def pods_from_track(self, iid: UUID, geojson: dict) -> list[dict]:
        with self.pool.connection() as conn:
            return conn.execute(
                "SELECT * FROM izsurer.pod_from_track(%s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)) WHERE length_m > 1 ORDER BY pod DESC",
                (iid, json.dumps(geojson)),
            ).fetchall()

    def save_track(self, iid: UUID, team: str, geojson: dict) -> float:
        with self.pool.connection() as conn, conn.transaction():
            r = conn.execute(
                """INSERT INTO izsurer.track (incident_id, team, geom, length_m)
                   VALUES (%s, %s, ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)),
                           ST_Length(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)::geography))
                   RETURNING length_m""",
                (iid, team, json.dumps(geojson), json.dumps(geojson)),
            ).fetchone()
            return r["length_m"]

    def assign(self, iid: UUID, code: str, team: str | None) -> None:
        with self.pool.connection() as conn, conn.transaction():
            r = conn.execute(
                """UPDATE izsurer.segment SET assigned_team = %s,
                       status = CASE WHEN status = 'arandi' THEN status WHEN %s::text IS NULL THEN 'bekliyor' ELSE 'atandi' END
                   WHERE incident_id = %s AND code = %s RETURNING code""",
                (team, team, iid, code),
            ).fetchone()
            if r is None:
                raise KeyError(f"Sektör bulunamadı: {code}")
            msg = f"{code} sektörü atandı: {team}" if team else f"{code} sektörünün ataması kaldırıldı"
            self._event(conn, iid, "atama", msg)

    def add_clue(self, iid: UUID, lon: float, lat: float, kind: str, note: str | None) -> None:
        with self.pool.connection() as conn, conn.transaction():
            conn.execute(
                "INSERT INTO izsurer.clue (incident_id, geom, kind, note) VALUES (%s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s)",
                (iid, lon, lat, kind, note),
            )
            self._event(conn, iid, "ipucu", f"Yeni ipucu: {kind}" + (f", {note}" if note else ""))

    @staticmethod
    def _event(conn, iid: UUID, kind: str, message: str, payload: dict[str, Any] | None = None) -> None:
        conn.execute(
            "INSERT INTO izsurer.event (incident_id, kind, message, payload) VALUES (%s, %s, %s, %s)",
            (iid, kind, message, Jsonb(payload or {})),
        )
