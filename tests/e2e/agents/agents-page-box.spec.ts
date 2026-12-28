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

const account = (id: string, address: string | null, more: Record<string, unknown> = {}) => ({
  id, name: null, folder: id === "computer" ? null : `/fixture/.claude-${id}`, address, shellDecides: false, folderIsThere: true, opensNewTasks: id === "computer", usedIn: [],
  usage: address === null ? { is: "afterAnswer" } : { is: "figures", fiveHour: { percent: 43, resetsAt: Date.now() + 7_500_000 }, weekly: { percent: 12, resetsAt: Date.now() + 300_000_000 }, readAt: Date.now() }, ...more,
});

/** The tab with Codex and Muse Code here, and Claude signed out in the terminal unless `accounts` have an address. */
async function openTheTab(page: Page, locale = "en", accounts = [account("computer", null)], here: readonly string[] = HERE) {
  const runtimes = LISTED.map(({ id, name }) => agent(id, name, { installable: true, ...(here.includes(id) ? {} : { state: "cli-missing", cliPath: null }) }));
  await installDesktopRailRuntime(page, {}, { fast: runtimes, probed: runtimes });
  await answerCommands(page, { agent_accounts_list: { is: "done", value: { accounts, chosen: null } } });
  // Claude is asked apart from Codex, and an install that is started goes on for the whole test.
  await page.addInitScript(({ addresses, isHere }) => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: { tool?: string; account?: string }): Promise<unknown> } }).__TAURI_INTERNALS__;
    const below = internals.invoke.bind(internals);
    const signInOf = (tool?: string, id = "computer") => {
      if (tool === "codex") return { is: "signedIn", address: null };
      return addresses[id] ? { is: "signedIn", address: addresses[id] } : { is: "signedOut" };
    };
    internals.invoke = (command, args) => {
      if (command === "acp_install_cli") return new Promise(() => undefined);
      if (command === "acp_install_plan") return Promise.resolve("npm install @google/gemini-cli");
      if (command === "agent_sign_in" && !isHere) return Promise.resolve({ is: "noProgram", before: null, sameAs: null });
      if (command === "agent_sign_in") return Promise.resolve({ is: "program", path: "/bin/x", version: "2.1.358", signIn: signInOf(args?.tool, args?.account), before: null, sameAs: null });
      return below(command, args);
    };
  }, { addresses: Object.fromEntries(accounts.map(({ id, address }) => [id, address])), isHere: here.length > 0 });
  await mountDesktopVault(page, locale);
  await page.getByTestId("app-nav-rail-item-agents").click();
  // A folder no agent reads yet lands on MCP; this measures the agents tab.
  await page.getByTestId("agents-tab-agents").click();
  await expect(page.getByTestId(here.includes("claude-acp") ? "agents-account-menu" : "agents-install-claude").first()).toBeVisible({ timeout: 60_000 });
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

const HOME = account("computer", "sam@home.example");
const SHAPES = {
  "signed out": [account("computer", null)],
  "one account": [HOME],
  "one account without figures": [{ ...HOME, usage: { is: "afterAnswer" } }],
  "several accounts": [HOME, account("work", "sam@work.example", { name: "Work" }), account("team", "sam@team.example", { name: "Team", usedIn: ["/code/shop"] })],
};

/** Presses the check in one menu and gives every place its boxes had, frame by frame, until the word is gone; `touched` holds what the word lay on. */
async function checkAndWatch(page: Page, block: string) {
  await page.locator(block).getByTestId("agents-account-menu").click();
  await page.getByTestId("agents-account-check").waitFor();
  return page.evaluate(async (within) => {
    const host = document.querySelector(within)!;
    const says = () => [...host.querySelectorAll('[role="status"]')].some((status) => status.textContent === "Checking…");
    // The words change; the boxes that hold them and all that stands around them may not.
    const boxes = () => [...document.querySelectorAll('[data-testid="agents-chat"] *')]
      .filter((one) => !one.closest('[role="status"], [role="menu"], [data-testid="agents-account-checking"]'))
      .map((one) => { const { x, y, width, height } = one.getBoundingClientRect(); return [x, y, width, height].join(" "); }).join("\n");
    const places = new Set([boxes()]);
    const touched = new Set<string>();
    let seen = 0;
    document.querySelector<HTMLElement>('[data-testid="agents-account-check"]')!.click();
    const start = performance.now();
    while (performance.now() - start < 3_000) {
      await new Promise(requestAnimationFrame);
      places.add(boxes());
      if (says()) seen += 1;
      else if (seen > 0) break;
      const word = host.querySelector('[data-testid="agents-account-checking"]')?.getBoundingClientRect();
      for (const other of word ? document.querySelectorAll('[data-testid="agents-account-limit"], [data-testid="agents-account-address"], [data-testid="agents-account-menu"]') : []) {
        // An address takes the whole width it may have; its words are what must stay free.
        const words = document.createRange();
        words.selectNodeContents(other);
        const box = other.matches('[data-testid="agents-account-address"]') ? words.getBoundingClientRect() : other.getBoundingClientRect();
        if (box.left < word!.right && box.right > word!.left && box.top < word!.bottom && box.bottom > word!.top) touched.add(other.getAttribute("data-testid")!);
      }
    }
    return { isSaid: seen > 0, isGone: !says(), places: places.size, touched: [...touched] };
  }, block);
}

for (const [width, height, chat] of [[1040, 720, false], [1512, 900, false], [1725, 1068, false], [1040, 720, true], [1512, 900, true]] as const) {
  for (const [shape, accounts] of Object.entries(SHAPES)) {
    test(`a pressed check moves nothing (${shape}, ${width}${chat ? " beside the chat" : ""})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openTheTab(page, "en", accounts);
      if (chat) {
        await page.getByTestId("app-settings-runtime-chat-codex-acp").click();
        await expect(page.getByTestId("agent-talk-panel").getByRole("textbox")).toBeFocused();
        await expect.poll(() => page.evaluate(() => document.getAnimations().filter(({ playState, effect }) => playState === "running" && effect?.getTiming().iterations !== Infinity).length)).toBe(0);
      }
      const rows = accounts[0]!.address === null ? ['[data-testid="agents-plate-claude-acp"]'] : accounts.map(({ id }) => `[data-account="${id}"]`);
      for (const block of [...rows, '[data-testid="agents-plate-codex-acp"]'])
        expect(await checkAndWatch(page, block), block).toEqual({ isSaid: true, isGone: true, places: 1, touched: [] });
    });
  }
}

test("a signed-out account beside another holds its hint level with the command", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await openTheTab(page, "en", [account("computer", null), account("work", "sam@work.example", { name: "Work" })]);
  const middle = (one: Element) => { const { top, bottom } = one.getBoundingClientRect(); return (top + bottom) / 2; };
  const command = await page.getByTestId("agents-chat-command").evaluate(middle);
  const hint = await page.evaluate(() => {
    const words = document.createRange();
    words.selectNodeContents(document.querySelector('[data-testid="agents-sign-in-hint"]')!);
    const { top, bottom } = words.getBoundingClientRect();
    return (top + bottom) / 2;
  });
  expect(Math.abs(command - hint)).toBeLessThanOrEqual(1);
});

const NO_FIGURES = { usage: { is: "afterAnswer" } };
const heightOf = (page: Page, block: string) => page.locator(block).evaluate((one) => one.getBoundingClientRect().height);
const CLAUDE = '[data-testid="agents-plate-claude-acp"]';

for (const width of [1512, 1725]) {
  test(`one account without figures takes one row, as high as the prompt (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openTheTab(page, "en", [account("computer", "sam@home.example", NO_FIGURES)]);
    await expect(page.locator(CLAUDE)).toContainText("Start a task with this account in Work");
    await expect(page.getByTestId("agents-column-heads")).toHaveCount(0);
    expect(await heightOf(page, CLAUDE)).toBe(112);
    await expect(page.getByTestId("agents-add-account")).toBeVisible();
    await expect(page.getByTestId("app-settings-runtime-chat-claude-acp")).toBeVisible();
  });
}

test("beside the figures' column an ordinary address reads whole, and a row without figures stays low", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await openTheTab(page, "ko", [account("computer", "claude@example.com", NO_FIGURES), account("work", "claude-work@example.com", NO_FIGURES), account("team", "sam@team.example")]);
  expect(await clippedText(page)).toEqual([]);
  expect(await heightOf(page, '[data-account="work"]')).toBe(76);
  expect(await page.getByTestId("agents-chat").evaluate((one) => one.scrollWidth - one.clientWidth)).toBe(0);
});

test("two agents to install stand clear of each other beside the chat", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await openTheTab(page, "ko", [account("computer", null)], []);
  const widthOf = () => page.getByTestId("agents-chat").evaluate((one) => one.clientWidth);
  if ((await widthOf()) > 700) await page.getByTestId("moru").click();
  await expect.poll(widthOf).toBeLessThan(700);
  await expect.poll(() => page.evaluate(() => {
    const ends = (id: string) => {
      const boxes = [...document.querySelectorAll(`[data-testid="${id}"] :is(h2, p, a, button, div:not(:has(*)))`)].map((one) => one.getBoundingClientRect());
      return { top: Math.min(...boxes.map(({ top }) => top)), bottom: Math.max(...boxes.map(({ bottom }) => bottom)) };
    };
    return Math.round(ends("agents-plate-codex-acp").top - ends("agents-plate-claude-acp").bottom);
  })).toBeGreaterThanOrEqual(16);
});

for (const [shape, accounts] of [["one without figures", [account("computer", "sam@home.example", NO_FIGURES)]], ["one with figures", [HOME]], ["two", [HOME, account("work", "sam@work.example")]]] as const) {
  test(`comes back to the place it was left at (${shape})`, async ({ page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    // The list answers after the page is drawn, as the app's does.
    await openTheTab(page, "en", [...accounts]);
    await page.evaluate(() => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: unknown): Promise<unknown> } }).__TAURI_INTERNALS__;
      const below = internals.invoke.bind(internals);
      const asked = { going: 0, lists: 0 };
      Object.assign(window, { asked });
      internals.invoke = async (command, args) => {
        if (!/^agent_(accounts_list|sign_in)$/.test(command)) return below(command, args);
        asked.going += 1;
        await new Promise((resolve) => setTimeout(resolve, 300));
        asked.going -= 1;
        if (command === "agent_accounts_list") asked.lists += 1;
        return below(command, args);
      };
    });
    const scroller = page.getByTestId("agents-chat");
    const asked = () => page.evaluate(() => (window as unknown as { asked: { going: number; lists: number } }).asked);
    for (const back of ["Back", "rail"]) {
      await scroller.evaluate((one) => { one.scrollTop = 300; });
      const { lists } = await asked();
      await page.getByTestId("app-nav-rail-item-git").click();
      await expect(scroller).toHaveCount(0);
      if (back === "Back") await page.goBack();
      else await page.getByTestId("app-nav-rail-item-agents").click();
      await expect(scroller).toBeVisible();
      await expect.poll(async () => { const now = await asked(); return now.lists > lists && now.going === 0; }).toBe(true);
      // Two frames after the last answer it is drawn.
      const at = await scroller.evaluate(async (one) => {
        for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
        return one.scrollTop;
      });
      expect(at, back).toBe(300);
    }
  });
}
