import { createRequire } from "node:module";

/** The file of axe-core that a spec injects into the page it audits. */
export const AXE_PATH = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
