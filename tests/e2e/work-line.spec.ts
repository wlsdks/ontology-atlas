import { expect, test, type Page } from "@playwright/test";

import { changesOf } from "./work-file-fixture";
import { COUPON, couponFiles, couponStory, type CouponStands } from "./work-line-fixture";
import { openTalk } from "./work-talk-fixture";
import { failOnConsoleNoise } from "./work-status-bridge";

/** The work of a turn in one line, measured with the letters it is drawn in. What the line draws is proven in `model/talk/`. */

failOnConsoleNoise();

const TASK = "coupon-total";
const line = (page: Page) => page.getByTestId("talk-line");

async function openCoupon(page: Page, stands: CouponStands, width: number, height = 945) {
  const { talk, asks, ends, changedAt } = couponStory(stands, { task: TASK });
  await openTalk(page, { talk, asks, width, height, locale: "ko", sample: { name: COUPON.name, branch: "coupon-total" }, task: { title: COUPON.name }, more: { ends, changes: changesOf(TASK, couponFiles(changedAt), "src/cart") } });
}

for (const width of [1280, 1512, 1728]) {
  test(`draws the work of a turn with every label apart, within the column, at ${width}`, async ({ page }) => {
    await openCoupon(page, "answered", width);
    await expect(line(page)).toHaveAttribute("data-form", "line");
    const labels = line(page).locator("[data-label]");
    await expect(labels).toHaveText(["테스트 24개 통과", "테스트 실패", "명령 허용함", "파일 4개 바꿈"]);
    const boxes = (await Promise.all((await labels.all()).map(async (label) => (await label.boundingBox())!))).sort((one, other) => one.x - other.x);
    boxes.slice(1).forEach((box, at) => expect(box.x - boxes[at]!.x - boxes[at]!.width, "room between two labels").toBeGreaterThanOrEqual(11.9));
    const [words, figure] = [(await page.getByTestId("talk-words").boundingBox())!, (await line(page).boundingBox())!];
    expect(boxes[0]!.x).toBeGreaterThanOrEqual(words.x);
    expect(boxes.at(-1)!.x + boxes.at(-1)!.width).toBeLessThanOrEqual(figure.x + figure.width - 16 - 14);
  });
}

test("says once what the work leaves open, under its answer, and opens the line to the work with the keyboard", async ({ page }) => {
  await openCoupon(page, "answered", 1512);
  await expect(page.getByTestId("talk-left-open-section")).toHaveCount(3);
  await expect(page.getByTestId("work-came"), "the panel beside it does not say it again").toHaveCount(0);
  await expect(page.getByTestId("talk-lead")).toHaveText(COUPON.lead);
  await line(page).focus();
  await page.keyboard.press("Enter");
  await expect(line(page)).toBeFocused();
  await expect(page.getByTestId("talk-steps")).toHaveCount(5);
  await expect(page.getByTestId("talk-steps").filter({ hasText: COUPON.seeds })).toContainText("허용함");
  await page.keyboard.press("Space");
  await expect(page.getByTestId("talk-steps")).toHaveCount(0);
});

test("ends the line at the question that waits, and shows a check that fails in its colour only while it stands", async ({ page }) => {
  await openCoupon(page, "asks", 1280);
  await expect(line(page).locator("[data-label=waits]")).toHaveText("답을 기다림");
  await expect(line(page).locator("[data-mark=waits]")).toBeVisible();
  await expect(line(page).locator("[data-sign=failed]")).not.toHaveAttribute("data-holds");
});
