import { defineConfig } from "@playwright/test";

const url = "http://127.0.0.1:14825";

export default defineConfig({
  testDir: "./tests",
  use: { baseURL: url, locale: "en-US" },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: [{
    command: "npm run serve -- --host 127.0.0.1 --port 14825 --strictPort",
    url,
  }, {
    command: "vite preview --config tests/harness/vite.config.ts --host 127.0.0.1 --port 14826 --strictPort",
    url: "http://127.0.0.1:14826",
  }],
});
