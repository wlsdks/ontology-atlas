import path from "node:path";

import type { Page } from "@playwright/test";

import type { WorkYear } from "../../../../src/shared/contract/agent-harness";
import type { Opened, SmallMap } from "../../../../src/shared/contract/projects-folder";
import type { SavedRulesVersion } from "../../../../src/shared/contract/new-tasks";
import type { AccountRow } from "../../../../src/shared/lib/agent-accounts/agent-accounts-link";
import type { LoadRead } from "../../../../src/shared/lib/work-status/tauri-work-status";
import { fakeOperations } from "../../../../tests/e2e/fake-operations";
import { seedFirstRunSeen } from "../../../../tests/e2e/first-run-seed";
import { HARNESS_SOURCE_ROOT, HARNESS_VAULT_ROOT, installHarnessRuntime, mountHarnessVault } from "../../../../tests/e2e/harness-tab-fixture";
import { installLibraryWorkHarness } from "../../../../tests/e2e/library-work-harness";
import { monitorWorld, type SampleSession } from "../../../../tests/e2e/monitor-sessions-fixture";
import { READY_CLAUDE } from "../../../../tests/e2e/map/open-map-on-app";
import { fakeProjectsFolder, smallMap } from "../../../../tests/e2e/projects-folder/projects-folder-fixture";
import { installWorkStatusBridge } from "../../../../tests/e2e/work-status-bridge";
import { WORK_YEARS } from "../../../../tests/e2e/work-year-fixture";
import { rulesOnDisk } from "../../../../tests/helpers/saved-rules-on-disk";
import { askServeProgram } from "../../../design/look/source-text-program.mjs";
import { navigateInApp, openFolderFromFirstRun } from "./app-fixtures";
import { CAPTURED_AT, speakOf } from "./app-page";
import { SHOP_MAC, SHOP_ROOT, shopWork } from "./shop-work";
import { installShop, offerHand, shopNotes, type SiteShot, type SiteWindow } from "./site-shop";

/** The windows of the website's Overview that show the person, the agents and this computer. */

const LIBRARY_ROOT = "/Users/probe/Ontology Atlas/launch";
const DEV = "/Users/dana/dev";
const GB = 1024 ** 3;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** The page's clock stands `beforeMs` before the picture, so what happens now has lasted that long in it. */
const clockAt = (page: Page, beforeMs: number) => page.context().clock.setFixedTime(new Date(CAPTURED_AT - beforeMs));

/** Answers `command` with `answers[command]`, over the stand-ins installed before. */
const answering = (page: Page, answers: Record<string, unknown>) => page.addInitScript((said) => {
  type Invoke = (command: string, input?: unknown, options?: unknown) => Promise<unknown>;
  const shell = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
  const below = shell.invoke.bind(shell);
  shell.invoke = (command, input, options) => (Object.hasOwn(said, command) ? Promise.resolve(structuredClone(said[command])) : below(command, input, options));
}, answers);

const programs = (...kinds: [tool: "agent" | "node" | "rust" | "other", count: number, gb: number, cores: number][]) => ({
  memoryBytes: kinds.reduce((sum, [, , gb]) => sum + gb * GB, 0), cpuCores: kinds.reduce((sum, [, , , cores]) => sum + cores, 0), stepCpuCores: null,
  groups: kinds.map(([tool, count, gb, cpuCores]) => ({ tool, count, memoryBytes: gb * GB, cpuCores })),
});

/** The refund agent that waits for an answer, and a question of the shop's own notes. */
async function openNeedsYou(page: Page, { locale, words }: SiteShot) {
  const slug = "capabilities/refund";
  const asks = `${shopNotes(locale)[`${slug}.md`]!.trimEnd()}\n\n- ${words.question}\n`;
  await installShop(page, locale, { [`${slug}.md`]: asks }, READY_CLAUDE);
  const work = shopWork(locale, words.shop, CAPTURED_AT);
  await installWorkStatusBridge(page, work.rows, work.activity, { ...work.options, over: true });
  // The app's own Rust code finds the question and hands over its document.
  const read = await askServeProgram({ command: "for_you_rows_in_texts", notes: [[slug, asks]], locale, answered: [] });
  if (!("ok" in read)) throw new Error(`the note that asks could not be read: ${read.error}`);
  await answering(page, { for_you_rows: read.ok, for_you_row_count: 1 });
  await openFolderFromFirstRun(page, locale);
  await page.getByTestId("app-nav-rail-item-forYou").click();
  await page.getByTestId("for-you-row").nth(1).waitFor();
}

/** The two tasks that run, and what they use of this Mac. */
async function openThisComputer(page: Page, { words, locale }: SiteShot) {
  const samples: SampleSession[] = [
    { branch: "feat/order-search", pid: 503, name: words.shop.search, terminal: null, steps: [{ words: ["pnpm", "vitest", "run", "src/orders"], startedAgoS: 38, endedAgoS: null }] },
    { branch: "feat/low-stock", pid: 504, name: words.shop.stock, terminal: null, steps: [{ words: ["rg", "-n", "stock", "src"], startedAgoS: 6, endedAgoS: null }] },
  ];
  const world = monitorWorld(CAPTURED_AT, samples, SHOP_ROOT);
  const load: LoadRead = {
    status: "read", weights: [], ports: [],
    sessions: { 503: programs(["node", 8, 2.1, 2.4], ["agent", 1, 0.6, 0.2]), 504: programs(["other", 5, 1.4, 1.1], ["agent", 1, 0.5, 0.1]) },
    mac: SHOP_MAC,
    outsidePrograms: { programs: [{ name: words.browser, app: null, plain: null, count: 12, memoryBytes: 3.2 * GB, cpuCores: 0.4 }, { name: words.editor, app: null, plain: null, count: 6, memoryBytes: 1.8 * GB, cpuCores: 0.2 }], rest: null, agents: [] },
  };
  await seedFirstRunSeen(page);
  await installWorkStatusBridge(page, world.rows, world.activity, { root: SHOP_ROOT, sessions: world.sessions, load });
  await page.goto(`/${locale}/work-status/`);
  await page.getByTestId("work-status-choose").click();
  await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid="work-worktrees"]')?.getAttribute("title") ?? ""));
  await page.getByTestId("app-nav-rail-item-thisComputer").click();
  await page.getByTestId("computer-column").first().waitFor();
}

/** Moru's conversation after it wrote two of the shop's notes. */
async function openMoru(page: Page, { words, locale }: SiteShot) {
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
}

/** Three rule versions of the shop: Opus reads the newest, Sonnet the one before. */
async function openRuleVersions(page: Page, { locale }: SiteShot) {
  speakOf(page, [[HARNESS_VAULT_ROOT, `${SHOP_ROOT}/atlas`], [HARNESS_SOURCE_ROOT, SHOP_ROOT]]);
  const saved = (number: number, days: number, ...models: string[]): SavedRulesVersion => ({ number, savedAtMs: CAPTURED_AT - days * DAY_MS, canBeRead: true, usualOf: models, answeredFor: [], inUseBy: null });
  await installHarnessRuntime(page);
  await fakeOperations(page, rulesOnDisk({ versions: [saved(3, 1, "opus"), saved(2, 9, "sonnet"), saved(1, 23)], next: 4, folder: { kind: "same-as", number: 3 }, canBeUsedHere: true }).fakes);
  await mountHarnessVault(page);
  await navigateInApp(page, `/${locale}/architecture/?view=versions`);
}

async function openAccounts(page: Page, { locale, words }: SiteShot) {
  await installShop(page, locale);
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
}

/** The apps an agent may use, on a Mac that allowed it. */
async function openHand(page: Page, { locale, words }: SiteShot) {
  const { reminders, notes, calendar, settings } = words.apps;
  const picked = (id: string, name: string) => ({ id, name, permission: "allowed" as const, last: null, needsOwnYes: false });
  const other = (id: string, name: string, shutFor: "system-settings" | null = null) => ({ id, name, isPicked: false, shutFor, runsCode: false });
  await installShop(page, locale);
  await offerHand(page, [picked("com.apple.reminders", reminders), picked("com.apple.Notes", notes)]);
  await fakeOperations(page, {
    hand_app_icon: () => ({ png: null }),
    hand_apps: () => ({ open: [other("com.apple.iCal", calendar), other("com.apple.mail", "Mail")], others: [other("com.apple.systempreferences", settings, "system-settings")], more: 0 }),
  });
  await openFolderFromFirstRun(page, locale);
  await page.getByTestId("app-nav-rail-item-atlasHand").click();
}

/** The fixture's year without its last week, which holds the day after the picture alone. */
function shopYear(): WorkYear {
  const { days, weeks, ...year } = WORK_YEARS.full;
  const lastDate = new Date(CAPTURED_AT).toISOString().slice(0, 10);
  return { ...year, lastDate, days: days.filter(({ date }) => date <= lastDate), weeks: weeks.filter(({ firstDate }) => firstDate <= lastDate), sessionsCheckedAt: `${lastDate}T01:00:00.000Z` };
}

async function openConstellation(page: Page, { locale }: SiteShot) {
  await installShop(page, locale);
  await fakeOperations(page, { agent_work_year: shopYear });
  await openFolderFromFirstRun(page, locale);
  await page.getByTestId("app-nav-rail-item-myConstellation").click();
  await page.getByTestId("abilities").waitFor();
}

async function openProjects(page: Page, { words, locale }: SiteShot) {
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
  await panel.getByRole("textbox").fill(words.shop.refund);
  await page.getByTestId("talk-send").click();
  await harness.ask(page, { toolCallId: "one", title: words.shop.refundWhy, kind: "execute", status: "pending", rawInput: { command: "node scripts/send-mail.mjs refund --to test@shop.example" } });
  await page.getByTestId("talk-permission-card").waitFor();
  await page.getByTestId("all-projects-crumb").click();
  await page.locator("[data-small-map=drawn]").nth(13).waitFor();
}

export const SITE_SCREENS = {
  needsYou: { size: { width: 1057, height: 700 }, open: openNeedsYou },
  thisComputer: { size: { width: 1057, height: 800 }, open: openThisComputer },
  moru: { size: { width: 1336, height: 640 }, open: openMoru },
  ruleVersions: { size: { width: 1072, height: 700 }, open: openRuleVersions },
  accounts: { size: { width: 1088, height: 640 }, open: openAccounts },
  atlasHand: { size: { width: 1057, height: 860 }, open: openHand },
  constellation: { size: { width: 1057, height: 900 }, open: openConstellation },
  projects: { size: { width: 1040, height: 720 }, open: openProjects },
} satisfies Record<string, SiteWindow>;
