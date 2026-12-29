import { describe, expect, it } from "vitest";

import type { LocalBranch } from "@/shared/contract/git-history";

import { nameAsTyped, prefixesOf, wholeName } from "./new-branch-name";

const branch = (name: string, committedAt: string | null) => ({ name, committedAt }) as LocalBranch;

describe("the name of a new branch", () => {
  it("offers the beginnings of the repository's own branches, the one used last first and each once", () => {
    const branches = [branch("feat/a", "2026-12-01T00:00:00Z"), branch("main", "2026-12-29T00:00:00Z"), branch("fix/b", "2026-12-20T00:00:00Z"), branch("feat/c", "2026-12-28T00:00:00Z"), branch("docs/d", null)];
    expect(prefixesOf(branches)).toEqual(["feat/", "fix/", "docs/"]);
    expect(prefixesOf([branch("main", null)])).toEqual([]);
  });

  it("turns blanks into hyphens and takes a beginning that is typed out", () => {
    expect(nameAsTyped("one bar  for", "feat/")).toEqual({ prefix: "feat/", rest: "one-bar-for" });
    expect(nameAsTyped("fix/lane", "feat/")).toEqual({ prefix: "fix/", rest: "lane" });
    expect(nameAsTyped("team/kim/lane", "feat/")).toEqual({ prefix: "team/", rest: "kim/lane" });
    expect(nameAsTyped(" 막대 하나", "")).toEqual({ prefix: "", rest: "막대-하나" });
  });

  it("is empty until something stands behind the beginning, and drops a hyphen that waits for a word", () => {
    expect(wholeName({ prefix: "feat/", rest: "" })).toBe("");
    expect(wholeName({ prefix: "feat/", rest: "-" })).toBe("");
    expect(wholeName({ prefix: "feat/", rest: "one-bar-" })).toBe("feat/one-bar");
  });
});
