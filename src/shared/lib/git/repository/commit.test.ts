import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, expect, it, vi } from "vitest";

import { gitCommitChosen, gitCommitStop } from "./commit";

const app = vi.hoisted(() => ({ invoke: null as ((name: string, args: Record<string, unknown>) => Promise<unknown>) | null }));
vi.mock("@/shared/lib/desktop-shell/native-invoke", () => ({ nativeInvoke: () => app.invoke }));

type Asked = Parameters<typeof gitCommitChosen>[1];
const recorded = JSON.parse(
  readFileSync(path.join(process.cwd(), "tests/fixtures/git-screen/git_commit_chosen.json"), "utf8"),
) as { state: string; args: Asked; answer: unknown }[];

afterEach(() => {
  app.invoke = null;
});

it.each(recorded)("asks as Rust recorded it and hands its answer on: $state", async ({ args, answer }) => {
  const asked: unknown[] = [];
  app.invoke = async (name, sent) => {
    asked.push([name, sent]);
    return answer;
  };
  await expect(gitCommitChosen("/repo", args)).resolves.toEqual(answer);
  expect(asked).toEqual([["git_commit_chosen", { vaultPath: "/repo", ...args }]]);
});

it("stops the commit of its own folder, and does nothing in a browser", async () => {
  await expect(gitCommitStop("/repo")).resolves.toBeUndefined();
  await expect(gitCommitChosen("/repo", recorded[0]!.args)).resolves.toBeNull();
  const asked: unknown[] = [];
  app.invoke = async (...call) => {
    asked.push(call);
    return true;
  };
  await gitCommitStop("/repo");
  expect(asked).toEqual([["git_commit_stop", { vaultPath: "/repo" }]]);
});
