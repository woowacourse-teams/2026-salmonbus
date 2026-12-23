import storybook from "eslint-plugin-storybook";

import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import prettierConfig from "eslint-config-prettier";

// 이름으로 컴포넌트와 훅을 구분한다. 익명 기본 내보내기는 일반 함수와 구분하기 어려워 제외한다.
const componentOrHook = "[id.name=/^(use[A-Z0-9]|[A-Z])/]";
const namedFunction = `:matches(FunctionDeclaration, FunctionExpression)${componentOrHook}`;

// 대문자 상수 안의 모든 콜백을 검사하지 않도록 직접 할당한 함수와 memo, forwardRef의 첫 인자만 본다.
const componentOrHookVariable = `VariableDeclarator${componentOrHook}`;
const functionValue = ":matches(ArrowFunctionExpression, FunctionExpression)";
const wrapperName = "/^(memo|forwardRef)$/";
const reactWrapper = `CallExpression:matches([callee.name=${wrapperName}], [callee.object.name='React'][callee.property.name=${wrapperName}])`;
const assignedFunction = `${componentOrHookVariable} > ${functionValue}`;
const wrappedFunction = `${componentOrHookVariable} > ${reactWrapper} > :matches(${functionValue}, ${reactWrapper}):first-child`;
const renderFunction = `:matches(${namedFunction}, ${assignedFunction}, ${wrappedFunction})`;

// 같은 객체에 queryKey와 request 또는 queryFn이 직접 선언된 경우만 검사한다.
const hasQueryKey = ":has(> Property:matches([key.name='queryKey'], [key.value='queryKey']))";
const hasRequest = ":has(> Property:matches([key.name=/^(request|queryFn)$/], [key.value=/^(request|queryFn)$/]))";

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
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: `${renderFunction} ObjectExpression${hasQueryKey}${hasRequest}`,
          message: "같은 요청을 여러 컴포넌트가 공유할 수 있어요. 조회는 컴포넌트나 훅 밖에서 정의해 주세요.",
        },
      ],
    },
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ["src/pages/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@tanstack/react-query",
              message:
                "TanStack Query는 src/shared/api와 src/app에서만 가져오세요. 화면과 공용 Hook은 @/shared/api의 polledQuery와 apiWrite를 쓰세요.",
            },
          ],
          patterns: [
            {
              group: ["@/pages/**", "@/features/**"],
              message:
                "페이지 전용 코드는 페이지 안에서, 공유 코드는 shared/에서 가져오세요. (같은 페이지 안에서는 상대경로를 사용)",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@tanstack/react-query",
              message:
                "TanStack Query는 src/shared/api와 src/app에서만 가져오세요. 화면과 공용 Hook은 @/shared/api의 polledQuery와 apiWrite를 쓰세요.",
            },
          ],
          patterns: [
            {
              group: ["@/app/**", "@/pages/**", "@/features/**"],
              message: "shared/는 app, pages, features에 의존할 수 없습니다.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/shared/api/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/app/**", "@/pages/**", "@/features/**"],
              message: "shared/는 app, pages, features에 의존할 수 없습니다.",
            },
          ],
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
