import { defineConfig, devices } from "@playwright/test";

const port = 4189;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./visual",
  testMatch: /screens\.spec\.ts/,
  globalSetup: "./visual/screens-setup.ts",
  outputDir: "test-results/screens-playwright",
  fullyParallel: true,
  retries: 0,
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
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    // pnpm 11의 verifyDepsBeforeRun 기본값은 install이다. node_modules를 공유하는 워크트리에서는
    // 스크립트 실행 전 의존성 설치가 실패할 수 있어 webpack-cli를 직접 실행한다.
    command: `node node_modules/webpack-cli/bin/cli.js --config webpack/webpack.prod.cjs && node e2e/static-server.ts --port ${port}`,
    env: { IGNORE_ENV_FILES: "true", WEBPACK_AMPLITUDE_API_KEY: "" },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
