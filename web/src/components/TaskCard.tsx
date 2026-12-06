import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import type { Incident } from "../types";
import { coordText, km2, num, pct } from "../format";
import { Mark } from "./TopBar";

/**
 * Görev kartı: sahaya çıkan ekibe verilen A4 sayfa.
 * Sektör sınırı, çevresindeki yol, patika, dere ve eş yükselti eğrileri
 * vektör olarak çizilir; baskıda keskin kalır.
 */
type LonLat = [number, number];

interface Layers {
  lines: GeoJSON.FeatureCollection | null;
  contours: GeoJSON.FeatureCollection | null;
  water: GeoJSON.FeatureCollection | null;
}

const W = 680;
const H = 520;

function ringsOf(g: GeoJSON.Geometry): LonLat[][] {
  if (g.type === "Polygon") return g.coordinates as LonLat[][];
  if (g.type === "MultiPolygon") return (g.coordinates as LonLat[][][]).flat();
  if (g.type === "LineString") return [g.coordinates as LonLat[]];
  if (g.type === "MultiLineString") return g.coordinates as LonLat[][];
  return [];
}

export default function TaskCard({ id, code }: { id: string; code: string }) {
  const [inc, setInc] = useState<Incident | null>(null);
  const [layers, setLayers] = useState<Layers>({ lines: null, contours: null, water: null });
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = "light";
    api
      .getIncident(id)
      .then(async (i) => {
        setInc(i);
        const get = (f: string) =>
          fetch(api.layerUrl(i.area, f))
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);
        const [lines, contours, water] = await Promise.all([get("lines.geojson"), get("contours.geojson"), get("water.geojson")]);
        setLayers({ lines, contours, water });
      })
      .catch((e) => setErr(e.message));
  }, [id]);

  const seg = inc?.segments.features.find((f) => f.properties.code === code);

  const view = useMemo(() => {
    if (!seg) return null;
    const pts = ringsOf(seg.geometry).flat();
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    pts.forEach(([x, y]) => {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    });
    const lat0 = (y0 + y1) / 2;
    const kx = Math.cos((lat0 * Math.PI) / 180);
    // %30 kenar payı, sayfa oranına uydur
    let w = (x1 - x0) * kx * 1.6;
    let h = (y1 - y0) * 1.6;
    if (w / h > W / H) h = (w * H) / W;
    else w = (h * W) / H;
    const cx = ((x0 + x1) / 2) * kx;
    const cy = (y0 + y1) / 2;
    const bx0 = cx - w / 2;
    const by1 = cy + h / 2;
    const proj = ([x, y]: LonLat): [number, number] => [((x * kx - bx0) / w) * W, ((by1 - y) / h) * H];
    const inView = (ring: LonLat[]) => ring.some(([x, y]) => x * kx >= bx0 && x * kx <= bx0 + w && y <= by1 && y >= by1 - h);
    const path = (ring: LonLat[], close = false) => ring.map((p, i) => `${i ? "L" : "M"}${proj(p)[0].toFixed(1)},${proj(p)[1].toFixed(1)}`).join("") + (close ? "Z" : "");
    const metersPerPx = (w * 111320) / W;
    return { proj, inView, path, metersPerPx };
  }, [seg]);

  if (err) return <p className="card-msg">Görev kartı açılamadı: {err}</p>;
  if (!inc || !seg || !view) return <p className="card-msg">Görev kartı hazırlanıyor</p>;

  const s = seg.properties;
  const A = s.area_km2 * 1e6;
  const trackFor = (pod: number) => (-Math.log(1 - pod) * A) / s.sweep_width_m / 1000;
  const scaleM = [100, 200, 250, 500, 1000, 2000].find((m) => m / view.metersPerPx > 90) ?? 2000;
  const features = (fc: GeoJSON.FeatureCollection | null, pred?: (p: GeoJSON.GeoJsonProperties) => boolean) =>
    (fc?.features ?? []).filter((f) => !pred || pred(f.properties)).flatMap((f) => ringsOf(f.geometry)).filter(view.inView);
  const prof = inc.profile_info;
  const today = new Date().toLocaleDateString("tr-TR", { day: "2-digit", month: "long", year: "numeric" });

  return (
    <div className="card-page">
      <div className="card-tools no-print">
        <button className="btn btn-primary" onClick={() => window.print()}>
          Yazdır veya PDF kaydet
        </button>
        <button className="btn btn-quiet" onClick={() => window.close()}>
          Kapat
        </button>
      </div>
      <article className="card">
        <header className="card-head">
          <div className="card-brand">
            <Mark />
            <div>
              <p className="card-kicker">Görev kartı</p>
              <h1>
                Sektör {s.code}
                <span>{inc.code}</span>
              </h1>
            </div>
          </div>
          <dl className="card-meta">
            <div>
              <dt>Arama</dt>
              <dd>{inc.title}</dd>
            </div>
            <div>
              <dt>Ekip</dt>
              <dd>{s.assigned_team ?? "................................"}</dd>
            </div>
            <div>
              <dt>Tarih</dt>
              <dd>{today}</dd>
            </div>
          </dl>
        </header>

        <svg className="card-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Sektör ${s.code} haritası`}>
          <rect width={W} height={H} fill="#F4F6F1" />
          {features(layers.water).map((r, i) => (
            <path key={`w${i}`} d={view.path(r, true)} fill="#C9DCEA" stroke="#5B8DB8" strokeWidth={0.6} />
          ))}
          {features(layers.contours).map((r, i) => (
            <path key={`c${i}`} d={view.path(r)} fill="none" stroke="#A47A4E" strokeWidth={0.45} opacity={0.6} />
          ))}
          {inc.segments.features
            .filter((f) => f.properties.code !== s.code)
            .flatMap((f) => ringsOf(f.geometry).filter(view.inView).map((r, i) => ({ r, k: `${f.properties.code}-${i}`, c: f.properties })))
            .map(({ r, k }) => (
              <path key={k} d={view.path(r, true)} fill="none" stroke="#1B2730" strokeWidth={0.6} opacity={0.45} />
            ))}
          {ringsOf(seg.geometry).map((r, i) => (
            <path key={`s${i}`} d={view.path(r, true)} fill="rgba(229,51,109,0.08)" stroke="#E5336D" strokeWidth={2.6} />
          ))}
          {features(layers.lines, (p) => p?.kind === "stream").map((r, i) => (
            <path key={`st${i}`} d={view.path(r)} fill="none" stroke="#3F7FB5" strokeWidth={1.1} />
          ))}
          {features(layers.lines, (p) => p?.kind === "track" || p?.kind === "path").map((r, i) => (
            <path key={`p${i}`} d={view.path(r)} fill="none" stroke="#7A5A3A" strokeWidth={1.1} strokeDasharray="5 3" />
          ))}
          {features(layers.lines, (p) => p?.kind === "road").map((r, i) => (
            <path key={`r${i}`} d={view.path(r)} fill="none" stroke="#2B3035" strokeWidth={1.8} />
          ))}
          {(() => {
            const [x, y] = view.proj([inc.lon, inc.lat]);
            if (x < 0 || x > W || y < 0 || y > H) return null;
            return (
              <g>
                <circle cx={x} cy={y} r={8} fill="none" stroke="#E5336D" strokeWidth={2.2} />
                <circle cx={x} cy={y} r={2.5} fill="#E5336D" />
              </g>
            );
          })()}
          {inc.segments.features
            .filter((f) => f.properties.code !== s.code)
            .map((f) => {
              const [x, y] = view.proj([f.properties.lx, f.properties.ly]);
              if (x < 12 || x > W - 12 || y < 12 || y > H - 12) return null;
              return (
                <text key={f.properties.code} x={x} y={y} className="card-seglabel">
                  {f.properties.code}
                </text>
              );
            })}
          {(() => {
            const [x, y] = view.proj([s.lx, s.ly]);
            return (
              <text x={x} y={y} className="card-seglabel card-seglabel-main">
                {s.code}
              </text>
            );
          })()}
          <g transform={`translate(${W - 44}, 40)`}>
            <path d="M0,-22 L8,6 L0,0 L-8,6 Z" fill="#1B2730" />
            <text y={22} className="card-north">K</text>
          </g>
          <g transform={`translate(20, ${H - 22})`}>
            <rect width={scaleM / view.metersPerPx} height={5} fill="#1B2730" />
            <rect width={scaleM / view.metersPerPx / 2} height={5} fill="#F4F6F1" stroke="#1B2730" strokeWidth={0.8} />
            <text y={-6} className="card-scale">
              {scaleM >= 1000 ? `${scaleM / 1000} km` : `${scaleM} m`}
            </text>
          </g>
          <rect width={W} height={H} fill="none" stroke="#1B2730" strokeWidth={1.5} />
        </svg>
        <p className="card-legend">
          <span className="k k-seg" /> Görev sektörü <span className="k k-road" /> Yol <span className="k k-path" /> Patika veya stabilize yol
          <span className="k k-stream" /> Dere <span className="k k-ipp" /> Son görülme noktası
        </p>

        <section className="card-grid">
          <div>
            <h2>Sektör</h2>
            <dl className="card-facts">
              <div>
                <dt>Alan</dt>
                <dd>{km2(s.area_km2)}</dd>
              </div>
              <div>
                <dt>Olasılık (POA)</dt>
                <dd>{pct(s.poa, 1)}</dd>
              </div>
              <div>
                <dt>Öncelik</dt>
                <dd>{s.rank}. sıra</dd>
              </div>
              <div>
                <dt>Arazi</dt>
                <dd>{s.landcover}</dd>
              </div>
              <div>
                <dt>Merkez</dt>
                <dd>{coordText(s.lx, s.ly)}</dd>
              </div>
              <div>
                <dt>Son görülme</dt>
                <dd>{coordText(inc.lon, inc.lat)}</dd>
              </div>
            </dl>
          </div>
          <div>
            <h2>Tarama</h2>
            <dl className="card-facts">
              <div>
                <dt>Hat aralığı</dt>
                <dd>{num(s.sweep_width_m, 0)} m</dd>
              </div>
              <div>
                <dt>POD %50 için iz</dt>
                <dd>{num(trackFor(0.5), 1)} km</dd>
              </div>
              <div>
                <dt>POD %70 için iz</dt>
                <dd>{num(trackFor(0.7), 1)} km</dd>
              </div>
              <div>
                <dt>POD %85 için iz</dt>
                <dd>{num(trackFor(0.85), 1)} km</dd>
              </div>
            </dl>
            <p className="card-note">Ekip üyelerinin toplam yürüdüğü mesafe. GPS izi kaydedilirse POD otomatik hesaplanır.</p>
          </div>
        </section>

        <section className="card-grid">
          <div>
            <h2>Aranan kişi: {prof.label}</h2>
            <ul className="card-list">
              {prof.behaviour.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
          <div>
            <h2>Saha kaydı</h2>
            <dl className="card-blanks">
              <div>
                <dt>Çıkış saati</dt>
                <dd />
              </div>
              <div>
                <dt>Dönüş saati</dt>
                <dd />
              </div>
              <div>
                <dt>Telsiz kanalı</dt>
                <dd />
              </div>
              <div>
                <dt>Tahmini POD</dt>
                <dd />
              </div>
            </dl>
          </div>
        </section>

        <section className="card-findings">
          <h2>Bulgular ve ipuçları</h2>
          <div className="card-lines" />
        </section>

        <footer className="card-foot">
          <span>İzsürer arama planlama sistemi</span>
          <span>Ekip lideri imzası ........................................</span>
        </footer>
      </article>
    </div>
  );
}
