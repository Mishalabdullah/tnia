import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

export default defineConfig({
  root: "tests/harness",
  publicDir: "../../public",
  plugins: [solid()],
  build: { outDir: "../../reader-test-dist" },
});
