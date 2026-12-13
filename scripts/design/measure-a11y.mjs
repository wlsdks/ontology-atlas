/**
 * Accessibility inventory: count the violations before switching a rule engine on, since a rule at
 * a scale one PR cannot clear is noise. It is an inventory, not a gate. Usage: serve the static
 * export after `pnpm build`, then `node scripts/design/measure-a11y.mjs [baseUrl] [route...]`.
 * The website's pages are measured as a visitor sees them; every other route is measured in the
 * app with the Storefront sample folder open (`scripts/lib/desktop-app/open-folder-in-app.mjs`).
 */

import { chromium } from "@playwright/test";
import { createRequire } from "node:module";

import { loadDesktopHarness, openSurfaces } from "../lib/desktop-app/open-folder-in-app.mjs";

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve("axe-core/axe.min.js");

const [, , maybeBase, ...maybeRoutes] = process.argv;
const BASE = maybeBase?.startsWith("http") ? maybeBase : "http://localhost:4173";
const ROUTES = (maybeBase?.startsWith("http") ? maybeRoutes : [maybeBase, ...maybeRoutes]).filter(Boolean);
const DEFAULT_ROUTES = [
  "/ko",
  "/ko/topology",
  "/ko/docs",
  "/ko/projects",
  "/ko/download",
  "/ko/guide",
];
const VIEWPORT = { width: 1512, height: 900 };

const browser = await chromium.launch({ headless: true });
const surfaces = openSurfaces(browser, {
  baseUrl: BASE,
  files: (await loadDesktopHarness()).storefrontFiles(),
  locale: "ko",
  // The app's content security policy would refuse the injected axe script.
  context: { viewport: VIEWPORT, deviceScaleFactor: 2, bypassCSP: true },
});
const rows = [];

for (const route of ROUTES.length > 0 ? ROUTES : DEFAULT_ROUTES) {
  const page = await surfaces.visit(`${route}${route.includes("?") ? "&" : "?"}guides=off`);
  await page.waitForTimeout(2500);
  await page.addScriptTag({ path: AXE_PATH });
  const result = await page.evaluate(async () => {
    // WCAG 2.1/2.2 A and AA only: the `best-practice` tag is advice, and mixing it into a pre-switch-on
    // inventory merges spec violations and taste into one number.
    const run = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      resultTypes: ["violations"],
    });
    return run.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      count: v.nodes.length,
      sample: v.nodes[0]?.target?.join(" ") ?? "",
    }));
  });
  rows.push({ route, violations: result });
}

await surfaces.close();
await browser.close();

/** Folded by rule — **the unit of prescription is the rule, not the route.** */
const byRule = new Map();
for (const { route, violations } of rows) {
  for (const v of violations) {
    const e = byRule.get(v.id) ?? { id: v.id, impact: v.impact, help: v.help, nodes: 0, routes: new Set(), sample: v.sample };
    e.nodes += v.count;
    e.routes.add(route);
    byRule.set(v.id, e);
  }
}

const IMPACT_ORDER = { critical: 0, serious: 1, moderate: 2, minor: 3 };
const ranked = [...byRule.values()].sort(
  (a, b) => (IMPACT_ORDER[a.impact] ?? 9) - (IMPACT_ORDER[b.impact] ?? 9) || b.nodes - a.nodes,
);

console.log(`\n  accessibility census — axe-core, WCAG 2.x A/AA only · ${VIEWPORT.width}×${VIEWPORT.height}\n`);
for (const { route, violations } of rows) {
  const nodes = violations.reduce((n, v) => n + v.count, 0);
  console.log(`  ${route.padEnd(24)} rules ${String(violations.length).padStart(2)} · elements ${String(nodes).padStart(3)}`);
}
console.log(`\n  by rule (the unit of a prescription):\n`);
for (const r of ranked) {
  console.log(`  [${(r.impact ?? "?").padEnd(8)}] ${r.id.padEnd(34)} elements ${String(r.nodes).padStart(3)} · routes ${r.routes.size}`);
  console.log(`             ${r.help}`);
    console.log(`             example: ${r.sample}`);
}
console.log(
  `\n  total: ${ranked.length} rules · ${ranked.reduce((n, r) => n + r.nodes, 0)} elements\n` +
    `  ⚠️ If this count is too large to clear in one PR, do not turn the gate on — the noise buries the signal we already have.\n`,
);
