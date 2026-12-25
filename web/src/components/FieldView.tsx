import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import MapView from "../map/MapView";
import type { Layers, Theme } from "../map/style";
import type { Area, Incident } from "../types";
import { num, pct } from "../format";
import { Mark } from "./TopBar";
import { L, tx } from "../i18n";

interface Props {
  incident: Incident | null;
  area: Area | null;
  theme: Theme;
  setTheme: (t: Theme) => void;
  hillshade: [number, number][] | null;
  apply: (p: Promise<Incident>, ok?: string) => Promise<Incident | null>;
  toast: (t: string, k?: "ok" | "error") => void;
}

const LAYERS: Layers = { regions: true, heat: false, segments: true, rings: false, isochrones: false, contours: true, tracks: true };

/** Sahadaki ekip için telefon ekranı: atanan sektörler, konum, iz kaydı ve tarama bildirimi. */
export default function FieldView({ incident, area, theme, setTheme, hillshade, apply, toast }: Props) {
  const [team, setTeam] = useState(() => localStorage.getItem("izsurer-team") ?? "");
  const [selected, setSelected] = useState<string | null>(null);
  const [pos, setPos] = useState<[number, number] | null>(null);
  const [recording, setRecording] = useState(false);
  const track = useRef<[number, number][]>([]);
  const [points, setPoints] = useState(0);
  const watch = useRef<number | null>(null);
  const geoOk = "geolocation" in navigator && window.isSecureContext;

  useEffect(() => localStorage.setItem("izsurer-team", team), [team]);

  useEffect(() => {
    if (!geoOk) return;
    watch.current = navigator.geolocation.watchPosition(
      (p) => {
        const c: [number, number] = [p.coords.longitude, p.coords.latitude];
        setPos(c);
        if (recordingRef.current && p.coords.accuracy < 60) {
          track.current.push(c);
          setPoints(track.current.length);
        }
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 5000 },
    );
    return () => {
      if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    };
  }, [geoOk]);
  const recordingRef = useRef(false);
  recordingRef.current = recording;

  const mine = useMemo(() => {
    if (!incident) return [];
    const all = incident.segments.features.map((f) => f.properties).sort((a, b) => a.rank - b.rank);
    const assigned = all.filter((s) => team && s.assigned_team === team);
    return assigned.length ? assigned : all.filter((s) => s.status !== "arandi").slice(0, 5);
  }, [incident, team]);
  const hasAssigned = !!incident && mine.some((s) => s.assigned_team === team);
  const seg = incident?.segments.features.find((f) => f.properties.code === selected)?.properties;

  if (!incident) return <div className="field-loading">{L("Arama yükleniyor", "Loading the search")}</div>;

  const finishTrack = async () => {
    setRecording(false);
    const coords = track.current;
    track.current = [];
    setPoints(0);
    if (coords.length < 2) {
      toast(L("İz çok kısa, gönderilmedi", "Track too short, not sent"), "error");
      return;
    }
    await apply(api.sendTrack(incident.id, team || L("Saha ekibi", "Field team"), coords), L("İz gönderildi, taranan sektörler güncellendi", "Track sent, searched sectors updated"));
  };

  return (
    <div className="field-shell">
      <header className="field-top">
        <Mark />
        <div>
          <p className="code">{incident.code}</p>
          <p className="field-title">{tx(incident.title)}</p>
        </div>
        <button className="btn btn-icon" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={L("Görünümü değiştir", "Switch theme")}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
          </svg>
        </button>
      </header>
      <div className="field-map">
        <MapView
          theme={theme}
          basemap="topo"
          layers={LAYERS}
          area={area ? { name: area.name, hillshade } : null}
          layerUrl={api.layerUrl}
          incident={incident}
          heatUrl={api.heatUrl(incident)}
          selected={selected}
          draft={null}
          user={pos}
          bbox={area?.bbox ?? null}
          pick="none"
          onPick={() => undefined}
          onSelect={setSelected}
          fitKey={`field-${incident.id}`}
        />
      </div>
      <section className="field-sheet">
        <label className="field">
          <span>{L("Ekip adınız", "Your team name")}</span>
          <input value={team} onChange={(e) => setTeam(e.target.value)} placeholder={L("ör. Ekip 3", "e.g. Team 3")} maxLength={60} />
        </label>
        <h2>{hasAssigned ? L("Size atanan sektörler", "Sectors assigned to you") : L("Öncelikli sektörler", "Priority sectors")}</h2>
        <ul className="field-list">
          {mine.map((s) => (
            <li key={s.code}>
              <button className={selected === s.code ? "is-selected" : ""} onClick={() => setSelected(s.code)}>
                <span className="l-code">{s.code}</span>
                <span>{L(`${s.rank}. sıra`, `#${s.rank}`)}</span>
                <span className="tnum">{pct(s.poa)}</span>
                <span className="muted">{s.status === "arandi" ? L("tarandı", "searched") : `${num(s.area_km2, 2)} km²`}</span>
              </button>
            </li>
          ))}
        </ul>
        {seg && (
          <div className="field-actions">
            <p>
              {L("", "When you finish sector")} <strong>{seg.code}</strong> {L("sektörünü bitirdiğinizde tarama yoğunluğunu seçin.", "choose how densely you searched it.")}
            </p>
            <div className="pod-presets">
              {[
                [L("Hızlı", "Fast"), 0.3],
                [L("Orta", "Medium"), 0.5],
                [L("Sık", "Dense"), 0.7],
                [L("Omuz omuza", "Shoulder to shoulder"), 0.85],
              ].map(([l, v]) => (
                <button
                  key={l as string}
                  disabled={!team.trim()}
                  onClick={() => apply(api.search(incident.id, team.trim(), [{ code: seg.code, pod: v as number }]), L(`${seg.code} bildirildi`, `${seg.code} reported`))}
                >
                  <span>{l}</span>
                  <span className="tnum">{pct(v as number, 0)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="field-track">
          {geoOk ? (
            recording ? (
              <button className="btn btn-primary" onClick={finishTrack}>
                {L(`İzi bitir ve gönder (${points} nokta)`, `Finish and send the track (${points} points)`)}
              </button>
            ) : (
              <button className="btn" onClick={() => setRecording(true)} disabled={api.demo}>
                {L("GPS izi kaydet", "Record a GPS track")}
              </button>
            )
          ) : (
            <p className="hint">{L("Konum yalnızca güvenli bağlantıda (HTTPS) kullanılabilir. Taramayı yukarıdan yoğunluk seçerek bildirin.", "Location works only over a secure connection (HTTPS). Report the search by choosing a density above.")}</p>
          )}
        </div>
      </section>
    </div>
  );
}
