import { describe, expect, it } from "vitest";

import { walkNoticeLines } from "./walk-notice";

const t = (key: string, values?: { count: number; names: string }) =>
  values ? `${key}(${values.count}: ${values.names})` : key;

describe("walkNoticeLines", () => {
  it("says which skipped build output folders hold notes, so none leaves the map unsaid", () => {
    expect(
      walkNoticeLines({ walkTruncated: true, prunedDirs: ["build", "node_modules"], skippedNoteDirs: ["build"] }, t),
    ).toEqual([
      "sourceContract.filesTruncated",
      "sourceContract.filesSkippedNotes(1: build)",
      "sourceContract.filesPruned(2: build · node_modules)",
    ]);
  });

  it("says nothing when the walk left nothing out", () => {
    expect(walkNoticeLines({}, t)).toEqual([]);
  });
});
