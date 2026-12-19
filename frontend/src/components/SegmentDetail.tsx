import { LEVEL_ADVICE, LEVEL_COLOR, LEVEL_LABEL, formatVisibility } from "../lib/risk";
import type { Segment } from "../types";

interface Props {
  segment: Segment;
  onClose: () => void;
}

/** Explains why a stretch got its score: factor contributions, floors and reasons. */
export function SegmentDetail({ segment: s, onClose }: Props) {
  const w = s.weather;
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/95 p-4 shadow-2xl backdrop-blur">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-100">{s.name}</h3>
          <p className="text-xs text-slate-400">You would reach this stretch around {s.eta_local}</p>
        </div>
        <button onClick={onClose} className="text-slate-400 hover:text-white" aria-label="Close">
          ✕
        </button>
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-3xl font-bold" style={{ color: LEVEL_COLOR[s.level] }}>
          {s.score}
        </span>
        <span className="text-slate-400">/100</span>
        <span className="ml-1 rounded px-2 py-0.5 text-xs font-semibold text-slate-950" style={{ background: LEVEL_COLOR[s.level] }}>
          {LEVEL_LABEL[s.level].toUpperCase()}
        </span>
      </div>
      <p className="mt-1 text-sm text-slate-300">{LEVEL_ADVICE[s.level]}</p>

      <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">Why</h4>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-200">
        {s.reasons.length ? s.reasons.map((r) => <li key={r}>{r}</li>) : <li>No significant risk factors.</li>}
      </ul>
      {s.floor && (
        <p className="mt-2 rounded-md bg-red-950/60 p-2 text-xs text-red-200">
          Safety floor applied: {s.floor.reason} (minimum {s.floor.value}). Weighted score alone was {s.weighted_score}.
        </p>
      )}

      <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">Score breakdown</h4>
      <div className="mt-1 space-y-1.5">
        {s.factors.map((f) => (
          <div key={f.key} className="text-xs">
            <div className="flex justify-between text-slate-300">
              <span>
                {f.label} <span className="text-slate-500">× {f.weight}</span>
              </span>
              <span>
                {f.value} → +{f.contribution}
              </span>
            </div>
            <div className="mt-0.5 h-1.5 rounded bg-slate-800">
              <div className="h-1.5 rounded bg-sky-500" style={{ width: `${f.value}%` }} />
            </div>
          </div>
        ))}
      </div>

      {w && (
        <>
          <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">
            {w.simulated ? (
              <span className="text-fuchsia-300">Simulated demo weather at {w.time.slice(11)} (not a real forecast)</span>
            ) : (
              <>Forecast at {w.time.slice(11)} (Open-Meteo model)</>
            )}
          </h4>
          <dl className="mt-1 grid grid-cols-3 gap-2 text-xs">
            <Stat label="Visibility" value={formatVisibility(w.visibility)} />
            <Stat label="Temp / dew pt" value={`${w.temperature_2m ?? "–"}° / ${w.dew_point_2m ?? "–"}°`} />
            <Stat label="Humidity" value={`${w.relative_humidity_2m ?? "–"}%`} />
            <Stat label="Wind" value={`${w.wind_speed_10m ?? "–"} km/h`} />
            <Stat label="Rain" value={`${w.precipitation ?? 0} mm`} />
            <Stat label="Low cloud" value={`${w.cloud_cover_low ?? "–"}%`} />
          </dl>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-slate-800/70 px-2 py-1.5">
      <dt className="text-[10px] uppercase text-slate-400">{label}</dt>
      <dd className="font-medium text-slate-100">{value}</dd>
    </div>
  );
}
