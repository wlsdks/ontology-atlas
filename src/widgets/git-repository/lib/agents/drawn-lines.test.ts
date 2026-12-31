import { expect, it } from "vitest";

import type { Row, Shows } from "@/shared/contract/agent-changes";

import { drawnLines } from "./drawn-lines";

const row = (at: number, change: "same" | "added" = "same", text = `line ${at}`): Row => ({ kind: "line", line: { change, text, before: change === "added" ? null : at, after: at, cut: null, end: "lf" } });
const shown = (rows: Row[]): Shows => ({ kind: "rows", rows, added: 0, removed: 0, encoding: "utf8" });
const drawn = (rows: Row[]) => drawnLines(shown(rows))!.map(({ kind, new: at, pieces }) => (kind === "gap" ? "gap" : `${kind} ${at} ${pieces[0]!.text}`));

it("keeps three lines around a change and says where others are left out", () => {
  const rows = Array.from({ length: 20 }, (_, index) => row(index + 1, index === 9 || index === 17 ? "added" : "same"));
  expect(drawn(rows)).toEqual([
    ...[7, 8, 9].map((at) => `same ${at} line ${at}`), "added 10 line 10", ...[11, 12, 13].map((at) => `same ${at} line ${at}`),
    "gap",
    ...[15, 16, 17].map((at) => `same ${at} line ${at}`), "added 18 line 18", ...[19, 20].map((at) => `same ${at} line ${at}`),
  ]);
  expect(drawn([{ kind: "gap", rows: 90 }, row(91, "added"), { kind: "gap", rows: 4 }])).toEqual(["added 91 line 91"]);
});

it("spells out a letter that would hide or reorder what is read", () => {
  expect(drawn([row(1, "added", "ok\u202Eko")])).toEqual([String.raw`added 1 ok\u{202e}ko`]);
});

it("has no lines for what is no text", () => {
  expect(drawnLines({ kind: "binary" })).toBeNull();
});
