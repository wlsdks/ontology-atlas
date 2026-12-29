import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Browser, Page } from "@playwright/test";

import type { Opened, SmallMap } from "../../../../src/shared/contract/projects-folder";
import type { AccountRow } from "../../../../src/shared/lib/agent-accounts/agent-accounts-link";
import type { LoadRead } from "../../../../src/shared/lib/work-status/tauri-work-status";
import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime } from "../../../../tests/e2e/desktop-rail-arrival-harness";
import { fakeOperations } from "../../../../tests/e2e/fake-operations";
import { seedFirstRunSeen } from "../../../../tests/e2e/first-run-seed";
import { HARNESS_SOURCE_ROOT, HARNESS_VAULT_ROOT, installHarnessRuntime, mountHarnessVault } from "../../../../tests/e2e/harness-tab-fixture";
import { installLibraryWorkHarness } from "../../../../tests/e2e/library-work-harness";
import { monitorWorld, type SampleSession } from "../../../../tests/e2e/monitor-sessions-fixture";
import { fakeProjectsFolder, smallMap } from "../../../../tests/e2e/projects-folder/projects-folder-fixture";
import { installWorkStatusBridge } from "../../../../tests/e2e/work-status-bridge";
import { navigateInApp, openFolderFromFirstRun } from "./app-fixtures";
import { appPage, CAPTURED_AT, settle, speakOf, type Clip } from "./app-page";
import { SHOP_ROOT } from "./shop-work";

type TileLocale = "en" | "ko";
type TileWords = Record<"refund" | "ship" | "search" | "question" | "part" | "why" | "asked" | "answered" | "work" | "own" | "browser" | "editor", string>;
/** Where the piece stands, read once the page has settled. */
type Piece = () => Promise<Clip>;
interface Shot { baseUrl: string; locale: TileLocale; words: TileWords }

const SAMPLES = path.resolve(import.meta.dirname, "../../../../samples");
const LIBRARY_ROOT = "/Users/probe/Ontology Atlas/launch";
const DEV = "/Users/dana/dev";
const GB = 1024 ** 3;
const TITLE_BAR = 44;
const HOUR_MS = 3_600_000;

const wordsOf = (locale: TileLocale): TileWords => JSON.parse(readFileSync(path.join(import.meta.dirname, `site-tile-words.${locale}.json`), "utf8")) as TileWords;

function shopNotes(locale: TileLocale): Record<string, string> {
  const root = path.join(SAMPLES, locale === "en" ? "storefront" : `storefront.${locale}`);
  return Object.fromEntries((readdirSync(root, { recursive: true }) as string[]).filter((file) => file.endsWith(".md")).map((file) => [file, readFileSync(path.join(root, file), "utf8")]));
}

/** The page's clock stands `beforeMs` before the picture, so what happens now has lasted that long in it. */
const clockAt = (page: Page, beforeMs: number) => page.context().clock.setFixedTime(new Date(CAPTURED_AT - beforeMs));

/** From the corner of the first to the corner of the last of the two selectors, with `air` around them. */
const from = (page: Page, first: string, last: string, air: Partial<Record<"left" | "top" | "right" | "bottom", number>> = {}): Piece => async () => {
  const [a, b] = await Promise.all([first, last].map(async (selector) => (await page.locator(selector).filter({ visible: true }).first().boundingBox())!));
  const { left = 0, top = 0, right = 0, bottom = 0 } = air;
  const [x, y] = [a!.x - left, a!.y - top];
  return { x, y, width: Math.max(a!.x + a!.width, b!.x + b!.width) + right - x, height: b!.y + b!.height + bottom - y };
};

/** Answers `command` with `answers[command]`, over the stand-ins installed before. */
const answering = (page: Page, answers: Record<string, unknown>) => page.addInitScript((said) => {
  type Invoke = (command: string, input?: unknown, options?: unknown) => Promise<unknown>;
  const shell = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
  const below = shell.invoke.bind(shell);
  shell.invoke = (command, input, options) => (Object.hasOwn(said, command) ? Promise.resolve(structuredClone(said[command])) : below(command, input, options));
}, answers);

async function shopApp(page: Page, { locale }: Shot, more: Record<string, string> = {}) {
  speakOf(page, [[DESKTOP_VAULT_ROOT, SHOP_ROOT]]);
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, vaultPick: DESKTOP_VAULT_ROOT, folders: { [DESKTOP_VAULT_ROOT]: { ...shopNotes(locale), ...more } } });
}

const programs = (...kinds: [tool: "agent" | "node" | "rust" | "other", count: number, gb: number, cores: number][]) => ({
  memoryBytes: kinds.reduce((sum, [, , gb]) => sum + gb * GB, 0), cpuCores: kinds.reduce((sum, [, , , cores]) => sum + cores, 0), stepCpuCores: null,
  groups: kinds.map(([tool, count, gb, cpuCores]) => ({ tool, count, memoryBytes: gb * GB, cpuCores })),
});

/** Files of the fixture that the shop does not have; one given no text is not there. */
const NOT_THE_SHOPS = Object.fromEntries([
  "src/AGENTS.md", "api/AGENTS.md", ".claude/rules/forbidden.md", ".claude/rules/cart.md", ".claude/rules/a-very-long-outside-domain-mapping-identity.md", ".claude/skills/po-pass/SKILL.md", ".agents/skills/po-pass/SKILL.md",
  ".claude/agents/chief.md", ".agents/agents/chief.md", ".claude/hooks/block-unsafe-git.sh", ".codex/hooks/block-unsafe-git.sh", ".codex/config.toml", ".codex/hooks.json", ".cursorignore", ".geminiignore", ".claude/settings.json",
].map((file) => [file, undefined])) as unknown as Record<string, string>;

/** What the shop tells its agents, long enough to weigh what such files weigh. */
function shopRules(locale: TileLocale): Record<string, string> {
  const note = (name: string) => shopNotes(locale)[`capabilities/${name}.md`]!.split("---").slice(2).join("---").trim();
  const scoped = (folder: string, ...names: string[]) => ["---", "paths:", `  - "${folder}/**"`, "---", "", ...names.map(note), ""].join("\n");
  return {
    "AGENTS.md": `# Shop\n\n${["order-placement", "checkout", "cart", "stock-tracking"].map(note).join("\n\n")}\n`,
    ".claude/rules/refunds.md": scoped("src/orders", "refund", "refund-review"),
    ".claude/rules/shipping.md": scoped("src/shipping", "shipping-fee"),
  };
}

const TILES = {
  "needs-you": { window: { width: 1100, height: 800 }, async show(page, shot) {
    const { words, locale } = shot;
    const asks = `${shopNotes(locale)["capabilities/refund.md"]!.trimEnd()}\n\n- ${words.question}\n`;
    await shopApp(page, shot, { "capabilities/refund.md": asks });
    const samples: SampleSession[] = [{ branch: "feat/refund-order-number", pid: 502, name: words.refund, state: "waitingApproval", terminal: null, steps: [{ words: ["node", "scripts/send-mail.mjs"], startedAgoS: 100, endedAgoS: null }] }];
    const world = monitorWorld(CAPTURED_AT, samples, SHOP_ROOT);
    await installWorkStatusBridge(page, world.rows, world.activity, { over: true, root: SHOP_ROOT, sessions: world.sessions });
    await answering(page, { for_you_rows: { kept: [], documents: [], questions: [{ slug: "capabilities/refund", line: asks.trimEnd().split("\n").length, statement: words.question, name: words.part, domain: null }] }, for_you_row_count: 1 });
    await openFolderFromFirstRun(page, locale);
    await page.getByTestId("app-nav-rail-item-forYou").click();
    await page.getByTestId("for-you-row").nth(1).waitFor();
    return from(page, '[data-testid="for-you-group-stopped"]', '[data-testid="for-you-row"][data-row-kind="question"]', { left: 8, top: 12, right: 8, bottom: 12 });
  } },
  "this-computer": { window: { width: 1420, height: 800 }, async show(page, { words, locale }) {
    const samples: SampleSession[] = [
      { branch: "fix/free-shipping", pid: 501, name: words.ship, terminal: null, steps: [{ words: ["pnpm", "test"], startedAgoS: 40, endedAgoS: null }] },
      { branch: "feat/order-search", pid: 503, name: words.search, terminal: null, steps: [{ words: ["pnpm", "build"], startedAgoS: 20, endedAgoS: null }] },
    ];
    const world = monitorWorld(CAPTURED_AT, samples, SHOP_ROOT);
    const load: LoadRead = {
      status: "read", weights: [], ports: [],
      sessions: { 501: programs(["node", 8, 2.1, 2.4], ["agent", 1, 0.6, 0.2]), 503: programs(["node", 5, 1.4, 1.1], ["agent", 1, 0.5, 0.1]) },
      mac: { memoryUsedBytes: 21 * GB, memoryTotalBytes: 36 * GB, pressure: "normal", cpuCores: 5.2, coreCount: 12, gpuPercent: 8, loadAverage1: 4.6 },
      outsidePrograms: { programs: [{ name: words.browser, app: null, plain: null, count: 12, memoryBytes: 3.2 * GB, cpuCores: 0.4 }, { name: words.editor, app: null, plain: null, count: 6, memoryBytes: 1.8 * GB, cpuCores: 0.2 }], rest: null, agents: [] },
    };
    await seedFirstRunSeen(page);
    await installWorkStatusBridge(page, world.rows, world.activity, { root: SHOP_ROOT, sessions: world.sessions, load });
    await page.goto(`/${locale}/work-status/`);
    await page.getByTestId("work-status-choose").click();
    await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid="work-worktrees"]')?.getAttribute("title") ?? ""));
    await page.getByTestId("app-nav-rail-item-thisComputer").click();
    await page.getByTestId("computer-column").first().waitFor();
    // The bars, and under them the line that names each session by its number; a narrower window names one alone.
    return async () => {
      const [screen, glance] = await Promise.all(["this-computer", "computer-glance"].map(async (id) => (await page.getByTestId(id).boundingBox())!));
      return { x: screen!.x, y: screen!.y + TITLE_BAR, width: screen!.width, height: glance!.y + 50 - screen!.y - TITLE_BAR };
    };
  } },
  moru: { window: { width: 1336, height: 540 }, async show(page, { words, locale }) {
    speakOf(page, [[LIBRARY_ROOT, SHOP_ROOT]]);
    await seedFirstRunSeen(page);
    const harness = await installLibraryWorkHarness(page, { askBeforeEveryWrite: false, files: shopNotes(locale) });
    const file = (name: string) => ({ path: `capabilities/${name}.md`, change: "modified", heldBack: null });
    await page.addInitScript((files) => {
      type Invoke = (command: string, input?: { conversationId?: string }) => Promise<unknown>;
      const shell = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; __wrote?: boolean };
      const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
      shell.__TAURI_INTERNALS__.invoke = async (command, input, ...more) => (command === "agent_undo_changes"
        ? { conversationId: input?.conversationId, groups: shell.__wrote ? [{ id: "1-1", turn: 1, undone: false, undoUnfinished: false, mayHoldOthers: false, files }] : [], unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] }
        : below(command, input, ...more));
    }, [file("shipping-fee"), file("coupon-redeem")]);
    await openFolderFromFirstRun(page, locale);
    await page.getByTestId("moru").click();
    const panel = page.getByTestId("agent-talk-panel").filter({ visible: true });
    await clockAt(page, 48_000);
    await panel.getByRole("textbox").fill(words.asked);
    await page.getByTestId("talk-send").click();
    for (const name of ["shipping-fee", "coupon-redeem"]) {
      await harness.tool(page, { toolCallId: name, title: "mcp__atlas-vault__patch_concept", kind: "edit", status: "completed", rawInput: { slug: `capabilities/${name}` } });
    }
    await page.evaluate(() => { (window as unknown as { __wrote: boolean }).__wrote = true; });
    await panel.getByText("capabilities/coupon-redeem").first().waitFor();
    await clockAt(page, 0);
    // The panel reads how long the turn takes once a second.
    await page.waitForTimeout(1_500);
    await harness.answer(page, words.answered);
    await page.getByTestId("agent-undo-changes").waitFor();
    await page.getByTestId("talk-next-steps-done").click();
    return from(page, "[data-agent-dock-surface]", '[data-testid="agent-undo-changes"]', { bottom: 12 });
  } },
  harness: { window: { width: 1040, height: 800 }, async show(page, { locale }) {
    speakOf(page, [[HARNESS_VAULT_ROOT, `${SHOP_ROOT}/atlas`], [HARNESS_SOURCE_ROOT, SHOP_ROOT]]);
    await installHarnessRuntime(page, { sourceOverrides: { ...NOT_THE_SHOPS, ...shopRules(locale) } });
    await mountHarnessVault(page);
    await navigateInApp(page, `/${locale}/architecture/?view=context`);
    await page.getByTestId("harness-items").waitFor();
    return from(page, "[data-harness-columns]", '[data-harness-group="rules"]', { top: 12, bottom: 12, left: 10, right: 10 });
  } },
  accounts: { window: { width: 1040, height: 800 }, async show(page, shot) {
    const { locale, words } = shot;
    await shopApp(page, shot);
    const limit = (percent: number, hours: number) => ({ percent, resetsAt: CAPTURED_AT + hours * HOUR_MS });
    const account = (id: string, name: string, address: string, five: number, week: number, opensNewTasks: boolean): AccountRow => ({
      id, name, address, folder: id === "computer" ? null : `/Users/dana/.claude-${id}`, shellDecides: false, isSignedOut: false, folderIsThere: true, opensNewTasks, usedIn: [],
      usage: { is: "figures", fiveHour: limit(five, 2), weekly: limit(week, 76), readAt: CAPTURED_AT - 60_000 },
    });
    const accounts = [account("computer", words.work, "dana@shop.example", 62, 38, false), account("own", words.own, "dana@mail.example", 14, 9, true)];
    await answering(page, { agent_accounts_list: { is: "done", value: { accounts, chosen: null } }, acp_detect_runtimes: [{ id: "claude-acp", cliPath: "/opt/homebrew/bin/claude", state: "ready" }] });
    await page.addInitScript((addresses) => {
      type Invoke = (command: string, input?: { account?: string }) => Promise<unknown>;
      const shell = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
      const below = shell.invoke.bind(shell);
      shell.invoke = async (command, input, ...more) => (command === "agent_sign_in"
        ? { is: "program", path: "/opt/homebrew/bin/claude", version: "2.1.330", signIn: { is: "signedIn", address: addresses[input?.account ?? "own"] ?? null }, before: null, sameAs: null }
        : below(command, input, ...more));
    }, { computer: "dana@shop.example", own: "dana@mail.example" } as Record<string, string>);
    await openFolderFromFirstRun(page, locale);
    await navigateInApp(page, `/${locale}/agents/?tab=agents`);
    await page.getByTestId("agents-account-menu").nth(1).waitFor();
    return from(page, '[role="radiogroup"]', '[role="radiogroup"]', { left: 24, top: 40, right: 24, bottom: 12 });
  } },
  projects: { window: { width: 1040, height: 720 }, async show(page, { words, locale }) {
    speakOf(page, [[LIBRARY_ROOT, SHOP_ROOT]]);
    await seedFirstRunSeen(page);
    const harness = await installLibraryWorkHarness(page, { files: shopNotes(locale) });
    const maps: Record<string, SmallMap> = Object.fromEntries(Object.entries({
      "shop-api": [5, 3, 4], shop: [9, 6, 4, 7], "shop-admin": [6, 2, 5], blog: [3, 2], "docs-site": [4, 2, 3], "warehouse-app": [7, 4], "mail-worker": [2], "price-sync": [3, 1], "store-kiosk": [4, 4, 1], "returns-desk": [3, 5], "coupon-tool": [2, 2], "stock-bot": [3], "review-site": [5, 2], "gift-cards": [2, 3],
    }).map(([name, sizes]) => [name, smallMap(sizes)]));
    const opened: Opened = { folder: DEV, projects: Object.keys(maps).map((name) => ({ name, path: `${DEV}/${name}`, above: "", isGone: false })), moved: [], new: [], isLooking: false, isKept: true };
    await fakeProjectsFolder(page, { picks: [{ folder: SHOP_ROOT }], looks: [{ kind: "whole" }], opened });
    await fakeOperations(page, { projects_folder_map: ({ path: at }) => ({ map: `${at}/atlas`, small: maps[path.basename(at)] ?? null }) });
    await openFolderFromFirstRun(page, locale);
    await page.getByTestId("moru").click();
    const panel = page.getByTestId("agent-talk-panel").filter({ visible: true });
    await panel.getByRole("textbox").fill(words.refund);
    await page.getByTestId("talk-send").click();
    await harness.ask(page, { toolCallId: "one", title: words.why, kind: "execute", status: "pending", rawInput: { command: "node scripts/send-mail.mjs refund --to test@shop.example" } });
    await page.getByTestId("talk-permission-card").waitFor();
    await page.getByTestId("all-projects-crumb").click();
    await page.locator("[data-small-map=drawn]").nth(13).waitFor();
    const third = from(page, '[data-testid="all-projects-project"]', '[data-testid="all-projects-project"] >> nth=2', { bottom: 4 });
    return async () => {
      const [cells, headline] = [await third(), (await page.getByTestId("all-projects-headline").boundingBox())!];
      return { ...cells, y: headline.y - 16, height: cells.y + cells.height - headline.y + 16 };
    };
  } },
} satisfies Record<string, { window: { width: number; height: number }; show: (page: Page, shot: Shot) => Promise<Piece> }>;

export type SiteTile = keyof typeof TILES;
export const SITE_TILES = Object.keys(TILES) as SiteTile[];

/** One small piece of the built app at `baseUrl` as a picture of that piece alone. */
export async function shootSiteTile(browser: Browser, name: SiteTile, shot: Omit<Shot, "words">): Promise<Buffer> {
  const { window, show } = TILES[name];
  const page = await appPage(browser, { baseUrl: shot.baseUrl, locale: shot.locale, scale: 2, window });
  try {
    const piece = await show(page, { ...shot, words: wordsOf(shot.locale) });
    await settle(page);
    return await page.screenshot({ clip: await piece() });
  } finally {
    await page.context().close();
  }
}
