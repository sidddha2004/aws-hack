export type RiskLevel = "low" | "moderate" | "high" | "critical";

export interface Place {
  name: string;
  lat: number;
  lon: number;
}

export interface Weather {
  time: string;
  temperature_2m: number | null;
  relative_humidity_2m: number | null;
  dew_point_2m: number | null;
  visibility: number | null;
  wind_speed_10m: number | null;
  precipitation: number | null;
  cloud_cover: number | null;
  cloud_cover_low: number | null;
  weather_code: number | null;
  is_day: number | null;
  simulated?: boolean;
}

export type Scenario = "dense-fog-demo";

export interface Factor {
  key: "fog" | "history" | "road" | "time";
  label: string;
  value: number;
  weight: number;
  contribution: number;
  detail?: string;
}

export interface Hotspot {
  id: string;
  name: string;
  lat: number;
  lon: number;
  weight: number;
  note: string;
  source: string;
  verified: boolean;
}

export interface Segment {
  id: string;
  index: number;
  name: string;
  start_km: number;
  end_km: number;
  eta: string;
  eta_local: string;
  weather: Weather | null;
  hotspots: Hotspot[];
  report_ids: string[];
  score: number;
  level: RiskLevel;
  weighted_score: number;
  floor: { value: number; reason: string } | null;
  factors: Factor[];
  reasons: string[];
  coords: [number, number][];
}

export interface Summary {
  max_score: number;
  max_level: RiskLevel;
  mean_score: number;
  counts: Record<RiskLevel, number>;
  km: Record<RiskLevel, number>;
  worst_segment_id: string;
}

/** Consecutive High/Critical micro-segments merged into one stretch to warn about. */
export interface Zone {
  id: string;
  index: number;
  name: string;
  start_km: number;
  end_km: number;
  length_km: number;
  eta_start: string;
  eta_end: string;
  max_score: number;
  level: RiskLevel;
  worst_segment_id: string;
  segment_ids: string[];
}

export interface DepartureOption {
  departure: string;
  departure_local: string;
  arrival: string;
  summary: Summary;
  is_requested: boolean;
  is_best: boolean;
}

export type HazardCategory =
  | "dense_fog"
  | "poor_visibility"
  | "obstruction"
  | "accident"
  | "slippery_road"
  | "poor_lighting"
  | "other";

export type Severity = "low" | "medium" | "high";

export interface HazardReport {
  id: string;
  lat: number;
  lon: number;
  category: HazardCategory;
  severity: Severity;
  description: string;
  classification: { hazard_type: HazardCategory; severity: Severity; location_type: string; method: string } | null;
  weather_supports: boolean | null;
  created_at: string;
  expires_at: string;
  confidence: number;
  corroborating_reports: number;
  validated: boolean;
}

export interface RouteRisk {
  generated_at: string;
  departure: string;
  arrival: string;
  route: { distance_km: number; duration_min: number; provider: string; segment_km: number; weather_samples: number };
  summary: Summary;
  segments: Segment[];
  zones: Zone[];
  injected_fog: { from_km: number; to_km: number } | null;
  departure_options: DepartureOption[];
  warning: { segment_id: string; text: string; method: string } | null;
  reports: HazardReport[];
  disclaimers: string[];
  scenario?: Scenario | null;
  corridor?: { id: string; name: string; origin: Place; destination: Place; waypoints: Place[] };
  source?: "scheduled" | "on-demand";
}

export interface Health {
  ok: boolean;
  routing: string;
  bedrock: boolean;
  polly: boolean;
  sns: boolean;
  store: string;
}
