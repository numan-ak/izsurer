-- İzsürer konumsal veritabanı (PostgreSQL + PostGIS)
-- Bu betik her açılışta çalıştırılır ve tekrar çalıştırılmaya dayanıklıdır.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS izsurer;

-- --------------------------------------------------------------------------
-- Olay: bir kayıp kişi araması
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS izsurer.incident (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code            text UNIQUE NOT NULL,
    title           text NOT NULL,
    area            text NOT NULL,
    profile         text NOT NULL,
    profile_info    jsonb NOT NULL,
    elapsed_h       double precision,
    ipp             geometry(Point, 4326) NOT NULL,
    status          text NOT NULL DEFAULT 'aktif'
                    CHECK (status IN ('aktif', 'bulundu', 'askida', 'kapandi')),
    row_initial     double precision NOT NULL,
    row_poa         double precision NOT NULL,
    resolution_m    double precision NOT NULL,
    heat_png        bytea NOT NULL,
    heat_corners    jsonb NOT NULL,
    probability_tif bytea NOT NULL,
    rings           jsonb NOT NULL,
    isochrones      jsonb NOT NULL,
    stats           jsonb NOT NULL DEFAULT '{}'::jsonb,
    found_point     geometry(Point, 4326),
    notes           text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS incident_ipp_gix ON izsurer.incident USING gist (ipp);
-- sürüm 1.1: eş olasılık bölgeleri
ALTER TABLE izsurer.incident ADD COLUMN IF NOT EXISTS regions jsonb NOT NULL DEFAULT '{}'::jsonb;

-- --------------------------------------------------------------------------
-- Arama sektörü
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS izsurer.segment (
    id              bigserial PRIMARY KEY,
    incident_id     uuid NOT NULL REFERENCES izsurer.incident (id) ON DELETE CASCADE,
    code            text NOT NULL,
    geom            geometry(MultiPolygon, 4326) NOT NULL,
    area_km2        double precision NOT NULL CHECK (area_km2 > 0),
    poa_initial     double precision NOT NULL CHECK (poa_initial >= 0),
    poa             double precision NOT NULL CHECK (poa >= 0),
    pod_cum         double precision NOT NULL DEFAULT 0 CHECK (pod_cum >= 0 AND pod_cum < 1),
    landcover       text,
    sweep_width_m   double precision NOT NULL DEFAULT 20,
    distance_km     double precision,
    status          text NOT NULL DEFAULT 'bekliyor'
                    CHECK (status IN ('bekliyor', 'atandi', 'arandi')),
    assigned_team   text,
    UNIQUE (incident_id, code)
);
CREATE INDEX IF NOT EXISTS segment_geom_gix ON izsurer.segment USING gist (geom);
CREATE INDEX IF NOT EXISTS segment_incident_ix ON izsurer.segment (incident_id);

-- --------------------------------------------------------------------------
-- Tarama kaydı: bir ekibin bir sektörü araması
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS izsurer.search_log (
    id              bigserial PRIMARY KEY,
    incident_id     uuid NOT NULL REFERENCES izsurer.incident (id) ON DELETE CASCADE,
    segment_id      bigint NOT NULL REFERENCES izsurer.segment (id) ON DELETE CASCADE,
    team            text NOT NULL,
    pod             double precision NOT NULL CHECK (pod >= 0 AND pod < 1),
    method          text NOT NULL CHECK (method IN ('tahmini', 'iz')),
    track_length_m  double precision,
    coverage        double precision,
    note            text,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS search_log_incident_ix ON izsurer.search_log (incident_id);

-- GPS izleri (sahadaki ekiplerin yürüdüğü yol)
CREATE TABLE IF NOT EXISTS izsurer.track (
    id              bigserial PRIMARY KEY,
    incident_id     uuid NOT NULL REFERENCES izsurer.incident (id) ON DELETE CASCADE,
    team            text NOT NULL,
    geom            geometry(MultiLineString, 4326) NOT NULL,
    length_m        double precision NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS track_geom_gix ON izsurer.track USING gist (geom);

-- İpuçları: eşya, ayak izi, tanık ifadesi
CREATE TABLE IF NOT EXISTS izsurer.clue (
    id              bigserial PRIMARY KEY,
    incident_id     uuid NOT NULL REFERENCES izsurer.incident (id) ON DELETE CASCADE,
    geom            geometry(Point, 4326) NOT NULL,
    kind            text NOT NULL,
    note            text,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clue_geom_gix ON izsurer.clue USING gist (geom);

-- Olay günlüğü
CREATE TABLE IF NOT EXISTS izsurer.event (
    id              bigserial PRIMARY KEY,
    incident_id     uuid NOT NULL REFERENCES izsurer.incident (id) ON DELETE CASCADE,
    kind            text NOT NULL,
    message         text NOT NULL,
    payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_incident_ix ON izsurer.event (incident_id, created_at DESC);

-- --------------------------------------------------------------------------
-- Bayes yeniden hesabı
-- Bağımsız bulunamama gözlemleri sıradan bağımsızdır; bu yüzden olasılıklar
-- her seferinde başlangıç değerlerinden yeniden hesaplanır. Böylece bir
-- tarama kaydı silindiğinde (geri al) sonuç tutarlı kalır.
--   kaçırma_i = Π (1 - POD_ik)
--   POA_i     = POA0_i · kaçırma_i / (ROW0 + Σ_j POA0_j · kaçırma_j)
--   ROW       = ROW0 / (ROW0 + Σ_j POA0_j · kaçırma_j)
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION izsurer.recompute(p_incident uuid)
RETURNS double precision
LANGUAGE plpgsql AS $$
DECLARE
    v_row0  double precision;
    v_denom double precision;
BEGIN
    SELECT row_initial INTO v_row0 FROM izsurer.incident WHERE id = p_incident FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Olay bulunamadı: %', p_incident;
    END IF;

    UPDATE izsurer.segment s
       SET pod_cum = COALESCE(m.pod_cum, 0),
           status  = CASE
                       WHEN m.pod_cum IS NOT NULL THEN 'arandi'
                       WHEN s.status = 'arandi' THEN 'bekliyor'
                       ELSE s.status
                     END
      FROM (
            SELECT s2.id,
                   (SELECT 1 - exp(sum(ln(1 - l.pod)))
                      FROM izsurer.search_log l
                     WHERE l.segment_id = s2.id) AS pod_cum
              FROM izsurer.segment s2
             WHERE s2.incident_id = p_incident
           ) m
     WHERE s.id = m.id;

    SELECT v_row0 + COALESCE(sum(poa_initial * (1 - pod_cum)), 0)
      INTO v_denom
      FROM izsurer.segment
     WHERE incident_id = p_incident;

    IF v_denom <= 1e-12 THEN
        RAISE EXCEPTION 'Tüm olasılık tükendi, arama varsayımları gözden geçirilmeli';
    END IF;

    UPDATE izsurer.segment
       SET poa = poa_initial * (1 - pod_cum) / v_denom
     WHERE incident_id = p_incident;

    UPDATE izsurer.incident
       SET row_poa = v_row0 / v_denom,
           updated_at = now()
     WHERE id = p_incident;

    RETURN v_row0 / v_denom;
END;
$$;

-- GPS izinden sektör bazında kapsama ve POD (Koopman: POD = 1 - e^(-W·L/A))
CREATE OR REPLACE FUNCTION izsurer.pod_from_track(p_incident uuid, p_track geometry)
RETURNS TABLE (code text, length_m double precision, coverage double precision, pod double precision)
LANGUAGE sql STABLE AS $$
    SELECT s.code,
           ST_Length(ST_Intersection(s.geom, p_track)::geography) AS length_m,
           s.sweep_width_m * ST_Length(ST_Intersection(s.geom, p_track)::geography)
               / (s.area_km2 * 1e6) AS coverage,
           LEAST(0.99, 1 - exp(-s.sweep_width_m * ST_Length(ST_Intersection(s.geom, p_track)::geography)
               / (s.area_km2 * 1e6))) AS pod
      FROM izsurer.segment s
     WHERE s.incident_id = p_incident
       AND ST_Intersects(s.geom, p_track)
$$;

-- --------------------------------------------------------------------------
-- QGIS için canlı görünümler
-- --------------------------------------------------------------------------
CREATE OR REPLACE VIEW izsurer.v_segment_live AS
SELECT s.id,
       i.code                                   AS olay,
       s.code                                   AS sektor,
       round((s.poa * 100)::numeric, 2)         AS poa_yuzde,
       round((s.poa / s.area_km2)::numeric, 4)  AS pden,
       rank() OVER (PARTITION BY s.incident_id ORDER BY s.poa / s.area_km2 DESC) AS oncelik,
       round((s.pod_cum * 100)::numeric, 1)     AS pod_kumulatif_yuzde,
       s.status                                 AS durum,
       s.assigned_team                          AS ekip,
       round(s.area_km2::numeric, 3)            AS alan_km2,
       s.landcover                              AS arazi,
       s.geom
  FROM izsurer.segment s
  JOIN izsurer.incident i ON i.id = s.incident_id
 WHERE i.status = 'aktif';

CREATE OR REPLACE VIEW izsurer.v_incident AS
SELECT id, code AS olay, title AS baslik, profile AS profil, status AS durum,
       round((row_poa * 100)::numeric, 2) AS alan_disi_yuzde, created_at AS olusturma, ipp AS geom
  FROM izsurer.incident;

CREATE OR REPLACE VIEW izsurer.v_track AS
SELECT t.id, i.code AS olay, t.team AS ekip, round(t.length_m::numeric) AS uzunluk_m, t.created_at AS zaman, t.geom
  FROM izsurer.track t JOIN izsurer.incident i ON i.id = t.incident_id;
