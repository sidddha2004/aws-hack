import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { VehicleFrame } from "../components/MapView";
import { Track, type LatLon } from "../lib/geo";
import type { Segment, Zone } from "../types";

/** Playback speeds in km of route per second of real time. */
export const SPEEDS = [1, 3, 6] as const;
export type Speed = (typeof SPEEDS)[number];

const IN_ZONE_SLOWDOWN = 0.4; // the simulated driver slows down inside high-risk zones
const MIN_LOOKAHEAD_KM = 2.5;
const LOOKAHEAD_SECONDS = 4; // at fast playback, look further so the voice has time to play
const UI_HZ = 8;

export interface DriveState {
  running: boolean;
  km: number;
  totalKm: number;
  speed: Speed;
  position: LatLon | null;
  currentSegment: Segment | null;
  inZone: Zone | null;
  nextZone: { zone: Zone; distanceKm: number } | null;
  alert: { zone: Zone; distanceKm: number } | null;
}

function bearingDeg(a: LatLon, b: LatLon): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b[1] - a[1])) * Math.cos(toRad(b[0]));
  const x = Math.cos(toRad(a[0])) * Math.sin(toRad(b[0])) - Math.sin(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.cos(toRad(b[1] - a[1]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function smoothAngle(prev: number, next: number, t: number): number {
  const d = ((next - prev + 540) % 360) - 180;
  return (prev + d * t + 360) % 360;
}

/**
 * Simulated journey along the analysed route. The vehicle moves in requestAnimationFrame;
 * React state is updated at UI_HZ only. Alerts fire once per hazard zone when the zone
 * enters the lookahead window ahead of the vehicle (measured along the route, so hazards
 * behind the car never trigger).
 */
export function useDriveSimulation(segments: Segment[], zones: Zone[], routeKey: string, onAlert: (zone: Zone, distanceKm: number) => void) {
  // Geometry only changes with the route, not with every re-score.
  const track = useMemo(() => {
    const pts: LatLon[] = [];
    segments.forEach((s, i) => pts.push(...(i === 0 ? s.coords : s.coords.slice(1))));
    return new Track(pts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  const kmRef = useRef(0);
  const bearingRef = useRef(0);
  const runningRef = useRef(false);
  const speedRef = useRef<Speed>(3);
  const alerted = useRef(new Set<string>());
  const listeners = useRef(new Set<(f: VehicleFrame | null) => void>());
  const latest = useRef({ segments, zones, onAlert });
  latest.current = { segments, zones, onAlert };

  const [running, setRunning] = useState(false);
  const [km, setKm] = useState(0);
  const [speed, setSpeedState] = useState<Speed>(3);
  const [active, setActive] = useState(false); // vehicle placed on the map
  const [alert, setAlert] = useState<DriveState["alert"]>(null);

  const emit = useCallback(() => {
    if (!active && kmRef.current === 0 && !runningRef.current) {
      listeners.current.forEach((fn) => fn(null));
      return;
    }
    const pos = track.at(kmRef.current);
    const ahead = track.at(Math.min(kmRef.current + 0.4, track.length));
    if (kmRef.current < track.length - 0.05) bearingRef.current = smoothAngle(bearingRef.current, bearingDeg(pos, ahead), 0.12);
    listeners.current.forEach((fn) => fn({ position: pos, bearing: bearingRef.current }));
  }, [track, active]);

  const subscribe = useCallback((fn: (f: VehicleFrame | null) => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  const zoneAt = (k: number) => latest.current.zones.find((z) => z.start_km <= k && k < z.end_km) ?? null;

  const checkAlerts = useCallback(() => {
    const k = kmRef.current;
    const lookahead = Math.max(MIN_LOOKAHEAD_KM, speedRef.current * LOOKAHEAD_SECONDS);
    for (const z of latest.current.zones) {
      if (alerted.current.has(z.id) || k >= z.end_km) continue;
      const dist = z.start_km - k;
      if (dist <= lookahead) {
        alerted.current.add(z.id);
        const d = Math.max(0, dist);
        setAlert({ zone: z, distanceKm: d });
        latest.current.onAlert(z, d);
        break;
      }
    }
  }, []);

  // Animation loop.
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const factor = zoneAt(kmRef.current) ? IN_ZONE_SLOWDOWN : 1;
      kmRef.current = Math.min(track.length, kmRef.current + speedRef.current * factor * dt);
      emit();
      checkAlerts();
      if (now - lastUi > 1000 / UI_HZ) {
        lastUi = now;
        setKm(kmRef.current);
      }
      if (kmRef.current >= track.length) {
        runningRef.current = false;
        setRunning(false);
        setKm(kmRef.current);
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, track, emit, checkAlerts]);

  const reset = useCallback(() => {
    runningRef.current = false;
    kmRef.current = 0;
    alerted.current.clear();
    setRunning(false);
    setKm(0);
    setAlert(null);
    setActive(false);
  }, []);

  // A different route resets the drive. Re-scoring the same route keeps the car where it is.
  useEffect(() => {
    reset();
  }, [routeKey, reset]);

  useEffect(() => emit(), [active, emit]);

  const start = useCallback(() => {
    if (kmRef.current >= track.length) {
      kmRef.current = 0;
      alerted.current.clear();
    }
    setActive(true);
    runningRef.current = true;
    setRunning(true);
  }, [track]);

  const pause = useCallback(() => {
    runningRef.current = false;
    setRunning(false);
  }, []);

  const seek = useCallback(
    (toKm: number) => {
      kmRef.current = Math.min(Math.max(0, toKm), track.length);
      // Zones the car has already passed or is inside are treated as announced.
      alerted.current = new Set(latest.current.zones.filter((z) => z.start_km <= kmRef.current).map((z) => z.id));
      setActive(true);
      setKm(kmRef.current);
      setAlert(null);
      emit();
    },
    [track, emit],
  );

  const setSpeed = useCallback((s: Speed) => {
    speedRef.current = s;
    setSpeedState(s);
  }, []);

  const dismissAlert = useCallback(() => setAlert(null), []);

  const position = active ? track.at(km) : null;
  const currentSegment = segments.find((s) => s.start_km <= km && km < s.end_km) ?? segments[segments.length - 1] ?? null;
  const inZone = active ? zoneAt(km) : null;
  const upcoming = zones.find((z) => z.start_km > km);
  const state: DriveState = {
    running,
    km,
    totalKm: track.length,
    speed,
    position,
    currentSegment: active ? currentSegment : null,
    inZone,
    nextZone: active && upcoming ? { zone: upcoming, distanceKm: upcoming.start_km - km } : null,
    alert,
  };

  return { state, start, pause, reset, seek, setSpeed, dismissAlert, subscribe, currentKm: () => kmRef.current };
}
