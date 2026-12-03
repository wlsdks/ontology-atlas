import { expect, test, type Page } from "@playwright/test";

import { installDesktopBridge, openOntologyAutomations } from "../rounds-desktop-bridge";

/**
 * The automation builder in the app: three blocks, When → Do → Then, replacing the schedule forms.
 * What a chain saves is `automation-chain.test.ts`; this walks what a person presses. Its widths
 * are measured in `automation-builder-widths.spec.ts`.
 */

type StubWindow = { __roundsStubFiles: Record<string, string> };

const storedRounds = (page: Page) =>
  page.evaluate(() => {
    const text = (window as unknown as StubWindow).__roundsStubFiles[".ontology-atlas/rounds.json"];
    return text ? (JSON.parse(text).rounds as { id: string; kind: string; limit?: number }[]) : [];
  });

test.describe("the automation builder", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await installDesktopBridge(page, { seedRounds: false });
  });

  test("builds a recheck from blocks, saves it into the list and returns focus; Escape leaves without writing", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 945 });
    await openOntologyAutomations(page);

    await page.getByTestId("automations-stage-new").click();
    const builder = page.getByTestId("automation-builder");
    await expect(page.getByTestId("automation-block-do")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(builder).toHaveCount(0);
    await expect(page.getByTestId("automations-new")).toBeFocused();
    expect(await storedRounds(page)).toEqual([]);

    await page.getByTestId("automations-new").click();
    await page.getByTestId("automation-change-block").click();
    await page.getByTestId("automation-pick-recheckConcepts").click();
    await expect(page.getByTestId("automation-problem")).toBeVisible();
    await expect(page.getByTestId("automation-connector-1")).toHaveAttribute("data-joint", "broken");
    await page.getByTestId("automation-block-then").click();
    await page.getByTestId("automation-pick-markAccurate").click();
    await expect(page.getByTestId("automation-connector-1")).toHaveAttribute("data-joint", "joined");
    await expect(page.getByTestId("automation-preview")).toHaveAttribute("data-preview", "recheckMark");
    await page.getByTestId("automation-save").click();

    await expect(builder).toHaveCount(0);
    await expect(page.getByTestId("automations-list-count")).toHaveText("1");
    await expect(page.getByTestId("automations-new")).toBeFocused();
    expect((await storedRounds(page)).map(({ kind, limit }) => ({ kind, limit }))).toEqual([{ kind: "recheck", limit: 10 }]);
  });
});
