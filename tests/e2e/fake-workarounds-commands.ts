import type { Page } from "@playwright/test";

import type { FixRecord, WorkaroundProgress, WorkaroundReport } from "../../src/shared/lib/workarounds";

/**
 * The workarounds lens's commands for a faked app runtime (`src-tauri/src/workarounds.rs`), laid over
 * the runtime `installDesktopRailRuntime` fakes: every other command goes on to it. A count waits
 * until the spec hands its report with `answerWorkarounds`, then arrives as the app sends it: the
 * working tree, then each week on the channel, then the whole report. Nothing here writes a file.
 */
export const WORKAROUND_COMMANDS = [
  "workarounds_read",
  "workarounds_fix_start",
  "workarounds_fix_list",
  "workarounds_fix_check_prepare",
  "workarounds_fix_judge",
  "workarounds_fix_discard",
  "workarounds_fix_remove",
  "workarounds_map_folder_brief",
] as const;

export interface FakeWorkarounds {
  /** Answers every count asked so far and every later one with `report`. */
  answer(report: WorkaroundReport): void;
  /** The lens's commands in the order the page asked them. */
  calls: string[];
}

export interface FakeWorkaroundsWindow {
  __fakeWorkarounds: FakeWorkarounds;
}

/** Call after `installDesktopRailRuntime`, whose runtime this one wraps. */
export async function serveFakeWorkarounds(page: Page, fixes: FixRecord[] = []): Promise<void> {
  await page.addInitScript(installFakeWorkarounds, { commands: [...WORKAROUND_COMMANDS], fixes });
}

export async function answerWorkarounds(page: Page, report: WorkaroundReport): Promise<void> {
  await page.evaluate((answered) => (window as unknown as FakeWorkaroundsWindow).__fakeWorkarounds.answer(answered), report);
}

/** Runs in the page, so it uses nothing from this module. */
function installFakeWorkarounds({ commands, fixes }: { commands: string[]; fixes: unknown[] }): void {
  type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  interface Internals {
    invoke: Invoke;
  }
  interface ProgressChannel {
    onmessage(message: WorkaroundProgress): void;
  }
  const host = window as unknown as { __TAURI_INTERNALS__?: Internals } & FakeWorkaroundsWindow;
  let answered: WorkaroundReport | null = null;
  const waiting: ((report: WorkaroundReport) => void)[] = [];
  const calls: string[] = [];

  const read = async (channel: ProgressChannel): Promise<WorkaroundReport> => {
    const report = answered ?? (await new Promise<WorkaroundReport>((resolve) => waiting.push(resolve)));
    channel.onmessage({ kind: "now", report: { ...report, weeks: [] } });
    report.weeks.forEach((week, index) => channel.onmessage({ kind: "week", index: index + 1, week }));
    return report;
  };

  const answer = (command: string, args: Record<string, unknown>): Promise<unknown> => {
    switch (command) {
      case "workarounds_read":
        return read(args.onProgress as ProgressChannel);
      case "workarounds_fix_list":
        return Promise.resolve(fixes);
      case "workarounds_map_folder_brief":
        return Promise.resolve(`Write concepts for ${String(args.folder)}.`);
      default:
        return Promise.reject(new Error(`workarounds fake: ${command} is not faked`));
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
    calls,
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
