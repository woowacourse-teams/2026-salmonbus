import { defineConfig, devices } from "@playwright/test";

const port = 4189;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./visual",
  testMatch: /screens\.spec\.ts/,
  globalSetup: "./visual/screens-setup.ts",
  // 기본 outputDir(test-results)을 쓰면 다시 찍을 때 앞선 test-results/screens/<이름> 폴더가 지워집니다.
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
    // pnpm 11은 verifyDepsBeforeRun 기본값(install)으로 script 실행 전에 의존성 상태를 검사하고,
    // node_modules를 공유한 워크트리에서는 install을 시도하다 실패합니다. 그래서 webpack-cli를 직접 부릅니다.
    command: `node node_modules/webpack-cli/bin/cli.js --config webpack/webpack.prod.cjs && node e2e/static-server.ts --port ${port}`,
    env: { IGNORE_ENV_FILES: "true", WEBPACK_AMPLITUDE_API_KEY: "" },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
