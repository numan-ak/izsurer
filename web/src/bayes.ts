import type { Incident, SegmentStatus } from "./types";

/**
 * Tarayıcı tarafı Bayes yeniden hesabı (demo modu).
 * Sunucudaki izsurer.recompute() fonksiyonunun birebir karşılığıdır:
 *   kaçırma_i = Π (1 - POD_ik)
 *   POA_i = POA0_i · kaçırma_i / (ROW0 + Σ POA0_j · kaçırma_j)
 */
export function recompute(inc: Incident): Incident {
  const miss = new Map<string, number>();
  for (const log of inc.search_logs) {
    miss.set(log.code, (miss.get(log.code) ?? 1) * (1 - log.pod));
  }
  let denom = inc.row_initial;
  for (const f of inc.segments.features) {
    const m = miss.get(f.properties.code) ?? 1;
    denom += f.properties.poa_initial * m;
  }
  const features = inc.segments.features.map((f) => {
    const p = f.properties;
    const m = miss.get(p.code);
    const poa = (p.poa_initial * (m ?? 1)) / denom;
    const status: SegmentStatus = m !== undefined ? "arandi" : p.status === "arandi" ? "bekliyor" : p.status;
    return {
      ...f,
      properties: { ...p, poa, pod_cum: 1 - (m ?? 1), pden: poa / p.area_km2, status, assigned_team: m !== undefined ? null : p.assigned_team },
    };
  });
  const ranked = [...features].sort((a, b) => b.properties.pden - a.properties.pden);
  ranked.forEach((f, i) => (f.properties.rank = i + 1));
  return { ...inc, row_poa: inc.row_initial / denom, segments: { ...inc.segments, features } };
}

/** Koopman: POD = 1 - e^(-W·L/A) */
export function podFromCoverage(sweepWidthM: number, lengthM: number, areaKm2: number): number {
  return Math.min(0.99, 1 - Math.exp(-(sweepWidthM * lengthM) / (areaKm2 * 1e6)));
}
