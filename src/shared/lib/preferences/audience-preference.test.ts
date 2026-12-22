import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { bindAudienceFolder, bindAudienceMemory, readAudiencePlain, readKeptAudiencePlain, resetAudiencePlain, writeAudiencePlain } from "./audience-preference";

describe("audience-preference", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    bindAudienceFolder(null);
  });

  it("the default is developer mode, where chrome such as the record shows", () => {
    expect(readAudiencePlain()).toBe(false);
  });

  it("saving plain mode is still alive on the next read", () => {
    writeAudiencePlain(true);
    expect(readAudiencePlain()).toBe(true);
  });

  it("reverting returns to developer mode", () => {
    writeAudiencePlain(true);
    writeAudiencePlain(false);
    expect(readAudiencePlain()).toBe(false);
  });

  // If the shell and the map each read localStorage independently, only one of
  // them updates and they drift apart. An event for same-tab subscribers is what
  // makes the rail and the map change together.
  it("a write notifies subscribers in the same tab", () => {
    let fired = 0;
    const onChange = () => { fired += 1; };
    window.addEventListener("ontology-atlas:audience-preference-change", onChange);
    writeAudiencePlain(true);
    window.removeEventListener("ontology-atlas:audience-preference-change", onChange);
    expect(fired).toBe(1);
  });

  it("keeps the view mode per folder, keyed by the folder's absolute path", () => {
    bindAudienceFolder("/Users/me/shop");
    writeAudiencePlain(true);
    bindAudienceFolder("/Users/me/engine");
    expect(readAudiencePlain()).toBe(false);
    bindAudienceFolder("/Users/me/shop");
    expect(readAudiencePlain()).toBe(true);
  });

  it("a folder never set starts from the value with no folder, and setting it leaves that value alone", () => {
    writeAudiencePlain(true);
    bindAudienceFolder("/Users/me/shop");
    expect(readAudiencePlain()).toBe(true);
    writeAudiencePlain(false);
    bindAudienceFolder(null);
    expect(readAudiencePlain()).toBe(true);
  });

  it("a moved folder's new path falls back to Developer, and the old path keeps its value", () => {
    bindAudienceFolder("/Users/me/shop");
    writeAudiencePlain(true);
    bindAudienceFolder("/Users/me/moved/shop");
    expect(readAudiencePlain()).toBe(false);
    bindAudienceFolder("/Users/me/shop");
    expect(readAudiencePlain()).toBe(true);
  });

  it("reset returns only the open folder to Developer", () => {
    bindAudienceFolder("/Users/me/a");
    writeAudiencePlain(true);
    bindAudienceFolder("/Users/me/b");
    writeAudiencePlain(true);
    resetAudiencePlain();
    expect(readAudiencePlain()).toBe(false);
    bindAudienceFolder("/Users/me/a");
    expect(readAudiencePlain()).toBe(true);
  });

  it("changing the open folder tells subscribers, so the map redraws in that folder's mode", () => {
    let fired = 0;
    const onChange = () => { fired += 1; };
    window.addEventListener("ontology-atlas:audience-preference-change", onChange);
    bindAudienceFolder("/Users/me/shop");
    bindAudienceFolder("/Users/me/shop");
    window.removeEventListener("ontology-atlas:audience-preference-change", onChange);
    expect(fired).toBe(1);
  });

  it("a damaged per-folder entry reads as unset", () => {
    window.localStorage.setItem("ontology-atlas:audience-plain-by-folder:v1", "{\"/Users/me/shop\":\"yes\"}");
    bindAudienceFolder("/Users/me/shop");
    expect(readAudiencePlain()).toBe(false);
  });

  it("the example's own view is not what a folder the person opens starts from", () => {
    bindAudienceMemory(true);
    expect(readAudiencePlain()).toBe(true);
    expect(readKeptAudiencePlain()).toBe(false);
  });
});
