import { expect, test, type Page } from "@playwright/test";

import { measureOverflow, isOverflowing } from "../page-fit";
import { FIXTURE_OVERVIEW, setOverview, type OrganizationBridgeWindow, type OrganizationOverviewJson } from "./organization-bridge";
import { openOrganization, openWithAgent } from "./organization-screen-harness";

/**
 * The list view of a folder that has been read: its work in bands, the one disagreement that stands
 * open as its answers side by side, and the records behind each chip.
 */
const REFUNDS = "organization/work/refund-approval";
const PAYOUT = "organization/work/payout";
const LEDGER = "organization/commitments/ledger-access";
const bandHolds = (...slugs: string[]) => slugs.map((slug) => ({ slug, alsoIn: [] }));

/** The fixture folder with a second work that has nothing to settle. */
function twoWorks(): OrganizationOverviewJson {
  const overview = structuredClone(FIXTURE_OVERVIEW);
  overview.documents.push({ slug: PAYOUT, type: "work", title: "Payout", summary: "", relations: [], openQuestions: [{ text: "Who checks the payout?", ask: null }, { text: "Which bank?", ask: null }], hasReading: false });
  (overview.workBands as unknown[]).push({ work: PAYOUT, holds: bandHolds(PAYOUT), jobs: [] });
  return overview;
}

const bands = (page: Page) => page.getByTestId("organization-band").evaluateAll((all) => all.map((band) => band.getAttribute("data-slug")));
const band = (page: Page, slug: string) => page.locator(`[data-testid="organization-band"][data-slug="${slug}"]`);
/** What the crate would answer next: its own order, with the band that has nothing left to settle last. */
const turnTheCrateOrder = (page: Page) => page.evaluate(() => {
  ((window as unknown as OrganizationBridgeWindow).__organization.overview.workBands as unknown[]).reverse();
});
/** The bands' own scroller, which is not the page. */
const scroller = (page: Page) => page.getByTestId("organization-band").first().locator("xpath=../..");

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("a ruling and its undo move no band, keep the focus, and leave the order to the next arrival", async ({ page }) => {
  await openOrganization(page, twoWorks());
  const order = await bands(page);
  expect(order.slice(0, 2)).toEqual([REFUNDS, PAYOUT]);
  const compare = band(page, REFUNDS).getByTestId("organization-compare");
  await expect(compare).toContainText("How long it takes: 2 answers");
  await expect(page.getByTestId("organization-compare")).toHaveCount(1);

  await turnTheCrateOrder(page);
  await compare.getByRole("button", { name: "9 days, This is right" }).click();
  // The comparison is the answer that stands now, in its place, and has the focus.
  await expect(compare).toHaveCount(0);
  const settled = band(page, REFUNDS).getByTestId("organization-band-row").first();
  await expect(settled).toContainText("9 days");
  await expect(settled.getByRole("button", { name: "9 days" })).toBeFocused();
  expect(await bands(page)).toEqual(order);
  await expect(page.getByTestId("organization-differ")).toContainText("3");

  await page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click();
  await expect(compare.locator("[data-compare-title]")).toBeFocused();
  expect(await bands(page)).toEqual(order);

  await page.getByTestId("app-nav-rail-item-flow").click();
  await expect(page.getByTestId("organization")).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-organization").click();
  await expect.poll(() => bands(page)).toEqual([PAYOUT, REFUNDS, ...order.slice(2)]);
});

test("the answer a person chose stands in one row that says what the document still has, after a return too", async ({ page }) => {
  await openOrganization(page, twoWorks());
  const rows = band(page, REFUNDS).getByTestId("organization-band-row").filter({ hasText: "How long it takes" });
  const chosen = /^How long it takes\s*9 days\s*the document still says 2 days/;
  await band(page, REFUNDS).getByRole("button", { name: "9 days, This is right" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveText(chosen);

  await page.getByTestId("app-nav-rail-item-flow").click();
  await expect(page.getByTestId("organization")).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-organization").click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveText(chosen);
});

test("an answer ruled out is put back from its record, long after the message with Undo left", async ({ page }) => {
  await openOrganization(page, twoWorks());
  await band(page, REFUNDS).getByRole("button", { name: "9 days, This is right" }).click();
  const toasts = page.locator("[data-sonner-toast]");
  await toasts.getByRole("button", { name: "Undo" }).waitFor();
  await page.getByTestId("app-nav-rail-item-flow").click();
  await expect(toasts).toHaveCount(0, { timeout: 20_000 });
  await page.getByTestId("app-nav-rail-item-organization").click();

  await band(page, REFUNDS).getByRole("button", { name: "9 days" }).first().click();
  const detail = page.getByTestId("organization-detail");
  await detail.getByTestId("organization-put-back").click();
  await expect(detail.getByTestId("organization-put-back")).toHaveCount(0);
  await expect(detail.locator("[data-compare-title]")).toBeFocused();
  await expect(detail.getByTestId("organization-compare").getByTestId("organization-settle")).toHaveCount(2);
  const { restored } = await page.evaluate(() => (window as unknown as OrganizationBridgeWindow).__organization);
  expect(restored).toHaveLength(1);
});

test("a record says its days as the comparison does, and leaves a file's name as it is", async ({ page }) => {
  await openOrganization(page, twoWorks());
  await page.getByTestId("organization-differ").click();
  const due = page.getByRole("option").filter({ hasText: "Nov 15" });
  await expect(due).toContainText("Nov 18");
  await due.click();
  const detail = page.getByTestId("organization-detail");
  await expect(detail.locator('[data-relation="state"]').getByTestId("organization-claim-when").first()).toHaveText(/^[A-Z][a-z]{2} \d{1,2}(, \d{4})? · /);
  await expect(detail.locator('[data-relation="state"]').getByTestId("organization-claim-source").first()).toHaveText(/^\d{4}-\d{2}-\d{2}-.+\.md$/);
});

test("a reading takes the order again, and leaves open the comparison the person had in front of them", async ({ page }) => {
  const before = { ...twoWorks(), sourcesUnread: ["sources/2026-11-25-standup.md"] };
  const harness = await openWithAgent(page, before);
  const compare = band(page, REFUNDS).getByTestId("organization-compare");
  await page.getByTestId("organization-read-sources").click();
  await expect(page.getByTestId("organization-stop")).toBeVisible();
  // Nothing is ruled on while the agent may still write, and the reason stands where the effect did.
  await expect(compare.getByTestId("organization-settle").first()).toHaveAttribute("aria-disabled", "true");
  await expect(compare).toContainText("still working");

  const read = twoWorks();
  const arrived = "organization/work/closing";
  read.documents.push({ slug: arrived, type: "work", title: "Closing", summary: "", relations: [], openQuestions: [], hasReading: false });
  read.workBands = [{ work: arrived, holds: bandHolds(arrived), jobs: [] }, ...(read.workBands as unknown[])];
  await setOverview(page, read);
  expect((await bands(page)).slice(0, 2)).toEqual([REFUNDS, PAYOUT]);
  await harness.answer(page, "Done.");
  await expect.poll(async () => (await bands(page)).slice(0, 3)).toEqual([arrived, REFUNDS, PAYOUT]);
  await expect(compare).toBeVisible();
  await expect(page.getByTestId("organization-after-turn")).toBeVisible();
});

test("a value opens its record, and By work comes back to the same place with the same parts open", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await openOrganization(page, twoWorks());
  const ledger = band(page, LEDGER);
  await ledger.getByTestId("organization-compare-open").click();
  const opened = ledger.getByTestId("organization-compare");
  await expect(opened.locator("[data-compare-title]")).toBeFocused();
  await band(page, PAYOUT).getByTestId("organization-band-questions").click();
  await expect(band(page, PAYOUT)).toContainText("Which bank?");
  await scroller(page).evaluate((node) => { node.scrollTop = 220; });
  const top = () => scroller(page).evaluate((node) => Math.round(node.scrollTop));
  await expect.poll(top).toBe(220);

  await band(page, REFUNDS).getByRole("button", { name: "700" }).click();
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-selection", "everything");
  await expect(page.getByTestId("organization-detail-title")).toHaveText("Refund threshold");
  await expect(page.getByRole("option", { selected: true })).toContainText("Refund threshold");
  await page.getByTestId("organization-work").click();
  await expect.poll(top).toBe(220);
  await expect(opened).toBeVisible();

  // Leaving the page keeps the chip as well.
  await page.getByTestId("app-nav-rail-item-flow").click();
  await expect(page.getByTestId("organization")).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-organization").click();
  await expect(opened).toBeVisible();
  await expect(band(page, PAYOUT)).toContainText("Which bank?");
  await expect.poll(top).toBe(220);
  await page.getByTestId("organization-figure-paper").click();
  await page.getByTestId("app-nav-rail-item-flow").click();
  await page.getByTestId("app-nav-rail-item-organization").click();
  await expect(page.getByTestId("organization")).toHaveAttribute("data-organization-selection", "paper");
});

test("an outcome recorded from a band keeps its row, where the focus returns", async ({ page }) => {
  await openOrganization(page, twoWorks());
  const press = band(page, LEDGER).getByTestId("organization-record-outcome");
  await press.click();
  await page.keyboard.press("Escape");
  await expect(press).toBeFocused();
  await press.click();
  await page.getByTestId("close-promise-done").click();
  await page.getByTestId("close-promise-basis-seen").click();
  await page.getByTestId("close-promise-sentence").fill("The ledger opened for me this morning.");
  await page.getByTestId("close-promise-save").click();
  await expect(press).toHaveCount(0);
  await expect(band(page, LEDGER).locator('[data-testid="organization-band-row"][data-kind="known"] button').first()).toBeFocused();
});

test("a folder without a work opens as before, and its list offers no chip for one", async ({ page }) => {
  const overview = twoWorks();
  const works = new Set([REFUNDS, PAYOUT]);
  const accountsDiffer = overview.accountsDiffer.filter(({ slug }) => !works.has(slug));
  await openOrganization(page, { ...overview, documents: overview.documents.filter(({ slug }) => !works.has(slug)), accountsDiffer, workBands: [] });
  const screen = page.getByTestId("organization");
  await expect(screen).toHaveAttribute("data-organization-view", "chart");
  await page.getByTestId("organization-view-list").click();
  await expect(page.getByTestId("organization-chips")).toBeVisible();
  await expect(page.getByTestId("organization-work")).toHaveCount(0);
  await expect(page.getByTestId("organization-row").first()).toBeVisible();
  await expect(page.getByTestId("organization-detail").getByTestId("organization-compare")).toBeVisible();
});

for (const [locale, title, copy] of [["en", "How long it takes: 2 answers", "Copy what to ask"], ["ko", "걸리는 시간, 답이 두 가지예요", "물어볼 것 복사"]] as const) {
  test(`beside the conversation the name stands over its band and nothing is cut, in ${locale}`, async ({ page }) => {
    await openOrganization(page, twoWorks());
    await page.goto(`/${locale}/organization/?guides=off`);
    const name = band(page, REFUNDS).getByRole("heading", { name: "Refund approval" });
    const compare = page.getByTestId("organization-compare");
    await expect(compare).toContainText(title);
    // Wide: the name is beside its rows, and stays while they pass.
    const strip = (await page.getByTestId("organization-chips").boundingBox())!;
    expect((await name.boundingBox())!.x).toBeLessThan((await compare.boundingBox())!.x - 200);
    await scroller(page).evaluate((node) => { node.scrollTop = 200; });
    await expect(name).toBeInViewport({ ratio: 1 });
    await scroller(page).evaluate((node) => { node.scrollTop = 0; });

    // The smallest window still holds the name beside its rows.
    await page.setViewportSize({ width: 1040, height: 720 });
    expect((await name.boundingBox())!.x).toBeLessThan((await compare.boundingBox())!.x - 200);
    expect(isOverflowing(await measureOverflow(page))).toBe(false);

    // As narrow as the body beside a conversation.
    await page.setViewportSize({ width: 940, height: 720 });
    await expect.poll(async () => (await name.boundingBox())!.y + (await name.boundingBox())!.height <= (await compare.boundingBox())!.y).toBe(true);
    expect((await compare.boundingBox())!.x).toBeLessThan(strip.x + 30);
    await expect(page.getByTestId("organization-copy-ask")).toHaveAccessibleName(copy);
    await expect(page.getByTestId("organization-copy-ask")).toHaveAttribute("title", copy);
    expect(isOverflowing(await measureOverflow(page))).toBe(false);
    const cut = await scroller(page).evaluate((node) => [...node.querySelectorAll<HTMLElement>("span, p, button")].filter((element) => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX !== "visible" && !element.title).map((element) => element.textContent));
    expect(cut).toEqual([]);
  });
}
