import { expect, test, type Page } from "@playwright/test";

import { openShop, rowOf } from "./work-file-fixture";
import { failOnConsoleNoise } from "./work-status-bridge";

/** Notes on the lines of a changed file with a real pointer: what a press hits while the field under it goes. The rules are proven in `model/work/line-notes.test.ts`. */

const text = (page: Page) => page.getByTestId("work-file-text");
const line = (page: Page, row: string) => text(page).locator(`[data-row="${row}"]`);
const field = (page: Page) => page.getByRole("textbox", { name: "Note on this line" });
const kept = (page: Page) => page.getByTestId("line-note");

test.describe("notes on the lines of a changed file", () => {
  failOnConsoleNoise();

  test("one press leaves a field and opens the next on the line under the pointer, and a drag over numbers takes several", async ({ page }) => {
    await openShop(page, { width: 1512, height: 945 });
    await rowOf(page, "src/total.mjs").click();
    await line(page, ":7").click();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type("Say this in English.");
    await line(page, "9:10").click();
    await expect(kept(page)).toHaveText(["Say this in English."]);
    await expect(text(page).locator("[data-note-field]"), "under the line that was pressed, though the field above it went").toHaveCount(1);
    await expect(line(page, "9:10")).toHaveAttribute("data-noted", "alone");
    await line(page, "3:3").click();
    await expect(kept(page), "an empty field leaves nothing").toHaveCount(1);
    await expect(field(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(field(page)).toHaveCount(0);

    const [from, to] = [(await line(page, "4:4").locator("[data-number]").boundingBox())!, (await line(page, "6:6").boundingBox())!];
    await page.mouse.move(from.x + 4, from.y + 8);
    await page.mouse.down();
    await page.mouse.move(to.x + 200, to.y + 8, { steps: 4 });
    await page.mouse.up();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type("Two names for one sum.");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("work-file-note")).toHaveText(["4–6Two names for one sum.", "7Say this in English."]);
    await expect(text(page)).toBeFocused();
  });

  for (const { where, part } of [{ where: "the next line", part: "" }, { where: "the number of the next line", part: " [data-number]" }]) {
    test(`keeps a syllable still being written in its own note when ${where} is pressed`, async ({ page }) => {
      await openShop(page, { width: 1512, height: 945 });
      await rowOf(page, "src/total.mjs").click();
      await line(page, ":7").click();
      await expect(field(page)).toBeFocused();
      const keys = await page.context().newCDPSession(page);
      await keys.send("Input.insertText", { text: "결" });
      await keys.send("Input.imeSetComposition", { text: "제", selectionStart: 1, selectionEnd: 1 });
      await text(page).locator(`[data-row="9:10"]${part}`).click();
      await expect(kept(page)).toHaveText(["결제"]);
      await expect(field(page)).toBeFocused();
      await expect(field(page), "nothing of it follows into the next field").toHaveValue("");
      await keys.send("Input.insertText", { text: "two" });
      await expect(field(page)).toHaveValue("two");
      await expect(kept(page)).toHaveText(["결제"]);
    });
  }

  test("keeps a number of two digits on one line of the list in Korean, where a word too wide for its place breaks", async ({ page }) => {
    await openShop(page, { width: 1512, height: 945, locale: "ko" });
    await rowOf(page, "src/total.mjs").click();
    await line(page, "9:10").click();
    await page.keyboard.type("Round it once.");
    await page.keyboard.press("Enter");
    const number = page.getByTestId("work-file-note").getByText("10", { exact: true });
    expect(await number.evaluate((cell) => { const digits = document.createRange(); digits.selectNodeContents(cell); return digits.getClientRects().length; })).toBe(1);
  });

  test("leaves a selected piece of a line to be copied", async ({ page }) => {
    await openShop(page, { width: 1512, height: 945 });
    await rowOf(page, "src/total.mjs").click();
    const at = (await line(page, ":8").boundingBox())!;
    await page.mouse.move(at.x + 100, at.y + 10);
    await page.mouse.down();
    await page.mouse.move(at.x + 300, at.y + 10, { steps: 4 });
    await page.mouse.up();
    await expect(field(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.getSelection()!.toString().length)).toBeGreaterThan(5);
  });
});
