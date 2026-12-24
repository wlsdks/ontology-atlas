import { expect, test, type Page } from "@playwright/test";

import { clippedText, setTextSize, SMALLEST_WINDOW, TEXT_SIZES } from "../page-fit";
import { waitForAnimationsDone } from "../settle";
import {
  answers,
  askWrite,
  goToMap,
  harnessCalls,
  ignoreCancel,
  logEntries,
  processes,
  rail,
  SAVED_ANSWER,
  startAnswerRefresh,
  startWritingTurn,
  wikiPage,
  writesTo,
} from "./library-turn-run-fixture";

/** Every top-level tab but the Library, where the walk starts. */
const WALK_TABS = ["map", "architecture", "projects", "forYou", "workStatus", "agents", "changes", "git"] as const;

const card = (page: Page) => page.getByTestId("work-run-card");

async function longestFrameDuring(page: Page, walk: () => Promise<void>) {
  await page.evaluate(() => {
    const log = window as unknown as { __frames: number[]; __framesOn: boolean };
    log.__frames = [];
    log.__framesOn = true;
    const tick = (t: number) => {
      log.__frames.push(t);
      if (log.__framesOn) window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  });
  await walk();
  const frames = await page.evaluate(() => {
    const log = window as unknown as { __frames: number[]; __framesOn: boolean };
    log.__framesOn = false;
    return log.__frames;
  });
  return Math.max(...frames.slice(1).map((t, index) => t - frames[index]!));
}

/**
 * A Library turn that may write belongs to the app session: leaving keeps it, the card elsewhere
 * carries it and its requests, Stop is enforced, and no second agent writes the same folder.
 */
test.describe("a writing Library turn keeps running away from the Library", () => {
  test("finishes on the map, naming the page it wrote", async ({ page }) => {
    await startWritingTurn(page, { writeMode: "auto" });
    await goToMap(page);
    await expect(card(page)).toHaveAttribute("data-phase", "running");
    await waitForAnimationsDone(card(page));
    const runningBox = await card(page).boundingBox();

    const asked = await askWrite(page, "wiki/architecture.md", wikiPage("Architecture"));
    await expect.poll(() => answers(page), { message: "the standing choice answers a fitting page" }).toEqual({ [asked]: "allow" });
    await expect(page.getByTestId("work-run-figures")).toContainText("1 file written");
    await harnessAnswer(page, "Wrote the architecture page.");

    await expect(card(page)).toHaveAttribute("data-phase", "written");
    await expect(page.getByTestId("work-run-title")).toHaveText("1 file written");
    await expect(page.getByTestId("work-run-detail")).toHaveText("Claude Agent wrote wiki/architecture.");
    await waitForAnimationsDone(card(page));
    expect(await card(page).boundingBox(), "the card changed its box when the result replaced the run").toEqual(runningBox);
    expect(await harnessCalls(page), "leaving the Library ended the agent's turn").not.toContain("acp_stop");
    expect(await logEntries(page), "the turn's log entry").toBe(1);

    await page.getByTestId("work-run-open-page").click();
    await expect(page).toHaveURL(/\/library\//);
    await expect(page.getByTestId("library-page")).toBeVisible();
  });

  test("a request while away waits on the card, and Review shows it in the Library conversation", async ({ page }) => {
    await startWritingTurn(page);
    await goToMap(page);
    await askWrite(page, "wiki/architecture.md");
    await expect(card(page)).toHaveAttribute("data-phase", "asking");
    await expect(page.getByTestId("work-run-title")).toContainText("Waiting for permission");
    await expect(page.getByTestId("work-run-line")).toHaveText("Claude Agent wants to change wiki/architecture");
    await expect(rail(page).getByTestId("app-nav-rail-waiting-library")).toBeVisible();
    expect(await answers(page), "a request was answered without the person").toEqual({});

    await page.getByTestId("work-run-review").click();
    await expect(page).toHaveURL(/\/library\//);
    await expect(page.getByTestId("library-agent-dock")).toBeVisible();
    await expect(page.getByTestId("acp-permission-card")).toBeVisible();
  });

  test("Stop holds against an agent that ignores it: nothing more is allowed, and the process ends after the grace", async ({ page }) => {
    await startWritingTurn(page, { writeMode: "auto" });
    await askWrite(page, "wiki/architecture.md", wikiPage("Architecture"));
    await expect.poll(async () => Object.values(await answers(page))).toEqual(["allow"]);
    await goToMap(page);
    await ignoreCancel(page);
    await expect(page.getByTestId("work-run-figures")).toContainText("1 file written");

    await page.getByTestId("work-run-stop").click();
    await expect(page.getByTestId("work-run-title")).toHaveText("Stopping Claude Agent");
    await expect(card(page)).toHaveAttribute("data-phase", "stopping");
    await expect.poll(async () => (await processes(page)).cancels, { message: "Stop asks the agent to end" }).toBe(1);

    const later = await askWrite(page, "wiki/later.md", wikiPage("Later"));
    await expect.poll(async () => (await answers(page))[later], { message: "a request after Stop is answered cancelled, write mode auto or not" }).toBe("cancelled");
    await expect(card(page)).toHaveAttribute("data-phase", "stopping");

    await expect.poll(async () => (await processes(page)).stops, { message: "the process ends after the grace", timeout: 15_000 }).toBe(1);
    await expect(card(page)).toHaveAttribute("data-phase", "stopped");
    await expect(page.getByTestId("work-run-title")).toHaveText("Stopped after 1 file");
    expect(await writesTo(page, "wiki/later.md"), "a write after Stop reached the folder").toBe(0);
  });

  test("Stop on a waiting turn answers its request cancelled", async ({ page }) => {
    await startWritingTurn(page);
    await goToMap(page);
    await ignoreCancel(page);
    const waiting = await askWrite(page, "wiki/architecture.md");
    await page.getByTestId("work-run-review").click();
    await expect(page.getByTestId("acp-permission-card")).toBeVisible();

    await page.getByTestId("acp-chat-stop").click();
    await expect.poll(async () => (await answers(page))[waiting], { message: "the waiting request is answered cancelled" }).toBe("cancelled");
    await expect(page.getByTestId("acp-permission-card")).toHaveCount(0);
    await expect.poll(async () => (await processes(page)).stops, { message: "the process ends after the grace", timeout: 15_000 }).toBe(1);
    expect(await writesTo(page, "wiki/architecture.md")).toBe(0);
  });

  test("a map conversation for the same folder waits for the turn and starts no agent", async ({ page }) => {
    await startWritingTurn(page);
    await goToMap(page);
    await page.getByTestId("topology-vault-agent-toggle").click();
    await expect(page.getByTestId("acp-folder-busy")).toBeVisible();
    expect((await processes(page)).starts, "a second agent started for the folder").toBe(1);

    await page.getByTestId("acp-folder-busy-stop").click();
    await expect.poll(async () => (await processes(page)).cancels, { message: "Stop from the waiting dock reaches the agent" }).toBe(1);
    await expect(page.getByTestId("acp-folder-busy")).toHaveCount(0);
    await expect.poll(async () => (await processes(page)).starts, { message: "the map's conversation starts once the turn has ended" }).toBe(2);
  });

  test("returning to the Library mid-turn brings the conversation back, keeps the doors closed, and logs once", async ({ page }) => {
    await startWritingTurn(page, { writeMode: "auto" });
    await goToMap(page);
    await rail(page).getByTestId("app-nav-rail-item-library").click();
    await expect(page.getByTestId("library-agent-dock")).toBeVisible();
    await expect(page.getByTestId("library-progress-writing")).toBeVisible();
    await expect(page.getByTestId("library-progress-continue")).toHaveCount(0);
    await expect(card(page)).toHaveCount(0);

    await askWrite(page, "wiki/architecture.md", wikiPage("Architecture"));
    await expect.poll(() => writesTo(page, "wiki/architecture.md")).toBe(1);
    await harnessAnswer(page, "Wrote the architecture page.");
    await expect.poll(() => logEntries(page), { message: "the turn's log entry" }).toBe(1);
    await expect(page.getByTestId("library-progress-continue")).toBeEnabled();
    expect((await harnessCalls(page)).filter((method) => method === "session/prompt"), "the return restarted the turn").toHaveLength(1);
  });

  test("keeps one turn and one card through every tab", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 900 });
    await startWritingTurn(page, { writeMode: "auto" });
    await goToMap(page);
    await waitForAnimationsDone(card(page));
    // The walk covers every tile the rail draws, so a tile the rail gains or renames fails here.
    const tiles = await rail(page).locator('[data-testid^="app-nav-rail-item-"]').evaluateAll((items) =>
      items.map((item) => item.getAttribute("data-testid")!.replace("app-nav-rail-item-", "")).sort(),
    );
    expect(tiles, "the walk misses a rail tile").toEqual([...WALK_TABS, "library"].sort());
    const longest = await longestFrameDuring(page, async () => {
      let written = 0;
      for (const tab of WALK_TABS) {
        await rail(page).getByTestId(`app-nav-rail-item-${tab}`).click();
        await expect(rail(page).getByTestId(`app-nav-rail-item-${tab}`)).toHaveAttribute("aria-current", "page");
        written += 1;
        await askWrite(page, `wiki/walk-${written}.md`, wikiPage(`Walk ${written}`));
        await expect(page.getByTestId("work-run-figures"), `the count on ${tab}`).toContainText(`${written} file${written === 1 ? "" : "s"} written`);
      }
    });
    expect(await harnessCalls(page), "a move ended the turn").not.toContain("acp_stop");
    test.info().annotations.push({ type: "longest frame interval (ms)", description: String(Math.round(longest)) });
    // A local exported build is the instrument; dev compiles each route and CI composites in software.
    if (process.env.PLAYWRIGHT_STATIC && !process.env.CI) {
      expect(longest, "a frame took longer than the motion rule allows").toBeLessThanOrEqual(50);
    }
  });
});

/**
 * A turn that ends with the Library, such as a saved answer's Refresh, is paused while its card waits
 * for the person: leaving keeps it parked with the card, and the Library shows the same card again.
 */
test.describe("a Library turn waiting on its card waits for the person", () => {
  test("a refresh waiting on its card is there again after the person leaves and returns, and its review follows the answer", async ({ page }) => {
    await startAnswerRefresh(page);
    const asked = await askWrite(page, SAVED_ANSWER);
    const dock = page.getByTestId("library-agent-dock");
    await expect(dock.getByTestId("acp-permission-card")).toBeVisible();

    await rail(page).getByTestId("app-nav-rail-item-changes").click();
    await expect(rail(page).getByTestId("app-nav-rail-item-changes")).toHaveAttribute("aria-current", "page");
    await rail(page).getByTestId("app-nav-rail-item-library").click();

    await expect(dock.getByTestId("acp-permission-card")).toBeVisible();
    expect((await processes(page)).stops, "leaving ended the waiting turn").toBe(0);
    expect(await answers(page), "a request was answered without the person").toEqual({});
    await dock.getByTestId("acp-permission-reject").click();
    await expect.poll(() => answers(page), { message: "the card answers the request it held" }).toEqual({ [asked]: "reject" });

    // The refresh ends on the Library the person came back to, which reviews it as if they had stayed.
    await harnessAnswer(page, "## Summary\nThe architecture source.\n## Facts\n- Architecture evidence. [[src:sources/architecture.docx#l1]]\n## Decisions\n## Open questions\n## Not in sources\n");
    await page.getByTestId("answer-review-open").click();
    const comparison = page.getByTestId("answer-comparison");
    await expect(comparison).toBeVisible();
    // The comparison is a work surface: it fills the window up to the same inset on every side.
    await waitForAnimationsDone(comparison);
    const box = (await comparison.boundingBox())!;
    const room = page.viewportSize()!;
    expect([box.x, box.y, room.width - box.x - box.width, room.height - box.y - box.height].map(Math.round)).toEqual([24, 24, 24, 24]);
  });
});

async function harnessAnswer(page: Page, text: string) {
  await page.evaluate((answer) => (window as unknown as { __atlasLibraryWorkHarness?: { answer(text: string): void } }).__atlasLibraryWorkHarness?.answer(answer), text);
}

/** The width of the search field's own text box, which only the browser's inner tree holds, and its placeholder's. */
async function placeholderFit(page: Page): Promise<{ room: number; text: number }> {
  const field = page.getByTestId("library-search");
  const text = await field.evaluate((input: HTMLInputElement) => {
    const { fontWeight, fontSize, fontFamily, letterSpacing } = getComputedStyle(input);
    const pen = document.createElement("canvas").getContext("2d")!;
    pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    pen.letterSpacing = letterSpacing === "normal" ? "0px" : letterSpacing;
    return pen.measureText(input.placeholder).width;
  });
  const cdp = await page.context().newCDPSession(page);
  const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
  type Node = typeof root;
  const find = (node: Node, match: (node: Node) => boolean): Node | null => {
    if (match(node)) return node;
    for (const child of [...(node.shadowRoots ?? []), ...(node.children ?? [])]) {
      const found = find(child, match);
      if (found) return found;
    }
    return null;
  };
  const input = find(root, (node) => node.attributes?.includes("library-search") ?? false)!;
  const placeholder = find(input, (node) => node.attributes?.includes("placeholder") === true && node !== input)!;
  const { model } = await cdp.send("DOM.getBoxModel", { nodeId: placeholder.nodeId });
  return { room: model.width, text: Math.floor(text) };
}

for (const locale of ["en", "ko"]) {
  for (const size of TEXT_SIZES) {
    test(`the running conversation keeps its composer and its text in the smallest window, ${locale} at ${size} text`, async ({ page }) => {
      await page.setViewportSize(SMALLEST_WINDOW);
      await setTextSize(page, size);
      await startWritingTurn(page, { locale });
      await expect(page.getByTestId("acp-turn-tail")).toBeVisible();
      await waitForAnimationsDone(page.getByTestId("library-agent-dock"));
      const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
      const [dock, transcript, composer] = [await box("library-agent-dock"), await box("acp-chat-transcript"), await box("acp-chat-composer")];
      expect(composer.y + composer.height, "the composer runs past the dock").toBeLessThanOrEqual(dock.y + dock.height);
      expect(transcript.height, "the transcript has no room for two lines").toBeGreaterThanOrEqual(50);
      const { room, text } = await placeholderFit(page);
      expect(room, "the search field cuts its placeholder").toBeGreaterThanOrEqual(text);
      expect((await clippedText(page)).filter((line) => /library-(find|import)-open/.test(line)), "index entries cut").toEqual([]);
    });
  }
}
