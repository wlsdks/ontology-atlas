import { expect, it } from "vitest";

import type { ListItem } from "./list-items";
import { ownLane } from "./own-lane";

const row = (index: number): ListItem => ({ kind: "row", key: `row ${index}`, height: 28, index });
const day = (key: string): ListItem => ({ kind: "day", key, height: 28, isoTime: key, at: 0 });
const cut: ListItem = { kind: "cut", key: "cut", height: 40 };
const said = (items: ListItem[], ownRows: number) => ownLane(items, ownRows).map(({ kind, from, to }) => `${kind} ${from}-${to}`);

it("runs from the middle of the first commit to the middle of the cut, past the days between", () => {
  expect(said([day("today"), row(0), day("yesterday"), row(1), cut, row(2)], 2)).toEqual(["line 42-132", "tick 132-132"]);
});

it("runs on without a tick while the cut is not read, and is not there where nothing is the branch's own", () => {
  expect(said([day("today"), row(0), row(1)], 2)).toEqual(["line 42-84"]);
  expect(said([day("today"), row(0)], 0)).toEqual([]);
});
