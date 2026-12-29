import { defineConfig } from "vite";
import { INDEX } from "./src/content.js";

// The Index, written into the HTML at build time: what search engines, link unfurlers and browsers
// without WebGL see. main.js replaces it with the interactive list.
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const staticIndex = {
  name: "static-index",
  transformIndexHtml: (html) => html.replace("<!-- index -->", INDEX.map(([y, t, r, , href]) => {
    const inner = `<span class="y">${esc(y)}</span><span class="t">${esc(t)}</span><span class="r">${esc(r)}</span>`;
    return href ? `<li><a href="${href}" target="_blank" rel="noopener" style="display:contents">${inner}</a></li>` : `<li>${inner}</li>`;
  }).join("")),
};

export default defineConfig({
  base: "/",
  plugins: [staticIndex],
  resolve: { dedupe: ["three"] },
  optimizeDeps: { include: ["three", "three/addons/postprocessing/EffectComposer.js"] },
  build: { target: "es2022", chunkSizeWarningLimit: 1500 },
  server: { port: 5173, host: "127.0.0.1" },
});
