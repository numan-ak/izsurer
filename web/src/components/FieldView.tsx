import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import MapView from "../map/MapView";
import type { Layers, Theme } from "../map/style";
import type { Area, Incident } from "../types";
import { num, pct } from "../format";
import { Mark } from "./TopBar";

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

  if (!incident) return <div className="field-loading">Arama yükleniyor</div>;

  const finishTrack = async () => {
    setRecording(false);
    const coords = track.current;
    track.current = [];
    setPoints(0);
    if (coords.length < 2) {
      toast("İz çok kısa, gönderilmedi", "error");
      return;
    }
    await apply(api.sendTrack(incident.id, team || "Saha ekibi", coords), "İz gönderildi, taranan sektörler güncellendi");
  };

  return (
    <div className="field-shell">
      <header className="field-top">
        <Mark />
        <div>
          <p className="code">{incident.code}</p>
          <p className="field-title">{incident.title}</p>
        </div>
        <button className="btn btn-icon" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label="Görünümü değiştir">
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
          <span>Ekip adınız</span>
          <input value={team} onChange={(e) => setTeam(e.target.value)} placeholder="ör. Ekip 3" maxLength={60} />
        </label>
        <h2>{hasAssigned ? "Size atanan sektörler" : "Öncelikli sektörler"}</h2>
        <ul className="field-list">
          {mine.map((s) => (
            <li key={s.code}>
              <button className={selected === s.code ? "is-selected" : ""} onClick={() => setSelected(s.code)}>
                <span className="l-code">{s.code}</span>
                <span>{s.rank}. sıra</span>
                <span className="tnum">{pct(s.poa)}</span>
                <span className="muted">{s.status === "arandi" ? "tarandı" : `${num(s.area_km2, 2)} km²`}</span>
              </button>
            </li>
          ))}
        </ul>
        {seg && (
          <div className="field-actions">
            <p>
              <strong>{seg.code}</strong> sektörünü bitirdiğinizde tarama yoğunluğunu seçin.
            </p>
            <div className="pod-presets">
              {[
                ["Hızlı", 0.3],
                ["Orta", 0.5],
                ["Sık", 0.7],
                ["Omuz omuza", 0.85],
              ].map(([l, v]) => (
                <button
                  key={l as string}
                  disabled={!team.trim()}
                  onClick={() => apply(api.search(incident.id, team.trim(), [{ code: seg.code, pod: v as number }]), `${seg.code} bildirildi`)}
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
                İzi bitir ve gönder ({points} nokta)
              </button>
            ) : (
              <button className="btn" onClick={() => setRecording(true)} disabled={api.demo}>
                GPS izi kaydet
              </button>
            )
          ) : (
            <p className="hint">Konum yalnızca güvenli bağlantıda (HTTPS) kullanılabilir. Taramayı yukarıdan yoğunluk seçerek bildirin.</p>
          )}
        </div>
      </section>
    </div>
  );
}
