import { useState } from "react";
import type { Layers } from "../map/style";

const LABELS: [keyof Layers, string, boolean][] = [
  ["regions", "Eş olasılık bölgeleri", true],
  ["heat", "Isı yüzeyi", true],
  ["segments", "Arama sektörleri", true],
  ["rings", "Mesafe halkaları", true],
  ["isochrones", "Yürüme süresi çizgileri", true],
  ["tracks", "Ekip izleri", true],
  ["contours", "Eş yükselti eğrileri", false],
];

export default function LayerControl({ layers, setLayers, hasIncident }: { layers: Layers; setLayers: (l: Layers) => void; hasIncident: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="layer-ctl">
      <button className="btn btn-map" aria-expanded={open} onClick={() => setOpen(!open)}>
        Katmanlar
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
              <span className="legend-title">Kişi bu çizginin içinde</span>
              <span className="legend-bands" aria-hidden="true">
                {[25, 50, 75, 90].map((p) => (
                  <span key={p} className={`lb lb-${p}`}>
                    %{p}
                  </span>
                ))}
              </span>
              <span className="legend-row">
                <span className="sw sw-hatch" aria-hidden="true" /> Taranmış sektör
              </span>
              <span className="legend-row">
                <span className="sw sw-team" aria-hidden="true" /> Ekibe atanmış
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
