import { expect, test, type Page } from "@playwright/test";

import { CALM, openResources, outsidePort } from "./monitor-resources-fixture";
import { bridgeCalls, failOnConsoleNoise, setStop } from "./work-status-bridge";

/** The ports of This computer: one server without a session, found by its port and stopped once. */

failOnConsoleNoise();

const tries = async (page: Page) => (await bridgeCalls(page)).invoked.filter(({ command }: { command: string }) => command === "work_status_ports_free").length;

test("a typed port names who has it, one yes sends one stop, and no port is tried off the tab", async ({ page }) => {
  const left = outsidePort(3748, null, { script: "serve.mjs", folder: ["sample"], stopPid: 12 });
  await openResources(page, { ...CALM, ports: [left, outsidePort(3749, null, { script: "serve.mjs", folder: ["sample"], stopPid: 13 })] });
  await page.getByTestId("monitor-see-all").click();
  await expect(page.getByTestId("computer-ports-door")).toBeVisible();
  expect(await tries(page)).toBe(0);
  await page.getByTestId("computer-ports-door").click();
  await expect(page.getByTestId("ports-field")).toBeFocused();
  await expect(page.getByTestId("ports-server")).toHaveCount(2);

  await page.keyboard.type("9999");
  await expect(page.getByTestId("ports-answer")).toHaveText("Nothing uses it");
  await page.keyboard.press("Escape");
  await page.keyboard.type("3748");
  await expect(page.getByTestId("ports-answer")).toHaveText("Running without a session");
  await setStop(page, { kind: "still-running", ports: [3748] });
  await page.getByTestId("ports-answer-stop").click();
  await expect(page.getByTestId("ports-stop-cancel")).toBeFocused();
  // measurement window: a press answers nothing for half a second, and the page shows no sign of its end.
  await page.waitForTimeout(600);
  await page.getByTestId("ports-stop-confirm").click();
  await expect(page.getByTestId("ports-outcome")).toContainText("still running");
  await expect(page.getByTestId("ports-answer-stop")).toHaveCount(0);
  expect((await bridgeCalls(page)).stopsAsked).toEqual([12]);

  await page.getByRole("tab", { name: "At a glance" }).click();
  await expect(page.getByTestId("ports-field")).toHaveCount(0);
  const atLeave = await tries(page);
  // measurement window: longer than one sample of five seconds, in which nothing may be tried.
  await page.waitForTimeout(6_000);
  expect(await tries(page)).toBe(atLeave);
});
