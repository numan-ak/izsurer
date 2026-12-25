import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Kurulabilir sürüm yalnızca demodadır: manifest ve karşılama ekranı public-demo klasöründen gelir
const demoHead = {
  name: "demo-head",
  transformIndexHtml: () => [
    { tag: "link", attrs: { rel: "manifest", href: "./manifest.webmanifest" } },
    { tag: "link", attrs: { rel: "apple-touch-icon", href: "./icon-180.png" } },
    { tag: "meta", attrs: { name: "apple-mobile-web-app-capable", content: "yes" } },
    { tag: "script", attrs: { src: "./welcome.js" } },
  ],
};

// "demo" kipi GitHub Pages için sunucusuz, durağan veriyle çalışan sürümü üretir
export default defineConfig(({ mode }) => ({
  plugins: mode === "demo" ? [react(), demoHead] : [react()],
  base: mode === "demo" ? "./" : "/",
  publicDir: mode === "demo" ? "public-demo" : "public",
  define: { __DEMO__: JSON.stringify(mode === "demo") },
  server: { proxy: { "/api": "http://127.0.0.1:8077" } },
  build: { outDir: mode === "demo" ? "dist-demo" : "dist", chunkSizeWarningLimit: 1200 },
}));
