import { expect, it } from "vitest";

import { folderForms, partsThatDiffer } from "./folder-forms";

it("shortens a folder from its front, by whole parts, down to those that must stay", () => {
  expect(folderForms("src/shared/lib/navigation", 1)).toEqual([
    "src/shared/lib/navigation",
    "…/shared/lib/navigation",
    "…/lib/navigation",
    "…/navigation",
  ]);
  expect(folderForms("src/shared/lib/navigation", 2).at(-1)).toBe("…/lib/navigation");
  expect(folderForms("messages", 1)).toEqual(["messages"]);
});

it("keeps the parts by which two files of one name differ", () => {
  expect(partsThatDiffer("src/shared/ui/controls", ["src/shared/lib/navigation"])).toBe(1);
  expect(partsThatDiffer("src/views/git/ui", ["src/widgets/git/ui"])).toBe(3);
  expect(partsThatDiffer("ui", ["src/ui"])).toBe(1);
  expect(partsThatDiffer("src/ui", [])).toBe(1);
});
