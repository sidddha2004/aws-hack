import type { Layers } from "./MapView";

const LABELS: Record<keyof Layers, string> = {
  risk: "Road risk",
  fog: "Fog heatmap",
  hotspots: "Hotspots",
  reports: "Driver reports",
};

export function LayerToggles({ layers, onChange }: { layers: Layers; onChange: (l: Layers) => void }) {
  return (
    <div className="pointer-events-auto rounded-2xl border border-slate-700/70 bg-slate-950/85 p-2 text-xs shadow-xl backdrop-blur">
      <p className="px-1 pb-1 font-semibold uppercase tracking-wide text-slate-400">Layers</p>
      {(Object.keys(LABELS) as (keyof Layers)[]).map((k) => (
        <label key={k} className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-slate-200 hover:bg-slate-800">
          <input type="checkbox" checked={layers[k]} onChange={(e) => onChange({ ...layers, [k]: e.target.checked })} className="accent-sky-400" />
          {LABELS[k]}
        </label>
      ))}
    </div>
  );
}
