import { register } from "node:module";

/** The scenes of the app in TypeScript, loaded through the hooks the browser specs' fixtures need outside Playwright. */
register("../../../lib/desktop-app/extensionless-ts-hooks.mjs", import.meta.url);

export const loadReviewWindow = () => import("./review-window.ts");
export const loadExampleOnly = () => import("./example-only.ts");
export const loadStory = () => import("../story/shoot-story.ts");
export const loadCore = () => import("../core/shoot-core.ts");
export const loadPhone = () => import("../phone/shoot-phone.ts");
