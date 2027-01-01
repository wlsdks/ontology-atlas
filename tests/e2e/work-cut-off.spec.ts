import { expect, test, type Page } from "@playwright/test";

import { holdContinue, letContinueGo, NINE, openAfterRestart, type CutOffWork } from "./work-cut-off-fixture";
import { workRowOf } from "./work-screen-fixture";
import { bridgeCalls } from "./work-status-bridge";

/** The card over the list after a restart: what one press goes on with, what it says of the rest, and where the focus stands. */

const card = (page: Page) => page.getByTestId("work-cut-off");
const SEVEN = NINE.filter(({ patch }) => patch === undefined);
const TWO: readonly CutOffWork[] = SEVEN.slice(0, 2);

for (const locale of ["ko", "en"] as const) {
  test(`goes on with every task that stopped, and tells which cannot, in ${locale}`, async ({ page }, testInfo) => {
    await openAfterRestart(page, NINE, { locale });
    await expect(card(page)).toHaveAttribute("data-is", "offers");
    await page.getByTestId("work-cut-off-fold").click();
    await expect(page.getByTestId("work-cut-off-reasons").getByRole("button")).toHaveText(["첫 화면 속도", "푸터 링크 정리"]);
    await page.getByTestId("work-cut-off-told").click();
    await expect(page.getByTestId("work-cut-off-told")).toHaveAttribute("aria-expanded", "true");
    await expect(card(page)).toContainText(locale === "ko" ? "어디까지 됐는지 먼저 확인하고" : "Look at what is already done");
    await page.waitForFunction(() => document.getAnimations().every(({ playState }) => playState !== "running"));
    await page.screenshot({ path: testInfo.outputPath(`offers-${locale}.png`) });
    await holdContinue(page);
    await page.getByTestId("work-cut-off-go").click();
    await expect(card(page)).toHaveAttribute("data-is", "opens");
    await expect(page.getByTestId("work-cut-off-stop")).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath(`opens-${locale}.png`) });
    await letContinueGo(page);
    await expect(card(page), "two can never go on, and were said before").toHaveAttribute("data-is", "opened", { timeout: 15_000 });
    await page.screenshot({ path: testInfo.outputPath(`opened-${locale}.png`) });
    const { continued } = await bridgeCalls(page);
    expect(continued).toHaveLength(7);
    expect(continued.map(({ message }) => message !== "")).toEqual([true, true, true, false, false, false, false]);
  });
}

test("says the limit it was told where not all of them have room, and opens them again once there is", async ({ page }, testInfo) => {
  await openAfterRestart(page, SEVEN, { locale: "ko", mostTerminals: 4 });
  await page.getByTestId("work-cut-off-go").click();
  await expect(card(page)).toHaveAttribute("data-is", "opened", { timeout: 15_000 });
  await expect(card(page)).toContainText("터미널 4개가 다 열려 있음");
  await expect(page.getByTestId("work-cut-off-reasons").getByRole("button")).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath("limit-ko.png") });
  await page.getByTestId("work-cut-off-close").click();
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await expect(workRowOf(page, NINE[0]!.name)).toHaveCount(1);
});

test("stops after the one that opens, offers the rest again, and leaves once all are open", async ({ page }) => {
  await openAfterRestart(page, SEVEN.slice(0, 3));
  await holdContinue(page);
  await page.getByTestId("work-cut-off-go").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("work-cut-off-stop")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("work-cut-off-stop"), "the second half of a double press").not.toHaveAttribute("aria-disabled");
  await expect(async () => {
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("work-cut-off-stop")).toHaveAttribute("aria-disabled", "true", { timeout: 100 });
  }).toPass();
  await expect(page.getByTestId("work-cut-off-stop")).toHaveAttribute("aria-disabled", "true");
  await letContinueGo(page);
  await expect(card(page)).toHaveAttribute("data-is", "offers");
  await expect(page.getByTestId("work-cut-off-go")).toHaveText("Continue all 2");
  await expect(page.getByTestId("work-cut-off-go")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card(page)).toHaveAttribute("data-is", "whole", { timeout: 15_000 });
  // The list keeps its rows in place while the keyboard is in it.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect(card(page), "a good end needs no press").toHaveCount(0, { timeout: 10_000 });
});

test("leaves them be on one press, until which the rows say what stopped at work", async ({ page }) => {
  await openAfterRestart(page, TWO);
  await expect(workRowOf(page, TWO[0]!.name)).toContainText("Stopped at work");
  await page.getByTestId("work-cut-off-leave").focus();
  await page.keyboard.press("Enter");
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByTestId("work-new")).toBeFocused();
  expect((await bridgeCalls(page)).continued).toEqual([]);
});

test("stands in the narrowest list without a cut word", async ({ page }, testInfo) => {
  await openAfterRestart(page, NINE, { width: 1040, height: 720 });
  await expect(card(page)).toBeVisible();
  const spills = await card(page).evaluate((box) => [box, ...box.querySelectorAll("button, h2, li > span")].filter((part) => part.scrollWidth > part.clientWidth + 1).map((part) => part.textContent));
  expect(spills).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("narrow-en.png") });
});
