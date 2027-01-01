import { expect, type Page } from "@playwright/test";

import type { AgentSessionRow } from "../../src/shared/contract/work-status";
import type { ChangedFile, FileText, Row, StartedWorkChangesOutput, StartedWorkFileOutput } from "../../src/shared/contract/work-changes";
import type { StartedTask } from "../../src/shared/lib/started-work/started-work-link";

import { monitorWorld, type SampleSession } from "./monitor-sessions-fixture";
import { inAtlas, taskOf, workRows } from "./work-screen-fixture";
import { bridgeCalls, openWorkStatus, setPulse, setTold, type OpenOptions } from "./work-status-bridge";
import { FOLD_RESULT } from "./system-keys";

const SINCE = "a".repeat(40);
const CHANGED_AT = "2026-12-25T06:20:00.000Z";

/** Rows drawn as ` same`, `+added` and `-removed`, after `from` unchanged lines `named` makes. */
export function rowsOf(drawing: readonly string[]): Row[] {
  let [before, after] = [0, 0];
  return drawing.map((each): Row => {
    const [sign, text] = [each[0], each.slice(1)];
    const line = { text, cut: null, end: "lf" as const };
    if (sign === "+") return { kind: "line", line: { ...line, change: "added", before: null, after: (after += 1) } };
    if (sign === "-") return { kind: "line", line: { ...line, change: "removed", before: (before += 1), after: null } };
    return { kind: "line", line: { ...line, change: "same", before: (before += 1), after: (after += 1) } };
  });
}

const count = (rows: readonly Row[], change: "added" | "removed") => rows.filter((row) => row.kind === "line" && row.line.change === change).length;

export const textOf = (shows: FileText["shows"] | readonly Row[], patch: Partial<Omit<FileText, "shows">> = {}): StartedWorkFileOutput => ({
  kind: "asked",
  answer: {
    kind: "read",
    file: { since: SINCE, how: { kind: "edited" }, changedAt: CHANGED_AT, shows: "kind" in shows ? shows : { kind: "rows", rows: [...shows], added: count(shows, "added"), removed: count(shows, "removed"), encoding: "utf8" }, ...patch },
  },
});

export const TOTAL = rowsOf([
  " export const FREE_SHIPPING_OVER = 50000;", " export const SHIPPING_FEE = 3000;", " ", " export function total(items, coupon = 0) {",
  "   const subtotal = items.reduce((sum, item) => sum + item.price * item.count, 0);", "   const paid = subtotal - coupon;",
  "-  const shipping = paid >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;",
  "+  // 무료 배송 기준은 쿠폰을 빼기 전 금액(subtotal)으로 판단한다.", "+  const shipping = subtotal >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;",
  "   return paid + shipping;", " }",
]);
const TEST = rowsOf([
  ...Array.from({ length: 8 }, (_, index) => ` // test ${index + 1}`), ' test("ships free over the limit", () => {', "   assert.equal(total([{ price: 52000, count: 1 }]), 52000);", " });",
  "+", '+test("free shipping threshold uses the amount before the coupon", () => {', "+  // 정가 52,000원은 무료 배송 기준(50,000원) 이상이므로 쿠폰 5,000원을 빼도 배송비는 0이어야 한다.", "+  assert.equal(total([{ price: 52000, count: 1 }], 5000), 47000);", "+});",
]);
/** Longer than any window, with a change at each end. */
export const LONG = rowsOf([
  ...Array.from({ length: 47 }, (_, index) => ` line ${index + 1}`), "+  parent,", ...Array.from({ length: 4 }, (_, index) => ` between ${index + 1}`), "+  columns,",
  ...Array.from({ length: 60 }, (_, index) => `+  added ${index + 1}`), ...Array.from({ length: 30 }, (_, index) => ` after ${index + 1}`), "-the last line",
]);

export const fileIn = (path: string, rows: readonly Row[], patch: Partial<ChangedFile> = {}): ChangedFile => ({
  path, how: { kind: "edited" }, kind: "code", changedAt: CHANGED_AT, place: 0, lines: { kind: "counted", added: count(rows, "added"), removed: count(rows, "removed") }, ...patch,
});

/** The answer about one task, its files under `folder`. */
export function changesOf(task: string, files: ChangedFile[], folder = "src"): StartedWorkChangesOutput {
  const sum = (of: "added" | "removed") => files.reduce((all, { lines }) => all + (lines.kind === "counted" ? lines[of] : 0), 0);
  return { kind: "read", map: "not-asked", tasks: [{ task, read: { kind: "read", since: SINCE, total: { files: files.length, added: sum("added"), removed: sum("removed"), extent: "whole" }, uncommitted: null, landed: "not-seen", files, places: [{ of: { kind: "folder", folder }, sharedWith: [] }] } }] };
}

export const SHOP = [fileIn("src/total.test.mjs", TEST, { changedAt: "2026-12-25T06:19:00.000Z" }), fileIn("src/total.mjs", TOTAL)];
export const SHOP_TEXTS = { "src/total.test.mjs": textOf(TEST, { changedAt: "2026-12-25T06:19:00.000Z" }), "src/total.mjs": textOf(TOTAL) };

const SAMPLE: SampleSession = inAtlas({ branch: "fix/free-shipping", pid: 501, name: "무료 배송 기준은 쿠폰을 빼기 전 금액이어야 해요", state: "replied", files: [["src/total.test.mjs", 60], ["src/total.mjs", 70]], steps: [{ words: ["node", "--test"], startedAgoS: 50, endedAgoS: 41 }] });
export const TERMINAL = `terminal-${SAMPLE.pid}`;

/** What Claude Code shows after its answer: the prompt at the foot, the cursor in it. */
const PROMPT = `${"\r\n".repeat(60)}\x1b[37m●\x1b[0m 무료 배송 기준을 쿠폰을 빼기 전 금액으로 바꿨습니다.\r\n\r\n❯ `;

export interface FileWorld {
  task: StartedTask;
  /** The agent's own session in another state, as the list tells it from now on. */
  sessionAs: (state: SampleSession["state"]) => AgentSessionRow[];
}

/** Opens Work on one task whose agent rests, with `files` changed. */
export async function openShop(page: Page, options: Partial<OpenOptions> & { width: number; height: number; output?: Record<string, string> }, patch: Partial<StartedTask> = {}): Promise<FileWorld> {
  const nowMs = Date.now();
  const task = taskOf(nowMs, SAMPLE, patch);
  const hasAgent = task.terminals.length > 0;
  const world = monitorWorld(nowMs, hasAgent ? [SAMPLE] : []);
  await openWorkStatus(page, world.rows, world.activity, { system: "macos", sessions: world.sessions, tasks: [task], changes: changesOf(task.id, SHOP), files: SHOP_TEXTS, output: { [TERMINAL]: PROMPT }, ...options });
  // Until the first look at the sessions the agent's state is unknown, and what is unknown never rests.
  if (hasAgent) await workRows(page).first().getByText(/2 files to commit|커밋/).first().waitFor();
  await workRows(page).first().getByRole("button").first().click();
  // One panel stands at a time in a narrow window.
  if ((await page.getByTestId("work-result").count()) === 0) {
    const resizes = async () => (await bridgeCalls(page)).invoked.filter(({ command }) => command === "terminal_resize").length;
    if (hasAgent) await page.getByTestId("work-agent").locator(".xterm-screen").waitFor();
    const before = await resizes();
    await page.keyboard.press(FOLD_RESULT);
    // The panel narrows the terminal; a file that opens afterwards must not.
    if (hasAgent) await expect.poll(resizes).toBeGreaterThan(before);
  }
  await page.getByTestId("work-changes").waitFor();
  if (hasAgent) await page.getByTestId("work-agent").locator(".xterm-screen").waitFor();
  return { task, sessionAs: (state) => monitorWorld(nowMs, [{ ...SAMPLE, state, ...(state === "waitingApproval" ? { steps: [{ words: ["git", "commit"], startedAgoS: 5, endedAgoS: null }] } : {}) }]).sessions };
}

/** Files were written in the task's folder, so the list is read again. */
export async function written(page: Page, task: StartedTask, next: Parameters<typeof setTold>[1]) {
  await setTold(page, next);
  await setPulse(page, { worktrees: { [task.id]: { watchedSinceMs: null, lastChangeAtMs: Date.now(), steps: [] } } });
}

export const rowOf = (page: Page, path: string) => page.locator(`[data-testid="work-file"][data-path="${path}"]`).getByRole("button").first();
