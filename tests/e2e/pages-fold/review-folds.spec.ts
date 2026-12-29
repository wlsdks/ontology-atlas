import { expect, test, type Page } from "@playwright/test";

import { installMapCheckBridge, PAY, recheckCommits, words } from "../automations-map-check-fixture";
import { fakeOperations } from "../fake-operations";
import { navigateInApp } from "../navigate-in-app";
import { openFolderFromFirstRun } from "../open-folder";
import { AREA_INSET } from "../page-fit";
import { expectPressable, giveRoomBack, narrowPageTo, NARROWEST_PAGE, pastThePage } from "./narrow-page";

/** Review beside the agent's panel: the question, its description, the commits and the code in one column, and the answers always at the page's foot. */

const LONG_CLAIM = "Charges a card in two steps, reserving the amount before the order is packed and capturing it once the parcel leaves. ".repeat(14).trim();
const concept = (n: number, title: string, cites: boolean) => ["---", "kind: capability", `uid: 00000000-0000-4000-8000-00000000000${n}`, `title: ${title}`, "domain: domains/billing", `path: ${PAY.path}`, "---", "", cites ? `${LONG_CLAIM} (\`${PAY.path}:L1-L27\`)` : "Charges a card.", ""].join("\n");
const PATCH = `@@ -1,27 +1,28 @@\n export function pay() {\n${Array.from({ length: 24 }, (_, at) => `   step(${at});\n`).join("")}-  charge();\n+  reserve();\n+  capture();\n }\n`;

async function openReview(page: Page, locale: string) {
  await installMapCheckBridge(page, { docs: { "capabilities/pay.md": concept(1, "Pay an invoice", true), "capabilities/bill.md": concept(2, "Bill a customer", true), "capabilities/plan.md": concept(3, "Plan a charge", false) } });
  await fakeOperations(page, {
    cited_code: async ({ documents, withLines }) => documents.map(({ document }) => ({
      document, says: withLines ? LONG_CLAIM : null, comparedAt: "2026-12-01T09:00:00.000Z",
      places: document.includes("plan") ? [] : [{ path: PAY.path, start: 1, end: 27, pathNow: PAY.path, changed: 1, added: 1, patch: withLines ? PATCH : null, removedBy: null, refused: false }],
    })),
  });
  await openFolderFromFirstRun(page, locale);
  await navigateInApp(page, `/${locale}/changes/`);
  await expect(page.getByTestId("review-code").locator('[data-side="removed"]')).toContainText("charge();", { timeout: 30_000 });
}

for (const [width, window] of [[NARROWEST_PAGE, { width: 1040, height: 720 }], [696, { width: 1280, height: 800 }]] as const) {
  for (const locale of ["ko", "en"]) {
    test(`a page of ${width} keeps the question, its description and both answers in the window, in ${locale}`, async ({ page }) => {
      await openReview(page, locale);
      await narrowPageTo(page, width, window);
      const right = page.getByTestId("review-still-right");
      const wrong = page.getByTestId("review-wrong");
      const code = page.getByTestId("review-code");
      await expectPressable(right);
      await expectPressable(wrong);
      expect(await code.getByRole("region").evaluate((region) => region.scrollHeight - region.clientHeight), "only the question scrolls, not its code").toBeLessThanOrEqual(1);
      await right.focus();
      await wrong.focus();
      expect(await page.getByTestId("review-pane-scroll").evaluate((pane) => pane.scrollTop), "reaching an answer scrolls nothing").toBe(0);
      expect(await pastThePage(page)).toEqual([]);

      const bar = (await page.getByTestId("review-answers").boundingBox())!;
      expect(Math.round(bar.y + bar.height), "the answers stand on the area's foot").toBe(-AREA_INSET + await page.getByTestId("app-shell-body-slot").evaluate((slot) => Math.round(slot.getBoundingClientRect().bottom)));
      const tops = await page.evaluate(() => ["review-asked", "review-evidence", "review-says", "review-commits", "review-place"].map((id) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().top));
      expect(tops, "question, how much changed, description, commits, code").toEqual([...tops].sort((one, other) => one - other));

      await test.step("the description unfolds whole in its place", async () => {
        const text = page.getByTestId("review-document");
        await expect(text).toBeHidden();
        await page.getByTestId("review-whole-text").click();
        await expect(text).toBeVisible();
        await expect(page.getByTestId("review-says")).toHaveCount(0);
        await expect(page.getByRole("region", { name: words(locale, "changeBriefing.recheck")("documentSays") })).toBeFocused();
      });

      await test.step("what an answer opens stands above the answers and covers neither", async () => {
        const stood = (await right.boundingBox())!;
        await wrong.click();
        const fix = page.getByTestId("review-fix");
        await expect(fix).toBeVisible();
        await expectPressable(page.getByTestId("review-edit"));
        const opened = (await page.getByTestId("review-opened").boundingBox())!;
        expect(Math.round(opened.y + opened.height)).toBeLessThanOrEqual(Math.round(stood.y) + 1);
        expect((await right.boundingBox())!.y, "the answers keep their place").toBeCloseTo(stood.y, 0);
        await expectPressable(right);
        await wrong.click();
        await expect(fix).toHaveCount(0);
      });

      await test.step("an answer is written once, and its Undo is over the bar", async () => {
        await right.click();
        await expect.poll(async () => (await recheckCommits(page)).length).toBe(1);
        await expectPressable(page.getByTestId("recheck-undo"));
        await page.getByTestId("recheck-undo").click();
        await expect(page.getByTestId("recheck-undo")).toHaveCount(0);
      });

      await test.step("the list stands behind its button, and the row pressed brings its question", async () => {
        const list = page.getByTestId("review-list");
        await expect(list).toBeHidden();
        await page.getByTestId("page-list-button").click();
        await expect(list).toBeVisible();
        await expect(page.getByTestId("review-question")).toBeHidden();
        expect(await pastThePage(page)).toEqual([]);
        await list.getByRole("option").last().click();
        await expect(list).toBeHidden();
        await expect(page.getByTestId("review-question")).toHaveAttribute("data-heap", "other");
      });

      await giveRoomBack(page);
      await expect(page.getByTestId("review-list")).toBeVisible();
      await expect(page.getByTestId("page-list-button")).toBeHidden();
    });
  }
}
