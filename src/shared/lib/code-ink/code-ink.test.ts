import * as fc from "fast-check";
import { expect, it } from "vitest";

import { lineReaderOf, runsOfPieces } from "./code-ink";

/** The inked runs alone, each as `ink:text`. */
const inked = (path: string, line: string) => lineReaderOf(path)!(line).filter((run) => run.ink !== null).map((run) => `${run.ink}:${run.text}`);

it("tells comments, strings, keywords and numbers apart", () => {
  expect(inked("a.ts", 'const url = "https://x.y"; // 3 left')).toEqual(["keyword:const", 'string:"https://x.y"', "comment:// 3 left"]);
  expect(inked("a.rs", "fn cut<'a>(at: &'a str) -> u8 { 0x1F }")).toEqual(["keyword:fn", "number:0x1F"]);
  expect(inked("check.yml", "    timeout-minutes: 120 # two hours")).toEqual(["keyword:    timeout-minutes", "number:120", "comment:# two hours"]);
  expect(inked("check.yml", "  # budget: 3600s")).toEqual(["comment:# budget: 3600s"]);
  expect(inked("a.css", "  color: #1b1b19; /* page */")).toEqual(["comment:/* page */"]);
  expect(inked("Dockerfile", "RUN echo 'a # b'")).toEqual(["string:'a # b'"]);
});

it("reads the names of a data file's values", () => {
  expect(inked("a.json", '  "scripts": { "dev": "vite" },')).toEqual(['keyword:  "scripts"', 'string:"dev"', 'string:"vite"']);
  expect(inked("Cargo.toml", 'version = "1.0.0"')).toEqual(["keyword:version", 'string:"1.0.0"']);
  expect(inked("a.yml", "- uses: actions/checkout@v6")).toEqual(["keyword:- uses"]);
});

it("reads a line in the middle of a block comment, and one that does not end its string", () => {
  expect(inked("a.ts", " * Returns the next one.")).toEqual(["comment: * Returns the next one."]);
  expect(inked("a.ts", "  return `one")).toEqual(["keyword:return", "string:`one"]);
});

it("finds no keyword inside a name", () => {
  expect(inked("a.ts", "row.default = isNew.type; $if; new_one; data-new")).toEqual([]);
  expect(inked("tokens.css", "  --leading-1: var(--x2);")).toEqual([]);
});

it("reads neither prose nor a language it does not know", () => {
  for (const path of ["README.md", "notes.txt", "LICENSE", "picture.png", "a.constructor"]) expect(lineReaderOf(path)).toBeNull();
});

const line = fc.string({ unit: fc.constantFrom("a", " ", '"', "'", "`", "\\", "/", "*", "#", "1", "if", "한", "-", "\t"), maxLength: 60 });

it("loses and changes no letter, however the line is cut into pieces", () => {
  fc.assert(
    fc.property(fc.array(line, { maxLength: 6 }), fc.constantFrom("a.ts", "a.py", "a.yml", "a.rs", "a.sql"), (texts, path) => {
      const runs = lineReaderOf(path)!(texts.join(""));
      expect(runs.map((run) => run.text).join("")).toBe(texts.join(""));
      expect(runsOfPieces(runs, texts.map((text) => ({ text }))).map((each) => each.runs.map((run) => run.text).join(""))).toEqual(texts);
    }),
  );
});
