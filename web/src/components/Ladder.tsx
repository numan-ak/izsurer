import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Incident } from "../types";
import { num, pct } from "../format";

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
        <h2>Olasılık dağılımı</h2>
        <p>Şerit toplam olasılığın tamamıdır. Bir sektör tarandıkça payı küçülür, kalan olasılık diğer sektörlere ve alan dışına akar.</p>
        <div className="budget" role="img" aria-label={`Sektörlerde ${pct(1 - incident.row_poa)}, alan dışında ${pct(incident.row_poa)}`}>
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
          <span className="budget-slice budget-row" style={{ flexGrow: incident.row_poa }} title={`Alan dışı: ${pct(incident.row_poa)}`} />
        </div>
        <div className="budget-legend">
          <span>Sektörler {pct(1 - incident.row_poa, 0)}</span>
          <span>Alan dışı {pct(incident.row_poa, 0)}</span>
        </div>
        <h2 className="ladder-title">Öncelik sırası</h2>
        <p>Sıra olasılık yoğunluğuna (PDEN) göre. Çubuk, sektörün olasılığını en yüksek sektöre göre gösterir.</p>
      </header>
      <ol ref={listRef} className="ladder-list">
        {visible.map((r) => {
          const d = delta.get(r.code);
          return (
            <li key={r.code} data-code={r.code} data-status={r.status} className={selected === r.code ? "is-selected" : ""}>
              <button onClick={() => onSelect(r.code)} aria-label={`${r.rank}. sıra, sektör ${r.code}, POA ${pct(r.poa)}`}>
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
                  {r.status === "arandi" && <>Tarandı, POD {pct(r.pod_cum, 0)}</>}
                  {r.status === "atandi" && <>Ekip: {r.assigned_team}</>}
                  {r.status === "bekliyor" && <>{num(r.area_km2, r.area_km2 < 1 ? 2 : 1)} km², {r.landcover.toLocaleLowerCase("tr")}</>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {rows.length > 25 && (
        <button className="link more" onClick={() => setShowAll(!showAll)}>
          {showAll ? "İlk 25 sektörü göster" : `Tüm ${rows.length} sektörü göster`}
        </button>
      )}
      <div className="ladder-row">
        <span>Arama alanı dışı</span>
        <span className="l-bar" aria-hidden="true">
          <span className="l-fill l-fill-row" style={{ width: `${incident.row_poa * 100}%` }} />
        </span>
        <span className="tnum">{pct(incident.row_poa)}</span>
      </div>
    </section>
  );
}
