import { expect, test, type Page } from "@playwright/test";

import type { RecentChange, WikiChange } from "../../../src/shared/contract/wiki";
import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime, storefrontSampleFiles } from "../desktop-rail-arrival-harness";
import { fakeOperations } from "../fake-operations";
import { openMapOnApp } from "../map/open-map-on-app";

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

async function openWiki(page: Page, width = 1440, isAnswered?: Promise<void>) {
  await page.setViewportSize({ width, height: 900 });
  const files = storefrontSampleFiles();
  const slug = Object.keys(files).find((path) => path.startsWith("capabilities/"))!.replace(/\.md$/, "");
  const part = { kind: "concept", slug } as const;
  const recent: RecentChange[] = [{ part, change: LAST }];
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, vaultPick: DESKTOP_VAULT_ROOT, folders: { [DESKTOP_VAULT_ROOT]: files } });
  await fakeOperations(page, {
    wiki_recent: async () => {
      await isAnswered;
      return { kind: "read", recent, folders: [], isCut: false };
    },
    wiki_part: () => ({ kind: "read", lines: 940, filesUnread: 0, reasons: REASONS, repairs: REPAIRS, rest: REST, restCount: REST.length, isCut: false }),
    wiki_find: ({ words }) => ({ kind: "read", found: words === "coupon" ? [{ part, change: REPAIRS[0]! }] : [], mayMissMoved: false }),
  });
  await openMapOnApp(page, "/en/topology/?guides=off");
  await page.getByTestId("app-nav-rail-item-library").click();
  await expect(page.getByTestId("wiki-recent")).toBeVisible();
}

const reason = (page: Page, { commit }: WikiChange) => page.locator(`[data-testid="wiki-change"][data-commit="${commit}"]`);
const title = (page: Page, { commit }: WikiChange) => page.locator(`[data-testid="wiki-title"][data-id="${commit}"]`);
/** Unfolds the first group where the list stands folded, and opens its first part. */
async function openFirstPart(page: Page) {
  const group = page.getByTestId("wiki-row-group").first();
  if ((await group.getAttribute("aria-expanded")) === "false") await group.click();
  await page.getByTestId("wiki-row-part").first().click();
  await expect(page.getByTestId("wiki-part")).toBeVisible();
}

test("a change of the first screen opens its part with that change in sight, and Back returns", async ({ page }) => {
  await openWiki(page);
  await page.getByTestId("wiki-recent-change").click();
  await expect(reason(page, LAST).getByTestId("wiki-change-said")).toBeInViewport();
  await expect(title(page, LAST)).toHaveAttribute("aria-current", "true");
  await page.goBack();
  await expect(page.getByTestId("wiki-recent")).toBeVisible();
});

test("the title and both columns stand while the first answer is on its way, and what comes moves neither", async ({ page }) => {
  let answer = () => undefined as void;
  const isAnswered = new Promise<void>((resolve) => { answer = resolve; });
  await openWiki(page, 1440, isAnswered);
  await expect(page.getByTestId("wiki-reading")).toBeVisible();
  const standing = () => Promise.all(["wiki-titles", "wiki-page"].map((area) => page.getByTestId(area).boundingBox()));
  const before = await standing();
  expect(before).not.toContain(null);
  answer();
  await expect(page.getByTestId("wiki-recent-change")).toBeVisible();
  await expect(page.getByTestId("wiki-reading")).toHaveCount(0);
  expect(await standing()).toEqual(before);
});

test("a press on a title brings its reason to the top, and scrolling by hand moves the mark", async ({ page }) => {
  await openWiki(page);
  await openFirstPart(page);
  await title(page, REASONS[2]!).click();
  await expect(title(page, REASONS[2]!)).toHaveAttribute("aria-current", "true");
  const area = (await page.getByTestId("wiki-page").boundingBox())!;
  const top = (await reason(page, REASONS[2]!).boundingBox())!.y - area.y;
  expect(top).toBeGreaterThanOrEqual(0);
  expect(top).toBeLessThan(40);
  await page.getByTestId("wiki-page").hover();
  await page.mouse.wheel(0, -5000);
  await expect(title(page, REASONS[0]!)).toHaveAttribute("aria-current", "true");
  await expect(title(page, REASONS[2]!)).not.toHaveAttribute("aria-current", "true");
});

test("the keys walk the titles, go into a reason and come back", async ({ page }) => {
  await openWiki(page);
  await openFirstPart(page);
  await title(page, REASONS[0]!).focus();
  await page.keyboard.press("ArrowDown");
  await expect(title(page, REASONS[1]!)).toBeFocused();
  await expect(title(page, REASONS[1]!)).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Enter");
  await expect(reason(page, REASONS[1]!).getByRole("heading")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(title(page, REASONS[1]!)).toBeFocused();
});

test("the list folds like folders, and a folded group stands in for the part that is open", async ({ page }) => {
  await openWiki(page);
  await openFirstPart(page);
  const group = page.getByTestId("wiki-row-group").first();
  await expect(group).not.toHaveAttribute("aria-current", "true");
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(group).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("wiki-part")).toBeVisible();
});

test("a search finds a reason of the whole history, and says so where there is none", async ({ page }) => {
  await openWiki(page);
  await page.getByTestId("wiki-find").fill("coupon");
  await page.getByTestId("wiki-found-row").filter({ hasText: "Take the coupon once" }).click();
  await expect(reason(page, REPAIRS[0]!).getByTestId("wiki-change-said")).toBeInViewport();
  await page.getByTestId("wiki-find").fill("nothing like it");
  await expect(page.getByTestId("wiki-found")).toHaveText("Nothing found");
});

test("the rail gives back the part that was open, and Moru stands beside it", async ({ page }) => {
  await openWiki(page, 1040);
  await page.getByTestId("page-list-button").click();
  await openFirstPart(page);
  const key = await page.getByTestId("wiki-part").getAttribute("data-part");
  await expect(page.getByTestId("moru").or(page.getByTestId("agent-talk-panel")).first()).toBeVisible();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("wiki-part")).toBeHidden();
  await page.getByTestId("app-nav-rail-item-library").click();
  await expect(page.getByTestId("wiki-part")).toHaveAttribute("data-part", key!);
  await page.getByTestId("page-list-button").click();
  await expect(page.getByTestId("wiki-rows").locator("[aria-current]"), "the open part is seen in the list").toBeInViewport({ ratio: 1 });
});
