import { LEVEL_COLOR, LEVEL_LABEL } from "../lib/risk";
import type { DepartureOption } from "../types";

interface Props {
  options: DepartureOption[];
  onChoose: (o: DepartureOption) => void;
}

/** Bar per departure time: height = worst segment score. Highlights the lowest-risk option. */
export function DepartureOptions({ options, onChoose }: Props) {
  if (options.length === 0) return null;
  const requested = options.find((o) => o.is_requested);
  const best = options.find((o) => o.is_best);
  const severeKm = (o: DepartureOption) => Math.round(o.summary.km.critical + o.summary.km.high);
  const improves =
    requested && best && best !== requested && (severeKm(best) < severeKm(requested) || best.summary.max_score < requested.summary.max_score - 5);

  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-slate-200">When should you leave?</h3>
      {improves && best && requested && (
        <p className="mb-3 rounded-lg border border-emerald-700/60 bg-emerald-900/30 p-2.5 text-sm text-emerald-200">
          Leaving at <b>{best.departure_local}</b> instead of {requested.departure_local}: worst stretch drops from{" "}
          {LEVEL_LABEL[requested.summary.max_level]} ({requested.summary.max_score}) to {LEVEL_LABEL[best.summary.max_level]} (
          {best.summary.max_score}); high/critical road {severeKm(requested)} km → {severeKm(best)} km.
        </p>
      )}
      <div className="flex h-28 items-end gap-1.5">
        {options.map((o) => (
          <button
            key={o.departure}
            onClick={() => onChoose(o)}
            title={`${o.departure_local}: worst ${o.summary.max_score}/100, ${Math.round(o.summary.km.critical)} km critical, ${Math.round(o.summary.km.high)} km high`}
            className={`group flex h-full flex-1 flex-col items-center justify-end gap-1 rounded-md p-0.5 ${
              o.is_requested ? "bg-slate-700/60" : "hover:bg-slate-800"
            }`}
          >
            <span className="text-[10px] text-slate-400">{o.summary.max_score}</span>
            <span
              className={`w-full rounded-sm ${o.is_best ? "ring-2 ring-emerald-400" : ""}`}
              style={{ height: `${Math.max(6, o.summary.max_score) * 0.7}%`, background: LEVEL_COLOR[o.summary.max_level] }}
            />
            <span className="text-[10px] leading-none text-slate-300">{o.departure_local.split(" ")[1]}</span>
          </button>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-slate-500">Bar = worst stretch at the time you would reach it. Green ring = lowest risk. Click to re-plan.</p>
    </section>
  );
}
