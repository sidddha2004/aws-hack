import type { HazardCategory, RiskLevel } from "../types";

export const LEVEL_COLOR: Record<RiskLevel, string> = {
  low: "#22c55e",
  moderate: "#eab308",
  high: "#f97316",
  critical: "#ef4444",
};

export const LEVEL_LABEL: Record<RiskLevel, string> = {
  low: "Low",
  moderate: "Moderate",
  high: "High",
  critical: "Critical",
};

export const LEVEL_ADVICE: Record<RiskLevel, string> = {
  low: "Normal caution.",
  moderate: "Stay alert and keep extra distance.",
  high: "Slow down, use low beams and fog lamps, avoid overtaking.",
  critical: "Consider delaying the trip. If you must drive: crawl speed, hazard lights only when stopped, never stop on the carriageway.",
};

export const CATEGORY_LABEL: Record<HazardCategory, string> = {
  dense_fog: "Dense fog",
  poor_visibility: "Poor visibility",
  obstruction: "Road obstruction",
  accident: "Accident",
  slippery_road: "Slippery road",
  poor_lighting: "Poor lighting",
  other: "Other",
};

export function formatVisibility(m: number | null | undefined): string {
  if (m == null) return "n/a";
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export function timeAgo(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  return `${Math.round(mins / 60)} h ago`;
}
