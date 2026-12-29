import { describe, expect, it } from "vitest";

import type { ListedRefs, PastDefault } from "@/shared/contract/git-history";
import { branchLike, refsWith } from "@/tests/helpers/repository-refs";

import type { AgentState } from "./agents-on-branches";
import { branchesByNeed } from "./branches-by-need";
import { placeId, placeOfId } from "./git-place";
import { lookedAt } from "./looked-at";
import { foldsOver, rowOver, sideParts, sideRows, type SideRow } from "./side-rows";

const at = (n: number) => String(n).padStart(40, "0");
const REFS = refsWith({
  head: { kind: "branch", name: "feat/list", hash: at(1) },
  branches: [branchLike("fix/map", at(3)), branchLike("feat/list", at(1), { isCurrent: true }), branchLike("notes", at(4)), branchLike("feat/chat", at(5)), branchLike("feat/plan", at(9)), branchLike("main", at(2))],
  remotes: [{ name: "team/origin", branches: [{ name: "feat/chat", hash: at(6), subject: "a change", committedAt: null }], leftOut: 0 }],
  tags: [{ name: "v1", hash: at(7), madeAt: null }],
  worktrees: [
    { id: "main", path: "/work/here", folderName: "here", branch: "feat/list", hash: at(1), isThis: true, isMissing: false },
    { id: "chat", path: "/work/chat", folderName: "chat", branch: null, hash: at(8), isThis: false, isMissing: false },
  ],
});

const said = (row: SideRow): string => {
  if (row.kind === "name") return `${row.leads === undefined ? "" : `[${row.leads}] `}${"  ".repeat(row.level)}${row.agent === null ? "" : `${row.agent} `}${row.name}`;
  if (row.kind === "note") return row.says === "more" ? `+${row.count}` : row.says;
  if (row.kind === "section" || row.kind === "folder" || row.kind === "fold") return `${row.isOpen ? "v" : ">"} ${row.key} ${row.count}`;
  return row.key;
};
const NOBODY: ReadonlyMap<string, AgentState> = new Map();
const COUNTED: PastDefault = { defaultBranch: "main", against: "origin/main", commits: { "fix/map": 0, "feat/list": 4, notes: 2, "feat/chat": null, "feat/plan": 7 } };
const read = ({ refs = REFS, past = COUNTED, agents = NOBODY, ...more }: Partial<Parameters<typeof sideRows>[0] & { refs: ListedRefs; agents: ReadonlyMap<string, AgentState> }> = {}) =>
  sideRows({ refs, need: branchesByNeed(refs, past, agents), past, folds: new Map(), typed: "", changes: 0, hasGithub: false, hasOntology: true, ...more });
/** The rows of the branches alone. */
const branchesOf = (...asked: Parameters<typeof read>) => {
  const rows = read(...asked);
  return sideParts(rows).branches.map((index) => said(rows[index]!)).slice(1);
};
const FOOT = ["> remotes 1", "> tags 1", "> stashes 0", "> worktrees 2"];

describe("sideRows", () => {
  it("parts the branches that are not in the default one from those it holds, leaves the checked-out one to the band, and folds what is held", () => {
    expect(read().map(said)).toEqual(["changes", "history", "ontology", "v branches 6", "  main", "[3]   notes", "  feat/chat", "  feat/plan", "> branches/in-default 1", ...FOOT]);
  });

  it.each([["they are counted", undefined], ["Git took too long", { ...COUNTED, commits: null }]])("says of no branch that it is in the default one before %s", (_, past) => {
    const rows = sideRows({ refs: REFS, need: branchesByNeed(REFS, past, NOBODY), past, folds: new Map(), typed: "", changes: 0, hasGithub: false, hasOntology: true });
    expect(sideParts(rows).branches.map((index) => said(rows[index]!)).slice(1)).toEqual(["  main", "  fix/map", "  notes", "  feat/chat", "  feat/plan"]);
  });

  it("without a default branch lists them all, the newest first", () => {
    const named = (name: string, day: number) => branchLike(name, at(day), { committedAt: `2026-12-${day}T00:00:00.000Z` });
    const refs = refsWith({ head: { kind: "branch", name: "trunk", hash: at(1) }, branches: [branchLike("trunk", at(1), { isCurrent: true }), named("old", 10), named("new", 20), named("main", 15)] });
    expect(branchesOf({ refs, past: null })).toEqual(["  new", "  main", "  old"]);
  });

  it("puts a branch with an agent first and once: waiting, working, open, and the newest of each first", () => {
    const day = (name: string, n: number) => branchLike(name, at(n), { committedAt: `2026-12-${n}T00:00:00.000Z` });
    const refs = refsWith({ branches: [branchLike("main", at(1), { isCurrent: true }), day("a", 10), day("b", 11), day("c", 12), day("d", 13), day("e", 14), day("f", 15), day("g", 16)] });
    const agents = new Map<string, AgentState>([["a", "waiting"], ["b", "working"], ["c", "open"], ["d", "working"], ["e", "open"], ["f", "open"]]);
    const past = { ...COUNTED, commits: { a: 0, g: 1 } };
    expect(branchesOf({ refs, past, agents })).toEqual(["  waiting a", "  working d", "  working b", "  open f", "  open e", "> branches/agents 1", "[1]   g"]);
    expect(branchesOf({ refs, past, agents, folds: new Map([["branches/agents", true]]) })[6]).toBe("    open c");
  });

  it("keeps a branch whose files change in its place, before its first commit too, and a card of an agent stays over it", () => {
    const agents = new Map<string, AgentState>([["feat/chat", "waiting"], ["fix/map", "changing"]]);
    expect(branchesOf({ agents })).toEqual(["  waiting feat/chat", "  main", "[3]   changing fix/map", "  notes", "  feat/plan"]);
  });

  it("shows ten branches that are not in the default one and folds the others", () => {
    const refs = refsWith({ branches: [branchLike("main", at(1), { isCurrent: true }), ...Array.from({ length: 14 }, (_, i) => branchLike(`feat/${i}`, at(10 + i)))] });
    const past = { ...COUNTED, commits: Object.fromEntries(refs.branches.map(({ name }) => [name, 1])) };
    expect(branchesOf({ refs, past })).toHaveLength(11);
    expect(branchesOf({ refs, past }).at(-1)).toBe("> branches/more 4");
    expect(branchesOf({ refs, past, folds: new Map([["branches/more", true]]) })).toHaveLength(15);
    expect(foldsOver(refs, branchesByNeed(refs, past, NOBODY), { kind: "branch", name: "feat/12" })).toEqual(["branches", "branches/more"]);
  });

  it("brings a folded branch whose files change into the last place in sight, and moves no other", () => {
    const refs = refsWith({ branches: [branchLike("main", at(1), { isCurrent: true }), ...Array.from({ length: 14 }, (_, i) => branchLike(`feat/${i}`, at(10 + i)))] });
    const past = { ...COUNTED, commits: Object.fromEntries(refs.branches.map(({ name }) => [name, 1])) };
    const agents = new Map<string, AgentState>([["feat/3", "changing"], ["feat/12", "changing"]]);
    expect(branchesOf({ refs, past, agents }).slice(1)).toEqual(["  feat/1", "  feat/2", "  changing feat/3", "  feat/4", "  feat/5", "  feat/6", "  feat/7", "  feat/8", "  changing feat/12", "> branches/more 4"]);
  });

  it("says where a stash will go, and leaves out a section of none and a worktree alone", () => {
    const alone = refsWith({ worktrees: REFS.worktrees.slice(0, 1) });
    expect(read({ refs: alone, folds: new Map([["stashes", true]]), hasOntology: false }).map(said)).toEqual(["changes", "history", "v branches 1", "v stashes 0", "noStashes"]);
  });

  it("calls a stash by the person's words, else by its branch and not by the commit it was made on", () => {
    const stash = { hash: at(9), message: "raise the price", isNamed: false, branch: "notes", madeAt: null };
    const refs = refsWith({ stashes: [stash, { ...stash, hash: at(8), message: "half done", isNamed: true }, { ...stash, hash: at(7), branch: null }] });
    const rows = read({ refs, folds: new Map([["stashes", true]]) }).map(said);
    expect(rows.slice(rows.indexOf("v stashes 3") + 1)).toEqual(["  notes", "  half done", "  raise the price"]);
  });

  it("while words are typed, lists what matches flat, out of every fold, and says where nothing does", () => {
    const folds = new Map([["remotes", true]]);
    const shown = (typed: string) => read({ typed, folds }).map(said).slice(3);
    expect(shown(" CHAT ")).toEqual(["feat/chat", "team/origin/feat/chat", "chat", ...FOOT]);
    expect(shown("fix/map")).toEqual(["fix/map", ...FOOT]);
    expect(shown("feat/list"), "the checked-out one is found too, and by its worktree").toEqual(["feat/list", "here", ...FOOT]);
    expect(shown("nothing like it")).toEqual(["noMatch", ...FOOT]);
  });

  it("counts and tells of the names that were not read", () => {
    const many = { ...REFS, leftOut: { ...REFS.leftOut, tags: 1204 } };
    expect(read({ refs: many, folds: new Map([["tags", true]]) }).map(said)).toEqual(expect.arrayContaining(["v tags 1205", "  v1", "+1204"]));
  });

  it("goes from a folded branch to its fold, and from there to the section", () => {
    const rows = read({ folds: new Map([["branches/in-default", true]]) });
    const map = rows.findIndex((row) => row.key === "branch:fix/map");
    expect(rows[rowOver(rows, map)]!.key).toBe("branches/in-default");
    expect(rows[rowOver(rows, rowOver(rows, map))]!.key).toBe("branches");
  });
});

it("opens what the place looked at is folded into, and nothing for the checked-out branch", () => {
  const need = branchesByNeed(REFS, COUNTED, NOBODY);
  expect(foldsOver(REFS, need, { kind: "branch", name: "fix/map" })).toEqual(["branches", "branches/in-default"]);
  expect(foldsOver(REFS, need, { kind: "branch", name: "feat/chat" })).toEqual(["branches"]);
  expect(foldsOver(REFS, need, { kind: "branch", name: "feat/list" })).toEqual([]);
  expect(foldsOver(REFS, need, { kind: "remote", name: "team/origin/feat/chat" })).toEqual(["remotes", "remotes/team/origin"]);
});

it("finds where the commits of each place begin, and none for a name that is gone", () => {
  expect(lookedAt(REFS, { kind: "remote", name: "team/origin/feat/chat" })).toMatchObject({ start: at(6) });
  expect(lookedAt(REFS, { kind: "worktree", path: "/work/chat" })).toMatchObject({ start: at(8), name: at(8).slice(0, 7), branch: null });
  expect(lookedAt(REFS, { kind: "branch", name: "gone" })).toBeNull();
});

it.each(["changes", "branch:feat/a:b", "worktree:/a b/c", `stash:${at(9)}`, `left:${at(9)}`])("names %s in the address and reads it back", (id) => {
  expect(placeId(placeOfId(id)!)).toBe(id);
});
it.each(["", "branch:", "elsewhere", "folder:/x"])("reads %j as no place", (id) => expect(placeOfId(id)).toBeNull());

it("keeps a commit that was left behind first among the branches, until a branch stands at it", () => {
  expect(branchesOf({ left: [{ hash: at(70), title: "try a wider list" }] })[0]).toBe("  try a wider list");
  const held = REFS.branches.find((branch) => !branch.isCurrent)!.hash;
  expect(branchesOf({ left: [{ hash: held, title: "try a wider list" }] })[0]).toBe("  main");
});

it("has a place for GitHub after History only where origin names it", () => {
  const places = (hasGithub: boolean) => read({ hasGithub }).filter((row) => row.kind === "place").map((row) => row.key);
  expect(places(true)).toEqual(["changes", "history", "github", "ontology"]);
  expect(places(false)).toEqual(["changes", "history", "ontology"]);
});
