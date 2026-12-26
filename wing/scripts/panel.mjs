import { build } from "vite";
import solid from "vite-plugin-solid";

await build({
  configFile: false,
  publicDir: false,
  plugins: [solid()],
  build: {
    outDir: "src-tauri/panel",
    lib: { name: "WingPanel", entry: "src/panel.tsx", formats: ["iife"], fileName: () => "panel.js", cssFileName: "panel" },
  },
});
