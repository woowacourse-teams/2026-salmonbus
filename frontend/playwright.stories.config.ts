import process from "node:process";
import { defineConfig, devices } from "@playwright/test";

const port = 4190;
const baseURL = `http://127.0.0.1:${port}`;
const skipBuild = process.env.STORYBOOK_SKIP_BUILD === "1";
const buildCommand =
  "node node_modules/storybook/dist/bin/dispatcher.js build --output-dir storybook-static --disable-telemetry --quiet";
const serveCommand = `node visual/storybook-server.ts --port ${port}`;

export default defineConfig({
  testDir: "./visual",
  testMatch: /stories\.spec\.ts/,
  outputDir: "test-results/stories-playwright",
  // Playwright 공식 컨테이너에서만 테스트하므로 스냅샷 경로에 OS나 브라우저 이름을 포함하지 않는다.
  snapshotPathTemplate: "{testDir}/__screenshots__/{arg}{ext}",
  // 기준 이미지가 누락됐을 때 로컬이나 CI에서 자동 생성되지 않도록 updateSnapshots를 none으로 설정한다.
  updateSnapshots: "none",
  fullyParallel: false,
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL,
    trace: "off",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        reducedMotion: "reduce",
      },
    },
  ],
  webServer: {
    command: skipBuild ? serveCommand : `${buildCommand} && ${serveCommand}`,
    env: { STORYBOOK_DISABLE_TELEMETRY: "1" },
    url: `${baseURL}/index.json`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
