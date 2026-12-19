import { LEVEL_COLOR, LEVEL_LABEL } from "../lib/risk";
import type { Segment, Zone } from "../types";

interface Props {
  segments: Segment[];
  zones: Zone[];
  selectedId: string | null;
  onSelect: (segmentId: string) => void;
}

/** Route strip (every 2 km stretch, to scale) plus the list of stretches to watch. */
export function ZoneList({ segments, zones, selectedId, onSelect }: Props) {
  const total = segments[segments.length - 1]?.end_km || 1;
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-slate-200">Along the route</h3>
      <div className="flex h-4 w-full overflow-hidden rounded-full bg-slate-800" role="list" aria-label="Risk along the route">
        {segments.map((s) => (
          <button
            key={s.id}
            role="listitem"
            title={`${s.name}: ${LEVEL_LABEL[s.level]} ${s.score}/100 at ${s.eta_local}`}
            onClick={() => onSelect(s.id)}
            className={s.id === selectedId ? "outline outline-2 outline-white" : ""}
            style={{ width: `${((s.end_km - s.start_km) / total) * 100}%`, background: LEVEL_COLOR[s.level] }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-slate-500">
        <span>start</span>
        <span>{Math.round(total)} km</span>
      </div>

      <h3 className="mb-1 mt-3 text-sm font-semibold text-slate-200">Stretches to watch</h3>
      {zones.length === 0 ? (
        <p className="rounded-lg bg-emerald-950/50 p-2.5 text-sm text-emerald-200">No High or Critical stretches for this departure time.</p>
      ) : (
        <ul className="space-y-1">
          {zones.map((z) => (
            <li key={z.id}>
              <button
                onClick={() => onSelect(z.worst_segment_id)}
                className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition ${
                  z.segment_ids.includes(selectedId ?? "") ? "bg-slate-700" : "hover:bg-slate-800"
                }`}
              >
                <span className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: LEVEL_COLOR[z.level] }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-slate-100">{z.name}</span>
                  <span className="text-xs text-slate-400">
                    {z.length_km} km · you reach it {z.eta_start}
                    {z.eta_end !== z.eta_start ? `–${z.eta_end}` : ""}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block font-semibold" style={{ color: LEVEL_COLOR[z.level] }}>
                    {z.max_score}
                  </span>
                  <span className="text-[10px] uppercase text-slate-400">{LEVEL_LABEL[z.level]}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
