import { expect, test, type Page } from "@playwright/test";

import { installMapCheckBridge, PAY, recheckCommits, words } from "../automations-map-check-fixture";
import { fakeOperations } from "../fake-operations";
import { navigateInApp } from "../navigate-in-app";
import { openFolderFromFirstRun } from "../open-folder";
import { expectPressable, giveRoomBack, narrowPageTo, NARROWEST_PAGE, pastThePage } from "./narrow-page";

/** Review beside the agent's panel: the claim, its code and its commits in one column, and the answers always at the page's foot. */

const concept = (n: number, title: string, cites: boolean) => ["---", "kind: capability", `uid: 00000000-0000-4000-8000-00000000000${n}`, `title: ${title}`, "domain: domains/billing", `path: ${PAY.path}`, "---", "", cites ? `Charges a card (\`${PAY.path}:L1-L27\`).` : "Charges a card.", ""].join("\n");
const LONG_CLAIM = "Charges a card in two steps, reserving the amount before the order is packed and capturing it once the parcel leaves. ".repeat(14).trim();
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
    test(`a page of ${width} keeps the claim, the code and both answers in the window, in ${locale}`, async ({ page }) => {
      const t = words(locale, "changeBriefing.review");
      await openReview(page, locale);
      await narrowPageTo(page, width, window);
      const right = page.getByTestId("review-still-right");
      const wrong = page.getByTestId("review-wrong");
      const code = page.getByTestId("review-code");
      await expectPressable(right);
      await expectPressable(wrong);
      await expect(code).toBeInViewport();
      expect((await code.boundingBox())!.height).toBeGreaterThanOrEqual(320);
      expect(await pastThePage(page)).toEqual([]);

      const bar = (await page.getByTestId("review-answers").boundingBox())!;
      expect(Math.round(bar.y + bar.height), "the answers stand on the page's foot").toBe(await page.getByTestId("app-shell-body-slot").evaluate((slot) => Math.round(slot.getBoundingClientRect().bottom)));
      const tops = await page.evaluate(() => ["review-asked", "review-says", "review-code", "review-evidence"].map((id) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().top));
      expect(tops, "claim, code, commits").toEqual([...tops].sort((one, other) => one - other));

      await test.step("what an answer opens stands above the answers and covers neither", async () => {
        await wrong.click();
        const fix = page.getByTestId("review-fix");
        await expectPressable(page.getByTestId("review-edit"));
        const opened = (await fix.boundingBox())!;
        expect(Math.round(opened.y + opened.height)).toBeLessThanOrEqual(Math.round(bar.y) + 1);
        await expectPressable(right);
        await wrong.click();
        await expect(fix).toHaveCount(0);
      });

      await test.step("a claim that is cut can be read whole, until another question comes", async () => {
        const says = page.getByTestId("review-says");
        const whole = page.getByRole("button", { name: t("showWhole") });
        const isCut = () => says.evaluate((element) => element.scrollHeight > element.clientHeight + 1);
        expect(await isCut()).toBe(true);
        await whole.click();
        expect(await isCut()).toBe(false);
        await expect(says).toBeFocused();
        await expect(whole).toHaveCount(0);
        await expectPressable(right);
        await page.getByTestId("review-next").click();
        await expect(whole).toBeVisible();
      });

      await test.step("an answer is written once, and its Undo is over the bar", async () => {
        await right.click();
        await expect.poll(async () => (await recheckCommits(page)).length).toBe(1);
        await expectPressable(page.getByTestId("recheck-undo"));
        await page.getByTestId("recheck-undo").click();
        await expect(page.getByTestId("recheck-undo")).toHaveCount(0);
      });

      await test.step("the kinds of question stand behind the button beside them", async () => {
        await expect(page.getByTestId("review-heaps")).toBeHidden();
        await expect(page.getByTestId("review-heaps-dot")).toBeVisible();
        await page.getByTestId("briefing-settings").click();
        const kinds = page.getByTestId("briefing-settings-dialog").getByTestId("review-heaps");
        await kinds.locator('[data-heap="other"]').click();
        await expect(page.getByTestId("briefing-settings-dialog")).toHaveCount(0);
        await expect(page.getByTestId("review-question")).toHaveAttribute("data-heap", "other");
      });

      await giveRoomBack(page);
      await expect(page.getByTestId("review-heaps")).toBeVisible();
      await expect(page.getByTestId("review-heaps-dot")).toBeHidden();
    });
  }
}
