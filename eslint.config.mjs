import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    files: ["src/app/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          {
            group: ["@/modules/*/application/**", "@/modules/*/commands/**"],
            message: "Import the module's public action/query adapter instead of internal commands/application files.",
          },
          {
            group: ["@/infrastructure/db", "@/lib/supabaseServer"],
            message: "App adapters must call a public module contract instead of database/storage clients.",
          },
        ],
      }],
    },
  },
  {
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["@/app/**"],
          message: "Shared code must not depend on a route implementation.",
        }],
      }],
    },
  },
]);

export default eslintConfig;
