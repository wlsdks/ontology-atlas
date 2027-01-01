import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { dogfoodEvidenceVault } from "../../hex-board-vaults";

const DOMAIN = "human-workbench";
const CONTROLS = ["hex-board-stale-only", "hex-board-regions-only", "hex-board-relief"] as const;
const PICTURES = process.env.HEX_CONTROLS_CAPTURE_DIR ?? null;

async function openWithPanel(page: Page, locale: string, width: number, height: number) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => {
    localStorage.setItem("atlas.appearance.hex-board", "on");
    localStorage.setItem("atlas.appearance.hex-relief", "on");
  });
  const vault = dogfoodEvidenceVault();
  await installDesktopRailRuntime(page, vault.files, undefined, { replaceFixture: true, gitPathChanges: vault.changes });
  await page.goto(`/${locale}/?guides=off&e2e=1`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("first-run-open").click();
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-evidence", "measured", { timeout: 60_000 });
  const domain = page.locator(`[data-hex-id$="${DOMAIN}"]`);
  await domain.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
}

for (const locale of ["ko", "en", "ja"])
  for (const [width, height] of [[1040, 720], [1280, 800], [1512, 948]] as const)
    test(`every control of Hex is pressed at ${width} in ${locale} with the list and a panel open`, async ({ page }) => {
      await openWithPanel(page, locale, width, height);
      // The smallest window folds the list for the panel; the person opens it again.
      if (width === 1040) await page.getByTestId("topology-index-tab").click();
      await expect(page.getByTestId("topology-index-fold")).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId("map-detail-panel")).toBeVisible();
      if (PICTURES) await page.screenshot({ path: `${PICTURES}-${locale}-${width}.png` });
      const panel = (await page.getByTestId("map-detail-panel").boundingBox())!;
      const legend = page.getByTestId("hex-board-legend");
      if (await legend.isVisible()) {
        const box = (await legend.boundingBox())!;
        expect(box.x + box.width, "the legend ends before the panel").toBeLessThanOrEqual(panel.x);
      }
      for (const id of CONTROLS) {
        const control = page.getByTestId(id);
        await expect(control).toHaveAccessibleName(/\S/);
        const was = await control.getAttribute("aria-pressed");
        await control.click({ timeout: 3_000 });
        await expect(control).toHaveAttribute("aria-pressed", was === "true" ? "false" : "true");
      }
    });
