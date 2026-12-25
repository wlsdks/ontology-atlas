import { describe, expect, it } from "vitest";

import { codeLinePieces, plainFileName } from "./code-line-pieces";

describe("codeLinePieces", () => {
  it("names each bidi override and isolate control so none reaches the screen unseen", () => {
    const line = "if (isAdmin) { /* \u202E } \u2066 begin admins only */";
    const pieces = codeLinePieces(line);
    expect(pieces.filter((piece) => piece.kind === "control")).toEqual([
      { kind: "control", codePoint: "U+202E" },
      { kind: "control", codePoint: "U+2066" },
    ]);
    const text = pieces.map((piece) => (piece.kind === "text" ? piece.text : "")).join("");
    expect(text).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
    expect(text).toBe("if (isAdmin) { /*  }  begin admins only */");
  });

  it("names the other controls too, but no tab", () => {
    expect(codeLinePieces("\ta\u001B[8mb\u200Fc")).toEqual([
      { kind: "text", text: "\ta" }, { kind: "control", codePoint: "U+001B" }, { kind: "text", text: "[8mb" }, { kind: "control", codePoint: "U+200F" }, { kind: "text", text: "c" },
    ]);
  });

  it("writes a name's controls as code points", () => {
    expect(plainFileName("a\u202Ets.b\u0007.ts")).toBe("aU+202Ets.bU+0007.ts");
  });

  it("keeps a line without controls whole, Hangul and right-to-left letters included", () => {
    expect(codeLinePieces("const 금액 = 'שלום';")).toEqual([{ kind: "text", text: "const 금액 = 'שלום';" }]);
    expect(codeLinePieces("")).toEqual([]);
  });
});
