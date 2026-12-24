import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { wroteInApp } from "@/shared/lib/edit-provenance/app-write-windows";
import { gitDiscard, gitDiscardAsk, gitHeldText, gitHeldTexts, gitPutBack, gitShowTrashed } from "./discard";

const app = vi.hoisted(() => ({ invoke: null as ((name: string, args: Record<string, unknown>) => Promise<unknown>) | null }));
vi.mock("@/shared/lib/desktop-shell/native-invoke", () => ({ nativeInvoke: () => app.invoke }));

type Args = Record<string, never>;
/** Each command, how the page asks it with the recorded arguments, and what it gives where there is no app. */
const COMMANDS: Record<string, { ask: (args: Args) => Promise<unknown>; none: unknown }> = {
  git_discard_ask: { ask: (args) => gitDiscardAsk("/repo", args as never), none: null },
  git_discard: { ask: (args) => gitDiscard("/repo", args as never), none: null },
  git_put_back: { ask: (args) => gitPutBack("/repo", args.putBack!), none: null },
  git_held_texts: { ask: () => gitHeldTexts("/repo"), none: [] },
  git_held_text: { ask: (args) => gitHeldText("/repo", args.putBack!), none: null },
  git_show_trashed: { ask: (args) => gitShowTrashed("/repo", args.trashed!), none: undefined },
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

it.each([
  ["a discard", (root: string) => gitDiscard(root, {} as never)],
  ["a put back", (root: string) => gitPutBack(root, 1)],
])("counts what %s writes as the app's own", async (what, act) => {
  const root = `/repo of ${what}`;
  let writtenAt = 0;
  app.invoke = async () => void (writtenAt = Date.now());
  await act(root);
  expect(wroteInApp(root, writtenAt, "domains/support")).toBe(true);
  expect(wroteInApp(root, writtenAt + 60_000, "domains/support")).toBe(false);
});
