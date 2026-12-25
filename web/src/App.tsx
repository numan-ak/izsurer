import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import MapView, { type PickMode } from "./map/MapView";
import { draftRings, type Basemap, type Layers, type Theme } from "./map/style";
import type { Area, Incident, IncidentSummary, Meta, NewIncident, ProfileKey } from "./types";
import TopBar from "./components/TopBar";
import IncidentPanel from "./components/IncidentPanel";
import PlanForm, { type Draft } from "./components/PlanForm";
import Ladder from "./components/Ladder";
import SegmentSheet from "./components/SegmentSheet";
import LayerControl from "./components/LayerControl";
import FieldView from "./components/FieldView";
import { Toasts, useToasts } from "./components/Toast";
import Timeline, { sortedLogs } from "./components/Timeline";
import TaskCard from "./components/TaskCard";
import { recompute } from "./bayes";
import type { DronePlan } from "./drone";
import { L } from "./i18n";

const STAGES = [L("Yürüme süresi hesaplanıyor", "Computing walking times"), L("Olasılık yüzeyi kuruluyor", "Building the probability surface"), L("Sektörler çiziliyor", "Drawing sectors"), L("Eş olasılık eğrileri çıkarılıyor", "Tracing equal-probability lines")];

const DEFAULT_LAYERS: Layers = { regions: true, heat: false, segments: true, rings: false, isochrones: false, contours: true, tracks: true };

function readHash(): { view: "saha" | "olay" | "kart"; id: string | null; code?: string } {
  const k = location.hash.match(/^#\/kart\/([\w-]+)\/([\w-]+)/);
  if (k) return { view: "kart", id: k[1], code: k[2] };
  const m = location.hash.match(/^#\/(saha|olay)\/([\w-]+)/);
  return m ? { view: m[1] as "saha" | "olay", id: m[2] } : { view: "olay", id: null };
}

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem("izsurer-theme") as Theme) || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const [basemap, setBasemap] = useState<Basemap>("topo");
  const [layers, setLayers] = useState<Layers>(DEFAULT_LAYERS);
  const [areaName, setAreaName] = useState<string | null>(null);
  const [hillshade, setHillshade] = useState<Record<string, [number, number][] | null>>({});
  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);
  const [incident, setIncident] = useState<Incident | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [route, setRoute] = useState(readHash);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pick, setPick] = useState<PickMode>("none");
  const [busy, setBusy] = useState(false);
  const [pendingClue, setPendingClue] = useState<[number, number] | null>(null);
  const [replay, setReplay] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [drone, setDrone] = useState<DronePlan | null>(null);
  const [computing, setComputing] = useState<[number, number] | null>(null);
  const [stage, setStage] = useState(0);
  useEffect(() => {
    if (!computing) return;
    setStage(0);
    const t = setInterval(() => setStage((x) => Math.min(x + 1, STAGES.length - 1)), 1500);
    return () => clearInterval(t);
  }, [computing]);
  const toasts = useToasts();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("izsurer-theme", theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#121A18" : "#E6EBE3");
  }, [theme]);

  useEffect(() => {
    const onHash = () => setRoute(readHash());
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    api
      .meta()
      .then((m) => {
        setMeta(m);
        const real = m.areas.find((a) => !a.synthetic) ?? m.areas[0];
        setAreaName((n) => n ?? real?.name ?? null);
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);

  const refreshList = useCallback(() => {
    api.listIncidents().then(setIncidents).catch(() => undefined);
  }, []);
  useEffect(refreshList, [refreshList]);

  // olay yükle ve canlı güncellemelere abone ol
  useEffect(() => {
    setReplay(null);
    setPlaying(false);
    if (!route.id || route.view === "kart") {
      setIncident(null);
      return;
    }
    let alive = true;
    const load = () =>
      api
        .getIncident(route.id!)
        .then((inc) => {
          if (!alive) return;
          setIncident(inc);
          setAreaName(inc.area);
        })
        .catch((e) => toasts.push(`${L("Olay yüklenemedi", "Could not load the incident")}: ${e.message}`, "error"));
    load();
    const off = api.subscribe(route.id, () => {
      load();
      refreshList();
    });
    return () => {
      alive = false;
      off();
    };
  }, [route.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const area: Area | null = useMemo(() => meta?.areas.find((a) => a.name === areaName) ?? null, [meta, areaName]);

  useEffect(() => {
    if (!area || area.name in hillshade) return;
    fetch(api.layerUrl(area.name, "hillshade.json"))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setHillshade((h) => ({ ...h, [area.name]: j?.corners ?? null })))
      .catch(() => setHillshade((h) => ({ ...h, [area.name]: null })));
  }, [area, hillshade]);

  const openIncident = (id: string | null) => {
    setSelected(null);
    setDraft(null);
    setPick("none");
    location.hash = id ? `#/olay/${id}` : "#/";
  };

  const apply = useCallback(
    async (p: Promise<Incident>, ok?: string) => {
      setBusy(true);
      try {
        const inc = await p;
        setIncident(inc);
        refreshList();
        if (ok) toasts.push(ok);
        return inc;
      } catch (e) {
        toasts.push((e as Error).message, "error");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [refreshList, toasts],
  );

  const onPick = (lon: number, lat: number) => {
    if (pick === "ipp") {
      setDraft((d) => (d ? { ...d, lon, lat } : d));
      setPick("none");
    } else if (pick === "clue" && incident) {
      setPick("none");
      setPendingClue([lon, lat]);
    } else if (pick === "found" && incident) {
      setPick("none");
      void apply(api.patch(incident.id, { found_lon: lon, found_lat: lat, status: "bulundu" }), L("Bulunma noktası kaydedildi", "Find location saved"));
    }
  };

  const compute = async (body: NewIncident) => {
    setBusy(true);
    setComputing([body.lon, body.lat]);
    try {
      const inc = await api.createIncident(body);
      setDraft(null);
      refreshList();
      location.hash = `#/olay/${inc.id}`;
      toasts.push(L(`${inc.code} için ${inc.segments.features.length} sektörlük plan hazır`, `Plan for ${inc.code} is ready, ${inc.segments.features.length} sectors`));
      return inc;
    } catch (e) {
      toasts.push((e as Error).message, "error");
      return null;
    } finally {
      setBusy(false);
      setComputing(null);
    }
  };

  const createPlan = async (d: Draft) => {
    if (!area || d.lon == null || d.lat == null) return;
    await compute({ area: area.name, lon: d.lon, lat: d.lat, profile: d.profile, elapsed_h: d.elapsed_h, title: d.title || undefined });
  };

  const runScenario = async (id: string) => {
    if (api.demo) {
      openIncident(id);
      return;
    }
    const sc = area?.scenarios.find((x) => x.id === id);
    if (!area || !sc || busy) return;
    await compute({ area: area.name, lon: sc.lon, lat: sc.lat, profile: sc.profile, elapsed_h: sc.elapsed_h ?? null, title: sc.title });
  };

  const profiles = meta?.profiles ?? [];
  const profileOf = (k: ProfileKey) => profiles.find((p) => p.key === k);
  const draftGeo = useMemo(() => {
    if (!draft || draft.lon == null || draft.lat == null) return null;
    const p = profileOf(draft.profile);
    if (!p) return null;
    const d = p.distance_km;
    return draftRings(draft.lon, draft.lat, [d.q25, d.q50, d.q75, d.q95]);
  }, [draft, profiles]); // eslint-disable-line react-hooks/exhaustive-deps

  // geri oynatma: başlangıç planı + ilk k tarama
  const view = useMemo(() => {
    if (!incident || replay === null) return incident;
    return recompute({ ...incident, search_logs: sortedLogs(incident).slice(0, replay) });
  }, [incident, replay]);

  const selectedFeature = incident?.segments.features.find((f) => f.properties.code === selected) ?? null;
  const fitKey = incident ? `inc-${incident.id}` : `area-${area?.name ?? ""}`;

  if (error) {
    return (
      <div className="fatal">
        <h1>{L("İzsürer sunucusuna ulaşılamadı", "Could not reach the İzsürer server")}</h1>
        <p>{error}</p>
        <p>
          {L("Sunucuyu", "Start the server with")} <code>start.bat</code> {L("ile başlatın ve sayfayı yenileyin.", "and reload the page.")}
        </p>
      </div>
    );
  }

  if (route.view === "kart" && route.id && route.code) {
    return <TaskCard id={route.id} code={route.code} />;
  }

  if (route.view === "saha" && route.id) {
    return (
      <>
        <FieldView incident={incident} area={area} theme={theme} setTheme={setTheme} hillshade={area ? hillshade[area.name] ?? null : null} apply={apply} toast={toasts.push} />
        <Toasts items={toasts.items} />
      </>
    );
  }

  const mapEl = (
    <MapView
      theme={theme}
      basemap={basemap}
      layers={layers}
      area={area ? { name: area.name, hillshade: hillshade[area.name] ?? null } : null}
      layerUrl={api.layerUrl}
      incident={draft ? null : view}
      heatUrl={incident && !draft ? api.heatUrl(incident) : null}
      selected={selected}
      draft={draftGeo}
      user={null}
      drone={drone ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: drone.path } } : null}
      bbox={area?.bbox ?? null}
      scenarios={!incident && !draft && !computing ? area?.scenarios : undefined}
      onScenario={runScenario}
      computing={computing}
      pick={pick}
      onPick={onPick}
      onSelect={setSelected}
      fitKey={draft ? `draft-${area?.name}` : fitKey}
    />
  );

  return (
    <div className={`shell ${draft ? "is-drafting" : ""}`}>
      <TopBar
        meta={meta}
        area={area}
        setArea={(n) => {
          openIncident(null);
          setAreaName(n);
        }}
        incidents={incidents.filter((i) => !area || i.area === area.name)}
        current={incident}
        openIncident={openIncident}
        onNew={() => {
          openIncident(null);
          setDraft({ lon: null, lat: null, profile: "toplayici", elapsed_h: 4, title: "" });
          setPick("ipp");
        }}
        theme={theme}
        setTheme={setTheme}
        basemap={basemap}
        setBasemap={setBasemap}
        onResetDemo={
          api.reset
            ? () => {
                api.reset!();
                location.reload();
              }
            : undefined
        }
      />
      <aside className="collar collar-left" aria-label={L("Olay bilgisi", "Incident details")}>
        {draft ? (
          <PlanForm
            draft={draft}
            setDraft={setDraft}
            profiles={profiles}
            picking={pick === "ipp"}
            startPick={() => setPick("ipp")}
            onCancel={() => {
              setDraft(null);
              setPick("none");
            }}
            onSubmit={createPlan}
            busy={busy}
            demo={api.demo}
          />
        ) : (
          <IncidentPanel
            incident={view}
            area={area}
            incidents={incidents}
            openIncident={openIncident}
            api={api}
            apply={apply}
            pick={pick}
            setPick={setPick}
            pendingClue={pendingClue}
            clearClue={() => setPendingClue(null)}
            runScenario={runScenario}
            computing={!!computing}
          />
        )}
      </aside>
      <main className="stage">
        {mapEl}
        <LayerControl layers={layers} setLayers={setLayers} hasIncident={!!incident && !draft} />
        {pick !== "none" && (
          <div className="pick-hint" role="status">
            {pick === "ipp" && L("Kişinin son görüldüğü noktaya tıklayın", "Click where the person was last seen")}
            {pick === "clue" && L("İpucunun bulunduğu noktaya tıklayın", "Click where the clue was found")}
            {pick === "found" && L("Kişinin bulunduğu noktaya tıklayın", "Click where the person was found")}
            <button className="link" onClick={() => setPick("none")}>
              {L("Vazgeç", "Cancel")}
            </button>
          </div>
        )}
        {busy && (
          <div className="busy" aria-live="polite">
            {computing ? STAGES[stage] : L("İşleniyor", "Working")}
          </div>
        )}
        {incident && !draft && <Timeline incident={incident} index={replay} setIndex={setReplay} playing={playing} setPlaying={setPlaying} />}
      </main>
      <aside className="collar collar-right" aria-label={L("Öncelik sırası", "Priority order")}>
        {incident && view && !draft ? (
          <>
            {selectedFeature && replay === null && (
              <SegmentSheet
                key={selectedFeature.properties.code}
                incident={incident}
                feature={selectedFeature}
                presets={meta?.pod_presets ?? {}}
                onClose={() => setSelected(null)}
                apply={apply}
                demo={api.demo}
                onDrone={setDrone}
              />
            )}
            <Ladder incident={view} selected={selected} onSelect={setSelected} />
          </>
        ) : (
          <div className="ladder-empty">
            <h2>{L("Öncelik sırası", "Priority order")}</h2>
            <p>{L("Bir arama planı açıldığında sektörler burada olasılık yoğunluğuna göre sıralanır. Önce en üstteki sektör aranır.", "Once a search plan is open, sectors are ranked here by probability density. The top sector is searched first.")}</p>
          </div>
        )}
      </aside>
      <Toasts items={toasts.items} />
    </div>
  );
}
