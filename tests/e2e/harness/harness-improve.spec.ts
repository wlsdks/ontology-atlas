import { expect, test, type Page } from "@playwright/test";

import type {
  HarnessImproveProposal,
  HarnessImproveState,
} from "../../../src/shared/lib/harness-improve/tauri-harness-improve";
import {
  HARNESS_SOURCE_ROOT,
  installHarnessRuntime,
  mountHarnessVault,
} from "../harness-tab-fixture";
import { expectHarnessListFirst } from "../pages-fold/narrow-page";
import { setTextSize, SMALLEST_WINDOW, TEXT_SIZES, wordsBrokenInside } from "../page-fit";
import { waitForAnimationsDone } from "../settle";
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

/** Every kind's share of the week, as a check reports it: the two offered past the bar, five below it. */
const MEASURED: HarnessImproveState["measured"] = [
  { kind: "longSession", share: 0.1, unit: "tokens" },
  { kind: "bigOutput", share: 0.1, unit: "tokens" },
  { kind: "repeatCommand", share: 0.003, unit: "minutes" },
  { kind: "wideSubagent", share: 0.014, unit: "tokens" },
  { kind: "longCall", share: 0.012, unit: "minutes" },
  { kind: "waitTurns", share: 0.011, unit: "tokens" },
  { kind: "overlap", share: 0.004, unit: "minutes" },
];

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
    chosenFolderMissing: false,
    partial: [],
    measured: MEASURED,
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
          const row = { keepId: `keep-${kind}`, atMs: Date.now(), kind, file, before: 31_000, beforeSessions: 12, after: null, watching: 0, verdict: null, edited: false, bytesAdded: 132 };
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
const changed = (page: Page, next: HarnessImproveState) =>
  page.evaluate((state) => (window as unknown as { __improve: { changed(state: unknown): void } }).__improve.changed(state), next);


async function openImprove(page: Page, options: BridgeOptions, locale: "ko" | "en" = "ko"): Promise<void> {
  await installImproveBridge(page, options);
  await mountHarnessVault(page);
  await page.goto(`/${locale}/architecture/?view=improve`);
  await expect(page.getByTestId("harness-improve")).toHaveAttribute("data-load", "ready", { timeout: 30_000 });
}

test.describe("harness improve", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  for (const width of [1040, 1440]) {
    test(`the overlap detail and its shared-machine (i) fit at ${width}, and Escape hands focus back`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const overlap = proposal("overlap", "atlas-overlap.md", { cost: { tokens: null, minutes: 46.5, share: 0.09 }, problem: { ...proposal("overlap", "").problem, peak: 10 } });
      await installHarnessRuntime(page);
      await openImprove(page, { state: stateWith({ proposals: [overlap], badgeCount: 1 }), offered: [overlap] }, "en");
      const detail = page.getByTestId("harness-improve-detail");
      await expect(detail.getByTestId("harness-improve-overlap-limit")).toContainText(en.kinds.overlap.limit);
      await expect(detail.getByTestId("harness-improve-evidence").getByRole("columnheader").last()).toHaveText(en.evidence.colPeak);
      expect(await detail.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      const hint = detail.getByTestId("harness-improve-info-shared-machine");
      const button = hint.getByRole("button");
      const tooltip = hint.getByRole("tooltip");
      await button.focus();
      await expect(tooltip).toHaveCSS("opacity", "1");
      await tooltip.evaluate((panel) => panel.scrollIntoView({ block: "nearest" }));
      const inside = await tooltip.evaluate((panel) => {
        const box = panel.getBoundingClientRect();
        return box.left >= 0 && box.right <= window.innerWidth;
      });
      expect(inside).toBe(true);
      await page.keyboard.press("Escape");
      await expect(tooltip).toHaveCSS("opacity", "0");
      await expect(button).toBeFocused();
    });
  }

  test("Skip asks once, and Restore in what the last check read brings the proposal back", async ({ page }) => {
    await installHarnessRuntime(page);
    await openImprove(page, { state: stateWith() });
    await proposals(page).nth(1).click();
    await page.getByTestId("harness-improve-dismiss").click();
    await expect(page.getByTestId("harness-improve-dismiss-choice")).toContainText("storefront");
    await page.getByTestId("harness-improve-not-now").click();
    await expect(proposals(page)).toHaveCount(1);
    expect((await improveCalls(page, "dismiss"))[0]!.args).toEqual({ repoRoot: HARNESS_SOURCE_ROOT, kind: "bigOutput", mode: "notNow" });
    const dismissed = page.getByTestId("harness-improve-dismissed");
    await expect(dismissed.locator('[data-kind="bigOutput"]')).toBeVisible();
    await dismissed.getByTestId("harness-improve-restore").click();
    await expect(proposals(page)).toHaveCount(2);
  });

  test("Auto check in the header picks an interval or turns the check off", async ({ page }) => {
    await installHarnessRuntime(page);
    await openImprove(page, { state: stateWith() });
    const trigger = page.getByTestId("harness-improve-interval");
    await trigger.click();
    await page.getByRole("option", { name: "12시간마다" }).click();
    await expect.poll(async () => (await improveCalls(page, "set_interval")).map((call) => call.args.interval)).toEqual(["h12"]);
    await trigger.click();
    await page.getByRole("option", { name: ko.header.off }).click();
    await expect.poll(async () => (await improveCalls(page, "set_enabled")).map((call) => call.args.enabled)).toEqual([false]);
    await page.getByTestId("harness-improve-check-now").click();
    await expect.poll(async () => (await improveCalls(page, "check_now")).length).toBe(1);
  });

  const LARGEST = {
    wide: proposal("wideSubagent", "atlas-wide-subagent.md", {
      cost: { tokens: 90_000_000, minutes: null, share: 0.39 },
      problem: { ...proposal("wideSubagent", "").problem, count: 135, calls: 2_983, limit: 80 },
      evidence: [
        { session8: "3f2a9c01", atMs: NOW - 2 * DAY_MS, agent: "general-purpose", figure: 2_983 },
        { session8: "9b0d77e4", atMs: NOW - 3 * DAY_MS, agent: "Explore", figure: 412 },
      ],
    }),
    long: proposal("longSession", "atlas-long-session.md", { problem: { ...proposal("longSession", "").problem, limit: 150_000 } }),
    repeat: proposal("repeatCommand", "atlas-repeat-command.md", { cost: { tokens: null, minutes: 14, share: 0.06 } }),
  };

  for (const width of [1440, 1040]) {
    test(`a proposal's largest figure is drawn as dots across the panel at ${width}, and one without a limit as its sessions`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await installHarnessRuntime(page);
      await openImprove(page, { state: stateWith({ proposals: Object.values(LARGEST), badgeCount: 3 }), offered: Object.values(LARGEST) });
      const detail = page.getByTestId("harness-improve-detail");
      const dots = detail.getByTestId("harness-improve-dots");
      const picture = async (name: string, panel = detail) => {
        await waitForAnimationsDone(page.locator("body"));
        await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`) });
        expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth), `${name} scrolls sideways`).toBe(true);
      };

      await expect(dots).toHaveAttribute("data-dots", "2983");
      const inks = await dots.evaluate((canvas: HTMLCanvasElement) => {
        const scale = canvas.width / canvas.clientWidth;
        const drawn = (x: number, y: number) => [...canvas.getContext("2d")!.getImageData(x * scale + 1, y * scale + 1, 1, 1).data];
        return { first: drawn(0, 0), thirdLine: drawn(0, 10), fillsPanel: canvas.clientWidth === canvas.parentElement!.clientWidth };
      });
      expect(inks.fillsPanel).toBe(true);
      expect(inks.first[3]).toBe(255);
      expect(inks.thirdLine[3]).toBe(158);
      await picture("wideSubagent");
      await detail.getByTestId("harness-improve-evidence-toggle").press("Enter");
      await expect(detail.getByTestId("harness-improve-evidence-row")).toHaveCount(2);
      await detail.getByTestId("harness-improve-raw-toggle").click();
      await expect(detail.getByTestId("harness-improve-diff")).toBeVisible();
      await picture("wideSubagent-open");

      await proposals(page).nth(1).click();
      await expect(dots).toHaveAttribute("data-dots-to-limit", "150");
      await picture("longSession");

      await proposals(page).nth(2).click();
      await expect(dots).toHaveCount(0);
      await expect(detail.getByTestId("harness-improve-evidence-row")).toHaveCount(1);
      await picture("repeatCommand");

      await proposals(page).nth(0).click();
      await detail.getByTestId("harness-improve-keep").click();
      const kept = page.getByTestId("harness-improve-kept-detail");
      await expect(kept).toBeVisible();
      await picture("applied", kept);
    });
  }

  const NOTHING = stateWith({
    status: { kind: "nothing", done: 0, total: 0, checkedAtMs: NOW - 3_600_000 },
    proposals: [],
    badgeCount: 0,
    measured: MEASURED!.map((entry) => ({ ...entry, share: entry.kind === "longSession" ? 0.018 : entry.kind === "bigOutput" ? 0.008 : entry.share })),
  });
  const APPLIED = stateWith({
    proposals: [OFFERED[0]!],
    badgeCount: 1,
    kept: [
      { keepId: "keep-wide", atMs: NOW - 11 * DAY_MS, kind: "wideSubagent", file: "atlas-wide-subagent.md", before: 96, beforeSessions: 12, after: 41, watching: null, verdict: { kind: "helped", low: 72, high: 118, sessions: 15 }, edited: false, bytesAdded: 154 },
      { keepId: "keep-call", atMs: NOW - 3 * DAY_MS, kind: "longCall", file: "atlas-long-call.md", before: 38, beforeSessions: 12, after: null, watching: 6, verdict: null, edited: false, bytesAdded: 140 },
    ],
  });
  const STATES: [string, HarnessImproveState][] = [
    ["before", stateWith({ status: { kind: "never", done: 0, total: 0, checkedAtMs: null }, proposals: [], measured: undefined })],
    ["checking", stateWith({ status: { kind: "checking", done: 96, total: 214, checkedAtMs: null }, proposals: [], measured: undefined })],
    ["suggest", stateWith()],
    ["nothing", NOTHING],
    ["applied", APPLIED],
  ];
  const BEFORE_THE_FIRST_RESULT = new Set(["before", "checking"]);

  test("a kept change shows its range, verdict and before and after on its row and in the detail", async ({ page }, testInfo) => {
    await installHarnessRuntime(page);
    await openImprove(page, { state: APPLIED });
    const kept = page.locator('[data-group="kept"] [data-testid="harness-improve-kept-row"]');
    await expect(kept).toHaveCount(2);
    await expect(kept.first().locator("[data-range-verdict]")).toHaveAttribute("data-range-verdict", "helped");
    await expect(kept.first().getByTestId("harness-improve-verdict")).toHaveText(ko.verdict.helped);
    await expect(kept.nth(1).getByTestId("harness-improve-watching")).toBeVisible();
    await kept.first().click();
    const detail = page.getByTestId("harness-improve-kept-detail");
    await expect(detail.getByTestId("harness-improve-before-after")).toContainText("96");
    await expect(detail.getByTestId("harness-improve-before-after")).toContainText("+154바이트");
    // The range mark's ink is shared with Checks › Push times; this still is what a change to it is judged on.
    await waitForAnimationsDone(page.locator("body"));
    await page.screenshot({ path: testInfo.outputPath("kept-detail.png") });
  });

  for (const width of [1440, 1040]) {
    test(`each state fits at ${width} with no sideways scroll`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await installHarnessRuntime(page);
      await openImprove(page, { state: STATES[0]![1] });
      for (const [name, state] of STATES) {
        await changed(page, state);
        await expect(page.getByTestId(BEFORE_THE_FIRST_RESULT.has(name) ? "harness-improve-first" : "harness-improve-board")).toBeVisible();
        if (name === "applied") await expect(page.locator('[data-group="kept"]')).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`) });
        const scroll = page.getByTestId("harness-scroll");
        expect(await scroll.evaluate((element) => element.scrollWidth <= element.clientWidth), `${name} scrolls sideways`).toBe(true);
        // No text runs past a box that clips it.
        const clipped = await page.getByTestId("harness-improve").evaluate((root) =>
          [...root.querySelectorAll<HTMLElement>("span, p, h2, h3, dd, dt")]
            .filter((element) => !element.classList.contains("sr-only") && element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflow !== "visible")
            .map((element) => element.textContent),
        );
        expect(clipped, `${name} clips text`).toEqual([]);
      }
    });
  }

  for (const locale of ["en", "ko"] as const) {
    for (const size of TEXT_SIZES) {
      test(`the board's names read whole at the smallest window, ${locale} at ${size} text`, async ({ page }) => {
        await page.setViewportSize(SMALLEST_WINDOW);
        await setTextSize(page, size);
        await installHarnessRuntime(page);
        await openImprove(page, { state: STATES[0]![1] }, locale);
        const board = page.getByTestId("harness-improve-board");
        for (const [name, state] of STATES) {
          await changed(page, state);
          if (BEFORE_THE_FIRST_RESULT.has(name)) continue;
          await expect(board).toBeVisible();
          if (name === "applied") await expect(page.locator('[data-group="kept"]')).toBeVisible();
          expect(await wordsBrokenInside(board), `${name} breaks words`).toEqual([]);
          const over = await board.evaluate((element) => {
            const right = element.getBoundingClientRect().right;
            return [...element.querySelectorAll("li, h3, li span, h3 + span")].filter((each) => each.getBoundingClientRect().right > right + 1).map((each) => each.textContent);
          });
          expect(over, `${name} runs past the board`).toEqual([]);
          await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
        }
      });
    }
  }

  test("beside the agent panel its proposals stand first, and a press opens one", async ({ page }) => {
    await installHarnessRuntime(page);
    await openImprove(page, { state: stateWith() }, "en");
    await expectHarnessListFirst(page, page.locator("[data-harness-pane=inspector]"), proposals(page).nth(1), "Proposals2");
  });
});
