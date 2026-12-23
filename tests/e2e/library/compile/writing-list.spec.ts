import { expect, test, type Page } from "@playwright/test";

import { beginTool, shopSources, startWriting } from "./writing-list-fixture";

const rows = (page: Page) => page.getByTestId("library-writing-row");
const states = (page: Page) => rows(page).evaluateAll((all) => all.map((row) => row.getAttribute("data-state")));
const tops = (page: Page) => rows(page).evaluateAll((all) => all.map((row) => Math.round(row.getBoundingClientRect().top)));

test.describe("the wiki while it is written", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("turns each source into its page where it stands, stops with what is left, and writes that into the same list", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 950 });
    const shop = shopSources("en");
    const harness = await startWriting(page, shop.files, "en");
    const pageOf = (at: number) => shop.pages.get(shop.sources[at]!)!;
    const write = (at: number) => beginTool(page, harness, "Write", pageOf(at).path, pageOf(at).text);

    const endRead = await beginTool(page, harness, "Read", shop.sources[0]!);
    await expect(rows(page).first()).toHaveAttribute("data-state", "reading");
    await expect(page.getByTestId("library-writing-title")).toHaveText("Reading 6 sources");
    await expect(page.getByTestId("library-writing-stop"), "the conversation beside it holds Stop").toHaveCount(0);
    await endRead();

    const endWrite = await write(3);
    await expect(rows(page).nth(3)).toHaveAttribute("data-state", "writing");
    await expect(page.getByTestId("library-writing").locator("[data-tool-running]")).toHaveCount(1);
    const placed = await tops(page);
    // Every frame of the change: no row moves, and the row is never without its words.
    await page.evaluate(() => {
      const seen: { tops: string; words: number }[] = [];
      (window as unknown as { __seen: typeof seen }).__seen = seen;
      const look = () => {
        const all = [...document.querySelectorAll<HTMLElement>('[data-testid="library-writing-row"]')];
        const words = [...all[3]!.children].reduce((sum, child) => sum + Number(getComputedStyle(child).opacity), 0);
        seen.push({ tops: all.map((row) => Math.round(row.getBoundingClientRect().top)).join(), words });
        if (seen.length < 90) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await endWrite();
    await expect(rows(page).nth(3)).toHaveAttribute("data-state", "page");
    await page.waitForFunction(() => (window as unknown as { __seen: unknown[] }).__seen.length >= 90);
    const seen = await page.evaluate(() => (window as unknown as { __seen: { tops: string; words: number }[] }).__seen);
    expect([...new Set(seen.map((frame) => frame.tops))]).toEqual([placed.join()]);
    expect(Math.min(...seen.map((frame) => frame.words)), "the row went blank in a frame").toBeGreaterThan(0.7);
    await expect(page.getByTestId("library-writing-title")).toHaveText("1 of 6 pages written");
    await expect(rows(page).nth(3)).toContainText(pageOf(3).title);

    await write(4);
    await page.getByRole("button", { name: "Close conversation" }).click();
    await page.getByTestId("library-writing-stop").click();
    await expect(page.getByTestId("library-writing-title")).toHaveText("Stopped after 1 page");
    await expect(page.getByTestId("library-writing-line")).toHaveText("The written pages are kept. The unfinished one was not saved.");
    expect(await states(page)).toEqual(["unwritten", "unwritten", "unwritten", "page", "unwritten", "unwritten"]);

    // Another tab and back: the ended list is still there, and writes the rest into itself.
    await page.getByTestId("app-nav-rail-item-map").click();
    await page.getByTestId("app-nav-rail-item-library").click();
    await page.getByRole("button", { name: "Write the other 5" }).click();
    for (const at of [0, 1, 2, 4, 5]) {
      await expect.poll(() => states(page)).toContain("waiting");
      await (await write(at))();
    }
    await expect.poll(() => states(page)).toEqual(Array(6).fill("page"));
    await harness.answer(page, "All six are written.");
    await expect(page.getByTestId("library-writing-title")).toHaveText("All 6 wiki pages are written");

    await rows(page).first().getByRole("button").click();
    await expect(page.getByTestId("library-page")).toHaveAttribute("data-library-state", "wiki");
    await page.getByTestId("library-open-sources").click();
    await page.getByRole("button", { name: "Overview" }).click();
    await expect(page.getByTestId("library-progress-sentence")).toContainText("6 of 6 sources have a wiki page");
    await expect(rows(page)).toHaveCount(0);
  });

  test("keeps the list in view at the smallest window", async ({ page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    const shop = shopSources("ko");
    await startWriting(page, shop.files, "ko");
    await expect(page.getByTestId("library-agent-dock-frame")).toHaveAttribute("data-dock-state", "put-away");
    await expect(rows(page)).toHaveCount(6);
    await expect(page.getByTestId("work-run-card"), "the list is the run's own card").toHaveCount(0);
    await page.getByTestId("library-writing-stop").click();
    await expect(page.getByTestId("library-writing-title")).toHaveText("문서를 쓰기 전에 멈췄어요");
  });
});
