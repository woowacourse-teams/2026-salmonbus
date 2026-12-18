import storybook from "eslint-plugin-storybook";

import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import prettierConfig from "eslint-config-prettier";

const paletteImportRestriction = {
  group: [
    "@/shared/styles/palette",
    "@/shared/styles/palette.*",
    "**/styles/palette",
    "**/styles/palette.*",
    "./palette",
    "./palette.*",
  ],
  message:
    "팔레트는 tokens.css.ts 안에서만 import할 수 있습니다. 화면 코드는 tokens.css.ts의 역할 토큰(vars)을 사용하세요.",
};

const pagesImportRestriction = {
  group: ["@/pages/**", "@/features/**"],
  message:
    "페이지 전용 코드는 페이지 안에서, 공유 코드는 shared/에서 가져오세요. (같은 페이지 안에서는 상대경로를 사용)",
};

const sharedImportRestriction = {
  group: ["@/app/**", "@/pages/**", "@/features/**"],
  message: "shared/는 app, pages, features에 의존할 수 없습니다.",
};

export default tseslint.config(
  {
    ignores: ["dist/", "node_modules/", "playwright-report/", "storybook-static/", "test-results/", "visual-results/"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  reactHooks.configs.flat["recommended-latest"],
  {
    files: ["src/**/*.typeTest.ts"],
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    ignores: ["src/shared/styles/tokens.css.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [paletteImportRestriction],
        },
      ],
    },
  },
  {
    files: ["src/pages/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [pagesImportRestriction, paletteImportRestriction],
        },
      ],
    },
  },
  {
    files: ["src/shared/**/*.{ts,tsx}"],
    ignores: ["src/shared/styles/tokens.css.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [sharedImportRestriction, paletteImportRestriction],
        },
      ],
    },
  },
  {
    files: ["src/shared/styles/tokens.css.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [sharedImportRestriction],
        },
      ],
    },
  },
  {
    files: [
      "src/**/*{Favorite,favorite}*.{ts,tsx}",
      "src/**/*{Notification,notification}*.{ts,tsx}",
      "src/shared/components/favorite-editor/**/*.{ts,tsx}",
    ],
    ignores: [
      "src/**/*.test.ts",
      "src/**/*.typeTest.ts",
      "src/shared/notification/notification.types.ts",
      "src/shared/notification/nativeNotification.ts",
      "src/shared/notification/openedNotificationInbox.ts",
    ],
    rules: {
      "@typescript-eslint/consistent-type-definitions": ["error", "interface"],
      "@typescript-eslint/method-signature-style": ["error", "property"],
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      "@typescript-eslint/no-non-null-assertion": "error",
    },
  },
  {
    files: ["webpack/**/*.cjs"],
    languageOptions: {
      globals: globals.node,
      sourceType: "commonjs",
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  prettierConfig,
  storybook.configs["flat/recommended"],
);
