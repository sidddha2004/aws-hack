import { api } from "../api";
import type { VoiceLang } from "./alerts";

let pollyAvailable: boolean | null = null;
let current: HTMLAudioElement | null = null;
const cache = new Map<string, string>(); // text+lang -> data URL, so repeated alerts play instantly

function browserSpeak(text: string, lang: VoiceLang) {
  if (!("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-").startsWith(lang.slice(0, 2)));
  if (voice) u.voice = voice;
  window.speechSynthesis.speak(u);
}

/** Speak with Amazon Polly (Kajal, en-IN / hi-IN) when the backend has it enabled, else the browser voice. */
export async function speak(text: string, lang: VoiceLang = "en-IN"): Promise<"polly" | "browser"> {
  stopSpeaking();
  if (pollyAvailable !== false) {
    try {
      const key = `${lang}|${text}`;
      let url = cache.get(key);
      if (!url) {
        const { audio_base64, content_type } = await api.speak(text, lang);
        url = `data:${content_type};base64,${audio_base64}`;
        cache.set(key, url);
      }
      pollyAvailable = true;
      current = new Audio(url);
      await current.play();
      return "polly";
    } catch {
      // 501 when Polly is disabled (local dev); autoplay blocks also land here.
      pollyAvailable = pollyAvailable === true;
    }
  }
  browserSpeak(text, lang);
  return "browser";
}

export function stopSpeaking(): void {
  current?.pause();
  current = null;
  window.speechSynthesis?.cancel();
}
