import { expect, it } from "vitest";

import { asParagraphs } from "./commit-body";

it("joins a paragraph Git's custom broke at 72 letters", () => {
  expect(asParagraphs("One thing is\nsaid here.\n\nAnother.")).toBe("One thing is said here.\n\nAnother.");
});

it("keeps the lines of a list, a quote, code and trailers, and joins a list item's own rest", () => {
  expect(asParagraphs("Why:\n- first that\ngoes on\n- second\n1. third")).toBe("Why:\n- first that goes on\n- second\n1. third");
  expect(asParagraphs("Run\n    pnpm test\nand read.")).toBe("Run\n    pnpm test\nand read.");
  expect(asParagraphs("> quoted\nanswer")).toBe("> quoted\nanswer");
  expect(asParagraphs("Fixes: 12\nReviewed-by: Kim")).toBe("Fixes: 12\nReviewed-by: Kim");
});
