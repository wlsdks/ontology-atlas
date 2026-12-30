import { register } from "node:module";

/** The scenes of the app in TypeScript, loaded through the hooks the browser specs' fixtures need outside Playwright. */
register("../../../lib/desktop-app/extensionless-ts-hooks.mjs", import.meta.url);

export const loadReadmeWindows = () => import("./readme-windows.ts");
export const loadExampleOnly = () => import("./example-only.ts");
export const loadStory = () => import("../story/shoot-story.ts");
