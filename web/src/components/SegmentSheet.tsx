import { useEffect, useMemo, useRef, useState } from "react";
import { downloadGpx, downloadKml, planDrone, type DronePlan } from "../drone";
import { api } from "../api";
import type { Feature, Incident, SegmentProps } from "../types";
import { km2, num, pct, STATUS_LABEL } from "../format";

interface Props {
  incident: Incident;
  feature: Feature<SegmentProps>;
  presets: Record<string, number>;
  onClose: () => void;
  apply: (p: Promise<Incident>, ok?: string) => Promise<Incident | null>;
  demo: boolean;
  onDrone: (plan: DronePlan | null) => void;
}

const PRESET_LABEL: Record<string, string> = {
  hizli: "Hızlı tarama",
  orta: "Orta",
  sik: "Sık hat",
  cok_sik: "Omuz omuza",
};

export default function SegmentSheet({ incident, feature, presets, onClose, apply, demo, onDrone }: Props) {
  const s = feature.properties;
  const teams = useMemo(() => {
    const set = new Set<string>();
    incident.search_logs.forEach((l) => set.add(l.team));
    incident.segments.features.forEach((f) => f.properties.assigned_team && set.add(f.properties.assigned_team));
    return [...set];
  }, [incident]);
  const [team, setTeam] = useState(s.assigned_team ?? teams[0] ?? "Ekip 1");
  const [pod, setPod] = useState(presets.orta ?? 0.5);
  const fileRef = useRef<HTMLInputElement>(null);
  const pos = s.poa * pod;
  const [altitude, setAltitude] = useState(60);
  const [showDrone, setShowDrone] = useState(false);
  const drone = useMemo(
    () => planDrone(feature.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon, s.area_km2, { altitudeM: altitude, landcover: s.landcover }),
    [feature, altitude, s.area_km2, s.landcover],
  );
  useEffect(() => {
    onDrone(showDrone ? drone : null);
  }, [showDrone, drone]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDrone(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Koopman tersinden gereken iz uzunluğu: L = -ln(1 - POD) · A / W
  const trackKm = (-Math.log(1 - pod) * s.area_km2 * 1e6) / s.sweep_width_m / 1000;

  return (
    <section className="sheet" aria-label={`Sektör ${s.code}`}>
      <header className="sheet-head">
        <div>
          <p className="code">
            Sektör {s.code}, {s.rank}. sırada
          </p>
          <h2 className="tnum">POA {pct(s.poa, 2)}</h2>
          <p className="muted">
            Başlangıçta {pct(s.poa_initial, 2)}, {STATUS_LABEL[s.status].toLocaleLowerCase("tr")}
          </p>
        </div>
        <button className="btn btn-icon" onClick={onClose} aria-label="Sektör ayrıntısını kapat">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      <dl className="facts facts-tight">
        <div>
          <dt>Alan</dt>
          <dd className="tnum">{km2(s.area_km2)}</dd>
        </div>
        <div>
          <dt>Yoğunluk</dt>
          <dd className="tnum">{pct(s.pden, 2)} / km²</dd>
        </div>
        <div>
          <dt>Arazi</dt>
          <dd>{s.landcover}</dd>
        </div>
        <div>
          <dt>Tarama genişliği</dt>
          <dd className="tnum">{num(s.sweep_width_m, 0)} m</dd>
        </div>
        <div>
          <dt>Uzaklık</dt>
          <dd className="tnum">{num(s.distance_km, 1)} km</dd>
        </div>
        <div>
          <dt>Kümülatif POD</dt>
          <dd className="tnum">{pct(s.pod_cum, 0)}</dd>
        </div>
      </dl>

      <label className="field">
        <span>Ekip</span>
        <input list="teams" value={team} onChange={(e) => setTeam(e.target.value)} maxLength={60} />
        <datalist id="teams">
          {teams.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </label>

      <a className="btn" href={`#/kart/${incident.id}/${s.code}`} target="_blank" rel="noreferrer">
        Görev kartı
      </a>
      {s.status !== "arandi" && (
        <button
          className="btn"
          onClick={() => apply(api.assign(incident.id, s.code, s.assigned_team === team ? null : team), s.assigned_team === team ? "Atama kaldırıldı" : `${s.code} atandı`)}
          disabled={!team.trim()}
        >
          {s.assigned_team === team ? "Atamayı kaldır" : "Bu ekibe ata"}
        </button>
      )}

      <fieldset className="pod">
        <legend>Tarama sonucu: kişi bulunamadı</legend>
        <div className="pod-presets" role="radiogroup" aria-label="Tarama yoğunluğu">
          {Object.entries(presets).map(([k, v]) => (
            <button key={k} type="button" role="radio" aria-checked={Math.abs(pod - v) < 1e-6} onClick={() => setPod(v)}>
              <span>{PRESET_LABEL[k] ?? k}</span>
              <span className="tnum">{pct(v, 0)}</span>
            </button>
          ))}
        </div>
        <label className="pod-slider">
          <span>Tespit olasılığı (POD)</span>
          <input type="range" min={0.05} max={0.95} step={0.05} value={pod} onChange={(e) => setPod(Number(e.target.value))} />
          <output className="tnum">{pct(pod, 0)}</output>
        </label>
        <p className="hint">
          Kişi buradaysa bu tarama onu {pct(pod, 0)} ihtimalle bulur. Bunun için ekibin toplam {num(trackKm, 1)} km hat
          yürümesi gerekir. Beklenen getiri (POS) {pct(pos, 2)}.
        </p>
        <button
          className="btn btn-primary"
          disabled={!team.trim()}
          onClick={() => apply(api.search(incident.id, team.trim(), [{ code: s.code, pod }]), `${s.code} tarandı olarak işlendi`)}
        >
          Taramayı işle
        </button>
        {!demo && (
          <>
            <button className="btn btn-quiet" onClick={() => fileRef.current?.click()} disabled={!team.trim()}>
              GPX izi yükle
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".gpx,application/gpx+xml"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) await apply(api.uploadGpx(incident.id, team.trim(), f), "GPS izi işlendi, POD izden hesaplandı");
              }}
            />
          </>
        )}
      </fieldset>

      <details className="drone" onToggle={(e) => setShowDrone((e.target as HTMLDetailsElement).open)}>
        <summary>Dron tarama planı</summary>
        <label className="pod-slider">
          <span>Uçuş yüksekliği</span>
          <input type="range" min={40} max={120} step={10} value={altitude} onChange={(e) => setAltitude(Number(e.target.value))} />
          <output className="tnum">{altitude} m</output>
        </label>
        <dl className="facts facts-tight">
          <div>
            <dt>Hat aralığı</dt>
            <dd className="tnum">{num(drone.spacingM, 0)} m</dd>
          </div>
          <div>
            <dt>Rota</dt>
            <dd className="tnum">{num(drone.lengthKm, 1)} km</dd>
          </div>
          <div>
            <dt>Süre</dt>
            <dd className="tnum">
              {num(drone.minutes, 0)} dk, {drone.batteries} batarya
            </dd>
          </div>
          <div>
            <dt>Tahmini POD</dt>
            <dd className="tnum">{pct(drone.pod, 0)}</dd>
          </div>
          <div>
            <dt>Kamera izi</dt>
            <dd className="tnum">{num(drone.footprintM, 0)} m</dd>
          </div>
          <div>
            <dt>Geçiş</dt>
            <dd className="tnum">{drone.legs}</dd>
          </div>
        </dl>
        <p className="hint">
          70° görüş açılı kamera, %20 bindirme, 8 m/sn hız. {s.landcover} örtüsünde kişiyi görme katsayısı {num(drone.detectionFactor, 2)} kabul
          edildi; ağaç altı aramada termal kamera önerilir.
        </p>
        <div className="drone-actions">
          <button className="btn" onClick={() => downloadKml(`${incident.code}_${s.code}_dron`, drone, altitude)}>
            KML indir
          </button>
          <button className="btn" onClick={() => downloadGpx(`${incident.code}_${s.code}_dron`, drone, altitude)}>
            GPX indir
          </button>
          <button
            className="btn btn-quiet"
            disabled={!team.trim()}
            onClick={() => apply(api.search(incident.id, `${team.trim()} (dron)`, [{ code: s.code, pod: Math.min(0.95, Math.round(drone.pod * 100) / 100) }]), `${s.code} dron taraması işlendi`)}
          >
            Dron taramasını işle
          </button>
        </div>
      </details>
    </section>
  );
}
