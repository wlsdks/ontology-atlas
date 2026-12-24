import { describe, expect, it } from "vitest";

import { rowOfDocument } from "./document-row";

const rows = ["docs/map/capabilities/refund.md", "samples/map/capabilities/refund.md", "capabilities/pay.md"].map((path) => ({ path }));

describe("rowOfDocument", () => {
  it("finds the open folder's own document, not one of its name elsewhere", () => {
    expect(rowOfDocument(rows, "capabilities/refund.md", "/repo", "/repo/docs/map")?.path).toBe("docs/map/capabilities/refund.md");
    expect(rowOfDocument(rows, "capabilities/pay.md", "/repo", "/repo")?.path).toBe("capabilities/pay.md");
    expect(rowOfDocument(rows, "capabilities/pay.md", "/repo", "/repo/docs/map")).toBeUndefined();
  });

  it("finds a name whose letters Git keeps apart", () => {
    const name = "wiki/\uD658\uBD88.md";
    const kept = [{ path: name.normalize("NFD") }];
    expect(rowOfDocument(kept, name, "/repo", "/repo")).toBe(kept[0]);
  });

  it("takes the one file that ends so where the folder is reached through a link, and none where two do", () => {
    expect(rowOfDocument(rows, "capabilities/pay.md", "/private/repo", "/repo")?.path).toBe("capabilities/pay.md");
    expect(rowOfDocument(rows, "capabilities/refund.md", "/private/repo", "/repo/docs/map")).toBeUndefined();
  });
});
