import { useState } from "react";
import type { Api } from "../api";
import type { PickMode } from "../map/MapView";
import type { Area, Incident, IncidentStatus, IncidentSummary } from "../types";
import { clock, coordText, dayClock, hours, pct, STATUS_LABEL } from "../format";
import { daylight } from "../sun";
import { L, tx } from "../i18n";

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
        <h2>{tx(inc.title)}</h2>
        <label className="status-select">
          <span className="sr-only">{L("Durum", "Status")}</span>
          <select
            value={inc.status}
            data-status={inc.status}
            onChange={(e) => p.apply(p.api.patch(inc.id, { status: e.target.value as IncidentStatus }), L("Durum güncellendi", "Status updated"))}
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
          <dt>{L("Profil", "Profile")}</dt>
          <dd>{tx(prof.label)}</dd>
        </div>
        <div>
          <dt>{L("Son görülme", "Last seen")}</dt>
          <dd className="tnum">{coordText(inc.lon, inc.lat)}</dd>
        </div>
        <div>
          <dt>{L("Geçen süre", "Time missing")}</dt>
          <dd>{hours(inc.elapsed_h)}</dd>
        </div>
        <div>
          <dt>{L("Taranan sektör", "Sectors searched")}</dt>
          <dd className="tnum">
            {searched} / {total}
          </dd>
        </div>
        {sun && (
          <div className={`daylight ${sun.isDay && sun.remainingMin < 120 ? "is-urgent" : ""}`}>
            <dt>{sun.label}</dt>
            <dd className="tnum">
              {clock(sun.next.toISOString())}, {L(`${hours(sun.remainingMin / 60)} sonra`, `in ${hours(sun.remainingMin / 60)}`)}
            </dd>
          </div>
        )}
      </dl>

      <div className="gauges">
        <Gauge label={L("Bulma olasılığı, şimdiye kadar", "Chance of having found them so far")} value={pos} hint={L("Kişi arama alanındaysa, yapılan taramaların onu bulmuş olma olasılığı (kümülatif POS).", "If the person is inside the search area, the chance that the searches so far would have found them (cumulative POS).")} tone="go" />
        <Gauge label={L("Arama alanı dışında", "Outside the search area")} value={inc.row_poa} hint={L("Bu değer yükseldikçe arama alanının genişletilmesi düşünülmeli.", "As this grows, consider widening the search area.")} tone="warn" />
      </div>

      {inc.notes && <p className="note">{tx(inc.notes)}</p>}

      <details className="behaviour">
        <summary>{L(`${prof.short} profilinde bilinen davranışlar`, `Known behaviour: ${tx(prof.short).toLowerCase()}`)}</summary>
        <ul>
          {prof.behaviour.map((b) => (
            <li key={b}>{tx(b)}</li>
          ))}
        </ul>
        <p className="source">{L("Mesafe dağılımı", "Distance distribution")}: {tx(prof.source)}</p>
      </details>

      {p.pendingClue ? (
        <ClueForm
          at={p.pendingClue}
          onCancel={p.clearClue}
          onSave={(kind, note) => {
            const [lon, lat] = p.pendingClue!;
            p.clearClue();
            void p.apply(p.api.addClue(inc.id, lon, lat, kind, note || undefined), L("İpucu eklendi", "Clue added"));
          }}
        />
      ) : (
        <div className="actions">
          <button className="btn" onClick={() => p.setPick("clue")} aria-pressed={p.pick === "clue"}>
            {L("İpucu ekle", "Add a clue")}
          </button>
          <button className="btn" onClick={() => p.setPick("found")} aria-pressed={p.pick === "found"}>
            {L("Bulunma noktası", "Find location")}
          </button>
          <a className="btn" href={`#/saha/${inc.id}`} target="_blank" rel="noreferrer">
            {L("Saha ekranı", "Field view")}
          </a>
          {p.api.tifUrl(inc) && (
            <a className="btn" href={p.api.tifUrl(inc)!} download>
              {L("GeoTIFF indir", "Download GeoTIFF")}
            </a>
          )}
        </div>
      )}

      <section className="logbook" aria-label={L("Taramalar ve olay günlüğü", "Searches and incident log")}>
        <h3>{L("Taramalar", "Searches")}</h3>
        {inc.search_logs.length === 0 ? (
          <p className="hint">{L("Henüz tarama yok. Sağdaki listeden bir sektör seçip ekibin taramasını işleyin.", "No searches yet. Pick a sector from the list on the right and log the team's search.")}</p>
        ) : (
          <ol className="searches">
            {inc.search_logs.map((l) => (
              <li key={l.id}>
                <span className="s-code">{l.code}</span>
                <span className="s-team">{tx(l.team)}</span>
                <span className="s-pod tnum">POD {pct(l.pod, 0)}</span>
                <span className="s-time">{clock(l.created_at)}</span>
                <button className="link" onClick={() => p.apply(p.api.undo(inc.id, l.id), L("Tarama geri alındı", "Search undone"))}>
                  {L("Geri al", "Undo")}
                </button>
              </li>
            ))}
          </ol>
        )}
        <h3>{L("Olay günlüğü", "Incident log")}</h3>
        <ol className="events">
          {inc.events.map((e) => (
            <li key={e.id} data-kind={e.kind}>
              <time>{dayClock(e.created_at)}</time>
              <span>{tx(e.message)}</span>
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
      <p className="coord">{L("İpucu", "Clue")}: {coordText(at[0], at[1])}</p>
      <label className="field">
        <span>{L("Tür", "Type")}</span>
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          {CLUE_KINDS.map((k) => (
            <option key={k} value={k}>
              {tx(k)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{L("Not", "Note")}</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={L("ör. kırmızı bere, dere kenarında", "e.g. red beanie by the stream")} maxLength={140} />
      </label>
      <div className="form-actions">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>
          {L("Vazgeç", "Cancel")}
        </button>
        <button className="btn btn-primary">{L("İpucunu kaydet", "Save the clue")}</button>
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
      <h2>{L("Arama planlama", "Search planning")}</h2>
      <p>
        {L(
          "Son görülme noktasını ve kişinin profilini girin. İzsürer araziye göre kişinin en olası nerede olduğunu hesaplar, alanı sektörlere böler ve önce nereye gidileceğini sıralar.",
          "Enter the last known point and the person's profile. İzsürer works out from the terrain where they most likely are, splits the area into sectors and ranks where to go first.",
        )}
      </p>
      {p.area?.synthetic && <p className="note">{L("Bu alan sentetik test verisidir. Gerçek veri için", "This area is synthetic test data. For real data run the data preparation step in")} <code>start.bat</code>{L(" kurulumunda veri hazırlama adımını çalıştırın.", ".")}</p>}

      {scenarios.length > 0 && (
        <>
          <h3>{L("Gerçek vakalardan senaryolar", "Scenarios from real cases")}</h3>
          <ul className="scenario-list">
            {scenarios.map((s) => (
              <li key={s.id}>
                <button className="scenario" onClick={() => openScenario(s.id)} disabled={busy !== null}>
                  <span className="scenario-title">{tx(s.title)}</span>
                  <span className="scenario-note">{tx(s.note)}</span>
                  <span className="scenario-go">{busy ? L("Hesaplanıyor", "Computing") : p.api.demo ? L("Senaryoyu aç", "Open the scenario") : L("Plan oluştur", "Create a plan")}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {!p.api.demo && list.length > 0 && (
        <>
          <h3>{L("Kayıtlı aramalar", "Saved searches")}</h3>
          <ul className="incident-list">
            {list.map((i) => (
              <li key={i.id}>
                <button onClick={() => p.openIncident(i.id)}>
                  <span className="code">{i.code}</span>
                  <span>{tx(i.title)}</span>
                  <span className="muted">
                    {STATUS_LABEL[i.status]}, {L(`${i.searched}/${i.segments} sektör tarandı`, `${i.searched}/${i.segments} sectors searched`)}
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
