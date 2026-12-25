import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { type Map as MlMap, type MapMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { buildStyle, hatchImage, PALETTE, type StyleInput } from "./style";
import { LabelLayer, type MapLabel } from "./labels";
import { pct } from "../format";
import { L, tx } from "../i18n";

export type PickMode = "none" | "ipp" | "clue" | "found";

interface Props extends StyleInput {
  bbox: [number, number, number, number] | null;
  scenarios?: { id: string; title: string; lon: number; lat: number }[];
  onScenario?: (id: string) => void;
  computing?: [number, number] | null;
  pick: PickMode;
  onPick: (lon: number, lat: number) => void;
  onSelect: (code: string | null) => void;
  fitKey: string;
}

export default function MapView(props: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const live = useRef(props);
  live.current = props;
  const revealed = useRef<string | null>(null);
  const labelLayer = useRef<LabelLayer | null>(null);
  const [places, setPlaces] = useState<MapLabel[]>([]);

  // haritayı bir kez kur
  useEffect(() => {
    const m = new maplibregl.Map({
      container: el.current!,
      style: buildStyle(props),
      bounds: props.bbox ?? [29.9, 40.3, 30.7, 40.8],
      fitBoundsOptions: { padding: 40 },
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      maxZoom: 17,
    });
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    m.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 140 }), "bottom-left");
    m.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: L("Yükselti: Copernicus DEM, arazi örtüsü: ESA WorldCover, © OpenStreetMap katkıcıları", "Elevation: Copernicus DEM, land cover: ESA WorldCover, © OpenStreetMap contributors"),
      }),
      "bottom-right",
    );
    m.once("load", () => {
      el.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
    });
    m.on("styleimagemissing", (e) => {
      if (e.id.startsWith("hatch-") && !m.hasImage(e.id)) {
        m.addImage(e.id, hatchImage(e.id.endsWith("dark") ? "dark" : "light"), { pixelRatio: 2 });
      }
    });
    m.on("click", (e: MapMouseEvent) => {
      const p = live.current;
      if (p.pick !== "none") {
        p.onPick(e.lngLat.lng, e.lngLat.lat);
        return;
      }
      const hit = m.getLayer("seg-fill") ? m.queryRenderedFeatures(e.point, { layers: ["seg-fill"] }) : [];
      p.onSelect(hit.length ? (hit[0].properties?.code as string) : null);
    });
    m.on("mousemove", (e) => {
      const p = live.current;
      if (p.pick !== "none") return;
      const hit = m.getLayer("seg-fill") ? m.queryRenderedFeatures(e.point, { layers: ["seg-fill"] }) : [];
      m.getCanvas().style.cursor = hit.length ? "pointer" : "";
    });
    map.current = m;
    labelLayer.current = new LabelLayer(m);
    return () => {
      labelLayer.current?.destroy();
      m.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // stil farkı
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    m.setStyle(buildStyle(props), { diff: true });
  }, [props.theme, props.basemap, props.layers, props.area, props.incident, props.heatUrl, props.selected, props.draft, props.user, props.drone]); // eslint-disable-line react-hooks/exhaustive-deps

  // açılış: gerçek vaka işaretleri
  const scenarioKey = (props.scenarios ?? []).map((x) => x.id).join(",");
  useEffect(() => {
    const m = map.current;
    if (!m || !props.scenarios?.length) return;
    const markers = props.scenarios.map((sc) => {
      const el = document.createElement("button");
      el.className = "sc-marker";
      el.type = "button";
      el.setAttribute("aria-label", L(`${sc.title} senaryosunu aç`, `Open the scenario ${tx(sc.title)}`));
      el.innerHTML = `<span class="sc-pulse"></span><span class="sc-dot"></span><span class="sc-label"></span>`;
      (el.querySelector(".sc-label") as HTMLElement).textContent = tx(sc.title);
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        live.current.onScenario?.(sc.id);
      });
      return new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([sc.lon, sc.lat]).addTo(m);
    });
    return () => markers.forEach((mk) => mk.remove());
  }, [scenarioKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // hesaplama sırasında son görülme noktasından yayılan halkalar
  const computingKey = props.computing ? props.computing.join(",") : "";
  useEffect(() => {
    const m = map.current;
    if (!m || !props.computing) return;
    const el = document.createElement("div");
    el.className = "calc-marker";
    el.innerHTML = "<span></span><span></span><span></span><i></i>";
    const mk = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(props.computing).addTo(m);
    m.flyTo({ center: props.computing, zoom: Math.max(m.getZoom(), 12), duration: 1200, essential: true });
    return () => {
      mk.remove();
    };
  }, [computingKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // yerleşim adları
  const areaName = props.area?.name;
  useEffect(() => {
    if (!areaName) return;
    let alive = true;
    fetch(props.layerUrl(areaName, "places.geojson"))
      .then((r) => (r.ok ? r.json() : { features: [] }))
      .then((fc: GeoJSON.FeatureCollection) => {
        if (!alive) return;
        const rankOf: Record<string, number> = { city: 0, town: 1, village: 2, suburb: 3, quarter: 4, neighbourhood: 5, hamlet: 6, locality: 7, peak: 8 };
        setPlaces(
          fc.features
            .filter((f) => f.geometry.type === "Point" && f.properties?.name)
            .map((f, i) => {
              const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates;
              const kind = f.properties!.place as string;
              return {
                id: `pl-${i}`,
                lon,
                lat,
                kind: kind === "peak" ? "peak" : "place",
                text: f.properties!.name as string,
                sub: kind === "peak" && f.properties!.ele ? `${f.properties!.ele} m` : undefined,
                priority: 1000 + (rankOf[kind] ?? 9) * 10,
                minZoom: kind === "city" || kind === "town" ? 8 : kind === "village" ? 11 : 12.5,
              } satisfies MapLabel;
            }),
        );
      })
      .catch(() => setPlaces([]));
    return () => {
      alive = false;
    };
  }, [areaName]); // eslint-disable-line react-hooks/exhaustive-deps

  // etiketler
  const labels = useMemo(() => {
    const out: MapLabel[] = [];
    const inc = props.incident;
    if (inc) {
      out.push({ id: "ipp", lon: inc.lon, lat: inc.lat, kind: "point", text: L("Son görülme", "Last seen"), priority: 0, tone: "ipp" });
      inc.clues.forEach((c) => out.push({ id: `cl-${c.id}`, lon: c.lon, lat: c.lat, kind: "point", text: tx(c.kind), priority: 2, tone: "clue" }));
      if (inc.found_lon != null && inc.found_lat != null) {
        out.push({ id: "found", lon: inc.found_lon, lat: inc.found_lat, kind: "point", text: L("Bulunma noktası", "Found here"), priority: 1, tone: "found" });
      }
      if (props.layers.regions) {
        inc.regions?.labels.forEach((l) =>
          out.push({ id: `pr-${l.p}`, lon: l.lon, lat: l.lat, kind: "prob", text: pct(l.p, 0), priority: 5 + l.p }),
        );
      }
      if (props.layers.segments) {
        inc.segments.features.forEach((f) => {
          const s = f.properties;
          out.push({
            id: `sg-${s.code}`,
            lon: s.lx,
            lat: s.ly,
            kind: "segment",
            text: s.code,
            sub: s.rank <= 20 || s.code === props.selected ? pct(s.poa) : undefined,
            priority: 20 + s.rank,
            minZoom: s.rank <= 20 ? undefined : 12.5,
            tone: s.code === props.selected ? "selected" : s.status,
          });
        });
      }
    }
    if (props.draft) {
      props.draft.features.forEach((f, i) => {
        if (f.geometry.type !== "LineString") return;
        const [lon, lat] = f.geometry.coordinates[0];
        out.push({ id: `dr-${i}`, lon, lat, kind: "prob", text: String(f.properties?.label ?? ""), priority: 6 + i, tone: "draft" });
      });
    }
    return [...out, ...places];
  }, [props.incident, props.selected, props.layers.regions, props.layers.segments, props.draft, places]);

  useEffect(() => {
    labelLayer.current?.set(labels);
  }, [labels]);

  // seçim kipi imleci
  useEffect(() => {
    const m = map.current;
    if (m) m.getCanvas().style.cursor = props.pick !== "none" ? "crosshair" : "";
  }, [props.pick]);

  // görünümü sığdır
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const inc = props.incident;
    if (inc && inc.rings.length) {
      const outer = inc.rings[Math.min(2, inc.rings.length - 1)].geometry.coordinates;
      const lons = outer.map((c) => c[0]);
      const lats = outer.map((c) => c[1]);
      m.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], {
        padding: { top: 70, bottom: 40, left: 40, right: 40 },
        duration: 900,
      });
    } else if (props.bbox) {
      m.fitBounds(props.bbox, { padding: 40, duration: 700 });
    }
  }, [props.fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // yeni planın tek seferlik açılışı: olasılık bölgeleri içten dışa belirir, sonra sektör sınırları çizilir
  useEffect(() => {
    const m = map.current;
    const inc = props.incident;
    if (!m || !inc || revealed.current === inc.id) return;
    revealed.current = inc.id;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const f = PALETTE[props.theme].probFill;
    const levels = [0.25, 0.5, 0.75, 0.9];
    const start = performance.now();
    const dur = 1400;
    let raf = 0;
    const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
    const tick = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - start) / dur));
      const band = levels.map((_, i) => ease((k - i * 0.12) / 0.5));
      if (m.getLayer("prob-bands")) {
        m.setPaintProperty("prob-bands", "fill-opacity", ["match", ["round", ["*", ["get", "p"], 100]], 25, f[0] * band[0], 50, f[1] * band[1], 75, f[2] * band[2], f[3] * band[3]]);
      }
      if (m.getLayer("prob-lines")) m.setPaintProperty("prob-lines", "line-opacity", 0.95 * ease((k - 0.2) / 0.5));
      if (m.getLayer("prob-lines-90")) m.setPaintProperty("prob-lines-90", "line-opacity", 0.75 * ease((k - 0.4) / 0.5));
      if (m.getLayer("heat")) m.setPaintProperty("heat", "raster-opacity", 0.82 * ease(k));
      if (m.getLayer("seg-line")) m.setPaintProperty("seg-line", "line-opacity", 0.7 * ease((k - 0.55) / 0.45));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [props.incident?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className="map" role="application" aria-label={L("Arama haritası", "Search map")} />;
}
