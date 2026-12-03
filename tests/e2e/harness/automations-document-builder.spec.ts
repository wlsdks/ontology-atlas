import { expect, test, type Page } from "@playwright/test";

import { seedFirstRunSeen } from "../first-run-seed";
import { installDesktopBridge, openDocumentAutomations } from "../rounds-desktop-bridge";

/**
 * Document automations built from blocks, opened from Automations' Documents lane: the cadence rail
 * under a real pointer and the keyboard, and the record an import writes into `rounds.json`.
 * The desktop bridge is stubbed.
 */

async function openNewDocumentAutomation(page: Page) {
  await openDocumentAutomations(page);
  await page.getByTestId("automations-new").click();
  await expect(page.getByTestId("automation-builder")).toBeVisible();
}

function storedRounds(page: Page) {
  return page.evaluate(() => {
    const files = (window as unknown as { __roundsStubFiles: Record<string, string> }).__roundsStubFiles;
    return JSON.parse(files[".ontology-atlas/rounds.json"]);
  });
}

async function importFromConfluence(page: Page) {
  await page.getByTestId("automation-change-block").click();
  await page.getByTestId("automation-pick-importService").click();
  await page.getByTestId("automation-block-then").click();
  await page.getByTestId("automation-pick-writeDraft").click();
  await page.getByTestId("automation-block-do").click();
  await expect(page.getByTestId("automation-services").getByRole("button", { name: "Confluence" })).toHaveAttribute("aria-pressed", "true");
}

test.describe("Document automations from blocks", () => {
  test("an import is no modal, says what it will do, and lands in rounds.json as the form wrote it", async ({ page }) => {
    await seedFirstRunSeen(page);
    await installDesktopBridge(page, { seedRounds: false });
    await openNewDocumentAutomation(page);
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
    await expect(page.getByTestId("automation-preview")).toHaveAttribute("data-preview", "checkSourcesReview");
    await expect(page.getByTestId("automation-cost")).toHaveAttribute("data-cost-tone", "quiet");

    await importFromConfluence(page);
    await expect(page.getByTestId("automation-preview")).toHaveAttribute("data-preview", "importDraft");
    await page.getByTestId("automation-service-location").fill("ENG space");

    await page.getByTestId("automation-block-when").click();
    await page.getByTestId("automation-cadence-unit").getByRole("radio", { name: "Day" }).click();
    await page.getByTestId("automation-cadence-day").getByRole("radio", { name: "Weekdays" }).click();
    await expect(page.getByTestId("automation-block-when")).toContainText("Weekdays at 09:00");

    await page.getByTestId("automation-save").click();
    await expect(page.getByTestId("automation-builder")).toBeHidden();
    await expect(page.getByTestId("automations-list")).toContainText("Weekdays at 09:00");

    const stored = await storedRounds(page);
    expect(stored.rounds).toHaveLength(1);
    expect(stored.rounds[0]).toMatchObject({
      kind: "service",
      connectorId: "c1",
      connectorName: "confluence",
      enabled: true,
      onStale: "redraft",
      limit: 20,
      cadence: { daily: "09:00", weekdaysOnly: true },
    });
    expect(stored.rounds[0].places).toEqual([
      { kind: "vault", paths: [] },
      { kind: "service", connectorId: "c1", connectorName: "confluence", location: "ENG space" },
    ]);
  });

  test("drag the cadence thumb and switch the unit, and the chain and the record follow", async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    await seedFirstRunSeen(page);
    await installDesktopBridge(page, { seedRounds: false });
    await openNewDocumentAutomation(page);
    await page.getByTestId("automation-block-when").click();

    const when = page.getByTestId("automation-block-when");
    const thumb = page.getByTestId("automation-cadence-thumb");
    const rail = page.getByTestId("automation-cadence-rail");
    await expect(thumb).toHaveAttribute("aria-valuetext", "every hour");

    // Five detents sit at 0 / 25 / 50 / 75 / 100 percent, so a press 40% across the track is nearest ten minutes.
    await page.getByTestId("automation-cadence-unit").getByRole("radio", { name: "Minutes" }).click();
    const track = await rail.boundingBox();
    if (!track) throw new Error("the cadence rail was not drawn");
    await page.mouse.move(track.x + track.width * 0.4, track.y + track.height / 2);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * 0.4, track.y + track.height / 2, { steps: 4 });
    await expect(when).toContainText("Every 10 minutes");
    await page.mouse.up();
    await expect(thumb).toHaveAttribute("aria-valuetext", "every 10 minutes");

    // The thumb settles on the detent, not where the finger let go; the spring is polled, not slept past.
    const offsetFrom = async (minutes: number) => {
      const settled = await thumb.boundingBox();
      const detent = await page.locator(`[data-cadence-detent='${minutes}']`).boundingBox();
      if (!settled || !detent) throw new Error("the thumb or its detent was not drawn");
      return Math.abs(settled.x + settled.width / 2 - (detent.x + detent.width / 2));
    };
    await expect.poll(() => offsetFrom(10)).toBeLessThan(2);

    // Switching the unit carries the value onto the rail the new unit can say.
    await page.getByTestId("automation-cadence-unit").getByRole("radio", { name: "Hours" }).click();
    await expect(thumb).toHaveAttribute("aria-valuetext", "every hour");
    await expect.poll(() => offsetFrom(60)).toBeLessThan(2);

    await page.getByTestId("automation-cadence-unit").getByRole("radio", { name: "Minutes" }).click();
    await page.locator("[data-cadence-detent='10']").click();
    await expect(when).toContainText("Every 10 minutes");

    await page.getByTestId("automation-block-do").click();
    await importFromConfluence(page);
    // 144 agent runs a day is past the 48 the cost line tolerates quietly.
    await expect(page.getByTestId("automation-cost")).toHaveAttribute("data-cost-tone", "alarming");

    await page.getByTestId("automation-save").click();
    await expect(page.getByTestId("automation-builder")).toBeHidden();
    await expect(page.getByTestId("automations-list")).toContainText("Every 10 minutes");
    const stored = await storedRounds(page);
    expect(stored.rounds[0]).toMatchObject({ kind: "service", cadence: { everyMinutes: 10 }, connectorId: "c1" });

    const noise = /Download the React DevTools|Turbopack|hot-update|Fast Refresh|scroll-behavior/i;
    expect(problems.filter((line) => !noise.test(line))).toEqual([]);
  });

  test("the cadence rail answers the keyboard, so nobody has to drag", async ({ page }) => {
    await seedFirstRunSeen(page);
    await installDesktopBridge(page, { seedRounds: false });
    await openNewDocumentAutomation(page);
    await page.getByTestId("automation-block-when").click();
    await page.getByTestId("automation-cadence-unit").getByRole("radio", { name: "Minutes" }).click();
    const thumb = page.getByTestId("automation-cadence-thumb");
    await thumb.focus();
    await page.keyboard.press("Home");
    await expect(thumb).toHaveAttribute("aria-valuetext", "every minute");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(thumb).toHaveAttribute("aria-valuetext", "every 10 minutes");
    await page.keyboard.press("End");
    await expect(thumb).toHaveAttribute("aria-valuetext", "every 30 minutes");
    await expect(page.getByTestId("automation-block-when")).toContainText("Every 30 minutes");
  });
});
