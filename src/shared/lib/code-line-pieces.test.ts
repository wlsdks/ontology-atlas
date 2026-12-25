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

  it("names what draws nothing, wherever it could hide a word or make two names look the same", () => {
    const named = (line: string) => codeLinePieces(line).flatMap((piece) => (piece.kind === "control" ? [piece.codePoint] : []));
    expect(named("is\u200BAdmin")).toEqual(["U+200B"]);
    expect(named("a\u200Db \uFEFFc \u2060d \u00ADe")).toEqual(["U+200D", "U+FEFF", "U+2060", "U+00AD"]);
    expect(named("const \u3164 = 1; x\uFE0F; a\u2028b")).toEqual(["U+3164", "U+FE0F", "U+2028"]);
    expect(named("👍\uFE0F\uFE01\uFE02"), "bytes hidden behind an emoji").toEqual(["U+FE01", "U+FE02"]);
    expect(named("🏴\u{E0061}\u{E0062}")).toEqual(["U+E0061", "U+E0062"]);
  });

  it("leaves an emoji, a Persian word and a Hindi one as they are written", () => {
    for (const line of ["'👨\u200D👩\u200D👧 ❤\uFE0F 👩🏽\u200D💻 🏳\uFE0F\u200D🌈 1\uFE0F\u20E3'", "می\u200Cخواهم", "क्\u200Dष"]) {
      expect(codeLinePieces(line)).toEqual([{ kind: "text", text: line }]);
    }
  });

  it("writes a name's controls as code points", () => {
    expect(plainFileName("a\u202Ets.b\u0007.ts")).toBe("aU+202Ets.bU+0007.ts");
  });

  it("keeps a line without controls whole, Hangul and right-to-left letters included", () => {
    expect(codeLinePieces("const 금액 = 'שלום';")).toEqual([{ kind: "text", text: "const 금액 = 'שלום';" }]);
    expect(codeLinePieces("")).toEqual([]);
  });
});
