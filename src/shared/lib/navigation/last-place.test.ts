import { describe, expect, it } from "vitest";

import { isBareMapAddress, lastPlaceApplies, placeOfSearch, type LastPlaceArrival } from "./last-place";

const arrival = (change: Partial<LastPlaceArrival> = {}): LastPlaceArrival => ({
  recorded: true,
  folderVerified: true,
  bareAddress: true,
  installLinkWaiting: false,
  arrivedBefore: false,
  ...change,
});

describe("lastPlaceApplies", () => {
  it("applies to a verified folder with a record on a bare address, once", () => {
    expect(lastPlaceApplies(arrival())).toBe(true);
  });

  it.each([
    ["no record", { recorded: false }],
    ["an unverified folder or the example", { folderVerified: false }],
    ["any map key on the address", { bareAddress: false }],
    ["a waiting install link", { installLinkWaiting: true }],
    ["a second arrival in the run", { arrivedBefore: true }],
  ])("does not apply with %s", (_case, change) => {
    expect(lastPlaceApplies(arrival(change))).toBe(false);
  });
});

describe("isBareMapAddress", () => {
  it("is bare with no map key, whatever keys the map does not read", () => {
    expect(isBareMapAddress({})).toBe(true);
    expect(isBareMapAddress({ e2e: "1", guides: "off" })).toBe(true);
    expect(isBareMapAddress({ p: "" })).toBe(true);
  });

  it.each(["p", "open", "view", "index", "create", "ask", "constellation", "hub"])("is not bare with %s", (key) => {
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
