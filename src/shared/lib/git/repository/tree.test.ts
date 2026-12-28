import { expect, it, vi } from "vitest";

import { treeWith } from "../../../../../tests/helpers/branch-tree";
import { branchLine, branchTree } from "./tree";

const app = vi.hoisted(() => ({ answer: null as unknown }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => app.answer }));

it("tells a repository without a commit from one that could not be read", async () => {
  const tree = treeWith({ mine: [1] });
  app.answer = { kind: "read", tree };
  await expect(branchTree("/repo")).resolves.toEqual(tree);
  app.answer = { kind: "unread", why: "no-history" };
  await expect(branchTree("/repo")).resolves.toBeNull();
  app.answer = { kind: "unread", why: "unreadable" };
  await expect(branchTree("/repo")).rejects.toThrow("unreadable");
});

it("says null where the tree has moved, and throws what was not read", async () => {
  app.answer = { kind: "read", commits: [], below: { rows: 0, commits: 0 } };
  await expect(branchLine("/repo", "a".repeat(40), 0, 8)).resolves.toEqual({ commits: [], below: { rows: 0, commits: 0 } });
  app.answer = { kind: "moved" };
  await expect(branchLine("/repo", "a".repeat(40), 0, 8)).resolves.toBeNull();
  app.answer = { kind: "unread", why: "unreadable" };
  await expect(branchLine("/repo", "a".repeat(40), 0, 8)).rejects.toThrow("unreadable");
});
