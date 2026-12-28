import { expect, it } from "vitest";

import { hasLeft, type PastCommits } from "./use-past-commits";

const read = (names: string, more = true): PastCommits => ({
  commits: [...names].map((hash) => ({ hash, shortHash: hash, subject: "", author: "", isoTime: "", merge: false, brought: null, broughtBy: null, pullRequestTitle: null, tags: [] })), from: names[0]!, more, query: null, head: names[0]!,
});

it("tells a commit the branch lost from one that is only further down", () => {
  const before = read("edcba");
  // Amended, and taken back.
  expect(hasLeft("e", before, read("fdcba"))).toBe(true);
  expect(hasLeft("e", before, read("dcba"))).toBe(true);
  expect(hasLeft("d", before, read("fdcba"))).toBe(false);
  // One made on top pushes the last of the page to the next one.
  expect(hasLeft("a", before, read("fedcb"))).toBe(false);
  // Another branch, read to its end or not as far as where the two meet.
  expect(hasLeft("a", before, read("xyz", false))).toBe(true);
  expect(hasLeft("a", before, read("xyz"))).toBe(false);
  // Found by a search, further down than the list was read.
  expect(hasLeft("9", before, read("fdcba"))).toBe(false);
});
