import { describe, expect, it } from "vitest";

import { firstLibraryIndexSegment } from "./library-preferences";

describe("the Wiki's first place before a person chooses one", () => {
  it.each([
    { sources: 0, wikiPages: 0, place: "wiki" },
    { sources: 0, wikiPages: 3, place: "wiki" },
    { sources: 5, wikiPages: 3, place: "wiki" },
    { sources: 5, wikiPages: 0, place: "sources" },
  ] as const)("opens $place with $sources sources and $wikiPages pages", ({ sources, wikiPages, place }) => {
    expect(firstLibraryIndexSegment({ sources, wikiPages })).toBe(place);
  });
});
