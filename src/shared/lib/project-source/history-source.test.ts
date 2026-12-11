import { describe, expect, it } from "vitest";

import { bindingStands, enclosingRepository, historyRead, historySource, type HistorySourceFacts } from "./history-source";
import type { ProjectSourceBinding } from "./project-source-receipt";
import type { ProjectSourceStoreReadResult } from "./project-source-store";

const VAULT = "/Users/me/dev/shop/atlas";
const REPO = "/Users/me/dev/shop";
const facts = (over: Partial<HistorySourceFacts>): HistorySourceFacts => ({
  picked: null, vault: VAULT, project: "shop", readStatus: undefined, enclosing: undefined, ...over,
});
const recorded = [{ projectSlug: "shop", rootPath: "/Users/me/dev/elsewhere" } as ProjectSourceBinding];

describe("historySource", () => {
  it("reads the project's binding first, while it reads and whatever it answers but no binding", () => {
    for (const readStatus of [undefined, "measured", "partial", "ungranted", "stale", "no-history", "unreadable"] as const) {
      expect(historySource(facts({ readStatus }))).toEqual({ kind: "bound", vault: VAULT, project: "shop" });
    }
  });

  it("asks for the work tree once the binding is found missing, and reads it without a choice", () => {
    expect(historySource(facts({ readStatus: "no-source" }))).toEqual({ kind: "resolving" });
    expect(historySource(facts({ readStatus: "no-source", enclosing: REPO }))).toEqual({ kind: "enclosing", root: REPO });
  });

  it("keeps the work tree after it is settled, whatever its own read answers", () => {
    for (const readStatus of [undefined, "measured", "no-history"] as const) {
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

describe("enclosingRepository", () => {
  const none: ProjectSourceStoreReadResult = { status: "missing", bindings: [] };
  const ask = (over: Partial<Parameters<typeof enclosingRepository>[0]>) =>
    enclosingRepository({ binding: none, repoRoot: REPO, projectFolder: REPO, ...over });

  it("is the work tree whose top is the project above an Atlas-made folder that records no binding", () => {
    expect(ask({})).toBe(REPO);
    expect(ask({ binding: { status: "ok", bindings: [] } })).toBe(REPO);
    expect(ask({ binding: null })).toBe(REPO);
    expect(ask({ projectFolder: `${REPO}/` })).toBe(REPO);
  });

  it("is none outside a work tree, or for a folder Atlas did not make as `<project>/atlas`", () => {
    expect(ask({ repoRoot: null })).toBeNull();
    expect(ask({ repoRoot: "" })).toBeNull();
    expect(ask({ projectFolder: null })).toBeNull();
    // `<repo>/packages/shop/atlas`: the project is not the top of the work tree it lives in.
    expect(ask({ projectFolder: `${REPO}/packages/shop` })).toBeNull();
  });

  it("never stands in for a binding the project records, or one that cannot be read", () => {
    expect(bindingStands(null)).toBe(false);
    expect(bindingStands({ status: "ok", bindings: recorded })).toBe(true);
    expect(ask({ binding: { status: "ok", bindings: recorded } })).toBeNull();
    expect(ask({ binding: { status: "malformed", bindings: [] } })).toBeNull();
    expect(ask({ binding: { status: "unavailable", bindings: [] } })).toBeNull();
  });
});
