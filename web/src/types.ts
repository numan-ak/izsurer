export type ProfileKey = "demans" | "toplayici" | "yuruyuscu" | "cocuk" | string;

export interface Profile {
  key: ProfileKey;
  label: string;
  short: string;
  distance_km: { q25: number; q50: number; q75: number; q95: number };
  source: string;
  is_proxy: boolean;
  speed_factor: number;
  behaviour: string[];
}

export interface Scenario {
  id: string;
  title: string;
  lon: number;
  lat: number;
  profile: ProfileKey;
  elapsed_h?: number | null;
  note?: string;
}

export interface Area {
  name: string;
  title: string;
  bbox: [number, number, number, number];
  synthetic: boolean;
  scenarios: Scenario[];
}

export interface Meta {
  version: string;
  demo?: boolean;
  profiles: Profile[];
  areas: Area[];
  pod_presets: Record<string, number>;
  incidents?: IncidentSummary[];
}

export interface IncidentSummary {
  id: string;
  code: string;
  title: string;
  area: string;
  profile: ProfileKey;
  status: IncidentStatus;
  lon: number;
  lat: number;
  row_poa: number;
  segments: number;
  searched: number;
  created_at: string | null;
}

export type IncidentStatus = "aktif" | "bulundu" | "askida" | "kapandi";
export type SegmentStatus = "bekliyor" | "atandi" | "arandi";

export interface SegmentProps {
  code: string;
  area_km2: number;
  poa_initial: number;
  poa: number;
  pod_cum: number;
  pden: number;
  rank: number;
  landcover: string;
  sweep_width_m: number;
  distance_km: number;
  status: SegmentStatus;
  assigned_team: string | null;
  lx: number;
  ly: number;
}

export interface Feature<P, G = GeoJSON.Geometry> {
  type: "Feature";
  geometry: G;
  properties: P;
}

export interface SearchLog {
  id: number;
  code: string;
  team: string;
  pod: number;
  method: "tahmini" | "iz";
  track_length_m: number | null;
  coverage: number | null;
  note: string | null;
  created_at: string;
}

export interface EventItem {
  id: number;
  kind: string;
  message: string;
  created_at: string;
}

export interface Clue {
  id: number;
  kind: string;
  note: string | null;
  lon: number;
  lat: number;
  created_at: string;
}

export interface Track {
  id: number;
  team: string;
  length_m: number;
  created_at: string;
  geometry: GeoJSON.MultiLineString;
}

export interface Incident {
  id: string;
  code: string;
  title: string;
  area: string;
  profile: ProfileKey;
  profile_info: Profile;
  elapsed_h: number | null;
  status: IncidentStatus;
  row_initial: number;
  row_poa: number;
  resolution_m: number;
  heat_corners: [number, number][];
  rings: Feature<{ label: string; radius_km: number }, GeoJSON.LineString>[];
  isochrones: Feature<{ hours: number }, GeoJSON.LineString>[];
  stats: { timing_s?: { total: number }; band_coverage?: number[] };
  regions?: {
    bands: GeoJSON.FeatureCollection;
    lines: GeoJSON.FeatureCollection;
    labels: { p: number; lon: number; lat: number }[];
    inside: number;
  };
  notes: string | null;
  lon: number;
  lat: number;
  found_lon?: number | null;
  found_lat?: number | null;
  segments: { type: "FeatureCollection"; features: Feature<SegmentProps, GeoJSON.Polygon | GeoJSON.MultiPolygon>[] };
  search_logs: SearchLog[];
  tracks: Track[];
  clues: Clue[];
  events: EventItem[];
  created_at?: string;
  updated_at?: string;
}

export interface NewIncident {
  area: string;
  lon: number;
  lat: number;
  profile: ProfileKey;
  elapsed_h: number | null;
  title?: string;
}

export interface TrackResult {
  length_m: number;
  segments: { code: string; length_m: number; coverage: number; pod: number }[];
}
