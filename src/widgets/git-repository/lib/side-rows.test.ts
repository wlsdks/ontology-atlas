import { describe, expect, it } from "vitest";

import { branchLike, refsWith } from "@/tests/helpers/repository-refs";

import { placeId, placeOfId } from "./git-place";
import { lookedAt } from "./looked-at";
import { foldsOver, rowOver, sideRows, type SideRow } from "./side-rows";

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
  if (row.kind === "name") return `${"  ".repeat(row.level)}${row.name}`;
  if (row.kind === "note") return row.says === "more" ? `+${row.count}` : row.says;
  if (row.kind === "section" || row.kind === "folder") return `${row.isOpen ? "v" : ">"} ${row.key} ${row.count}`;
  return row.key;
};
const read = (more: Partial<Parameters<typeof sideRows>[0]> = {}) => sideRows({ refs: REFS, folds: new Map(), typed: "", changes: 0, hasOntology: true, ...more });

describe("sideRows", () => {
  it("stands the checked-out branch first under its whole name, then the default one, the others, closed folders, and a name that shares its folder with none", () => {
    expect(read().map(said)).toEqual([
      "changes", "history", "ontology",
      "v branches 6", "  feat/list", "  main", "  notes", "> branches/feat 2", "  fix/map",
      "> remotes 1", "> tags 1", "> stashes 0", "> worktrees 2",
    ]);
  });

  it("says where a stash will go, and leaves out a section of none and a worktree alone", () => {
    const alone = refsWith({ worktrees: REFS.worktrees.slice(0, 1) });
    expect(read({ refs: alone, folds: new Map([["stashes", true]]), hasOntology: false }).map(said)).toEqual(["changes", "history", "v branches 1", "  main", "v stashes 0", "noStashes"]);
  });

  it("while words are typed, opens every section and folder that holds one, and says where nothing does", () => {
    expect(read({ typed: " CHAT " }).map(said).slice(3)).toEqual(["v branches 1", "v branches/feat 1", "    chat", "v remotes 1", "v remotes/team/origin 1", "    feat/chat", "v worktrees 1", "  chat"]);
    expect(read({ typed: "nothing like it" }).map(said).slice(3)).toEqual(["noMatch"]);
  });

  it("counts and tells of the names that were not read", () => {
    const many = { ...REFS, leftOut: { ...REFS.leftOut, tags: 1204 } };
    expect(read({ refs: many, folds: new Map([["tags", true]]) }).map(said)).toEqual(expect.arrayContaining(["v tags 1205", "  v1", "+1204"]));
  });

  it("goes from a name to the folder over it, and from there to its section", () => {
    const rows = read({ folds: new Map([["branches/feat", true]]) });
    const chat = rows.findIndex((row) => row.key === "branch:feat/chat");
    expect(rows[rowOver(rows, chat)]!.key).toBe("branches/feat");
    expect(rows[rowOver(rows, rowOver(rows, chat))]!.key).toBe("branches");
  });
});

it("names the commit that is checked out alone over the branches, with none of them current", () => {
  const alone = refsWith({ head: { kind: "detached", hash: at(9) }, branches: [branchLike("main", at(2))] });
  expect(read({ refs: alone }).map(said).slice(3, 6)).toEqual(["v branches 1", "head", "  main"]);
});

it("opens what stands over the branch looked at, and nothing more over the checked-out one", () => {
  expect(foldsOver(REFS, { kind: "branch", name: "feat/chat" })).toEqual(["branches", "branches/feat"]);
  expect(foldsOver(REFS, { kind: "branch", name: "feat/list" })).toEqual(["branches"]);
  expect(foldsOver(REFS, { kind: "remote", name: "team/origin/feat/chat" })).toEqual(["remotes", "remotes/team/origin"]);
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

it("keeps a commit that was left behind under the checked-out branch, until a branch stands at it", () => {
  const under = (left: { hash: string; title: string }[]) => {
    const rows = read({ left });
    const now = rows.findIndex((row) => row.kind === "name" && row.branch?.isCurrent === true);
    return rows[now + 1];
  };
  expect(under([{ hash: at(70), title: "try a wider list" }])).toMatchObject({ key: `left:${at(70)}`, name: "try a wider list", isLeft: true });
  const held = REFS.branches.find((branch) => !branch.isCurrent)!.hash;
  expect(under([{ hash: held, title: "try a wider list" }])).not.toHaveProperty("isLeft");
});
