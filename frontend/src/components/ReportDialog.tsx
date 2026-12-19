import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { dictate, dictationSupported } from "../lib/dictation";
import type { LatLon } from "../lib/geo";
import { CATEGORY_LABEL } from "../lib/risk";
import type { HazardCategory, HazardReport, Severity } from "../types";

interface Props {
  vehicle: LatLon | null;
  pickedPoint: LatLon | null;
  pickMode: boolean;
  onPickMode: (on: boolean) => void;
  onClose: () => void;
  onSubmitted: (r: HazardReport) => void;
}

const CATEGORIES = Object.keys(CATEGORY_LABEL) as HazardCategory[];
type Source = "gps" | "map" | "vehicle";

export function ReportDialog({ vehicle, pickedPoint, pickMode, onPickMode, onClose, onSubmitted }: Props) {
  const [source, setSource] = useState<Source>(vehicle ? "vehicle" : "map");
  const [gps, setGps] = useState<LatLon | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [category, setCategory] = useState<HazardCategory | "">("");
  const [severity, setSeverity] = useState<Severity>("high");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HazardReport | null>(null);

  const location = source === "gps" ? gps : source === "vehicle" ? vehicle : pickedPoint;

  const [listening, setListening] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const startDictation = (lang: string) => {
    setError(null);
    stopRef.current = dictate(
      lang,
      (t) => setDescription((d) => (d ? `${d} ${t}` : t).slice(0, 500)),
      (err) => {
        setListening(false);
        if (err && err !== "aborted" && err !== "no-speech") setError(`Voice input failed: ${err}`);
      },
    );
    setListening(Boolean(stopRef.current));
  };
  const stopDictation = () => stopRef.current?.();
  useEffect(() => () => stopRef.current?.(), []);

  const useGps = () => {
    setSource("gps");
    onPickMode(false);
    setGpsError(null);
    if (!navigator.geolocation) return setGpsError("Geolocation is not available in this browser.");
    navigator.geolocation.getCurrentPosition(
      (pos) => setGps([pos.coords.latitude, pos.coords.longitude]),
      (err) => setGpsError(err.message),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const submit = async () => {
    if (!location) return setError("Choose a location first.");
    if (!category && !description.trim()) return setError("Pick a hazard type or describe what you see.");
    setBusy(true);
    setError(null);
    try {
      const r = await api.createReport({
        location: { lat: location[0], lon: location[1] },
        category: category || undefined,
        severity,
        description: description.trim() || undefined,
      });
      setResult(r);
      onPickMode(false);
      onSubmitted(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not submit the report.");
    } finally {
      setBusy(false);
    }
  };

  const tab = (s: Source, label: string, onClick: () => void, disabled = false) => (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium disabled:opacity-40 ${
        source === s ? "bg-sky-500 text-slate-950" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/95 p-4 shadow-2xl backdrop-blur">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-semibold text-slate-100">Report a hazard</h3>
        <button onClick={onClose} className="text-slate-400 hover:text-white" aria-label="Close">
          ✕
        </button>
      </div>

      {result ? (
        <div className="space-y-2 text-sm text-slate-200">
          <p className="font-semibold text-emerald-300">Thanks, report received.</p>
          <p>
            Recorded as <b>{CATEGORY_LABEL[result.category]}</b> ({result.severity})
            {result.classification && result.classification.method !== "none" && (
              <span className="text-slate-400"> · classified by {result.classification.method === "bedrock" ? "Amazon Bedrock" : "keyword rules"}</span>
            )}
          </p>
          <p>
            Confidence {Math.round(result.confidence * 100)}% ·{" "}
            {result.validated ? "validated: other drivers will see a warning" : "awaiting corroboration from nearby drivers or the forecast"}
          </p>
          <p className="text-xs text-slate-400">Expires automatically at {new Date(result.expires_at).toLocaleTimeString()}.</p>
          <button onClick={() => setResult(null)} className="text-sm text-sky-400 underline">
            Report another
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <span className="text-xs font-medium uppercase tracking-wide text-slate-400">Location</span>
            <div className="mt-1 flex gap-1.5">
              {tab("vehicle", "Simulated car", () => { setSource("vehicle"); onPickMode(false); }, !vehicle)}
              {tab("gps", "My GPS", useGps)}
              {tab("map", pickMode ? "Click map…" : "Pick on map", () => { setSource("map"); onPickMode(true); })}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {location ? `${location[0].toFixed(4)}, ${location[1].toFixed(4)}` : gpsError ?? "No location yet"}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c === category ? "" : c)}
                className={`rounded-md px-2 py-1.5 text-xs ${
                  c === category ? "bg-orange-500 text-slate-950" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>

          <div className="flex gap-1.5">
            {(["low", "medium", "high"] as Severity[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSeverity(s)}
                className={`flex-1 rounded-md px-2 py-1.5 text-xs capitalize ${
                  s === severity ? "bg-slate-200 text-slate-950" : "bg-slate-800 text-slate-300"
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value.slice(0, 500))}
            rows={3}
            placeholder="Optional: what do you see? e.g. 'Toll plaza ke aage zero visibility hai, truck khada hai'"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-sky-500"
          />
          {dictationSupported() && (
            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => (listening ? stopDictation() : startDictation("hi-IN"))}
                className={`rounded-md px-2 py-1.5 ${listening ? "bg-red-500 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
              >
                {listening ? "■ Stop" : "🎤 Speak (Hindi)"}
              </button>
              {!listening && (
                <button type="button" onClick={() => startDictation("en-IN")} className="rounded-md bg-slate-800 px-2 py-1.5 text-slate-300 hover:bg-slate-700">
                  🎤 Speak (English)
                </button>
              )}
              <span className="text-slate-500">Free text is classified by Amazon Bedrock</span>
            </div>
          )}

          {error && <p className="text-sm text-red-300">{error}</p>}
          <button
            onClick={submit}
            disabled={busy}
            className="w-full rounded-lg bg-orange-500 px-4 py-2 font-semibold text-slate-950 hover:bg-orange-400 disabled:opacity-50"
          >
            {busy ? "Submitting…" : "Submit report"}
          </button>
        </div>
      )}
    </div>
  );
}
