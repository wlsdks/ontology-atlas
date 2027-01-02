import { expect, test, type Page } from "@playwright/test";

import { changesOf } from "./work-file-fixture";
import { COUPON, couponStory, type CouponStands } from "./work-line-fixture";
import { openTalk, teller } from "./work-talk-fixture";
import { failOnConsoleNoise } from "./work-status-bridge";

/** The work of a turn in one line, measured with the letters it is drawn in. What the line draws is proven in `model/talk/`. */

failOnConsoleNoise();

const TASK = "coupon-total";
const line = (page: Page) => page.getByTestId("talk-line");

async function openCoupon(page: Page, stands: CouponStands, width: number, height = 945) {
  const { talk, asks, ends, files } = couponStory(stands, { task: TASK });
  await openTalk(page, { talk, asks, width, height, locale: "ko", sample: { name: COUPON.name, branch: "coupon-total" }, task: { title: COUPON.name }, more: { ends, changes: changesOf(TASK, files, "src/cart") } });
}

for (const width of [1280, 1512, 1728]) {
  test(`draws the work of a turn with every label apart, within the column, at ${width}`, async ({ page }) => {
    await openCoupon(page, "answered", width);
    await expect(line(page)).toHaveAttribute("data-form", "line");
    const labels = line(page).locator("[data-label]");
    await expect(labels).toHaveText(["테스트 24개 통과", "파일 5개 바꿈", "테스트 실패", "명령 허용함"]);
    const boxes = (await Promise.all((await labels.all()).map(async (label) => (await label.boundingBox())!))).sort((one, other) => one.x - other.x);
    boxes.slice(1).forEach((box, at) => expect(box.x - boxes[at]!.x - boxes[at]!.width, "room between two labels").toBeGreaterThanOrEqual(11.9));
    const [words, figure] = [(await page.getByTestId("talk-words").boundingBox())!, (await line(page).boundingBox())!];
    expect(boxes[0]!.x).toBeGreaterThanOrEqual(words.x);
    expect(boxes.at(-1)!.x + boxes.at(-1)!.width).toBeLessThanOrEqual(figure.x + figure.width - 16 - 14);
  });
}

test("says once what the work leaves open, under its answer, and opens the line to the work with the keyboard", async ({ page }) => {
  await openCoupon(page, "answered", 1512);
  const sections = page.getByTestId("talk-left-open-section");
  await expect(sections).toHaveCount(4);
  await expect(sections.last().locator("dd"), "what was done stands folded").toHaveCount(0);
  await page.getByTestId("talk-did").click();
  await expect(sections.last().locator("dd")).toBeVisible();
  await expect(page.getByTestId("work-came"), "the panel beside it does not say it again").toHaveCount(0);
  await expect(page.getByTestId("talk-lead")).toHaveText(COUPON.lead);
  await line(page).focus();
  await page.keyboard.press("Enter");
  await expect(line(page)).toBeFocused();
  await expect(page.getByTestId("talk-steps")).toHaveCount(5);
  const row = (said: string) => page.getByTestId("talk-steps").filter({ hasText: said });
  await expect(row(COUPON.seeds)).toContainText("허용함");
  await expect(row("장바구니 테스트를 돌려 볼게요.")).toContainText("테스트 실패");
  await expect(row("장바구니 테스트를 돌려 볼게요.").locator("[data-sign]")).toHaveAttribute("data-sign", "failed");
  await page.keyboard.press("Space");
  await expect(page.getByTestId("talk-steps")).toHaveCount(0);
});

test("ends the line at the question that waits, and shows a check that fails in its colour only while it stands", async ({ page }) => {
  await openCoupon(page, "asks", 1280);
  await expect(line(page).locator("[data-label=waits]")).toHaveText("답을 기다림");
  await expect(line(page).locator("[data-mark=waits]")).toBeVisible();
  await expect(line(page).locator("[data-sign=failed]")).not.toHaveAttribute("data-holds");
});

test("takes the colour from a check of an earlier turn once a file changed after it", async ({ page }) => {
  await openCoupon(page, "answered", 1512);
  const passed = line(page).first().locator("[data-sign=passed]");
  await expect(passed).toHaveAttribute("data-holds");
  await openCoupon(page, "works", 1512);
  await expect(line(page)).toHaveCount(2);
  await expect(passed).toBeVisible();
  await expect(passed).not.toHaveAttribute("data-holds");
});

test("opens at what was asked where the answer is taller than the view, and says the count of files once", async ({ page }) => {
  await openCoupon(page, "answered", 1280, 560);
  const [request, view] = [page.getByTestId("talk-person"), (await page.getByTestId("talk-scroller").boundingBox())!];
  await expect.poll(async () => Math.round((await request.boundingBox())!.y - view.y)).toBe(12);
  await expect(line(page).getByTestId("talk-took")).toHaveText("5분 걸림");
  await expect(page.getByTestId("talk-answer-foot")).not.toContainText("걸림");
  await expect(page.getByTestId("work-left")).toContainText("바뀐 파일 5개");
  await expect(page.locator("[data-mark=came]"), "nor does the bar over the page").toHaveCount(0);
  await expect(page.getByTestId("work-row").filter({ hasText: COUPON.name }), "the list keeps it").toContainText("빼놓은 일 1");
});

for (const [title, isHeldBy] of [["goes to what was asked as a tall answer ends", null], ["stays at the end of it with a person who scrolled", "scroll"], ["stays at the end of it with a person who saw its words come", "words"]] as const) {
  test(title, async ({ page }) => {
    const { talk, ends } = couponStory("answered", { task: TASK });
    const [answer, turn] = [talk.lines.at(-1)!, talk.turns[0]!];
    const running = { ...talk, stands: "works" as const, lines: talk.lines.slice(0, -1), turns: [{ ...turn, endedAt: null, ended: null }] };
    await openTalk(page, { talk: running, width: 1280, height: 560, locale: "ko", sample: { name: COUPON.name, branch: "coupon-total" }, task: { title: COUPON.name }, more: { ends } });
    const scroller = page.getByTestId("talk-scroller");
    const fromEnd = () => scroller.evaluate((box) => Math.round(box.scrollHeight - box.clientHeight - box.scrollTop));
    if (isHeldBy === "scroll") {
      await scroller.hover();
      await page.mouse.wheel(0, 40);
    }
    const tell = teller(page, running);
    if (isHeldBy === "words") {
      await tell({ kind: "added", before: null, line: { ...answer, body: { kind: "words", text: COUPON.lead, shown: null, told: null, heard: { kind: "growing" } } } });
      await expect(page.getByTestId("talk-words")).toHaveText(COUPON.lead);
      await tell({ kind: "became", line: answer });
    } else await tell({ kind: "added", before: null, line: answer });
    await tell({ kind: "turned", turn }, { kind: "stands", stands: "answered" });
    await expect(page.getByTestId("talk-answer-foot")).toBeAttached();
    if (isHeldBy) return expect.poll(fromEnd).toBeLessThanOrEqual(1);
    const view = (await scroller.boundingBox())!;
    return expect.poll(async () => Math.round((await page.getByTestId("talk-person").boundingBox())!.y - view.y)).toBe(12);
  });
}
