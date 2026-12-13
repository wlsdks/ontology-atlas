import { expect, test } from "@playwright/test";

import { bridgeState, FIXTURE_FLOW, FIXTURE_OVERVIEW } from "./organization-bridge";
import { openOrganization } from "./organization-screen-harness";

const [CLAIMS] = FIXTURE_FLOW.processes;

/** The fixture folder's overview with the flow folder's work beside its documents, so a work can be asked about. */
const OVERVIEW = {
  ...FIXTURE_OVERVIEW,
  documents: [
    ...FIXTURE_OVERVIEW.documents,
    ...[...FIXTURE_FLOW.processes, ...FIXTURE_FLOW.withoutSteps].map((work) => ({ slug: work.slug, type: "work", title: work.title, summary: work.title, relations: [], openQuestions: [], hasReading: false })),
  ],
};

test.describe("organization flow", () => {
  test("at the smallest window, the key stands under the drawing and beside an open step's panel, covering neither", async ({ page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    await openOrganization(page, OVERVIEW);
    await page.getByTestId("app-nav-rail-item-flow").click();
    await expect(page.getByTestId("flow")).toHaveAttribute("data-flow-state", "ready", { timeout: 30_000 });
    const key = page.getByTestId("flow-key");
    const pane = page.getByTestId("flow-pane");
    const gapUnderDrawing = async () => {
      const [keyBox, paneBox] = [await key.boundingBox(), await pane.boundingBox()];
      return keyBox!.y - (paneBox!.y + paneBox!.height);
    };
    expect(await gapUnderDrawing()).toBeGreaterThanOrEqual(0);

    await page.getByTestId("flow-step").nth(1).click();
    const panel = page.getByTestId("flow-panel");
    await expect(panel).toBeVisible();
    expect(await gapUnderDrawing()).toBeGreaterThanOrEqual(0);
    const names = await key.locator("li").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().right));
    const panelLeft = await panel.evaluate((element) => element.getBoundingClientRect().left);
    expect(Math.max(...names)).toBeLessThanOrEqual(panelLeft);
  });

  test("an organization folder's rail reaches Flow, which draws the process with two steps hollow, holds the seen account in front, and opens a step from the keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openOrganization(page, OVERVIEW);
    await page.getByTestId("app-nav-rail-item-flow").click();
    await page.waitForURL(/\/en\/flow\/$/);
    const screen = page.getByTestId("flow");
    await expect(screen).toHaveAttribute("data-flow-state", "ready", { timeout: 30_000 });
    await expect(screen).toHaveAttribute("data-flow-process", CLAIMS!.slug);
    await expect(page.getByTestId("flow-process-title")).toHaveText(CLAIMS!.title);

    // Five steps, the two only the manual has drawn hollow.
    const steps = page.getByTestId("flow-step");
    await expect(steps).toHaveCount(5);
    await expect(page.locator('[data-testid="flow-step"][data-hollow]')).toHaveCount(2);

    // Holding Seen in the key keeps the three seen steps and the two seen arrows at full ink; the rest recede, none hidden.
    const seen = page.locator('[data-testid="flow-key-basis"][data-basis="seen"]');
    await seen.click();
    await expect(seen).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(0, 0);
    await expect(page.getByTestId("flow-process-view")).toHaveAttribute("data-flow-held", "seen");
    await expect(page.locator('[data-testid="flow-step"][data-ink="full"]')).toHaveCount(3);
    await expect(page.locator('[data-testid="flow-arrow"][data-ink="full"]')).toHaveCount(2);
    await expect(page.locator('[data-testid="flow-arrow"][data-ink="full"]').first()).toHaveAttribute("data-bases", /seen/);
    await expect(page.getByTestId("flow-arrow")).toHaveCount(CLAIMS!.arrows.length);
    // Pressed again it lets go; the focus moving on lets go of what it showed.
    await seen.click();
    await expect(seen).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("flow-process-view")).not.toHaveAttribute("data-flow-held", /./);

    // The keyboard walks the steps in order, opens one, and Escape hands the focus back to it.
    await steps.first().focus();
    await expect(page.locator('[data-testid="flow-step"][data-ink="receded"]')).toHaveCount(0);
    await page.keyboard.press("ArrowRight");
    const second = steps.nth(1);
    await expect(second).toBeFocused();
    await expect(second).toHaveAccessibleName(/^Step 2 of 5, Check the policy, done by Claims handler$/);
    await page.keyboard.press("Enter");
    const panel = page.getByTestId("flow-panel");
    await expect(page.getByTestId("flow-panel-title")).toHaveText("Check the policy");
    await expect(page.getByTestId("flow-panel-title")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(second).toBeFocused();

    // The step the manual names no doer for stands in the process's one doer's row, said so.
    await expect(steps.last()).toHaveAccessibleName(/^Step 5 of 5, Pay the claim, done by Claims team lead, as the whole process is; not stated for this step$/);

    // Reading the drawing starts no agent.
    expect((await bridgeState(page)).commands.filter((command) => command === "acp_start" || command === "acp_send")).toEqual([]);
  });
});
