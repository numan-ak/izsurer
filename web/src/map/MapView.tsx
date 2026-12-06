import { useEffect, useRef } from "react";
import maplibregl, { type Map as MlMap, type MapMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { buildStyle, hatchImage, type StyleInput } from "./style";

export type PickMode = "none" | "ipp" | "clue" | "found";

interface Props extends StyleInput {
  bbox: [number, number, number, number] | null;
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
        customAttribution: "Yükselti: Copernicus DEM, arazi örtüsü: ESA WorldCover, © OpenStreetMap katkıcıları",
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
    return () => m.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // stil farkı
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    m.setStyle(buildStyle(props), { diff: true });
  }, [props.theme, props.basemap, props.layers, props.area, props.incident, props.heatUrl, props.selected, props.draft, props.user]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // yeni planın tek seferlik açılışı: ısı yüzeyi ve sektörler belirir
  useEffect(() => {
    const m = map.current;
    const inc = props.incident;
    if (!m || !inc || revealed.current === inc.id) return;
    revealed.current = inc.id;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    const dur = 1100;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - start) / dur));
      const ease = 1 - Math.pow(1 - k, 3);
      if (m.getLayer("heat")) m.setPaintProperty("heat", "raster-opacity", 0.82 * ease);
      if (m.getLayer("seg-line")) m.setPaintProperty("seg-line", "line-opacity", 0.7 * Math.max(0, (k - 0.35) / 0.65));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [props.incident?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className="map" role="application" aria-label="Arama haritası" />;
}
