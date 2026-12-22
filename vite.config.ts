import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  // Same rewrite as vercel.json: live site weather from Open-Meteo.
  server: { proxy: { "/api/wx": { target: "https://api.open-meteo.com", changeOrigin: true, rewrite: (p) => p.replace(/^\/api\/wx/, "") } } },
  preview: { proxy: { "/api/wx": { target: "https://api.open-meteo.com", changeOrigin: true, rewrite: (p) => p.replace(/^\/api\/wx/, "") } } },
  build: {
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        // What every view needs, on its own: left to itself it lands in the 3D chunk, and then every page waits for the 3D code.
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|scheduler|zustand|use-sync-external-store)\/|vite\/preload-helper/.test(id)) return "react";
          if (/node_modules\/(three|three-stdlib|three-mesh-bvh|@react-three|camera-controls|troika-[^/]+)\//.test(id)) return "three";
        },
      },
    },
  },
});
