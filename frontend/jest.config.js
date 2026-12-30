import { createRequire } from "node:module";

// Jest가 기본으로 선택하는 모듈은 @babel/core 7용이므로 8과 호환되는 모듈의 경로를 직접 지정한다.
const require = createRequire(import.meta.url);
const babelJest = require.resolve("babel-jest");

const shared = {
  roots: ["<rootDir>/src", "<rootDir>/scripts"],
  transform: {
    "^.+\\.[jt]sx?$": babelJest,
  },
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "\\.(png|jpe?g|gif|svg|webp|woff2?|ttf|otf)$": "<rootDir>/src/testing/assetStub.ts",
  },
  restoreMocks: true,
};

export default {
  projects: [
    {
      ...shared,
      displayName: "unit",
      testEnvironment: "node",
      testMatch: ["<rootDir>/src/**/*.test.ts", "<rootDir>/scripts/**/*.test.ts"],
    },
  ],
};
