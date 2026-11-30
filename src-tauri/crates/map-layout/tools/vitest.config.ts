import path from "node:path";

import { defineConfig, mergeConfig } from "vitest/config";

import viteConfig from "../../../../vite.config.ts";

const root = path.join(import.meta.dirname, "../../../..");

// The app's Vite config supplies the transform and the path aliases, so the writer reads the layout as the app does.
export default defineConfig((env) => mergeConfig(viteConfig(env), {
  root,
  test: {
    environment: "node",
    include: ["src-tauri/crates/map-layout/tools/*.golden.ts"],
    testTimeout: 1_800_000,
  },
}));
