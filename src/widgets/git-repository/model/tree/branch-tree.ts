import type { DrawnTree } from "@/shared/contract/git-history";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { gitRepositoryHistory } from "@/shared/lib/git/repository/history";
import { branchLine, branchTree } from "@/shared/lib/git/repository/tree";

import { branchHues, type BranchHue } from "../../lib/tree/inks";
import { MINE, OPENS_TO, type LineState, type OpenedLine, type TreeRead } from "../../lib/tree/rows";
import { folderMemory } from "../folder-memory";

interface Kept {
  read: TreeRead | null;
  /** The last ask for the tree came to nothing; a tree that was read before still stands. */
  isRefused: boolean;
  /** Lines on their way or refused, by the name in `TreeRead.lines`. */
  states: ReadonlyMap<string, LineState>;
  /** Merges that stand with all they brought, and places with all their twigs. */
  whole: ReadonlySet<string>;
  /** Of every branch that had a line since the app started. */
  hues: ReadonlyMap<string, BranchHue>;
}

/** The tree of each folder as it was read last, with what a person opened in it. */
export const branchTrees = folderMemory<Kept>("git-tree", { read: null, isRefused: false, states: new Map(), whole: new Set(), hues: new Map() });

/** Rust answers at most this many rows at a time. */
const PAGE = 200;

const lineIn = (tree: DrawnTree, name: string): { hash: string; skip: number } | null => {
  if (name === MINE) return tree.mine === null || tree.mine.below.rows === 0 ? null : { hash: tree.mine.hash, skip: tree.mine.rows.length };
  const twig = tree.places.flatMap(({ twigs, folded }) => [...twigs, ...folded]).find(({ names }) => names.includes(name));
  return twig ? { hash: twig.hash, skip: 0 } : null;
};

/** A line until `wanted` rows of it are read; `"moved"` where the tree is no longer the repository's. */
async function readLine(vaultPath: string, { hash, skip }: { hash: string; skip: number }, wanted: number, before: OpenedLine | null): Promise<OpenedLine | "moved"> {
  let line = before;
  while (line === null || (line.commits.length < wanted && line.below.rows > 0)) {
    const known = line?.commits ?? [];
    const page = await branchLine(vaultPath, hash, skip + known.length, Math.min(PAGE, wanted - known.length));
    if (page === null) return "moved";
    line = { hash, commits: [...known, ...page.commits], below: page.below };
    if (page.commits.length === 0) break;
  }
  return line;
}

/** The commits of the trunk below the tree's own, until `wanted` are read. */
async function readOlder(vaultPath: string, trunk: DrawnTree["trunk"], wanted: number, before: Pick<TreeRead, "older" | "hasOlder">): Promise<Pick<TreeRead, "older" | "hasOlder">> {
  let read = { older: before.older, hasOlder: before.hasOlder };
  while (trunk !== null && read.hasOlder && read.older.length < wanted) {
    const page = await gitRepositoryHistory(vaultPath, { from: trunk.hash, skip: trunk.rows.length + read.older.length, query: null });
    read = { older: [...read.older, ...(page?.commits ?? [])], hasOlder: page !== null && page.commits.length > 0 && page.more };
  }
  return read;
}

/** `tree` with as much read of it as the person had opened of `before`, so that no row they look at goes for a moment. */
async function readAsFarAs(vaultPath: string, tree: DrawnTree, before: TreeRead | null): Promise<TreeRead | "moved"> {
  const isSameTrunk = before?.tree.trunk?.hash === tree.trunk?.hash;
  const [older, ...lines] = await Promise.all([
    readOlder(vaultPath, tree.trunk, before?.older.length ?? 0, isSameTrunk && before ? before : { older: [], hasOlder: tree.trunk?.more ?? false }),
    ...[...(before?.lines ?? [])].map(async ([name, line]): Promise<[string, OpenedLine | "moved" | null]> => {
      const now = lineIn(tree, name);
      if (now === null) return [name, null];
      const isSame = now.hash === line.hash && (name !== MINE || now.skip === before?.tree.mine?.rows.length);
      return [name, isSame ? line : await readLine(vaultPath, now, line.commits.length, null)];
    }),
  ]);
  const kept = new Map<string, OpenedLine>();
  for (const [name, line] of lines) {
    if (line === "moved") return "moved";
    if (line !== null) kept.set(name, line);
  }
  return { tree, ...older, lines: kept };
}

/** Another ref moved while this was read. A repository where that goes on is shown as it was a moment ago. */
const TRIES = 3;
const asks = new Map<string, { last: number; landed: number }>();

/** Asks for the tree and shows it where it differs from the one that stands. An older answer never replaces a newer one. */
export async function readBranchTree(vaultPath: string): Promise<void> {
  const count = asks.get(vaultPath) ?? { last: 0, landed: 0 };
  asks.set(vaultPath, count);
  count.last += 1;
  const mine = count.last;
  const lands = () => {
    if (mine < count.landed) return false;
    count.landed = mine;
    return true;
  };
  try {
    for (let tried = 0; tried < TRIES; tried += 1) {
      const tree = await branchTree(vaultPath);
      if (tree === null) {
        if (lands()) branchTrees.change(vaultPath, { read: null, isRefused: true });
        return;
      }
      const before = branchTrees.of(vaultPath).read;
      const next = await readAsFarAs(vaultPath, tree, before);
      // The person opened or closed something meanwhile, or a ref moved.
      if (next === "moved" || branchTrees.of(vaultPath).read !== before) continue;
      if (!lands()) return;
      const isSame = before !== null && JSON.stringify(before.tree) === JSON.stringify(tree);
      if (!isSame || branchTrees.of(vaultPath).isRefused) branchTrees.change(vaultPath, { read: isSame ? before : next, isRefused: false, hues: branchHues(tree, branchTrees.of(vaultPath).hues) });
      return;
    }
    if (branchTrees.of(vaultPath).read === null && lands()) branchTrees.change(vaultPath, { isRefused: true });
  } catch (error) {
    reportWebviewError("unhandledrejection", error);
    if (lands()) branchTrees.change(vaultPath, { isRefused: true });
  }
}

const setState = (vaultPath: string, name: string, state: LineState | null) => {
  const states = new Map(branchTrees.of(vaultPath).states);
  if (state === null) states.delete(name);
  else states.set(name, state);
  branchTrees.change(vaultPath, { states });
};

/** Opens the line `name` to its first rows, or an open one to the next page of them. */
export async function readOnLine(vaultPath: string, name: string): Promise<void> {
  if (branchTrees.of(vaultPath).states.get(name) === "asked") return;
  setState(vaultPath, name, "asked");
  try {
    for (let tried = 0; tried < TRIES; tried += 1) {
      const { read } = branchTrees.of(vaultPath);
      const line = read === null ? null : lineIn(read.tree, name);
      if (read === null || line === null) break;
      const known = read.lines.get(name) ?? null;
      const wanted = known === null && name !== MINE ? OPENS_TO : (known?.commits.length ?? 0) + PAGE;
      const next = await readLine(vaultPath, line, wanted, known);
      if (next === "moved") {
        await readBranchTree(vaultPath);
        continue;
      }
      const now = branchTrees.of(vaultPath).read;
      if (now === null || lineIn(now.tree, name)?.hash !== next.hash) continue;
      branchTrees.change(vaultPath, { read: { ...now, lines: new Map(now.lines).set(name, next) } });
      break;
    }
    setState(vaultPath, name, null);
  } catch (error) {
    reportWebviewError("unhandledrejection", error);
    setState(vaultPath, name, "refused");
  }
}

export function closeLine(vaultPath: string, name: string): void {
  setState(vaultPath, name, null);
  const { read } = branchTrees.of(vaultPath);
  if (read === null) return;
  const lines = new Map(read.lines);
  lines.delete(name);
  branchTrees.change(vaultPath, { read: { ...read, lines } });
}

/** A merge with all it brought, or a place with all its twigs. */
export const showWhole = (vaultPath: string, id: string): void => branchTrees.change(vaultPath, { whole: new Set(branchTrees.of(vaultPath).whole).add(id) });

const OLDER = "\n";

/** The next page of the trunk below the tree. */
export async function readOlderCommits(vaultPath: string): Promise<void> {
  const { read, states } = branchTrees.of(vaultPath);
  if (read === null || !read.hasOlder || states.get(OLDER) === "asked") return;
  setState(vaultPath, OLDER, "asked");
  try {
    const next = await readOlder(vaultPath, read.tree.trunk, read.older.length + 1, read);
    const now = branchTrees.of(vaultPath).read;
    if (now !== null && now.tree.trunk?.hash === read.tree.trunk?.hash && now.older === read.older) branchTrees.change(vaultPath, { read: { ...now, ...next } });
  } catch (error) {
    reportWebviewError("unhandledrejection", error);
  }
  setState(vaultPath, OLDER, null);
}
