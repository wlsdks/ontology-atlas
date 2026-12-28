import { beforeEach, expect, it, vi } from "vitest";

import { hashAt, treeCommit, treeWith, twigAt } from "../../../../../tests/helpers/branch-tree";

const { branchTree, branchLine, gitRepositoryHistory } = vi.hoisted(() => ({ branchTree: vi.fn(), branchLine: vi.fn(), gitRepositoryHistory: vi.fn() }));
vi.mock("@/shared/lib/git/repository/tree", () => ({ branchTree, branchLine }));
vi.mock("@/shared/lib/git/repository/history", () => ({ gitRepositoryHistory }));
vi.mock("@/shared/lib/failures/report-webview-error", () => ({ reportWebviewError: vi.fn() }));

import { branchTrees, closeLine, readBranchTree, readOlderCommits, readOnLine } from "./branch-tree";

const treeOf = (twig: number, trunk = [1, 2]) => treeWith({ mine: [10], meets: 2, trunk, more: true, places: [[{ kind: "trunk", hash: hashAt(2) }, [twigAt("feat/a", twig, 12)]]] });
const page = (from: number, take: number, left: number) => ({ commits: Array.from({ length: take }, (_, i) => treeCommit(from + i)), below: { rows: left, commits: left } });
const linesOf = (vault: string) => [...(branchTrees.of(vault).read?.lines ?? [])].map(([name, { commits }]) => [name, commits.map(({ hash }) => Number(hash))]);

beforeEach(() => {
  branchTree.mockReset();
  branchLine.mockReset();
  gitRepositoryHistory.mockReset();
});

it("opens a branch to its first eight rows and closes it again", async () => {
  branchTree.mockResolvedValue(treeOf(20));
  branchLine.mockResolvedValue(page(20, 8, 4));
  await readBranchTree("/open");
  await readOnLine("/open", "feat/a");
  expect(branchLine).toHaveBeenCalledWith("/open", hashAt(20), 0, 8);
  expect(linesOf("/open")).toEqual([["feat/a", [20, 21, 22, 23, 24, 25, 26, 27]]]);
  closeLine("/open", "feat/a");
  expect(linesOf("/open")).toEqual([]);
});

it("reads the tree again where it moved, and opens the branch as it is now", async () => {
  branchTree.mockResolvedValueOnce(treeOf(20)).mockResolvedValue(treeOf(40));
  branchLine.mockImplementation((_vault, hash) => Promise.resolve(hash === hashAt(20) ? null : page(40, 8, 0)));
  await readBranchTree("/moved");
  await readOnLine("/moved", "feat/a");
  expect(branchTrees.of("/moved").read?.lines.get("feat/a")).toMatchObject({ hash: hashAt(40), commits: { length: 8 } });
  expect(branchTrees.of("/moved").states.size).toBe(0);
});

it("brings a newer tree with all that was opened and read on of the old one, in one step", async () => {
  branchTree.mockResolvedValueOnce(treeOf(20)).mockResolvedValue(treeOf(40, [3, 1, 2]));
  branchLine.mockImplementation((_vault, hash) => Promise.resolve(page(Number(hash), 8, 4)));
  gitRepositoryHistory.mockImplementation((_vault, { skip }) => Promise.resolve({ commits: [treeCommit(100 + skip), treeCommit(101 + skip)], more: true, from: null }));
  await readBranchTree("/kept");
  await readOnLine("/kept", "feat/a");
  await readOlderCommits("/kept");
  const change = vi.spyOn(branchTrees, "change");
  await readBranchTree("/kept");
  expect(change).toHaveBeenCalledTimes(1);
  change.mockRestore();
  expect(gitRepositoryHistory).toHaveBeenLastCalledWith("/kept", { from: hashAt(3), skip: 3, query: null });
  expect(branchTrees.of("/kept").read).toMatchObject({ tree: treeOf(40, [3, 1, 2]), older: { length: 2 } });
  expect(branchTrees.of("/kept").read?.lines.get("feat/a")).toMatchObject({ hash: hashAt(40), commits: { length: 8 } });
});

it("changes nothing where the answer is the same", async () => {
  branchTree.mockImplementation(() => Promise.resolve(treeOf(20)));
  await readBranchTree("/same");
  const { read } = branchTrees.of("/same");
  await readBranchTree("/same");
  expect(branchTrees.of("/same").read).toBe(read);
});

it("lets no slow older answer take the place of a newer one", async () => {
  let late: (tree: unknown) => void = () => {};
  branchTree.mockReturnValueOnce(new Promise((resolve) => (late = resolve))).mockResolvedValue(treeOf(40));
  const first = readBranchTree("/late");
  await readBranchTree("/late");
  late(treeOf(20));
  await first;
  expect(branchTrees.of("/late").read?.tree).toEqual(treeOf(40));
});

it("keeps the tree that stands when a later read fails, and says so", async () => {
  branchTree.mockResolvedValueOnce(treeOf(20)).mockRejectedValueOnce(new Error("unreadable"));
  await readBranchTree("/fails");
  await readBranchTree("/fails");
  expect(branchTrees.of("/fails")).toMatchObject({ isRefused: true, read: { tree: treeOf(20) } });
});

it("marks a branch that could not be opened", async () => {
  branchTree.mockResolvedValue(treeOf(20));
  branchLine.mockRejectedValue(new Error("unreadable"));
  await readBranchTree("/refused");
  await readOnLine("/refused", "feat/a");
  expect(branchTrees.of("/refused").states.get("feat/a")).toBe("refused");
});
