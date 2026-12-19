import { useEffect, useId, useState } from "react";
import { api } from "../api";
import type { Place } from "../types";

interface Props {
  label: string;
  value: Place;
  onChange: (p: Place) => void;
}

/** Text input with suggestions from /api/places (presets, then Amazon Location / Nominatim). */
export function PlaceInput({ label, value, onChange }: Props) {
  const listId = useId();
  const [text, setText] = useState(value.name);
  const [options, setOptions] = useState<Place[]>([]);

  useEffect(() => setText(value.name), [value.name]);

  useEffect(() => {
    if (text === value.name) return;
    const t = window.setTimeout(() => {
      api.places(text).then(setOptions).catch(() => setOptions([]));
    }, 300);
    return () => window.clearTimeout(t);
  }, [text, value.name]);

  const choose = (name: string) => {
    const match = options.find((o) => o.name === name);
    if (match) onChange(match);
  };

  return (
    <label className="block">
      <span className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</span>
      <input
        list={listId}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          choose(e.target.value);
        }}
        onFocus={() => options.length === 0 && api.places("").then(setOptions).catch(() => undefined)}
        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100 outline-none focus:border-sky-500"
        placeholder="Search a city or town"
      />
      <datalist id={listId}>
        {options.map((o) => (
          <option key={`${o.name}-${o.lat}`} value={o.name} />
        ))}
      </datalist>
    </label>
  );
}
