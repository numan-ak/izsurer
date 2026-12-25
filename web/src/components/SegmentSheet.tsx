import { useEffect, useMemo, useRef, useState } from "react";
import { downloadGpx, downloadKml, planDrone, type DronePlan } from "../drone";
import { api } from "../api";
import type { Feature, Incident, SegmentProps } from "../types";
import { km2, num, pct, STATUS_LABEL } from "../format";
import { L, LOCALE, tx } from "../i18n";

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
  hizli: L("Hızlı tarama", "Fast sweep"),
  orta: L("Orta", "Medium"),
  sik: L("Sık hat", "Dense lines"),
  cok_sik: L("Omuz omuza", "Shoulder to shoulder"),
};

export default function SegmentSheet({ incident, feature, presets, onClose, apply, demo, onDrone }: Props) {
  const s = feature.properties;
  const teams = useMemo(() => {
    const set = new Set<string>();
    incident.search_logs.forEach((l) => set.add(l.team));
    incident.segments.features.forEach((f) => f.properties.assigned_team && set.add(f.properties.assigned_team));
    return [...set];
  }, [incident]);
  const [team, setTeam] = useState(s.assigned_team ?? teams[0] ?? L("Ekip 1", "Team 1"));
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
    <section className="sheet" aria-label={`${L("Sektör", "Sector")} ${s.code}`}>
      <header className="sheet-head">
        <div>
          <p className="code">
            {L(`Sektör ${s.code}, ${s.rank}. sırada`, `Sector ${s.code}, rank ${s.rank}`)}
          </p>
          <h2 className="tnum">POA {pct(s.poa, 2)}</h2>
          <p className="muted">
            {L("Başlangıçta", "Initially")} {pct(s.poa_initial, 2)}, {STATUS_LABEL[s.status].toLocaleLowerCase(LOCALE)}
          </p>
        </div>
        <button className="btn btn-icon" onClick={onClose} aria-label={L("Sektör ayrıntısını kapat", "Close sector details")}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      <dl className="facts facts-tight">
        <div>
          <dt>{L("Alan", "Area")}</dt>
          <dd className="tnum">{km2(s.area_km2)}</dd>
        </div>
        <div>
          <dt>{L("Yoğunluk", "Density")}</dt>
          <dd className="tnum">{pct(s.pden, 2)} / km²</dd>
        </div>
        <div>
          <dt>{L("Arazi", "Terrain")}</dt>
          <dd>{tx(s.landcover)}</dd>
        </div>
        <div>
          <dt>{L("Tarama genişliği", "Sweep width")}</dt>
          <dd className="tnum">{num(s.sweep_width_m, 0)} m</dd>
        </div>
        <div>
          <dt>{L("Uzaklık", "Distance")}</dt>
          <dd className="tnum">{num(s.distance_km, 1)} km</dd>
        </div>
        <div>
          <dt>{L("Kümülatif POD", "Cumulative POD")}</dt>
          <dd className="tnum">{pct(s.pod_cum, 0)}</dd>
        </div>
      </dl>

      <label className="field">
        <span>{L("Ekip", "Team")}</span>
        <input list="teams" value={team} onChange={(e) => setTeam(e.target.value)} maxLength={60} />
        <datalist id="teams">
          {teams.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </label>

      <a className="btn" href={`#/kart/${incident.id}/${s.code}`} target="_blank" rel="noreferrer">
        {L("Görev kartı", "Task card")}
      </a>
      {s.status !== "arandi" && (
        <button
          className="btn"
          onClick={() => apply(api.assign(incident.id, s.code, s.assigned_team === team ? null : team), s.assigned_team === team ? L("Atama kaldırıldı", "Assignment removed") : L(`${s.code} atandı`, `${s.code} assigned`))}
          disabled={!team.trim()}
        >
          {s.assigned_team === team ? L("Atamayı kaldır", "Remove assignment") : L("Bu ekibe ata", "Assign to this team")}
        </button>
      )}

      <fieldset className="pod">
        <legend>{L("Tarama sonucu: kişi bulunamadı", "Search result: person not found")}</legend>
        <div className="pod-presets" role="radiogroup" aria-label={L("Tarama yoğunluğu", "Search density")}>
          {Object.entries(presets).map(([k, v]) => (
            <button key={k} type="button" role="radio" aria-checked={Math.abs(pod - v) < 1e-6} onClick={() => setPod(v)}>
              <span>{PRESET_LABEL[k] ?? k}</span>
              <span className="tnum">{pct(v, 0)}</span>
            </button>
          ))}
        </div>
        <label className="pod-slider">
          <span>{L("Tespit olasılığı (POD)", "Probability of detection (POD)")}</span>
          <input type="range" min={0.05} max={0.95} step={0.05} value={pod} onChange={(e) => setPod(Number(e.target.value))} />
          <output className="tnum">{pct(pod, 0)}</output>
        </label>
        <p className="hint">
          {L(
            `Kişi buradaysa bu tarama onu ${pct(pod, 0)} ihtimalle bulur. Bunun için ekibin toplam ${num(trackKm, 1)} km hat yürümesi gerekir. Beklenen getiri (POS) ${pct(pos, 2)}.`,
            `If the person is here, this search finds them with ${pct(pod, 0)} probability. The team has to walk ${num(trackKm, 1)} km of lines in total. Expected gain (POS) ${pct(pos, 2)}.`,
          )}
        </p>
        <button
          className="btn btn-primary"
          disabled={!team.trim()}
          onClick={() => apply(api.search(incident.id, team.trim(), [{ code: s.code, pod }]), L(`${s.code} tarandı olarak işlendi`, `${s.code} logged as searched`))}
        >
          {L("Taramayı işle", "Log the search")}
        </button>
        {!demo && (
          <>
            <button className="btn btn-quiet" onClick={() => fileRef.current?.click()} disabled={!team.trim()}>
              {L("GPX izi yükle", "Upload a GPX track")}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".gpx,application/gpx+xml"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) await apply(api.uploadGpx(incident.id, team.trim(), f), L("GPS izi işlendi, POD izden hesaplandı", "GPS track logged, POD computed from it"));
              }}
            />
          </>
        )}
      </fieldset>

      <details className="drone" onToggle={(e) => setShowDrone((e.target as HTMLDetailsElement).open)}>
        <summary>{L("Dron tarama planı", "Drone search plan")}</summary>
        <label className="pod-slider">
          <span>{L("Uçuş yüksekliği", "Flight altitude")}</span>
          <input type="range" min={40} max={120} step={10} value={altitude} onChange={(e) => setAltitude(Number(e.target.value))} />
          <output className="tnum">{altitude} m</output>
        </label>
        <dl className="facts facts-tight">
          <div>
            <dt>{L("Hat aralığı", "Line spacing")}</dt>
            <dd className="tnum">{num(drone.spacingM, 0)} m</dd>
          </div>
          <div>
            <dt>{L("Rota", "Route")}</dt>
            <dd className="tnum">{num(drone.lengthKm, 1)} km</dd>
          </div>
          <div>
            <dt>{L("Süre", "Time")}</dt>
            <dd className="tnum">
              {L(`${num(drone.minutes, 0)} dk, ${drone.batteries} batarya`, `${num(drone.minutes, 0)} min, ${drone.batteries} ${drone.batteries === 1 ? "battery" : "batteries"}`)}
            </dd>
          </div>
          <div>
            <dt>{L("Tahmini POD", "Estimated POD")}</dt>
            <dd className="tnum">{pct(drone.pod, 0)}</dd>
          </div>
          <div>
            <dt>{L("Kamera izi", "Camera footprint")}</dt>
            <dd className="tnum">{num(drone.footprintM, 0)} m</dd>
          </div>
          <div>
            <dt>{L("Geçiş", "Passes")}</dt>
            <dd className="tnum">{drone.legs}</dd>
          </div>
        </dl>
        <p className="hint">
          {L(
            `70° görüş açılı kamera, %20 bindirme, 8 m/sn hız. ${s.landcover} örtüsünde kişiyi görme katsayısı ${num(drone.detectionFactor, 2)} kabul edildi; ağaç altı aramada termal kamera önerilir.`,
            `Camera with a 70° field of view, 20% overlap, 8 m/s. The chance of spotting a person in ${tx(s.landcover).toLowerCase()} is taken as ${num(drone.detectionFactor, 2)}; a thermal camera is recommended under tree cover.`,
          )}
        </p>
        <div className="drone-actions">
          <button className="btn" onClick={() => downloadKml(`${incident.code}_${s.code}_dron`, drone, altitude)}>
            {L("KML indir", "Download KML")}
          </button>
          <button className="btn" onClick={() => downloadGpx(`${incident.code}_${s.code}_dron`, drone, altitude)}>
            {L("GPX indir", "Download GPX")}
          </button>
          <button
            className="btn btn-quiet"
            disabled={!team.trim()}
            onClick={() => apply(api.search(incident.id, `${team.trim()} (dron)`, [{ code: s.code, pod: Math.min(0.95, Math.round(drone.pod * 100) / 100) }]), L(`${s.code} dron taraması işlendi`, `${s.code} drone search logged`))}
          >
            {L("Dron taramasını işle", "Log the drone search")}
          </button>
        </div>
      </details>
    </section>
  );
}
