import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// In development, /api is proxied to the local Python server (backend/local_server.py).
// In production, set VITE_API_URL to the API Gateway URL from the SAM stack outputs.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // MapLibre GL alone is ~1 MB minified (~280 KB gzip); that is expected for a vector map app.
  build: { chunkSizeWarningLimit: 1500 },
  // MapLibre's worker is an ES module (see src/lib/maplibre.ts).
  worker: { format: "es" },
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
});
