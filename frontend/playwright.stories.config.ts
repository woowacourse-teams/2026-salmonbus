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
  // 실행 환경이 Playwright 공식 컨테이너 하나로 고정되어 있어 경로에 OS나 브라우저 이름을 넣지 않습니다.
  snapshotPathTemplate: "{testDir}/__screenshots__/{arg}{ext}",
  // 기준 그림이 빠진 PR이 로컬이나 CI에서 조용히 기준 그림을 새로 만들지 않게 기본값을 none으로 고정합니다.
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
