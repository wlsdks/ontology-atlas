import { expect, test, type Page } from "@playwright/test";

import type { RecentChange, WikiChange } from "../../../src/shared/contract/wiki";
import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime, storefrontSampleFiles } from "../desktop-rail-arrival-harness";
import { fakeOperations } from "../fake-operations";
import { openMapOnApp } from "../map/open-map-on-app";
import { waitForAnimationsDone } from "../settle";

/** The Wiki that work writes, as a person uses it: what changed and why, a part, its reasons, and a search. */

const DAY_MS = 86_400_000;
const change = (letter: string, title: string, lines: number, daysAgo = 0): WikiChange => ({
  commit: letter.repeat(40),
  committedAt: new Date(Date.now() - daysAgo * DAY_MS).toISOString(),
  title,
  lead: `${title}, because orders were lost when the shop was busy.`,
  paragraphs: [`${title}, because orders were lost when the shop was busy.`, "The old way waited for the bank first. A slow bank then kept the cart open, and people left."],
  lines,
  files: [{ path: `src/checkout/${letter}.ts`, lines }],
  moreFiles: 0,
});
const REASONS = ["a", "b", "c", "d", "e"].map((letter, at) => change(letter, `Reason ${letter}`, 200 - at * 30, at));
const REPAIRS = [change("1", "Take the coupon once", 24, 9)];
const REST = Array.from({ length: 24 }, (_, at) => change(String.fromCharCode(103 + (at % 20)) + at, `Smaller change ${at}`, 3, 20 + at)).map((one, at) => ({ ...one, commit: at.toString(16).padStart(40, "f") }));
const LAST = REST.at(-1)!;

async function openWiki(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  const files = storefrontSampleFiles();
  const slug = Object.keys(files).find((path) => path.startsWith("capabilities/"))!.replace(/\.md$/, "");
  const part = { kind: "concept", slug } as const;
  const recent: RecentChange[] = [{ part, change: LAST }];
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, vaultPick: DESKTOP_VAULT_ROOT, folders: { [DESKTOP_VAULT_ROOT]: files } });
  await fakeOperations(page, {
    wiki_recent: () => ({ kind: "read", recent, folders: [], isCut: false }),
    wiki_part: () => ({ kind: "read", lines: 940, filesUnread: 0, reasons: REASONS, repairs: REPAIRS, rest: REST, restCount: REST.length, isCut: false }),
    wiki_find: ({ words }) => ({ kind: "read", found: words === "coupon" ? [{ part, change: REPAIRS[0]! }] : [] }),
  });
  await openMapOnApp(page, "/en/topology/?guides=off");
  await page.getByTestId("app-nav-rail-item-library").click();
  await expect(page.getByTestId("wiki-recent")).toBeVisible();
}

const row = (page: Page, { commit }: WikiChange) => page.locator(`[data-testid="wiki-change"][data-commit="${commit}"]`);

test("a change of the first screen opens its part with that change unfolded in sight, and Back returns", async ({ page }) => {
  await openWiki(page);
  await page.getByTestId("wiki-recent-change").click();
  await expect(row(page, LAST).getByTestId("wiki-change-said")).toBeInViewport();
  await expect(page.getByTestId("wiki-change")).toHaveCount(REASONS.length + REPAIRS.length + 1);
  await page.goBack();
  await expect(page.getByTestId("wiki-recent")).toBeVisible();
});

test("a row says how many lines stand, stays in its place as it opens, and Escape closes it", async ({ page }) => {
  await openWiki(page);
  await page.getByTestId("wiki-row-part").first().click();
  const second = row(page, REASONS[1]!);
  await expect(second.getByTestId("wiki-change-lines")).toHaveText("170 lines");
  const before = await second.getByTestId("wiki-change-lines").boundingBox();
  await second.getByRole("button").click();
  await expect(second.getByTestId("wiki-change-said")).toBeVisible();
  await waitForAnimationsDone(page.getByTestId("wiki-page"));
  expect(await second.getByTestId("wiki-change-lines").boundingBox()).toEqual(before);
  await page.keyboard.press("Escape");
  await expect(second.getByRole("button")).toHaveAttribute("aria-expanded", "false");
});

test("the change that gave a part its day in the list is one press away on its page", async ({ page }) => {
  await openWiki(page);
  const part = page.getByTestId("wiki-row-part").filter({ has: page.getByTestId("wiki-row-day") });
  const day = await part.getByTestId("wiki-row-day").innerText();
  await part.click();
  await expect(row(page, REASONS[0]!)).toBeVisible();
  await expect(row(page, LAST)).toHaveCount(0);
  await expect(page.getByTestId("wiki-newest")).toContainText(day);
  await page.getByTestId("wiki-newest").click();
  await expect(row(page, LAST).getByRole("button")).toBeFocused();
  await expect(row(page, LAST).getByTestId("wiki-change-said")).toBeInViewport();
});

test("a search finds a reason of the whole history, and says so where there is none", async ({ page }) => {
  await openWiki(page);
  await page.getByTestId("wiki-find").fill("coupon");
  await page.getByTestId("wiki-found-row").filter({ hasText: "Take the coupon once" }).click();
  await expect(row(page, REPAIRS[0]!).getByTestId("wiki-change-said")).toBeInViewport();
  await page.getByTestId("wiki-find").fill("nothing like it");
  await expect(page.getByTestId("wiki-found")).toHaveText("Nothing found");
});

test("the rail gives back the part that was open, and Moru stands beside it", async ({ page }) => {
  await openWiki(page, 1040);
  await page.getByTestId("wiki-row-part").last().click();
  await expect(page.getByTestId("wiki-part")).toBeVisible();
  const key = await page.getByTestId("wiki-part").getAttribute("data-part");
  await expect(page.getByTestId("moru").or(page.getByTestId("agent-talk-panel")).first()).toBeVisible();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("wiki-part")).toBeHidden();
  await page.getByTestId("app-nav-rail-item-library").click();
  await expect(page.getByTestId("wiki-part")).toHaveAttribute("data-part", key!);
  await expect(page.getByTestId("wiki-rows").locator("[aria-current]"), "the open part is seen in the list").toBeInViewport({ ratio: 1 });
});
