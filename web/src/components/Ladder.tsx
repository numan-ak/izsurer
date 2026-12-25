import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Incident } from "../types";
import { num, pct } from "../format";
import { L, LOCALE, tx } from "../i18n";

interface Props {
  incident: Incident;
  selected: string | null;
  onSelect: (code: string) => void;
}

/**
 * Öncelik merdiveni: sektörler olasılık yoğunluğuna (PDEN) göre sıralanır.
 * Bir tarama işlendiğinde olasılık yeniden dağılır, satırlar yeni yerlerine kayar.
 */
export default function Ladder({ incident, selected, onSelect }: Props) {
  const [showAll, setShowAll] = useState(false);
  const rows = useMemo(
    () => [...incident.segments.features].map((f) => f.properties).sort((a, b) => a.rank - b.rank),
    [incident],
  );
  const maxPoa = Math.max(...rows.map((r) => r.poa), 1e-9);
  const visible = showAll ? rows : rows.slice(0, 25);

  // FLIP: önceki konumlar → yeni konumlar
  const listRef = useRef<HTMLOListElement>(null);
  const prev = useRef(new Map<string, number>());
  const prevPoa = useRef(new Map<string, number>());
  const [delta, setDelta] = useState<Map<string, number>>(new Map());

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, number>();
    el.querySelectorAll<HTMLLIElement>("li[data-code]").forEach((li) => {
      const code = li.dataset.code!;
      const top = li.getBoundingClientRect().top;
      next.set(code, top);
      const before = prev.current.get(code);
      if (!reduce && before !== undefined && Math.abs(before - top) > 1) {
        li.animate([{ transform: `translateY(${before - top}px)` }, { transform: "translateY(0)" }], {
          duration: 520,
          easing: "cubic-bezier(.2,.8,.2,1)",
        });
      }
    });
    prev.current = next;

    const d = new Map<string, number>();
    rows.forEach((r) => {
      const b = prevPoa.current.get(r.code);
      if (b !== undefined && Math.abs(r.poa - b) > 0.0005) d.set(r.code, r.poa - b);
    });
    prevPoa.current = new Map(rows.map((r) => [r.code, r.poa]));
    if (d.size) {
      setDelta(d);
      const t = setTimeout(() => setDelta(new Map()), 4000);
      return () => clearTimeout(t);
    }
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="ladder">
      <header className="ladder-head">
        <h2>{L("Olasılık dağılımı", "Probability distribution")}</h2>
        <p>{L("Şerit toplam olasılığın tamamıdır. Bir sektör tarandıkça payı küçülür, kalan olasılık diğer sektörlere ve alan dışına akar.", "The strip is the whole probability. As a sector is searched its share shrinks and the rest flows to other sectors and outside the area.")}</p>
        <div className="budget" role="img" aria-label={L(`Sektörlerde ${pct(1 - incident.row_poa)}, alan dışında ${pct(incident.row_poa)}`, `${pct(1 - incident.row_poa)} in sectors, ${pct(incident.row_poa)} outside the area`)}>
          {rows.map((r) => (
            <button
              key={r.code}
              className={`budget-slice ${selected === r.code ? "is-selected" : ""}`}
              data-status={r.status}
              style={{ flexGrow: r.poa }}
              title={`${r.code}: ${pct(r.poa)}`}
              onClick={() => onSelect(r.code)}
              tabIndex={-1}
            />
          ))}
          <span className="budget-slice budget-row" style={{ flexGrow: incident.row_poa }} title={`${L("Alan dışı", "Outside")}: ${pct(incident.row_poa)}`} />
        </div>
        <div className="budget-legend">
          <span>{L("Sektörler", "Sectors")} {pct(1 - incident.row_poa, 0)}</span>
          <span>{L("Alan dışı", "Outside")} {pct(incident.row_poa, 0)}</span>
        </div>
        <h2 className="ladder-title">{L("Öncelik sırası", "Priority order")}</h2>
        <p>{L("Sıra olasılık yoğunluğuna (PDEN) göre. Çubuk, sektörün olasılığını en yüksek sektöre göre gösterir.", "Ranked by probability density (PDEN). The bar shows each sector's probability relative to the highest one.")}</p>
      </header>
      <ol ref={listRef} className="ladder-list">
        {visible.map((r) => {
          const d = delta.get(r.code);
          return (
            <li key={r.code} data-code={r.code} data-status={r.status} className={selected === r.code ? "is-selected" : ""}>
              <button onClick={() => onSelect(r.code)} aria-label={L(`${r.rank}. sıra, sektör ${r.code}, POA ${pct(r.poa)}`, `Rank ${r.rank}, sector ${r.code}, POA ${pct(r.poa)}`)}>
                <span className="l-rank tnum">{r.rank}</span>
                <span className="l-code">{r.code}</span>
                <span className="l-bar" aria-hidden="true">
                  <span className="l-fill" style={{ width: `${(r.poa / maxPoa) * 100}%` }} />
                </span>
                <span className="l-poa tnum">
                  {pct(r.poa)}
                  {d !== undefined && <span className={`l-delta ${d > 0 ? "up" : "down"}`}>{d > 0 ? "+" : "−"}{num(Math.abs(d) * 100, 1)}</span>}
                </span>
                <span className="l-meta">
                  {r.status === "arandi" && <>{L("Tarandı", "Searched")}, POD {pct(r.pod_cum, 0)}</>}
                  {r.status === "atandi" && <>{L("Ekip", "Team")}: {tx(r.assigned_team)}</>}
                  {r.status === "bekliyor" && <>{num(r.area_km2, r.area_km2 < 1 ? 2 : 1)} km², {tx(r.landcover).toLocaleLowerCase(LOCALE)}</>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {rows.length > 25 && (
        <button className="link more" onClick={() => setShowAll(!showAll)}>
          {showAll ? L("İlk 25 sektörü göster", "Show the first 25 sectors") : L(`Tüm ${rows.length} sektörü göster`, `Show all ${rows.length} sectors`)}
        </button>
      )}
      <div className="ladder-row">
        <span>{L("Arama alanı dışı", "Outside the search area")}</span>
        <span className="l-bar" aria-hidden="true">
          <span className="l-fill l-fill-row" style={{ width: `${incident.row_poa * 100}%` }} />
        </span>
        <span className="tnum">{pct(incident.row_poa)}</span>
      </div>
    </section>
  );
}
