import { expect, it } from "vitest";

import { fileOf, requestOf } from "@/tests/helpers/agent-changes";

import { canBeTakenBack, filesIn, groupsOf, standsAs } from "./groups";

const requests = [
  requestOf("newest", { ticket: null, task: "b", taskTitle: "Tidy" }),
  requestOf("second", { agent: "codex" }),
  requestOf("first", { files: [fileOf("src/price.ts"), fileOf("src/tax.ts", { how: "added" })] }),
];
const drawn = (by: Parameters<typeof groupsOf>[1]) => groupsOf(requests, by).map(({ number, name, requests: held }) => [number, name, ...held.map(({ id }) => id)]);

it("groups the same requests by ticket, task and agent, those without a ticket at the end", () => {
  expect(drawn("ticket")).toEqual([["T-12", "Prices with tax", "second", "first"], [null, null, "newest"]]);
  expect(drawn("task")).toEqual([[null, "Tidy", "newest"], [null, "Show the price with tax", "second", "first"]]);
  expect(drawn("agent")).toEqual([[null, "claude", "newest", "first"], [null, "codex", "second"]]);
});

it("counts a file once, however many requests changed it", () => {
  expect(filesIn(requests)).toBe(2);
  expect(filesIn([requests[0]!, requestOf("elsewhere", { folder: "/work/other" })])).toBe(2);
});

it("tells what still stands from what was taken back or never had a copy", () => {
  const taken = fileOf("a.ts", { isTakenBack: true });
  const of = (...files: ReturnType<typeof fileOf>[]) => [requestOf("one", { files })];
  expect([standsAs(of(fileOf("a.ts"))), standsAs(of(taken, fileOf("b.ts"))), standsAs(of(taken))]).toEqual(["here", "partly", "takenBack"]);
  expect([canBeTakenBack(of(taken, fileOf("b.ts"))), canBeTakenBack(of(taken)), canBeTakenBack(of(fileOf("big.bin", { isKept: false })))]).toEqual([true, false, false]);
});
