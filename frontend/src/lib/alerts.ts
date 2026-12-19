import type { HazardCategory, HazardReport, RiskLevel, Segment, Zone } from "../types";
import { CATEGORY_LABEL, formatVisibility } from "./risk";

export type VoiceLang = "en-IN" | "hi-IN";

const TOWN_HI: Record<string, string> = {
  Jaipur: "जयपुर", Amer: "आमेर", Chandwaji: "चंदवाजी", Shahpura: "शाहपुरा", Paota: "पावटा",
  Kotputli: "कोटपुतली", Behror: "बहरोड़", Neemrana: "नीमराना", Shahjahanpur: "शाहजहाँपुर", Bawal: "बावल",
  Rewari: "रेवाड़ी", Dharuhera: "धारूहेड़ा", Manesar: "मानेसर", Gurugram: "गुरुग्राम", Delhi: "दिल्ली",
  Alwar: "अलवर", Agra: "आगरा", Mathura: "मथुरा", Panipat: "पानीपत", Karnal: "करनाल", Ambala: "अंबाला",
};

const LEVEL_HI: Record<RiskLevel, string> = { low: "कम", moderate: "मध्यम", high: "गंभीर", critical: "अत्यंत गंभीर" };

const CATEGORY_HI: Record<HazardCategory, string> = {
  dense_fog: "घने कोहरे", poor_visibility: "कम दृश्यता", obstruction: "सड़क पर रुकावट", accident: "दुर्घटना",
  slippery_road: "फिसलन भरी सड़क", poor_lighting: "कम रोशनी", other: "खतरे",
};

export function townOf(name: string): string | null {
  const m = /^Near (.+?) \(/.exec(name) ?? /^(.+?) \(km/.exec(name);
  return m ? m[1] : null;
}

function distanceEn(km: number): string {
  if (km < 0.15) return "now";
  if (km < 1) return `in ${Math.round((km * 1000) / 100) * 100} metres`;
  return `in ${km < 10 ? km.toFixed(1) : Math.round(km)} kilometres`;
}

function distanceHi(km: number): string {
  if (km < 0.15) return "अभी";
  if (km < 1) return `${Math.round((km * 1000) / 100) * 100} मीटर आगे`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} किलोमीटर आगे`;
}

/**
 * Deterministic spoken alert for a hazard zone. Built on the client from engine output so
 * the live alert path never waits for an LLM. Facts come only from the risk engine.
 */
export function zoneAlertText(zone: Zone, worst: Segment | undefined, reports: HazardReport[], distanceKm: number, lang: VoiceLang): string {
  const town = townOf(zone.name);
  const vis = worst?.weather?.visibility;
  const report = reports.find((r) => worst?.report_ids.includes(r.id) && r.validated);
  const len = zone.length_km < 1 ? 1 : Math.round(zone.length_km);

  if (lang === "hi-IN") {
    const where = town ? `${TOWN_HI[town] ?? town} के पास ` : "";
    const parts = [`सावधान। ${distanceHi(distanceKm)} ${where}${LEVEL_HI[zone.level]} खतरा है, लगभग ${len} किलोमीटर तक।`];
    if (vis != null && vis < 1000) parts.push(`दृश्यता लगभग ${Math.round(vis / 10) * 10} मीटर।`);
    if (report) parts.push(`ड्राइवरों ने ${CATEGORY_HI[report.category]} की सूचना दी है।`);
    parts.push("गति धीमी रखें, लो बीम और फॉग लैंप चालू करें, और आगे की गाड़ी से दूरी बनाए रखें।");
    return parts.join(" ");
  }

  const where = town ? ` near ${town}` : "";
  const parts = [`Caution. ${zone.level === "critical" ? "Critical" : "High"} risk ${distanceEn(distanceKm)}${where}, for about ${len} kilometres.`];
  if (vis != null && vis < 1000) parts.push(`Visibility about ${formatVisibility(vis).replace(" m", " metres")}.`);
  if (report) parts.push(`Drivers have reported ${CATEGORY_LABEL[report.category].toLowerCase()}.`);
  parts.push("Slow down, use low beam and fog lamps, and keep a long gap.");
  return parts.join(" ");
}
