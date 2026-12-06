import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// "demo" kipi GitHub Pages için sunucusuz, durağan veriyle çalışan sürümü üretir
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === "demo" ? "./" : "/",
  publicDir: mode === "demo" ? "public-demo" : "public",
  define: { __DEMO__: JSON.stringify(mode === "demo") },
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
  build: { outDir: mode === "demo" ? "dist-demo" : "dist", chunkSizeWarningLimit: 1200 },
}));
