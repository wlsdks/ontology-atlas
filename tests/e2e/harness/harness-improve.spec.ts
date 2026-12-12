import { expect, test, type Page } from "@playwright/test";

import type {
  HarnessImproveProposal,
  HarnessImproveState,
} from "../../../src/shared/lib/harness-improve/tauri-harness-improve";
import {
  HARNESS_SOURCE_ROOT,
  installHarnessRuntime,
  installUnboundHarnessRuntime,
  mountHarnessVault,
} from "../harness-tab-fixture";
import en from "../../../messages/en/harnessImprove.json" with { type: "json" };
import ko from "../../../messages/ko/harnessImprove.json" with { type: "json" };

/**
 * **Harness › Improve against a faked bridge.**
 *
 * The page talks to Rust only through `harness_improve_*` commands and one re-read event, so the
 * bridge here is a small state machine with the same answers: Keep moves a proposal into the kept
 * table, Undo puts it back, Dismiss moves it into What this read and Restore brings it back. Every
 * command the page sends is logged, so the spec can say what the page asked for and what it never did.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 11, 9);

function proposal(kind: HarnessImproveProposal["kind"], file: string, overrides: Partial<HarnessImproveProposal> = {}): HarnessImproveProposal {
  return {
    kind,
    triggerAtMs: NOW - 4 * DAY_MS,
    netShare: 0.1,
    cost: { tokens: 900_000, minutes: null, share: 0.1 },
    problem: {
      count: 4,
      total: 11,
      sessions: 3,
      messages: 21,
      calls: 115,
      contextTokens: 334_000,
      sizeChars: 48_210,
      tool: "WebFetch",
      minutes: 14,
      longestMinutes: 6,
    },
    evidence: [{ session8: "3f2a9c01", atMs: NOW - 2 * DAY_MS, agent: null, figure: 41_000 }],
    learning: null,
    file,
    bytesAdded: 132,
    ...overrides,
  };
}

const OFFERED = [
  proposal("longSession", "atlas-long-session.md"),
  proposal("bigOutput", "atlas-big-output.md", { learning: { count: 1, total: 3, afterAtMs: NOW - DAY_MS } }),
];

function stateWith(overrides: Partial<HarnessImproveState> = {}): HarnessImproveState {
  return {
    status: { kind: "checked", done: 0, total: 0, checkedAtMs: NOW - 3_600_000 },
    noticeShown: true,
    managed: false,
    proposals: OFFERED,
    moreCount: 0,
    badgeCount: OFFERED.length,
    notices: [],
    weekly: {
      rows: [
        {
          kind: "longSession",
          startingPoint: 38_000,
          weeks: [
            { weekAtMs: NOW - 9 * DAY_MS, value: 36_000 },
            { weekAtMs: NOW - 2 * DAY_MS, value: null },
          ],
          ticks: [],
        },
      ],
      startingSessions: 12,
      weekSessions: [9, 0],
      thisWeekEarly: true,
    },
    kept: [],
    loadedBytes: 11_480,
    load: { indexBytes: 2_310, indexLines: 24, instructionBytes: 9_170, codexBytes: null },
    changeBytes: null,
    deltaBytes: null,
    read: {
      sessions: 42,
      subagents: 17,
      waitingSessions: 0,
      waitingSubagents: 0,
      skippedLongCommands: 0,
      fromAtMs: NOW - 28 * DAY_MS,
      toAtMs: NOW - 3_600_000,
      folders: ["~/.claude/projects/-Users-probe-storefront"],
      notes: 6,
      memoryPath: "~/.claude/projects/-Users-probe-storefront/memory",
      enabled: true,
      retention: "d120",
      interval: "h6",
      dismissed: [],
    },
    memoryFolders: [],
    partial: [],
    ...overrides,
  };
}

interface BridgeOptions {
  state: HarnessImproveState;
  /** Keep answers this refusal instead of writing. */
  refuseKeep?: string;
  /** What Undo and Restore can bring back; the two first proposals unless given. */
  offered?: HarnessImproveProposal[];
}

/** Layers the Improve commands over the harness runtime; installed after it, so it wraps its invoke. */
async function installImproveBridge(page: Page, options: BridgeOptions): Promise<void> {
  await page.addInitScript(({ state: initial, refuseKeep, offered }: BridgeOptions & { offered: HarnessImproveProposal[] }) => {
    type Internals = {
      transformCallback(callback: (event: unknown) => void): number;
      invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
    };
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const innerTransform = internals.transformCallback.bind(internals);
    const callbacks = new Map<number, (event: unknown) => void>();
    const listeners: number[] = [];
    const calls: { command: string; args: Record<string, unknown> }[] = [];
    let state = structuredClone(initial);
    const active = new Set(state.proposals.map((each) => each.kind));
    const sync = () => {
      state.proposals = offered.filter((each) => active.has(each.kind));
      state.badgeCount = state.proposals.length;
    };

    internals.transformCallback = (callback) => {
      const id = innerTransform(callback);
      callbacks.set(id, callback);
      return id;
    };
    (window as unknown as { __improve: unknown }).__improve = {
      calls,
      /** Replaces what the next read answers and sends the re-read signal, as Rust does after a check. */
      changed(next: typeof initial) {
        state = structuredClone(next);
        for (const id of listeners) callbacks.get(id)?.({ event: "harness-improve-changed", id, payload: { repoKey: "repo" } });
      },
    };

    internals.invoke = (command, args = {}) => {
      calls.push({ command, args });
      if (command === "plugin:event|listen" && args.event === "harness-improve-changed") {
        listeners.push(Number(args.handler));
        return Promise.resolve(Number(args.handler));
      }
      if (!command.startsWith("harness_improve_")) return inner(command, args);
      const kind = args.kind as (typeof offered)[number]["kind"];
      switch (command) {
        case "harness_improve_state":
          return Promise.resolve(structuredClone(state));
        case "harness_improve_notice_shown":
          state.noticeShown = true;
          return Promise.resolve(null);
        case "harness_improve_check_now":
          return Promise.resolve(null);
        case "harness_improve_keep": {
          if (refuseKeep) return Promise.reject(refuseKeep);
          const file = offered.find((each) => each.kind === kind)!.file;
          const row = { keepId: `keep-${kind}`, atMs: Date.now(), kind, file, before: 31_000, after: null, watching: 0, verdict: null, edited: false };
          active.delete(kind);
          state.kept.push(row);
          sync();
          return Promise.resolve(row);
        }
        case "harness_improve_undo": {
          const row = state.kept.find((each) => each.keepId === args.keepId);
          if (!row) return Promise.reject("undoChanged");
          state.kept = state.kept.filter((each) => each !== row);
          active.add(row.kind);
          sync();
          return Promise.resolve(null);
        }
        case "harness_improve_dismiss":
          active.delete(kind);
          state.read.dismissed.push({ kind, mode: args.mode as "notNow" | "never", atMs: Date.now(), bar: null });
          sync();
          return Promise.resolve(null);
        case "harness_improve_restore":
          state.read.dismissed = state.read.dismissed.filter((each) => each.kind !== kind);
          active.add(kind);
          sync();
          return Promise.resolve(null);
        case "harness_improve_set_enabled":
          state.read.enabled = Boolean(args.enabled);
          return Promise.resolve(null);
        case "harness_improve_set_interval":
          state.read.interval = args.interval as typeof state.read.interval;
          return Promise.resolve(null);
        default:
          return Promise.reject(new Error(`unstubbed command: ${command}`));
      }
    };
  }, { ...options, offered: options.offered ?? OFFERED });
}

const calls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __improve: { calls: { command: string; args: Record<string, unknown> }[] } }).__improve.calls);

const improveCalls = async (page: Page, command: string) =>
  (await calls(page)).filter((call) => call.command === `harness_improve_${command}`);

const proposals = (page: Page) => page.getByTestId("harness-improve-proposal");

async function openImprove(page: Page, options: BridgeOptions, locale: "ko" | "en" = "ko"): Promise<void> {
  await installImproveBridge(page, options);
  await mountHarnessVault(page);
  await page.goto(`/${locale}/architecture/?view=improve`);
  await expect(page.getByTestId("harness-improve")).toHaveAttribute("data-load", "ready", { timeout: 30_000 });
}

test.describe("harness improve", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 949 });
  });

  test("before the first check Improve shows the notice, Check now and what a check looks for, and reports the notice once", async ({ page }) => {
    await installHarnessRuntime(page);
    await openImprove(page, {
      state: stateWith({ status: { kind: "never", done: 0, total: 0, checkedAtMs: null }, noticeShown: false, proposals: [] }),
    });
    const improve = page.getByTestId("harness-improve");
    await expect(improve.getByTestId("harness-improve-before")).toBeVisible();
    // Drawn once, inside the not-checked block: the page draws no second copy above it.
    await expect(page.getByTestId("harness-improve-notice")).toHaveCount(1);
    await expect(improve.getByTestId("harness-improve-before").getByTestId("harness-improve-notice")).toBeVisible();
    await expect(improve.getByTestId("harness-improve-looks-for").locator("li")).toHaveCount(7);
    await expect(improve.getByTestId("harness-improve-since")).toHaveAttribute("data-state", "before");
    await expect.poll(async () => (await improveCalls(page, "notice_shown")).length).toBe(1);
    expect((await improveCalls(page, "notice_shown"))[0]!.args).toEqual({ repoRoot: HARNESS_SOURCE_ROOT });

    await improve.getByTestId("harness-improve-check-now").click();
    await expect.poll(async () => (await improveCalls(page, "check_now")).length).toBe(1);
  });

  test("a check that has just ended reads as just now, never as a time ahead", async ({ page }) => {
    await installHarnessRuntime(page);
    await openImprove(page, { state: stateWith() });
    const now = await page.evaluate(() => Date.now());
    await page.evaluate(
      (next) => (window as unknown as { __improve: { changed(state: unknown): void } }).__improve.changed(next),
      stateWith({ status: { kind: "checked", done: 0, total: 0, checkedAtMs: now + 20_000 } }),
    );
    const status = page.getByTestId("harness-improve-status");
    await expect(status).toContainText("방금 점검");
    await expect(status).not.toContainText("후");
  });

  test("sessions still running take a second line under the status, which stays one line at 1512", async ({ page }) => {
    await installHarnessRuntime(page);
    await openImprove(page, { state: stateWith() });
    const now = await page.evaluate(() => Date.now());
    const base = stateWith();
    await page.evaluate(
      (next) => (window as unknown as { __improve: { changed(state: unknown): void } }).__improve.changed(next),
      stateWith({
        status: { kind: "checked", done: 0, total: 0, checkedAtMs: now },
        read: { ...base.read, sessions: 3, subagents: 87, waitingSessions: 3 },
      }),
    );
    const status = page.getByTestId("harness-improve-status");
    await expect(status).toHaveText("방금 점검 · 세션 3개 읽음");
    await expect(page.getByTestId("harness-improve-waiting")).toHaveText("아직 진행 중인 세션 3개는 끝나고 30분 뒤에 읽어요");
    const words = status.locator("[data-state-dot] > span").last();
    const lines = await words.evaluate((element) => {
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
      return Math.round(element.getBoundingClientRect().height / lineHeight);
    });
    expect(lines).toBe(1);
  });

  test("Keep writes in the app's language, the kept table follows, and Undo puts it back", async ({ page }) => {
    await installHarnessRuntime(page);
    await openImprove(page, { state: stateWith() });
    await expect(proposals(page)).toHaveCount(2);
    await expect(page.getByTestId("harness-improve-kept-empty")).toBeVisible();

    await proposals(page).first().getByTestId("harness-improve-keep").click();
    await expect(page.getByTestId("harness-improve-kept-line")).toContainText("atlas-long-session.md");
    expect((await improveCalls(page, "keep"))[0]!.args).toEqual({ repoRoot: HARNESS_SOURCE_ROOT, kind: "longSession", locale: "ko" });
    await expect(page.getByTestId("harness-improve-kept-row")).toHaveCount(1);
    await expect(page.getByTestId("harness-improve-watching")).toBeVisible();
    // The kept proposal keeps its place above the one still offered.
    await expect(proposals(page).first()).toHaveAttribute("data-outcome", "kept");

    await page.getByTestId("harness-improve-undo").click();
    await expect(page.getByTestId("harness-improve-undone-line")).toContainText("atlas-long-session.md");
    expect((await improveCalls(page, "undo"))[0]!.args).toEqual({ repoRoot: HARNESS_SOURCE_ROOT, keepId: "keep-longSession" });
    await expect(page.getByTestId("harness-improve-kept-row")).toHaveCount(0);
  });

  const SHARED_MACHINE = [
    proposal("waitTurns", "atlas-wait-turns.md", {
      netShare: 0.2,
      cost: { tokens: 24_700_000, minutes: null, share: 0.22 },
      problem: { ...proposal("waitTurns", "").problem, turns: 123, largest: 61 },
      evidence: [{ session8: "7c19e0b2", atMs: NOW - 2 * DAY_MS, agent: null, figure: 61 }],
    }),
    proposal("overlap", "atlas-overlap.md", {
      netShare: 0.09,
      cost: { tokens: null, minutes: 46.5, share: 0.09 },
      problem: { ...proposal("overlap", "").problem, peak: 10 },
      evidence: [{ session8: "5e71c2aa", atMs: NOW - 2 * DAY_MS, agent: null, figure: 12.5, atOnce: 10 }],
    }),
  ];

  for (const [locale, catalogue] of [["ko", ko], ["en", en]] as const) {
    test(`Keep writes each shared-machine note from the ${locale} catalogue, Undo puts it back, and Since you started judges it`, async ({ page }) => {
      await installHarnessRuntime(page);
      await openImprove(page, { state: stateWith({ proposals: SHARED_MACHINE, badgeCount: 2 }), offered: SHARED_MACHINE }, locale);
      await expect(proposals(page)).toHaveCount(2);

      for (const [index, kind, rule, file] of [
        [0, "waitTurns", catalogue.rules.waitForNotice, "atlas-wait-turns.md"],
        [1, "overlap", catalogue.rules.takeTurns, "atlas-overlap.md"],
      ] as const) {
        const card = proposals(page).nth(index);
        if ((await card.getAttribute("data-open")) !== "true") await card.getByTestId("harness-improve-proposal-toggle").click();
        await expect(card.getByTestId("harness-improve-preview-note")).toContainText(`name: ${rule.name}`);
        await expect(card.getByTestId("harness-improve-preview-note")).toContainText(rule.body.slice(0, 40));
        await expect(card.getByTestId("harness-improve-preview-index")).toContainText(`- [${rule.name}](${file}) — ${rule.description}`);
        await card.getByTestId("harness-improve-keep").click();
        await expect(card.getByTestId("harness-improve-kept-line")).toContainText(file);
        expect((await improveCalls(page, "keep")).at(-1)!.args).toEqual({ repoRoot: HARNESS_SOURCE_ROOT, kind, locale });
        await card.getByTestId("harness-improve-undo").click();
        await expect(card.getByTestId("harness-improve-undone-line")).toContainText(file);
        expect((await improveCalls(page, "undo")).at(-1)!.args).toEqual({ repoRoot: HARNESS_SOURCE_ROOT, keepId: `keep-${kind}` });
      }

      // A later check: both kept, one judged, and each kind's figure row week by week.
      const judged = stateWith({
        proposals: [],
        badgeCount: 0,
        kept: [
          { keepId: "keep-waitTurns", atMs: NOW - 20 * DAY_MS, kind: "waitTurns", file: "atlas-wait-turns.md", before: 24, after: 6, watching: null, verdict: { kind: "helped", low: 14, high: 31, sessions: 15 }, edited: false },
          { keepId: "keep-overlap", atMs: NOW - 3 * DAY_MS, kind: "overlap", file: "atlas-overlap.md", before: 7.5, after: null, watching: 4, verdict: null, edited: false },
        ],
        weekly: {
          rows: (["waitTurns", "overlap"] as const).map((kind) => ({
            kind,
            startingPoint: kind === "waitTurns" ? 24 : 7.5,
            weeks: [
              { weekAtMs: NOW - 23 * DAY_MS, value: kind === "waitTurns" ? 22 : 8 },
              { weekAtMs: NOW - 16 * DAY_MS, value: kind === "waitTurns" ? 9 : 6 },
              { weekAtMs: NOW - 9 * DAY_MS, value: kind === "waitTurns" ? 6 : 5 },
              { weekAtMs: NOW - 2 * DAY_MS, value: null },
            ],
            ticks: [{ atMs: kind === "waitTurns" ? NOW - 20 * DAY_MS : NOW - 3 * DAY_MS, kind }],
          })),
          startingSessions: 11,
          weekSessions: [8, 10, 9, 0],
          thisWeekEarly: true,
        },
      });
      await page.evaluate((next) => (window as unknown as { __improve: { changed(state: unknown): void } }).__improve.changed(next), judged);
      const weekly = page.getByTestId("harness-improve-weekly");
      await expect(weekly).toContainText(catalogue.figures.waitTurns.name);
      await expect(weekly).toContainText(catalogue.figures.overlap.name);
      const waitRow = page.locator('[data-testid="harness-improve-kept-row"][data-kind="waitTurns"]');
      await expect(waitRow.getByTestId("harness-improve-verdict")).toHaveText(catalogue.verdict.helped);
      await expect(page.locator('[data-testid="harness-improve-kept-row"][data-kind="overlap"]').getByTestId("harness-improve-watching")).toBeVisible();
    });
  }

  for (const width of [1040, 1512]) {
    for (const [locale, catalogue] of [["en", en], ["ko", ko]] as const) {
      test(`the overlap proposal and its shared-machine (i) fit at ${width} in ${locale}, and Escape hands focus back`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await installHarnessRuntime(page);
        await openImprove(page, { state: stateWith({ proposals: [SHARED_MACHINE[1]!], badgeCount: 1 }), offered: SHARED_MACHINE }, locale);
        const card = proposals(page).first();
        await expect(card).toHaveAttribute("data-open", "true");
        await expect(card.getByTestId("harness-improve-overlap-limit")).toContainText(catalogue.kinds.overlap.limit);
        await card.getByTestId("harness-improve-evidence-toggle").click();
        const evidence = card.getByTestId("harness-improve-evidence");
        await expect(evidence.getByRole("columnheader").last()).toHaveText(catalogue.evidence.colPeak);
        expect(await card.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

        const hint = card.getByTestId("harness-improve-info-shared-machine");
        const button = hint.getByRole("button");
        const tooltip = hint.getByRole("tooltip");
        await button.hover();
        await expect(tooltip).toHaveCSS("opacity", "1");
        await expect(tooltip).toContainText(catalogue.info.sharedMachine.title);
        await expect(tooltip).toContainText(catalogue.info.sharedMachine.cannotSee);
        await tooltip.evaluate((panel) => panel.scrollIntoView({ block: "nearest" }));
        // Every corner of the panel is the panel itself: inside the window and covered by nothing.
        const fits = await tooltip.evaluate((panel) => {
          const box = panel.getBoundingClientRect();
          const inset = 4;
          const corners = [
            [box.left + inset, box.top + inset],
            [box.right - inset, box.top + inset],
            [box.left + inset, box.bottom - inset],
            [box.right - inset, box.bottom - inset],
          ] as const;
          const inside = box.left >= 0 && box.right <= window.innerWidth && box.top >= 0 && box.bottom <= window.innerHeight;
          const covered = corners.filter(([x, y]) => !panel.contains(document.elementFromPoint(x, y))).length;
          return { inside, covered };
        });
        expect(fits).toEqual({ inside: true, covered: 0 });
        await page.screenshot({ path: testInfo.outputPath(`overlap-popover-${width}-${locale}.png`) });

        await button.focus();
        await page.keyboard.press("Escape");
        await expect(tooltip).toHaveCSS("opacity", "0");
        await expect(button).toBeFocused();
      });
    }
  }

  test("a refused Keep says why and leaves the proposal to keep later", async ({ page }) => {
    await installHarnessRuntime(page);
    await openImprove(page, { state: stateWith(), refuseKeep: "changedSince" });
    await proposals(page).first().getByTestId("harness-improve-keep").click();
    await expect(page.getByRole("alert")).toContainText("atlas-long-session.md");
    await expect(proposals(page)).toHaveCount(2);
    await expect(proposals(page).first().getByTestId("harness-improve-keep")).toBeEnabled();
    await expect(page.getByTestId("harness-improve-kept-row")).toHaveCount(0);
  });

  test("Dismiss asks once, and Restore in What this read brings the proposal back", async ({ page }) => {
    await installHarnessRuntime(page);
    await openImprove(page, { state: stateWith() });

    await proposals(page).nth(1).getByTestId("harness-improve-proposal-toggle").click();
    await proposals(page).nth(1).getByTestId("harness-improve-dismiss").click();
    await expect(page.getByTestId("harness-improve-dismiss-choice")).toContainText("storefront");
    await page.getByTestId("harness-improve-not-now").click();
    await expect(proposals(page)).toHaveCount(1);
    expect((await improveCalls(page, "dismiss"))[0]!.args).toEqual({ repoRoot: HARNESS_SOURCE_ROOT, kind: "bigOutput", mode: "notNow" });

    const dismissed = page.getByTestId("harness-improve-dismissed");
    await expect(dismissed.locator('[data-kind="bigOutput"]')).toBeVisible();
    await dismissed.getByTestId("harness-improve-restore").click();
    await expect(proposals(page)).toHaveCount(2);
    await expect(page.getByTestId("harness-improve-dismissed")).toHaveCount(0);
  });

  test("a check's end only re-reads the page: no toast, alert or notification", async ({ page }) => {
    await installHarnessRuntime(page);
    const checking = stateWith({ status: { kind: "checking", done: 3, total: 9, checkedAtMs: null }, proposals: [] });
    await openImprove(page, { state: checking });
    await expect(page.getByTestId("harness-improve-status")).toHaveAttribute("data-status", "checking");
    await expect(proposals(page)).toHaveCount(0);

    await page.evaluate((next) => (window as unknown as { __improve: { changed(state: unknown): void } }).__improve.changed(next), stateWith());
    await expect(proposals(page)).toHaveCount(2);
    await expect(page.getByTestId("harness-improve-status")).toHaveAttribute("data-status", "checked");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".app-toast")).toHaveCount(0);
    expect((await calls(page)).filter((call) => /notification/.test(call.command))).toEqual([]);
  });

  test("the empty, partial, managed and Windows states each say what holds the page", async ({ page }) => {
    await installHarnessRuntime(page);
    await openImprove(page, { state: stateWith() });
    const change = (next: HarnessImproveState) =>
      page.evaluate((state) => (window as unknown as { __improve: { changed(state: unknown): void } }).__improve.changed(state), next);

    await change(stateWith({ proposals: [], read: { ...stateWith().read, sessions: 0, subagents: 0, notes: 0 } }));
    await expect(page.getByTestId("harness-improve-empty")).toContainText("~/.claude/projects/-Users-probe-storefront");

    await change(stateWith({ partial: ["denied", "unreadable"] }));
    await expect(page.getByTestId("harness-improve-info-read-panel").getByTestId("harness-improve-partial").locator("li")).toHaveCount(2);

    await change(stateWith({ managed: true }));
    await expect(page.getByTestId("harness-improve-managed")).toBeVisible();
    await expect(page.getByTestId("harness-improve-keep")).toHaveCount(0);
    await expect(page.getByTestId("harness-improve-copy")).toHaveCount(1);

    await change(stateWith({ status: { kind: "unsupported", done: 0, total: 0, checkedAtMs: null } }));
    await expect(page.getByTestId("harness-improve-status")).toHaveAttribute("data-status", "unsupported");
    await expect(proposals(page)).toHaveCount(0);
    await expect(page.getByTestId("harness-improve-check-now")).toHaveCount(0);
  });

  test("the interval and each explanation open from the keyboard, and Escape puts them away", async ({ page }) => {
    await installHarnessRuntime(page);
    await openImprove(page, { state: stateWith() });

    const trigger = page.getByTestId("harness-improve-interval");
    await trigger.focus();
    await page.keyboard.press("Enter");
    const panel = page.getByTestId("harness-improve-interval-panel");
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-interval="h6"]')).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect.poll(async () => (await improveCalls(page, "set_interval")).map((call) => call.args.interval)).toEqual(["h9"]);
    await expect(trigger).toHaveAttribute("data-interval", "h9");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();

    // A pick closes the popover; Check now stands outside it and closes it too.
    await trigger.click();
    await panel.locator('[data-interval="h12"]').click();
    await expect(panel).toBeHidden();
    await expect(trigger).toHaveAttribute("data-interval", "h12");
    await trigger.click();
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId("harness-improve-check-now")).toHaveCount(0);
    await page.getByTestId("harness-improve-check-now").click();
    await expect(panel).toBeHidden();
    await expect.poll(async () => (await improveCalls(page, "check_now")).length).toBe(1);

    // Each explanation sits behind the shared hint: focus shows it, Escape puts it away and keeps focus.
    for (const id of ["harness-improve-info-checks", "harness-improve-info-verdict", "harness-improve-info-read"]) {
      const hint = page.getByTestId(id);
      const button = hint.getByRole("button");
      const tooltip = hint.getByRole("tooltip");
      await expect(tooltip).toHaveCSS("opacity", "0");
      await button.focus();
      await expect(tooltip).toHaveCSS("opacity", "1");
      await expect(tooltip).toContainText(await page.getByTestId(`${id}-panel`).locator("p").first().innerText());
      await page.keyboard.press("Escape");
      await expect(tooltip).toHaveCSS("opacity", "0");
      await expect(button).toBeFocused();
    }
  });

  test("before a repository is connected the Improve address draws no tab bar and reads nothing", async ({ page }) => {
    await installUnboundHarnessRuntime(page);
    await installImproveBridge(page, { state: stateWith() });
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=improve");
    await expect(page.getByTestId("harness-connect-found")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("harness-views")).toHaveCount(0);
    await expect(page.getByRole("tab")).toHaveCount(0);
    expect(await improveCalls(page, "state")).toEqual([]);
  });
});
