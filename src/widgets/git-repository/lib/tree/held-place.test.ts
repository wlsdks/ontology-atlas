import { expect, it } from "vitest";

import type { ListItem } from "../list-items";
import { movedBy } from "./held-place";

const column = (...keys: string[]): ListItem[] => keys.map((key, index) => ({ kind: "row", key, height: 32, index }));

it("tells how far the row being read went when others came above it", () => {
  expect(movedBy(column("a", "b", "c"), column("new", "a", "b", "c"), 40)).toBe(32);
});

it("goes by the next row that still stands where the one being read is gone", () => {
  expect(movedBy(column("a", "b", "c"), column("a", "c"), 40)).toBe(-32);
  expect(movedBy(column("a"), column("z"), 0)).toBe(0);
});
