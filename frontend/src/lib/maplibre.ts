/**
 * MapLibre GL v6 locates its web worker relative to its own module URL, which breaks once
 * Vite pre-bundles or fingerprints the package. Bundle the worker with Vite and point
 * MapLibre at it explicitly. Import maplibre-gl from this module only.
 */
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

maplibregl.setWorkerUrl(workerUrl);

export { maplibregl };
