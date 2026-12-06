import type { StyleSpecification, LayerSpecification, SourceSpecification } from "maplibre-gl";
import type { Incident } from "../types";

export type Theme = "light" | "dark";
export type Basemap = "topo" | "uydu" | "osm";

export interface Layers {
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
  },
};

const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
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
}

export function buildStyle(s: StyleInput): StyleSpecification {
  const c = PALETTE[s.theme];
  const sources: Record<string, SourceSpecification> = {};
  const layers: LayerSpecification[] = [{ id: "paper", type: "background", paint: { "background-color": c.paper } }];
  const raster = s.basemap !== "topo";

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
      attribution: "© OpenStreetMap katkıcıları",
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
      layers.push({
        id: "contour-labels",
        type: "symbol",
        source: "contours",
        filter: ["get", "major"],
        minzoom: 13,
        layout: {
          "symbol-placement": "line",
          "text-field": ["to-string", ["get", "ele"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": 10,
        },
        paint: { "text-color": c.contour, "text-halo-color": c.paper, "text-halo-width": 1.5 },
      });
    }
    layers.push(
      {
        id: "streams",
        type: "line",
        source: "lines",
        filter: ["==", ["get", "kind"], "stream"],
        paint: { "line-color": c.waterLine, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 15, 1.6], "line-opacity": raster ? 0.9 : 0.8 },
      },
      {
        id: "tracks-osm",
        type: "line",
        source: "lines",
        filter: ["==", ["get", "kind"], "track"],
        paint: {
          "line-color": raster ? "#F5E6C8" : c.track,
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.7, 15, 2],
          "line-dasharray": [5, 1.5],
        },
      },
      {
        id: "paths",
        type: "line",
        source: "lines",
        filter: ["==", ["get", "kind"], "path"],
        paint: {
          "line-color": raster ? "#F5E6C8" : c.path,
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 15, 1.6],
          "line-dasharray": [2, 1.5],
        },
      },
      {
        id: "roads",
        type: "line",
        source: "lines",
        filter: ["==", ["get", "kind"], "road"],
        paint: { "line-color": raster ? "#FFFFFF" : c.road, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.8, 15, 2.6], "line-opacity": 0.85 },
      },
    );
  }

  const inc = s.incident;
  if (inc) {
    if (s.heatUrl && s.layers.heat) {
      sources.heat = { type: "image", url: s.heatUrl, coordinates: inc.heat_corners as [[number, number], [number, number], [number, number], [number, number]] };
      layers.push({ id: "heat", type: "raster", source: "heat", paint: { "raster-opacity": 0.82, "raster-resampling": "linear", "raster-fade-duration": 0 } });
    }
    sources.segments = { type: "geojson", data: inc.segments as unknown as GeoJSON.FeatureCollection, promoteId: "code" };
    sources.labels = {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: inc.segments.features.map((f) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [f.properties.lx, f.properties.ly] },
          properties: { code: f.properties.code, poa: f.properties.poa, rank: f.properties.rank, status: f.properties.status },
        })),
      },
    };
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
        {
          id: "seg-labels",
          type: "symbol",
          source: "labels",
          layout: {
            "text-field": [
              "format",
              ["get", "code"],
              { "font-scale": 0.85 },
              "\n",
              {},
              ["concat", "%", ["number-format", ["*", ["get", "poa"], 100], { "max-fraction-digits": 1, "min-fraction-digits": 1 }]],
              { "font-scale": 1.0 },
            ],
            "text-font": ["Noto Sans Bold"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 10, 9, 15, 13],
            "symbol-sort-key": ["get", "rank"],
            "text-padding": 4,
          },
          paint: {
            "text-color": ["case", ["==", ["get", "status"], "arandi"], c.ink2, c.ink],
            "text-halo-color": c.halo,
            "text-halo-width": 1.6,
          },
        },
      );
    }
    if (s.layers.rings) {
      sources.rings = { type: "geojson", data: { type: "FeatureCollection", features: inc.rings } as GeoJSON.FeatureCollection };
      layers.push(
        { id: "rings", type: "line", source: "rings", paint: { "line-color": c.tape, "line-width": 1.2, "line-dasharray": [6, 3], "line-opacity": 0.75 } },
        {
          id: "ring-labels",
          type: "symbol",
          source: "rings",
          layout: { "symbol-placement": "line", "text-field": ["concat", ["get", "label"], "  ", ["get", "radius_km"], " km"], "text-font": ["Noto Sans Bold"], "text-size": 11 },
          paint: { "text-color": c.tape, "text-halo-color": c.halo, "text-halo-width": 1.6 },
        },
      );
    }
    if (s.layers.isochrones) {
      sources.iso = { type: "geojson", data: { type: "FeatureCollection", features: inc.isochrones } as GeoJSON.FeatureCollection };
      layers.push(
        { id: "iso", type: "line", source: "iso", paint: { "line-color": c.ink2, "line-width": 1, "line-dasharray": [1, 2], "line-opacity": 0.8 } },
        {
          id: "iso-labels",
          type: "symbol",
          source: "iso",
          layout: { "symbol-placement": "line", "text-field": ["concat", ["to-string", ["get", "hours"]], " sa yürüme"], "text-font": ["Noto Sans Italic"], "text-size": 10 },
          paint: { "text-color": c.ink2, "text-halo-color": c.halo, "text-halo-width": 1.4 },
        },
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
          { type: "Feature", geometry: { type: "Point", coordinates: [inc.lon, inc.lat] }, properties: { kind: "ipp", label: "Son görülme" } },
          ...inc.clues.map((cl) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [cl.lon, cl.lat] }, properties: { kind: "clue", label: cl.kind } })),
          ...(inc.found_lon != null && inc.found_lat != null
            ? [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [inc.found_lon, inc.found_lat] }, properties: { kind: "found", label: "Bulunma noktası" } }]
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
      {
        id: "points-label",
        type: "symbol",
        source: "points",
        layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-offset": [0, 1.5], "text-anchor": "top" },
        paint: { "text-color": c.ink, "text-halo-color": c.halo, "text-halo-width": 1.6 },
      },
    );
  }

  if (s.area) {
    layers.push({
      id: "places",
      type: "symbol",
      source: "places",
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["case", ["==", ["get", "place"], "peak"], ["literal", ["Noto Sans Italic"]], ["literal", ["Noto Sans Regular"]]],
        "text-size": ["match", ["get", "place"], ["town", "city"], 14, "village", 12, 10.5],
        "text-variable-anchor": ["top", "bottom", "left", "right"],
        "text-radial-offset": 0.4,
      },
      paint: { "text-color": raster ? "#FFFFFF" : c.ink2, "text-halo-color": raster ? "rgba(0,0,0,.6)" : c.halo, "text-halo-width": 1.4 },
    });
  }

  sources.draft = { type: "geojson", data: s.draft ?? EMPTY };
  layers.push(
    { id: "draft-rings", type: "line", source: "draft", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": c.tape, "line-width": 1.5, "line-dasharray": [3, 2] } },
    {
      id: "draft-labels",
      type: "symbol",
      source: "draft",
      filter: ["==", ["geometry-type"], "LineString"],
      layout: { "symbol-placement": "line", "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 11 },
      paint: { "text-color": c.tape, "text-halo-color": c.halo, "text-halo-width": 1.6 },
    },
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

  return { version: 8, glyphs: GLYPHS, sources, layers };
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
  const labels = ["%25", "%50", "%75", "%95"];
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
    properties: { label: `${labels[i]}  ${km} km` },
  }));
  features.push({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: {} });
  return { type: "FeatureCollection", features };
}
