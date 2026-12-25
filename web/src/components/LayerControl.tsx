import { useState } from "react";
import type { Layers } from "../map/style";
import { L, tx } from "../i18n";

const LABELS: [keyof Layers, string, boolean][] = [
  ["regions", L("Eş olasılık bölgeleri", "Equal-probability regions"), true],
  ["heat", L("Isı yüzeyi", "Heat surface"), true],
  ["segments", L("Arama sektörleri", "Search sectors"), true],
  ["rings", L("Mesafe halkaları", "Distance rings"), true],
  ["isochrones", L("Yürüme süresi çizgileri", "Walking time lines"), true],
  ["tracks", L("Ekip izleri", "Team tracks"), true],
  ["contours", L("Eş yükselti eğrileri", "Contour lines"), false],
];

export default function LayerControl({ layers, setLayers, hasIncident }: { layers: Layers; setLayers: (l: Layers) => void; hasIncident: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="layer-ctl">
      <button className="btn btn-map" aria-expanded={open} onClick={() => setOpen(!open)}>
        {L("Katmanlar", "Layers")}
      </button>
      {open && (
        <div className="layer-pop">
          {LABELS.filter(([, , needsInc]) => hasIncident || !needsInc).map(([k, label]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} />
              <span>{label}</span>
            </label>
          ))}
          {hasIncident && (
            <div className="legend">
              <span className="legend-title">{L("Kişi bu çizginin içinde", "Person is inside this line")}</span>
              <span className="legend-bands" aria-hidden="true">
                {[25, 50, 75, 90].map((p) => (
                  <span key={p} className={`lb lb-${p}`}>
                    {tx(`%${p}`)}
                  </span>
                ))}
              </span>
              <span className="legend-row">
                <span className="sw sw-hatch" aria-hidden="true" /> {L("Taranmış sektör", "Searched sector")}
              </span>
              <span className="legend-row">
                <span className="sw sw-team" aria-hidden="true" /> {L("Ekibe atanmış", "Assigned to a team")}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
