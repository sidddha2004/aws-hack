import type { DriveState } from "../hooks/useDriveSimulation";
import { LEVEL_COLOR, LEVEL_LABEL, formatVisibility } from "../lib/risk";

/** Glanceable heads-up display shown while driving. */
export function DriveHud({ state }: { state: DriveState }) {
  const seg = state.currentSegment;
  if (!seg) return null;
  const w = seg.weather;
  const next = state.inZone ? null : state.nextZone;
  return (
    <div className="pointer-events-auto flex flex-wrap items-stretch justify-center gap-2 text-slate-100">
      <Pill>
        <span className="text-[10px] uppercase text-slate-400">Risk here</span>
        <span className="text-lg font-black" style={{ color: LEVEL_COLOR[seg.level] }}>
          {seg.score} <span className="text-xs font-bold">{LEVEL_LABEL[seg.level].toUpperCase()}</span>
        </span>
      </Pill>
      <Pill>
        <span className="text-[10px] uppercase text-slate-400">{w?.simulated ? "Visibility (SIMULATED)" : "Visibility (forecast)"}</span>
        <span className={`text-lg font-black ${w?.simulated ? "text-fuchsia-300" : ""}`}>{formatVisibility(w?.visibility)}</span>
      </Pill>
      <Pill>
        <span className="text-[10px] uppercase text-slate-400">{state.inZone ? "In hazard zone" : "Next hazard"}</span>
        {state.inZone ? (
          <span className="text-sm font-bold" style={{ color: LEVEL_COLOR[state.inZone.level] }}>
            {LEVEL_LABEL[state.inZone.level]} · {(state.inZone.end_km - state.km).toFixed(1)} km left
          </span>
        ) : next ? (
          <span className="text-sm font-bold" style={{ color: LEVEL_COLOR[next.zone.level] }}>
            {LEVEL_LABEL[next.zone.level]} in {next.distanceKm.toFixed(1)} km
          </span>
        ) : (
          <span className="text-sm font-bold text-emerald-400">None on route</span>
        )}
      </Pill>
      <Pill>
        <span className="text-[10px] uppercase text-slate-400">Simulated drive</span>
        <span className="text-sm font-bold">
          km {state.km.toFixed(0)} / {state.totalKm.toFixed(0)} · ETA {seg.eta_local}
        </span>
      </Pill>
    </div>
  );
}

function Pill({ children }: { children: React.ReactNode }) {
  return <div className="flex min-w-[120px] flex-col rounded-2xl border border-slate-700/70 bg-slate-950/85 px-3 py-1.5 shadow-xl backdrop-blur">{children}</div>;
}
