import type { HazardCategory, HazardReport, Health, Hotspot, Place, RouteRisk, Scenario, Severity } from "./types";

const BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  return data as T;
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) });

const pt = (p: Place) => ({ lat: p.lat, lon: p.lon });

export const api = {
  health: () => request<Health>("/api/health"),
  places: (q: string) => request<{ places: Place[] }>(`/api/places?q=${encodeURIComponent(q)}`).then((r) => r.places),
  corridor: () => request<RouteRisk>("/api/corridor"),
  hotspots: () => request<{ hotspots: Hotspot[] }>("/api/hotspots").then((r) => r.hotspots),
  routeRisk: (req: {
    origin: Place;
    destination: Place;
    waypoints: Place[];
    departure: string;
    scenario: Scenario | null;
    injectFog: { from_km: number; to_km: number } | null;
  }) =>
    post<RouteRisk>("/api/route-risk", {
      origin: pt(req.origin),
      destination: pt(req.destination),
      waypoints: req.waypoints.map(pt),
      departure: req.departure,
      scenario: req.scenario,
      inject_fog: req.injectFog,
    }),
  reports: () => request<{ reports: HazardReport[] }>("/api/reports").then((r) => r.reports),
  createReport: (body: {
    location: { lat: number; lon: number };
    category?: HazardCategory;
    severity?: Severity;
    description?: string;
  }) => post<{ report: HazardReport }>("/api/reports", body).then((r) => r.report),
  speak: (text: string, language = "en-IN") =>
    post<{ audio_base64: string; content_type: string }>("/api/speak", { text, language }),
  subscribe: (email: string) => post<{ status: string; message: string }>("/api/subscribe", { email }),
};
