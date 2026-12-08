import { describe, expect, it } from "vitest";
import { launchFolderPreference, launchStopsAtChooser } from "./launch-folder-preference";

describe("launch folder choice", () => {
  it("asks only when two or more folders exist by default", () => {
    expect(launchFolderPreference.resolve(null)).toBe("several");
    expect(launchStopsAtChooser("several", 1)).toBe(false);
    expect(launchStopsAtChooser("several", 2)).toBe(true);
  });

  it("always reopens the last folder when chosen", () => {
    expect(launchStopsAtChooser("last", 5)).toBe(false);
  });

  it("always stops at the chooser when chosen, unless nothing is known", () => {
    expect(launchStopsAtChooser("ask", 1)).toBe(true);
    expect(launchStopsAtChooser("ask", 0)).toBe(false);
  });
});
