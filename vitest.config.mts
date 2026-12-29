import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import { fileURLToPath } from "node:url";

export default defineConfig(({ mode }) => ({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/e2e/**", "node_modules/**"],
    // A file that needs a browser page says so with "@vitest-environment jsdom".
    environment: "node",
    env: loadEnv(mode, process.cwd(), ""),
    setupFiles: ["tests/setup-env.ts"],
    // One shared test database — files must not truncate concurrently.
    fileParallelism: false,
    passWithNoTests: true,
    coverage: {
      provider: "v8",
      include: ["lib/**"],
      reporter: ["text"],
    },
  },
}));
