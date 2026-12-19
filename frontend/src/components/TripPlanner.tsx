import type { Place } from "../types";
import { PlaceInput } from "./PlaceInput";

interface Props {
  origin: Place;
  destination: Place;
  via: Place | null;
  departure: string; // datetime-local value
  loading: boolean;
  simulateFog: boolean;
  onSimulateFog: (on: boolean) => void;
  onOrigin: (p: Place) => void;
  onDestination: (p: Place) => void;
  onClearVia: () => void;
  onDeparture: (v: string) => void;
  onAnalyse: () => void;
}

export function TripPlanner(p: Props) {
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        p.onAnalyse();
      }}
    >
      <PlaceInput label="From" value={p.origin} onChange={p.onOrigin} />
      <PlaceInput label="To" value={p.destination} onChange={p.onDestination} />
      {p.via && (
        <div className="flex items-center justify-between rounded-md bg-slate-800/60 px-3 py-1.5 text-xs text-slate-300">
          <span>Via {p.via.name} (keeps the route on NH48)</span>
          <button type="button" onClick={p.onClearVia} className="text-slate-400 hover:text-white">
            remove
          </button>
        </div>
      )}
      <label className="block">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-400">Departure</span>
        <input
          type="datetime-local"
          value={p.departure}
          onChange={(e) => p.onDeparture(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100 outline-none focus:border-sky-500 [color-scheme:dark]"
        />
      </label>
      <label className="flex items-start gap-2 text-xs text-slate-400">
        <input
          type="checkbox"
          checked={p.simulateFog}
          onChange={(e) => p.onSimulateFog(e.target.checked)}
          className="mt-0.5 accent-fuchsia-500"
        />
        <span>
          Demo scenario: overlay <b className="text-fuchsia-300">simulated</b> dense fog on the middle of the route (04:00–10:00).
          Clearly labelled; use when the real forecast is clear.
        </span>
      </label>
      <button
        type="submit"
        disabled={p.loading}
        className="w-full rounded-lg bg-sky-500 px-4 py-2.5 font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
      >
        {p.loading ? "Analysing route…" : "Analyse route"}
      </button>
    </form>
  );
}
