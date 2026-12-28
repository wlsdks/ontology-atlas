import { register } from "node:module";

/** The README's windows, loaded from TypeScript through the hooks the browser specs' fixtures need outside Playwright. */
export async function loadCaptureScenes() {
  register("../../../lib/desktop-app/extensionless-ts-hooks.mjs", import.meta.url);
  return import("./readme-windows.ts");
}
