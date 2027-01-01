import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  workers: 1,
  timeout: 15000,
  use: {
    baseURL: "http://127.0.0.1:5185",
    viewport: { width: 1360, height: 880 },
  },
  webServer: {
    command: "npm run dev -- --port 5185",
    url: "http://127.0.0.1:5185",
    env: { BACKEND_URL: "http://127.0.0.1:18085" },
  },
});
