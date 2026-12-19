import { maplibregl } from "../lib/maplibre";
import type { GeoJSONSource, Map as MLMap, MapLayerMouseEvent, MapMouseEvent, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { LatLon } from "../lib/geo";
import { MAP_STYLE_URL } from "../lib/mapStyle";
import { CATEGORY_LABEL, LEVEL_COLOR, timeAgo } from "../lib/risk";
import type { HazardReport, Hotspot, Segment } from "../types";

export interface Layers {
  risk: boolean;
  fog: boolean;
  hotspots: boolean;
  reports: boolean;
}

export interface VehicleFrame {
  position: LatLon;
  bearing: number;
}

interface Props {
  segments: Segment[];
  routeKey: string;
  hotspots: Hotspot[];
  reports: HazardReport[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  layers: Layers;
  /** Subscribe to per-frame vehicle updates (keeps 60 fps camera work out of React renders). */
  subscribeVehicle: (fn: (f: VehicleFrame | null) => void) => () => void;
  follow: boolean;
  pickMode: boolean;
  onPick: (p: LatLon) => void;
  pickedPoint: LatLon | null;
}

const ll = (p: LatLon): [number, number] => [p[1], p[0]];

function segmentsGeoJSON(segments: Segment[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: segments.map((s) => ({
      type: "Feature",
      properties: { id: s.id, color: LEVEL_COLOR[s.level], score: s.score, level: s.level, simulated: !!s.weather?.simulated },
      geometry: { type: "LineString", coordinates: s.coords.map(ll) },
    })),
  };
}

function fogGeoJSON(segments: Segment[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: segments.map((s) => {
      const fog = s.factors.find((f) => f.key === "fog")?.value ?? 0;
      return {
        type: "Feature",
        properties: { weight: fog / 100 },
        geometry: { type: "Point", coordinates: ll(s.coords[Math.floor(s.coords.length / 2)]) },
      };
    }),
  };
}

function hotspotsGeoJSON(hotspots: Hotspot[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: hotspots.map((h) => ({
      type: "Feature",
      properties: { name: h.name, verified: h.verified, source: h.source, note: h.note },
      geometry: { type: "Point", coordinates: [h.lon, h.lat] },
    })),
  };
}

function boundsOf(points: LatLon[]): maplibregl.LngLatBounds | null {
  if (points.length < 2) return null;
  const b = new maplibregl.LngLatBounds(ll(points[0]), ll(points[0]));
  points.forEach((p) => b.extend(ll(p)));
  return b;
}

function setVisible(map: MLMap, ids: string[], on: boolean) {
  ids.forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", on ? "visible" : "none"));
}

export function MapView(props: Props) {
  const { segments, routeKey, hotspots, reports, selectedId, onSelect, layers, subscribeVehicle, follow, pickMode, onPick, pickedPoint } = props;
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const vehicleMarker = useRef<Marker | null>(null);
  const reportMarkers = useRef<Marker[]>([]);
  const pickMarker = useRef<Marker | null>(null);
  const followRef = useRef(follow);
  followRef.current = follow;
  const handlers = useRef({ onSelect, onPick, pickMode });
  handlers.current = { onSelect, onPick, pickMode };

  // Create the map once.
  useEffect(() => {
    const map = new maplibregl.Map({
      container: container.current!,
      style: MAP_STYLE_URL,
      center: [76.5, 27.75],
      zoom: 7,
      attributionControl: { compact: true },
      maxPitch: 70,
    });
    mapRef.current = map;
    map.on("error", (e) => console.error("[map] error:", e.error?.message ?? e));
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");

    map.on("load", () => {
      const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
      map.addSource("segments", { type: "geojson", data: empty });
      map.addSource("fog", { type: "geojson", data: empty });
      map.addSource("hotspots", { type: "geojson", data: empty });

      map.addLayer({
        id: "fog-heat",
        type: "heatmap",
        source: "fog",
        paint: {
          "heatmap-weight": ["get", "weight"],
          "heatmap-intensity": 0.8,
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 6, 18, 9, 40, 13, 120],
          "heatmap-opacity": 0.75,
          "heatmap-color": [
            "interpolate", ["linear"], ["heatmap-density"],
            0, "rgba(0,0,0,0)",
            0.25, "rgba(148,163,184,0.18)",
            0.5, "rgba(203,213,225,0.32)",
            0.8, "rgba(216,180,254,0.45)",
            1, "rgba(232,121,249,0.6)",
          ],
        },
      });
      map.addLayer({
        id: "risk-glow",
        type: "line",
        source: "segments",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 8, 12, 22],
          "line-blur": 8,
          "line-opacity": ["match", ["get", "level"], "critical", 0.6, "high", 0.45, 0.2],
        },
      });
      map.addLayer({
        id: "risk-selected",
        type: "line",
        source: "segments",
        filter: ["==", ["get", "id"], ""],
        layout: { "line-cap": "round" },
        paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 6, 9, 12, 16] },
      });
      map.addLayer({
        id: "risk-line",
        type: "line",
        source: "segments",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ["get", "color"], "line-width": ["interpolate", ["linear"], ["zoom"], 6, 4, 12, 10] },
      });
      map.addLayer({
        id: "hotspots-circle",
        type: "circle",
        source: "hotspots",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 5, 12, 11],
          "circle-color": "#a855f7",
          "circle-opacity": 0.3,
          "circle-stroke-color": "#c084fc",
          "circle-stroke-width": 2,
        },
      });

      map.on("click", "risk-line", (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id;
        if (id && !handlers.current.pickMode) handlers.current.onSelect(String(id));
      });
      map.on("click", "hotspots-circle", (e: MapLayerMouseEvent) => {
        const p = e.features?.[0]?.properties;
        if (!p) return;
        new maplibregl.Popup({ closeButton: false })
          .setLngLat(e.lngLat)
          .setHTML(
            `<b>${p.name}</b> – accident hotspot<br/><span style="opacity:.8">${
              p.verified === true || p.verified === "true" ? p.source : "Illustrative data, not verified"
            }</span>`,
          )
          .addTo(map);
      });
      for (const id of ["risk-line", "hotspots-circle"]) {
        map.on("mouseenter", id, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", id, () => (map.getCanvas().style.cursor = handlers.current.pickMode ? "crosshair" : ""));
      }
      map.on("click", (e: MapMouseEvent) => {
        if (handlers.current.pickMode) handlers.current.onPick([e.lngLat.lat, e.lngLat.lng]);
      });
      console.info("[map] style loaded");
      if (import.meta.env.DEV) {
        window.setTimeout(() => {
          const c = map.getCanvas();
          const msg = `[map] debug canvas=${c.width}x${c.height} rendered-risk=${map.queryRenderedFeatures({ layers: ["risk-line"] }).length} zoom=${map.getZoom().toFixed(1)}`;
          console.info(msg);
          document.documentElement.dataset.mapDebug = msg;
        }, 6000);
      }
      setReady(true);
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Data updates.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("segments") as GeoJSONSource).setData(segmentsGeoJSON(segments));
    (map.getSource("fog") as GeoJSONSource).setData(fogGeoJSON(segments));
  }, [ready, segments]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("hotspots") as GeoJSONSource).setData(hotspotsGeoJSON(hotspots));
  }, [ready, hotspots]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setFilter("risk-selected", ["==", ["get", "id"], selectedId ?? ""]);
    if (!selectedId || followRef.current) return;
    const seg = segments.find((s) => s.id === selectedId);
    if (seg) map.flyTo({ center: ll(seg.coords[Math.floor(seg.coords.length / 2)]), zoom: Math.max(map.getZoom(), 10), duration: 800 });
    // Only react to selection changes, not to every data refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    setVisible(map, ["risk-line", "risk-glow", "risk-selected"], layers.risk);
    setVisible(map, ["fog-heat"], layers.fog);
    setVisible(map, ["hotspots-circle"], layers.hotspots);
    reportMarkers.current.forEach((m) => (m.getElement().style.display = layers.reports ? "" : "none"));
  }, [ready, layers]);

  // Fit to the route whenever a new route is loaded (not while following the car).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || followRef.current) return;
    const b = boundsOf(segments.flatMap((s) => s.coords));
    if (b) map.fitBounds(b, { padding: { top: 60, bottom: 90, left: window.innerWidth > 1024 ? 440 : 30, right: 60 }, duration: 900 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, routeKey]);

  // Report markers (HTML so they can pulse).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    reportMarkers.current.forEach((m) => m.remove());
    reportMarkers.current = reports.map((r) => {
      const el = document.createElement("div");
      el.className = `fg-report ${r.validated ? "fg-report--validated" : ""}`;
      el.style.display = layers.reports ? "" : "none";
      el.title = CATEGORY_LABEL[r.category];
      return new maplibregl.Marker({ element: el })
        .setLngLat([r.lon, r.lat])
        .setPopup(
          new maplibregl.Popup({ closeButton: false, offset: 12 }).setHTML(
            `<b>${CATEGORY_LABEL[r.category]}</b> (${r.severity}) · ${timeAgo(r.created_at)}<br/>${
              r.validated ? "Validated" : "Awaiting validation"
            } · confidence ${Math.round(r.confidence * 100)}%`,
          ),
        )
        .addTo(map);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, reports]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.getCanvas().style.cursor = pickMode ? "crosshair" : "";
    pickMarker.current?.remove();
    pickMarker.current = null;
    if (pickedPoint) {
      const el = document.createElement("div");
      el.className = "fg-pick";
      pickMarker.current = new maplibregl.Marker({ element: el }).setLngLat(ll(pickedPoint)).addTo(map);
    }
  }, [ready, pickMode, pickedPoint]);

  // Vehicle marker + follow camera, driven per frame.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    return subscribeVehicle((frame) => {
      if (!frame) {
        vehicleMarker.current?.remove();
        vehicleMarker.current = null;
        return;
      }
      let marker = vehicleMarker.current;
      if (!marker) {
        const el = document.createElement("div");
        el.className = "fg-vehicle";
        el.innerHTML = '<div class="fg-vehicle__arrow"></div>';
        marker = new maplibregl.Marker({ element: el, rotationAlignment: "map", pitchAlignment: "map" })
          .setLngLat(ll(frame.position))
          .addTo(map);
        vehicleMarker.current = marker;
      }
      marker.setLngLat(ll(frame.position)).setRotation(frame.bearing);
      if (followRef.current) {
        map.jumpTo({ center: ll(frame.position), bearing: frame.bearing, pitch: 60, zoom: 13.2 });
      }
    });
  }, [ready, subscribeVehicle]);

  // Leaving follow mode: flatten the camera and show the whole route.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || follow) return;
    const b = boundsOf(segments.flatMap((s) => s.coords));
    if (b && map.getPitch() > 5) {
      map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
      map.fitBounds(b, { padding: { top: 60, bottom: 90, left: window.innerWidth > 1024 ? 440 : 30, right: 60 }, duration: 900 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, follow]);

  // MapLibre's CSS forces `position: relative` on the map container, so position a wrapper instead.
  return (
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full" aria-label={`Risk map: ${segments.length} stretches`} />
    </div>
  );
}
