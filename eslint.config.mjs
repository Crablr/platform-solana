import js from "@eslint/js";
import prettierConfig from "eslint-config-prettier";
import typescriptEslint from "@typescript-eslint/eslint-plugin";

/** @type {import("eslint").Linter.Config} */
export default [
  js.configs.recommended,
  prettierConfig,
  {
    plugins: {
      typescriptEslint,
    },
  },
];
