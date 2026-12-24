import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { gitConflictLines, gitConflictSettle, gitMergeAbort, gitMergeAbortAsk, gitMergeFinish, gitStopped } from "./merge";

const app = vi.hoisted(() => ({ invoke: null as ((name: string, args: Record<string, unknown>) => Promise<unknown>) | null }));
vi.mock("@/shared/lib/desktop-shell/native-invoke", () => ({ nativeInvoke: () => app.invoke }));

type Args = Record<string, never>;
/** Each command, how the page asks it with the recorded arguments, and what it gives where there is no app. */
const COMMANDS: Record<string, { ask: (args: Args) => Promise<unknown>; none: unknown }> = {
  git_stopped: { ask: () => gitStopped("/repo"), none: null },
  git_conflict_lines: { ask: (args) => gitConflictLines("/repo", args.path!), none: null },
  git_conflict_settle: { ask: (args) => gitConflictSettle("/repo", args as never), none: null },
  git_merge_abort_ask: { ask: () => gitMergeAbortAsk("/repo"), none: null },
  git_merge_abort: { ask: (args) => gitMergeAbort("/repo", args.question!), none: null },
  git_merge_finish: { ask: (args) => gitMergeFinish("/repo", args.files!), none: null },
};

afterEach(() => {
  app.invoke = null;
});

describe.each(Object.entries(COMMANDS))("%s", (command, { ask, none }) => {
  const recorded = JSON.parse(readFileSync(path.join(process.cwd(), `tests/fixtures/git-screen/${command}.json`), "utf8")) as {
    state: string;
    args: Args;
    answer: unknown;
  }[];

  it.each(recorded)("asks as Rust recorded it and hands its answer on: $state", async ({ args, answer }) => {
    const asked: unknown[] = [];
    app.invoke = async (name, sent) => {
      asked.push([name, sent]);
      return answer;
    };
    await expect(ask(args)).resolves.toEqual(answer ?? none);
    expect(asked).toEqual([[command, { vaultPath: "/repo", ...args }]]);
  });

  it("does nothing in a browser", async () => {
    await expect(ask(recorded[0]!.args)).resolves.toEqual(none);
  });
});
