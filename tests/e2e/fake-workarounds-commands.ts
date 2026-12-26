import { expect, type Page } from "@playwright/test";

import type {
  FixRecord,
  FixVerdict,
  WorkaroundProgress,
  WorkaroundReport,
} from "../../src/shared/lib/workarounds";
import type { FixCommands } from "../../src/shared/contract/task-asks";
import type { CheckPrepared, FixStarted } from "../../src/shared/lib/workarounds/tauri-workarounds";

import { agentsOf, installAgentTalks } from "./agent-talks";

/** The count names a capability by its document, as Rust does; the map draws it under its own id. */
export const documentOfNode = (id: string) => id.replace(/^capability:/, "capabilities/");
export const nodeOfDocument = (slug: string) => slug.replace(/^capabilities\//, "capability:");

/**
 * The workarounds lens's commands for a faked app runtime (`src-tauri/crates/workarounds/src/commands.rs`), laid over
 * the runtime `installDesktopRailRuntime` fakes: every other command goes on to it. A count waits
 * until the spec hands its report with `answerWorkarounds`, then arrives as the app sends it: the
 * working tree, then each week on the channel, then the whole report. A later count answers the
 * report handed last.
 *
 * With `fix`, a press on Fix makes the given worktree and a conversation of that fix is the fix's
 * agent, in a terminal (`agent-talks.ts`): it says it fixed the cause in the fix's worktree and, in
 * the base's worktree, ends with the result line the check brief asks for. Rust's verdict and
 * whether a sandbox holds its commands are the fixture's. Nothing here writes a file.
 */
export const WORKAROUND_COMMANDS = [
  "workarounds_read",
  "workarounds_fix_start",
  "workarounds_fix_list",
  "workarounds_fix_check_prepare",
  "workarounds_fix_judge",
  "workarounds_map_folder_brief",
] as const;

const FIXED = "Changed what made the wait necessary and added a check.";

export interface FakeFix {
  started: FixStarted;
  prepared: CheckPrepared;
  verdict: FixVerdict;
  /** What the checking conversation writes last. */
  checkLine: string;
  /** Whether the fix's agent stands in a sandbox, or each of its commands asks. */
  fixCommands: FixCommands;
  /** Keeps the fixing conversation at work until `endFixTurn`; without it every turn ends at once. */
  holdsFixTurn?: boolean;
  /** How many checks end without the result line before one reports it. */
  silentChecks?: number;
}

export interface FakeWorkarounds {
  /** Answers every count asked so far and every later one with `report`. */
  answer(report: WorkaroundReport): void;
  /** What Git lists from now on. */
  list(fixes: FixRecord[]): void;
  /** The lens's commands in the order the page asked them. */
  calls: string[];
  /** The check line Rust was asked to judge. */
  judged: (string | null)[];
}

export interface FakeWorkaroundsWindow {
  __fakeWorkarounds: FakeWorkarounds;
}

/** Call after `installDesktopRailRuntime`, whose runtime this one wraps. */
export async function serveFakeWorkarounds(page: Page, fix: FakeFix | null = null): Promise<void> {
  if (fix) await serveFixAgents(page, fix);
  await page.addInitScript(installFakeWorkarounds, { commands: [...WORKAROUND_COMMANDS], fix });
}

const fixTalks = (page: Page) => agentsOf(page).talks.filter(({ opening }) => opening.run.kind === "on-a-fix");

async function serveFixAgents(page: Page, fix: FakeFix): Promise<void> {
  let checksLeftSilent = fix.silentChecks ?? 0;
  /** The check's worktree on the base stands from the moment a check is prepared until it is judged. */
  let baseStands = false;
  await installAgentTalks(page, {
    refuses: ({ folder }) => (folder === fix.prepared.baseWorktree && !baseStands ? "talk-open-no-folder" : undefined),
    fixCommands: fix.fixCommands,
    onAsked: (talk) => {
      if (talk.opening.folder !== fix.prepared.baseWorktree) {
        if (!fix.holdsFixTurn) talk.answers(FIXED);
        return;
      }
      const isSilent = checksLeftSilent > 0;
      checksLeftSilent -= 1;
      talk.answers(isSilent ? "Looked at the check." : `Ran the check on both.\n${fix.checkLine}`);
    },
  });
  // Rust ends every agent of a fix, the fixing one and its check's, before it prepares a check and before it judges one (`end_fix_conversations`).
  await page.exposeFunction("__endFixAgents", () => fixTalks(page).filter(({ view }) => view.stands !== "ended").forEach((talk) => talk.leaves()));
  await page.exposeFunction("__baseStands", (stands: boolean) => void (baseStands = stands));
}

export async function answerWorkarounds(page: Page, report: WorkaroundReport): Promise<void> {
  await page.evaluate((answered) => (window as unknown as FakeWorkaroundsWindow).__fakeWorkarounds.answer(answered), report);
}

export async function listWorkaroundFixes(page: Page, fixes: FixRecord[]): Promise<void> {
  await page.evaluate((listed) => (window as unknown as FakeWorkaroundsWindow).__fakeWorkarounds.list(listed), fixes);
}

/** Ends the held turn of the fixing conversation with its answer. */
export async function endFixTurn(page: Page): Promise<void> {
  await expect.poll(() => fixTalks(page).some((talk) => talk.isWorking), { message: "the fix is asked for" }).toBe(true);
  fixTalks(page).find((talk) => talk.isWorking)!.answers(FIXED);
}

export const fakeWorkarounds = async (page: Page) => ({
  ...await page.evaluate(() => {
    const fake = (window as unknown as FakeWorkaroundsWindow).__fakeWorkarounds;
    return { calls: [...fake.calls], judged: [...fake.judged] };
  }),
  /** The line each fix conversation was asked with, by the folder it stands in. */
  prompts: agentsOf(page).calls.flatMap((call) => (call.method === "asked" ? [{ cwd: agentsOf(page).talks.find(({ id }) => id === call.params.conversation)!.opening.folder, text: call.params.text }] : [])),
});

/** Runs in the page, so it uses nothing from this module. */
function installFakeWorkarounds({ commands, fix }: { commands: string[]; fix: FakeFix | null }): void {
  type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  interface Internals {
    invoke: Invoke;
  }
  interface Channel<T> {
    onmessage(message: T): void;
  }
  const host = window as unknown as { __TAURI_INTERNALS__?: Internals; __endFixAgents: () => Promise<void>; __baseStands: (stands: boolean) => Promise<void> } & FakeWorkaroundsWindow;
  let answered: WorkaroundReport | null = null;
  let fixes: FixRecord[] = [];
  const waiting: ((report: WorkaroundReport) => void)[] = [];
  const calls: string[] = [];
  const judged: (string | null)[] = [];

  const read = async (channel: Channel<WorkaroundProgress>): Promise<WorkaroundReport> => {
    const report = answered ?? (await new Promise<WorkaroundReport>((resolve) => waiting.push(resolve)));
    channel.onmessage({ kind: "now", report: { ...report, weeks: [] } });
    report.weeks.forEach((week, index) => channel.onmessage({ kind: "week", index: index + 1, week }));
    return report;
  };

  const answer = (command: string, args: Record<string, unknown>): Promise<unknown> => {
    switch (command) {
      case "workarounds_read":
        return read(args.onProgress as Channel<WorkaroundProgress>);
      case "workarounds_fix_list":
        return Promise.resolve(fixes);
      case "workarounds_map_folder_brief":
        return Promise.resolve(`Write concepts for ${String(args.folder)}.`);
      case "workarounds_fix_start":
        return fix ? Promise.resolve(fix.started) : Promise.reject(new Error("no-repository"));
      case "workarounds_fix_check_prepare":
        if (!fix) return Promise.reject(new Error("worktree-gone"));
        // Git takes about this long to commit the fix and check out its base; until then the worktree is not there.
        return host.__endFixAgents().then(() => new Promise((resolve) => setTimeout(resolve, 300))).then(() => host.__baseStands(true)).then(() => fix.prepared);
      case "workarounds_fix_judge": {
        const line = (args.checkLine as string | null) ?? null;
        judged.push(line);
        if (!fix) return Promise.reject(new Error("worktree-gone"));
        const verdict = line === null && fix.prepared.checkFiles.length > 0 ? { kind: "notRun", reason: "noReport" } : fix.verdict;
        return host.__endFixAgents().then(() => host.__baseStands(false)).then(() => verdict);
      }
      default:
        return Promise.resolve(null);
    }
  };

  const wrap = (inner: Internals): Internals => ({
    ...inner,
    invoke(command, args = {}) {
      if (!commands.includes(command)) return inner.invoke(command, args);
      calls.push(command);
      return answer(command, args);
    },
  });

  host.__fakeWorkarounds = {
    answer(report) {
      answered = report;
      for (const resolve of waiting.splice(0)) resolve(report);
    },
    list(listed) {
      fixes = listed;
    },
    calls,
    judged,
  };
  if (host.__TAURI_INTERNALS__) {
    host.__TAURI_INTERNALS__ = wrap(host.__TAURI_INTERNALS__);
    return;
  }
  let wrapped: Internals | undefined;
  Object.defineProperty(host, "__TAURI_INTERNALS__", {
    configurable: true,
    get: () => wrapped,
    set: (inner: Internals) => {
      wrapped = wrap(inner);
    },
  });
}
