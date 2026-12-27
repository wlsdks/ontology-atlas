import { beforeEach, describe, expect, it } from "vitest";

import { clearRetiredPreferenceKeys, RETIRED_PREFERENCE_KEYS } from "./retired-preference-keys";

describe("clearRetiredPreferenceKeys", () => {
  beforeEach(() => window.localStorage.clear());

  it("removes each retired key and keeps the choices still in use", () => {
    for (const key of RETIRED_PREFERENCE_KEYS) window.localStorage.setItem(key, "1");
    window.localStorage.setItem("ontology-atlas:canvas-background:v1", "web");
    clearRetiredPreferenceKeys();
    expect(Object.keys(window.localStorage)).toEqual(["ontology-atlas:canvas-background:v1"]);
  });
});
