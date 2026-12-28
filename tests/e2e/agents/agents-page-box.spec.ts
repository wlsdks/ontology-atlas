import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { clippedText, SMALLEST_WINDOW, setTextSize } from "../page-fit";
import { answerCommands, pastThePage } from "../pages-fold/narrow-page";

/**
 * The agents tab is a panel of the agents on this computer and a wall of every other one: they share both edges, what the
 * panel holds starts on its columns, and no window it opens in cuts a name or scrolls sideways.
 */

const agent = (id: string, label: string, extra: Record<string, unknown> = {}) => ({
  id, label, description: "A local, extensible, open source agent that automates engineering tasks", verified: true, icon: null,
  brandInk: null, website: "https://example.com", license: null, cliPath: `/fixture/a-folder-with-a-long-name/bin/${id}`,
  state: "ready", ...extra,
});
/** The agents Atlas lists, by the names they really have. */
const LISTED = (JSON.parse(readFileSync("src-tauri/crates/agent-setup/src/listed-agents.json", "utf8")) as { agents: { id: string; name: string }[] }).agents;
const HERE = ["claude-acp", "codex-acp", "muse-code"];
const LAST_LISTED = LISTED.filter(({ id }) => !HERE.includes(id)).at(-1)!.id;

/** The tab with Claude signed out in the terminal, and Codex and Muse Code here. */
async function openTheTab(page: Page, locale = "en") {
  const runtimes = LISTED.map(({ id, name }) => agent(id, name, { installable: true, ...(HERE.includes(id) ? {} : { state: "cli-missing", cliPath: null }) }));
  await installDesktopRailRuntime(page, {}, { fast: runtimes, probed: runtimes });
  const account = { id: "computer", name: null, folder: null, address: null, shellDecides: false, folderIsThere: true, opensNewTasks: true, usedIn: [], usage: { is: "afterAnswer" } };
  await answerCommands(page, { agent_accounts_list: { is: "done", value: { accounts: [account], chosen: null } } });
  // Claude is asked apart from Codex, and an install that is started goes on for the whole test.
  await page.addInitScript(() => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: { tool?: string }): Promise<unknown> } }).__TAURI_INTERNALS__;
    const below = internals.invoke.bind(internals);
    internals.invoke = (command, args) => {
      if (command === "acp_install_cli") return new Promise(() => undefined);
      if (command === "acp_install_plan") return Promise.resolve("npm install @google/gemini-cli");
      if (command === "agent_sign_in") return Promise.resolve({ is: "program", path: "/bin/x", version: "2.1.358", signIn: args?.tool === "codex" ? { is: "signedIn", address: null } : { is: "signedOut" }, before: null, sameAs: null });
      return below(command, args);
    };
  });
  await mountDesktopVault(page, locale);
  await page.getByTestId("app-nav-rail-item-agents").click();
  // A folder no agent reads yet lands on MCP; this measures the agents tab.
  await page.getByTestId("agents-tab-agents").click();
  await expect(page.getByTestId("agents-chat-command")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("agents-here")).toBeVisible();
  await expect(page.locator("html.route-crossfade")).toHaveCount(0);
}

const tiles = (page: Page) =>
  page.getByTestId("agents-not-here").getByRole("button").evaluateAll((all) => all.map((tile) => { const { x, y, width, height } = tile.getBoundingClientRect(); return [x, y, width, height].map(Math.round); }));

for (const [width, height, columns] of [[1040, 720, 6], [1512, 900, 9], [2400, 1300, 11]] as const) {
  test(`the panel stands on its columns and the wall fills its rows (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openTheTab(page);
    await expect(page.getByTestId("agents-find-again")).toBeInViewport({ ratio: 1 });
    // Every other agent, and the tile for one the list does not hold, stand there without a press.
    await expect(page.getByTestId("agents-not-here").getByRole("listitem")).toHaveCount(LISTED.length - HERE.length + 1);
    await expect.poll(async () => { const all = await tiles(page); return all.filter(([, y]) => y === all[0]![1]).length; }).toBe(columns);

    const at = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const edges = (selector: string) => { const { left, right } = box(selector); return [Math.round(left), Math.round(right)]; };
      const starts = (selector: string) => Math.round(box(selector).left);
      return {
        large: edges('[data-testid="agents-plate-claude-acp"]'),
        smallPart: edges('div:has(> [data-testid="agents-here"])'),
        wall: edges('[data-testid="agents-not-here"]'),
        first: starts('[data-testid="agents-plate-claude-acp"] h2'),
        codex: starts('[data-agent="codex-acp"] h2'),
        muse: starts('[data-agent="muse-code"] h2'),
        presses: [starts('[data-testid="agents-chat-command"]'), starts('[data-agent="codex-acp"] button')],
      };
    });
    expect(at.smallPart).toEqual(at.large);
    expect(at.wall).toEqual(at.large);
    expect(at.codex, "a small agent starts where the large one does").toBe(at.first);
    expect(at.presses[1], "and its press where the command does").toBe(at.presses[0]);
    if (columns === 6) expect(at.muse, "one stands on a row of a narrow page").toBe(at.first);
    else {
      const says = await page.getByTestId("agents-chat-state").first().boundingBox();
      const second = await page.locator('[data-agent="muse-code"]').boundingBox();
      expect(Math.round(second!.x), "the second starts on the next column").toBe(Math.round(says!.x));
    }
    // One or two free places on the last row go to its last tile, so the wall ends square; a longer gap stays one.
    const [left, , span] = (await tiles(page)).at(-1)!;
    if (columns !== 6) expect(Math.abs(left! + span! - at.wall[1]!)).toBeLessThanOrEqual(1);

    // A program's path may end in dots: its whole text is in its title.
    expect((await clippedText(page)).filter((line) => !line.includes("/fixture/")), "no name is cut").toEqual([]);
    expect(await pastThePage(page)).toEqual([]);
    const tile = page.getByTestId(`agents-chat-row-${LAST_LISTED}`);
    await tile.scrollIntoViewIfNeeded();
    await expect(tile).toBeInViewport({ ratio: 0.99 });
  });
}

test("an install that starts moves no tile", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await openTheTab(page);
  const before = await tiles(page);
  const gemini = page.getByTestId("agents-chat-row-gemini");
  await gemini.click();
  await page.getByTestId("agents-connect-install-press").click();
  await page.getByTestId("agents-connect-close").click();
  await expect(page.getByTestId("agents-connect")).toHaveCount(0);
  await expect(gemini).toContainText("Installing");
  expect(await tiles(page)).toEqual(before);
});

/* Found at 1040 wide: beside two presses the name was cut to its first letter. */
for (const locale of ["en", "ko"]) {
  for (const size of ["default", "larger"] as const) {
    test(`an agent's name and state read whole beside its presses in the smallest window (${locale}, ${size} text)`, async ({ page }) => {
      await page.setViewportSize(SMALLEST_WINDOW);
      await setTextSize(page, size);
      const runtimes = [agent("claude-acp", "Claude Code")];
      await installDesktopRailRuntime(page, {}, { fast: runtimes, probed: runtimes });
      await mountDesktopVault(page, locale);
      await page.getByTestId("app-nav-rail-item-agents").click();
      for (const [tab, block, name] of [
        ["agents-tab-agents", '[data-testid="agents-plate-claude-acp"]', '[data-testid="agents-plate-claude-acp"] h2'],
        ["agents-tab-mcp", "#agents-mcp-detail-name", "#agents-mcp-detail-name"],
      ] as const) {
        await page.getByTestId(tab).click();
        const heading = page.locator(name);
        await expect(heading).toBeVisible({ timeout: 60_000 });
        const cut = await page.locator(block).evaluate((element) =>
          [element, ...element.querySelectorAll("*")].filter((line) => line.clientWidth > 0 && line.scrollWidth > line.clientWidth + 1 && getComputedStyle(line).overflowX !== "visible").map((line) => line.textContent));
        expect(cut, `${tab} cuts its words`).toEqual([]);
        await expect(heading).toBeInViewport({ ratio: 1 });
      }
    });
  }
}

test("a chat opens beside the page, ready to write in", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await openTheTab(page);
  await page.getByTestId("app-settings-runtime-chat-codex-acp").click();
  const panel = page.getByTestId("agent-talk-panel");
  await expect(panel.getByRole("textbox")).toBeFocused();
  await expect(panel).toContainText("Codex");
  await expect(page).toHaveURL(/\/agents\//);
  await expect(page.getByTestId("agents-plate-codex-acp")).toBeVisible();
});
