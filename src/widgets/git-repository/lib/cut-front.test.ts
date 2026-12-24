import { expect, it } from "vitest";

import { cutFrontAt } from "./cut-front";

const cut = (text: string, word: string, room: number) => text.slice(cutFrontAt(text, text.indexOf(word), room));

it("cuts no more than the row takes, and starts on a whole word", () => {
  const subject = "fix(rail): keep the longest English labels whole at larger text";
  expect(cut(subject, "larger", 40)).toBe("English labels whole at larger text");
  expect(cut(subject, "larger", 80)).toBe(subject);
});

it("keeps a little before the word where much follows it", () => {
  expect(cut("fix(rail): keep the longest English labels whole at larger text", "labels", 20)).toBe("English labels whole at larger text");
});

it("starts on the found word itself where no word begins before it", () => {
  expect(cut("Merge branch 'fix/walk-map-canvas-and-more' now", "canvas", 10)).toBe("canvas-and-more' now");
});
