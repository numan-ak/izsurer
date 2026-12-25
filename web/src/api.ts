import { recompute } from "./bayes";
import type { Incident, IncidentStatus, IncidentSummary, Meta, NewIncident, TrackResult } from "./types";
import { L, tx } from "./i18n";

declare const __DEMO__: boolean;
export const IS_DEMO: boolean = __DEMO__;

export interface Api {
  demo: boolean;
  meta(): Promise<Meta>;
  listIncidents(): Promise<IncidentSummary[]>;
  getIncident(id: string): Promise<Incident>;
  createIncident(body: NewIncident): Promise<Incident>;
  deleteIncident(id: string): Promise<void>;
  search(id: string, team: string, items: { code: string; pod: number }[], note?: string): Promise<Incident>;
  undo(id: string, logId: number): Promise<Incident>;
  assign(id: string, code: string, team: string | null): Promise<Incident>;
  addClue(id: string, lon: number, lat: number, kind: string, note?: string): Promise<Incident>;
  patch(id: string, body: { status?: IncidentStatus; found_lon?: number; found_lat?: number; notes?: string }): Promise<Incident>;
  uploadGpx(id: string, team: string, file: File): Promise<Incident & { track_result: TrackResult }>;
  sendTrack(id: string, team: string, coords: [number, number][]): Promise<Incident & { track_result: TrackResult }>;
  heatUrl(inc: Incident): string;
  tifUrl(inc: Incident): string | null;
  layerUrl(area: string, file: string): string;
  subscribe(id: string, onChange: () => void): () => void;
  reset?(): void;
}

export class ApiError extends Error {}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`;
    try {
      const j = await r.json();
      if (j.detail) msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch {
      /* gövde JSON değil */
    }
    throw new ApiError(tx(msg));
  }
  if (r.status === 204) return undefined as T;
  return r.json();
}

const json = (body: unknown, method = "POST"): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

class LiveApi implements Api {
  demo = false;
  meta = () => req<Meta>("/api/meta");
  listIncidents = () => req<IncidentSummary[]>("/api/incidents");
  getIncident = (id: string) => req<Incident>(`/api/incidents/${id}`);
  createIncident = (body: NewIncident) => req<Incident>("/api/incidents", json(body));
  deleteIncident = (id: string) => req<void>(`/api/incidents/${id}`, { method: "DELETE" });
  search = (id: string, team: string, items: { code: string; pod: number }[], note?: string) =>
    req<Incident>(`/api/incidents/${id}/searches`, json({ team, items, note }));
  undo = (id: string, logId: number) => req<Incident>(`/api/incidents/${id}/searches/${logId}`, { method: "DELETE" });
  assign = (id: string, code: string, team: string | null) => req<Incident>(`/api/incidents/${id}/assign`, json({ code, team }));
  addClue = (id: string, lon: number, lat: number, kind: string, note?: string) =>
    req<Incident>(`/api/incidents/${id}/clues`, json({ lon, lat, kind, note }));
  patch = (id: string, body: object) => req<Incident>(`/api/incidents/${id}`, json(body, "PATCH"));
  uploadGpx = (id: string, team: string, file: File) => {
    const fd = new FormData();
    fd.append("team", team);
    fd.append("file", file);
    return req<Incident & { track_result: TrackResult }>(`/api/incidents/${id}/tracks/gpx`, { method: "POST", body: fd });
  };
  sendTrack = (id: string, team: string, coords: [number, number][]) =>
    req<Incident & { track_result: TrackResult }>(
      `/api/incidents/${id}/tracks`,
      json({ team, geometry: { type: "LineString", coordinates: coords } }),
    );
  heatUrl = (inc: Incident) => `/api/incidents/${inc.id}/heat.png`;
  tifUrl = (inc: Incident) => `/api/incidents/${inc.id}/probability.tif`;
  layerUrl = (area: string, file: string) => `/api/areas/${area}/${file}`;
  subscribe(id: string, onChange: () => void) {
    const es = new EventSource(`/api/incidents/${id}/stream`);
    es.onmessage = () => onChange();
    return () => es.close();
  }
}

/** GitHub Pages demosu: önceden hesaplanmış senaryolar, durum tarayıcıda saklanır. */
class DemoApi implements Api {
  demo = true;
  private base = "./demo";
  private metaCache: Meta | null = null;
  private key = (id: string) => `izsurer-demo-${id}`;
  private listeners = new Map<string, Set<() => void>>();

  async meta() {
    this.metaCache ??= await req<Meta>(`${this.base}/meta.json`);
    return this.metaCache;
  }
  async listIncidents() {
    const m = await this.meta();
    return Promise.all(
      (m.incidents ?? []).map(async (s) => {
        const inc = await this.getIncident(s.id);
        return {
          ...s,
          status: inc.status,
          row_poa: inc.row_poa,
          searched: inc.segments.features.filter((f) => f.properties.status === "arandi").length,
        };
      }),
    );
  }
  async getIncident(id: string) {
    const saved = localStorage.getItem(this.key(id));
    if (saved) {
      try {
        return JSON.parse(saved) as Incident;
      } catch {
        localStorage.removeItem(this.key(id));
      }
    }
    return req<Incident>(`${this.base}/incidents/${id}.json`);
  }
  private save(inc: Incident) {
    const next = recompute(inc);
    next.updated_at = new Date().toISOString();
    try {
      localStorage.setItem(this.key(inc.id), JSON.stringify(next));
    } catch {
      /* depolama dolu veya kapalı: durum yalnızca bu oturumda kalır */
    }
    this.listeners.get(inc.id)?.forEach((f) => f());
    return next;
  }
  private log(inc: Incident, kind: string, message: string) {
    inc.events = [{ id: Date.now() + Math.random(), kind, message, created_at: new Date().toISOString() }, ...inc.events];
  }
  async createIncident(): Promise<Incident> {
    throw new ApiError(L("Demo sürümünde yeni arama planı hesaplanamaz. Kendi noktanız için yerel kurulumu çalıştırın.", "The demo cannot compute a new search plan. Run the local setup for your own point."));
  }
  async deleteIncident(id: string) {
    localStorage.removeItem(this.key(id));
  }
  async search(id: string, team: string, items: { code: string; pod: number }[]) {
    const inc = await this.getIncident(id);
    const now = new Date().toISOString();
    items.forEach((it, i) =>
      inc.search_logs.unshift({ id: Date.now() + i, code: it.code, team, pod: it.pod, method: "tahmini", track_length_m: null, coverage: null, note: null, created_at: now }),
    );
    this.log(inc, "tarama", `${team}: ${items.map((i) => `${i.code} (POD %${Math.round(i.pod * 100)})`).join(", ")} tarandı, kişi bulunamadı`);
    return this.save(inc);
  }
  async undo(id: string, logId: number) {
    const inc = await this.getIncident(id);
    const log = inc.search_logs.find((l) => l.id === logId);
    inc.search_logs = inc.search_logs.filter((l) => l.id !== logId);
    if (log) this.log(inc, "geri_al", `${log.team} ekibinin ${log.code} taraması geri alındı`);
    return this.save(inc);
  }
  async assign(id: string, code: string, team: string | null) {
    const inc = await this.getIncident(id);
    const f = inc.segments.features.find((x) => x.properties.code === code);
    if (f) {
      f.properties.assigned_team = team;
      if (f.properties.status !== "arandi") f.properties.status = team ? "atandi" : "bekliyor";
    }
    this.log(inc, "atama", team ? `${code} sektörü atandı: ${team}` : `${code} sektörünün ataması kaldırıldı`);
    return this.save(inc);
  }
  async addClue(id: string, lon: number, lat: number, kind: string, note?: string) {
    const inc = await this.getIncident(id);
    inc.clues = [...inc.clues, { id: Date.now(), kind, note: note ?? null, lon, lat, created_at: new Date().toISOString() }];
    this.log(inc, "ipucu", `Yeni ipucu: ${kind}${note ? `, ${note}` : ""}`);
    return this.save(inc);
  }
  async patch(id: string, body: { status?: IncidentStatus; found_lon?: number; found_lat?: number }) {
    const inc = await this.getIncident(id);
    if (body.status) {
      inc.status = body.status;
      this.log(inc, "durum", `Olay durumu: ${body.status}`);
    }
    if (body.found_lon !== undefined && body.found_lat !== undefined) {
      inc.found_lon = body.found_lon;
      inc.found_lat = body.found_lat;
      this.log(inc, "bulundu", "Bulunma noktası işaretlendi");
    }
    return this.save(inc);
  }
  async uploadGpx(): Promise<Incident & { track_result: TrackResult }> {
    throw new ApiError(L("GPS izinden POD hesabı PostGIS gerektirir; demo sürümünde tahmini POD kullanın.", "Computing POD from a GPS track needs PostGIS; use an estimated POD in the demo."));
  }
  async sendTrack(): Promise<Incident & { track_result: TrackResult }> {
    throw new ApiError(L("GPS izinden POD hesabı PostGIS gerektirir; demo sürümünde tahmini POD kullanın.", "Computing POD from a GPS track needs PostGIS; use an estimated POD in the demo."));
  }
  heatUrl = (inc: Incident) => `${this.base}/incidents/${inc.id}.png`;
  tifUrl = () => null;
  layerUrl = (area: string, file: string) => `${this.base}/areas/${area}/${file}`;
  subscribe(id: string, onChange: () => void) {
    const set = this.listeners.get(id) ?? new Set();
    set.add(onChange);
    this.listeners.set(id, set);
    return () => set.delete(onChange);
  }
  reset() {
    Object.keys(localStorage)
      .filter((k) => k.startsWith("izsurer-demo-"))
      .forEach((k) => localStorage.removeItem(k));
  }
}

export const api: Api = IS_DEMO ? new DemoApi() : new LiveApi();
