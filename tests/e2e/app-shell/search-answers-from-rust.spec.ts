import { expect, test, type Page, type TestInfo } from "@playwright/test";
import en from "../../../messages/en.json" with { type: "json" };
import ko from "../../../messages/ko.json" with { type: "json" };
import { LOCALE_OWN_NAME } from "../../../src/i18n/locales";
import {
  holdDesktopReads,
  installDesktopRailRuntime,
  mountDesktopVault,
  NAME_SEARCHES,
  refuseDesktopSearches,
  releaseDesktopReads,
} from "../desktop-rail-arrival-harness";

/**
 * Every name search draws only the last answer Rust gave (`use-held-answer.ts`): while the next
 * is out the rows stay, the wait is named at 400 ms, Enter is remembered, a failure is held with
 * "Search again". The faked app runtime answers from the app's own Rust code.
 */

type Locale = "en" | "ko";
const COPY = { en, ko } as const;

/** How many times the page asked `command` so far. */
async function nameSearchCalls(page: Page, command: string): Promise<number> {
  return page.evaluate(
    (name) => (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls.filter((call) => call.command === name).length,
    command,
  );
}

/** Keeps a capture of the state on screen as the first observed evidence of it. */
async function keepCapture(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

/** Opens the folder on the map, with the map's own `⌘K` palette ready. */
async function openMap(page: Page, locale: Locale): Promise<void> {
  await installDesktopRailRuntime(page);
  await page.clock.install();
  await mountDesktopVault(page, locale);
  await expect(page.getByTestId("topology-index-search")).toBeVisible({ timeout: 30_000 });
}

async function openPalette(page: Page) {
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("combobox") });
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.getByTestId("topology-concept-search").click();
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  const field = dialog.getByRole("combobox");
  await expect(page.getByTestId("global-search-list")).toHaveAttribute("aria-busy", "false");
  return { dialog, field, list: page.getByTestId("global-search-list") };
}

/**
 * Records every DOM commit inside `selector` from now until `stopWatching`: the rows listed, the
 * marks drawn and whether a no-match sentence showed, so a blink between two answers is caught.
 */
async function watchCommits(page: Page, selector: string, noMatchText: string): Promise<void> {
  await page.evaluate(
    ({ selector, noMatchText }) => {
      const target = document.querySelector(selector)!;
      const seen: { rows: number; marks: string[]; noMatch: boolean; answered: string | null }[] = [];
      const record = () =>
        seen.push({
          rows: target.querySelectorAll('[role="option"]').length,
          marks: [...target.querySelectorAll("mark")].map((mark) => mark.textContent ?? ""),
          noMatch: (target.textContent ?? "").includes(noMatchText),
          answered: target.getAttribute("data-answered-query"),
        });
      const observer = new MutationObserver(record);
      observer.observe(target, { subtree: true, childList: true, characterData: true, attributes: true });
      (window as unknown as { __stopWatching: () => typeof seen }).__stopWatching = () => {
        observer.disconnect();
        return seen;
      };
    },
    { selector, noMatchText },
  );
}

async function stopWatching(page: Page) {
  return page.evaluate(() => (window as unknown as { __stopWatching: () => { rows: number; marks: string[]; noMatch: boolean; answered: string | null }[] }).__stopWatching());
}

/** The longest part of a message written as is, which a screen showing it must contain. */
function literalPartOf(message: string): string {
  return message
    .split(/\{[^}]*\}/)
    .map((part) => part.trim())
    .sort((a, b) => b.length - a.length)[0]!;
}

/** The query `answered` is the folded text marks may show: each mark is part of it. */
function marksOutside(commit: { marks: string[]; answered: string | null }): string[] {
  const answered = (commit.answered ?? "").toLowerCase();
  return commit.marks.filter((mark) => !answered.includes(mark.toLowerCase()));
}

for (const locale of ["en", "ko"] as const) {
  test.describe(`name search answers from Rust (${locale})`, () => {
    const copy = COPY[locale].searchWidgets.globalSearch;

    test("the palette holds the last answer, names the wait at 400 ms and swaps once", async ({ page }, testInfo) => {
      await openMap(page, locale);
      const { field, list } = await openPalette(page);
      await field.fill("정산");
      await expect(list).toHaveAttribute("data-answered-query", "정산");
      const rowsBefore = await list.locator('[role="option"]').count();
      expect(rowsBefore).toBeGreaterThan(0);

      await holdDesktopReads(page, NAME_SEARCHES);
      await watchCommits(page, '[data-testid="global-search-list"]', literalPartOf(copy.emptyNoMatch));
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
      await field.press("End");
      await field.pressSequentially(" 원");
      await expect(list).toHaveAttribute("aria-busy", "true");
      await page.clock.runFor(399);
      await expect(page.getByTestId("global-search-pending")).toHaveCount(0);
      await keepCapture(page, testInfo, `palette-behind-${locale}`);
      await page.clock.runFor(1);
      await expect(page.getByTestId("global-search-pending")).toHaveText(copy.searching);
      await keepCapture(page, testInfo, `palette-waiting-${locale}`);

      await releaseDesktopReads(page);
      await expect(list).toHaveAttribute("data-answered-query", "정산 원");
      await expect(page.getByTestId("global-search-pending")).toHaveCount(0);
      await keepCapture(page, testInfo, `palette-answered-${locale}`);
      await page.clock.resume();
      const commits = await stopWatching(page);
      expect(commits.filter((commit) => commit.rows === 0), "a commit drew no row between two answers").toEqual([]);
      expect(commits.filter((commit) => commit.noMatch), "a no-match sentence showed while behind").toEqual([]);
      expect(commits.flatMap(marksOutside), "a mark from a query that was not answered").toEqual([]);
      expect(new Set(commits.map((commit) => commit.answered)), "the rows swapped more than once").toEqual(new Set(["정산", "정산 원"]));
    });

    test("a failed search says so, keeps it until the next answer, and Search again recovers", async ({ page }, testInfo) => {
      await openMap(page, locale);
      const { field, list } = await openPalette(page);
      await refuseDesktopSearches(page, "search-failed");
      const before = await nameSearchCalls(page, "open_vault_search");
      await field.fill("결제");
      const failed = page.getByTestId("global-search-failed");
      await expect(failed).toHaveAttribute("data-code", "search-failed");
      await expect(failed).not.toContainText("search-failed");
      await expect(list.locator('[role="option"]')).toHaveCount(0);
      expect(await nameSearchCalls(page, "open_vault_search")).toBe(before + 1);
      await keepCapture(page, testInfo, `palette-failed-${locale}`);

      await refuseDesktopSearches(page, null);
      await page.getByTestId("global-search-again").click();
      await expect(failed).toHaveCount(0);
      await expect(list).toHaveAttribute("data-answered-query", "결제");
      await expect(list.locator('[role="option"]').first()).toContainText("결제");
      await expect(field).toBeFocused();
    });

    test("Enter pressed before the answer selects its first row on the map", async ({ page }) => {
      await openMap(page, locale);
      const { dialog, field } = await openPalette(page);
      await holdDesktopReads(page, NAME_SEARCHES);
      await field.fill("청구서");
      await field.press("Enter");
      await expect(dialog).toBeVisible();
      await releaseDesktopReads(page);
      await expect(dialog).toBeHidden();
      await expect(page.getByTestId("map-detail-panel")).toHaveAttribute("data-selected-node-id", "capability:invoice");
    });

    test("INDEX shows the whole list until the answer, then folds to it", async ({ page }, testInfo) => {
      await openMap(page, locale);
      const search = page.getByTestId("topology-index-search");
      const tree = page.getByTestId("topology-index-tree");
      // The search field is up before the folder's rows are: counted then, the whole list is none.
      await expect(tree.locator("[data-index-row]").first()).toBeVisible();
      const rowsAtRest = await tree.locator("[data-index-row]").count();
      await holdDesktopReads(page, NAME_SEARCHES);
      await search.fill("정산");
      await expect(tree).toHaveAttribute("aria-busy", "true");
      await expect(tree.locator("[data-index-row]")).toHaveCount(rowsAtRest);
      await expect(page.getByTestId("index-filter-status")).toHaveText("");
      await releaseDesktopReads(page);
      await expect(tree).toHaveAttribute("data-answered-query", "정산");
      await expect(page.getByTestId("index-filter-status")).toContainText(/\d/);

      await refuseDesktopSearches(page, "search-failed");
      await search.fill("주문");
      await expect(page.getByTestId("index-filter-failed")).toHaveAttribute("data-code", "search-failed");
      await expect(tree).not.toHaveAttribute("data-answered-query");
      await keepCapture(page, testInfo, `index-failed-${locale}`);
      await refuseDesktopSearches(page, null);
      await page.getByTestId("index-filter-again").click();
      await expect(tree).toHaveAttribute("data-answered-query", "주문");
    });
  });
}

test("a long scope name is the one part of the palette's footer that gives way", async ({ page }) => {
  await openMap(page, "en");
  await openPalette(page);
  const footer = await page.getByTestId("global-search-footer-scope").evaluate((scope) => {
    scope.textContent = "Storefront ".repeat(40);
    const count = scope.parentElement!;
    const cut = (element: Element) => element.scrollWidth > element.clientWidth + 1;
    const clear = (before: Element, after: Element) => before.getBoundingClientRect().right <= after.getBoundingClientRect().left + 0.5;
    const line = (element: Element) => element.getBoundingClientRect().height;
    return {
      scopeCut: cut(scope),
      scopeRoom: scope.clientWidth,
      countShown: count.firstElementChild!.scrollWidth <= count.firstElementChild!.getBoundingClientRect().width + 1,
      countBeforeScope: clear(count.firstElementChild!, scope),
      hintsAfterScope: clear(scope, count.nextElementSibling!),
      footerSpills: cut(count.parentElement!),
      oneLine: line(count.firstElementChild!) <= line(scope) + 1,
    };
  });
  expect(footer.scopeRoom).toBeGreaterThan(0);
  expect(footer).toMatchObject({ scopeCut: true, countShown: true, countBeforeScope: true, hintsAfterScope: true, footerSpills: false, oneLine: true });
});

test("the palette holds and swaps the same way with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openMap(page, "en");
  const { field, list } = await openPalette(page);
  await field.fill("정산");
  await expect(list).toHaveAttribute("data-answered-query", "정산");
  await holdDesktopReads(page, NAME_SEARCHES);
  await field.press("End");
  await field.pressSequentially(" 원");
  await expect(list).toHaveAttribute("data-answered-query", "정산");
  await expect(list.locator('[role="option"]').first()).toBeVisible();
  await releaseDesktopReads(page);
  await expect(list).toHaveAttribute("data-answered-query", "정산 원");
});

test("the documents tree and the project palette hold their answer and say when they fail", async ({ page }) => {
  await openMap(page, "en");
  await page.goto("/en/docs/?guides=off");
  const toggle = page.getByTestId("docs-sidebar-search-toggle");
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  await toggle.click();
  const field = page.getByPlaceholder(en.vaultWidgets.parts.sidebar.searchPlaceholder);
  const tree = page.getByTestId("docs-vault-tree");
  await field.fill("invoice");
  await expect(tree).toHaveAttribute("data-answered-query", "invoice");
  await holdDesktopReads(page, NAME_SEARCHES);
  await field.fill("checkout");
  await expect(tree).toHaveAttribute("data-answered-query", "invoice");
  await expect(tree).toHaveAttribute("aria-busy", "true");
  await releaseDesktopReads(page);
  await expect(tree).toHaveAttribute("data-answered-query", "checkout");
  await refuseDesktopSearches(page, "search-failed");
  await field.fill("order");
  await expect(page.getByTestId("docs-tree-filter-failed")).toHaveAttribute("data-code", "search-failed");
  await refuseDesktopSearches(page, null);
  await page.getByTestId("docs-tree-filter-again").click();
  await expect(tree).toHaveAttribute("data-answered-query", "order");

  await page.goto("/en/project/fallback/?slug=storefront&guides=off");
  await expect(page.getByTestId("project-detail-actions")).toBeVisible({ timeout: 30_000 });
  const input = page.locator("input#project-search-input");
  const shortcut = process.platform === "darwin" ? "Meta+k" : "Control+k";
  await expect(async () => {
    if (!(await input.isVisible())) await page.keyboard.press(shortcut);
    await expect(input).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await refuseDesktopSearches(page, "search-failed");
  // A second shortcut press can reopen the palette and clear a query typed in between.
  await expect(async () => {
    await input.fill("online");
    await expect(input).toHaveValue("online", { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByTestId("project-search-failed")).toHaveAttribute("data-code", "search-failed");
  await refuseDesktopSearches(page, null);
  await page.getByTestId("project-search-again").click();
  await expect(page.getByTestId("project-search-list")).toHaveAttribute("data-answered-query", "online");
});

/** Picks another language in the settings panel and waits for its map. */
async function switchLanguage(page: Page, locale: Locale): Promise<void> {
  const popover = page.getByTestId("app-settings-popover");
  await page.locator('[data-testid="app-settings-trigger"]:visible').click();
  await expect(popover).toBeVisible();
  await popover.getByRole("radio", { name: LOCALE_OWN_NAME[locale], exact: true }).click();
  await page.waitForURL(`**/${locale}/**`);
  await expect(async () => {
    if (await popover.isVisible()) await page.keyboard.press("Escape");
    await expect(popover).toBeHidden({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
}

test("the palette and INDEX still answer after the language is switched and switched back", async ({ page }) => {
  test.setTimeout(120_000);
  await openMap(page, "en");
  const answers: { palette: number; index: number }[] = [];
  for (const locale of ["en", "ko", "en"] as const) {
    if (answers.length > 0) await switchLanguage(page, locale);
    const { field, list } = await openPalette(page);
    await field.fill("invoice");
    await expect(list).toHaveAttribute("data-answered-query", "invoice");
    const palette = await list.locator('[role="option"]').count();
    await page.keyboard.press("Escape");
    await expect(field).toBeHidden();

    const tree = page.getByTestId("topology-index-tree");
    await page.getByTestId("topology-index-search").fill("invoice");
    await expect(tree).toHaveAttribute("data-answered-query", "invoice");
    answers.push({ palette, index: await tree.locator("[data-index-row]").count() });
    await page.getByTestId("topology-index-search").fill("");
  }
  expect(answers[0]!.palette).toBeGreaterThan(0);
  expect(answers[2]).toEqual(answers[0]);
});

test.describe("a folder with more project notes than one request once carried", () => {
  const note = (title: string, body: string) => `---\ntitle: ${title}\n---\n\n# ${title}\n\n${body}\n`;
  const korean = "주문을 받은 뒤 결제를 확인하고 배송을 준비하는 과정을 정리한 문서입니다. ".repeat(9);
  for (const [label, count, body] of [
    ["2,001 short notes", 2001, "One line."],
    ["1,600 Korean notes with long openings", 1600, korean],
  ] as const) {
    test(`${label} are searched with the concepts`, async ({ page }) => {
      test.setTimeout(150_000);
      const files: Record<string, string> = {
        "capabilities/invoice.md": "---\nkind: capability\ntitle: Invoice\n---\n\n# Invoice\n\nSends an invoice.\n",
      };
      for (let at = 0; at < count; at += 1) files[`projects/note-${at}.md`] = note(`Note ${at}`, body);
      await installDesktopRailRuntime(page, files, undefined, { replaceFixture: true });
      await mountDesktopVault(page, "en");
      await expect(page.getByTestId("topology-index-search")).toBeVisible({ timeout: 60_000 });
      const { field, list } = await openPalette(page);
      await field.fill("invoice");
      await expect(list).toHaveAttribute("data-answered-query", "invoice");
      await expect(list.locator('[role="option"]').first()).toContainText("Invoice");
      await field.fill(`note ${count - 1}`);
      await expect(list).toHaveAttribute("data-answered-query", `note ${count - 1}`);
      await expect(list.locator(`[data-value="project:note-${count - 1}"]`)).toBeVisible();
      await expect(page.getByTestId("global-search-projects-failed")).toHaveCount(0);
    });
  }
});

test.describe("a Hangul syllable in progress and initials", () => {
  test("every surface answers a half-typed syllable and initials as Rust does", async ({ page }) => {
    await openMap(page, "ko");
    const { field, list } = await openPalette(page);
    await field.fill("ㅈㅅ");
    await expect(list.locator('[role="option"]').first()).toContainText("정산");
    await field.fill("정ㅅ");
    await expect(list.locator('[role="option"]').first()).toContainText("정산");
    await page.keyboard.press("Escape");
    const index = page.getByTestId("topology-index-search");
    await index.fill("ㅈㅅ");
    await expect(page.getByTestId("topology-index-tree")).toHaveAttribute("data-answered-query", "ㅈㅅ");
    await expect(page.getByTestId("topology-index-tree")).toContainText("정산");
  });
});
