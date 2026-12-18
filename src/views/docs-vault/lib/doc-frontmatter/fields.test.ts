import { describe, expect, it } from "vitest";
import { collectCodeLocations } from "./fields";

describe("collectCodeLocations", () => {
  it("keeps only code paths, trimmed and deduplicated, in the order written", () => {
    expect(
      collectCodeLocations([" src/a/b.ts ", "elements/cart", "src/a/b.ts", 3, "", "src/z/y.tsx"]),
    ).toEqual(["src/a/b.ts", "src/z/y.tsx"]);
  });

  it("is empty for a value that is not a list", () => {
    expect(collectCodeLocations("src/a/b.ts")).toEqual([]);
    expect(collectCodeLocations(undefined)).toEqual([]);
  });
});
