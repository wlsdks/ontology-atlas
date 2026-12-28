import { expect, it } from "vitest";

import type { ListItem } from "../../lib/list-items";
import { laneOf } from "./Lane";

const row = (index: number): ListItem => ({ kind: "row", key: `row ${index}`, height: 32, index });
const day = (key: string): ListItem => ({ kind: "heading", key, height: 32, text: key });
const cut: ListItem = { kind: "cut", key: "cut", height: 40 };

it("runs from the middle of the first commit to the middle of the cut, past the days between", () => {
  expect(laneOf([day("today"), row(0), day("yesterday"), row(1), cut, row(2)], 2)).toEqual({ from: 48, to: 148, hasTick: true });
});

it("runs on without a tick while the cut is not read, and is not there where nothing is the branch's own", () => {
  expect(laneOf([day("today"), row(0), row(1)], 2)).toEqual({ from: 48, to: 96, hasTick: false });
  expect(laneOf([day("today"), row(0)], 0)).toBeNull();
});
