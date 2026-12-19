import { describe, expect, it } from "vitest";

import { historyRead, historySource, type HistorySourceFacts } from "./history-source";

const VAULT = "/Users/me/dev/shop/atlas";
const REPO = "/Users/me/dev/shop";
const facts = (over: Partial<HistorySourceFacts>): HistorySourceFacts => ({
  picked: null, vault: VAULT, project: "shop", readStatus: undefined, enclosing: undefined, ...over,
});

describe("historySource", () => {
  it("reads the project's binding first, while it reads and whatever it answers but no binding", () => {
    for (const readStatus of [undefined, "measured", "partial", "ungranted", "stale", "git-refused", "not-repository", "unreadable"] as const) {
      expect(historySource(facts({ readStatus }))).toEqual({ kind: "bound", vault: VAULT, project: "shop" });
    }
  });

  it("asks for the work tree once the binding is found missing, and reads it without a choice", () => {
    expect(historySource(facts({ readStatus: "no-source" }))).toEqual({ kind: "resolving" });
    expect(historySource(facts({ readStatus: "no-source", enclosing: REPO }))).toEqual({ kind: "enclosing", root: REPO });
  });

  it("keeps the work tree after it is settled, whatever its own read answers", () => {
    for (const readStatus of [undefined, "measured", "git-refused", "not-repository"] as const) {
      expect(historySource(facts({ readStatus, enclosing: REPO }))).toEqual({ kind: "enclosing", root: REPO });
    }
  });

  it("leaves a folder outside every work tree to the binding's own answer, which offers the choice", () => {
    expect(historySource(facts({ readStatus: "no-source", enclosing: null }))).toEqual({ kind: "bound", vault: VAULT, project: "shop" });
  });

  it("reads the work tree of a folder with no project, and nothing in a plain folder", () => {
    expect(historySource(facts({ project: "" }))).toEqual({ kind: "resolving" });
    expect(historySource(facts({ project: "", enclosing: REPO }))).toEqual({ kind: "enclosing", root: REPO });
    expect(historySource(facts({ project: "", enclosing: null }))).toEqual({ kind: "none" });
  });

  it("lets a pick win, and reads nothing with no folder open", () => {
    expect(historySource(facts({ picked: "/code/other", enclosing: REPO }))).toEqual({ kind: "picked", root: "/code/other" });
    expect(historySource(facts({ vault: null, enclosing: REPO }))).toEqual({ kind: "none" });
  });
});

describe("historyRead", () => {
  it("names the folder and project for the binding, and keeps them while the work tree is asked for", () => {
    // While `historySource` is `resolving` (the bound read said `no-source`), the target is unchanged.
    expect(historyRead(facts({}))).toEqual({ root: VAULT, project: "shop" });
    expect(historyRead(facts({ enclosing: null }))).toEqual({ root: VAULT, project: "shop" });
  });

  it("names the repository alone for a work tree or a pick, and nothing to read otherwise", () => {
    expect(historyRead(facts({ enclosing: REPO }))).toEqual({ root: REPO, project: "" });
    expect(historyRead(facts({ picked: "/code/other" }))).toEqual({ root: "/code/other", project: "" });
    expect(historyRead(facts({ project: "" }))).toBeNull();
    expect(historyRead(facts({ project: "", enclosing: null }))).toBeNull();
    expect(historyRead(facts({ vault: null }))).toBeNull();
  });
});
