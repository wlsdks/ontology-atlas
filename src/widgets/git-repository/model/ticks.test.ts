import { describe, expect, it } from "vitest";

import { afterCommit, begin, canSelectMore, isLate, isTicked, keepListed, leftOutOf, NO_TICKS, setTick, tickOnly, toggleAll, type Ticks } from "./ticks";

type Row = Parameters<typeof isTicked>[1];
const row = (path: string, more: Partial<Row> = {}): Row => ({ path, startsTicked: true, leftOut: null, noTick: null, ...more });
const secret = row(".env", { startsTicked: false, leftOut: "secret" });
const partly = row("partly.ts", { startsTicked: false, leftOut: "partlyStaged" });
const large = row("film.mov", { startsTicked: false, leftOut: "tooLarge" });
const conflict = row("clash.ts", { startsTicked: false, noTick: "conflict" });
const ticked = (ticks: Ticks, rows: Row[]) => rows.filter((each) => isTicked(ticks, each)).map((each) => each.path);

describe("ticks", () => {
  it("starts as Rust proposes", () => {
    expect(ticked(NO_TICKS, [row("a"), secret, partly, conflict])).toEqual(["a"]);
  });

  it("keeps a file the person unticked unticked, also when Rust proposes it again after a commit", () => {
    const ticks = setTick(NO_TICKS, [row("a"), row("b")], "a", false);
    expect(ticked(keepListed(ticks, [row("a")]), [row("a")])).toEqual([]);
  });

  it("lets a file that appears after the person began arrive unticked, and says it is late until they choose", () => {
    const began = begin(NO_TICKS, [row("a")]);
    const late = row("late.ts");
    expect(ticked(began, [row("a"), late])).toEqual(["a"]);
    expect(isLate(began, late)).toBe(true);
    expect(isLate(began, row("a"))).toBe(false);
    const chosen = setTick(began, [row("a"), late], "late.ts", true);
    expect(ticked(chosen, [row("a"), late])).toEqual(["a", "late.ts"]);
    expect(isLate(chosen, late)).toBe(false);
  });

  it("says nothing is late before the person began, and ticks what Rust proposes", () => {
    expect(isLate(NO_TICKS, row("a"))).toBe(false);
    expect(ticked(NO_TICKS, [row("a"), row("late.ts")])).toEqual(["a", "late.ts"]);
  });

  it("never lets Rust's later proposal raise the count once the person began", () => {
    const began = begin(NO_TICKS, [row("a"), row("b", { startsTicked: false })]);
    expect(ticked(began, [row("a"), row("b", { startsTicked: true })])).toEqual(["a"]);
  });

  it("drops a file that turned into one needing its own press, unless the person ticked it by hand", () => {
    const began = begin(NO_TICKS, [row("partly.ts")]);
    expect(ticked(began, [partly])).toEqual([]);
    expect(ticked(setTick(NO_TICKS, [row("partly.ts")], "partly.ts", true), [partly])).toEqual(["partly.ts"]);
  });

  it("selects all but the exceptions, and leaves one ticked by hand as it is", () => {
    const rows = [row("a", { startsTicked: false }), secret, partly, large, conflict];
    const all = toggleAll(NO_TICKS, rows);
    expect(ticked(all, rows)).toEqual(["a"]);
    const withSecret = toggleAll(setTick(NO_TICKS, rows, ".env", true), rows);
    expect(ticked(withSecret, rows)).toEqual(["a", ".env"]);
  });

  it("clears every tick, one made by hand too, when nothing more would be selected", () => {
    const rows = [row("a"), secret, conflict];
    const ticks = setTick(NO_TICKS, rows, ".env", true);
    expect(canSelectMore(ticks, rows)).toBe(false);
    expect(ticked(toggleAll(ticks, rows), rows)).toEqual([]);
  });

  it("over a narrowed list ticks and clears only what is in view", () => {
    const rows = [row("a"), row("b"), row("c")];
    const cleared = toggleAll(NO_TICKS, rows, [rows[1]!]);
    expect(ticked(cleared, rows)).toEqual(["a", "c"]);
    expect(rows.some((each) => isLate(cleared, each)), "one out of view is no new file").toBe(false);
    expect(ticked(toggleAll(cleared, rows, [rows[1]!]), rows)).toEqual(["a", "b", "c"]);
  });

  it("chooses the files in view and no other with one press, an exception only when it was ticked by itself", () => {
    const rows = [row("a"), row("b"), secret, conflict];
    const only = tickOnly(NO_TICKS, rows, [rows[0]!, secret, conflict])!;
    expect({ count: only.count, ticked: ticked(only.ticks, rows) }).toEqual({ count: 1, ticked: ["a"] });
    expect(tickOnly(only.ticks, rows, [rows[0]!]), "it stands already").toBeNull();
    expect(tickOnly(NO_TICKS, rows, [secret]), "it would leave nothing").toBeNull();
    expect(ticked(tickOnly(setTick(NO_TICKS, rows, ".env", true), rows, [secret])!.ticks, rows)).toEqual([".env"]);
  });

  it("keeps a file out that the person left out, though the list was without it, also after the next commit", () => {
    const rows = [row("a"), row("b"), secret];
    const away = keepListed(setTick(NO_TICKS, rows, "b", false), [row("a")]);
    expect(ticked(away, rows)).toEqual(["a"]);
    expect(isLate(away, row("b"))).toBe(false);
    const next = afterCommit(leftOutOf(away, [row("a")]));
    expect(ticked(next, rows)).toEqual(["a"]);
  });

  it("leaves out of the next commit what stood unticked before it went", () => {
    const began = begin(NO_TICKS, [row("a"), row("b", { startsTicked: false })]);
    expect(leftOutOf(began, [row("a")])).toEqual(["b"]);
    expect(leftOutOf(setTick(began, [row("a")], "b", true), [row("a")])).toEqual([]);
  });

  it("counts no file that has no tick as left out, and says one that got its tick later is new to choose about", () => {
    const began = begin(NO_TICKS, [row("a"), conflict]);
    expect(leftOutOf(began, [row("a"), conflict])).toEqual([]);
    const settled = row("clash.ts");
    expect(ticked(began, [row("a"), settled])).toEqual(["a"]);
    expect(isLate(began, settled)).toBe(true);
    expect(leftOutOf(setTick(NO_TICKS, [settled], "clash.ts", false), [conflict])).toEqual(["clash.ts"]);
  });

  it("forgets that a file was chosen once it left the list, so its next change is chosen anew", () => {
    const ticks = setTick(NO_TICKS, [secret, row("a")], ".env", true);
    const after = keepListed(ticks, [row("a")]);
    expect(isTicked(after, secret)).toBe(false);
    expect(isLate(after, secret)).toBe(true);
  });

  it("answers the same object when a read changed nothing, so nothing is drawn again", () => {
    const ticks = setTick(NO_TICKS, [row("a")], "a", false);
    expect(keepListed(ticks, [row("a"), row("b")])).toBe(ticks);
    expect(begin(ticks, [row("a")])).toBe(ticks);
  });

  it("never ticks a file that has no tick, whatever was chosen before", () => {
    expect(isTicked(setTick(NO_TICKS, [row("clash.ts")], "clash.ts", true), conflict)).toBe(false);
  });
});
