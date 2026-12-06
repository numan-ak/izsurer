import { useState } from "react";
import type { Api } from "../api";
import type { PickMode } from "../map/MapView";
import type { Area, Incident, IncidentStatus, IncidentSummary } from "../types";
import { clock, coordText, dayClock, hours, pct, STATUS_LABEL } from "../format";
import { daylight } from "../sun";

interface Props {
  incident: Incident | null;
  area: Area | null;
  incidents: IncidentSummary[];
  openIncident: (id: string | null) => void;
  api: Api;
  apply: (p: Promise<Incident>, ok?: string) => Promise<Incident | null>;
  pick: PickMode;
  setPick: (p: PickMode) => void;
  pendingClue: [number, number] | null;
  clearClue: () => void;
  runScenario: (id: string) => void;
  computing: boolean;
}

const CLUE_KINDS = ["Eşya", "Ayak izi", "Tanık ifadesi", "Telefon sinyali", "Köpek tepkisi", "Diğer"];

export default function IncidentPanel(p: Props) {
  const inc = p.incident;
  if (!inc) return <Empty {...p} />;

  const searched = inc.segments.features.filter((f) => f.properties.status === "arandi").length;
  const total = inc.segments.features.length;
  const pos = Math.max(0, 1 - inc.row_initial / inc.row_poa);
  const prof = inc.profile_info;
  const sun = daylight(inc.lat, inc.lon);

  return (
    <div className="incident">
      <div className="incident-head">
        <p className="code">{inc.code}</p>
        <h2>{inc.title}</h2>
        <label className="status-select">
          <span className="sr-only">Durum</span>
          <select
            value={inc.status}
            data-status={inc.status}
            onChange={(e) => p.apply(p.api.patch(inc.id, { status: e.target.value as IncidentStatus }), "Durum güncellendi")}
          >
            {(["aktif", "bulundu", "askida", "kapandi"] as const).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <dl className="facts">
        <div>
          <dt>Profil</dt>
          <dd>{prof.label}</dd>
        </div>
        <div>
          <dt>Son görülme</dt>
          <dd className="tnum">{coordText(inc.lon, inc.lat)}</dd>
        </div>
        <div>
          <dt>Geçen süre</dt>
          <dd>{hours(inc.elapsed_h)}</dd>
        </div>
        <div>
          <dt>Taranan sektör</dt>
          <dd className="tnum">
            {searched} / {total}
          </dd>
        </div>
        {sun && (
          <div className={`daylight ${sun.isDay && sun.remainingMin < 120 ? "is-urgent" : ""}`}>
            <dt>{sun.label}</dt>
            <dd className="tnum">
              {clock(sun.next.toISOString())}, {hours(sun.remainingMin / 60)} sonra
            </dd>
          </div>
        )}
      </dl>

      <div className="gauges">
        <Gauge label="Bulma olasılığı, şimdiye kadar" value={pos} hint="Kişi arama alanındaysa, yapılan taramaların onu bulmuş olma olasılığı (kümülatif POS)." tone="go" />
        <Gauge label="Arama alanı dışında" value={inc.row_poa} hint="Bu değer yükseldikçe arama alanının genişletilmesi düşünülmeli." tone="warn" />
      </div>

      {inc.notes && <p className="note">{inc.notes}</p>}

      <details className="behaviour">
        <summary>{prof.short} profilinde bilinen davranışlar</summary>
        <ul>
          {prof.behaviour.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
        <p className="source">Mesafe dağılımı: {prof.source}</p>
      </details>

      {p.pendingClue ? (
        <ClueForm
          at={p.pendingClue}
          onCancel={p.clearClue}
          onSave={(kind, note) => {
            const [lon, lat] = p.pendingClue!;
            p.clearClue();
            void p.apply(p.api.addClue(inc.id, lon, lat, kind, note || undefined), "İpucu eklendi");
          }}
        />
      ) : (
        <div className="actions">
          <button className="btn" onClick={() => p.setPick("clue")} aria-pressed={p.pick === "clue"}>
            İpucu ekle
          </button>
          <button className="btn" onClick={() => p.setPick("found")} aria-pressed={p.pick === "found"}>
            Bulunma noktası
          </button>
          <a className="btn" href={`#/saha/${inc.id}`} target="_blank" rel="noreferrer">
            Saha ekranı
          </a>
          {p.api.tifUrl(inc) && (
            <a className="btn" href={p.api.tifUrl(inc)!} download>
              GeoTIFF indir
            </a>
          )}
        </div>
      )}

      <section className="logbook" aria-label="Taramalar ve olay günlüğü">
        <h3>Taramalar</h3>
        {inc.search_logs.length === 0 ? (
          <p className="hint">Henüz tarama yok. Sağdaki listeden bir sektör seçip ekibin taramasını işleyin.</p>
        ) : (
          <ol className="searches">
            {inc.search_logs.map((l) => (
              <li key={l.id}>
                <span className="s-code">{l.code}</span>
                <span className="s-team">{l.team}</span>
                <span className="s-pod tnum">POD {pct(l.pod, 0)}</span>
                <span className="s-time">{clock(l.created_at)}</span>
                <button className="link" onClick={() => p.apply(p.api.undo(inc.id, l.id), "Tarama geri alındı")}>
                  Geri al
                </button>
              </li>
            ))}
          </ol>
        )}
        <h3>Olay günlüğü</h3>
        <ol className="events">
          {inc.events.map((e) => (
            <li key={e.id} data-kind={e.kind}>
              <time>{dayClock(e.created_at)}</time>
              <span>{e.message}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Gauge({ label, value, hint, tone }: { label: string; value: number; hint: string; tone: "go" | "warn" }) {
  return (
    <div className={`gauge gauge-${tone}`} title={hint}>
      <div className="gauge-top">
        <span>{label}</span>
        <strong className="tnum">{pct(value, 1)}</strong>
      </div>
      <div className="gauge-track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} aria-label={label}>
        <div className="gauge-fill" style={{ width: `${Math.min(100, value * 100)}%` }} />
      </div>
    </div>
  );
}

function ClueForm({ at, onSave, onCancel }: { at: [number, number]; onSave: (kind: string, note: string) => void; onCancel: () => void }) {
  const [kind, setKind] = useState(CLUE_KINDS[0]);
  const [note, setNote] = useState("");
  return (
    <form
      className="clue-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(kind, note);
      }}
    >
      <p className="coord">İpucu: {coordText(at[0], at[1])}</p>
      <label className="field">
        <span>Tür</span>
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          {CLUE_KINDS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Not</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ör. kırmızı bere, dere kenarında" maxLength={140} />
      </label>
      <div className="form-actions">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>
          Vazgeç
        </button>
        <button className="btn btn-primary">İpucunu kaydet</button>
      </div>
    </form>
  );
}

function Empty(p: Props) {
  const list = p.incidents.filter((i) => !p.area || i.area === p.area.name);
  const scenarios = p.area?.scenarios ?? [];
  const openScenario = (id: string) => p.runScenario(id);
  const busy = p.computing ? "x" : null;

  return (
    <div className="empty">
      <h2>Arama planlama</h2>
      <p>
        Son görülme noktasını ve kişinin profilini girin. İzsürer araziye göre kişinin en olası nerede olduğunu hesaplar, alanı
        sektörlere böler ve önce nereye gidileceğini sıralar.
      </p>
      {p.area?.synthetic && <p className="note">Bu alan sentetik test verisidir. Gerçek veri için <code>start.bat</code> kurulumunda veri hazırlama adımını çalıştırın.</p>}

      {scenarios.length > 0 && (
        <>
          <h3>Gerçek vakalardan senaryolar</h3>
          <ul className="scenario-list">
            {scenarios.map((s) => (
              <li key={s.id}>
                <button className="scenario" onClick={() => openScenario(s.id)} disabled={busy !== null}>
                  <span className="scenario-title">{s.title}</span>
                  <span className="scenario-note">{s.note}</span>
                  <span className="scenario-go">{busy ? "Hesaplanıyor" : p.api.demo ? "Senaryoyu aç" : "Plan oluştur"}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {!p.api.demo && list.length > 0 && (
        <>
          <h3>Kayıtlı aramalar</h3>
          <ul className="incident-list">
            {list.map((i) => (
              <li key={i.id}>
                <button onClick={() => p.openIncident(i.id)}>
                  <span className="code">{i.code}</span>
                  <span>{i.title}</span>
                  <span className="muted">
                    {STATUS_LABEL[i.status]}, {i.searched}/{i.segments} sektör tarandı
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
