import type { Profile, ProfileKey } from "../types";
import { coordText, hours, num } from "../format";
import { L, tx } from "../i18n";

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
      <h2>{L("Yeni arama planı", "New search plan")}</h2>
      {demo && (
        <p className="note">
          {L(
            "Bu demo sürümünde plan hesaplanmaz. Halkaları görmek için nokta seçebilirsiniz; kendi noktanız için yerel kurulumu çalıştırın.",
            "The demo does not compute plans. You can pick a point to see the rings; run the local setup for your own point.",
          )}
        </p>
      )}

      <fieldset>
        <legend>{L("Son görülme noktası", "Last known point")}</legend>
        {ready ? (
          <p className="coord">
            {coordText(draft.lon!, draft.lat!)}
            <button type="button" className="link" onClick={startPick}>
              {L("Değiştir", "Change")}
            </button>
          </p>
        ) : (
          <p className={`pick-prompt ${picking ? "is-active" : ""}`}>
            {picking ? L("Haritada noktaya tıklayın.", "Click a point on the map.") : (
              <button type="button" className="link" onClick={startPick}>
                {L("Haritadan seç", "Pick on the map")}
              </button>
            )}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend>{L("Kayıp kişi profili", "Missing person profile")}</legend>
        <div className="profile-list" role="radiogroup">
          {profiles.map((p) => (
            <label key={p.key} className={`profile-option ${draft.profile === p.key ? "is-on" : ""}`}>
              <input type="radio" name="profile" value={p.key} checked={draft.profile === p.key} onChange={() => setDraft({ ...draft, profile: p.key })} />
              <span className="profile-name">{tx(p.label)}</span>
              <span className="profile-dist">
                {L(
                  `Yarısı ${num(p.distance_km.q50, 1)} km, %95'i ${num(p.distance_km.q95, 1)} km içinde`,
                  `Half within ${num(p.distance_km.q50, 1)} km, 95% within ${num(p.distance_km.q95, 1)} km`,
                )}
              </span>
            </label>
          ))}
        </div>
        {sel && (
          <p className="source">
            {tx(sel.source)}
            {sel.is_proxy && L(" Bu profil için yerine geçen bir dağılım kullanılıyor.", " A stand-in distribution is used for this profile.")}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend>{L("Kaybolmadan bu yana geçen süre", "Time since they went missing")}</legend>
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
            aria-valuetext={draft.elapsed_h == null ? L("Bilinmiyor", "Unknown") : hours(draft.elapsed_h)}
          />
          <output>{draft.elapsed_h == null ? L("Bilinmiyor", "Unknown") : hours(draft.elapsed_h)}</output>
        </div>
        <p className="hint">{L("Süre bilinirse kişinin yürüyerek ulaşamayacağı yerler plandan çıkarılır.", "If the time is known, places they could not have walked to are left out.")}</p>
      </fieldset>

      <label className="field">
        <span>{L("Arama adı", "Search name")}</span>
        <input type="text" value={draft.title} placeholder={L("ör. Muradiye, kestane toplayıcı", "e.g. Muradiye, chestnut gatherer")} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={80} />
      </label>

      <div className="form-actions">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>
          {L("Vazgeç", "Cancel")}
        </button>
        <button type="submit" className="btn btn-primary" disabled={!ready || busy || demo}>
          {busy ? L("Hesaplanıyor", "Computing") : L("Planı oluştur", "Create the plan")}
        </button>
      </div>
    </form>
  );
}
