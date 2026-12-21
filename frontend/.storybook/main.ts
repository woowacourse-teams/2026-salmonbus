import path from "node:path";
import type { StorybookConfig } from "@storybook/react-webpack5";
import { VanillaExtractPlugin } from "@vanilla-extract/webpack-plugin";
import MiniCssExtractPlugin from "mini-css-extract-plugin";

const config: StorybookConfig = {
  stories: ["../src/**/*.mdx", "../src/**/*.stories.@(js|jsx|mjs|ts|tsx)"],
  addons: ["@storybook/addon-webpack5-compiler-swc", "@storybook/addon-a11y", "@storybook/addon-docs"],
  framework: "@storybook/react-webpack5",
  webpackFinal: async (webpackConfig) => {
    webpackConfig.resolve ??= {};
    webpackConfig.resolve.alias = {
      ...webpackConfig.resolve.alias,
      "@": path.resolve(import.meta.dirname, "../src"),
    };

    webpackConfig.plugins ??= [];
    webpackConfig.plugins.push(new VanillaExtractPlugin(), new MiniCssExtractPlugin());

    webpackConfig.module ??= {};
    webpackConfig.module.rules ??= [];
    for (const rule of webpackConfig.module.rules) {
      if (rule && typeof rule === "object" && rule.test instanceof RegExp && rule.test.test("test.css")) {
        rule.exclude = /\.vanilla\.css$/i;
      }
    }
    webpackConfig.module.rules.push({
      test: /\.vanilla\.css$/i,
      use: [MiniCssExtractPlugin.loader, { loader: "css-loader", options: { url: false } }],
    });

    return webpackConfig;
  },
};
export default config;
