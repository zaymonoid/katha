import path from "node:path";
import { defineConfig } from "vitest/config";

const at = (file: string) => path.resolve(import.meta.dirname, file);

/** For the unit tests, and for scripts/run-examples.ts. Resolves katha and effect as tsconfig.json does. */
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@zaymonoid\/katha$/, replacement: at("../src/index.ts") },
      { find: /^@zaymonoid\/katha\/(.+)$/, replacement: at("../src/$1.ts") },
      { find: /^effect$/, replacement: at("node_modules/effect/dist/index.js") },
      { find: /^@\//, replacement: `${at(".")}/` },
    ],
  },
  test: { include: ["{components,lib,scripts}/**/*.test.{ts,tsx}"], testTimeout: 5000 },
});
