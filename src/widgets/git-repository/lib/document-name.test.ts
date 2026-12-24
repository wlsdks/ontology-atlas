import { describe, expect, it } from "vitest";

import { documentNameOf, fromTheTop } from "./document-name";

const titled = (path: string, title: string | null) => ({ path, document: { title, kind: "capability" } });

describe("the name of a changed document", () => {
  const names = fromTheTop(new Map([["capabilities/refund-record.md", "환불 기록"], ["개념/결제.md", "결제 승인"]]), "/repo/docs-map", "/repo");

  it("is the one its reader sees on the map", () => {
    expect(documentNameOf(titled("docs-map/capabilities/refund-record.md", "Refund record"), names)).toBe("환불 기록");
    expect(documentNameOf(titled("docs-map/개념/결제.md".normalize("NFD"), null), names), "letters apart").toBe("결제 승인");
  });

  it("is its title where the folder's list does not have it, as for a deleted one", () => {
    expect(documentNameOf(titled("docs-map/capabilities/gone.md", "Gift card"), names)).toBe("Gift card");
    expect(documentNameOf(titled("a.md", null), names)).toBeNull();
  });

  it("is left out where the file name says the same, and for a file that is no document", () => {
    expect(documentNameOf(titled("docs-map/g-academy.md", "g-academy"), names)).toBeNull();
    expect(documentNameOf({ path: "docs-map/capabilities/refund-record.md", document: null }, names)).toBeNull();
  });

  it("is found in a folder that is the repository itself, and with a Windows path", () => {
    const own = new Map([["a.md", "Order"]]);
    expect([...fromTheTop(own, "/repo", "/repo").keys()]).toEqual(["a.md"]);
    expect([...fromTheTop(own, "C:\\shop\\map", "C:\\shop").keys()]).toEqual(["map/a.md"]);
    expect(fromTheTop(own, "/shop-map", "/shop").size, "a folder beside the repository").toBe(0);
  });
});
