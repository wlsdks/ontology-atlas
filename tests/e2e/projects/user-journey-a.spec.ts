import { expect, test } from "@playwright/test";
import { atlasSampleFiles, installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * Replays the public-visitor journey (guide §2.A) as one flow.
 *
 * Fatal breaks (the detail page not opening, Cmd+K not opening) fail the test;
 * perceived latency and missing copy are reported to the console as candidates for
 * the next cycle.
 *
 * Segments covered:
 *   A1. Enter via a shared link (`/en/project/fallback/?slug=ontology-atlas`) → the detail reads immediately
 *   A2. Enter at the root (`/en/`) → the map (HomePage) is the first screen — the
 *       INDEX / brand pill appears within 10s with no marketing-landing detour.
 *   A5. Cmd+K opens and closes the search palette from the detail page
 *
 * A3/A4 topology interaction is covered by topology-drag.
 */

const FINDING_LIMIT = 15;

test("public journeys A1, A2 and A5 in one flow", async ({ page }) => {
  // This journey walks the dogfood project (`/project/fallback/?slug=ontology-atlas`), so the folder holds the Atlas sample.
  await installDesktopRailRuntime(page, atlasSampleFiles(), undefined, { replaceFixture: true });
  await mountDesktopVault(page, "en");
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  /** Time budgets — machine-dependent, so they are **reported only**. */
  const findings: string[] = [];
  /* Deterministic facts fail the test; only machine-dependent parts (TTFB budgets) are reported. */
  const defects: string[] = [];

  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  // A1. Shared link → detail
  // The URL slug is `ontology-atlas`; the on-screen name is `Ontology Atlas`. What
  // matters here is whether that project rendered, not the notation.
  const EXPECTED_DETAIL_NAME = "Ontology Atlas";
  const DETAIL_NAME_RE = /ontology[- ]atlas/i;
  const detailStart = Date.now();
  await page.goto("/en/project/fallback/?slug=ontology-atlas", { waitUntil: "domcontentloaded" });
  const detailHeading = page.getByRole("heading").first();
  await expect(detailHeading).toBeVisible({ timeout: 10_000 });
  const detailTtfb = Date.now() - detailStart;
  const detailTitle = await page.title();
  if (!detailTitle || !DETAIL_NAME_RE.test(detailTitle)) {
    defects.push(`A1 title lacks the project name "${EXPECTED_DETAIL_NAME}": "${detailTitle}"`);
  }
  if (detailTtfb > 5_000) {
    findings.push(`A1 detail took ${detailTtfb}ms to the first heading (over 5s)`);
  }
  // Confirms the detail body really hydrated and the project name appears in it. The
  // server HTML is empty because rendering is client-side, so it appears only after
  // hydration. This assertion catches the "metadata present, body empty"
  // regression.
  const nameInBody = await page
    .getByText(EXPECTED_DETAIL_NAME)
    .first()
    .waitFor({ state: "visible", timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  if (!nameInBody) {
    defects.push(
      `A1 body still lacks the text "${EXPECTED_DETAIL_NAME}" after hydration; client-side render may have failed`,
    );
  }

  // The app's rail starts directly with its destinations and carries no brand link, so the root's first screen is the Map heading.
  // A folder opens again on the screen it was left on; this step is about the map.
  await page.evaluate(() => window.localStorage.removeItem("ontology-atlas:last-screen:v1"));
  const landingStart = Date.now();
  await page.goto("/en/", { waitUntil: "domcontentloaded" });
  const productName = page.getByRole("heading", { name: "Map", level: 1, exact: true });
  await expect(productName).toBeVisible({ timeout: 10_000 });
  const landingTtfb = Date.now() - landingStart;
  if (landingTtfb > 5_000) {
    findings.push(`A2 took ${landingTtfb}ms to the root map product mark (over 5s)`);
  }

  // A5. Cmd+K on the detail page → the folder's search, in place: it finds a concept, not only a
  // related project, and the URL stays put.
  await page.goto("/en/project/fallback/?slug=ontology-atlas", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading").first()).toBeVisible({ timeout: 10_000 });
  const isMac = process.platform === "darwin";
  const detailPathBefore = new URL(page.url()).pathname;
  const paletteInput = page.getByRole("dialog").getByRole("combobox");
  // The shortcut is bound once the page has hydrated, which exposes no signal of its own:
  // press until the palette answers, never pressing again once it is open.
  await expect(async () => {
    if (!(await paletteInput.isVisible())) await page.keyboard.press(isMac ? "Meta+k" : "Control+k");
    await expect(paletteInput).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  // The URL must not leave the detail page.
  expect(new URL(page.url()).pathname).toBe(detailPathBefore);
  await paletteInput.fill("map");
  await expect(page.getByRole("dialog").getByRole("option").first()).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await expect(paletteInput).toHaveCount(0, { timeout: 3_000 });

  // A5'. `?` on the detail page → toggles the ShortcutSheet in place
  // `useTypingShortcuts` matches on `event.key === '?'`, so a KeyboardEvent is
  // dispatched directly to avoid depending on Playwright's keymap.
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "?" }));
  });
  const shortcutDialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(shortcutDialog).toBeVisible({ timeout: 3_000 });
  expect(new URL(page.url()).pathname).toBe(detailPathBefore);
  await page.keyboard.press("Escape");
  await expect(shortcutDialog).toHaveCount(0, { timeout: 3_000 });

  // Report
  console.log(`[JOURNEY-A] A1 detail heading ${detailTtfb}ms`);
  console.log(`[JOURNEY-A] A2 root map product mark ${landingTtfb}ms`);
  console.log(`[JOURNEY-A] findings=${findings.length} pageerror=${pageErrors.length} console.error=${consoleErrors.length}`);
  for (const f of findings.slice(0, FINDING_LIMIT)) console.log(`[JOURNEY-A]   • ${f}`);
  for (const e of pageErrors.slice(0, FINDING_LIMIT)) console.log(`[JOURNEY-A]   ! pageerror: ${e}`);
  for (const e of consoleErrors.slice(0, FINDING_LIMIT)) console.log(`[JOURNEY-A]   ! console.error: ${e}`);

  console.log(`[JOURNEY-A] defects=${defects.length}`);
  for (const d of defects) console.log(`[JOURNEY-A]   ✗ ${d}`);

  // pageerror and **deterministic facts** fail. Time budgets (findings) and console.error are reports.
  expect(pageErrors, `${pageErrors.length} pageerror(s) during the public journey:\n${pageErrors.slice(0, 5).join("\n")}`).toHaveLength(0);
  expect(
    defects,
    `${defects.length} things the public journey promises are missing from the screen:\n${defects.join("\n")}`,
  ).toEqual([]);
});
