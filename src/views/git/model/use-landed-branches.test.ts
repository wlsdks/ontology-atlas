import { expect, it } from "vitest";

import { branchLike, refsWith } from "@/tests/helpers/repository-refs";
import { tipsToAsk } from "./use-landed-branches";

const refs = refsWith({
  head: { kind: "branch", name: "main", hash: "m" },
  branches: [branchLike("main", "m", { isCurrent: true }), branchLike("a", "a1"), branchLike("same-as-a", "a1"), branchLike("b", "b1"), branchLike("whole", "w1"), branchLike("elsewhere", "e1", { openIn: "/work/other" })],
  remotes: [{ name: "origin", branches: [{ name: "main", hash: "o1", subject: "", committedAt: null }], leftOut: 0 }],
});
const past = { defaultBranch: "main", against: "origin/main", commits: { main: 0, a: 2, "same-as-a": 2, b: 1, whole: 0, elsewhere: 3 }, likelyKept: [] };
const NONE = new Set<string>();

it("asks once for each commit that the default branch lacks and no other folder has open", () => {
  expect(tipsToAsk(refs, past, {}, NONE)).toEqual(["a1", "b1"]);
  expect(tipsToAsk(refs, past, {}, new Set(["a1 o1"]))).toEqual(["b1"]);
});

it("asks again of each once the default branch moved, as it may have landed or been taken back", () => {
  const known = { a1: { landedAs: null, base: "o1" }, b1: { landedAs: "c", base: "o1" } };
  expect(tipsToAsk(refs, past, known, NONE)).toEqual([]);
  expect(tipsToAsk(refs, past, { a1: { landedAs: null, base: "o0" }, b1: { landedAs: "c", base: "o0" } }, new Set(["a1 o0", "b1 o0"]))).toEqual(["a1", "b1"]);
});
