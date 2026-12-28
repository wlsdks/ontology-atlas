import { expect, it } from "vitest";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { besideTitle } from "./beside-title";

const commit = (more: Partial<GitPastCommit> = {}): GitPastCommit => ({
  hash: "a".repeat(40), shortHash: "aaaaaaa", subject: "feat(shop): hold the stock (#7)", author: "Mina", isoTime: "2026-12-28T09:00:00+09:00",
  merge: false, brought: null, broughtBy: null, pullRequestTitle: null, tags: [], ...more,
});
const quiet = { upstream: null, otherAuthor: null, found: null };

it("says the rarest fact alone: the remote's place, a tag, another person, the area", () => {
  const tagged = commit({ tags: ["v1.2.0"] });
  expect(besideTitle(tagged, { ...quiet, upstream: "origin/main", otherAuthor: "Jun" })).toEqual({ text: "origin/main", isMark: true });
  expect(besideTitle(tagged, { ...quiet, otherAuthor: "Jun" })).toEqual({ text: "v1.2.0", isMark: true });
  expect(besideTitle(commit(), { ...quiet, otherAuthor: "Jun" })).toEqual({ text: "Jun", isMark: false });
  expect(besideTitle(commit(), quiet)).toEqual({ text: "shop", isMark: false });
  expect(besideTitle(commit({ subject: "hold the stock" }), quiet)).toBeNull();
});

it.each([
  ["MINA", "Mina"],
  ["#7", "#7"],
  ["feat", "feat"],
  ["shop", "shop"],
  ["v1", "v1.2.0"],
])("a search for %s shows it where the title does not", (found, text) => {
  expect(besideTitle(commit({ tags: ["v1.2.0"] }), { ...quiet, upstream: "origin/main", found })?.text).toBe(text);
});

it("a search the title already shows leaves the row as it was", () => {
  expect(besideTitle(commit(), { ...quiet, found: "stock" })?.text).toBe("shop");
});
