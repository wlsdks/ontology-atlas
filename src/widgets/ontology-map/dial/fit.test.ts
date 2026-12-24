import { afterEach, describe, expect, it, vi } from "vitest";
import { createMeasureText } from "./fit";

afterEach(() => vi.unstubAllGlobals());

describe("createMeasureText", () => {
  it("asks the canvas once for a text in a font, and again for the same text in another", () => {
    const asked: string[] = [];
    const canvas = { font: "", measureText: (text: string) => (asked.push(`${canvas.font}|${text}`), { width: Number.parseFloat(canvas.font.split(" ")[1]!) * text.length }) };
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => canvas }) });
    const measure = createMeasureText();
    expect([measure("hello", "600 12px sans-serif"), measure("hello", "600 12px sans-serif")]).toEqual([60, 60]);
    expect(asked).toEqual(["600 12px sans-serif|hello"]);
    expect(measure("hello", "600 14px sans-serif")).toBe(70);
    expect(asked).toHaveLength(2);
  });
});
