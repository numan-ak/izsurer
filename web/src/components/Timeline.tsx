import { useEffect, useMemo, useRef } from "react";
import type { Incident, SearchLog } from "../types";
import { clock, pct } from "../format";
import { L, tx } from "../i18n";

interface Props {
  incident: Incident;
  index: number | null; // null = canlı durum
  setIndex: (i: number | null) => void;
  playing: boolean;
  setPlaying: (p: boolean) => void;
}

/** Arama geçmişini adım adım geri oynatır: her taramadan sonra olasılığın nasıl dağıldığı görünür. */
export function sortedLogs(inc: Incident): SearchLog[] {
  return [...inc.search_logs].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id - b.id));
}

export default function Timeline({ incident, index, setIndex, playing, setPlaying }: Props) {
  const logs = useMemo(() => sortedLogs(incident), [incident]);
  const n = logs.length;
  const cur = index ?? n;
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!playing) return;
    timer.current = window.setInterval(() => {
      const next = (index ?? 0) + 1;
      if (next > n) {
        setPlaying(false);
        setIndex(null);
      } else {
        setIndex(next);
      }
    }, 1100);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [playing, index, n, setIndex, setPlaying]);

  if (n === 0) return null;
  const step = cur > 0 ? logs[cur - 1] : null;

  return (
    <div className={`timeline ${index !== null ? "is-replay" : ""}`} role="group" aria-label={L("Arama geçmişi", "Search history")}>
      <button
        className="tl-play"
        onClick={() => {
          if (playing) {
            setPlaying(false);
          } else {
            setIndex(0);
            setPlaying(true);
          }
        }}
        aria-label={playing ? L("Durdur", "Pause") : L("Baştan oynat", "Play from the start")}
      >
        {playing ? (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" />
            <rect x="14" y="5" width="4" height="14" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 5l12 7-12 7z" />
          </svg>
        )}
      </button>
      <div className="tl-track">
        <input
          type="range"
          min={0}
          max={n}
          step={1}
          value={cur}
          onChange={(e) => {
            setPlaying(false);
            const v = Number(e.target.value);
            setIndex(v === n ? null : v);
          }}
          aria-valuetext={step ? `${L(`${cur}. tarama`, `Search ${cur}`)}, ${tx(step.team)}, ${step.code}` : L("Başlangıç planı", "Initial plan")}
        />
        <div className="tl-ticks" aria-hidden="true">
          {Array.from({ length: n + 1 }, (_, i) => (
            <span key={i} className={i <= cur ? "on" : ""} style={{ left: `${(i / n) * 100}%` }} />
          ))}
        </div>
      </div>
      <div className="tl-caption">
        {step ? (
          <>
            <strong>
              {L(`${cur}. tarama`, `Search ${cur}`)}, {clock(step.created_at)}
            </strong>
            <span>
              {tx(step.team)}, {step.code}, POD {pct(step.pod, 0)}
            </span>
          </>
        ) : (
          <>
            <strong>{L("Başlangıç planı", "Initial plan")}</strong>
            <span>{L("Henüz tarama yok", "No searches yet")}</span>
          </>
        )}
      </div>
      {index !== null && (
        <button className="tl-live" onClick={() => { setPlaying(false); setIndex(null); }}>
          {L("Canlı duruma dön", "Back to live")}
        </button>
      )}
    </div>
  );
}
