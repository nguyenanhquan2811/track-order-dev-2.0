import { defineConfig } from "vitest/config";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: "node",
    alias: {
      "@": resolve(projectRoot, "src"),
      "server-only": resolve(projectRoot, "scripts/server-only-stub.mjs"),
    },
  },
});
