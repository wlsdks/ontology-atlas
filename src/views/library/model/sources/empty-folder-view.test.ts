import { describe, expect, it } from "vitest";

import { emptyFolderView } from "./empty-folder-view";

describe("emptyFolderView", () => {
  it("leads with documents the folder already holds, whatever its concepts do not know", () => {
    expect(emptyFolderView({ found: 1, openLines: 121 })).toBe("found");
    expect(emptyFolderView({ found: 1, openLines: null })).toBe("found");
  });

  it("leads with the open lines from three on", () => {
    expect(emptyFolderView({ found: 0, openLines: 3 })).toBe("few");
    expect(emptyFolderView({ found: 0, openLines: 2 })).toBe("none");
    expect(emptyFolderView({ found: 0, openLines: 0 })).toBe("none");
  });

  it("chooses nothing while the answer that decides is not in", () => {
    expect(emptyFolderView({ found: null, openLines: 121 })).toBeNull();
    expect(emptyFolderView({ found: 0, openLines: null })).toBeNull();
  });
});
