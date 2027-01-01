import { expect, it } from "vitest";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { environmentOf } from "../../../../tests/e2e/git/github-answers";
import { foundBeside, namesOfRow } from "./row-names";

const commit = (more: Partial<GitPastCommit> = {}): GitPastCommit => ({
  hash: "a".repeat(40), shortHash: "aaaaaaa", subject: "feat(shop): hold the stock (#7)", author: "Mina", isoTime: "2026-12-28T09:00:00+09:00",
  merge: false, brought: null, broughtBy: null, pullRequestTitle: null, tags: [], ...more,
});
const quiet = { upstream: null, environments: [], found: null };
const said = (tags: string[], more: Partial<Parameters<typeof namesOfRow>[1]> = {}) => {
  const { shown, rest } = namesOfRow({ tags }, { ...quiet, ...more });
  return [shown.map(({ text }) => text).join(" "), rest.length];
};

it("says the remote's place, the tags and the environments in this order, three at most", () => {
  const environments = ["release", "pages"].map((name) => environmentOf(name, "a".repeat(40), 0));
  expect(said(["v1"], { environments })).toEqual(["v1 release pages", 0]);
  expect(said(["v1", "v2"], { upstream: "origin/main", environments })).toEqual(["origin/main v1 v2", 2]);
  expect(said([])).toEqual(["", 0]);
});

it("leads with the name a search found, which would else be one of the others", () => {
  expect(said(["v1", "v2", "v3", "v4"], { found: "V4" })).toEqual(["v4 v1 v2", 1]);
});

it.each([
  ["MINA", "Mina"],
  ["#7", "#7"],
  ["feat", "feat"],
  ["shop", "shop"],
])("a search for %s shows it where the title does not", (found, text) => {
  expect(foundBeside(commit({ tags: ["v1.2.0"] }), found)?.text).toBe(text);
});

it("a search that the title or a tag already shows says nothing more", () => {
  expect(foundBeside(commit(), "stock")).toBeNull();
  expect(foundBeside(commit({ tags: ["v1.2.0"] }), "v1")).toBeNull();
});
