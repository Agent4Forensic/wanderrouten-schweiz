import { defineConfig } from "vitest/config";

// base "./" so the static build also works when opened from disk / any sub-path.
export default defineConfig({
  base: "./",
  worker: { format: "es" },
  build: { target: "es2022", chunkSizeWarningLimit: 1200 },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
