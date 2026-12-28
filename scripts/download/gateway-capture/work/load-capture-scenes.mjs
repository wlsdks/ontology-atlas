import { register } from "node:module";

/** The sample tasks, loaded from TypeScript through the hooks the browser specs' fixtures need outside Playwright. */
export async function loadCaptureScenes() {
  register("../../../lib/desktop-app/extensionless-ts-hooks.mjs", import.meta.url);
  return import("./capture-work.ts");
}
