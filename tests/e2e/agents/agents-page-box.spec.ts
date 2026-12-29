import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { clippedText, SMALLEST_WINDOW, setTextSize } from "../page-fit";
import { answerCommands, pastThePage } from "../pages-fold/narrow-page";

/**
 * The agents tab is a plate for each agent on this computer, Claude first, over a list of every other one. A
 * MacBook's and a display's whole window come first: there the page of a new person fits without a scroll.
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
  id, name: null as string | null, folder: id === "computer" ? null : `/fixture/.claude-${id}`, address, shellDecides: false, isSignedOut: false, folderIsThere: true, opensNewTasks: id === "computer", usedIn: [],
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

const CLAUDE = '[data-testid="agents-plate-claude-acp"]';
const lines = (page: Page) =>
  page.getByTestId("agents-not-here").getByRole("button").evaluateAll((all) => all.map((line) => { const { x, y, width, height } = line.getBoundingClientRect(); return [x, y, width, height].map(Math.round); }));

/** The page at its whole width, or beside the chat, once nothing moves. */
async function standChat(page: Page, isOpen: boolean) {
  const box = page.getByTestId("agent-talk-panel").getByRole("textbox");
  if (isOpen) {
    await page.getByTestId("app-settings-runtime-chat-codex-acp").click();
    await expect(box).toBeFocused();
  } else if (await page.getByTestId("analysis-workbench-close").isVisible()) await page.getByTestId("analysis-workbench-close").click();
  await expect(box).toBeVisible({ visible: isOpen });
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter(({ playState, effect }) => playState === "running" && effect?.getTiming().iterations !== Infinity).length)).toBe(0);
}

for (const [width, height, columns] of [[1728, 1085, 6], [1920, 1050, 6], [1512, 900, 5], [1040, 720, 4], [2400, 1300, 6]] as const) {
  test(`the agents here stand over a list of the others (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openTheTab(page);
    await standChat(page, false);
    await expect(page.getByTestId("agents-find-again")).toBeInViewport({ ratio: 1 });
    // Every other agent, and the line for one the list does not hold, stand there without a press.
    await expect(page.getByTestId("agents-not-here").getByRole("listitem")).toHaveCount(LISTED.length - HERE.length + 1);
    await expect.poll(async () => { const all = await lines(page); return all.filter(([, y]) => y === all[0]![1]).length; }).toBe(columns);

    const at = await page.evaluate(() => {
      const box = (selector: string) => { const { left, right, top, bottom } = document.querySelector(selector)!.getBoundingClientRect(); return { left: Math.round(left), right: Math.round(right), top: Math.round(top), bottom: Math.round(bottom) }; };
      const scroller = document.querySelector('[data-testid="agents-chat"]')!;
      return {
        claude: box('[data-testid="agents-plate-claude-acp"]'), codex: box('[data-agent="codex-acp"]'), muse: box('[data-agent="muse-code"]'),
        here: box('[data-testid="agents-here"]'), list: box('[data-testid="agents-not-here"]'),
        marks: ['[data-testid="agents-plate-claude-acp"] [data-maker-mark]', '[data-testid="agents-not-here"] [data-maker-mark]'].map((mark) => box(mark).left),
        hidden: scroller.scrollHeight - scroller.clientHeight,
      };
    });
    expect(at.here.bottom, "the agents here stand above the list").toBeLessThan(at.list.top);
    expect([at.list.left, at.list.right]).toEqual([at.here.left, at.here.right]);
    expect(at.marks[1], "the list starts where the blocks' words do").toBe(at.marks[0]);
    for (const plate of [at.claude, at.codex, at.muse]) expect([plate.left, plate.right], "each stands across the page").toEqual([at.here.left, at.here.right]);
    expect([at.codex.top - at.claude.bottom, at.muse.top - at.codex.bottom], "one under the other").toEqual([12, 12]);
    if (width === 1728 || width === 1920) expect(at.hidden, "nothing is left to scroll to").toBeLessThanOrEqual(0);

    // A program's path may end in dots: its whole text is in its title.
    expect((await clippedText(page)).filter((line) => !line.includes("/fixture/")), "no name is cut").toEqual([]);
    expect(await pastThePage(page)).toEqual([]);
    const last = page.getByTestId(`agents-chat-row-${LAST_LISTED}`);
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 0.99 });
  });
}

test("an install that starts moves no line", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await openTheTab(page);
  const before = await lines(page);
  const gemini = page.getByTestId("agents-chat-row-gemini");
  await gemini.click();
  await page.getByTestId("agents-connect-install-press").click();
  await page.getByTestId("agents-connect-close").click();
  await expect(page.getByTestId("agents-connect")).toHaveCount(0);
  await expect(gemini).toContainText("Installing");
  expect(await lines(page)).toEqual(before);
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
  "a named terminal account without figures": [{ ...HOME, name: "Home", usage: { is: "afterAnswer" } }],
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

for (const [width, height, chat] of [[1728, 1085, false], [1920, 1050, false], [1728, 1085, true], [1040, 720, false], [1040, 720, true]] as const) {
  for (const [shape, accounts] of Object.entries(SHAPES)) {
    test(`a pressed check moves nothing (${shape}, ${width}${chat ? " beside the chat" : ""})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openTheTab(page, "en", accounts);
      await standChat(page, chat);
      const rows = accounts[0]!.address === null ? ['[data-testid="agents-plate-claude-acp"]'] : accounts.map(({ id }) => `[data-account="${id}"]`);
      for (const block of [...rows, '[data-testid="agents-plate-codex-acp"]'])
        expect(await checkAndWatch(page, block), block).toEqual({ isSaid: true, isGone: true, places: 1, touched: [] });
    });
  }
}

test("a signed-out account holds what to do level with the command", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTheTab(page, "en", [account("computer", null), account("work", "sam@work.example", { name: "Work" })]);
  await standChat(page, false);
  const middle = (one: Element) => { const { top, bottom } = one.getBoundingClientRect(); return (top + bottom) / 2; };
  const command = await page.getByTestId("agents-chat-command").evaluate(middle);
  const says = await page.locator('[data-account="computer"]').getByTestId("agents-sign-in-hint").locator("xpath=../..").evaluate(middle);
  expect(Math.abs(command - says)).toBeLessThanOrEqual(1);
});

const NO_FIGURES = { usage: { is: "afterAnswer" } };
const heightOf = (page: Page, block: string) => page.getByTestId("agents-here").locator(block).evaluate((one) => one.getBoundingClientRect().height);
const ROW_HEIGHT = 76;

/** What the program told last, which the next look at the list brings. */
const tellFigures = (page: Page, accounts: unknown[]) => page.evaluate((now) => {
  const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: unknown): Promise<unknown> } }).__TAURI_INTERNALS__;
  const below = internals.invoke.bind(internals);
  internals.invoke = (command, args) => (command === "agent_accounts_list" ? Promise.resolve({ is: "done", value: { accounts: now, chosen: null } }) : below(command, args));
}, accounts);

test("a row stays as high as it is when its first figures come, and says what the line on them is", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTheTab(page, "en", [account("computer", "sam@home.example", NO_FIGURES)], HERE.slice(0, 2));
  const row = page.getByTestId("agents-here").locator('[data-account="computer"]');
  await expect(row).toContainText("Start one task to see 5-hour and weekly use");
  await expect(page.getByTestId("agents-time-line")).toHaveCount(0);
  expect(await heightOf(page, '[data-account="computer"]')).toBe(ROW_HEIGHT);
  // Read before the program last said who is signed in, so they are this account's and show at once.
  await tellFigures(page, [{ ...HOME, usage: { ...HOME.usage, readAt: Date.now() - 300_000 } }]);
  await page.getByTestId("agents-find-again").click();
  await expect(page.getByTestId("agents-account-limit")).toHaveCount(2);
  expect(await heightOf(page, '[data-account="computer"]')).toBe(ROW_HEIGHT);
  await expect(page.getByTestId("agents-time-line")).toBeVisible();
});

test("the time line stands on each bar where the time stands", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTheTab(page, "en", [HOME]);
  // 125 of the five hours' 300 minutes are left, and 300,000 of the week's 604,800 seconds.
  const share = await page.getByTestId("agents-account-time").evaluateAll((all) => all.map((line) => {
    const bar = line.parentElement!.getBoundingClientRect();
    const { left, width } = line.getBoundingClientRect();
    return (left + width / 2 - bar.left) / bar.width;
  }));
  expect(share[0]).toBeCloseTo(1 - 125 / 300, 1);
  expect(share[1]).toBeCloseTo(1 - 300_000 / 604_800, 1);
});

test("the keyboard chooses an account, opens its menu and closes the dialog", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTheTab(page, "en", [HOME, account("work", "sam@work.example", { name: "Work" })]);
  await page.evaluate(() => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: { account?: string }): Promise<unknown> } }).__TAURI_INTERNALS__;
    const below = internals.invoke.bind(internals);
    const chosen: (string | undefined)[] = [];
    Object.assign(window, { chosen });
    internals.invoke = async (command, args) => {
      if (command === "agent_accounts_open_new_tasks_on") { chosen.push(args?.account); return { is: "done", value: null }; }
      if (command === "agent_accounts_find") return { is: "done", value: [] };
      return below(command, args);
    };
  });
  const radios = page.getByRole("radio");
  await radios.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(radios.nth(1)).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as { chosen: string[] }).chosen)).toEqual(["work"]);

  await page.keyboard.press("Tab");
  const menu = page.locator('[data-account="work"]').getByTestId("agents-account-menu");
  await expect(menu).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("agents-account-check")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("agents-account-rename")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(menu).toBeFocused();

  const add = page.getByTestId("agents-add-account");
  await add.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("agents-add")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("agents-add")).toHaveCount(0);
  await expect(add).toBeFocused();
});

test("a press anywhere on a row chooses its account, and its menu opens over the plate below", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTheTab(page, "en", [HOME, account("work", "sam@work.example", { name: "Work" })]);
  await page.evaluate(() => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: { account?: string }): Promise<unknown> } }).__TAURI_INTERNALS__;
    const below = internals.invoke.bind(internals);
    internals.invoke = async (command, args) => {
      if (command === "agent_accounts_open_new_tasks_on") { Object.assign(window, { chosen: args?.account }); return { is: "done", value: null }; }
      return below(command, args);
    };
  });
  const work = page.locator('[data-account="work"]');
  const bar = (await work.getByTestId("agents-account-limit").first().boundingBox())!;
  await page.mouse.click(bar.x + bar.width / 2, bar.y + bar.height - 6);
  await expect.poll(() => page.evaluate(() => (window as unknown as { chosen?: string }).chosen)).toBe("work");
  await work.getByTestId("agents-account-menu").click();
  for (const item of await page.getByRole("menuitem").all()) await item.click({ trial: true });
});

for (const [width, height, chat] of [[1728, 1085, false], [1920, 1050, false], [1040, 720, true]] as const) {
  test(`an account is renamed in its own column, and nothing moves (${width}${chat ? " beside the chat" : ""})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openTheTab(page, "ko", [HOME, account("work", "sam@work.example", { name: "Work" }), account("side", "claude-side@example.com", NO_FIGURES)]);
    await standChat(page, chat);
    const places = (id: string) => page.evaluate((of) => {
      const row = document.querySelector(`[data-account="${of}"]`)!;
      const parts = [row.querySelector(".rounded-full"), ...[...row.children].slice(1), ...row.querySelectorAll('[data-testid="agents-account-address"]')];
      return [...parts, ...document.querySelectorAll("[data-account], [data-agent]")].map((one) => { const { x, y, width: w, height: h } = one!.getBoundingClientRect(); return [x, y, w, h].join(" "); });
    }, id);
    for (const id of ["computer", "work", "side"]) {
      await page.locator(`[data-account="${id}"]`).getByTestId("agents-account-menu").click();
      // A menu that opens under the page's foot is scrolled into view.
      await page.getByTestId("agents-account-rename").scrollIntoViewIfNeeded();
      const before = await places(id);
      await page.getByTestId("agents-account-rename").click();
      const field = page.getByTestId("agents-account-name");
      await expect(field).toBeFocused();
      expect(await places(id), `${id}, as the field opens`).toEqual(before);
      const over = await field.evaluate((one) => {
        const column = one.closest("[data-account] > *")!.getBoundingClientRect();
        return Math.round(one.getBoundingClientRect().right - column.right);
      });
      expect(over, "the field ends with its column").toBeLessThanOrEqual(0);
      await page.keyboard.press("Escape");
      await expect(field).toHaveCount(0);
      expect(await places(id), `${id}, as it closes`).toEqual(before);
    }
  });
}

const LONG_NAME = "Everything the whole company does with the shop and its suppliers";
for (const [width, height, chat] of [[1728, 1085, false], [1920, 1050, false], [1040, 720, false], [1040, 720, true]] as const) {
  for (const [shape, others] of Object.entries({ "beside another": [account("work", "sam@work.example", { name: "Work" })], alone: [] })) {
    test(`a long name of the terminal's account leaves its mark, address and presses whole (${shape}, ${width}${chat ? " beside the chat" : ""})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openTheTab(page, "ko", [{ ...account("computer", "minjun.park@home.example", NO_FIGURES), name: LONG_NAME }, ...others]);
      await standChat(page, chat);
      const row = page.locator('[data-account="computer"]');
      await expect(row.getByTestId("agents-account-terminal")).toHaveText("터미널");
      await expect(row.getByTitle(LONG_NAME)).toBeVisible();
      const cut = await row.getByTestId("agents-account-address").evaluate((one) => one.scrollWidth - one.clientWidth);
      expect(cut, "the address is whole").toBeLessThanOrEqual(0);
      for (const part of ["agents-account-terminal", "agents-account-menu"]) await expect(row.getByTestId(part)).toBeInViewport({ ratio: 0.99 });
      expect(await pastThePage(page)).toEqual([]);
    });
  }
}

/** Every state a row can stand in: what the list and the program say of its account, and words by which its row is known. */
const signIn = (is: string, more: Record<string, unknown> = {}, before: string | null = null) => ({ signIn: { is, ...more }, before });
const ROW_STATES: Record<string, { row?: Record<string, unknown>; told?: ReturnType<typeof signIn>; shows: string; press?: "check" | "takeOff"; isTakenOff?: true }> = {
  "with figures": { shows: "43%" },
  "without figures": { row: NO_FIGURES, shows: "Start " },
  "in use, without figures": { row: { ...NO_FIGURES, usedIn: ["/code/shop"] }, shows: "shop" },
  "a changed sign-in": { told: signIn("signedIn", { address: "new@else.example" }, "sam@old.example"), shows: "sam@old.example" },
  "signed out": { told: signIn("signedOut"), shows: "Not signed in" },
  "the terminal's, signed out": { row: { id: "computer", folder: null }, told: signIn("signedOut"), shows: "claude" },
  "a key": { told: signIn("key", { name: "ANTHROPIC_API_KEY" }), shows: "ANTHROPIC_API_KEY" },
  "decided by the shell": { row: { shellDecides: true }, told: signIn("shellDecides"), shows: "shell" },
  "not read": { row: NO_FIGURES, told: signIn("unclear"), shows: "Couldn't c" },
  "a folder that is gone": { row: { folderIsThere: false }, shows: "The folder is not there" },
  "checking": { shows: "43%", press: "check" },
  "checking, without figures": { row: NO_FIGURES, shows: "Start ", press: "check" },
  "taken off": { shows: "43%", press: "takeOff", isTakenOff: true },
  "taken off, without figures": { row: NO_FIGURES, shows: "Start a task with this account", press: "takeOff", isTakenOff: true },
  "a refusal": { shows: "43%", press: "takeOff" },
  "a refusal, without figures": { row: NO_FIGURES, shows: "Start a task with this account", press: "takeOff" },
};

for (const [width, height, chat] of [[1728, 1085, false], [1728, 1085, true], [1920, 1050, false], [1920, 1050, true], [1040, 720, true]] as const) {
  test(`every state of an account stands within its row (${width}${chat ? " beside the chat" : ""})`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    await openTheTab(page, "en", [HOME, account("work", "sam@work.example", { name: "Work" })]);
    await standChat(page, chat);
    await page.evaluate(() => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: { account?: string }): Promise<unknown> } }).__TAURI_INTERNALS__;
      const below = internals.invoke.bind(internals);
      const now = window as unknown as { goes?: true; rows: { id: string; address: string | null; told?: { signIn: unknown; before: string | null } }[] };
      internals.invoke = async (command, args) => {
        if (command === "agent_accounts_list") return { is: "done", value: { accounts: now.rows, chosen: null } };
        if (command === "agent_accounts_take_off") {
          if (!now.goes) return { is: "refused", why: { is: "inUse", count: 2 } };
          now.rows = now.rows.filter(({ id }) => id !== args?.account);
          return { is: "done", value: null };
        }
        const row = now.rows.find(({ id }) => id === args?.account);
        if (command !== "agent_sign_in" || !row) return below(command, args);
        return { is: "program", path: "/bin/x", version: "2.1.358", signIn: { is: "signedIn", address: row.address }, before: null, sameAs: null, ...row.told };
      };
    });
    const loose: string[] = [];
    for (const [state, { row, told, shows, press, isTakenOff }] of Object.entries(ROW_STATES)) {
      const one = { ...account("side", "sam@side.example", { name: "Side", ...row }), told };
      const alone = { ...account("computer", "sam@side.example", row), told };
      const other = one.id === "computer" ? account("team", "sam@team.example", { name: "Team" }) : HOME;
      const work = account("work", "sam@work.example", { name: "Work" });
      for (const [place, rows] of [["last", [other, one]], ["first", [one, { ...work, opensNewTasks: true }]], ["only", [alone]]] as const) {
        // The terminal's own cannot be taken off and has no folder to lose, and alone it does not say where it is used.
        if (place === "only" && (press === "takeOff" || row?.folderIsThere === false || row?.usedIn)) continue;
        const seen = rows.map((each) => ({ ...each, usage: { ...(each.usage as object), readAt: Date.now() - 300_000 } }));
        await page.evaluate((given) => { Object.assign(window, given); }, { rows: seen, goes: isTakenOff });
        const again = page.getByTestId("agents-find-again");
        await again.click();
        await expect(again).not.toHaveAttribute("aria-busy", "true");
        const claude = page.locator(CLAUDE);
        const its = place === "only" ? claude : claude.locator(`[data-account="${one.id}"]`);
        await expect(claude.locator(place === "only" ? '[data-account]:not([data-account="computer"])' : "[data-account]")).toHaveCount(place === "only" ? 0 : 2);
        await expect(its, `${state}, ${place}`).toContainText(shows);
        if (press) {
          await its.getByTestId("agents-account-menu").click();
          await page.getByTestId(press === "check" ? "agents-account-check" : "agents-account-take-off").click();
          if (press === "check") await expect(its.getByTestId("agents-account-checking")).toBeVisible();
          else await expect(isTakenOff ? its.getByTestId("agents-account-put-back") : its.getByRole("alert")).toBeVisible();
        }
        const stands = await claude.locator("[data-account]").evaluateAll((all, id) => {
          const block = all.find((each) => each.getAttribute("data-account") === id)!;
          const { left, right, top, bottom, height } = block.getBoundingClientRect();
          const out: string[] = [];
          for (const each of block.querySelectorAll("*")) {
            if (each.closest('.sr-only, [role="menu"]') || getComputedStyle(each).visibility !== "visible") continue;
            for (const node of each.childNodes) {
              if (node.nodeType !== Node.TEXT_NODE || !node.textContent!.trim()) continue;
              const words = each.getBoundingClientRect();
              if (words.top < top || words.bottom > bottom || words.left < left - 0.5 || words.right > right + 0.5) out.push(node.textContent!);
            }
          }
          return { height, out };
        }, place === "only" ? "computer" : one.id);
        if (stands.out.length > 0) loose.push(`${state}, ${place}: ${stands.out.join(" | ")}`);
        const isRefused = press === "takeOff" && !isTakenOff;
        if (!chat && !isRefused && stands.height !== ROW_HEIGHT) loose.push(`${state}, ${place}: ${stands.height} high`);
        if (press === "check") await expect(its.getByTestId("agents-account-checking")).toHaveCount(0);
        if (isTakenOff) await its.getByTestId("agents-account-put-back").click();
      }
    }
    expect(loose).toEqual([]);
  });
}

test("an ordinary address reads whole in the smallest window", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await openTheTab(page, "ko", [account("computer", "claude@example.com", NO_FIGURES), account("work", "claude-work@example.com", NO_FIGURES), account("team", "sam@team.example")]);
  expect((await clippedText(page)).filter((line) => !line.includes("/fixture/"))).toEqual([]);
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
  })).toBeGreaterThanOrEqual(12);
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
      await scroller.evaluate((one) => { one.scrollTop = 200; });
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
      expect(at, back).toBe(200);
    }
  });
}
