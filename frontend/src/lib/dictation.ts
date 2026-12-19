/** Minimal wrapper over the Web Speech recognition API (Chrome/Edge). Returns null when unsupported. */

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type RecognitionCtor = new () => RecognitionLike;

function ctor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const dictationSupported = () => ctor() !== null;

export function dictate(lang: string, onText: (t: string) => void, onDone: (error?: string) => void): (() => void) | null {
  const C = ctor();
  if (!C) return null;
  const r = new C();
  r.lang = lang;
  r.interimResults = false;
  r.maxAlternatives = 1;
  r.onresult = (e) => onText(e.results[0]?.[0]?.transcript ?? "");
  r.onerror = (e) => onDone(e.error);
  r.onend = () => onDone();
  r.start();
  return () => r.stop();
}
