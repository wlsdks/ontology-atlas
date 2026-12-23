import { expect, it } from "vitest";

import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitStopped } from "@/shared/lib/git/repository/merge";

import { othersAtStop, takenAlong } from "./others-at-stop";

const row = (path: string, staged: GitChangedRow["staged"] = "none") => ({ path, staged }) as GitChangedRow;
const merge = (more: Partial<GitStopped> = {}) =>
  ({ operation: "merge", files: [{ path: "both.ts" }], clean: 1, cleanPaths: ["theirs.ts"], abort: "offered", ...more }) as GitStopped;
const rows = [row("both.ts"), row("theirs.ts", "whole"), row("edited.ts"), row("half.ts", "partly"), row("mine.ts", "whole")];
const read = (stopped: GitStopped | null, total = rows.length) => ({ rows, total, stopped });

it("tells the person's own files from those of the merge, and which of them are staged", () => {
  expect(othersAtStop(read(merge())).map(({ path }) => path)).toEqual(["edited.ts", "half.ts", "mine.ts"]);
  expect(takenAlong(read(merge()))).toEqual(["half.ts", "mine.ts"]);
});

it("names no file where the merge's own were not all given", () => {
  for (const untold of [read(merge({ clean: 2 })), read(merge(), 12_406)]) {
    expect(othersAtStop(untold)).toEqual([]);
    expect(takenAlong(untold)).toBeNull();
  }
});

it("cannot name the staged ones where Git gave no result of the merge to compare with", () => {
  const old = read(merge({ abort: "gitTooOld", clean: 3, cleanPaths: ["theirs.ts", "half.ts", "mine.ts"] }));
  expect(othersAtStop(old).map(({ path }) => path)).toEqual(["edited.ts"]);
  expect(takenAlong(old)).toBeNull();
});

it("leaves another act and a folder that is not stopped as they are", () => {
  expect(othersAtStop(read(merge({ operation: "rebase", clean: 0, cleanPaths: [] })))).toEqual([]);
  expect(othersAtStop(read(null))).toEqual([]);
});
