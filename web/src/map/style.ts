import type maplibregl from "maplibre-gl";
import type { StyleSpecification, LayerSpecification, SourceSpecification } from "maplibre-gl";
import type { Incident } from "../types";
import { num } from "../format";
import { L, tx } from "../i18n";

export type Theme = "light" | "dark";
export type Basemap = "topo" | "uydu" | "osm";

export interface Layers {
  regions: boolean;
  heat: boolean;
  segments: boolean;
  rings: boolean;
  isochrones: boolean;
  contours: boolean;
  tracks: boolean;
}

export const PALETTE = {
  light: {
    paper: "#E6EBE3",
    ink: "#1B2730",
    ink2: "#4A5A63",
    contour: "#A47A4E",
    water: "#9FC0DA",
    waterLine: "#5B8DB8",
    road: "#3A3F44",
    track: "#7A5A3A",
    path: "#7A5A3A",
    tape: "#E5336D",
    halo: "#F3F5F0",
    team: "#2F6FB0",
    prob: "#8E1F3F",
    probFill: [0.34, 0.22, 0.13, 0.06],
    baseWood: "#D3DCCD",
    baseFarm: "#DFE4D8",
    baseTown: "#D7DAD3",
    baseRoad: "#9AA39C",
  },
  dark: {
    paper: "#121A18",
    ink: "#E3E8E1",
    ink2: "#9BA8A1",
    contour: "#8C6B4B",
    water: "#1F3A4F",
    waterLine: "#4F86B0",
    road: "#C9CFC7",
    track: "#B08C66",
    path: "#B08C66",
    tape: "#FF4F86",
    halo: "#121A18",
    team: "#6FA8E0",
    prob: "#F07A98",
    probFill: [0.4, 0.26, 0.15, 0.07],
    baseWood: "#17221E",
    baseFarm: "#1A2420",
    baseTown: "#1E2724",
    baseRoad: "#3E4A45",
  },
};

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export interface StyleInput {
  theme: Theme;
  basemap: Basemap;
  layers: Layers;
  area: { name: string; hillshade: [number, number][] | null } | null;
  layerUrl: (area: string, file: string) => string;
  incident: Incident | null;
  heatUrl: string | null;
  selected: string | null;
  draft: GeoJSON.FeatureCollection | null;
  user: [number, number] | null;
  drone?: GeoJSON.Feature | null;
}

export function buildStyle(s: StyleInput): StyleSpecification {
  const c = PALETTE[s.theme];
  const sources: Record<string, SourceSpecification> = {};
  const layers: LayerSpecification[] = [{ id: "paper", type: "background", paint: { "background-color": c.paper } }];
  const raster = s.basemap !== "topo";

  if (s.basemap === "topo") {
    // Çalışma alanının dışındaki bağlam: OpenFreeMap vektör karoları, projenin renkleriyle ve etiketsiz
    sources.base = { type: "vector", url: "https://tiles.openfreemap.org/planet" };
    const b = (id: string, layer: Omit<LayerSpecification, "id" | "source">) => layers.push({ id, source: "base", ...layer } as LayerSpecification);
    b("base-farm", { type: "fill", "source-layer": "landcover", filter: ["in", ["get", "class"], ["literal", ["farmland", "grass"]]], paint: { "fill-color": c.baseFarm } } as never);
    b("base-wood", { type: "fill", "source-layer": "landcover", filter: ["==", ["get", "class"], "wood"], paint: { "fill-color": c.baseWood } } as never);
    b("base-town", { type: "fill", "source-layer": "landuse", filter: ["in", ["get", "class"], ["literal", ["residential", "industrial", "commercial"]]], paint: { "fill-color": c.baseTown } } as never);
    b("base-water", { type: "fill", "source-layer": "water", paint: { "fill-color": c.water, "fill-opacity": 0.75 } } as never);
    b("base-waterway", { type: "line", "source-layer": "waterway", paint: { "line-color": c.waterLine, "line-width": 0.6, "line-opacity": 0.5 } } as never);
    b("base-roads", {
      type: "line",
      "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary"]]],
      paint: { "line-color": c.baseRoad, "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.4, 13, 1.8] },
    } as never);
    b("base-roads-minor", {
      type: "line",
      "source-layer": "transportation",
      minzoom: 11,
      filter: ["in", ["get", "class"], ["literal", ["tertiary", "minor"]]],
      paint: { "line-color": c.baseRoad, "line-width": 0.6, "line-opacity": 0.7 },
    } as never);
    b("base-boundary", {
      type: "line",
      "source-layer": "boundary",
      filter: ["all", ["<=", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
      paint: { "line-color": c.ink2, "line-width": 1, "line-dasharray": [4, 2, 1, 2], "line-opacity": 0.5 },
    } as never);
  }

  if (s.basemap === "uydu") {
    sources.base = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 18,
      attribution: "Uydu: Esri, Maxar, Earthstar Geographics",
    };
    layers.push({ id: "base", type: "raster", source: "base", paint: { "raster-saturation": -0.25, "raster-brightness-max": s.theme === "dark" ? 0.7 : 1 } });
  } else if (s.basemap === "osm") {
    sources.base = {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 19,
      attribution: L("© OpenStreetMap katkıcıları", "© OpenStreetMap contributors"),
    };
    layers.push({
      id: "base",
      type: "raster",
      source: "base",
      paint: { "raster-saturation": -0.6, "raster-opacity": 0.75, "raster-brightness-max": s.theme === "dark" ? 0.45 : 1 },
    });
  }

  if (s.area) {
    const u = (f: string) => s.layerUrl(s.area!.name, f);
    const sheet = s.area.hillshade ? [...s.area.hillshade, s.area.hillshade[0]] : null;
    if (sheet && !raster) {
      sources.sheet = { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [sheet] } } };
      layers.push(
        { id: "sheet-shadow", type: "line", source: "sheet", paint: { "line-color": c.ink, "line-width": 10, "line-blur": 10, "line-opacity": s.theme === "dark" ? 0.5 : 0.18, "line-translate": [0, 4] } },
        { id: "sheet", type: "fill", source: "sheet", paint: { "fill-color": c.paper } },
      );
    }
    if (s.area.hillshade && !raster) {
      sources.hillshade = { type: "image", url: u("hillshade.png"), coordinates: s.area.hillshade as [[number, number], [number, number], [number, number], [number, number]] };
      layers.push({ id: "hillshade", type: "raster", source: "hillshade", paint: { "raster-opacity": s.theme === "dark" ? 0.55 : 0.9, "raster-fade-duration": 0 } });
    }
    sources.water = { type: "geojson", data: u("water.geojson") };
    sources.lines = { type: "geojson", data: u("lines.geojson") };
    sources.contours = { type: "geojson", data: u("contours.geojson") };
    sources.places = { type: "geojson", data: u("places.geojson") };
    if (!raster) {
      layers.push({ id: "water", type: "fill", source: "water", paint: { "fill-color": c.water, "fill-outline-color": c.waterLine } });
    }
    if (s.layers.contours && s.basemap !== "uydu") {
      layers.push({
        id: "contours",
        type: "line",
        source: "contours",
        paint: {
          "line-color": c.contour,
          "line-width": ["case", ["get", "major"], 1.1, 0.5],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 10, ["case", ["get", "major"], 0.5, 0], 13, ["case", ["get", "major"], 0.75, 0.45]],
        },
      });
    }
    // çizgisel unsurlar: sınıfa göre hiyerarşi
    const cls = (v: string | string[]) => (Array.isArray(v) ? ["in", ["get", "cls"], ["literal", v]] : ["==", ["get", "cls"], v]) as unknown as maplibregl.FilterSpecification;
    const w = (z10: number, z15: number) => ["interpolate", ["exponential", 1.4], ["zoom"], 10, z10, 15, z15] as unknown as number;
    const roadCol = raster ? "#FFFFFF" : c.road;
    const trackCol = raster ? "#F5E6C8" : c.track;
    layers.push(
      { id: "ditches", type: "line", source: "lines", minzoom: 13, filter: cls("ditch"), paint: { "line-color": c.waterLine, "line-width": 0.6, "line-opacity": 0.6 } },
      { id: "streams", type: "line", source: "lines", filter: cls("stream"), paint: { "line-color": c.waterLine, "line-width": w(0.5, 1.6), "line-opacity": raster ? 0.9 : 0.85 } },
      { id: "rivers", type: "line", source: "lines", filter: cls("river"), paint: { "line-color": c.waterLine, "line-width": w(1.2, 3.4), "line-opacity": 0.9 } },
      {
        id: "roads-local",
        type: "line",
        source: "lines",
        minzoom: 11.5,
        filter: cls(["local", "urban_path"]),
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": roadCol, "line-width": w(0.25, 1.3), "line-opacity": ["interpolate", ["linear"], ["zoom"], 11.5, 0, 13, 0.45] },
      },
      { id: "tracks-osm", type: "line", source: "lines", filter: cls("track"), paint: { "line-color": trackCol, "line-width": w(0.6, 1.9), "line-dasharray": [5, 1.5] } },
      { id: "paths", type: "line", source: "lines", filter: cls("trail"), paint: { "line-color": trackCol, "line-width": w(0.6, 1.6), "line-dasharray": [2, 1.5] } },
      {
        id: "roads-minor",
        type: "line",
        source: "lines",
        filter: cls("minor"),
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": roadCol, "line-width": w(0.55, 2.2), "line-opacity": 0.75 },
      },
      {
        id: "roads-major-casing",
        type: "line",
        source: "lines",
        filter: cls("major"),
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": raster ? "rgba(0,0,0,.35)" : c.paper, "line-width": w(2, 5.4) },
      },
      {
        id: "roads-major",
        type: "line",
        source: "lines",
        filter: cls("major"),
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": roadCol, "line-width": w(1.1, 3.4), "line-opacity": 0.9 },
      },
    );
    if (sheet && !raster) {
      layers.push({ id: "sheet-frame", type: "line", source: "sheet", paint: { "line-color": c.ink, "line-width": 1.4 } });
    }
  }

  const inc = s.incident;
  if (inc) {
    if (s.heatUrl && s.layers.heat) {
      sources.heat = { type: "image", url: s.heatUrl, coordinates: inc.heat_corners as [[number, number], [number, number], [number, number], [number, number]] };
      layers.push({ id: "heat", type: "raster", source: "heat", paint: { "raster-opacity": 0.82, "raster-resampling": "linear", "raster-fade-duration": 0 } });
    }
    if (s.layers.regions && inc.regions?.bands) {
      const f = c.probFill;
      sources.prob_bands = { type: "geojson", data: inc.regions.bands as GeoJSON.FeatureCollection };
      sources.prob_lines = { type: "geojson", data: inc.regions.lines as GeoJSON.FeatureCollection };
      layers.push(
        {
          id: "prob-bands",
          type: "fill",
          source: "prob_bands",
          paint: {
            "fill-color": c.prob,
            "fill-opacity": ["match", ["round", ["*", ["get", "p"], 100]], 25, f[0], 50, f[1], 75, f[2], f[3]],
            "fill-antialias": false,
          },
        },
        {
          id: "prob-lines",
          type: "line",
          source: "prob_lines",
          filter: ["!=", ["get", "p"], 0.9],
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": c.prob,
            "line-width": ["match", ["round", ["*", ["get", "p"], 100]], 25, 2.2, 50, 1.7, 1.25],
            "line-opacity": 0.95,
          },
        },
        {
          id: "prob-lines-90",
          type: "line",
          source: "prob_lines",
          filter: ["==", ["get", "p"], 0.9],
          paint: { "line-color": c.prob, "line-width": 1.1, "line-dasharray": [2.5, 2], "line-opacity": 0.75 },
        },
      );
    }
    sources.segments = { type: "geojson", data: inc.segments as unknown as GeoJSON.FeatureCollection, promoteId: "code" };
    if (s.layers.segments) {
      layers.push(
        {
          id: "seg-fill",
          type: "fill",
          source: "segments",
          paint: { "fill-color": c.ink, "fill-opacity": ["case", ["==", ["get", "code"], s.selected ?? ""], 0.12, 0.001] },
        },
        {
          id: "seg-searched",
          type: "fill",
          source: "segments",
          filter: ["==", ["get", "status"], "arandi"],
          paint: { "fill-pattern": `hatch-${s.theme}`, "fill-opacity": ["interpolate", ["linear"], ["get", "pod_cum"], 0, 0.3, 0.9, 1] },
        },
        {
          id: "seg-line",
          type: "line",
          source: "segments",
          paint: {
            "line-color": raster ? "#FFFFFF" : c.ink,
            "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 14, 1.2],
            "line-opacity": 0.7,
          },
        },
        {
          id: "seg-assigned",
          type: "line",
          source: "segments",
          filter: ["==", ["get", "status"], "atandi"],
          paint: { "line-color": c.team, "line-width": 2.4, "line-dasharray": [2, 1] },
        },
        {
          id: "seg-selected",
          type: "line",
          source: "segments",
          filter: ["==", ["get", "code"], s.selected ?? ""],
          paint: { "line-color": c.tape, "line-width": 3.5 },
        },
      );
    }
    if (s.layers.rings) {
      sources.rings = { type: "geojson", data: { type: "FeatureCollection", features: inc.rings } as GeoJSON.FeatureCollection };
      layers.push(
        { id: "rings", type: "line", source: "rings", paint: { "line-color": c.tape, "line-width": 1.2, "line-dasharray": [6, 3], "line-opacity": 0.75 } },
      );
    }
    if (s.layers.isochrones) {
      sources.iso = { type: "geojson", data: { type: "FeatureCollection", features: inc.isochrones } as GeoJSON.FeatureCollection };
      layers.push(
        { id: "iso", type: "line", source: "iso", paint: { "line-color": c.ink2, "line-width": 1, "line-dasharray": [1, 2], "line-opacity": 0.8 } },
      );
    }
    if (s.layers.tracks) {
      sources.tracks = {
        type: "geojson",
        data: { type: "FeatureCollection", features: inc.tracks.map((t) => ({ type: "Feature", geometry: t.geometry, properties: { team: t.team } })) },
      };
      layers.push({ id: "tracks", type: "line", source: "tracks", paint: { "line-color": c.team, "line-width": 2.2, "line-opacity": 0.9 } });
    }
    sources.points = {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: [
          { type: "Feature", geometry: { type: "Point", coordinates: [inc.lon, inc.lat] }, properties: { kind: "ipp", label: L("Son görülme", "Last seen") } },
          ...inc.clues.map((cl) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [cl.lon, cl.lat] }, properties: { kind: "clue", label: cl.kind } })),
          ...(inc.found_lon != null && inc.found_lat != null
            ? [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [inc.found_lon, inc.found_lat] }, properties: { kind: "found", label: L("Bulunma noktası", "Found here") } }]
            : []),
        ],
      },
    };
    layers.push(
      {
        id: "points-ring",
        type: "circle",
        source: "points",
        paint: {
          "circle-radius": ["match", ["get", "kind"], "ipp", 11, 7],
          "circle-color": "rgba(0,0,0,0)",
          "circle-stroke-color": ["match", ["get", "kind"], "ipp", c.tape, "found", "#2E9E5B", c.team],
          "circle-stroke-width": 2.5,
        },
      },
      {
        id: "points-dot",
        type: "circle",
        source: "points",
        paint: { "circle-radius": 3, "circle-color": ["match", ["get", "kind"], "ipp", c.tape, "found", "#2E9E5B", c.team] },
      },
    );
  }

  if (s.drone) {
    sources.drone = { type: "geojson", data: s.drone };
    layers.push(
      { id: "drone-casing", type: "line", source: "drone", paint: { "line-color": c.halo, "line-width": 3.4 } },
      { id: "drone", type: "line", source: "drone", layout: { "line-join": "round" }, paint: { "line-color": c.team, "line-width": 1.6 } },
    );
  }

  sources.draft = { type: "geojson", data: s.draft ?? EMPTY };
  layers.push(
    { id: "draft-rings", type: "line", source: "draft", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": c.tape, "line-width": 1.5, "line-dasharray": [3, 2] } },
    { id: "draft-point", type: "circle", source: "draft", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 7, "circle-color": c.tape, "circle-stroke-color": c.halo, "circle-stroke-width": 2.5 } },
  );

  sources.user = {
    type: "geojson",
    data: s.user ? { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: s.user }, properties: {} }] } : EMPTY,
  };
  layers.push(
    { id: "user-halo", type: "circle", source: "user", paint: { "circle-radius": 16, "circle-color": c.team, "circle-opacity": 0.18 } },
    { id: "user", type: "circle", source: "user", paint: { "circle-radius": 6, "circle-color": c.team, "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 2 } },
  );

  return { version: 8, sources, layers };
}

/** Taranan sektörler için yağlı kalem tarama deseni */
export function hatchImage(theme: Theme): ImageData {
  const size = 12;
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const ctx = cv.getContext("2d")!;
  ctx.strokeStyle = theme === "dark" ? "rgba(227,232,225,0.55)" : "rgba(27,39,48,0.45)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = -size; i <= size * 2; i += 6) {
    ctx.moveTo(i, size);
    ctx.lineTo(i + size, 0);
  }
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

/** Taslak halkalar: kuş uçuşu %25 ile %95 çevreleri */
export function draftRings(lon: number, lat: number, q: number[]): GeoJSON.FeatureCollection {
  const labels = ["%25", "%50", "%75", "%95"].map((x) => tx(x));
  const kmPerDegLat = 110.574;
  const kmPerDegLon = 111.32 * Math.cos((lat * Math.PI) / 180);
  const features: GeoJSON.Feature[] = q.map((km, i) => ({
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: Array.from({ length: 97 }, (_, k) => {
        const a = (k / 96) * 2 * Math.PI;
        return [lon + (km * Math.sin(a)) / kmPerDegLon, lat + (km * Math.cos(a)) / kmPerDegLat];
      }),
    },
    properties: { label: `${labels[i]}, ${num(km, 1)} km` },
  }));
  features.push({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: {} });
  return { type: "FeatureCollection", features };
}
