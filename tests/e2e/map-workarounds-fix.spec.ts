import { expect, test, type Page } from "@playwright/test";

import type { FixRecord, FixVerdict, PlaceId, WorkaroundPlace, WorkaroundReport } from "../../src/shared/lib/workarounds";
import { FIRST_RUN_STARTER_DISMISSED_KEY } from "../../src/features/first-run-starter/model/first-run-starter-dismiss";
import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime } from "./desktop-rail-arrival-harness";
import { fakeOperations, type PageFakes } from "./fake-operations";
import { answerWorkarounds, documentOfNode, endFixTurn, type FakeFix, fakeWorkarounds, listWorkaroundFixes, nodeOfDocument, serveFakeWorkarounds } from "./fake-workarounds-commands";
import { openMapOnApp, READY_AGENT } from "./map/open-map-on-app";
import { storefrontSampleFiles } from "./map/storefront-sample-files";
import { MAP_CHAT_DOOR } from "./map-chat-door";

/**
 * Criterion 7 of `docs/specs/2026-12-19-weeds-lens.md`, the recovery proof, with Rust's verdict as a
 * fixture: one press on Fix runs Atlas's brief in the fix's worktree, a fresh conversation runs the
 * check on the base and reports its line, and the lens shows the judgment. A held check shows
 * before → after and `checkHeld` while the map's count stays until merge, with `strip.fixed` in this
 * week's cell; after the merge the count steps down. A check that passes on the old code changes no
 * count. The agent is the fake's (`fake-workarounds-commands.ts`).
 */

test.use({ viewport: { width: 1512, height: 950 } });

/** What the map's last Flat frame drew for the lens: each count's figure, and the one it steps from. */
interface LensProbe {
  lens?: () => { counts: { id: string; text: string; from: string | null }[] } | null;
}

const MONDAYS = ["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"];
const FIX_ID = "atlas/fix-focusLater-cart";
const WORKTREE = "/app-data/fix-worktrees/vault-1a2b3c4d/fix-focusLater-cart";
const BASE = `${WORKTREE}-base`;
const CHECK = "src/cart/cart-focus.test.ts";
const BRIEF = "Fix the focus a frame later in the cart by changing what makes the wait necessary.";
const CHECK_BRIEF = `Run ${CHECK} here and in the fix's worktree.`;
const CHECK_LINE = `ATLAS-CHECK-RESULT {"check":"pnpm vitest run ${CHECK}","old":"fail","new":"pass"}`;

function place(id: PlaceId, count: number, rank: WorkaroundPlace["rank"]): WorkaroundPlace {
  const name = id.slice(id.indexOf(":") + 1).replace(/[^a-z0-9]+/gi, "-");
  const file = `src/${name}/index.ts`;
  return {
    id,
    conceptId: id.startsWith("concept:") ? id.slice("concept:".length) : null,
    folder: `src/${name}`,
    count,
    countEightWeeksAgo: null,
    rank,
    shapes: [{ shape: "focusLater", count, example: { shape: "focusLater", file, line: 12, text: "requestAnimationFrame(() => input.focus());" }, fixBranch: `atlas/fix-focusLater-${name}` }],
    files: [{ file, count }],
  };
}

function report(concepts: string[], fixedCount: number | null = null): WorkaroundReport {
  const counts = [37, fixedCount ?? 21, 14, 9, 6];
  const places = counts
    .map((count, index) => place(`concept:${concepts[index]!}`, count, null))
    .sort((a, b) => b.count - a.count)
    .map((entry, index) => ({ ...entry, rank: (index + 1) as WorkaroundPlace["rank"] }));
  const total = places.reduce((sum, entry) => sum + entry.count, 0);
  const weeks = MONDAYS.map((weekStart, index) => ({
    weekStart,
    commit: `c${index}`,
    total,
    byPlace: Object.fromEntries(places.map((entry) => [entry.id, entry.count])),
  }));
  return { status: "ready", total, filesCounted: 412, unreadable: 0, offMapTotal: 0, places, weeks, historyStart: null, head: "c11" };
}

/**
 * A sandboxed start as Rust hands it to the screen: the mode set before the brief. The page reads
 * no agent name, so the fake's ready agent stands in for one Atlas starts sandboxed (Claude now;
 * Codex's start stays off until its approvals are proven).
 */
const SANDBOXED_START = { sessionMeta: null, mode: "workspace-write" };

function fixOf(verdict: FixVerdict, agentStart: FakeFix["agentStart"] = SANDBOXED_START): FakeFix {
  const branch = "atlas/fix-focusLater-cart";
  return {
    started: { fixId: branch, branch, worktree: WORKTREE, baseCommit: "c11", brief: BRIEF },
    prepared: { fixId: branch, baseWorktree: BASE, worktree: WORKTREE, checkFiles: [CHECK], brief: CHECK_BRIEF, leftOut: [] },
    verdict,
    checkLine: CHECK_LINE,
    agentStart,
  };
}

/** The figure the canvas last drew for a place's concept. */
const drawnFigure = (page: Page, placeId: PlaceId) =>
  page.evaluate((id) => (window.__atlasMap as LensProbe | undefined)?.lens?.()?.counts.find((count) => count.id === id)?.text ?? null, nodeOfDocument(placeId.slice("concept:".length)));

const drawnCapabilities = (page: Page) =>
  page.evaluate(() => (window.__atlasMap?.nodes() ?? []).filter((node) => node.kind === "capability").map((node) => node.id).sort());

/** Opens the map with an agent ready, counts, opens the lens and selects the place a fix takes on. */
async function openOnPlace(page: Page, verdict: FixVerdict, agentStart?: FakeFix["agentStart"], over: Partial<FakeFix> = {}, operations: PageFakes = {}) {
  await installDesktopRailRuntime(page, storefrontSampleFiles(), READY_AGENT, { replaceFixture: true });
  await page.addInitScript((key) => window.sessionStorage.setItem(key, "1"), FIRST_RUN_STARTER_DISMISSED_KEY);
  await serveFakeWorkarounds(page, { ...fixOf(verdict, agentStart), ...over });
  await fakeOperations(page, operations);
  await openMapOnApp(page, "/en/topology/?guides=off&e2e=1");
  await expect.poll(async () => (await drawnCapabilities(page)).length, { timeout: 30_000 }).toBeGreaterThan(5);
  // The places are the sample's first five capabilities by id; the fix takes on the second.
  const concepts = (await drawnCapabilities(page)).slice(0, 5).map(documentOfNode);
  const placeId: PlaceId = `concept:${concepts[1]!}`;
  await answerWorkarounds(page, report(concepts));
  await page.keyboard.press("w");
  await expect(page.getByTestId("workarounds-lens")).toBeVisible();
  // `2`: the place with 21, second after the one with 37.
  await page.keyboard.press("2");
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText("21");
  return { placeId, concepts };
}

const row = (page: Page, placeId: PlaceId) => page.locator(`[data-testid="workarounds-row"][data-place="${placeId}"]`);

test("a held check shows before and after, keeps the count until merge, then steps it down once", async ({ page }) => {
  const fixed: FixVerdict = {
    kind: "fixed",
    before: 21,
    after: 9,
    removed: [{ shape: "focusLater", file: "src/capabilities-account-closure/index.ts", line: 12, text: "requestAnimationFrame(() => input.focus());" }],
    check: `pnpm vitest run ${CHECK}`,
  };
  const { placeId, concepts } = await openOnPlace(page, fixed);

  await page.getByTestId("workarounds-fix-press").click();
  await expect(page.getByTestId("workarounds-result-fixed")).toBeVisible({ timeout: 20_000 });

  // Atlas's brief went to a session in the fix's worktree, the check's to a fresh one on the base.
  const fake = await fakeWorkarounds(page);
  expect(fake.prompts).toEqual([
    { cwd: WORKTREE, text: BRIEF },
    { cwd: BASE, text: CHECK_BRIEF },
  ]);
  expect(fake.judged).toEqual([CHECK_LINE]);
  // Each conversation moved from the gated read-only mode to the sandbox's before the brief, so its
  // commands run without a card and nothing says they will ask.
  const opened = (cwd: string) => fake.acp.filter((request) => request.cwd === cwd);
  for (const cwd of [WORKTREE, BASE]) {
    expect(opened(cwd)).toEqual([
      { cwd, method: "session/new", detail: null },
      { cwd, method: "session/set_mode", detail: "read-only" },
      { cwd, method: "session/set_mode", detail: "workspace-write" },
      { cwd, method: "session/prompt", detail: null },
    ]);
  }
  await expect(page.locator('[data-notice="fix-commands-ask"]')).toHaveCount(0);

  await expect(page.getByTestId("workarounds-before-after")).toHaveText(/21\s*→\s*9/);
  await expect(page.getByTestId("workarounds-result-fixed")).toContainText(`pnpm vitest run ${CHECK} failed on the old code and passed on the new.`);
  // The count stays the checkout's until the branch merges; this week's cell says what waits.
  await expect(row(page, placeId)).toContainText("21");
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText("21");
  await expect(page.getByTestId("workarounds-week-fixed")).toBeVisible();
  await expect.poll(() => drawnFigure(page, placeId)).toBe("21");

  // The person merges the branch; Git lists it merged and the checkout counts 12 fewer.
  const record: FixRecord = { fixId: "atlas/fix-focusLater-cart", branch: "atlas/fix-focusLater-cart", worktree: WORKTREE, placeId, shape: "focusLater", state: "merged", verdict: fixed };
  await listWorkaroundFixes(page, [record]);
  await answerWorkarounds(page, report(concepts, 9));
  // The chip, not `W`: the fix's conversation still holds the keyboard.
  await page.getByTestId("workarounds-chip").click();
  await expect(page.getByTestId("workarounds-lens")).toHaveCount(0);
  await page.keyboard.press("w");
  await expect(row(page, placeId)).toContainText("9");
  await page.locator(`[data-testid="workarounds-row"][data-place="${placeId}"]`).click();
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText("9");
  await expect(page.getByTestId("workarounds-result-merged")).toBeVisible();
  await expect
    // The canvas draws the place's figure as 9 once the step from 21 lands.
    .poll(() => drawnFigure(page, placeId))
    .toBe("9");

  const commands = await page.evaluate(() => (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls.map((call) => call.command));
  expect(commands.filter((command) => /^vault_edit_/.test(command)), `nothing written in ${DESKTOP_VAULT_ROOT}`).toEqual([]);
});

const HELD: FixVerdict = { kind: "fixed", before: 21, after: 9, removed: [], check: `pnpm vitest run ${CHECK}` };

/** Every sentence the lens says for the place's fix, from now on, as the person could read it. */
async function verdictsSaid(page: Page) {
  await page.evaluate(() => {
    const said: string[] = [];
    (window as unknown as { __verdictsSaid: string[] }).__verdictsSaid = said;
    const read = () => {
      const now = document.querySelector('[data-testid^="workarounds-result-"], [data-testid^="workarounds-run-"]');
      const words = now ? `${now.getAttribute("data-testid")}${now.getAttribute("data-kind") ? `:${now.getAttribute("data-kind")}` : ""}` : "";
      if (words && said.at(-1) !== words) said.push(words);
    };
    new MutationObserver(read).observe(document.body, { childList: true, subtree: true, attributes: true });
    read();
  });
  return () => page.evaluate(() => (window as unknown as { __verdictsSaid: string[] }).__verdictsSaid);
}

test("a check pressed again is judged by its own run, never by the end of the one before", async ({ page }) => {
  await openOnPlace(page, HELD, undefined, { silentChecks: 1 });
  await page.getByTestId("workarounds-fix-press").click();
  await expect(page.getByTestId("workarounds-result-not-run")).toBeVisible({ timeout: 20_000 });

  const said = await verdictsSaid(page);
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByTestId("workarounds-result-fixed")).toBeVisible({ timeout: 20_000 });
  expect(await said()).toEqual(["workarounds-result-not-run", "workarounds-run-checking", "workarounds-result-fixed"]);
  const fake = await fakeWorkarounds(page);
  expect(fake.judged).toEqual([null, CHECK_LINE]);
  expect(fake.prompts.map(({ cwd }) => cwd), "one press is one paid run").toEqual([WORKTREE, BASE, BASE]);
});

test("the list says which place is being fixed, and then that its fix is not merged yet", async ({ page }) => {
  const { placeId } = await openOnPlace(page, HELD, undefined, { holdsFixTurn: true });
  const mark = row(page, placeId).getByTestId("workarounds-row-fix");
  await expect(mark).toHaveCount(0);
  await page.getByTestId("workarounds-fix-press").click();
  await expect(mark).toHaveText("Being fixed", { timeout: 20_000 });
  // Whatever place the person looks at next, the list still says where an agent is at work.
  await page.getByTestId("workarounds-row").first().click();
  await expect(page.getByTestId("workarounds-inspector-count")).toHaveText("37");
  await expect(mark).toHaveText("Being fixed");
  // The turn itself starts once the panel has come in; ended before that, it would end nothing.
  await expect(fixChat(page)).toHaveAttribute("data-acp-status", "thinking");
  await endFixTurn(page);
  await expect(mark).toHaveText("Fixed, not merged yet", { timeout: 20_000 });
  await expect(page.getByTestId("workarounds-row-fix")).toHaveCount(1);
});

test("a check that ended offers no conversation, since its folder went with it", async ({ page }) => {
  const { placeId } = await openOnPlace(page, HELD, undefined, { silentChecks: 1 });
  // A fix of an earlier app session: Git lists it, and no conversation of it is held.
  await listWorkaroundFixes(page, [{ fixId: FIX_ID, branch: FIX_ID, worktree: WORKTREE, placeId, shape: "focusLater", state: "open", verdict: null }]);
  await page.getByTestId("workarounds-chip").click();
  await expect(page.getByTestId("workarounds-lens")).toHaveCount(0);
  await page.keyboard.press("w");
  await row(page, placeId).click();
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.locator(`[data-kept-agent-seat^="fix:checking:"]`)).toContainText("Looked at the check.", { timeout: 20_000 });
  await expect(page.getByTestId("workarounds-result-not-run")).toBeVisible();
  await page.getByTestId("analysis-workbench-close").click();
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  await expect(page.getByTestId("workarounds-open-conversation")).toHaveCount(0);
});

test("a check that passes on the old code too counts nothing; an agent Atlas cannot sandbox asks for each command", async ({ page }) => {
  const { placeId } = await openOnPlace(page, { kind: "checkPassesOld", check: `pnpm vitest run ${CHECK}` }, null);
  await page.getByTestId("workarounds-fix-press").click();
  const notCounted = page.getByTestId("workarounds-result-not-counted");
  await expect(notCounted).toHaveAttribute("data-kind", "checkPassesOld", { timeout: 20_000 });
  await expect(notCounted).toContainText(`pnpm vitest run ${CHECK} passes on the old code too`);
  await expect(row(page, placeId)).toContainText("21");
  await expect(page.getByTestId("workarounds-week-fixed")).toHaveCount(0);
  await expect(page.getByTestId("workarounds-chip")).toHaveText(/87 workarounds/);
  // No sandbox start: the gated read-only mode stands, so each command asks.
  const modes = (await fakeWorkarounds(page)).acp.filter((request) => request.method === "session/set_mode");
  expect(modes.map((request) => request.detail)).toEqual(["read-only", "read-only"]);
});

for (const width of [1040, 1280, 1440, 1512]) {
  test(`with the conversation open at ${width}, the bar, the list, a place and its weeks stand clear of each other`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await openOnPlace(page, { kind: "worktreeGone" });
    await page.keyboard.press("Escape");
    await page.getByTestId(MAP_CHAT_DOOR).click();
    await expect(page.locator('[data-agent-panel-open="true"]').first()).toBeAttached();
    const clear = () => page.evaluate(() => {
      const shown = [
        ...document.querySelectorAll('[data-testid="map-command-bar"], [data-testid="map-command-bar"] :is(button, a), [data-testid="workarounds-chip"], [data-testid="workarounds-lens-panel"], [data-testid="workarounds-inspector"], [data-testid="workarounds-lens"] [data-map-fit-obstacle="bottom"]'),
      ].map((part) => ({ name: part.getAttribute("data-testid") ?? (part.closest('[data-testid="map-command-bar"]') ? "bar button" : "weeks"), part, box: part.getBoundingClientRect() })).filter(({ box }) => box.width > 0);
      const crossed = shown.flatMap((a, at) => shown.slice(at + 1).filter((b) =>
        !a.part.contains(b.part) &&
        a.box.left < b.box.right - 1 && b.box.left < a.box.right - 1 && a.box.top < b.box.bottom - 1 && b.box.top < a.box.bottom - 1,
      ).map((b) => `${a.name} over ${b.name}`));
      const narrow = shown.filter(({ name, box }) => name === "weeks" && box.width < 240).map(({ box }) => `weeks ${Math.round(box.width)}px`);
      return [...crossed, ...narrow];
    });
    await expect.poll(clear).toEqual([]);
    await page.getByTestId("workarounds-row").nth(1).click();
    await expect(page.getByTestId("workarounds-inspector")).toBeVisible();
    await expect.poll(clear).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("workarounds-lens-panel")).toBeVisible();
  });
}

const ANSWER = "Changed what made the wait necessary and added a check.";
const FOLLOW_UP = "Also say which file the check is in";
/** The panel of the fix's own conversation where a person can see it, not its check's nor one behind the map. */
const fixChat = (page: Page) => page.locator(`[data-kept-agent-seat="fix:fixing:${FIX_ID}"]:not([hidden] *) [data-testid="acp-chat-panel"]`);
const NOT_COUNTED: FixVerdict = { kind: "checkPassesOld", check: `pnpm vitest run ${CHECK}` };

/** A fix at work in the open dock, with the person half way through their next sentence. */
async function typeWhileItWorks(page: Page, verdict: FixVerdict) {
  await openOnPlace(page, verdict, undefined, {
    holdsFixTurn: true,
    ...(verdict.kind === "noCheck" ? { prepared: { ...fixOf(verdict).prepared, checkFiles: [] } } : {}),
  });
  await page.getByTestId("workarounds-fix-press").click();
  const chat = fixChat(page);
  await expect(chat).toHaveAttribute("data-acp-status", "thinking");
  await chat.getByRole("textbox").click();
  await page.keyboard.type(FOLLOW_UP);
  return chat;
}

for (const verdict of [NOT_COUNTED, { kind: "noCheck" }] satisfies FixVerdict[]) {
  test(`a fix's conversation keeps its place, its answer and the words being typed when its turn ends (${verdict.kind})`, async ({ page }) => {
    const chat = await typeWhileItWorks(page, verdict);
    await endFixTurn(page);
    await expect(page.getByTestId("workarounds-result-not-counted")).toBeVisible({ timeout: 20_000 });
    await expect(chat).toContainText(ANSWER);
    await expect(chat.getByRole("textbox")).toHaveValue(FOLLOW_UP);
    await expect(chat.getByRole("textbox")).toBeFocused();
    expect((await fakeWorkarounds(page)).prompts.map(({ cwd }) => cwd)).toEqual(verdict.kind === "noCheck" ? [WORKTREE] : [WORKTREE, BASE]);
  });
}

test("a fix's conversation that was closed opens again from its result, with its answer and its half sentence", async ({ page }) => {
  const chat = await typeWhileItWorks(page, NOT_COUNTED);
  await endFixTurn(page);
  await expect(page.getByTestId("workarounds-result-not-counted")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("analysis-workbench-close").click();
  await expect(chat).toBeHidden();

  await page.getByTestId("workarounds-open-conversation").click();
  await expect(chat).toContainText(ANSWER);
  await expect(chat.getByRole("textbox")).toHaveValue(FOLLOW_UP);

  // Sent, it is work on the fix again, and its end is checked again.
  await chat.getByTestId("acp-chat-send").click();
  await expect(page.getByTestId("workarounds-run-working")).toBeVisible();
  await endFixTurn(page);
  await expect(page.getByTestId("workarounds-result-not-counted")).toBeVisible({ timeout: 20_000 });
  await expect(chat).toContainText(FOLLOW_UP);
  expect((await fakeWorkarounds(page)).prompts.map(({ cwd }) => cwd)).toEqual([WORKTREE, BASE, WORKTREE, BASE]);
});

test("a request pressed on the map takes the dock from a fix, whose door still leads back", async ({ page }) => {
  const chat = await typeWhileItWorks(page, NOT_COUNTED);
  await page.getByTestId("topology-concept-search").click();
  const search = page.getByRole("dialog").filter({ has: page.getByTestId("global-search-list") });
  await search.getByRole("combobox").fill("zzmissing");
  await page.getByTestId("global-search-ask-agent").click();
  const own = page.locator('[data-kept-agent-seat^="map:"] [data-testid="acp-chat-panel"]');
  await expect(own.getByRole("textbox")).toHaveValue(/zzmissing/);
  await expect(chat).toHaveCount(0);

  await page.getByText("Show the running fix").click();
  await expect(chat.getByRole("textbox")).toHaveValue(FOLLOW_UP);
  await page.getByTestId("analysis-workbench-close").click();
  await expect(chat).toBeHidden();
  // The status gives its place to the inspector while the lens shows one.
  await page.getByTestId("workarounds-chip").click();
  await page.getByTestId("agent-activity-status-trigger").click();
  await page.getByTestId("agent-activity-open-work").click();
  await expect(chat.getByRole("textbox"), "the status speaks of the fix at work, not of the map's own conversation").toHaveValue(FOLLOW_UP);
});

const NONE_LOST = { paths: [], more: 0 };
const LONG_BRANCH = "atlas/fix-lintOff-capabilities-agent-session-monitor";

for (const [name, folder] of [
  ["Atlas's own folders", "/fix-lintOff-capabilities-agent-session-monitor/fix-e872f4733a9d"],
  ["a folder name wider than the panel", "/fix-lintOff-capabilities-agent-session-monitor-and-its-permission-cards"],
] as const) {
  test(`the question before a fix is deleted stands inside the panel and names its folder: ${name}`, async ({ page }) => {
    const worktree = `/Users/person/Library/Application Support/ontology-atlas/fix-worktrees/full-66fc3cda${folder}`;
    const fix = fixOf({ kind: "noCheck" });
    await openOnPlace(page, { kind: "noCheck" }, undefined, {
      started: { ...fix.started, fixId: LONG_BRANCH, branch: LONG_BRANCH, worktree },
      prepared: { ...fix.prepared, fixId: LONG_BRANCH, worktree, checkFiles: [] },
    }, {
      fix_worktree_delete: {
        offer: () => ({ shown: { stands: "whole", worktree, commits: [{ sha: "862ce2b0f1", subject: `fix: ${LONG_BRANCH}` }], moreCommits: 0, unnamedCommits: 0, uncommitted: { paths: ["extra.txt"], more: 0 }, leftOut: NONE_LOST, ignored: NONE_LOST, checked: NONE_LOST, deleted: 0 } }),
        press: () => [{ kind: "done", did: "whole" }],
      },
    });
    await page.getByTestId("workarounds-fix-press").click();
    await page.getByTestId("workarounds-discard").click();
    const yes = page.getByTestId("workarounds-confirm-yes");
    await expect(yes).toBeVisible();

    const past = await page.getByTestId("workarounds-inspector").evaluate((panel) => {
      const { right } = panel.getBoundingClientRect();
      const pad = Number.parseFloat(getComputedStyle(panel.querySelector("header")!).paddingRight);
      return [...panel.querySelectorAll("header ~ * *")]
        .filter((element) => element.getBoundingClientRect().right > right - pad + 0.5)
        .map((element) => element.textContent?.slice(0, 60));
    });
    expect(past, "nothing reaches into the panel's right margin").toEqual([]);
    const path = page.getByTestId("workarounds-path");
    await expect(path).toHaveText(folder.split("/").at(-1)!);
    await expect(path).toHaveAttribute("title", worktree);
  });
}
