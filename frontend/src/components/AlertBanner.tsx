import { LEVEL_ADVICE, LEVEL_COLOR, formatVisibility } from "../lib/risk";
import type { Segment, Zone } from "../types";

interface Props {
  zone: Zone;
  worst: Segment | undefined;
  distanceKm: number;
  onDismiss: () => void;
  onDetails: () => void;
}

export function AlertBanner({ zone, worst, distanceKm, onDismiss, onDetails }: Props) {
  const simulated = worst?.weather?.simulated;
  // distanceKm is live: negative once the vehicle is inside the zone.
  const left = zone.end_km - (zone.start_km - distanceKm);
  const dist =
    distanceKm <= 0
      ? `· ${Math.max(0, left).toFixed(1)} km LEFT`
      : distanceKm < 1
        ? `IN ${Math.round((distanceKm * 1000) / 50) * 50} m`
        : `IN ${distanceKm.toFixed(1)} km`;
  return (
    <div role="alert" className="fg-alert rounded-2xl border-2 border-white/80 p-4 text-slate-950 shadow-2xl" style={{ background: LEVEL_COLOR[zone.level] }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xl font-black tracking-wide">
            ⚠ {zone.level.toUpperCase()} RISK {dist}
          </p>
          <p className="font-semibold">
            {zone.name} · {zone.length_km} km
          </p>
        </div>
        <button onClick={onDismiss} className="text-lg font-bold" aria-label="Dismiss alert">
          ✕
        </button>
      </div>
      <ul className="mt-2 space-y-0.5 text-sm font-medium">
        <li>
          {simulated ? "SIMULATED" : "Forecast"} visibility: {formatVisibility(worst?.weather?.visibility)}
        </li>
        {worst?.reasons
          .filter((r) => !r.includes("visibility about"))
          .slice(0, 2)
          .map((r) => <li key={r}>• {r}</li>)}
      </ul>
      <p className="mt-2 text-sm font-semibold">{LEVEL_ADVICE[zone.level]}</p>
      <button onClick={onDetails} className="mt-1 text-sm font-bold underline">
        Why is this risky?
      </button>
    </div>
  );
}
