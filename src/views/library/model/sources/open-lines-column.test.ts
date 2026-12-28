import { describe, expect, it } from "vitest";

import type { DomainOpenLines } from "@/shared/contract/vault";

import { columnFrom, domainKey } from "./open-lines-column";

const group = (slug: string | null, count: number): DomainOpenLines => ({
  domain: slug === null ? null : { slug, name: slug },
  lines: Array.from({ length: count }, (_, index) => ({ slug: `capabilities/${index}`, concept: "C", line: index + 1, statement: `S${index}`, section: "Uncertainty" })),
});
const domains = [group("domains/a", 4), group("domains/b", 3), group(null, 2)];
const sizes = (root: string, reach: number) => {
  const { shown, hasMore } = columnFrom(domains, root, reach);
  return { shown: shown.map((one) => [domainKey(one), one.lines.length]), hasMore };
};

describe("columnFrom", () => {
  it("starts at the chosen domain and goes on with those after it", () => {
    expect(sizes("domains/b", 60)).toEqual({ shown: [["domains/b", 3], ["", 2]], hasMore: false });
    expect(sizes("", 60)).toEqual({ shown: [["", 2]], hasMore: false });
  });

  it("starts at the first when the chosen one is gone from the folder", () => {
    expect(sizes("domains/gone", 60).shown[0]).toEqual(["domains/a", 4]);
  });

  it("stops at the lines it may show and says that more wait", () => {
    expect(sizes("domains/a", 6)).toEqual({ shown: [["domains/a", 4], ["domains/b", 2]], hasMore: true });
    expect(sizes("domains/a", 7)).toEqual({ shown: [["domains/a", 4], ["domains/b", 3]], hasMore: true });
    expect(sizes("domains/a", 9)).toEqual({ shown: [["domains/a", 4], ["domains/b", 3], ["", 2]], hasMore: false });
  });
});
