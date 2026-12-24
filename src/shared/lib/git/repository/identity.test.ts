import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, expect, it, vi } from "vitest";

import { gitIdentity, gitIdentitySet, gitIdentityUndo } from "./identity";

const app = vi.hoisted(() => ({ invoke: null as ((name: string, args: Record<string, unknown>) => Promise<unknown>) | null }));
vi.mock("@/shared/lib/desktop-shell/native-invoke", () => ({ nativeInvoke: () => app.invoke }));

const recorded = (command: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/git-screen", `${command}.json`), "utf8")) as {
    args: { name: string; email: string; undo: number };
    answer: unknown;
  }[];

function answerWith(answer: unknown): unknown[] {
  const asked: unknown[] = [];
  app.invoke = async (...call) => {
    asked.push(call);
    return answer;
  };
  return asked;
}

afterEach(() => {
  app.invoke = null;
});

it("reads the name of the next commit, and none in a browser", async () => {
  await expect(gitIdentity("/repo")).resolves.toBeNull();
  for (const { answer } of recorded("git_identity")) {
    const asked = answerWith(answer);
    await expect(gitIdentity("/repo")).resolves.toEqual(answer);
    expect(asked).toEqual([["git_identity", { vaultPath: "/repo" }]]);
  }
});

it("sets a name and hands on where it could not", async () => {
  await expect(gitIdentitySet("/repo", { name: "Kim", email: "kim@work.example" })).resolves.toBeNull();
  for (const { args, answer } of recorded("git_identity_set")) {
    const asked = answerWith(answer);
    await expect(gitIdentitySet("/repo", args)).resolves.toEqual(answer);
    expect(asked).toEqual([["git_identity_set", { vaultPath: "/repo", ...args }]]);
  }
});

it("undoes by the number it was given", async () => {
  await expect(gitIdentityUndo("/repo", 1)).resolves.toBeNull();
  const [{ args, answer }] = recorded("git_identity_undo") as [ReturnType<typeof recorded>[number]];
  const asked = answerWith(answer);
  await expect(gitIdentityUndo("/repo", args.undo)).resolves.toEqual(answer);
  expect(asked).toEqual([["git_identity_undo", { vaultPath: "/repo", undo: args.undo }]]);
});
