import type { Area, Incident, IncidentSummary, Meta } from "../types";
import type { Basemap, Theme } from "../map/style";
import { STATUS_LABEL } from "../format";

interface Props {
  meta: Meta | null;
  area: Area | null;
  setArea: (name: string) => void;
  incidents: IncidentSummary[];
  current: Incident | null;
  openIncident: (id: string | null) => void;
  onNew: () => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  basemap: Basemap;
  setBasemap: (b: Basemap) => void;
  onResetDemo?: () => void;
}

export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 40 40" aria-hidden="true">
      <path d="M5 30c5-8 10-8 15-3s10 5 15-5" />
      <path d="M5 21c5-8 10-8 15-3s10 5 15-5" opacity=".5" />
      <circle cx="26" cy="15" r="5.5" className="mark-ring" />
      <circle cx="26" cy="15" r="1.6" className="mark-dot" />
    </svg>
  );
}

export default function TopBar(p: Props) {
  return (
    <header className="topbar">
      <a className="brand" href="#/" onClick={() => p.openIncident(null)}>
        <Mark />
        <span className="brand-name">İzsürer</span>
      </a>

      {p.meta && p.meta.areas.length > 1 ? (
        <label className="field-inline">
          <span className="sr-only">Çalışma alanı</span>
          <select value={p.area?.name ?? ""} onChange={(e) => p.setArea(e.target.value)}>
            {p.meta.areas.map((a) => (
              <option key={a.name} value={a.name}>
                {a.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <span className="area-title">{p.area?.title}</span>
      )}

      <label className="field-inline incident-switch">
        <span className="sr-only">Arama</span>
        <select value={p.current?.id ?? ""} onChange={(e) => p.openIncident(e.target.value || null)}>
          <option value="">{p.incidents.length ? "Arama seçin" : "Kayıtlı arama yok"}</option>
          {p.incidents.map((i) => (
            <option key={i.id} value={i.id}>
              {i.code}, {i.title} ({STATUS_LABEL[i.status]})
            </option>
          ))}
        </select>
      </label>

      <div className="topbar-actions">
        {p.meta?.demo && (
          <span className="demo-badge" title="Senaryolar önceden hesaplandı. Taramalar tarayıcınızda saklanır.">
            Demo
          </span>
        )}
        {p.onResetDemo && (
          <button className="btn btn-quiet" onClick={p.onResetDemo}>
            Demoyu sıfırla
          </button>
        )}
        <div className="segmented" role="group" aria-label="Altlık">
          {(
            [
              ["topo", "Topoğrafya"],
              ["uydu", "Uydu"],
              ["osm", "Sokak"],
            ] as const
          ).map(([k, label]) => (
            <button key={k} aria-pressed={p.basemap === k} onClick={() => p.setBasemap(k)}>
              {label}
            </button>
          ))}
        </div>
        <button
          className="btn btn-icon"
          onClick={() => p.setTheme(p.theme === "dark" ? "light" : "dark")}
          aria-label={p.theme === "dark" ? "Gündüz görünümüne geç" : "Gece görünümüne geç"}
          title={p.theme === "dark" ? "Gündüz görünümü" : "Gece görünümü"}
        >
          {p.theme === "dark" ? (
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></svg>
          )}
        </button>
        <button className="btn btn-primary" onClick={p.onNew} disabled={!p.area}>
          Yeni arama planı
        </button>
      </div>
    </header>
  );
}
