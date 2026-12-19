import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { AlertBanner } from "./components/AlertBanner";
import { BriefingSignup } from "./components/BriefingSignup";
import { DepartureOptions } from "./components/DepartureOptions";
import { DriveBar } from "./components/DriveBar";
import { DriveHud } from "./components/DriveHud";
import { LayerToggles } from "./components/LayerToggles";
import { MapView, type Layers } from "./components/MapView";
import { ReportDialog } from "./components/ReportDialog";
import { SegmentDetail } from "./components/SegmentDetail";
import { TripPlanner } from "./components/TripPlanner";
import { ZoneList } from "./components/ZoneList";
import { useDriveSimulation } from "./hooks/useDriveSimulation";
import { zoneAlertText, type VoiceLang } from "./lib/alerts";
import type { LatLon } from "./lib/geo";
import { MAP_PROVIDER, USING_AMAZON_MAPS } from "./lib/mapStyle";
import { LEVEL_COLOR, LEVEL_LABEL, timeAgo } from "./lib/risk";
import { speak, stopSpeaking } from "./lib/voice";
import type { DepartureOption, HazardReport, Health, Hotspot, Place, RouteRisk, Zone } from "./types";

const JAIPUR: Place = { name: "Jaipur", lat: 26.9124, lon: 75.7873 };
const DELHI: Place = { name: "Delhi", lat: 28.6139, lon: 77.209 };
const KOTPUTLI: Place = { name: "Kotputli", lat: 27.703, lon: 76.199 };
const POLL_MS = 5000;
type FogRange = { from_km: number; to_km: number };

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Default demo scenario: the next 05:30 departure. */
function nextEarlyMorning(): string {
  const d = new Date();
  const target = new Date(d);
  target.setHours(5, 30, 0, 0);
  if (target <= d) target.setDate(target.getDate() + 1);
  return toLocalInput(target);
}

const reportSig = (rs: HazardReport[]) => rs.map((r) => `${r.id}:${r.validated}`).sort().join("|");

export default function App() {
  const [origin, setOrigin] = useState<Place>(JAIPUR);
  const [destination, setDestination] = useState<Place>(DELHI);
  const [via, setVia] = useState<Place | null>(KOTPUTLI);
  const [departure, setDeparture] = useState(nextEarlyMorning);
  const [simulateFog, setSimulateFog] = useState(false);
  const [injected, setInjected] = useState<FogRange | null>(null);

  const [risk, setRisk] = useState<RouteRisk | null>(null);
  const [mode, setMode] = useState<"corridor" | "trip">("corridor");
  const [hotspots, setHotspots] = useState<Hotspot[]>([]);
  const [reports, setReports] = useState<HazardReport[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panel, setPanel] = useState<"none" | "detail" | "report">("none");
  const [panelOpen, setPanelOpen] = useState(true);
  const [pickMode, setPickMode] = useState(false);
  const [pickedPoint, setPickedPoint] = useState<LatLon | null>(null);
  const [layers, setLayers] = useState<Layers>({ risk: true, fog: true, hotspots: true, reports: true });

  const [driving, setDriving] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [lang, setLang] = useState<VoiceLang>("en-IN");
  const [toast, setToast] = useState<string | null>(null);

  const segments = useMemo(() => risk?.segments ?? [], [risk]);
  const zones = useMemo(() => risk?.zones ?? [], [risk]);
  const selected = segments.find((s) => s.id === selectedId) ?? null;
  const routeKey = useMemo(() => {
    if (!segments.length) return "";
    const first = segments[0].coords[0];
    const lastSeg = segments[segments.length - 1];
    const last = lastSeg.coords[lastSeg.coords.length - 1];
    return `${risk?.route.distance_km}|${first}|${last}`;
  }, [segments, risk?.route.distance_km]);

  // Refs so the alert callback and the report poller always see current values.
  const live = useRef({ voiceOn, lang, risk, reports, mode });
  live.current = { voiceOn, lang, risk, reports, mode };

  const onAlert = useCallback((zone: Zone, distanceKm: number) => {
    const { voiceOn, lang, risk, reports } = live.current;
    if (!voiceOn) return;
    const worst = risk?.segments.find((s) => s.id === zone.worst_segment_id);
    void speak(zoneAlertText(zone, worst, reports, distanceKm, lang), lang);
  }, []);
  const drive = useDriveSimulation(segments, zones, routeKey, onAlert);

  const showToast = (t: string) => {
    setToast(t);
    window.setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    setLoading(true);
    api
      .corridor()
      .then((r) => {
        setRisk(r);
        setReports(r.reports);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    api.hotspots().then(setHotspots).catch(() => undefined);
    api.health().then(setHealth).catch(() => undefined);
  }, []);

  const params = useRef({ origin, destination, via, departure, simulateFog, injected });
  params.current = { origin, destination, via, departure, simulateFog, injected };

  const analyse = useCallback(async (opts: { departure?: string; silent?: boolean; inject?: FogRange | null } = {}) => {
    const p = params.current;
    const dep = opts.departure ?? p.departure;
    const inject = opts.inject === undefined ? p.injected : opts.inject;
    opts.silent ? setUpdating(true) : setLoading(true);
    setError(null);
    try {
      const r = await api.routeRisk({
        origin: p.origin,
        destination: p.destination,
        waypoints: p.via ? [p.via] : [],
        departure: new Date(dep).toISOString(),
        scenario: p.simulateFog ? "dense-fog-demo" : null,
        injectFog: inject,
      });
      setRisk(r);
      setReports(r.reports);
      setMode("trip");
      if (!opts.silent) {
        setSelectedId(r.summary.worst_segment_id);
        setPanel(r.summary.max_level === "low" ? "none" : "detail");
      }
      return r;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analysis failed");
      return null;
    } finally {
      opts.silent ? setUpdating(false) : setLoading(false);
    }
  }, []);

  // Poll for new driver reports; when the set changes, re-score the route so the map updates.
  useEffect(() => {
    if (!risk) return;
    const id = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const latest = await api.reports();
        if (reportSig(latest) !== reportSig(live.current.reports)) {
          setReports(latest);
          // Re-score only an analysed trip; the corridor view keeps its scheduled snapshot.
          if (live.current.mode === "trip") void analyse({ silent: true });
        }
      } catch {
        /* transient network errors are ignored; the next poll retries */
      }
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [risk !== null, analyse]); // eslint-disable-line react-hooks/exhaustive-deps

  const chooseOption = (o: DepartureOption) => {
    const local = toLocalInput(new Date(o.departure));
    setDeparture(local);
    void analyse({ departure: local });
  };

  const onReportSubmitted = (r: HazardReport) => {
    setReports((prev) => [...prev.filter((p) => p.id !== r.id), r]);
    setPickedPoint(null);
    void analyse({ silent: true });
  };

  const quickReport = async () => {
    const pos = drive.state.position;
    if (!pos) return;
    try {
      const r = await api.createReport({ location: { lat: pos[0], lon: pos[1] }, category: "dense_fog", severity: "high" });
      onReportSubmitted(r);
      showToast(`Dense fog reported here · confidence ${Math.round(r.confidence * 100)}% ${r.validated ? "(validated)" : "(awaiting corroboration)"}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Report failed");
    }
  };

  const injectFog = async () => {
    const total = drive.state.totalKm;
    const from = Math.min(drive.currentKm() + 4, Math.max(0, total - 9));
    const range = { from_km: Math.round(from * 10) / 10, to_km: Math.round(Math.min(from + 8, total) * 10) / 10 };
    setInjected(range);
    const r = await analyse({ silent: true, inject: range });
    if (r) showToast(`SIMULATED fog pocket added at km ${range.from_km.toFixed(0)}–${range.to_km.toFixed(0)}`);
  };

  const clearFog = () => {
    setInjected(null);
    void analyse({ silent: true, inject: null });
  };

  const startDrive = () => {
    setDriving(true);
    setPanel("none");
    setPickMode(false);
    drive.start();
  };

  const exitDrive = () => {
    drive.reset();
    stopSpeaking();
    setDriving(false);
  };

  const select = (id: string) => {
    setSelectedId(id);
    setPanel("detail");
  };

  const summary = risk?.summary;
  const alert = drive.state.alert;
  // Use the latest scoring of the alerted zone and a live distance to it.
  const alertZone = alert ? zones.find((z) => z.id === alert.zone.id) ?? alert.zone : null;
  const alertWorst = alertZone ? segments.find((s) => s.id === alertZone.worst_segment_id) : undefined;
  const alertDistance = alertZone ? alertZone.start_km - drive.state.km : 0;

  // Clear the banner once the vehicle has left the zone.
  useEffect(() => {
    if (alertZone && drive.state.km > alertZone.end_km) drive.dismissAlert();
  }, [alertZone, drive.state.km]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative h-full overflow-hidden text-slate-100">
      <MapView
        segments={segments}
        routeKey={routeKey}
        hotspots={hotspots}
        reports={reports}
        selectedId={selectedId}
        onSelect={select}
        layers={layers}
        subscribeVehicle={drive.subscribe}
        follow={driving}
        pickMode={pickMode}
        onPick={setPickedPoint}
        pickedPoint={pickedPoint}
      />

      {/* Plan panel */}
      {!driving && (
        <aside
          className={`absolute left-3 top-3 z-10 flex max-h-[calc(100%-1.5rem)] w-[min(400px,calc(100%-1.5rem))] flex-col rounded-2xl border border-slate-700/70 bg-slate-950/92 shadow-2xl backdrop-blur ${
            panelOpen ? "bottom-3" : ""
          }`}
        >
          <header className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
            <span className="text-2xl">❄️</span>
            <div className="min-w-0 flex-1">
              <h1 className="text-lg font-bold leading-tight">FrostGuard</h1>
              <p className="truncate text-xs text-slate-400">Know which stretches will be foggy when you reach them</p>
            </div>
            <button onClick={() => setPanelOpen(!panelOpen)} className="rounded-md px-2 py-1 text-slate-400 hover:bg-slate-800 hover:text-white" aria-label="Toggle panel">
              {panelOpen ? "▴" : "▾"}
            </button>
          </header>

          {panelOpen && (
            <div className="space-y-5 overflow-y-auto p-4">
              <TripPlanner
                origin={origin}
                destination={destination}
                via={via}
                departure={departure}
                loading={loading}
                simulateFog={simulateFog}
                onSimulateFog={setSimulateFog}
                onOrigin={(p) => {
                  setOrigin(p);
                  setVia(null);
                }}
                onDestination={(p) => {
                  setDestination(p);
                  setVia(null);
                }}
                onClearVia={() => setVia(null)}
                onDeparture={setDeparture}
                onAnalyse={() => {
                  setInjected(null);
                  void analyse({ inject: null });
                }}
              />

              {error && <p className="rounded-lg bg-red-950 p-3 text-sm text-red-200">{error}</p>}

              {risk && summary && (
                <section className="rounded-xl border border-slate-800 bg-slate-900 p-3">
                  {(risk.scenario || risk.injected_fog) && (
                    <p className="mb-2 rounded-md bg-fuchsia-900/50 px-2 py-1 text-xs font-semibold text-fuchsia-200">
                      DEMO: part of the weather below is SIMULATED, not a real forecast
                    </p>
                  )}
                  <p className="text-xs uppercase tracking-wide text-slate-400">
                    {mode === "corridor" ? `Monitored corridor · ${risk.corridor?.name ?? ""}` : "Your trip"}
                  </p>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-2xl font-bold" style={{ color: LEVEL_COLOR[summary.max_level] }}>
                      {LEVEL_LABEL[summary.max_level]}
                    </span>
                    <span className="text-sm text-slate-400">worst stretch {summary.max_score}/100</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-300">
                    {risk.route.distance_km} km · {Math.floor(risk.route.duration_min / 60)}h {risk.route.duration_min % 60}m · leave{" "}
                    {new Date(risk.departure).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1 text-[11px]">
                    {(["critical", "high", "moderate", "low"] as const).map((l) => (
                      <span key={l} className="rounded px-1.5 py-0.5 text-slate-950" style={{ background: LEVEL_COLOR[l] }}>
                        {Math.round(summary.km[l])} km {LEVEL_LABEL[l]}
                      </span>
                    ))}
                  </div>
                  <button
                    onClick={startDrive}
                    disabled={!segments.length}
                    className="mt-3 w-full rounded-lg bg-emerald-500 px-4 py-2.5 font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    ▶ Start simulated drive
                  </button>
                  <p className="mt-2 text-[11px] text-slate-500">
                    Updated {timeAgo(risk.generated_at)}
                    {risk.source === "scheduled" ? " by the scheduled refresh" : ""} · {risk.segments.length} stretches of {risk.route.segment_km} km ·
                    route via {risk.route.provider}
                  </p>
                </section>
              )}

              {risk && <DepartureOptions options={risk.departure_options} onChoose={chooseOption} />}
              {risk && <ZoneList segments={segments} zones={zones} selectedId={selectedId} onSelect={select} />}

              <BriefingSignup />

              {risk && (
                <section className="space-y-1 border-t border-slate-800 pt-3 text-[11px] text-slate-500">
                  <p className="font-semibold text-slate-400">Data sources and limits</p>
                  {risk.disclaimers.map((d) => (
                    <p key={d}>• {d}</p>
                  ))}
                  <p>• Base map: {MAP_PROVIDER}.</p>
                </section>
              )}
            </div>
          )}
        </aside>
      )}

      {/* Top right: AWS service status + layers */}
      <div className="pointer-events-none absolute right-3 top-3 z-10 flex flex-col items-end gap-2">
        {health && (
          <div className="pointer-events-auto hidden flex-wrap justify-end gap-1 text-[10px] md:flex">
            <Badge on={USING_AMAZON_MAPS} label="Location Maps" />
            <Badge on={health.routing === "amazon-location"} label="Location Routes" />
            <Badge on={health.store === "dynamodb"} label="DynamoDB" />
            <Badge on={health.bedrock} label="Bedrock" />
            <Badge on={health.polly} label="Polly" />
            <Badge on={health.sns} label="SNS" />
          </div>
        )}
        <LayerToggles layers={layers} onChange={setLayers} />
        {updating && <span className="rounded-full bg-slate-900/90 px-3 py-1 text-xs text-slate-300">Updating risk…</span>}
      </div>

      {/* Drive mode HUD, and the alert on the left so the road ahead stays visible */}
      {driving && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-20 flex w-[min(720px,calc(100%-1.5rem))] -translate-x-1/2 justify-center">
          <DriveHud state={drive.state} />
        </div>
      )}
      {driving && alertZone && (
        <div className="absolute left-3 top-24 z-20 w-[min(400px,calc(100%-1.5rem))]">
          <AlertBanner
            zone={alertZone}
            worst={alertWorst}
            distanceKm={alertDistance}
            onDismiss={() => {
              drive.dismissAlert();
              stopSpeaking();
            }}
            onDetails={() => select(alertZone.worst_segment_id)}
          />
        </div>
      )}

      {/* Right panel: details / report */}
      {panel !== "none" && (
        <div className={`absolute right-3 z-30 w-[min(380px,calc(100%-1.5rem))] overflow-y-auto ${driving ? "bottom-32 top-40" : "bottom-3 top-44"}`}>
          {panel === "detail" && selected && <SegmentDetail segment={selected} onClose={() => setPanel("none")} />}
          {panel === "report" && (
            <ReportDialog
              vehicle={drive.state.position}
              pickedPoint={pickedPoint}
              pickMode={pickMode}
              onPickMode={setPickMode}
              onClose={() => {
                setPanel("none");
                setPickMode(false);
                setPickedPoint(null);
              }}
              onSubmitted={onReportSubmitted}
            />
          )}
        </div>
      )}

      {/* Bottom: drive controls, or report button in plan mode */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-20 flex justify-center">
        {driving ? (
          <div className="w-full max-w-[860px]">
            <DriveBar
              state={drive.state}
              onPlay={drive.start}
              onPause={drive.pause}
              onSeek={drive.seek}
              onSpeed={drive.setSpeed}
              onExit={exitDrive}
              onInjectFog={() => void injectFog()}
              injectBusy={updating}
              fogInjected={injected !== null}
              onClearFog={clearFog}
              onQuickReport={() => void quickReport()}
              onOpenReport={() => setPanel(panel === "report" ? "none" : "report")}
              voiceOn={voiceOn}
              onVoice={(on) => {
                setVoiceOn(on);
                if (!on) stopSpeaking();
              }}
              lang={lang}
              onLang={setLang}
            />
          </div>
        ) : (
          <div className="pointer-events-auto ml-auto flex gap-2 lg:mr-16">
            <button
              onClick={() => setPanel(panel === "report" ? "none" : "report")}
              className="rounded-full bg-orange-500 px-4 py-2 text-sm font-semibold text-slate-950 shadow-lg hover:bg-orange-400"
            >
              ⚠ Report hazard
            </button>
            <Legend />
          </div>
        )}
      </div>

      {toast && (
        <div className="absolute bottom-36 left-1/2 z-40 -translate-x-1/2 rounded-full bg-slate-900/95 px-4 py-2 text-sm text-slate-100 shadow-xl">{toast}</div>
      )}
    </div>
  );
}

function Badge({ on, label }: { on: boolean; label: string }) {
  return (
    <span
      title={on ? `${label}: connected` : `${label}: not connected (local fallback in use)`}
      className={`rounded-full px-2 py-0.5 backdrop-blur ${on ? "bg-orange-500/25 text-orange-200" : "bg-slate-900/80 text-slate-500"}`}
    >
      {on ? "●" : "○"} {label}
    </span>
  );
}

function Legend() {
  return (
    <div className="hidden items-center gap-2 rounded-full bg-slate-950/90 px-3 py-2 text-[11px] text-slate-300 shadow-lg sm:flex">
      {(["low", "moderate", "high", "critical"] as const).map((l) => (
        <span key={l} className="flex items-center gap-1">
          <span className="h-2 w-3 rounded-sm" style={{ background: LEVEL_COLOR[l] }} />
          {LEVEL_LABEL[l]}
        </span>
      ))}
      <span className="flex items-center gap-1">
        <span className="h-2.5 w-2.5 rounded-full border border-purple-400 bg-purple-500/30" /> Hotspot
      </span>
      <span className="flex items-center gap-1">
        <span className="h-2.5 w-2.5 rounded-full bg-red-500" /> Report
      </span>
    </div>
  );
}
