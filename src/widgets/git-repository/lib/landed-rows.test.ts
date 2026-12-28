import { expect, it } from "vitest";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import { eachChangeOnce, landedRows, type MergedCommits } from "./landed-rows";

const commit = (hash: string, brought: number | null = null): GitPastCommit => ({
  hash, shortHash: hash, subject: "", author: "", isoTime: "", merge: brought !== null, brought, broughtBy: null, pullRequestTitle: null, tags: [],
});
const shown = (opened: string[], merged: Record<string, MergedCommits> = {}) =>
  landedRows([commit("m", 3), commit("one", 1), commit("p")], new Set(opened), new Map(Object.entries(merged))).map((row) =>
    row.kind === "rest" ? `rest ${row.count}` : `${row.kind} ${row.commit.hash}${row.kind === "merged" && row.isLast ? " last" : ""}`,
  );

it("puts what a merge brought under it once it is opened", () => {
  expect(shown([])).toEqual(["landed m", "landed one", "landed p"]);
  expect(shown(["m"])).toEqual(["landed m", "rest null", "landed one", "landed p"]);
  const whole = { commits: [commit("a"), commit("b"), commit("c")], more: false };
  expect(shown(["m"], { m: whole })).toEqual(["landed m", "merged a", "merged b", "merged c last", "landed one", "landed p"]);
  expect(shown(["m"], { m: { commits: [commit("a")], more: true } })).toEqual(["landed m", "merged a", "rest 2", "landed one", "landed p"]);
});

it("opens neither a plain commit nor a merge of one, which its row already says", () => {
  expect(shown(["p", "one"])).toEqual(["landed m", "landed one", "landed p"]);
});

it("says a change once in a search that found a merge and its one commit", () => {
  const by = (hash: string, merge: string, brought: number) => ({ ...commit(hash), broughtBy: { hash: merge, subject: "", brought } });
  const found = [commit("one", 1), by("own", "one", 1), commit("m", 3), by("part", "m", 3), by("alone", "not found", 1)];
  expect(eachChangeOnce(found).map((each) => each.hash)).toEqual(["one", "m", "part", "alone"]);
});
