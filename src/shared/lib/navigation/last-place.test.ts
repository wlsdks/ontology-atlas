import { describe, expect, it } from "vitest";

import { isBareMapAddress, placeKeysOnly, placeOfSearch, withoutFolderKeys } from "./last-place";

describe("isBareMapAddress", () => {
  it("is bare with no map key, whatever keys the map does not read", () => {
    expect(isBareMapAddress({})).toBe(true);
    expect(isBareMapAddress({ e2e: "1", guides: "off" })).toBe(true);
    expect(isBareMapAddress({ p: "" })).toBe(true);
  });

  it("is bare with only the preferences the map writes there itself", () => {
    expect(isBareMapAddress({ view: "neural", index: "1" })).toBe(true);
  });

  it.each(["p", "open", "create", "ask", "constellation", "hub"])("is not bare with %s", (key) => {
    expect(isBareMapAddress({ [key]: "x" })).toBe(false);
  });
});

describe("placeOfSearch", () => {
  it("keeps the keys that decide the picture", () => {
    const place = placeOfSearch({
      p: "capability:카탈로그-검색",
      open: "domain:catalog,domain:order",
      realm: "project:storefront",
      c: "commerce",
      mode: "focus",
      impact: "upstream",
      recent: "7",
      lens: "workarounds",
      lensPlace: "folder:src/legacy",
      line: "capabilities/cart>src/server/",
    });
    expect(place).toEqual({
      p: "capability:카탈로그-검색",
      open: "domain:catalog,domain:order",
      realm: "project:storefront",
      c: "commerce",
      mode: "focus",
      impact: "upstream",
      recent: "7",
      lens: "workarounds",
      lensPlace: "folder:src/legacy",
      line: "capabilities/cart>src/server/",
    });
  });

  it("never keeps a one-time act, a dormant key, a concept set or a preference kept elsewhere", () => {
    const place = placeOfSearch({
      create: "concept",
      workbench: "edit",
      edit: "depends_on:capability:x",
      ask: "missing-domain",
      hub: "domain:x",
      pulse: "7d",
      constellation: "1f0c",
      view: "hex",
      index: "collapsed",
    });
    expect(place).toEqual({});
  });

  it("keeps a path only when it is finished, under its own names", () => {
    expect(placeOfSearch({ mode: "path", from: "domain:a", to: "domain:b" })).toEqual({ mode: "path", pathFrom: "domain:a", pathTo: "domain:b" });
    expect(placeOfSearch({ mode: "path", p: "domain:a", pathTo: "domain:b" })).toEqual({ mode: "path", pathFrom: "domain:a", pathTo: "domain:b" });
  });

  it("drops a path with one end, its mode and the selection it started from", () => {
    expect(placeOfSearch({ mode: "path", p: "domain:a", lens: "workarounds" })).toEqual({ lens: "workarounds" });
    expect(placeOfSearch({ mode: "path", pathFrom: "domain:a" })).toEqual({});
    expect(placeOfSearch({ pathFrom: "domain:a", pathTo: "domain:b" })).toEqual({});
  });
});

describe("withoutFolderKeys", () => {
  it("drops the place of one folder and keeps the rest", () => {
    expect(
      withoutFolderKeys({ p: "domain:a", open: "domain:a", realm: "domain:a", c: "x", hub: "h", constellation: "k", edit: "domain:a", workbench: "edit", mode: "path", pathFrom: "a", pathTo: "b", from: "a", to: "b", lens: "workarounds", view: "hex", recent: "7d", e2e: "1" }),
    ).toEqual({ view: "hex", e2e: "1" });
  });

  it("keeps a create panel, and drops the mode, which each folder's place holds", () => {
    expect(withoutFolderKeys({ mode: "health", workbench: "create" })).toEqual({ workbench: "create" });
  });
});

describe("placeKeysOnly", () => {
  it("keeps the place's keys and drops a planted one-time act", () => {
    expect(placeKeysOnly({ p: "domain:a", lens: "workarounds", ask: "do it", edit: "domain:a", workbench: "edit", open: "" })).toEqual({ p: "domain:a", lens: "workarounds" });
  });
});
