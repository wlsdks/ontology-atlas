import { expect, it } from "vitest";

import { mergedAlone, readSubject } from "./read-subject";

const read = (subject: string, pullRequestTitle: string | null = null) => {
  const { kind, scope, title, pullRequest } = readSubject({ subject, pullRequestTitle });
  return [kind, scope, title, pullRequest];
};

it("takes a conventional subject apart", () => {
  expect(read("fix(release): give the Mac build twice its time (#5446)")).toEqual(["fix", "release", "give the Mac build twice its time", 5446]);
  expect(read("feat!: run agents on Windows")).toEqual(["feat", null, "run agents on Windows", null]);
  expect(read("Fold the list (#12)")).toEqual([null, null, "Fold the list", 12]);
});

it("keeps the type and the scope as they are written, up to the colon", () => {
  const prefixOf = (subject: string) => readSubject({ subject, pullRequestTitle: null }).prefix;
  expect(["fix(undo): keep it (#3)", "feat(api)!: drop it", "chore: cut it", "Fold the list"].map(prefixOf)).toEqual(["fix(undo):", "feat(api)!:", "chore:", null]);
});

it("reads GitHub's merge by the title of its pull request", () => {
  expect(read("Merge pull request #7 from jun/whole", "feat(shop): sell the whole shop")).toEqual(["feat", "shop", "sell the whole shop", 7]);
  expect(read("Merge pull request #7 from jun/whole")).toEqual([null, null, "Merge pull request #7 from jun/whole", null]);
});

it("leaves a subject in another form whole", () => {
  for (const subject of ["Merge branch 'side'", "note: call the shop", "fix:", "fix(shop):", "(#12)", "주문 취소 문서를 더한다", ""]) {
    expect(read(subject)).toEqual([null, null, subject, null]);
  }
});

it("says of a merge that Git named only what was merged, and leaves a person's words alone", () => {
  expect(mergedAlone("Merge remote-tracking branch 'origin/main' into feat/work-list")).toBe("Merge origin/main");
  expect(mergedAlone("Merge branch 'fix/tabs' into main")).toBe("Merge fix/tabs");
  expect(mergedAlone("Merge branch 'fix/tabs'")).toBe("Merge fix/tabs");
  for (const own of ["Merge branch 'fix/tabs' into main, tests left out", "Merge pull request #7 from a/b", "Merge the two lists"]) expect(mergedAlone(own)).toBe(own);
});
