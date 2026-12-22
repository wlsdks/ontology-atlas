import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, expect, it, vi } from "vitest";

import { gitFileLines, gitRepositoryChanges } from "./changes";
import { gitCommitAuthorName, gitRepositoryCommit, gitRepositoryHistory } from "./history";

const app = vi.hoisted(() => ({ invoke: null as ((name: string, args: Record<string, unknown>) => Promise<unknown>) | null }));
vi.mock("@/shared/lib/desktop-shell/native-invoke", () => ({ nativeInvoke: () => app.invoke }));

/** What Rust recorded for one command, with the arguments it was asked with. */
function recorded(command: string): { args: Record<string, unknown>; answer: unknown }[] {
  return JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/git-screen", `${command}.json`), "utf8"));
}

/** An app that answers `command` from the record, only when it is asked with a recorded argument set. */
function answerFromRecord(command: string) {
  app.invoke = async (name, args) => {
    const { vaultPath, ...rest } = args;
    expect(vaultPath).toBe("/repo");
    const found = recorded(command).find((each) => name === command && JSON.stringify(sorted(each.args)) === JSON.stringify(sorted(rest)));
    if (!found) throw new Error(`${name} was asked with ${JSON.stringify(rest)}`);
    return found.answer;
  };
}
const sorted = (args: Record<string, unknown>) => Object.entries(args).sort(([a], [b]) => a.localeCompare(b));

afterEach(() => {
  app.invoke = null;
});

it("asks for the changed files with the folder alone, and says null outside a repository", async () => {
  answerFromRecord("git_repository_changes");
  await expect(gitRepositoryChanges("/repo")).resolves.toBeNull();
});

it("asks for a later page of commits from where the first one stood", async () => {
  const later = recorded("git_repository_history").find((each) => each.args.from !== null)!;
  answerFromRecord("git_repository_history");
  const asked = later.args as { from: string; skip: number; query: string | null };
  await expect(gitRepositoryHistory("/repo", asked)).resolves.toEqual(later.answer);
});

it("asks for a file's lines by the name it has now: Git knows the one before", async () => {
  const all = recorded("git_file_lines") as { args: { commit: string | null; files: { path: string }[]; open: string[] }; answer: unknown }[];
  const ofCommit = all.find((each) => each.args.commit !== null)!;
  const asked: unknown[] = [];
  app.invoke = async (name, args) => {
    asked.push([name, args]);
    return ofCommit.answer;
  };
  const { commit, files, open } = ofCommit.args;
  await expect(gitFileLines("/repo", { commit, paths: files.map((file) => file.path), open })).resolves.toEqual(ofCommit.answer);
  expect(asked).toEqual([["git_file_lines", { vaultPath: "/repo", commit, files: files.map(({ path: at }) => ({ path: at })), open }]]);
});

it("opens a commit by its hash, and says null where this repository does not hold it", async () => {
  answerFromRecord("git_repository_commit");
  const held = recorded("git_repository_commit").find((each) => each.answer !== null)!;
  await expect(gitRepositoryCommit("/repo", held.args.commit as string)).resolves.toEqual(held.answer);
  app.invoke = async () => null;
  await expect(gitRepositoryCommit("/repo", "0000000")).resolves.toBeNull();
});

it("reads the name of the next commit, and none in a browser", async () => {
  answerFromRecord("git_identity");
  const first = recorded("git_identity")[0]!.answer as { name: string | null } | null;
  await expect(gitCommitAuthorName("/repo")).resolves.toBe(first?.name ?? null);
  app.invoke = null;
  await expect(gitCommitAuthorName("/repo")).resolves.toBeNull();
  await expect(gitRepositoryChanges("/repo")).resolves.toBeNull();
});
