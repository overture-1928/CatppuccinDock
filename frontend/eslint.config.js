import js from "@eslint/js";
import react from "@eslint-react/eslint-plugin";
import tseslint from "typescript-eslint";
import globals from "globals";

const unused = ["error", { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }];

// The standard duplicate-key check misses siblings such as <A key={record.id}/>
// and {enabled && <B key={record.id}/>}. When the ID changes React can leave
// the old controls in the DOM. Compare direct, repeatable key expressions only.
const siblingKeys = {
  meta: { type: "problem", schema: [], messages: { duplicate: "Sibling components share key={{key}}. Give each control a unique key." } },
  create(context) {
    function keys(node) {
      if (!node) return [];
      if (node.type === "JSXExpressionContainer") return keys(node.expression);
      if (node.type === "LogicalExpression" && node.operator === "&&") return keys(node.right);
      if (node.type === "ConditionalExpression") return [...keys(node.consequent), ...keys(node.alternate)];
      const attr = node.openingElement?.attributes.find(a => a.name?.name === "key");
      const expr = attr?.value?.expression;
      if (!expr || !["Identifier", "MemberExpression"].includes(expr.type)) return [];
      return [expr];
    }
    function check(node) {
      const siblings = new Set();
      for (const child of node.children) {
        const expressions = keys(child);
        // The two arms of one ternary can never be siblings.
        for (const expression of expressions) {
          const key = context.sourceCode.getText(expression);
          if (siblings.has(key)) context.report({ node: expression, messageId: "duplicate", data: { key } });
        }
        for (const expression of expressions) siblings.add(context.sourceCode.getText(expression));
      }
    }
    return { JSXElement: check, JSXFragment: check };
  },
};

export default [
  { ignores: ["dist/**", "node_modules/**", "test-results/**", "playwright-report/**"] },
  { ...js.configs.recommended, files: ["**/*.{js,mjs,jsx}"] },
  {
    files: ["**/*.{js,mjs,jsx}"],
    rules: { "no-unused-vars": unused },
  },
  {
    files: ["src/**/*.{js,jsx,ts,tsx}"],
    rules: { "no-alert": "error" },
    languageOptions: { globals: globals.browser, parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
  },
  {
    files: ["src/shared/**/*.{js,jsx,ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          regex: "^(?:\\.\\.?/)+(?:app|features|modules)/",
          message: "Shared code must be independent of screens and registered modules.",
        }],
      }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: { "@typescript-eslint/no-unused-vars": unused },
  },
  {
    files: ["src/**/*.{jsx,tsx}"],
    plugins: { "@eslint-react": react, dock: { rules: { "unique-sibling-keys": siblingKeys } } },
    rules: {
      "dock/unique-sibling-keys": "error",
      "@eslint-react/no-missing-key": "error",
      "@eslint-react/no-duplicate-key": "error",
      "@eslint-react/jsx-no-children-prop": "error",
    },
  },
  {
    files: ["tests/**/*.mjs", "e2e/**/*.js", "playwright.config.js", "vite.config.js", "eslint.config.js"],
    languageOptions: { globals: globals.node },
  },
  { files: ["public/sw.js"], languageOptions: { globals: globals.serviceworker } },
];
