import { expect, test, type Page } from "@playwright/test";

import { digest } from "../answers/library-question-desk-harness";
import { beginTool, shopSources, startWriting } from "./writing-list-fixture";

const rows = (page: Page) => page.getByTestId("library-writing-row");
const states = (page: Page) => rows(page).evaluateAll((all) => all.map((row) => row.getAttribute("data-state")));
const hideConversation = (page: Page) => page.getByTestId("library-agent-dock").getByTestId("talk-dock-close").click();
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
    await hideConversation(page);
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

  test("says it waits for the person and leads to the request, then never takes a row back", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 950 });
    const shop = shopSources("ko");
    const harness = await startWriting(page, shop.files, "ko");
    const [first, second] = [shop.sources[0]!, shop.sources[1]!];
    // Atlas's own reader, as Claude's adapter reports it: no "read" kind, and the name as the disk spells it.
    const readSource = (path: string, status: "in_progress" | "completed") => harness.tool(page, {
      toolCallId: `atlas-${path}`, title: "mcp__atlas-vault__read_source", kind: "other", status, rawInput: { path: path.normalize("NFD") },
    });
    for (const path of [first, second]) await readSource(path, "in_progress");
    for (const path of [first, second]) await readSource(path, "completed");
    await expect.poll(() => states(page)).toEqual(["read", "read", "waiting", "waiting", "waiting", "waiting"]);

    const command = { toolCallId: "digests", title: "shasum -a 256 sources/*", kind: "execute", rawInput: { command: "shasum -a 256 sources/*" } };
    await hideConversation(page);
    await harness.ask(page, { ...command, status: "pending" });
    await expect(page.getByTestId("library-writing-title")).toHaveText("허락을 기다리고 있어요");
    await expect(page.getByTestId("library-writing").locator("[data-tool-running]")).toHaveCount(0);
    await page.getByTestId("library-writing-request").click();
    await expect(page.getByTestId("talk-permission-reject")).toBeFocused();
    await page.getByTestId("talk-permission-allow").click();
    await harness.tool(page, { ...command, status: "completed" });
    await expect(page.getByTestId("library-writing-title")).toHaveText("자료 6개를 읽고 있어요");

    const shared = shop.pages.get(first)!;
    const text = shared.text.replace(`  - ${first}\n`, `  - ${first}\n  - ${second}\n`)
      .replace("source_hash:\n", `source_hash:\n  ${second}: ${digest(shop.files[second]!)}\n`)
      .replace("## Decisions", `- 같은 내용이에요. [[src:${second}#l3]]\n\n## Decisions`);
    await (await beginTool(page, harness, "Write", shared.path, text))();
    // Its own page may still come, so only the finished run says where it was written.
    await expect.poll(() => states(page)).toEqual(["page", "read", "waiting", "waiting", "waiting", "waiting"]);
    await harness.answer(page, "두 자료를 한 문서에 썼어요.");
    await expect.poll(() => states(page)).toEqual(["page", "covered", "unwritten", "unwritten", "unwritten", "unwritten"]);
    await expect(rows(page).nth(1)).toContainText(`「${shared.title}」에 함께 썼어요`);
    await rows(page).nth(1).getByRole("button").click();
    await expect(page.getByTestId("library-page")).toHaveAttribute("data-library-state", "wiki");
  });
});
