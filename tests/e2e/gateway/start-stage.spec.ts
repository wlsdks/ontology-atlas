import { expect, test, type Page } from "@playwright/test";

/** A state's hold: three `--motion-choreography` steps (`StartSection`). */
const HOLD_MS = 3600;

const stage = (page: Page) => page.getByTestId("gateway-start-stage");

async function openStart(page: Page) {
  await page.clock.install();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/overview/", { waitUntil: "load" });
  await page.locator("#start").scrollIntoViewIfNeeded();
}

test.describe("overview — the start stage", () => {
  test("plays once on view, one state per hold, then holds the last and offers Replay", async ({ page }) => {
    await openStart(page);
    await expect(stage(page)).toHaveAttribute("data-start-phase", "playing");
    await expect(stage(page)).toHaveAttribute("data-start-state", "0");
    await expect(page.getByTestId("gateway-start-step-0")).toHaveAttribute("aria-current", "step");
    await page.clock.runFor(HOLD_MS);
    await expect(stage(page)).toHaveAttribute("data-start-state", "1");
    await page.clock.runFor(HOLD_MS);
    await expect(stage(page)).toHaveAttribute("data-start-state", "2");
    await page.clock.runFor(HOLD_MS);
    await expect(stage(page)).toHaveAttribute("data-start-phase", "held");
    await expect(page.getByTestId("gateway-start-replay")).toBeVisible();
  });

  test("the pause stops the advance where it is, and play resumes it", async ({ page }) => {
    await openStart(page);
    await expect(stage(page)).toHaveAttribute("data-start-phase", "playing");
    await page.getByTestId("gateway-start-motion-toggle").click();
    await page.clock.runFor(HOLD_MS * 2);
    await expect(stage(page)).toHaveAttribute("data-start-state", "0");
    await page.getByTestId("gateway-start-motion-toggle").click();
    await page.clock.runFor(HOLD_MS);
    await expect(stage(page)).toHaveAttribute("data-start-state", "1");
  });

  test("pressing a sentence shows its state and stops the advance", async ({ page }) => {
    await openStart(page);
    await page.getByTestId("gateway-start-step-2").click();
    await expect(stage(page)).toHaveAttribute("data-start-state", "2");
    await page.getByTestId("gateway-start-step-1").click();
    await page.clock.runFor(HOLD_MS * 2);
    await expect(stage(page)).toHaveAttribute("data-start-state", "1");
    await expect(stage(page)).toHaveAttribute("data-start-phase", "held");
  });

  test("reduced motion shows the last state with every sentence as prose", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openStart(page);
    await expect(stage(page)).toHaveAttribute("data-start-phase", "still");
    await expect(stage(page)).toHaveAttribute("data-start-state", "2");
    await expect(page.getByTestId("gateway-start-steps").getByRole("button")).toHaveCount(0);
    await expect(page.getByTestId("gateway-start-motion-toggle")).toHaveCount(0);
  });
});
