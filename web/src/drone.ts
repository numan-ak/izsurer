import { L } from "./i18n";
/**
 * Dron tarama planı: sektörü kaplayan "çim biçme" (lawnmower) uçuş rotası.
 *
 * Kamera izi genişliği  F = 2 · h · tan(HFOV / 2)
 * Hat aralığı           S = F · (1 − bindirme)
 * Etkin tespit genişliği W = F · k_arazi   (ağaç örtüsü kişiyi gizler)
 * POD                   = 1 − exp(−W · L / A)   (Koopman)
 *
 * Rota sektörün ana ekseni boyunca çizilir; böylece dönüş sayısı azalır.
 */
type LonLat = [number, number];

export interface DroneOptions {
  altitudeM: number;
  hfovDeg?: number;
  overlap?: number;
  speedMs?: number;
  batteryMin?: number;
  turnS?: number;
  landcover?: string;
}

export interface DronePlan {
  path: LonLat[];
  lengthKm: number;
  footprintM: number;
  spacingM: number;
  legs: number;
  minutes: number;
  batteries: number;
  pod: number;
  detectionFactor: number;
}

const DETECTION: Record<string, number> = {
  Ağaçlık: 0.3,
  Çalılık: 0.55,
  Çayır: 0.85,
  "Tarım alanı": 0.8,
  "Yapılaşmış alan": 0.5,
  "Çıplak alan": 0.9,
  "Sulak alan": 0.7,
};

function outerRing(g: GeoJSON.Polygon | GeoJSON.MultiPolygon): LonLat[][] {
  if (g.type === "Polygon") return g.coordinates as LonLat[][];
  // en büyük parça
  let best = g.coordinates[0] as LonLat[][];
  let bestN = 0;
  for (const p of g.coordinates as LonLat[][][]) {
    if (p[0].length > bestN) {
      best = p;
      bestN = p[0].length;
    }
  }
  return best;
}

export function planDrone(geom: GeoJSON.Polygon | GeoJSON.MultiPolygon, areaKm2: number, o: DroneOptions): DronePlan {
  const hfov = ((o.hfovDeg ?? 70) * Math.PI) / 180;
  const overlap = o.overlap ?? 0.2;
  const speed = o.speedMs ?? 8;
  const battery = o.batteryMin ?? 22;
  const turnS = o.turnS ?? 8;
  const rings = outerRing(geom);

  const pts = rings[0];
  const lon0 = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const lat0 = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110574;
  const toXY = (p: LonLat): [number, number] => [(p[0] - lon0) * kx, (p[1] - lat0) * ky];
  const toLL = (x: number, y: number): LonLat => [lon0 + x / kx, lat0 + y / ky];

  // ana eksen (PCA)
  const xy = pts.map(toXY);
  const mx = xy.reduce((a, p) => a + p[0], 0) / xy.length;
  const my = xy.reduce((a, p) => a + p[1], 0) / xy.length;
  let sxx = 0,
    syy = 0,
    sxy = 0;
  xy.forEach(([x, y]) => {
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
    sxy += (x - mx) * (y - my);
  });
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const cos = Math.cos(-theta);
  const sin = Math.sin(-theta);
  const rot = ([x, y]: [number, number]): [number, number] => [x * cos - y * sin, x * sin + y * cos];
  const unrot = (x: number, y: number): [number, number] => [x * cos + y * sin, -x * sin + y * cos];
  const rr = rings.map((r) => r.map((p) => rot(toXY(p))));

  const footprint = 2 * o.altitudeM * Math.tan(hfov / 2);
  const spacing = footprint * (1 - overlap);
  const ys = rr[0].map((p) => p[1]);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);

  const path: LonLat[] = [];
  let inside = 0;
  let legs = 0;
  let row = 0;
  for (let y = y0 + spacing / 2; y < y1; y += spacing, row++) {
    const xs: number[] = [];
    for (const ring of rr) {
      for (let i = 0; i < ring.length - 1; i++) {
        const [ax, ay] = ring[i];
        const [bx, by] = ring[i + 1];
        if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    }
    xs.sort((a, b) => a - b);
    const segs: [number, number][] = [];
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > spacing * 0.3) segs.push([xs[i], xs[i + 1]]);
    if (!segs.length) continue;
    const ordered = row % 2 === 0 ? segs : segs.map(([a, b]) => [b, a] as [number, number]).reverse();
    for (const [a, b] of ordered) {
      path.push(toLL(...unrot(a, y)), toLL(...unrot(b, y)));
      inside += Math.abs(b - a);
      legs++;
    }
  }

  let length = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = toXY(path[i - 1]);
    const [bx, by] = toXY(path[i]);
    length += Math.hypot(bx - ax, by - ay);
  }
  const k = DETECTION[o.landcover ?? ""] ?? 0.5;
  const W = footprint * k;
  const pod = Math.min(0.99, 1 - Math.exp(-(W * inside) / (areaKm2 * 1e6)));
  const minutes = (length / speed + legs * turnS) / 60;
  return {
    path,
    lengthKm: length / 1000,
    footprintM: footprint,
    spacingM: spacing,
    legs,
    minutes,
    batteries: Math.max(1, Math.ceil(minutes / battery)),
    pod,
    detectionFactor: k,
  };
}

function download(name: string, mime: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadKml(name: string, plan: DronePlan, altitudeM: number) {
  const coords = plan.path.map(([x, y]) => `${x.toFixed(7)},${y.toFixed(7)},${altitudeM}`).join(" ");
  download(
    `${name}.kml`,
    "application/vnd.google-earth.kml+xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${name}</name>
<Placemark><name>${name} ${L("dron rotası", "drone route")}</name><LineString><altitudeMode>relativeToGround</altitudeMode><coordinates>${coords}</coordinates></LineString></Placemark>
</Document></kml>`,
  );
}

export function downloadGpx(name: string, plan: DronePlan, altitudeM: number) {
  const pts = plan.path.map(([x, y]) => `<rtept lat="${y.toFixed(7)}" lon="${x.toFixed(7)}"><ele>${altitudeM}</ele></rtept>`).join("");
  download(
    `${name}.gpx`,
    "application/gpx+xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Izsurer" xmlns="http://www.topografix.com/GPX/1/1"><rte><name>${name}</name>${pts}</rte></gpx>`,
  );
}
