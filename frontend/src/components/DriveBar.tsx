import { SPEEDS, type DriveState, type Speed } from "../hooks/useDriveSimulation";
import type { VoiceLang } from "../lib/alerts";

interface Props {
  state: DriveState;
  onPlay: () => void;
  onPause: () => void;
  onSeek: (km: number) => void;
  onSpeed: (s: Speed) => void;
  onExit: () => void;
  onInjectFog: () => void;
  injectBusy: boolean;
  fogInjected: boolean;
  onClearFog: () => void;
  onQuickReport: () => void;
  onOpenReport: () => void;
  voiceOn: boolean;
  onVoice: (on: boolean) => void;
  lang: VoiceLang;
  onLang: (l: VoiceLang) => void;
}

const btn = "rounded-full px-3 py-2 text-sm font-semibold shadow-lg disabled:opacity-50";

export function DriveBar(p: Props) {
  const s = p.state;
  return (
    <div className="pointer-events-auto space-y-2 rounded-2xl border border-slate-700/70 bg-slate-950/90 p-3 shadow-2xl backdrop-blur">
      <input
        type="range"
        min={0}
        max={Math.max(1, s.totalKm)}
        step={0.5}
        value={s.km}
        onChange={(e) => p.onSeek(Number(e.target.value))}
        className="w-full accent-sky-400"
        aria-label="Position along route"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={s.running ? p.onPause : p.onPlay} className={`${btn} bg-sky-500 text-slate-950 hover:bg-sky-400`}>
          {s.running ? "⏸ Pause" : "▶ Drive"}
        </button>
        <div className="flex overflow-hidden rounded-full bg-slate-800 text-xs shadow-lg">
          {SPEEDS.map((sp, i) => (
            <button
              key={sp}
              onClick={() => p.onSpeed(sp)}
              className={`px-2.5 py-2 ${s.speed === sp ? "bg-slate-200 text-slate-950" : "text-slate-300 hover:bg-slate-700"}`}
            >
              {["1×", "3×", "6×"][i]}
            </button>
          ))}
        </div>
        {p.fogInjected ? (
          <button onClick={p.onClearFog} className={`${btn} bg-fuchsia-900 text-fuchsia-100 hover:bg-fuchsia-800`}>
            Clear simulated fog
          </button>
        ) : (
          <button
            onClick={p.onInjectFog}
            disabled={p.injectBusy || !s.position}
            title="Demo control: adds a clearly labelled SIMULATED fog pocket a few km ahead"
            className={`${btn} bg-fuchsia-600 text-white hover:bg-fuchsia-500`}
          >
            {p.injectBusy ? "Injecting…" : "🌫 Simulate fog ahead"}
          </button>
        )}
        <button onClick={p.onQuickReport} disabled={!s.position} className={`${btn} bg-orange-500 text-slate-950 hover:bg-orange-400`}>
          ⚠ Fog here
        </button>
        <button onClick={p.onOpenReport} className={`${btn} bg-slate-800 text-slate-100 hover:bg-slate-700`}>
          Report…
        </button>
        <button onClick={() => p.onVoice(!p.voiceOn)} className={`${btn} bg-slate-800 text-slate-100 hover:bg-slate-700`} aria-label="Toggle voice">
          {p.voiceOn ? "🔊" : "🔇"}
        </button>
        <div className="flex overflow-hidden rounded-full bg-slate-800 text-xs shadow-lg">
          {(["en-IN", "hi-IN"] as VoiceLang[]).map((l) => (
            <button
              key={l}
              onClick={() => p.onLang(l)}
              className={`px-2.5 py-2 ${p.lang === l ? "bg-slate-200 text-slate-950" : "text-slate-300 hover:bg-slate-700"}`}
            >
              {l === "en-IN" ? "EN" : "हिंदी"}
            </button>
          ))}
        </div>
        <button onClick={p.onExit} className={`${btn} ml-auto bg-slate-800 text-slate-100 hover:bg-slate-700`}>
          ✕ Exit drive
        </button>
      </div>
    </div>
  );
}
