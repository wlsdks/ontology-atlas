import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, it, vi } from "vitest";

import { commitsNotInHead, commitsPastDefault, forkOfRef, repositoryRefs } from "./refs";

const app = vi.hoisted(() => ({ answer: null as unknown }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => app.answer }));

const recorded = JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/git-screen/repository_refs.json"), "utf8")) as {
  answer: { kind: "read"; refs: unknown } | { kind: "unread"; why: string };
}[];

it("tells a folder in no repository from one that could not be read", async () => {
  for (const { answer } of recorded) {
    app.answer = answer;
    await expect(repositoryRefs("/repo")).resolves.toEqual(answer.kind === "read" ? answer.refs : null);
  }
  app.answer = { kind: "unread", why: "unreadable" };
  await expect(repositoryRefs("/repo")).rejects.toThrow("unreadable");
});

it("tells a count of none from one Git did not finish", async () => {
  for (const count of [0, null]) {
    app.answer = { kind: "read", count };
    await expect(commitsNotInHead("/repo", "a".repeat(40))).resolves.toBe(count);
  }
  app.answer = { kind: "unread", why: "unreadable" };
  await expect(commitsNotInHead("/repo", "a".repeat(40))).rejects.toThrow("unreadable");
});

it("says null in a repository without a default branch, and throws what was not read", async () => {
  app.answer = { kind: "read", past: null, fork: null };
  await expect(commitsPastDefault("/repo")).resolves.toBeNull();
  await expect(forkOfRef("/repo", "a".repeat(40))).resolves.toBeNull();
  app.answer = { kind: "unread", why: "unreadable" };
  await expect(commitsPastDefault("/repo")).rejects.toThrow("unreadable");
  await expect(forkOfRef("/repo", "a".repeat(40))).rejects.toThrow("unreadable");
});
