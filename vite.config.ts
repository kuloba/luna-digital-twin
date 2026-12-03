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
      output: { manualChunks: { three: ["three", "@react-three/fiber", "@react-three/drei"] } },
    },
  },
});
