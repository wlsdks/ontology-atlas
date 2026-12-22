import { expect, test, type Page } from "@playwright/test";

import { openUnknowns, type Row } from "./unknowns-screen-harness";

/** 1,500 concepts with two questions each, and an unread line in every tenth: 3,150 rows. */
const CONCEPT_COUNT = 1500;
const conceptSlug = (n: number) => `capabilities/c-${String(n).padStart(4, "0")}`;
const MANY_CONCEPTS: Row[] = Array.from({ length: CONCEPT_COUNT }, (_, n) => [
  { slug: conceptSlug(n), line: 10, statement: `Question ${n}a?`, state: "question", paths: [] },
  { slug: conceptSlug(n), line: 11, statement: `Question ${n}b?`, state: "question", paths: [] },
  ...(n % 10 === 0 ? [{ slug: conceptSlug(n), line: 12, statement: `Unread ${n}.`, state: "unread", paths: [] }] : []),
]).flat();
const QUESTION_KEYS = MANY_CONCEPTS.filter((row) => row.state === "question").map((row) => `${row.slug}:${row.line}`);

/** The selected option is `key`, is the one the list names as active, and is on screen. */
async function expectSelectedShown(page: Page, key: string) {
  const selected = page.locator('[role="option"][aria-selected="true"]');
  await expect(selected).toHaveAttribute("data-unknown-key", key);
  await expect(selected).toBeInViewport();
  await expect(page.getByTestId("unknowns-list")).toHaveAttribute("aria-activedescendant", (await selected.getAttribute("id"))!);
}

test("renders only the concepts in view, and keeps the selected row rendered and shown", async ({ page }) => {
  await openUnknowns(page, MANY_CONCEPTS);
  const list = page.getByTestId("unknowns-list");
  const options = list.getByRole("option");
  // One list holds every line: the For you section first, then Not checked yet.
  await expect(options.first()).toHaveAttribute("aria-setsize", String(MANY_CONCEPTS.length));
  await expect.poll(() => options.count()).toBeLessThan(200);

  // From the last rendered row, Down walks past the window's edge with the active row drawn and shown.
  const edgeKey = (await options.last().getAttribute("data-unknown-key"))!;
  await options.last().click();
  await expectSelectedShown(page, edgeKey);
  await expect(page.locator(`[data-unknown-key="${edgeKey}"]`)).toHaveAttribute("aria-posinset", String(QUESTION_KEYS.indexOf(edgeKey) + 1));
  for (let step = 1; step <= 30; step += 1) {
    await page.keyboard.press("ArrowDown");
    await expectSelectedShown(page, QUESTION_KEYS[QUESTION_KEYS.indexOf(edgeKey) + step]!);
  }

  // A domain of Not checked yet brings its first line, far below, into view; For you returns to the line left there.
  await page.getByTestId("unknowns-figure-unread").click();
  await page.getByTestId("unknowns-unread-domain").first().click();
  await expectSelectedShown(page, `${conceptSlug(0)}:12`);
  await page.getByTestId("unknowns-figure-forYou").click();
  await expectSelectedShown(page, QUESTION_KEYS[QUESTION_KEYS.indexOf(edgeKey) + 30]!);

  // The list's end shows the last concept; Down stops on the last row.
  await list.evaluate((element) => {
    let scroller = element.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    scroller!.scrollTop = scroller!.scrollHeight;
  });
  const lastKey = `${conceptSlug(1490)}:12`;
  await expect(page.locator(`[data-unknown-key="${lastKey}"]`)).toBeInViewport();
  await page.locator(`[data-unknown-key="${lastKey}"]`).click();
  await page.keyboard.press("ArrowDown");
  await expectSelectedShown(page, lastKey);
  await expect(options.count()).resolves.toBeLessThan(200);
});

test("an address naming one line selects it on arrival, shown, and leaves the address", async ({ page }) => {
  await openUnknowns(page, MANY_CONCEPTS);
  const far = QUESTION_KEYS[2400]!;
  await page.goto(`/en/changes/?view=unverified&guides=off&line=${encodeURIComponent(far)}`);
  await expectSelectedShown(page, far);
  await expect(page).not.toHaveURL(/[?&]line=/);
});
