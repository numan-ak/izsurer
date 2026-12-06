import type { Profile, ProfileKey } from "../types";
import { coordText, hours, num } from "../format";

export interface Draft {
  lon: number | null;
  lat: number | null;
  profile: ProfileKey;
  elapsed_h: number | null;
  title: string;
}

interface Props {
  draft: Draft;
  setDraft: (d: Draft) => void;
  profiles: Profile[];
  picking: boolean;
  startPick: () => void;
  onCancel: () => void;
  onSubmit: (d: Draft) => void;
  busy: boolean;
  demo: boolean;
}

const ELAPSED_STEPS = [1, 2, 3, 4, 6, 8, 12, 18, 24, 36, 48, 72];

export default function PlanForm({ draft, setDraft, profiles, picking, startPick, onCancel, onSubmit, busy, demo }: Props) {
  const ready = draft.lon != null && draft.lat != null;
  const stepIndex = draft.elapsed_h == null ? ELAPSED_STEPS.length : Math.max(0, ELAPSED_STEPS.indexOf(draft.elapsed_h));
  const sel = profiles.find((p) => p.key === draft.profile);

  return (
    <form
      className="plan-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSubmit(draft);
      }}
    >
      <h2>Yeni arama planı</h2>
      {demo && (
        <p className="note">
          Bu demo sürümünde plan hesaplanmaz. Halkaları görmek için nokta seçebilirsiniz; kendi noktanız için yerel kurulumu
          çalıştırın.
        </p>
      )}

      <fieldset>
        <legend>Son görülme noktası</legend>
        {ready ? (
          <p className="coord">
            {coordText(draft.lon!, draft.lat!)}
            <button type="button" className="link" onClick={startPick}>
              Değiştir
            </button>
          </p>
        ) : (
          <p className={`pick-prompt ${picking ? "is-active" : ""}`}>
            {picking ? "Haritada noktaya tıklayın." : (
              <button type="button" className="link" onClick={startPick}>
                Haritadan seç
              </button>
            )}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend>Kayıp kişi profili</legend>
        <div className="profile-list" role="radiogroup">
          {profiles.map((p) => (
            <label key={p.key} className={`profile-option ${draft.profile === p.key ? "is-on" : ""}`}>
              <input type="radio" name="profile" value={p.key} checked={draft.profile === p.key} onChange={() => setDraft({ ...draft, profile: p.key })} />
              <span className="profile-name">{p.label}</span>
              <span className="profile-dist">
                Yarısı {num(p.distance_km.q50, 1)} km, %95'i {num(p.distance_km.q95, 1)} km içinde
              </span>
            </label>
          ))}
        </div>
        {sel && (
          <p className="source">
            {sel.source}
            {sel.is_proxy && " Bu profil için yerine geçen bir dağılım kullanılıyor."}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend>Kaybolmadan bu yana geçen süre</legend>
        <div className="elapsed">
          <input
            type="range"
            min={0}
            max={ELAPSED_STEPS.length}
            step={1}
            value={stepIndex}
            onChange={(e) => {
              const i = Number(e.target.value);
              setDraft({ ...draft, elapsed_h: i >= ELAPSED_STEPS.length ? null : ELAPSED_STEPS[i] });
            }}
            aria-valuetext={draft.elapsed_h == null ? "Bilinmiyor" : hours(draft.elapsed_h)}
          />
          <output>{draft.elapsed_h == null ? "Bilinmiyor" : hours(draft.elapsed_h)}</output>
        </div>
        <p className="hint">Süre bilinirse kişinin yürüyerek ulaşamayacağı yerler plandan çıkarılır.</p>
      </fieldset>

      <label className="field">
        <span>Arama adı</span>
        <input type="text" value={draft.title} placeholder="ör. Muradiye, kestane toplayıcı" onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={80} />
      </label>

      <div className="form-actions">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>
          Vazgeç
        </button>
        <button type="submit" className="btn btn-primary" disabled={!ready || busy || demo}>
          {busy ? "Hesaplanıyor" : "Planı oluştur"}
        </button>
      </div>
    </form>
  );
}
